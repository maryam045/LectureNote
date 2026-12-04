import React, { useState } from 'react';
import type { User } from 'firebase/auth';
import { doc, getDoc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { Check, Loader2 } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { USERNAME_REGEX } from '../types';

interface UsernameSetupModalProps {
  user: User;
  onComplete: () => void;
}

export function UsernameSetupModal({ user, onComplete }: UsernameSetupModalProps) {
  const defaultHandle = (user.displayName || user.email?.split('@')[0] || 'scholar')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 16);

  const [username, setUsername] = useState(
    defaultHandle.length >= 3 ? defaultHandle : `scholar_${user.uid.slice(0, 4).toLowerCase()}`
  );
  const [displayName, setDisplayName] = useState(user.displayName || 'Student Scholar');
  const [major, setMajor] = useState('');
  const [dailyGoalMinutes, setDailyGoalMinutes] = useState(30);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isAvailable, setIsAvailable] = useState<boolean | null>(null);
  const [checking, setChecking] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const cleanUsername = username.trim().toLowerCase();
  const isUsernameFormatValid = USERNAME_REGEX.test(cleanUsername);

  const handleCheckAvailability = async (candidate: string) => {
    const normalized = candidate.trim().toLowerCase();
    setIsAvailable(null);
    setStatusMessage(null);
    if (!USERNAME_REGEX.test(normalized)) {
      setStatusMessage('Use 3–20 lowercase letters, numbers, or underscores.');
      return false;
    }
    setChecking(true);
    try {
      const snap = await getDoc(doc(db, 'usernames', normalized));
      if (snap.exists()) {
        setIsAvailable(false);
        setStatusMessage(`@${normalized} is already taken. Try another handle.`);
        return false;
      }
      setIsAvailable(true);
      setStatusMessage(`@${normalized} is available.`);
      return true;
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `usernames/${normalized}`);
    } finally {
      setChecking(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isUsernameFormatValid) {
      setStatusMessage('Username must be 3–20 lowercase letters, numbers, or underscores.');
      return;
    }
    if (!displayName.trim()) {
      setStatusMessage('Please enter your display name.');
      return;
    }

    setSubmitting(true);
    setStatusMessage(null);

    try {
      const usernameSnap = await getDoc(doc(db, 'usernames', cleanUsername));
      if (usernameSnap.exists()) {
        setIsAvailable(false);
        setStatusMessage(`@${cleanUsername} was just claimed. Pick another username.`);
        setSubmitting(false);
        return;
      }

      const batch = writeBatch(db);
      const now = serverTimestamp();

      batch.set(doc(db, 'usernames', cleanUsername), {
        uid: user.uid,
        createdAt: now,
      });

      batch.set(doc(db, 'publicProfiles', user.uid), {
        uid: user.uid,
        username: cleanUsername,
        displayName: displayName.trim().slice(0, 50),
        major: major.trim().slice(0, 60),
        isDiscoverable: true,
        currentStreak: 0,
        longestStreak: 0,
        totalPoints: 0,
        streakShields: 0,
        lastStudyDate: '',
        weeklyStudyDays: [],
        notesCount: 0,
        createdAt: now,
        updatedAt: now,
      });

      batch.set(doc(db, 'users', user.uid, 'private', 'info'), {
        uid: user.uid,
        email: (user.email || '').slice(0, 120),
        dailyGoalMinutes: Math.min(480, Math.max(5, Number(dailyGoalMinutes) || 30)),
        theme: 'light',
        createdAt: now,
        updatedAt: now,
      });

      const starterCourseId = `course_${user.uid.slice(0, 8)}_${Date.now()}`;
      batch.set(doc(db, 'courses', starterCourseId), {
        ownerId: user.uid,
        code: 'GEN 101',
        name: 'General Lectures',
        color: 'cobalt',
        createdAt: now,
        updatedAt: now,
      });

      await batch.commit();
      onComplete();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `publicProfiles/${user.uid}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
      <div className="max-w-lg w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 space-y-6">
        <div className="space-y-2">
          <p className="text-xs font-medium text-blue-700 dark:text-blue-400">
            Student Profile Setup
          </p>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-slate-100">
            Claim your scholar username
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Classmates search your <span className="font-mono">@username</span> to share lecture
            notes, invite you into Duo Study Pacts, and cheer your streak on the leaderboard.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="space-y-1.5">
            <label
              htmlFor="username-input"
              className="block text-sm font-medium text-slate-800 dark:text-slate-200"
            >
              Username
            </label>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm text-slate-400">
                  @
                </span>
                <input
                  id="username-input"
                  type="text"
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''));
                    setIsAvailable(null);
                  }}
                  maxLength={20}
                  required
                  className="w-full pl-8 pr-3 py-2.5 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  placeholder="maryam_bio"
                />
              </div>
              <button
                type="button"
                onClick={() => handleCheckAvailability(cleanUsername)}
                disabled={checking || !isUsernameFormatValid}
                className="px-3.5 py-2.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
              >
                {checking ? 'Checking...' : 'Check'}
              </button>
            </div>
            {statusMessage && (
              <p
                className={`text-xs flex items-center gap-1.5 ${
                  isAvailable
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                {isAvailable && <Check className="w-3.5 h-3.5" />}
                <span>{statusMessage}</span>
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="display-name-input"
              className="block text-sm font-medium text-slate-800 dark:text-slate-200"
            >
              Display Name
            </label>
            <input
              id="display-name-input"
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              maxLength={50}
              required
              className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              placeholder="Maryam A."
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="major-input"
                className="block text-sm font-medium text-slate-800 dark:text-slate-200"
              >
                Major or Subject Focus
              </label>
              <input
                id="major-input"
                type="text"
                value={major}
                onChange={(e) => setMajor(e.target.value)}
                maxLength={60}
                className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                placeholder="Computer Science"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="goal-input"
                className="block text-sm font-medium text-slate-800 dark:text-slate-200"
              >
                Daily Study Goal (min)
              </label>
              <input
                id="goal-input"
                type="number"
                min={5}
                max={480}
                value={dailyGoalMinutes}
                onChange={(e) => setDailyGoalMinutes(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || !isUsernameFormatValid}
            className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{submitting ? 'Creating Scholar Profile...' : 'Enter LectureNote AI'}</span>
          </button>
        </form>
      </div>
    </div>
  );
}
