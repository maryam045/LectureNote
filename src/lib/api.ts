import { auth } from '../firebase';
import type { QuizDifficulty, QuizQuestion } from '../types';

async function postJson<T>(url: string, body: Record<string, unknown>): Promise<T> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in to use LectureNote AI features.');
  }
  const token = await user.getIdToken();
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });

  const rawText = await res.text().catch(() => '');
  let data: Record<string, unknown> = {};
  try {
    data = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
  } catch {
    data = {};
  }
  if (!res.ok) {
    if (typeof data?.error === 'string' && data.error) {
      throw new Error(data.error);
    }
    const plainSnippet = rawText.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140);
    throw new Error(
      plainSnippet ? `Request failed (${res.status}): ${plainSnippet}` : `Request failed (${res.status})`
    );
  }
  return data as T;
}

export interface StructuredLectureResult {
  transcript: string;
  suggestedTitle: string;
  structuredNotes: string;
  summary: string;
  keyTakeaways: string[];
  keyTerms: string[];
}

export function transcribeAndStructureLecture(payload: {
  audioBase64: string;
  mimeType: string;
  courseName: string;
  titleHint?: string;
  liveTranscriptHint?: string;
}): Promise<StructuredLectureResult> {
  return postJson<StructuredLectureResult>('/api/lectures/transcribe-and-structure', payload);
}

export function structureTextLecture(payload: {
  rawText: string;
  courseName: string;
  titleHint?: string;
}): Promise<StructuredLectureResult> {
  return postJson<StructuredLectureResult>('/api/lectures/structure-text', payload);
}

export function summarizeLecture(payload: {
  title: string;
  courseName: string;
  content: string;
  transcript: string;
}): Promise<{ summary: string; keyTakeaways: string[]; keyTerms: string[] }> {
  return postJson('/api/ai/summarize', payload);
}

export function explainConcept(payload: {
  title: string;
  courseName: string;
  content: string;
  concept: string;
  level: 'intuitive' | 'detailed' | 'exam';
}): Promise<{ explanation: string }> {
  return postJson('/api/ai/explain', payload);
}

export function generateQuiz(payload: {
  title: string;
  courseName: string;
  content: string;
  transcript: string;
  difficulty: QuizDifficulty;
  count: 5 | 10;
}): Promise<{ questions: QuizQuestion[] }> {
  return postJson('/api/ai/quiz', payload);
}

export function askClassAi(payload: {
  title: string;
  courseName: string;
  content: string;
  transcript: string;
  history: { role: 'user' | 'assistant'; text: string }[];
  question: string;
}): Promise<{ answer: string }> {
  return postJson('/api/ai/chat', payload);
}

export function synthesizeStudyBriefAudio(payload: {
  text: string;
}): Promise<{ audioBase64: string; mimeType: string }> {
  return postJson('/api/ai/tts', payload);
}
