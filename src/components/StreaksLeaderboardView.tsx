import React, { useMemo, useState } from 'react';
import {
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  Award,
  BellRing,
  Check,
  Flame,
  Loader2,
  Search,
  Shield,
  Trophy,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { formatLocalDate, getRecent7Days, recordStudyActivity } from '../lib/streakEngine';
import type { PublicProfile, StudyPact } from '../types';

interface StreaksLeaderboardViewProps {
  profile: PublicProfile;
  discoverableProfiles: PublicProfile[];
  studyPacts: StudyPact[];
  onNotify: (msg: string) => void;
}

export function StreaksLeaderboardView({
  profile,
  discoverableProfiles,
  studyPacts,
  onNotify,
}: StreaksLeaderboardViewProps) {
  const [friendSearch, setFriendSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [checkingIn, setCheckingIn] = useState(false);

  const today = formatLocalDate();
  const recent7Days = useMemo(() => getRecent7Days(), []);
  const activePacts = useMemo(
    () => studyPacts.filter((p) => p.status === 'active'),
    [studyPacts]
  );
  const incomingPacts = useMemo(
    () => studyPacts.filter((p) => p.status === 'pending' && p.partnerUid === profile.uid),
    [studyPacts, profile.uid]
  );

  const sortedLeaderboard = useMemo(() => {
    return [...discoverableProfiles].sort((a, b) => {
      if (b.currentStreak !== a.currentStreak) return b.currentStreak - a.currentStreak;
      if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
      return b.longestStreak - a.longestStreak;
    });
  }, [discoverableProfiles]);

  const searchMatches = useMemo(() => {
    const q = friendSearch.trim().toLowerCase().replace(/^@/, '');
    if (!q) return [];
    return discoverableProfiles
      .filter((p) => p.uid !== profile.uid)
      .filter(
        (p) =>
          p.username.toLowerCase().includes(q) ||
          p.displayName.toLowerCase().includes(q)
      )
      .slice(0, 5);
  }, [discoverableProfiles, friendSearch, profile.uid]);

  const hasPactWith = (otherUid: string) =>
    studyPacts.some(
      (p) => p.memberUids.includes(otherUid) && p.status !== 'declined'
    );

  const handleDailyCheckIn = async () => {
    setCheckingIn(true);
    try {
      const { newStreak, earnedShield } = await recordStudyActivity({
        profile,
        activePacts,
        pointsEarned: 15,
      });
      onNotify(
        `Daily study review logged! ${newStreak}-day streak active (+15 XP${
          earnedShield ? ' · +1 Streak Shield earned!' : ''
        }).`
      );
    } finally {
      setCheckingIn(false);
    }
  };

  const handleInvitePact = async (partner: PublicProfile) => {
    if (hasPactWith(partner.uid)) {
      onNotify(`You already have a Study Pact with @${partner.username}.`);
      return;
    }
    const sortedUids = [profile.uid, partner.uid].sort();
    const pactId = `${sortedUids[0]}_${sortedUids[1]}`;
    setBusyId(partner.uid);
    try {
      await setDoc(doc(db, 'studyPacts', pactId), {
        memberUids: sortedUids,
        initiatorUid: profile.uid,
        partnerUid: partner.uid,
        initiatorUsername: profile.username,
        initiatorDisplayName: profile.displayName.slice(0, 50),
        partnerUsername: partner.username,
        partnerDisplayName: partner.displayName.slice(0, 50),
        status: 'pending',
        pactStreak: 0,
        longestPactStreak: 0,
        initiatorLastStudyDate: profile.lastStudyDate === today ? today : '',
        partnerLastStudyDate: '',
        lastCompletedDate: '',
        lastNudgedBy: '',
        lastNudgedAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setFriendSearch('');
      onNotify(`Sent Duo Study Pact invite to @${partner.username}!`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `studyPacts/${pactId}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleRespondPact = async (pactId: string, nextStatus: 'active' | 'declined') => {
    setBusyId(pactId);
    try {
      await updateDoc(doc(db, 'studyPacts', pactId), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      onNotify(
        nextStatus === 'active'
          ? 'Duo Study Pact activated! Study today to build your shared streak.'
          : 'Study Pact invite declined.'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `studyPacts/${pactId}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleSendNudge = async (pact: StudyPact, partnerUsername: string) => {
    setBusyId(pact.id);
    try {
      await updateDoc(doc(db, 'studyPacts', pact.id), {
        lastNudgedBy: profile.uid,
        lastNudgedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      onNotify(`Sent a gentle study nudge to @${partnerUsername}!`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `studyPacts/${pact.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const studiedToday = profile.lastStudyDate === today;

  return (
    <div className="max-w-6xl mx-auto p-6 lg:p-10 space-y-10">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-2">
          <p className="text-xs font-medium text-amber-700 dark:text-amber-400">
            Daily Consistency · Duo Study Pacts &amp; Scholar Leaderboard
          </p>
          <h1 className="font-display text-3xl font-semibold text-slate-900 dark:text-slate-100">
            Study Streaks &amp; Leaderboard
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Keep your daily streak alive by recording lectures, summarizing notes, or completing
            quizzes—and pair with friends in a Duo Study Pact.
          </p>
        </div>

        <button
          type="button"
          onClick={handleDailyCheckIn}
          disabled={checkingIn}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-amber-600 hover:bg-amber-700 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {checkingIn ? <Loader2 className="w-4 h-4 animate-spin" /> : <Flame className="w-4 h-4" />}
          <span>{studiedToday ? 'Log Bonus Review (+15 XP)' : 'Check In Today (+15 XP)'}</span>
        </button>
      </div>

      {/* Personal Streak Overview Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Current Streak</span>
            <Flame className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          </div>
          <p className="font-mono text-3xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
            {profile.currentStreak}d
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {studiedToday ? 'Completed today' : 'Study today to extend'}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Best Streak</span>
            <Trophy className="w-4 h-4 text-blue-700 dark:text-blue-400" />
          </div>
          <p className="font-mono text-3xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
            {profile.longestStreak}d
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">Personal record</p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Streak Shields</span>
            <Shield className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
          </div>
          <p className="font-mono text-3xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
            {profile.streakShields} / 2
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">Earned every 7-day streak</p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Scholar XP</span>
            <Award className="w-4 h-4 text-blue-700 dark:text-blue-400" />
          </div>
          <p className="font-mono text-3xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
            {profile.totalPoints.toLocaleString()}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {profile.notesCount} lecture notes
          </p>
        </div>
      </section>

      {/* 7-Day Activity Consistency Strip */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-0.5">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            7-Day Study Consistency
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Every study day locks in your streak and powers your Duo Study Pacts.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          {recent7Days.map((day) => {
            const active = (profile.weeklyStudyDays || []).includes(day.date);
            return (
              <div key={day.date} className="flex flex-col items-center gap-1">
                <div
                  className={`w-9 h-9 rounded-lg flex items-center justify-center border text-xs font-mono ${
                    active
                      ? 'bg-amber-500 border-amber-600 text-white font-semibold'
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-400'
                  }`}
                >
                  {active ? <Check className="w-4 h-4" /> : '—'}
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">{day.label}</span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Duo Study Pacts Section */}
      <section className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-blue-700 dark:text-blue-400" />
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Duo Study Pacts (Shared Friend Streaks)
            </h2>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={friendSearch}
              onChange={(e) => setFriendSearch(e.target.value)}
              placeholder="Invite friend by @username..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            {searchMatches.length > 0 && (
              <div className="absolute left-0 right-0 top-full mt-1 z-20 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-lg divide-y divide-slate-200 dark:divide-slate-800">
                {searchMatches.map((person) => (
                  <div
                    key={person.uid}
                    className="px-3 py-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                        {person.displayName}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500 truncate">
                        @{person.username}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busyId === person.uid || hasPactWith(person.uid)}
                      onClick={() => handleInvitePact(person)}
                      className="px-2.5 py-1 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md whitespace-nowrap cursor-pointer"
                    >
                      {hasPactWith(person.uid) ? 'Connected' : 'Invite'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Pending Pact Invites */}
        {incomingPacts.length > 0 && (
          <div className="space-y-2">
            {incomingPacts.map((pact) => (
              <div
                key={pact.id}
                className="bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 rounded-xl px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-0.5">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    Study Pact invite from{' '}
                    <span className="font-mono font-semibold">@{pact.initiatorUsername}</span>
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Keep a shared daily study streak together—both partners check in daily to grow
                    the pact streak.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleRespondPact(pact.id, 'declined')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Decline</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRespondPact(pact.id, 'active')}
                    className="inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Accept Pact</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Active Study Pacts Grid */}
        {activePacts.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-center space-y-1">
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
              No active Duo Study Pacts yet
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Search a classmate by <span className="font-mono">@username</span> above or invite
              someone directly from the leaderboard below.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {activePacts.map((pact) => {
              const isInitiator = pact.initiatorUid === profile.uid;
              const partnerName = isInitiator ? pact.partnerDisplayName : pact.initiatorDisplayName;
              const partnerHandle = isInitiator ? pact.partnerUsername : pact.initiatorUsername;
              const myStudiedToday =
                (isInitiator ? pact.initiatorLastStudyDate : pact.partnerLastStudyDate) === today;
              const partnerStudiedToday =
                (isInitiator ? pact.partnerLastStudyDate : pact.initiatorLastStudyDate) === today;
              const partnerNudgedMe =
                pact.lastNudgedBy && pact.lastNudgedBy !== profile.uid;

              return (
                <div
                  key={pact.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Duo Pact with <span className="font-mono">@{partnerHandle}</span>
                      </p>
                      <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                        {profile.displayName.split(' ')[0]} &times; {partnerName.split(' ')[0]}
                      </h3>
                    </div>
                    <div className="text-right">
                      <p className="font-mono text-2xl font-semibold text-amber-600 dark:text-amber-400 tabular-nums">
                        {pact.pactStreak}d
                      </p>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        Best: {pact.longestPactStreak}d
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                      <p className="text-slate-500">You</p>
                      <p
                        className={`font-medium ${
                          myStudiedToday
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {myStudiedToday ? 'Studied today' : 'Pending today'}
                      </p>
                    </div>
                    <div className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                      <p className="text-slate-500 font-mono">@{partnerHandle}</p>
                      <p
                        className={`font-medium ${
                          partnerStudiedToday
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {partnerStudiedToday ? 'Studied today' : 'Waiting today'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {myStudiedToday && partnerStudiedToday
                        ? 'Today locked in together!'
                        : partnerNudgedMe && !myStudiedToday
                          ? `@${partnerHandle} nudged you to study!`
                          : partnerStudiedToday && !myStudiedToday
                            ? 'Your turn to extend the pact!'
                            : 'Remind your partner to check in'}
                    </span>
                    {!partnerStudiedToday && (
                      <button
                        type="button"
                        disabled={busyId === pact.id}
                        onClick={() => handleSendNudge(pact, partnerHandle)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-lg cursor-pointer"
                      >
                        <BellRing className="w-3.5 h-3.5" />
                        <span>Nudge</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Global Scholar Streak Leaderboard */}
      <section className="space-y-4">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <Trophy className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Scholar Streak Leaderboard ({sortedLeaderboard.length})
            </h2>
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Ranked by active streak days &amp; Scholar XP
          </span>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4 w-14">Rank</th>
                <th className="py-3 px-4">Scholar</th>
                <th className="py-3 px-4 hidden md:table-cell">Focus</th>
                <th className="py-3 px-4 text-right">Streak</th>
                <th className="py-3 px-4 text-right hidden sm:table-cell">Best</th>
                <th className="py-3 px-4 text-right">Scholar XP</th>
                <th className="py-3 px-4 text-right">Study Pact</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {sortedLeaderboard.map((scholar, index) => {
                const isSelf = scholar.uid === profile.uid;
                const connected = hasPactWith(scholar.uid);
                return (
                  <tr
                    key={scholar.uid}
                    className={
                      isSelf
                        ? 'bg-blue-50/70 dark:bg-blue-950/30'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }
                  >
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-600 dark:text-slate-400 tabular-nums">
                      #{index + 1}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900 dark:text-slate-100">
                        {scholar.displayName} {isSelf ? '(You)' : ''}
                      </p>
                      <p className="font-mono text-xs text-slate-500 dark:text-slate-400">
                        @{scholar.username}
                      </p>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 hidden md:table-cell">
                      {scholar.major || 'General Studies'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold text-amber-700 dark:text-amber-400 tabular-nums">
                      {scholar.currentStreak}d
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs text-slate-600 dark:text-slate-400 tabular-nums hidden sm:table-cell">
                      {scholar.longestStreak}d
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                      {scholar.totalPoints.toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {isSelf ? (
                        <span className="text-xs text-slate-400">—</span>
                      ) : connected ? (
                        <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                          In Pact
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={busyId === scholar.uid}
                          onClick={() => handleInvitePact(scholar)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 rounded-md cursor-pointer"
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          <span>Invite</span>
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
