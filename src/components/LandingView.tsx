import React from 'react';
import {
  ArrowRight,
  BookOpen,
  Flame,
  Mic,
  Share2,
  Sparkles,
  Users,
} from 'lucide-react';

interface LandingViewProps {
  onSignIn: () => void;
  signingIn: boolean;
  authError: string | null;
}

export function LandingView({ onSignIn, signingIn, authError }: LandingViewProps) {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-950/90 backdrop-blur sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="font-display text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
          >
            LectureNote AI
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-400">
            <a
              href="#capture"
              className="hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              Capture
            </a>
            <a
              href="#organize"
              className="hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              Organize
            </a>
            <a
              href="#study-ai"
              className="hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              Study AI
            </a>
            <a
              href="#streaks"
              className="hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              Streaks
            </a>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={onSignIn}
              disabled={signingIn}
              className="px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {signingIn ? 'Signing in...' : 'Sign in with Google'}
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="max-w-7xl mx-auto px-6 pt-12 pb-20 space-y-20">
        {/* Hero Split Section */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-between py-2 space-y-8">
            <div className="space-y-5">
              <p className="text-xs font-medium tracking-wide text-blue-700 dark:text-blue-400">
                Academic Lecture Studio · Speech to Mastery
              </p>
              <h1
                className="font-display font-semibold tracking-tight text-slate-900 dark:text-slate-100 leading-[1.08]"
                style={{ fontSize: 'clamp(2.25rem, 4vw, 3.6rem)', textWrap: 'balance' }}
              >
                Turn every spoken lecture into structured mastery.
              </h1>
              <p className="text-base leading-relaxed text-slate-600 dark:text-slate-400 max-w-xl">
                Record live lectures, convert your lecturer&apos;s speech into clean course notes,
                generate practice quizzes, ask class-grounded AI questions, share notes by{' '}
                <span className="font-mono text-slate-800 dark:text-slate-200">@username</span>, and
                keep duo study streaks alive with classmates.
              </p>
            </div>

            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={onSignIn}
                  disabled={signingIn}
                  className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <span>{signingIn ? 'Connecting your studio...' : 'Open Your Lecture Studio'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <a
                  href="#streaks"
                  className="px-4 py-3 text-sm font-medium text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap"
                >
                  Explore Study Pacts
                </a>
              </div>

              {authError && (
                <p
                  role="alert"
                  className="text-sm text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-lg px-4 py-2.5"
                >
                  {authError}
                </p>
              )}

              <p className="text-xs text-slate-500 dark:text-slate-400">
                Free Google sign-in · Private course library · Real-time classmate sharing
              </p>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="relative h-full min-h-[320px] rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-200 dark:bg-slate-900">
              <img
                src="/src/assets/images/hero_lecture_studio_1796382724845.jpg"
                alt="Sunlit university desk with bound lecture notebook, pen, and minimalist audio recorder"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-950/15 to-transparent flex items-end p-6">
                <div className="text-white space-y-1">
                  <p className="font-mono text-xs text-slate-200 tabular-nums">
                    Audio Capture · Course Folders · Quiz Engine · Duo Streaks
                  </p>
                  <p className="font-display text-lg font-medium">
                    Built for daily lectures, exam prep, and shared study momentum.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Full-Width 4-Column Capability Strip */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 border-t border-b border-slate-200 dark:border-slate-800 py-8">
          <div id="capture" className="space-y-2">
            <div className="flex items-center gap-2 text-blue-700 dark:text-blue-400">
              <Mic className="w-4 h-4 shrink-0" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                01. Record &amp; Transcribe
              </h2>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Capture live classroom audio or upload lecture recordings and convert speech into
              structured Markdown notes.
            </p>
          </div>

          <div id="organize" className="space-y-2">
            <div className="flex items-center gap-2 text-blue-700 dark:text-blue-400">
              <BookOpen className="w-4 h-4 shrink-0" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                02. Courses &amp; Folders
              </h2>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              File every lecture cleanly by course code, subject, and weekly folder with instant
              cross-library search.
            </p>
          </div>

          <div id="study-ai" className="space-y-2">
            <div className="flex items-center gap-2 text-blue-700 dark:text-blue-400">
              <Sparkles className="w-4 h-4 shrink-0" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                03. Summaries, Quizzes &amp; Q&amp;A
              </h2>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Generate executive summaries, listen to audio briefs, test yourself with quizzes, and
              ask AI questions about class.
            </p>
          </div>

          <div id="streaks" className="space-y-2">
            <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400">
              <Flame className="w-4 h-4 shrink-0" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                04. Share &amp; Duo Streaks
              </h2>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Search classmates by <span className="font-mono">@username</span> to share notes,
              accept incoming requests, and climb the streak leaderboard.
            </p>
          </div>
        </section>

        {/* Social & Streak Spotlight */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-5 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <img
              src="/src/assets/images/empty_study_desk_1796382724405.jpg"
              alt="Neatly organized archival course folders and ruled lecture paper"
              referrerPolicy="no-referrer"
              className="w-full aspect-[4/3] object-cover"
            />
          </div>

          <div className="lg:col-span-7 space-y-6">
            <div className="space-y-3">
              <p className="text-xs font-medium text-amber-700 dark:text-amber-400">
                Collaborative Accountability · Username Sharing &amp; Study Pacts
              </p>
              <h2
                className="font-display text-3xl font-semibold text-slate-900 dark:text-slate-100 leading-tight"
                style={{ textWrap: 'balance' }}
              >
                Never miss a lecture or lose study momentum before finals.
              </h2>
              <p className="text-base text-slate-600 dark:text-slate-400 leading-relaxed">
                Missed Tuesday&apos;s seminar? Search a classmate&apos;s{' '}
                <span className="font-mono text-slate-800 dark:text-slate-200">@username</span> to
                request or receive their full lecture notes and AI quiz directly into your course
                folder. Then pair up in a <strong>Duo Study Pact</strong>—your shared streak grows
                every day you both review notes or complete a quiz.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  <Share2 className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                  <span>Request-Gated Note Sharing</span>
                </div>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Recipients preview the course title and message, then accept directly into any
                  folder or decline cleanly.
                </p>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  <Users className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  <span>Streak Shields &amp; Leaderboard</span>
                </div>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Earn Streak Freeze Shields every 7 days, nudge study partners, and track daily XP
                  on the scholar leaderboard.
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-800 py-8">
        <div className="max-w-7xl mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <span className="font-display text-sm font-semibold text-slate-800 dark:text-slate-200">
            LectureNote AI
          </span>
          <span>Academic Lecture Capture, AI Study Studio &amp; Peer Streak Network</span>
        </div>
      </footer>
    </div>
  );
}
