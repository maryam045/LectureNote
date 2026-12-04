import React, { useEffect, useRef, useState } from 'react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import {
  Download,
  FileAudio,
  FileText,
  Loader2,
  Mic,
  Pause,
  Play,
  RotateCcw,
  Square,
  Upload,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { structureTextLecture, transcribeAndStructureLecture } from '../lib/api';
import {
  blobToBase64,
  convertAudioBlobToWav,
  encodeWavFromMonoPcm,
  mergeFloat32Chunks,
} from '../lib/audioUtils';
import { recordStudyActivity } from '../lib/streakEngine';
import type { Course, Folder, PublicProfile, StudyPact } from '../types';

interface LectureRecorderViewProps {
  profile: PublicProfile;
  courses: Course[];
  folders: Folder[];
  activePacts: StudyPact[];
  onNoteCreated: (noteId: string) => void;
  onCreateCourseQuick: (code: string, name: string) => Promise<string>;
}

type CaptureMode = 'record' | 'upload' | 'text';

function formatClock(totalSeconds: number): string {
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

interface BrowserSpeechRecognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  start: () => void;
  stop: () => void;
}

export function LectureRecorderView({
  profile,
  courses,
  folders,
  activePacts,
  onNoteCreated,
  onCreateCourseQuick,
}: LectureRecorderViewProps) {
  const [mode, setMode] = useState<CaptureMode>('record');
  const [selectedCourseId, setSelectedCourseId] = useState<string>(courses[0]?.id || 'unfiled');
  const [selectedFolderId, setSelectedFolderId] = useState<string>('');
  const [titleHint, setTitleHint] = useState('');
  const [lecturer, setLecturer] = useState('');

  // Quick course add
  const [showQuickCourse, setShowQuickCourse] = useState(false);
  const [quickCourseCode, setQuickCourseCode] = useState('');
  const [quickCourseName, setQuickCourseName] = useState('');

  // Recording state
  const [recordingState, setRecordingState] = useState<'idle' | 'recording' | 'paused'>('idle');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [liveCaptions, setLiveCaptions] = useState('');
  const [waveformLevels, setWaveformLevels] = useState<number[]>(Array(28).fill(8));
  const [pendingRecording, setPendingRecording] = useState<{
    blob: Blob;
    mimeType: string;
    durationSeconds: number;
    previewUrl: string;
  } | null>(null);

  // Upload / Text state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [rawLectureText, setRawLectureText] = useState('');

  // Processing state
  const [processing, setProcessing] = useState(false);
  const [processingStep, setProcessingStep] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const pcmChunksRef = useRef<Float32Array[]>([]);
  const sampleRateRef = useRef<number>(48000);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const elapsedRef = useRef<number>(0);
  const recordingPausedRef = useRef<boolean>(false);

  useEffect(() => {
    if (courses.length > 0 && selectedCourseId === 'unfiled') {
      setSelectedCourseId(courses[0].id);
    }
  }, [courses, selectedCourseId]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      processorRef.current?.disconnect();
      streamRef.current?.getTracks().forEach((t) => t.stop());
      audioCtxRef.current?.close().catch(() => {});
      recognitionRef.current?.stop();
    };
  }, []);

  useEffect(() => {
    return () => {
      if (pendingRecording?.previewUrl) {
        URL.revokeObjectURL(pendingRecording.previewUrl);
      }
    };
  }, [pendingRecording]);

  const courseFolders = folders.filter((f) => f.courseId === selectedCourseId);
  const activeCourse = courses.find((c) => c.id === selectedCourseId);
  const courseLabel = activeCourse ? `${activeCourse.code} · ${activeCourse.name}` : 'General Lecture';

  const startVisualizerAndPcmCapture = (stream: MediaStream) => {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    audioCtxRef.current = ctx;
    sampleRateRef.current = ctx.sampleRate || 48000;

    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 64;
    source.connect(analyser);

    // Parallel PCM capture via ScriptProcessorNode -> muted GainNode (no speaker feedback)
    const processor = ctx.createScriptProcessor(4096, 1, 1);
    const muteGain = ctx.createGain();
    muteGain.gain.value = 0;

    processor.onaudioprocess = (event) => {
      if (recordingPausedRef.current) return;
      const input = event.inputBuffer.getChannelData(0);
      pcmChunksRef.current.push(new Float32Array(input));
    };

    source.connect(processor);
    processor.connect(muteGain);
    muteGain.connect(ctx.destination);
    processorRef.current = processor;

    const dataArray = new Uint8Array(analyser.frequencyBinCount);
    const tick = () => {
      analyser.getByteFrequencyData(dataArray);
      const bars: number[] = [];
      for (let i = 0; i < 28; i++) {
        const val = dataArray[i % dataArray.length] || 0;
        bars.push(Math.max(8, Math.round((val / 255) * 100)));
      }
      setWaveformLevels(bars);
      animFrameRef.current = requestAnimationFrame(tick);
    };
    animFrameRef.current = requestAnimationFrame(tick);
  };

  const startLiveSpeechPreview = () => {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => BrowserSpeechRecognition }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => BrowserSpeechRecognition }).webkitSpeechRecognition;
    if (!SpeechRec) return;

    try {
      const rec = new SpeechRec();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = 'en-US';
      rec.onresult = (event) => {
        let combined = '';
        for (let i = 0; i < event.results.length; i++) {
          combined += event.results[i][0].transcript + ' ';
        }
        setLiveCaptions(combined.trim());
      };
      rec.onerror = () => {};
      rec.start();
      recognitionRef.current = rec;
    } catch {
      // Ignore if browser speech preview is unavailable
    }
  };

  const startRecording = async () => {
    setErrorMsg(null);
    setPendingRecording(null);
    setLiveCaptions('');
    setElapsedSeconds(0);
    elapsedRef.current = 0;
    chunksRef.current = [];
    pcmChunksRef.current = [];
    recordingPausedRef.current = false;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const preferredTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
      const mimeType =
        typeof MediaRecorder !== 'undefined'
          ? preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) || ''
          : '';

      if (typeof MediaRecorder !== 'undefined') {
        const recorder = mimeType
          ? new MediaRecorder(stream, { mimeType })
          : new MediaRecorder(stream);

        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) {
            chunksRef.current.push(e.data);
          }
        };

        recorder.start(500);
        mediaRecorderRef.current = recorder;
      }

      setRecordingState('recording');
      startVisualizerAndPcmCapture(stream);
      startLiveSpeechPreview();

      timerRef.current = window.setInterval(() => {
        elapsedRef.current += 1;
        setElapsedSeconds((prev) => prev + 1);
      }, 1000);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Microphone access denied.';
      setErrorMsg(
        `Could not start microphone: ${msg}. You can also upload an audio file or paste lecture notes.`
      );
    }
  };

  const togglePause = () => {
    const recorder = mediaRecorderRef.current;
    if (recordingState === 'recording') {
      recordingPausedRef.current = true;
      if (recorder && recorder.state === 'recording') recorder.pause();
      if (timerRef.current) window.clearInterval(timerRef.current);
      recognitionRef.current?.stop();
      setRecordingState('paused');
    } else if (recordingState === 'paused') {
      recordingPausedRef.current = false;
      if (recorder && recorder.state === 'paused') recorder.resume();
      timerRef.current = window.setInterval(() => {
        elapsedRef.current += 1;
        setElapsedSeconds((prev) => prev + 1);
      }, 1000);
      startLiveSpeechPreview();
      setRecordingState('recording');
    }
  };

  const stopAndTranscribe = async () => {
    if (timerRef.current) window.clearInterval(timerRef.current);
    if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    recognitionRef.current?.stop();
    recordingPausedRef.current = true;

    setRecordingState('idle');
    setWaveformLevels(Array(28).fill(8));

    const duration = Math.max(1, elapsedRef.current);
    const recorder = mediaRecorderRef.current;

    if (recorder && recorder.state !== 'inactive') {
      await new Promise<void>((resolve) => {
        const fallbackTimer = window.setTimeout(resolve, 1500);
        recorder.onstop = () => {
          window.clearTimeout(fallbackTimer);
          resolve();
        };
        try {
          if (recorder.state === 'recording') {
            recorder.requestData();
          }
          recorder.stop();
        } catch {
          window.clearTimeout(fallbackTimer);
          resolve();
        }
      });
    }

    processorRef.current?.disconnect();
    processorRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    audioCtxRef.current?.close().catch(() => {});
    audioCtxRef.current = null;

    // Build clean 16kHz mono WAV by default; for longer recordings (>3MB WAV), use compressed audio if smaller
    let finalBlob: Blob | null = null;
    let finalMime = 'audio/wav';

    const rawMime = recorder?.mimeType || 'audio/webm';
    const rawBlob =
      chunksRef.current.length > 0 ? new Blob(chunksRef.current, { type: rawMime }) : null;

    if (pcmChunksRef.current.length > 0) {
      const merged = mergeFloat32Chunks(pcmChunksRef.current);
      if (merged.length > 1600) {
        const wavBlob = encodeWavFromMonoPcm(merged, sampleRateRef.current);
        if (wavBlob.size <= 3 * 1024 * 1024 || !rawBlob || rawBlob.size >= wavBlob.size) {
          finalBlob = wavBlob;
          finalMime = 'audio/wav';
        } else {
          finalBlob = rawBlob;
          finalMime = rawMime;
        }
      }
    }

    if (!finalBlob && rawBlob) {
      try {
        const wavBlob = await convertAudioBlobToWav(rawBlob);
        if (wavBlob.size <= 3 * 1024 * 1024 || rawBlob.size >= wavBlob.size) {
          finalBlob = wavBlob;
          finalMime = 'audio/wav';
        } else {
          finalBlob = rawBlob;
          finalMime = rawMime;
        }
      } catch {
        finalBlob = rawBlob;
        finalMime = rawMime;
      }
    }

    if (!finalBlob || finalBlob.size < 200) {
      setErrorMsg('No audio was captured. Please verify microphone access and try speaking for a few seconds.');
      return;
    }

    const previewUrl = URL.createObjectURL(finalBlob);
    setPendingRecording({
      blob: finalBlob,
      mimeType: finalMime,
      durationSeconds: duration,
      previewUrl,
    });

    await processAudioBlob(finalBlob, finalMime, duration);
  };

  const processAudioBlob = async (blob: Blob, mimeType: string, durationSeconds: number) => {
    if (blob.size > 18 * 1024 * 1024) {
      setErrorMsg('Audio file exceeds the 18 MB limit. Please trim or split long recordings.');
      return;
    }
    setProcessing(true);
    setErrorMsg(null);
    setProcessingStep('Transcribing lecturer speech...');
    try {
      const audioBase64 = await blobToBase64(blob);
      setProcessingStep('Converting speech into structured written notes & glossary...');
      const result = await transcribeAndStructureLecture({
        audioBase64,
        mimeType,
        courseName: courseLabel,
        titleHint: titleHint.trim(),
        liveTranscriptHint: liveCaptions,
      });

      setProcessingStep('Saving lecture note to your library...');
      await saveNewNote({
        ...result,
        durationSeconds,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to convert recording into a note.');
    } finally {
      setProcessing(false);
      setProcessingStep('');
    }
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setErrorMsg('Select an audio file first.');
      return;
    }
    let blobToSend: Blob = selectedFile;
    let mimeToSend = selectedFile.type || 'audio/mp3';
    try {
      if (selectedFile.size <= 18 * 1024 * 1024) {
        const wav = await convertAudioBlobToWav(selectedFile);
        if (wav.size <= 18 * 1024 * 1024) {
          blobToSend = wav;
          mimeToSend = 'audio/wav';
        }
      }
    } catch {
      // Fall back to original audio file format if browser cannot decode it directly
    }
    await processAudioBlob(blobToSend, mimeToSend, 0);
  };

  const handleTextSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (rawLectureText.trim().length < 20) {
      setErrorMsg('Enter at least a few sentences from the lecture to structure.');
      return;
    }
    setProcessing(true);
    setErrorMsg(null);
    setProcessingStep('Structuring raw notes into headings, summary & key terms...');
    try {
      const result = await structureTextLecture({
        rawText: rawLectureText.trim(),
        courseName: courseLabel,
        titleHint: titleHint.trim(),
      });
      await saveNewNote({ ...result, durationSeconds: 0 });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to structure notes.');
    } finally {
      setProcessing(false);
      setProcessingStep('');
    }
  };

  const saveNewNote = async (data: {
    transcript: string;
    suggestedTitle: string;
    structuredNotes: string;
    summary: string;
    keyTakeaways: string[];
    keyTerms: string[];
    durationSeconds: number;
  }) => {
    const validCourseId = courses.some((c) => c.id === selectedCourseId)
      ? selectedCourseId
      : 'unfiled';
    const validFolderId = folders.some(
      (f) => f.id === selectedFolderId && f.courseId === validCourseId
    )
      ? selectedFolderId
      : '';

    const notesCol = collection(db, 'notes');
    let createdId = '';
    try {
      const docRef = await addDoc(notesCol, {
        ownerId: profile.uid,
        courseId: validCourseId,
        folderId: validFolderId,
        title: (titleHint.trim() || data.suggestedTitle || 'Untitled Lecture').slice(0, 140),
        lecturer: lecturer.trim().slice(0, 80),
        durationSeconds: Math.min(36000, Math.max(0, Math.floor(data.durationSeconds))),
        transcript: (data.transcript || '').slice(0, 59000),
        content: (data.structuredNotes || data.transcript || '').slice(0, 79000),
        summary: (data.summary || '').slice(0, 14500),
        keyTakeaways: (data.keyTakeaways || []).slice(0, 12),
        keyTerms: (data.keyTerms || []).slice(0, 20),
        sharedFromUsername: '',
        sourceShareId: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      createdId = docRef.id;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'notes');
    }

    // Update streak & XP without blocking navigation if profile sync hits a transient hiccup
    try {
      await recordStudyActivity({
        profile,
        activePacts,
        pointsEarned: 30,
        notesDelta: 1,
      });
    } catch (streakErr) {
      console.warn('Non-blocking streak sync warning:', streakErr);
    }

    setPendingRecording(null);
    onNoteCreated(createdId);
  };

  const handleQuickCourseSave = async () => {
    if (!quickCourseCode.trim() || !quickCourseName.trim()) return;
    const newId = await onCreateCourseQuick(quickCourseCode.trim(), quickCourseName.trim());
    setSelectedCourseId(newId);
    setSelectedFolderId('');
    setQuickCourseCode('');
    setQuickCourseName('');
    setShowQuickCourse(false);
  };

  return (
    <div className="max-w-4xl mx-auto p-6 lg:p-10 space-y-8">
      <div className="space-y-2">
        <p className="text-xs font-medium text-blue-700 dark:text-blue-400">
          Lecture Capture Studio · Speech-to-Notes Pipeline
        </p>
        <h1 className="font-display text-3xl font-semibold text-slate-900 dark:text-slate-100">
          Record or import a class lecture
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Convert your lecturer&apos;s speech into clean written notes, an executive summary, and
          exam vocabulary in one step. (+30 Scholar XP)
        </p>
      </div>

      {/* Course, Folder & Metadata Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Course / Subject
              </label>
              <button
                type="button"
                onClick={() => setShowQuickCourse((v) => !v)}
                className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
              >
                {showQuickCourse ? 'Cancel' : '+ New Course'}
              </button>
            </div>
            <select
              value={selectedCourseId}
              onChange={(e) => {
                setSelectedCourseId(e.target.value);
                setSelectedFolderId('');
              }}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
            >
              <option value="unfiled">Unfiled Lectures</option>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} — {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Folder inside Course
            </label>
            <select
              value={selectedFolderId}
              onChange={(e) => setSelectedFolderId(e.target.value)}
              disabled={courseFolders.length === 0}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 disabled:opacity-60"
            >
              <option value="">Course Root (No Folder)</option>
              {courseFolders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {showQuickCourse && (
          <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row gap-3 items-end">
            <div className="space-y-1 w-full sm:w-36">
              <label className="text-xs text-slate-600 dark:text-slate-400">Code</label>
              <input
                type="text"
                value={quickCourseCode}
                onChange={(e) => setQuickCourseCode(e.target.value)}
                placeholder="BIO 204"
                maxLength={20}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div className="space-y-1 flex-1 w-full">
              <label className="text-xs text-slate-600 dark:text-slate-400">Subject Name</label>
              <input
                type="text"
                value={quickCourseName}
                onChange={(e) => setQuickCourseName(e.target.value)}
                placeholder="Cell Biology"
                maxLength={80}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <button
              type="button"
              onClick={handleQuickCourseSave}
              className="px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap cursor-pointer"
            >
              Create Course
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Lecture Topic (optional — AI suggests one automatically)
            </label>
            <input
              type="text"
              value={titleHint}
              onChange={(e) => setTitleHint(e.target.value)}
              maxLength={120}
              placeholder="e.g., Oxidative Phosphorylation & ATP Synthase"
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Lecturer Name (optional)
            </label>
            <input
              type="text"
              value={lecturer}
              onChange={(e) => setLecturer(e.target.value)}
              maxLength={80}
              placeholder="Prof. K. Adeyemi"
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>
      </div>

      {/* Mode Switcher */}
      <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
        <button
          type="button"
          onClick={() => setMode('record')}
          className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
            mode === 'record'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Mic className="w-3.5 h-3.5" />
          <span>Record Live Lecture</span>
        </button>
        <button
          type="button"
          onClick={() => setMode('upload')}
          className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
            mode === 'upload'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <FileAudio className="w-3.5 h-3.5" />
          <span>Upload Recording</span>
        </button>
        <button
          type="button"
          onClick={() => setMode('text')}
          className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
            mode === 'text'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <FileText className="w-3.5 h-3.5" />
          <span>Paste Raw Notes</span>
        </button>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="px-4 py-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300 space-y-3"
        >
          <p>{errorMsg}</p>
          {pendingRecording && !processing && (
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <audio controls src={pendingRecording.previewUrl} className="h-9" />
              <button
                type="button"
                onClick={() =>
                  processAudioBlob(
                    pendingRecording.blob,
                    pendingRecording.mimeType,
                    pendingRecording.durationSeconds
                  )
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Retry Convert to Note</span>
              </button>
              <a
                href={pendingRecording.previewUrl}
                download={`lecture-recording-${new Date().toISOString().slice(0, 10)}.${
                  pendingRecording.mimeType.includes('wav') ? 'wav' : 'webm'
                }`}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Audio</span>
              </a>
              {liveCaptions.trim().length >= 10 && (
                <button
                  type="button"
                  onClick={() => {
                    setProcessing(true);
                    setErrorMsg(null);
                    setProcessingStep('Saving live captions as lecture note...');
                    void saveNewNote({
                      transcript: liveCaptions.trim(),
                      suggestedTitle: titleHint.trim() || 'Recorded Lecture Draft',
                      structuredNotes: liveCaptions.trim(),
                      summary: liveCaptions.trim().slice(0, 400),
                      keyTakeaways: [],
                      keyTerms: [],
                      durationSeconds: pendingRecording.durationSeconds,
                    })
                      .catch((saveErr) => {
                        setErrorMsg(
                          saveErr instanceof Error ? saveErr.message : 'Failed to save live caption draft.'
                        );
                      })
                      .finally(() => {
                        setProcessing(false);
                        setProcessingStep('');
                      });
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 rounded-lg cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Save Live Captions as Note</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {processing ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-12 flex flex-col items-center text-center space-y-4">
          <Loader2 className="w-8 h-8 text-blue-700 dark:text-blue-400 animate-spin" />
          <div className="space-y-1">
            <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
              Converting lecture into study notes
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">{processingStep}</p>
          </div>
        </div>
      ) : (
        <>
          {mode === 'record' && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 space-y-8">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2.5">
                    {recordingState === 'recording' && (
                      <span className="w-2.5 h-2.5 rounded-full bg-red-600 animate-pulse" />
                    )}
                    <span className="text-sm font-medium text-slate-700 dark:text-slate-300">
                      {recordingState === 'idle'
                        ? 'Microphone Ready'
                        : recordingState === 'recording'
                          ? 'Recording Lecturer Speech'
                          : 'Recording Paused'}
                    </span>
                  </div>
                  <div className="font-mono text-4xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 tabular-nums">
                    {formatClock(elapsedSeconds)}
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  {recordingState === 'idle' ? (
                    <button
                      type="button"
                      onClick={startRecording}
                      className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Mic className="w-4 h-4" />
                      <span>Start Recording</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={togglePause}
                        className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        {recordingState === 'recording' ? (
                          <>
                            <Pause className="w-4 h-4" />
                            <span>Pause</span>
                          </>
                        ) : (
                          <>
                            <Play className="w-4 h-4" />
                            <span>Resume</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={stopAndTranscribe}
                        className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Square className="w-4 h-4" />
                        <span>Finish &amp; Convert to Notes</span>
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Real-Time Audio Level Visualizer */}
              <div className="h-24 flex items-center justify-between gap-1.5 px-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                {waveformLevels.map((lvl, idx) => (
                  <div
                    key={idx}
                    className={`flex-1 rounded-sm transition-all duration-100 ${
                      recordingState === 'recording'
                        ? 'bg-blue-700 dark:bg-blue-500'
                        : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                    style={{ height: `${Math.min(100, Math.max(8, lvl))}%` }}
                  />
                ))}
              </div>

              {liveCaptions && (
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Live Caption Preview (Full audio is transcribed and structured on finish)
                  </p>
                  <p className="text-sm text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-4 max-h-40 overflow-y-auto leading-relaxed">
                    {liveCaptions}
                  </p>
                </div>
              )}
            </div>
          )}

          {mode === 'upload' && (
            <form
              onSubmit={handleUploadSubmit}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 space-y-6"
            >
              <label className="block border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-600 dark:hover:border-blue-500 rounded-xl p-10 text-center cursor-pointer transition-colors">
                <input
                  type="file"
                  accept="audio/*,.mp3,.wav,.m4a,.webm,.ogg"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                  className="hidden"
                />
                <Upload className="w-8 h-8 mx-auto text-slate-400 mb-3" />
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  {selectedFile
                    ? `${selectedFile.name} (${(selectedFile.size / (1024 * 1024)).toFixed(2)} MB)`
                    : 'Choose an audio recording (.mp3, .wav, .m4a, .webm)'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Up to 18 MB per lecture audio file
                </p>
              </label>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={!selectedFile}
                  className="px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                >
                  Transcribe &amp; Generate Notes
                </button>
              </div>
            </form>
          )}

          {mode === 'text' && (
            <form
              onSubmit={handleTextSubmit}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 space-y-4"
            >
              <label className="block text-sm font-medium text-slate-800 dark:text-slate-200">
                Paste rough lecture notes or transcript
              </label>
              <textarea
                rows={10}
                value={rawLectureText}
                onChange={(e) => setRawLectureText(e.target.value)}
                placeholder="Paste what the lecturer explained in class today and LectureNote AI will organize it into structured notes, key takeaways, and quiz-ready terms..."
                className="w-full p-4 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={rawLectureText.trim().length < 20}
                  className="px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                >
                  Structure &amp; Summarize Notes
                </button>
              </div>
            </form>
          )}
        </>
      )}
    </div>
  );
}
