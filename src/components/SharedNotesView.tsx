import React, { useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { Check, Inbox, Loader2, Send, Trash2, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { recordStudyActivity } from '../lib/streakEngine';
import type { Course, NoteShareRequest, PublicProfile, StudyPact } from '../types';

interface SharedNotesViewProps {
  profile: PublicProfile;
  courses: Course[];
  incomingShares: NoteShareRequest[];
  outgoingShares: NoteShareRequest[];
  activePacts: StudyPact[];
  onAcceptedNoteOpen: (newNoteId: string) => void;
  onNotify: (msg: string) => void;
}

export function SharedNotesView({
  profile,
  courses,
  incomingShares,
  outgoingShares,
  activePacts,
  onAcceptedNoteOpen,
  onNotify,
}: SharedNotesViewProps) {
  const [targetCourseByShare, setTargetCourseByShare] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const pendingIncoming = incomingShares.filter((s) => s.status === 'pending');
  const historyIncoming = incomingShares.filter((s) => s.status !== 'pending');

  const handleAcceptShare = async (share: NoteShareRequest) => {
    setBusyId(share.id);
    const chosenCourseId = targetCourseByShare[share.id] || courses[0]?.id || 'unfiled';
    try {
      await updateDoc(doc(db, 'noteShares', share.id), {
        status: 'accepted',
        updatedAt: serverTimestamp(),
      });

      const createdNoteRef = await addDoc(collection(db, 'notes'), {
        ownerId: profile.uid,
        courseId: chosenCourseId,
        folderId: '',
        title: share.noteTitle.slice(0, 140),
        lecturer: '',
        durationSeconds: 0,
        transcript: (share.noteTranscript || '').slice(0, 59000),
        content: (share.noteContent || '').slice(0, 79000),
        summary: (share.noteSummary || '').slice(0, 14500),
        keyTakeaways: (share.keyTakeaways || []).slice(0, 12),
        keyTerms: (share.keyTerms || []).slice(0, 20),
        sharedFromUsername: share.senderUsername,
        sourceShareId: share.id,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await recordStudyActivity({
        profile,
        activePacts,
        pointsEarned: 15,
        notesDelta: 1,
      });

      onNotify(`Accepted "${share.noteTitle}" from @${share.senderUsername}.`);
      onAcceptedNoteOpen(createdNoteRef.id);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `noteShares/${share.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleDeclineShare = async (share: NoteShareRequest) => {
    setBusyId(share.id);
    try {
      await updateDoc(doc(db, 'noteShares', share.id), {
        status: 'declined',
        updatedAt: serverTimestamp(),
      });
      onNotify(`Declined share request from @${share.senderUsername}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `noteShares/${share.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelOutgoing = async (shareId: string) => {
    setBusyId(shareId);
    try {
      await deleteDoc(doc(db, 'noteShares', shareId));
      onNotify('Cancelled pending share request.');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `noteShares/${shareId}`);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="max-w-5xl mx-auto p-6 lg:p-10 space-y-10">
      <div className="space-y-2">
        <p className="text-xs font-medium text-blue-700 dark:text-blue-400">
          Peer Note Exchange · Your handle:{' '}
          <span className="font-mono">@{profile.username}</span>
        </p>
        <h1 className="font-display text-3xl font-semibold text-slate-900 dark:text-slate-100">
          Shared Lecture Notes
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Accept incoming lecture notes sent to your <span className="font-mono">@username</span>{' '}
          and save them directly into your course folders.
        </p>
      </div>

      {/* Incoming Pending Requests */}
      <section className="space-y-4">
        <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2.5">
          <Inbox className="w-4 h-4 text-blue-700 dark:text-blue-400" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Incoming Requests ({pendingIncoming.length})
          </h2>
        </div>

        {pendingIncoming.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-2">
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
              No pending note share requests
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Share your handle <span className="font-mono">@{profile.username}</span> with
              classmates so they can send you notes from lectures you missed.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {pendingIncoming.map((share) => (
              <div
                key={share.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="space-y-1">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      From{' '}
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {share.senderDisplayName}
                      </span>{' '}
                      (<span className="font-mono">@{share.senderUsername}</span>) ·{' '}
                      {share.courseName || 'Lecture Note'}
                    </p>
                    <h3 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
                      {share.noteTitle}
                    </h3>
                  </div>

                  <span className="text-xs font-medium text-amber-700 dark:text-amber-400 shrink-0">
                    Pending Acceptance
                  </span>
                </div>

                {share.personalMessage && (
                  <p className="text-sm text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-4 py-2.5 italic">
                    &ldquo;{share.personalMessage}&rdquo;
                  </p>
                )}

                {share.noteSummary && (
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed line-clamp-3">
                    {share.noteSummary}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-2">
                    <label className="text-xs text-slate-600 dark:text-slate-400">
                      Save into course:
                    </label>
                    <select
                      value={targetCourseByShare[share.id] || courses[0]?.id || 'unfiled'}
                      onChange={(e) =>
                        setTargetCourseByShare((prev) => ({ ...prev, [share.id]: e.target.value }))
                      }
                      className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    >
                      <option value="unfiled">Unfiled</option>
                      {courses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.code} — {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busyId === share.id}
                      onClick={() => handleDeclineShare(share)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Decline</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyId === share.id}
                      onClick={() => handleAcceptShare(share)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg cursor-pointer"
                    >
                      {busyId === share.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Check className="w-3.5 h-3.5" />
                      )}
                      <span>Accept &amp; Add to Library</span>
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Sent Share Requests & History */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        <section className="space-y-3">
          <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
            <Send className="w-4 h-4 text-slate-500" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Sent by You ({outgoingShares.length})
            </h2>
          </div>
          {outgoingShares.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Open any lecture note and click &ldquo;Share Note&rdquo; to send it to a classmate.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900">
              {outgoingShares.map((s) => (
                <div key={s.id} className="px-4 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {s.noteTitle}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      To <span className="font-mono">@{s.recipientUsername}</span> ·{' '}
                      <span
                        className={
                          s.status === 'accepted'
                            ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                            : s.status === 'declined'
                              ? 'text-slate-500'
                              : 'text-amber-700 dark:text-amber-400 font-medium'
                        }
                      >
                        {s.status === 'accepted'
                          ? 'Accepted'
                          : s.status === 'declined'
                            ? 'Declined'
                            : 'Pending'}
                      </span>
                    </p>
                  </div>
                  {s.status === 'pending' && (
                    <button
                      type="button"
                      onClick={() => handleCancelOutgoing(s.id)}
                      title="Cancel request"
                      className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 border-b border-slate-200 dark:border-slate-800 pb-2">
            Received History ({historyIncoming.length})
          </h2>
          {historyIncoming.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Accepted or declined notes will appear here.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900">
              {historyIncoming.map((s) => (
                <div key={s.id} className="px-4 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {s.noteTitle}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      From <span className="font-mono">@{s.senderUsername}</span> ·{' '}
                      <span
                        className={
                          s.status === 'accepted'
                            ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                            : 'text-slate-500'
                        }
                      >
                        {s.status === 'accepted' ? 'Saved to Library' : 'Declined'}
                      </span>
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
