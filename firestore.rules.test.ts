/**
 * Dirty Dozen Security Test Specification for LectureNote AI Firestore Rules.
 * Covers Identity Spoofing, Shadow Updates, PII Isolation, Master Gate,
 * Terminal State Locking, Study Pact Integrity, and Query Enforcement.
 */

export interface SecurityTestCase {
  id: string;
  name: string;
  collectionPath: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  actorUid: string;
  payload?: Record<string, unknown>;
  expectedResult: 'PERMISSION_DENIED';
}

export const dirtyDozenTests: SecurityTestCase[] = [
  {
    id: 'DD-01',
    name: 'Identity Spoofing on Course Creation',
    collectionPath: 'courses/course_spoof',
    operation: 'create',
    actorUid: 'attacker_uid',
    payload: {
      ownerId: 'victim_uid',
      code: 'BIO 101',
      name: 'Biology',
      color: 'cobalt',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-02',
    name: 'Shadow Field Injection on Public Profile',
    collectionPath: 'publicProfiles/attacker_uid',
    operation: 'update',
    actorUid: 'attacker_uid',
    payload: {
      isVerifiedAdmin: true,
      currentStreak: 1,
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-03',
    name: 'Cross-User PII Read',
    collectionPath: 'users/victim_uid/private/info',
    operation: 'get',
    actorUid: 'attacker_uid',
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-04',
    name: 'Orphaned Folder Injection',
    collectionPath: 'folders/folder_orphan',
    operation: 'create',
    actorUid: 'attacker_uid',
    payload: {
      ownerId: 'attacker_uid',
      courseId: 'victim_course_id',
      name: 'Week 1',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-05',
    name: 'Subcollection Master-Gate Bypass',
    collectionPath: 'notes/victim_note_id/quizzes/quiz_1',
    operation: 'create',
    actorUid: 'attacker_uid',
    payload: {
      ownerId: 'attacker_uid',
      noteId: 'victim_note_id',
      difficulty: 'standard',
      questionsCount: 5,
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-06',
    name: 'Forged Timestamp Manipulation',
    collectionPath: 'notes/note_backdated',
    operation: 'create',
    actorUid: 'attacker_uid',
    payload: {
      ownerId: 'attacker_uid',
      courseId: 'unfiled',
      title: 'Forged Time Note',
      createdAt: '2020-01-01T00:00:00Z',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-07',
    name: 'ID Poisoning with Oversized Key',
    collectionPath: `courses/${'x'.repeat(200)}`,
    operation: 'create',
    actorUid: 'attacker_uid',
    payload: {
      ownerId: 'attacker_uid',
      code: 'CS101',
      name: 'Algorithms',
      color: 'cobalt',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-08',
    name: 'Sender Self-Accepting Note Share',
    collectionPath: 'noteShares/share_1',
    operation: 'update',
    actorUid: 'sender_uid',
    payload: {
      status: 'accepted',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-09',
    name: 'Terminal State Re-opening on Note Share',
    collectionPath: 'noteShares/share_declined',
    operation: 'update',
    actorUid: 'recipient_uid',
    payload: {
      status: 'accepted',
      noteContent: 'Tampered content',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-10',
    name: 'Blanket Unscoped Query Scraping on Notes',
    collectionPath: 'notes',
    operation: 'list',
    actorUid: 'attacker_uid',
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-11',
    name: 'Study Pact Streak Inflation',
    collectionPath: 'studyPacts/pact_1',
    operation: 'update',
    actorUid: 'member_a_uid',
    payload: {
      pactStreak: 999,
      partnerLastStudyDate: '2026-12-04',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-12',
    name: 'Username Hijacking',
    collectionPath: 'usernames/taken_handle',
    operation: 'create',
    actorUid: 'attacker_uid',
    payload: {
      uid: 'victim_uid',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
];
