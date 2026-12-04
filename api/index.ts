import crypto from 'node:crypto';
import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { GoogleGenAI, Type } from '@google/genai';

function resolveFirebaseProjectId(): string {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(currentDir, 'firebase-applet-config.json'),
    path.resolve(currentDir, '..', 'firebase-applet-config.json'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(candidate, 'utf-8'));
        if (typeof parsed.projectId === 'string' && parsed.projectId) {
          return parsed.projectId;
        }
      } catch (err) {
        console.error('Failed to read firebase-applet-config.json:', err);
      }
    }
  }
  return '';
}

const firebaseProjectId = resolveFirebaseProjectId();

function requireGeminiApiKey(): string {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured. Add a valid key in your environment secrets.');
  }
  return apiKey;
}

function getAiClient(): GoogleGenAI {
  return new GoogleGenAI({
    apiKey: requireGeminiApiKey(),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getBetaAiClient(): GoogleGenAI {
  return new GoogleGenAI({
    apiKey: requireGeminiApiKey(),
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// Cache Google's Firebase securetoken public x509 certificates
let cachedCerts: { certs: Record<string, string>; expiresAt: number } | null = null;

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (cachedCerts && cachedCerts.expiresAt > now) {
    return cachedCerts.certs;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error('Unable to fetch Firebase verification certificates.');
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const maxAgeMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600 * 1000;
  const certs = (await resp.json()) as Record<string, string>;
  cachedCerts = { certs, expiresAt: now + maxAgeMs };
  return certs;
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  const json = Buffer.from(padded, 'base64').toString('utf-8');
  return JSON.parse(json) as Record<string, unknown>;
}

async function verifyFirebaseBearerToken(token: string): Promise<string> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed token');
  }
  const [headerSeg, payloadSeg, sigSeg] = parts;
  const header = decodeBase64UrlJson(headerSeg);
  const payload = decodeBase64UrlJson(payloadSeg);

  if (header.alg !== 'RS256' || typeof header.kid !== 'string') {
    throw new Error('Unsupported token header');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Token expired');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Invalid token issued-at time');
  }
  if (firebaseProjectId) {
    const expectedIss = `https://securetoken.google.com/${firebaseProjectId}`;
    if (payload.aud !== firebaseProjectId || payload.iss !== expectedIss) {
      throw new Error('Token project mismatch');
    }
  }
  if (typeof payload.sub !== 'string' || payload.sub.length === 0) {
    throw new Error('Missing token subject');
  }

  const certs = await getFirebasePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('Unknown signing key');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerSeg}.${payloadSeg}`);
  verifier.end();

  const sigBuffer = Buffer.from(sigSeg.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  const valid = verifier.verify(certPem, sigBuffer);
  if (!valid) {
    throw new Error('Invalid token signature');
  }

  return payload.sub;
}

interface AuthenticatedRequest extends express.Request {
  uid?: string;
}

async function requireAuth(
  req: AuthenticatedRequest,
  res: express.Response,
  next: express.NextFunction
) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  try {
    req.uid = await verifyFirebaseBearerToken(token);
    next();
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unauthorized';
    res.status(401).json({ error: `Session verification failed: ${message}` });
  }
}

function isNonRetryableGeminiError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('api_key_invalid') ||
    msg.includes('gemini_api_key is not configured') ||
    msg.includes('permission_denied') ||
    msg.includes('reported as leaked') ||
    msg.includes('resource_exhausted') ||
    msg.includes('"code":403') ||
    msg.includes('"code":429')
  );
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const rawMessage = err instanceof Error ? err.message : String(err);
  const lower = rawMessage.toLowerCase();
  if (lower.includes('gemini_api_key is not configured')) {
    return {
      status: 500,
      message:
        'GEMINI_API_KEY is missing. Add a valid Gemini API key in Secrets or environment variables and restart.',
    };
  }
  if (lower.includes('reported as leaked')) {
    return {
      status: 403,
      message:
        'Your GEMINI_API_KEY was disabled by Google because it was reported as leaked. Generate a new API key in Google AI Studio, replace the GEMINI_API_KEY secret, and retry.',
    };
  }
  if (rawMessage.includes('API_KEY_INVALID') || rawMessage.includes('400')) {
    return {
      status: 400,
      message: 'Gemini request was rejected. Please check your input or GEMINI_API_KEY configuration.',
    };
  }
  if (rawMessage.includes('PERMISSION_DENIED') || rawMessage.includes('403')) {
    return {
      status: 403,
      message: 'Gemini API permission denied. Please verify your GEMINI_API_KEY configuration.',
    };
  }
  if (rawMessage.includes('RESOURCE_EXHAUSTED') || rawMessage.includes('429')) {
    return {
      status: 429,
      message: 'Gemini rate limit reached. Please wait a moment and try again.',
    };
  }
  return {
    status: 500,
    message: rawMessage || 'An unexpected AI error occurred.',
  };
}

const ALLOWED_AUDIO_MIME_TYPES = new Set([
  'audio/webm',
  'audio/mp4',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/ogg',
  'audio/aac',
  'audio/x-m4a',
  'audio/flac',
]);

function cleanMimeType(raw: unknown): string {
  if (typeof raw !== 'string') return 'audio/webm';
  const base = raw.split(';')[0].trim().toLowerCase();
  return ALLOWED_AUDIO_MIME_TYPES.has(base) ? base : 'audio/webm';
}

function clampString(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function safeParseJsonObject(raw: string | undefined): Record<string, unknown> {
  if (!raw) return {};
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    const parsed = JSON.parse(cleaned);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        const sliced = JSON.parse(cleaned.slice(start, end + 1));
        return sliced && typeof sliced === 'object' ? (sliced as Record<string, unknown>) : {};
      } catch {
        return {};
      }
    }
    return {};
  }
}

const structuredNoteSchema = {
  type: Type.OBJECT,
  properties: {
    suggestedTitle: {
      type: Type.STRING,
      description: 'Concise scholarly lecture title (max 80 chars).',
    },
    structuredNotes: {
      type: Type.STRING,
      description:
        'Well-organized lecture notes in clean Markdown with headings, bullet points, definitions, equations/examples, and exam cues.',
    },
    summary: {
      type: Type.STRING,
      description: 'Clear 2-3 sentence executive summary of what was taught in class.',
    },
    keyTakeaways: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Up to 6 essential takeaways from the lecture.',
    },
    keyTerms: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Up to 10 vocabulary items formatted as "Term: Concise definition".',
    },
  },
  required: ['suggestedTitle', 'structuredNotes', 'summary', 'keyTakeaways', 'keyTerms'],
};

const summarySchema = {
  type: Type.OBJECT,
  properties: {
    summary: {
      type: Type.STRING,
      description: 'Comprehensive yet concise synthesis of the lecture notes.',
    },
    keyTakeaways: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Up to 6 core takeaways.',
    },
    keyTerms: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Up to 10 key definitions formatted as "Term: Definition".',
    },
  },
  required: ['summary', 'keyTakeaways', 'keyTerms'],
};

const quizSchema = {
  type: Type.OBJECT,
  properties: {
    questions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          prompt: { type: Type.STRING, description: 'Clear exam-style question.' },
          options: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Exactly 4 distinct answer choices.',
          },
          correctIndex: {
            type: Type.INTEGER,
            description: '0-based index of the single correct option (0 to 3).',
          },
          explanation: {
            type: Type.STRING,
            description: 'Why the correct option is right, grounded in the lecture.',
          },
          topicTag: {
            type: Type.STRING,
            description: 'Short 1-3 word topic label from the lecture.',
          },
        },
        required: ['prompt', 'options', 'correctIndex', 'explanation', 'topicTag'],
      },
    },
  },
  required: ['questions'],
};

export function createApiApp(): express.Express {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // 1. Transcribe recorded or uploaded lecture audio & convert into structured notes
  app.post('/api/lectures/transcribe-and-structure', requireAuth, async (req, res) => {
    try {
      const audioBase64 = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64 : '';
      const mimeType = cleanMimeType(req.body?.mimeType);
      const courseName = clampString(req.body?.courseName, 80) || 'General Lecture';
      const titleHint = clampString(req.body?.titleHint, 120);
      const liveTranscriptHint = clampString(req.body?.liveTranscriptHint, 20000);

      if (!audioBase64 || audioBase64.length < 32) {
        res.status(400).json({ error: 'Audio recording data is required.' });
        return;
      }

      const audioPart = {
        inlineData: {
          mimeType,
          data: audioBase64,
        },
      };

      const ai = getAiClient();
      const betaAi = getBetaAiClient();
      let transcript = '';
      let lastTranscribeError: unknown = null;

      try {
        const transcriptionResponse = await betaAi.models.generateContent({
          model: 'gemini-3.5-transcribe',
          contents: {
            parts: [
              audioPart,
              {
                text: `Transcribe this ${courseName} lecture speech accurately into clear written paragraphs, preserving subject terminology, formulas, and definitions.`,
              },
            ],
          },
        });
        transcript = (transcriptionResponse.text || '').trim();
      } catch (err) {
        if (isNonRetryableGeminiError(err)) {
          throw err;
        }
        lastTranscribeError = err;
        console.info(
          '[transcribe-and-structure] Primary transcription model unavailable, falling back to gemini-4-hydrogen.'
        );
      }

      if (!transcript) {
        try {
          const fallbackResp = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: {
              parts: [
                audioPart,
                {
                  text: `Listen carefully to this ${courseName} lecture audio and transcribe every spoken word accurately into clean paragraphs. Output only the transcript text.`,
                },
              ],
            },
          });
          transcript = (fallbackResp.text || '').trim();
        } catch (fallbackErr) {
          if (isNonRetryableGeminiError(fallbackErr)) {
            throw fallbackErr;
          }
          console.warn(
            '[transcribe-and-structure] gemini-4-hydrogen audio fallback failed:',
            fallbackErr instanceof Error ? fallbackErr.message : fallbackErr
          );
          if (!lastTranscribeError) lastTranscribeError = fallbackErr;
        }
      }

      if (!transcript && liveTranscriptHint) {
        transcript = liveTranscriptHint;
      }

      if (!transcript) {
        if (lastTranscribeError && isNonRetryableGeminiError(lastTranscribeError)) {
          throw lastTranscribeError;
        }
        res.status(422).json({
          error:
            'No clear speech was detected in the recording. Please check your microphone and try again.',
        });
        return;
      }

      const structurePrompt = `Course: ${courseName}
${titleHint ? `Suggested Topic: ${titleHint}` : ''}

Raw Lecture Transcript:
"""
${transcript.slice(0, 45000)}
"""

Convert this lecturer's speech into crisp, student-ready written lecture notes in Markdown, plus an executive summary, key takeaways, and key vocabulary terms.`;

      const structuredResp = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: structurePrompt,
        config: {
          systemInstruction:
            'You are an academic note-taking specialist. Organize spoken university lectures into structured, accurate, exam-ready Markdown notes without inventing facts not present in the transcript.',
          responseMimeType: 'application/json',
          responseSchema: structuredNoteSchema,
        },
      });

      const parsed = safeParseJsonObject(structuredResp.text);
      res.json({
        transcript: transcript.slice(0, 58000),
        suggestedTitle: clampString(parsed.suggestedTitle, 140) || titleHint || 'Untitled Lecture',
        structuredNotes: clampString(parsed.structuredNotes, 78000) || transcript,
        summary: clampString(parsed.summary, 14000) || transcript.slice(0, 400),
        keyTakeaways: Array.isArray(parsed.keyTakeaways)
          ? parsed.keyTakeaways
              .slice(0, 10)
              .map((s: unknown) => clampString(s, 300))
              .filter(Boolean)
          : [],
        keyTerms: Array.isArray(parsed.keyTerms)
          ? parsed.keyTerms
              .slice(0, 16)
              .map((s: unknown) => clampString(s, 300))
              .filter(Boolean)
          : [],
      });
    } catch (err) {
      console.error('[transcribe-and-structure] Error:', err);
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 2. Structure raw typed/pasted lecture speech or notes
  app.post('/api/lectures/structure-text', requireAuth, async (req, res) => {
    try {
      const rawText = clampString(req.body?.rawText, 50000);
      const courseName = clampString(req.body?.courseName, 80) || 'General Lecture';
      const titleHint = clampString(req.body?.titleHint, 120);

      if (rawText.length < 20) {
        res
          .status(400)
          .json({ error: 'Please provide at least a few sentences of lecture notes or transcript.' });
        return;
      }

      const ai = getAiClient();
      const structuredResp = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Course: ${courseName}\n${titleHint ? `Topic: ${titleHint}\n` : ''}\nRaw Lecture Text:\n"""\n${rawText}\n"""`,
        config: {
          systemInstruction:
            'You are an academic note-taking assistant. Transform raw lecture transcripts or rough classroom notes into clean Markdown lecture notes with clear headings, bulleted concepts, an executive summary, key takeaways, and key terms.',
          responseMimeType: 'application/json',
          responseSchema: structuredNoteSchema,
        },
      });

      const parsed = safeParseJsonObject(structuredResp.text);
      res.json({
        transcript: rawText,
        suggestedTitle: clampString(parsed.suggestedTitle, 140) || titleHint || 'Lecture Notes',
        structuredNotes: clampString(parsed.structuredNotes, 78000) || rawText,
        summary: clampString(parsed.summary, 14000) || rawText.slice(0, 400),
        keyTakeaways: Array.isArray(parsed.keyTakeaways)
          ? parsed.keyTakeaways
              .slice(0, 10)
              .map((s: unknown) => clampString(s, 300))
              .filter(Boolean)
          : [],
        keyTerms: Array.isArray(parsed.keyTerms)
          ? parsed.keyTerms
              .slice(0, 16)
              .map((s: unknown) => clampString(s, 300))
              .filter(Boolean)
          : [],
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 3. Summarize lecture notes
  app.post('/api/ai/summarize', requireAuth, async (req, res) => {
    try {
      const title = clampString(req.body?.title, 140);
      const courseName = clampString(req.body?.courseName, 80);
      const content = clampString(req.body?.content, 50000);
      const transcript = clampString(req.body?.transcript, 30000);

      if (!content && !transcript) {
        res.status(400).json({ error: 'Note content is empty.' });
        return;
      }

      const ai = getAiClient();
      const resp = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Title: ${title}\nCourse: ${courseName}\n\nLecture Notes:\n${content}\n\nTranscript:\n${transcript}`,
        config: {
          systemInstruction:
            'Summarize this university lecture clearly for exam revision. Produce a crisp summary paragraph, 4-6 key takeaways, and up to 10 Term: Definition pairs.',
          responseMimeType: 'application/json',
          responseSchema: summarySchema,
        },
      });

      const parsed = safeParseJsonObject(resp.text);
      res.json({
        summary: clampString(parsed.summary, 14000),
        keyTakeaways: Array.isArray(parsed.keyTakeaways)
          ? parsed.keyTakeaways
              .slice(0, 10)
              .map((s: unknown) => clampString(s, 300))
              .filter(Boolean)
          : [],
        keyTerms: Array.isArray(parsed.keyTerms)
          ? parsed.keyTerms
              .slice(0, 16)
              .map((s: unknown) => clampString(s, 300))
              .filter(Boolean)
          : [],
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 4. Explain a concept or section from the lecture notes
  app.post('/api/ai/explain', requireAuth, async (req, res) => {
    try {
      const title = clampString(req.body?.title, 140);
      const courseName = clampString(req.body?.courseName, 80);
      const content = clampString(req.body?.content, 45000);
      const concept = clampString(req.body?.concept, 500);
      const level = clampString(req.body?.level, 20) || 'intuitive';

      if (!content && !concept) {
        res.status(400).json({ error: 'Provide lecture content or a concept to explain.' });
        return;
      }

      const prompt = `Course: ${courseName}
Lecture: ${title}
Explanation Mode: ${level}
Focus Concept: ${concept || 'The core mechanisms and difficult concepts in this lecture'}

Lecture Context:
"""
${content}
"""

Explain this clearly in Markdown with:
1. **Plain-Language Intuition** (everyday analogy)
2. **Step-by-Step Breakdown**
3. **Exam-Ready Precision** (how to state it cleanly on a test)`;

      const ai = getAiClient();
      const resp = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction:
            'You are a patient university teaching fellow. Explain complex lecture concepts accurately and clearly without talking down to the student.',
        },
      });

      res.json({ explanation: (resp.text || '').trim() });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 5. Generate practice questions and quizzes from lecture notes
  app.post('/api/ai/quiz', requireAuth, async (req, res) => {
    try {
      const title = clampString(req.body?.title, 140);
      const courseName = clampString(req.body?.courseName, 80);
      const content = clampString(req.body?.content, 45000);
      const transcript = clampString(req.body?.transcript, 25000);
      const difficulty = ['foundational', 'standard', 'challenge'].includes(req.body?.difficulty)
        ? req.body.difficulty
        : 'standard';
      const count = req.body?.count === 10 ? 10 : 5;

      if (!content && !transcript) {
        res.status(400).json({ error: 'Add lecture notes before generating a quiz.' });
        return;
      }

      const ai = getAiClient();
      const resp = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Generate exactly ${count} ${difficulty}-level multiple-choice practice questions strictly based on this lecture.\n\nCourse: ${courseName}\nTitle: ${title}\n\nNotes:\n${content}\n\nTranscript:\n${transcript}`,
        config: {
          systemInstruction:
            'You create rigorous, fair university practice quizzes. Each question must have 4 plausible options, exactly 1 correct option (correctIndex 0-3), and a concise explanation referencing what was taught in class.',
          responseMimeType: 'application/json',
          responseSchema: quizSchema,
        },
      });

      const parsed = safeParseJsonObject(resp.text);
      const questions = Array.isArray(parsed.questions)
        ? parsed.questions.slice(0, count).map((q: Record<string, unknown>) => {
            const options = Array.isArray(q.options)
              ? q.options.slice(0, 4).map((o) => clampString(o, 250))
              : [];
            while (options.length < 4) options.push('None of the above');
            const idx =
              typeof q.correctIndex === 'number' && q.correctIndex >= 0 && q.correctIndex <= 3
                ? Math.floor(q.correctIndex)
                : 0;
            return {
              prompt: clampString(q.prompt, 550) || 'Review question',
              options,
              correctIndex: idx,
              explanation: clampString(q.explanation, 600),
              topicTag: clampString(q.topicTag, 40) || 'Lecture Core',
            };
          })
        : [];

      if (questions.length === 0) {
        res.status(500).json({ error: 'Could not generate quiz questions from this note.' });
        return;
      }

      res.json({ questions });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 6. Ask AI questions about what was taught in class
  app.post('/api/ai/chat', requireAuth, async (req, res) => {
    try {
      const title = clampString(req.body?.title, 140);
      const courseName = clampString(req.body?.courseName, 80);
      const content = clampString(req.body?.content, 45000);
      const transcript = clampString(req.body?.transcript, 25000);
      const question = clampString(req.body?.question, 2000);
      const history = Array.isArray(req.body?.history) ? req.body.history.slice(-10) : [];

      if (!question) {
        res.status(400).json({ error: 'Please enter a question.' });
        return;
      }

      const historyText = history
        .map(
          (m: { role?: string; text?: string }) =>
            `${m.role === 'assistant' ? 'Tutor' : 'Student'}: ${clampString(m.text, 1000)}`
        )
        .join('\n');

      const prompt = `Course: ${courseName}
Lecture Title: ${title}

Lecture Notes:
"""
${content}
"""

Lecture Speech Transcript:
"""
${transcript}
"""

${historyText ? `Previous Discussion:\n${historyText}\n\n` : ''}Student Question: ${question}`;

      const ai = getAiClient();
      const resp = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction:
            'You are a knowledgeable class tutor for LectureNote AI. Answer the student’s question using the provided lecture notes and transcript first. If the lecture did not cover a detail, explicitly note what was covered in class and then provide helpful academic context. Keep formatting crisp with Markdown.',
        },
      });

      res.json({ answer: (resp.text || '').trim() });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 7. Audio Study Brief (TTS) using gemini-3.8-flash-lite-tts
  app.post('/api/ai/tts', requireAuth, async (req, res) => {
    try {
      const text = clampString(req.body?.text, 1500);
      if (!text) {
        res.status(400).json({ error: 'Text is required for audio playback.' });
        return;
      }

      const ttsAi = getBetaAiClient();
      const response = await ttsAi.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text,
                speechMetadata: {
                  style: 'Clear, warm university study narrator',
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Kore' },
            },
          },
        },
      });

      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        res.status(500).json({ error: 'Audio synthesis did not return audio data.' });
        return;
      }

      res.json({ audioBase64: base64Audio, mimeType: 'audio/wav' });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.use('/api', (req, res) => {
    res.status(404).json({
      error: `API route not found: ${req.method} ${req.originalUrl || req.url}`,
    });
  });

  return app;
}

const apiApp = createApiApp();

export default function handler(req: IncomingMessage, res: ServerResponse) {
  const urlObj = new URL(req.url || '/', 'http://localhost');
  const forwardedPath = urlObj.searchParams.get('__path');

  if (forwardedPath !== null) {
    urlObj.searchParams.delete('__path');
    if (
      urlObj.pathname === '/api/index' ||
      urlObj.pathname === '/api' ||
      urlObj.pathname === '/'
    ) {
      const cleanSubpath = forwardedPath.replace(/^\/+/, '');
      urlObj.pathname = cleanSubpath ? `/api/${cleanSubpath}` : '/api';
    }
    req.url = `${urlObj.pathname}${urlObj.search}`;
  }

  return apiApp(
    req as unknown as Parameters<typeof apiApp>[0],
    res as unknown as Parameters<typeof apiApp>[1]
  );
}
