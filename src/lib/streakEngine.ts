import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { PublicProfile, StudyPact } from '../types';

export function formatLocalDate(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getOffsetDateString(daysOffset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  return formatLocalDate(d);
}

export function getRecent7Days(): { date: string; label: string }[] {
  const days: { date: string; label: string }[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    days.push({
      date: formatLocalDate(d),
      label: d.toLocaleDateString('en-US', { weekday: 'short' }),
    });
  }
  return days;
}

export async function recordStudyActivity(params: {
  profile: PublicProfile;
  activePacts: StudyPact[];
  pointsEarned: number;
  notesDelta?: number;
}): Promise<{ newStreak: number; earnedShield: boolean }> {
  const { profile, activePacts, pointsEarned, notesDelta = 0 } = params;
  const today = formatLocalDate();
  const yesterday = getOffsetDateString(-1);
  const twoDaysAgo = getOffsetDateString(-2);

  let nextStreak = profile.currentStreak;
  let nextShields = profile.streakShields;
  let earnedShield = false;

  if (profile.lastStudyDate === today) {
    nextStreak = Math.max(1, profile.currentStreak);
  } else if (profile.lastStudyDate === yesterday) {
    nextStreak = profile.currentStreak + 1;
  } else if (profile.lastStudyDate === twoDaysAgo && profile.streakShields > 0) {
    // Consume 1 Streak Shield to preserve streak after missing 1 day
    nextStreak = profile.currentStreak + 1;
    nextShields = Math.max(0, profile.streakShields - 1);
  } else {
    nextStreak = 1;
  }

  // Earn a Streak Shield on every 7-day milestone (up to 2)
  if (
    profile.lastStudyDate !== today &&
    nextStreak > 0 &&
    nextStreak % 7 === 0 &&
    nextShields < 2
  ) {
    nextShields = Math.min(2, nextShields + 1);
    earnedShield = true;
  }

  const nextLongest = Math.max(profile.longestStreak, nextStreak);
  const nextPoints = Math.min(10000000, profile.totalPoints + Math.max(0, pointsEarned));
  const nextNotesCount = Math.max(0, profile.notesCount + notesDelta);

  // Keep only dates within the last 7 days (max 7 entries)
  const validWindow = new Set(getRecent7Days().map((d) => d.date));
  const mergedDays = Array.from(
    new Set([...(profile.weeklyStudyDays || []).filter((d) => validWindow.has(d)), today])
  )
    .sort()
    .slice(-7);

  const profilePath = `publicProfiles/${profile.uid}`;
  try {
    await updateDoc(doc(db, 'publicProfiles', profile.uid), {
      currentStreak: nextStreak,
      longestStreak: nextLongest,
      totalPoints: nextPoints,
      streakShields: nextShields,
      lastStudyDate: today,
      weeklyStudyDays: mergedDays,
      notesCount: nextNotesCount,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, profilePath);
  }

  // Update all active Duo Study Pacts where this user is a member
  for (const pact of activePacts) {
    if (pact.status !== 'active') continue;
    const isInitiator = pact.initiatorUid === profile.uid;
    const myLast = isInitiator ? pact.initiatorLastStudyDate : pact.partnerLastStudyDate;
    const partnerLast = isInitiator ? pact.partnerLastStudyDate : pact.initiatorLastStudyDate;

    const bothStudiedToday = partnerLast === today;
    let nextPactStreak = pact.pactStreak;
    let nextCompletedDate = pact.lastCompletedDate;

    if (bothStudiedToday && pact.lastCompletedDate !== today) {
      if (pact.lastCompletedDate === yesterday || pact.pactStreak === 0) {
        nextPactStreak = pact.pactStreak + 1;
      } else {
        nextPactStreak = 1;
      }
      nextCompletedDate = today;
    }

    if (myLast !== today || nextCompletedDate !== pact.lastCompletedDate) {
      const pactPath = `studyPacts/${pact.id}`;
      try {
        await updateDoc(doc(db, 'studyPacts', pact.id), {
          ...(isInitiator ? { initiatorLastStudyDate: today } : { partnerLastStudyDate: today }),
          pactStreak: nextPactStreak,
          longestPactStreak: Math.max(pact.longestPactStreak, nextPactStreak),
          lastCompletedDate: nextCompletedDate,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, pactPath);
      }
    }
  }

  return { newStreak: nextStreak, earnedShield };
}
