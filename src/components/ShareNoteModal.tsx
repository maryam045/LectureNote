import React, { useMemo, useState } from 'react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { Check, Loader2, Search, Send, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { Course, LectureNote, PublicProfile } from '../types';

interface ShareNoteModalProps {
  note: LectureNote;
  courses: Course[];
  currentProfile: PublicProfile;
  discoverableProfiles: PublicProfile[];
  onClose: () => void;
  onShared: (recipientUsername: string) => void;
}

export function ShareNoteModal({
  note,
  courses,
  currentProfile,
  discoverableProfiles,
  onClose,
  onShared,
}: ShareNoteModalProps) {
  const [queryText, setQueryText] = useState('');
  const [selectedRecipient, setSelectedRecipient] = useState<PublicProfile | null>(null);
  const [personalMessage, setPersonalMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const matchingProfiles = useMemo(() => {
    const q = queryText.trim().toLowerCase().replace(/^@/, '');
    return discoverableProfiles
      .filter((p) => p.uid !== currentProfile.uid)
      .filter((p) => {
        if (!q) return true;
        return (
          p.username.toLowerCase().includes(q) ||
          p.displayName.toLowerCase().includes(q)
        );
      })
      .slice(0, 8);
  }, [discoverableProfiles, queryText, currentProfile.uid]);

  const courseName = useMemo(() => {
    const c = courses.find((item) => item.id === note.courseId);
    return c ? `${c.code} · ${c.name}` : 'Unfiled Lecture';
  }, [courses, note.courseId]);

  const handleSendShare = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRecipient) return;
    setSending(true);
    setErrorMsg(null);
    try {
      await addDoc(collection(db, 'noteShares'), {
        senderUid: currentProfile.uid,
        senderUsername: currentProfile.username,
        senderDisplayName: currentProfile.displayName.slice(0, 50),
        recipientUid: selectedRecipient.uid,
        recipientUsername: selectedRecipient.username,
        noteId: note.id,
        noteTitle: note.title.slice(0, 140),
        courseName: courseName.slice(0, 80),
        noteContent: note.content.slice(0, 79000),
        noteTranscript: note.transcript.slice(0, 59000),
        noteSummary: note.summary.slice(0, 14500),
        keyTakeaways: (note.keyTakeaways || []).slice(0, 12),
        keyTerms: (note.keyTerms || []).slice(0, 20),
        personalMessage: personalMessage.trim().slice(0, 280),
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      onShared(selectedRecipient.username);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send note share request.');
      handleFirestoreError(err, OperationType.CREATE, 'noteShares');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="max-w-lg w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-medium text-blue-700 dark:text-blue-400">
              Share Lecture Note
            </p>
            <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
              Send &ldquo;{note.title}&rdquo;
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="p-2 text-slate-500 hover:text-slate-900 dark:hover:text-white rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSendShare} className="space-y-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Search classmate by @username
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={queryText}
                onChange={(e) => setQueryText(e.target.value)}
                placeholder="Search @username or name..."
                className="w-full pl-9 pr-3 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div className="max-h-52 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
            {matchingProfiles.length === 0 ? (
              <p className="p-4 text-sm text-slate-500 dark:text-slate-400 text-center">
                No matching classmates found yet. Ask your friend to sign in and claim their @username.
              </p>
            ) : (
              matchingProfiles.map((person) => {
                const isSelected = selectedRecipient?.uid === person.uid;
                return (
                  <button
                    key={person.uid}
                    type="button"
                    onClick={() => setSelectedRecipient(person)}
                    className={`w-full px-4 py-3 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-blue-50 dark:bg-blue-950/40'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {person.displayName}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        <span className="font-mono">@{person.username}</span>
                        {person.major ? ` · ${person.major}` : ''}
                      </p>
                    </div>
                    {isSelected && (
                      <Check className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" />
                    )}
                  </button>
                );
              })
            )}
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Note to recipient (optional)
            </label>
            <textarea
              rows={2}
              maxLength={280}
              value={personalMessage}
              onChange={(e) => setPersonalMessage(e.target.value)}
              placeholder="Here are today's lecture notes—check section 2 for the midterm hints!"
              className="w-full p-3 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
            />
          </div>

          {errorMsg && (
            <p className="text-xs text-red-700 dark:text-red-400">{errorMsg}</p>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!selectedRecipient || sending}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg cursor-pointer"
            >
              {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              <span>{sending ? 'Sending...' : 'Send Request'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
