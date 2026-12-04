import React, { useEffect, useRef, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  BookOpen,
  CheckCircle2,
  Download,
  Edit3,
  HelpCircle,
  Lightbulb,
  Loader2,
  MessageSquare,
  Printer,
  Save,
  Send,
  Share2,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  askClassAi,
  explainConcept,
  generateQuiz,
  summarizeLecture,
  synthesizeStudyBriefAudio,
} from '../lib/api';
import { downloadNoteAsMarkdown, downloadNoteAsText } from '../lib/downloadNote';
import { formatLocalDate, recordStudyActivity } from '../lib/streakEngine';
import type {
  Course,
  Folder,
  LectureNote,
  NoteChatMessage,
  NoteQuiz,
  PublicProfile,
  QuizDifficulty,
  StudyPact,
} from '../types';
import { MarkdownRenderer } from './MarkdownRenderer';

interface NoteWorkspaceProps {
  note: LectureNote;
  courses: Course[];
  folders: Folder[];
  profile: PublicProfile;
  activePacts: StudyPact[];
  onOpenShareModal: () => void;
  onNoteDeleted: () => void;
  onNotify: (msg: string) => void;
}

type DocViewTab = 'notes' | 'edit' | 'transcript';
type StudioTab = 'summary' | 'explain' | 'quiz' | 'chat';

function formatDuration(sec: number): string {
  if (!sec || sec <= 0) return 'Written note';
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return mins > 0 ? `${mins}m ${rem}s` : `${rem}s`;
}

