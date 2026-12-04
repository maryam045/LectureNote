import type { Timestamp } from 'firebase/firestore';

export const USERNAME_REGEX = /^[a-z0-9_]{3,20}$/;
export const MAX_TITLE_LENGTH = 140;
export const MAX_COURSE_NAME_LENGTH = 80;
export const MAX_COURSE_CODE_LENGTH = 20;
export const MAX_FOLDER_NAME_LENGTH = 80;
export const MAX_MESSAGE_LENGTH = 280;

export type CourseColor = 'cobalt' | 'emerald' | 'amber' | 'indigo' | 'slate';
export type QuizDifficulty = 'foundational' | 'standard' | 'challenge';

export interface PublicProfile {
  uid: string;
  username: string;
  displayName: string;
  major: string;
  isDiscoverable: boolean;
  currentStreak: number;
  longestStreak: number;
  totalPoints: number;
  streakShields: number;
  lastStudyDate: string;
  weeklyStudyDays: string[];
  notesCount: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface PrivateUserInfo {
  uid: string;
  email: string;
  dailyGoalMinutes: number;
  theme: 'light' | 'dark';
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Course {
  id: string;
  ownerId: string;
  code: string;
  name: string;
  color: CourseColor;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Folder {
  id: string;
  ownerId: string;
  courseId: string;
  name: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface LectureNote {
  id: string;
  ownerId: string;
  courseId: string;
  folderId: string;
  title: string;
  lecturer: string;
  durationSeconds: number;
  transcript: string;
  content: string;
  summary: string;
  keyTakeaways: string[];
  keyTerms: string[];
  sharedFromUsername: string;
  sourceShareId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface QuizQuestion {
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  topicTag: string;
}

export interface NoteQuiz {
  id: string;
  ownerId: string;
  noteId: string;
  difficulty: QuizDifficulty;
  questionsCount: number;
  questions: QuizQuestion[];
  isCompleted: boolean;
  score: number;
  completedDate: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface NoteChatMessage {
  id: string;
  ownerId: string;
  noteId: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt?: Timestamp;
}

export interface NoteShareRequest {
  id: string;
  senderUid: string;
  senderUsername: string;
  senderDisplayName: string;
  recipientUid: string;
  recipientUsername: string;
  noteId: string;
  noteTitle: string;
  courseName: string;
  noteContent: string;
  noteTranscript: string;
  noteSummary: string;
  keyTakeaways: string[];
  keyTerms: string[];
  personalMessage: string;
  status: 'pending' | 'accepted' | 'declined';
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface StudyPact {
  id: string;
  memberUids: string[];
  initiatorUid: string;
  partnerUid: string;
  initiatorUsername: string;
  initiatorDisplayName: string;
  partnerUsername: string;
  partnerDisplayName: string;
  status: 'pending' | 'active' | 'declined';
  pactStreak: number;
  longestPactStreak: number;
  initiatorLastStudyDate: string;
  partnerLastStudyDate: string;
  lastCompletedDate: string;
  lastNudgedBy: string;
  lastNudgedAt?: Timestamp;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}