export function NoteWorkspace({
  note,
  courses,
  folders,
  profile,
  activePacts,
  onOpenShareModal,
  onNoteDeleted,
  onNotify,
}: NoteWorkspaceProps) {
  const [docTab, setDocTab] = useState<DocViewTab>('notes');
  const [studioTab, setStudioTab] = useState<StudioTab>('summary');

  // Edit Note state
  const [draftTitle, setDraftTitle] = useState(note.title);
  const [draftLecturer, setDraftLecturer] = useState(note.lecturer);
  const [draftContent, setDraftContent] = useState(note.content);
  const [savingEdit, setSavingEdit] = useState(false);

  // Summary + TTS state
  const [summarizing, setSummarizing] = useState(false);
  const [ttsLoading, setTtsLoading] = useState(false);
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Explain state
  const [conceptInput, setConceptInput] = useState('');
  const [explainLevel, setExplainLevel] = useState<'intuitive' | 'detailed' | 'exam'>('intuitive');
  const [explaining, setExplaining] = useState(false);
  const [explanationResult, setExplanationResult] = useState('');

  // Quiz state
  const [quizzes, setQuizzes] = useState<NoteQuiz[]>([]);
  const [quizDifficulty, setQuizDifficulty] = useState<QuizDifficulty>('standard');
  const [quizCount, setQuizCount] = useState<5 | 10>(5);
  const [generatingQuiz, setGeneratingQuiz] = useState(false);
  const [activeQuizId, setActiveQuizId] = useState<string | null>(null);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<number, number>>({});
  const [submittingQuiz, setSubmittingQuiz] = useState(false);

  // Chat Q&A state
  const [chatMessages, setChatMessages] = useState<NoteChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [sendingChat, setSendingChat] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [downloadMenuOpen, setDownloadMenuOpen] = useState(false);

  useEffect(() => {
    setDraftTitle(note.title);
    setDraftLecturer(note.lecturer);
    setDraftContent(note.content);
    setDocTab('notes');
    setExplanationResult('');
    setSelectedAnswers({});
    setAiError(null);
    if (audioRef.current) {
      audioRef.current.pause();
      setIsPlayingAudio(false);
    }
  }, [note.id]);

  // Listen to quizzes subcollection
  useEffect(() => {
    const q = query(
      collection(db, 'notes', note.id, 'quizzes'),
      where('ownerId', '==', profile.uid)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<NoteQuiz, 'id'>) }))
          .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        setQuizzes(list);
        if (list.length > 0) {
          setActiveQuizId((prev) => (prev && list.some((i) => i.id === prev) ? prev : list[0].id));
        } else {
          setActiveQuizId(null);
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `notes/${note.id}/quizzes`)
    );
    return unsub;
  }, [note.id, profile.uid]);

  // Listen to chatMessages subcollection
  useEffect(() => {
    const q = query(
      collection(db, 'notes', note.id, 'chatMessages'),
      where('ownerId', '==', profile.uid)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<NoteChatMessage, 'id'>) }))
          .sort((a, b) => (a.createdAt?.toMillis?.() || 0) - (b.createdAt?.toMillis?.() || 0));
        setChatMessages(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `notes/${note.id}/chatMessages`)
    );
    return unsub;
  }, [note.id, profile.uid]);

  const currentCourse = courses.find((c) => c.id === note.courseId);
  const currentCourseLabel = currentCourse ? `${currentCourse.code} · ${currentCourse.name}` : 'Unfiled';
  const availableFolders = folders.filter((f) => f.courseId === note.courseId);
  const currentFolder = folders.find((f) => f.id === note.folderId);

  const handleOrganizeChange = async (nextCourseId: string, nextFolderId: string) => {
    try {
      await updateDoc(doc(db, 'notes', note.id), {
        courseId: nextCourseId,
        folderId: nextFolderId,
        updatedAt: serverTimestamp(),
      });
      onNotify('Note organization updated.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `notes/${note.id}`);
    }
  };

  const handleSaveEdit = async () => {
    if (!draftTitle.trim()) return;
    setSavingEdit(true);
    try {
      await updateDoc(doc(db, 'notes', note.id), {
        title: draftTitle.trim().slice(0, 140),
        lecturer: draftLecturer.trim().slice(0, 80),
        content: draftContent.slice(0, 79000),
        updatedAt: serverTimestamp(),
      });
      setDocTab('notes');
      onNotify('Lecture notes saved.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `notes/${note.id}`);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteNote = async () => {
    try {
      await deleteDoc(doc(db, 'notes', note.id));
      await updateDoc(doc(db, 'publicProfiles', profile.uid), {
        notesCount: Math.max(0, profile.notesCount - 1),
        updatedAt: serverTimestamp(),
      });
      onNotify('Lecture note deleted.');
      onNoteDeleted();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `notes/${note.id}`);
    }
  };

  const handleRefreshSummary = async () => {
    setSummarizing(true);
    setAiError(null);
    try {
      const res = await summarizeLecture({
        title: note.title,
        courseName: currentCourseLabel,
        content: note.content,
        transcript: note.transcript,
      });
      await updateDoc(doc(db, 'notes', note.id), {
        summary: res.summary.slice(0, 14500),
        keyTakeaways: res.keyTakeaways.slice(0, 12),
        keyTerms: res.keyTerms.slice(0, 20),
        updatedAt: serverTimestamp(),
      });
      await recordStudyActivity({ profile, activePacts, pointsEarned: 15 });
      onNotify('AI Summary updated (+15 Scholar XP).');
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to summarize lecture.');
    } finally {
      setSummarizing(false);
    }
  };

  const handlePlayAudioBrief = async () => {
    if (isPlayingAudio && audioRef.current) {
      audioRef.current.pause();
      setIsPlayingAudio(false);
      return;
    }
    const briefText =
      note.summary ||
      note.content.slice(0, 1200) ||
      'No summary is available yet for this lecture.';
    setTtsLoading(true);
    setAiError(null);
    try {
      const { audioBase64 } = await synthesizeStudyBriefAudio({
        text: `${note.title}. ${briefText}`.slice(0, 1450),
      });
      const audio = new Audio(`data:audio/wav;base64,${audioBase64}`);
      audioRef.current = audio;
      audio.onended = () => setIsPlayingAudio(false);
      await audio.play();
      setIsPlayingAudio(true);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to play audio study brief.');
    } finally {
      setTtsLoading(false);
    }
  };

  const handleExplain = async (conceptOverride?: string) => {
    const targetConcept = (conceptOverride ?? conceptInput).trim();
    if (conceptOverride) setConceptInput(conceptOverride);
    setExplaining(true);
    setAiError(null);
    try {
      const res = await explainConcept({
        title: note.title,
        courseName: currentCourseLabel,
        content: note.content || note.transcript,
        concept: targetConcept || 'Core principles covered in this lecture',
        level: explainLevel,
      });
      setExplanationResult(res.explanation);
      await recordStudyActivity({ profile, activePacts, pointsEarned: 10 });
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to explain concept.');
    } finally {
      setExplaining(false);
    }
  };

  const handleGenerateQuiz = async () => {
    setGeneratingQuiz(true);
    setAiError(null);
    setSelectedAnswers({});
    try {
      const { questions } = await generateQuiz({
        title: note.title,
        courseName: currentCourseLabel,
        content: note.content,
        transcript: note.transcript,
        difficulty: quizDifficulty,
        count: quizCount,
      });

      const ref = await addDoc(collection(db, 'notes', note.id, 'quizzes'), {
        ownerId: profile.uid,
        noteId: note.id,
        difficulty: quizDifficulty,
        questionsCount: questions.length,
        questions,
        isCompleted: false,
        score: -1,
        completedDate: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setActiveQuizId(ref.id);
      onNotify(`Generated ${questions.length}-question practice quiz.`);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to generate quiz.');
    } finally {
      setGeneratingQuiz(false);
    }
  };

  const activeQuiz = quizzes.find((q) => q.id === activeQuizId) || null;

  const handleSubmitQuiz = async () => {
    if (!activeQuiz) return;
    setSubmittingQuiz(true);
    let correct = 0;
    activeQuiz.questions.forEach((q, idx) => {
      if (selectedAnswers[idx] === q.correctIndex) correct += 1;
    });
    try {
      await updateDoc(doc(db, 'notes', note.id, 'quizzes', activeQuiz.id), {
        isCompleted: true,
        score: correct,
        completedDate: formatLocalDate(),
        updatedAt: serverTimestamp(),
      });
      const xp = 25 + correct * 5;
      const { newStreak, earnedShield } = await recordStudyActivity({
        profile,
        activePacts,
        pointsEarned: xp,
      });
      onNotify(
        `Quiz graded: ${correct}/${activeQuiz.questions.length} (+${xp} XP · ${newStreak}d streak${
          earnedShield ? ' · +1 Streak Shield!' : ''
        })`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `notes/${note.id}/quizzes/${activeQuiz.id}`);
    } finally {
      setSubmittingQuiz(false);
    }
  };

  const handleSendChat = async (questionOverride?: string) => {
    const qText = (questionOverride ?? chatInput).trim();
    if (!qText || sendingChat) return;
    setChatInput('');
    setSendingChat(true);
    setAiError(null);

    try {
      await addDoc(collection(db, 'notes', note.id, 'chatMessages'), {
        ownerId: profile.uid,
        noteId: note.id,
        role: 'user',
        text: qText.slice(0, 11500),
        createdAt: serverTimestamp(),
      });

      const history = chatMessages.slice(-8).map((m) => ({ role: m.role, text: m.text }));
      const { answer } = await askClassAi({
        title: note.title,
        courseName: currentCourseLabel,
        content: note.content,
        transcript: note.transcript,
        history,
        question: qText,
      });

      await addDoc(collection(db, 'notes', note.id, 'chatMessages'), {
        ownerId: profile.uid,
        noteId: note.id,
        role: 'assistant',
        text: answer.slice(0, 11500) || 'I could not formulate an answer from this note.',
        createdAt: serverTimestamp(),
      });

      await recordStudyActivity({ profile, activePacts, pointsEarned: 10 });
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to get AI response.');
    } finally {
      setSendingChat(false);
    }
  };

  const createdLabel = note.createdAt?.toDate
    ? note.createdAt.toDate().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    : 'Today';

  return (
    <div className="h-full flex flex-col">
      {/* Top Note Header & Unboxed Metadata */}
      <div className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-medium text-blue-700 dark:text-blue-400">
                {currentCourseLabel}
              </span>
              {currentFolder && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{currentFolder.name}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{formatDuration(note.durationSeconds)}</span>
              <span aria-hidden="true">·</span>
              <span>{createdLabel}</span>
              {note.lecturer && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{note.lecturer}</span>
                </>
              )}
              {note.sharedFromUsername && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-emerald-700 dark:text-emerald-400">
                    Shared by @{note.sharedFromUsername}
                  </span>
                </>
              )}
            </div>
            <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-slate-100 truncate">
              {note.title}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0 no-print">
            <select
              aria-label="Course assignment"
              value={note.courseId}
              onChange={(e) => handleOrganizeChange(e.target.value, '')}
              className="px-2.5 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-300"
            >
              <option value="unfiled">Unfiled</option>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code}
                </option>
              ))}
            </select>

            {availableFolders.length > 0 && (
              <select
                aria-label="Folder assignment"
                value={note.folderId}
                onChange={(e) => handleOrganizeChange(note.courseId, e.target.value)}
                className="px-2.5 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-300"
              >
                <option value="">Course Root</option>
                {availableFolders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            )}

            <div className="relative">
              <button
                type="button"
                onClick={() => setDownloadMenuOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download</span>
              </button>
              {downloadMenuOpen && (
                <div className="absolute right-0 top-full mt-1.5 w-48 z-30 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-lg py-1 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      downloadNoteAsMarkdown({
                        note,
                        courseLabel: currentCourseLabel,
                        folderLabel: currentFolder?.name,
                      });
                      setDownloadMenuOpen(false);
                      onNotify('Downloaded note as Markdown (.md).');
                    }}
                    className="w-full px-3.5 py-2 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Download Markdown (.md)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      downloadNoteAsText({
                        note,
                        courseLabel: currentCourseLabel,
                        folderLabel: currentFolder?.name,
                      });
                      setDownloadMenuOpen(false);
                      onNotify('Downloaded note as Plain Text (.txt).');
                    }}
                    className="w-full px-3.5 py-2 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Download Text (.txt)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDownloadMenuOpen(false);
                      window.print();
                    }}
                    className="w-full px-3.5 py-2 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Print / Save as PDF</span>
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onOpenShareModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Share Note</span>
            </button>

            <button
              type="button"
              onClick={handleDeleteNote}
              title="Delete note"
              className="p-2 text-slate-500 hover:text-red-600 dark:hover:text-red-400 border border-slate-200 dark:border-slate-800 rounded-lg transition-colors cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Main Split: Left Lecture Document / Right AI Study Studio */}
      <div className="flex-1 grid grid-cols-1 xl:grid-cols-12 min-h-0">
        {/* Left Pane: Written Notes / Edit / Transcript */}
        <section className="xl:col-span-7 border-b xl:border-b-0 xl:border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 flex flex-col min-h-0">
          <div className="px-6 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-lg">
              <button
                type="button"
                onClick={() => setDocTab('notes')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  docTab === 'notes'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Written Notes</span>
              </button>
              <button
                type="button"
                onClick={() => setDocTab('edit')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  docTab === 'edit'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Edit</span>
              </button>
              <button
                type="button"
                onClick={() => setDocTab('transcript')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  docTab === 'transcript'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                <span>Speech Transcript</span>
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-6 lg:p-8">
            {docTab === 'notes' && <MarkdownRenderer content={note.content} />}

            {docTab === 'edit' && (
              <div className="space-y-4 max-w-2xl">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                      Lecture Title
                    </label>
                    <input
                      type="text"
                      value={draftTitle}
                      onChange={(e) => setDraftTitle(e.target.value)}
                      maxLength={140}
                      className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                      Lecturer
                    </label>
                    <input
                      type="text"
                      value={draftLecturer}
                      onChange={(e) => setDraftLecturer(e.target.value)}
                      maxLength={80}
                      className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    Markdown Notes
                  </label>
                  <textarea
                    rows={18}
                    value={draftContent}
                    onChange={(e) => setDraftContent(e.target.value)}
                    className="w-full p-4 font-mono text-xs leading-relaxed bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setDocTab('notes')}
                    className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveEdit}
                    disabled={savingEdit}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{savingEdit ? 'Saving...' : 'Save Changes'}</span>
                  </button>
                </div>
              </div>
            )}

            {docTab === 'transcript' && (
              <div className="max-w-[68ch] space-y-3">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Verbatim Speech Capture
                </p>
                {note.transcript ? (
                  <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
                    {note.transcript}
                  </p>
                ) : (
                  <p className="text-sm text-slate-500 dark:text-slate-400 italic">
                    No speech transcript was attached to this note.
                  </p>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Right Pane: AI Study Studio */}
        <section className="xl:col-span-5 bg-slate-50 dark:bg-slate-900/60 flex flex-col min-h-0">
          <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-1 overflow-x-auto">
            <button
              type="button"
              onClick={() => setStudioTab('summary')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                studioTab === 'summary'
                  ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Summary</span>
            </button>
            <button
              type="button"
              onClick={() => setStudioTab('explain')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                studioTab === 'explain'
                  ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              <Lightbulb className="w-3.5 h-3.5" />
              <span>Explain</span>
            </button>
            <button
              type="button"
              onClick={() => setStudioTab('quiz')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                studioTab === 'quiz'
                  ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span>Quiz ({quizzes.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setStudioTab('chat')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                studioTab === 'chat'
                  ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Ask Class AI</span>
            </button>
          </div>

          {aiError && (
            <div className="mx-5 mt-4 p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
              {aiError}
            </div>
          )}

          <div className="flex-1 overflow-y-auto p-5 lg:p-6 space-y-6">
            {/* TAB 1: SUMMARY & AUDIO STUDY BRIEF */}
            {studioTab === 'summary' && (
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={handlePlayAudioBrief}
                    disabled={ttsLoading}
                    className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                  >
                    {ttsLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : isPlayingAudio ? (
                      <VolumeX className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
                    )}
                    <span>
                      {ttsLoading
                        ? 'Preparing Audio...'
                        : isPlayingAudio
                          ? 'Stop Audio Brief'
                          : 'Listen to Study Brief'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={handleRefreshSummary}
                    disabled={summarizing}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                  >
                    {summarizing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>{note.summary ? 'Regenerate Summary' : 'Summarize Lecture'}</span>
                  </button>
                </div>

                <div className="space-y-2">
                  <h2 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Executive Summary
                  </h2>
                  <p className="text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                    {note.summary ||
                      'Click "Summarize Lecture" to generate a concise synthesis of this class.'}
                  </p>
                </div>

                {note.keyTakeaways && note.keyTakeaways.length > 0 && (
                  <div className="space-y-2.5 pt-4 border-t border-slate-200 dark:border-slate-800">
                    <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      Key Takeaways
                    </h3>
                    <ul className="space-y-2 text-sm text-slate-700 dark:text-slate-300 list-disc pl-4">
                      {note.keyTakeaways.map((item, i) => (
                        <li key={i} className="leading-relaxed">
                          {item}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {note.keyTerms && note.keyTerms.length > 0 && (
                  <div className="space-y-2.5 pt-4 border-t border-slate-200 dark:border-slate-800">
                    <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      Key Vocabulary &amp; Concepts (Click to Explain)
                    </h3>
                    <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900">
                      {note.keyTerms.map((term, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => {
                            setStudioTab('explain');
                            void handleExplain(term.split(':')[0] || term);
                          }}
                          className="w-full px-4 py-2.5 text-left text-xs leading-relaxed text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
                        >
                          {term}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: EXPLAIN CONCEPT */}
            {studioTab === 'explain' && (
              <div className="space-y-5">
                <div className="space-y-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    What concept from this lecture should AI break down?
                  </label>
                  <input
                    type="text"
                    value={conceptInput}
                    onChange={(e) => setConceptInput(e.target.value)}
                    placeholder="e.g., Chemiosmotic gradient or Big-O recurrence"
                    className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                      {(['intuitive', 'detailed', 'exam'] as const).map((lvl) => (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() => setExplainLevel(lvl)}
                          className={`px-2.5 py-1 text-xs font-medium rounded-md capitalize transition-colors cursor-pointer ${
                            explainLevel === lvl
                              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {lvl === 'exam' ? 'Exam Ready' : lvl}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => handleExplain()}
                      disabled={explaining}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg cursor-pointer"
                    >
                      {explaining && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>Explain Concept</span>
                    </button>
                  </div>
                </div>

                {explanationResult ? (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                    <MarkdownRenderer content={explanationResult} />
                  </div>
                ) : (
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    Enter any topic from class—or leave it blank to explain the most challenging core
                    mechanism in this lecture.
                  </p>
                )}
              </div>
            )}

            {/* TAB 3: PRACTICE QUIZZES */}
            {studioTab === 'quiz' && (
              <div className="space-y-6">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <select
                      aria-label="Quiz difficulty"
                      value={quizDifficulty}
                      onChange={(e) => setQuizDifficulty(e.target.value as QuizDifficulty)}
                      className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    >
                      <option value="foundational">Foundational</option>
                      <option value="standard">Exam Standard</option>
                      <option value="challenge">Challenge</option>
                    </select>

                    <select
                      aria-label="Question count"
                      value={quizCount}
                      onChange={(e) => setQuizCount(Number(e.target.value) === 10 ? 10 : 5)}
                      className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    >
                      <option value={5}>5 Questions</option>
                      <option value={10}>10 Questions</option>
                    </select>

                    <button
                      type="button"
                      onClick={handleGenerateQuiz}
                      disabled={generatingQuiz}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg cursor-pointer"
                    >
                      {generatingQuiz && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>New Quiz</span>
                    </button>
                  </div>

                  {quizzes.length > 1 && (
                    <div className="flex items-center gap-2 overflow-x-auto pt-2 border-t border-slate-200 dark:border-slate-800">
                      {quizzes.map((qz, idx) => (
                        <button
                          key={qz.id}
                          type="button"
                          onClick={() => {
                            setActiveQuizId(qz.id);
                            setSelectedAnswers({});
                          }}
                          className={`px-2.5 py-1 text-xs font-mono tabular-nums rounded-md whitespace-nowrap cursor-pointer ${
                            qz.id === activeQuizId
                              ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          Quiz #{quizzes.length - idx}
                          {qz.isCompleted ? ` (${qz.score}/${qz.questionsCount})` : ''}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {activeQuiz ? (
                  <div className="space-y-5">
                    {activeQuiz.isCompleted && (
                      <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 flex items-center justify-between">
                        <div className="space-y-0.5">
                          <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                            Completed · {activeQuiz.difficulty}
                          </p>
                          <p className="font-mono text-lg font-semibold text-emerald-900 dark:text-emerald-200 tabular-nums">
                            Score: {activeQuiz.score} / {activeQuiz.questions.length}
                          </p>
                        </div>
                      </div>
                    )}

                    {activeQuiz.questions.map((q, qIdx) => {
                      const chosen = selectedAnswers[qIdx];
                      const showFeedback = activeQuiz.isCompleted;
                      return (
                        <div
                          key={qIdx}
                          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                            <span className="font-mono tabular-nums">
                              Question {qIdx + 1} of {activeQuiz.questions.length}
                            </span>
                            <span>{q.topicTag}</span>
                          </div>
                          <p className="text-sm font-medium text-slate-900 dark:text-slate-100 leading-snug">
                            {q.prompt}
                          </p>
                          <div className="space-y-2">
                            {q.options.map((opt, oIdx) => {
                              const isChosen = chosen === oIdx;
                              const isCorrectOpt = q.correctIndex === oIdx;
                              let stateClass =
                                'border-slate-200 dark:border-slate-700 hover:border-blue-500';
                              if (showFeedback) {
                                if (isCorrectOpt) {
                                  stateClass =
                                    'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200';
                                } else if (isChosen && !isCorrectOpt) {
                                  stateClass =
                                    'border-red-500 bg-red-50 dark:bg-red-950/30 text-red-900 dark:text-red-200';
                                }
                              } else if (isChosen) {
                                stateClass =
                                  'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-900 dark:text-blue-200';
                              }

                              return (
                                <button
                                  key={oIdx}
                                  type="button"
                                  disabled={showFeedback}
                                  onClick={() =>
                                    setSelectedAnswers((prev) => ({ ...prev, [qIdx]: oIdx }))
                                  }
                                  className={`w-full px-3.5 py-2.5 text-left text-xs rounded-lg border flex items-center justify-between gap-2 transition-colors cursor-pointer disabled:cursor-default ${stateClass}`}
                                >
                                  <span>{opt}</span>
                                  {showFeedback && isCorrectOpt && (
                                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                  )}
                                  {showFeedback && isChosen && !isCorrectOpt && (
                                    <XCircle className="w-4 h-4 text-red-600 shrink-0" />
                                  )}
                                </button>
                              );
                            })}
                          </div>
                          {showFeedback && q.explanation && (
                            <p className="text-xs text-slate-600 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800 leading-relaxed">
                              {q.explanation}
                            </p>
                          )}
                        </div>
                      );
                    })}

                    {!activeQuiz.isCompleted && (
                      <button
                        type="button"
                        onClick={handleSubmitQuiz}
                        disabled={
                          submittingQuiz ||
                          Object.keys(selectedAnswers).length < activeQuiz.questions.length
                        }
                        className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg cursor-pointer"
                      >
                        {submittingQuiz
                          ? 'Grading Quiz...'
                          : `Submit Answers (${Object.keys(selectedAnswers).length}/${activeQuiz.questions.length})`}
                      </button>
                    )}
                  </div>
                ) : (
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    Generate a practice quiz from this lecture to test your recall and earn Scholar
                    XP toward your daily streak.
                  </p>
                )}
              </div>
            )}

            {/* TAB 4: ASK AI ABOUT CLASS */}
            {studioTab === 'chat' && (
              <div className="flex flex-col h-full min-h-[420px] space-y-4">
                {chatMessages.length === 0 && (
                  <div className="space-y-3">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Ask anything about what was taught in this class. Answers stay grounded in your
                      lecture notes and transcript.
                    </p>
                    <div className="space-y-2">
                      {[
                        'What are the most likely exam questions from this lecture?',
                        'Summarize the main argument in 3 simple bullet points.',
                        'Did the lecturer mention any common mistakes or edge cases?',
                      ].map((prompt, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => handleSendChat(prompt)}
                          className="w-full text-left px-3.5 py-2.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-500 rounded-lg text-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex-1 space-y-3 overflow-y-auto pr-1">
                  {chatMessages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`p-3.5 rounded-xl text-sm ${
                        msg.role === 'user'
                          ? 'bg-blue-700 text-white ml-8'
                          : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 mr-4'
                      }`}
                    >
                      {msg.role === 'user' ? (
                        <p className="leading-relaxed">{msg.text}</p>
                      ) : (
                        <MarkdownRenderer content={msg.text} />
                      )}
                    </div>
                  ))}
                  {sendingChat && (
                    <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 px-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Reviewing lecture notes...</span>
                    </div>
                  )}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleSendChat();
                  }}
                  className="flex items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-800"
                >
                  <input
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder="Ask a question about what was taught..."
                    className="flex-1 px-3.5 py-2.5 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                  <button
                    type="submit"
                    disabled={!chatInput.trim() || sendingChat}
                    aria-label="Send question"
                    className="p-2.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white rounded-lg cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </form>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
