import React, { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  Flame,
  Folder as FolderIcon,
  FolderPlus,
  Inbox,
  LogOut,
  Menu,
  Mic,
  Moon,
  Plus,
  Search,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  signInWithGoogle,
  signOutUser,
} from './firebase';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LandingView } from './components/LandingView';
import { LectureRecorderView } from './components/LectureRecorderView';
import { NoteWorkspace } from './components/NoteWorkspace';
import { SharedNotesView } from './components/SharedNotesView';
import { ShareNoteModal } from './components/ShareNoteModal';
import { StreaksLeaderboardView } from './components/StreaksLeaderboardView';
import { UsernameSetupModal } from './components/UsernameSetupModal';
import type {
  Course,
  CourseColor,
  Folder,
  LectureNote,
  NoteShareRequest,
  PrivateUserInfo,
  PublicProfile,
  StudyPact,
} from './types';

type ActiveSection = 'notes' | 'record' | 'shared' | 'streaks';

const COURSE_COLORS: { id: CourseColor; dotClass: string }[] = [
  { id: 'cobalt', dotClass: 'bg-blue-600' },
  { id: 'emerald', dotClass: 'bg-emerald-600' },
  { id: 'amber', dotClass: 'bg-amber-500' },
  { id: 'indigo', dotClass: 'bg-indigo-600' },
  { id: 'slate', dotClass: 'bg-slate-500' },
];

function LectureStudioApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [profileLoaded, setProfileLoaded] = useState(false);
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [privateInfo, setPrivateInfo] = useState<PrivateUserInfo | null>(null);

  const [courses, setCourses] = useState<Course[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [notes, setNotes] = useState<LectureNote[]>([]);
  const [incomingShares, setIncomingShares] = useState<NoteShareRequest[]>([]);
  const [outgoingShares, setOutgoingShares] = useState<NoteShareRequest[]>([]);
  const [studyPacts, setStudyPacts] = useState<StudyPact[]>([]);
  const [discoverableProfiles, setDiscoverableProfiles] = useState<PublicProfile[]>([]);

  // UI Navigation State
  const [section, setSection] = useState<ActiveSection>('notes');
  const [selectedCourseFilter, setSelectedCourseFilter] = useState<string>('all');
  const [selectedFolderFilter, setSelectedFolderFilter] = useState<string>('');
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedCourses, setExpandedCourses] = useState<Record<string, boolean>>({});
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Course / Folder creation forms
  const [showNewCourseForm, setShowNewCourseForm] = useState(false);
  const [newCourseCode, setNewCourseCode] = useState('');
  const [newCourseName, setNewCourseName] = useState('');
  const [newCourseColor, setNewCourseColor] = useState<CourseColor>('cobalt');
  const [newFolderForCourse, setNewFolderForCourse] = useState<string | null>(null);
  const [newFolderName, setNewFolderName] = useState('');

  const [shareModalNote, setShareModalNote] = useState<LectureNote | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');

  const notify = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 4500);
  };

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  // Listen to Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (!firebaseUser) {
        setProfile(null);
        setPrivateInfo(null);
        setProfileLoaded(false);
      }
    });
    return unsub;
  }, []);

  // Listen to current user's publicProfile & privateInfo
  useEffect(() => {
    if (!user) return;
    setProfileLoaded(false);
    const unsubPub = onSnapshot(
      doc(db, 'publicProfiles', user.uid),
      (snap) => {
        setProfile(snap.exists() ? (snap.data() as PublicProfile) : null);
        setProfileLoaded(true);
      },
      (err) => handleFirestoreError(err, OperationType.GET, `publicProfiles/${user.uid}`)
    );

    const unsubPriv = onSnapshot(
      doc(db, 'users', user.uid, 'private', 'info'),
      (snap) => {
        if (snap.exists()) {
          const info = snap.data() as PrivateUserInfo;
          setPrivateInfo(info);
          if (info.theme === 'dark' || info.theme === 'light') {
            setTheme(info.theme);
          }
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${user.uid}/private/info`)
    );

    return () => {
      unsubPub();
      unsubPriv();
    };
  }, [user]);

  // Listen to workspace collections once authenticated and profile exists
  useEffect(() => {
    if (!user || !profile) return;

    const unsubCourses = onSnapshot(
      query(collection(db, 'courses'), where('ownerId', '==', user.uid)),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Course, 'id'>) }))
          .sort((a, b) => (a.createdAt?.toMillis?.() || 0) - (b.createdAt?.toMillis?.() || 0));
        setCourses(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'courses')
    );

    const unsubFolders = onSnapshot(
      query(collection(db, 'folders'), where('ownerId', '==', user.uid)),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Folder, 'id'>) }))
          .sort((a, b) => a.name.localeCompare(b.name));
        setFolders(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'folders')
    );

    const unsubNotes = onSnapshot(
      query(collection(db, 'notes'), where('ownerId', '==', user.uid)),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<LectureNote, 'id'>) }))
          .sort((a, b) => (b.updatedAt?.toMillis?.() || 0) - (a.updatedAt?.toMillis?.() || 0));
        setNotes(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'notes')
    );

    const unsubIncomingShares = onSnapshot(
      query(collection(db, 'noteShares'), where('recipientUid', '==', user.uid)),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<NoteShareRequest, 'id'>) }))
          .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        setIncomingShares(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'noteShares/incoming')
    );

    const unsubOutgoingShares = onSnapshot(
      query(collection(db, 'noteShares'), where('senderUid', '==', user.uid)),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<NoteShareRequest, 'id'>) }))
          .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        setOutgoingShares(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'noteShares/outgoing')
    );

    const unsubPacts = onSnapshot(
      query(collection(db, 'studyPacts'), where('memberUids', 'array-contains', user.uid)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StudyPact, 'id'>) }));
        setStudyPacts(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'studyPacts')
    );

    const unsubProfiles = onSnapshot(
      query(collection(db, 'publicProfiles'), where('isDiscoverable', '==', true), limit(100)),
      (snap) => {
        setDiscoverableProfiles(snap.docs.map((d) => d.data() as PublicProfile));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'publicProfiles')
    );

    return () => {
      unsubCourses();
      unsubFolders();
      unsubNotes();
      unsubIncomingShares();
      unsubOutgoingShares();
      unsubPacts();
      unsubProfiles();
    };
  }, [user, profile?.uid]);

  const filteredNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return notes.filter((n) => {
      if (selectedCourseFilter !== 'all' && n.courseId !== selectedCourseFilter) return false;
      if (selectedFolderFilter && n.folderId !== selectedFolderFilter) return false;
      if (!q) return true;
      return (
        n.title.toLowerCase().includes(q) ||
        n.content.toLowerCase().includes(q) ||
        n.summary.toLowerCase().includes(q) ||
        n.lecturer.toLowerCase().includes(q)
      );
    });
  }, [notes, selectedCourseFilter, selectedFolderFilter, searchQuery]);

  const activeNote = useMemo(
    () => notes.find((n) => n.id === selectedNoteId) || filteredNotes[0] || null,
    [notes, selectedNoteId, filteredNotes]
  );

  const pendingShareCount = useMemo(
    () => incomingShares.filter((s) => s.status === 'pending').length,
    [incomingShares]
  );
  const pendingPactCount = useMemo(
    () => studyPacts.filter((p) => p.status === 'pending' && p.partnerUid === user?.uid).length,
    [studyPacts, user?.uid]
  );
  const activePacts = useMemo(
    () => studyPacts.filter((p) => p.status === 'active'),
    [studyPacts]
  );

  const handleSignIn = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google sign-in was cancelled.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleToggleTheme = async () => {
    const next = theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    if (user && privateInfo) {
      try {
        await updateDoc(doc(db, 'users', user.uid, 'private', 'info'), {
          theme: next,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}/private/info`);
      }
    }
  };

  const handleCreateCourse = async (code: string, name: string, color: CourseColor = 'cobalt'): Promise<string> => {
    if (!user) return 'unfiled';
    try {
      const ref = await addDoc(collection(db, 'courses'), {
        ownerId: user.uid,
        code: code.trim().slice(0, 20),
        name: name.trim().slice(0, 80),
        color,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setExpandedCourses((prev) => ({ ...prev, [ref.id]: true }));
      notify(`Created course ${code.trim()}.`);
      return ref.id;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'courses');
    }
  };

  const handleCreateCourseForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCourseCode.trim() || !newCourseName.trim()) return;
    await handleCreateCourse(newCourseCode, newCourseName, newCourseColor);
    setNewCourseCode('');
    setNewCourseName('');
    setShowNewCourseForm(false);
  };

  const handleCreateFolderForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !newFolderForCourse || !newFolderName.trim()) return;
    try {
      await addDoc(collection(db, 'folders'), {
        ownerId: user.uid,
        courseId: newFolderForCourse,
        name: newFolderName.trim().slice(0, 80),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setNewFolderName('');
      setNewFolderForCourse(null);
      notify('Folder created.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'folders');
    }
  };

  const handleDeleteCourse = async (courseId: string) => {
    if (!user) return;
    try {
      const batch = writeBatch(db);
      notes
        .filter((n) => n.courseId === courseId)
        .forEach((n) => {
          batch.update(doc(db, 'notes', n.id), {
            courseId: 'unfiled',
            folderId: '',
            updatedAt: serverTimestamp(),
          });
        });
      folders
        .filter((f) => f.courseId === courseId)
        .forEach((f) => {
          batch.delete(doc(db, 'folders', f.id));
        });
      batch.delete(doc(db, 'courses', courseId));
      await batch.commit();
      if (selectedCourseFilter === courseId) {
        setSelectedCourseFilter('all');
        setSelectedFolderFilter('');
      }
      notify('Course removed (notes moved to Unfiled).');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `courses/${courseId}`);
    }
  };

  const handleDeleteFolder = async (folderId: string) => {
    try {
      const batch = writeBatch(db);
      notes
        .filter((n) => n.folderId === folderId)
        .forEach((n) => {
          batch.update(doc(db, 'notes', n.id), {
            folderId: '',
            updatedAt: serverTimestamp(),
          });
        });
      batch.delete(doc(db, 'folders', folderId));
      await batch.commit();
      if (selectedFolderFilter === folderId) setSelectedFolderFilter('');
      notify('Folder removed.');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `folders/${folderId}`);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center">
        <p className="text-sm text-slate-500">Loading LectureNote AI...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <LandingView onSignIn={handleSignIn} signingIn={signingIn} authError={authError} />
    );
  }

  if (!profileLoaded) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center">
        <p className="text-sm text-slate-500">Loading your scholar workspace...</p>
      </div>
    );
  }

  if (!profile) {
    return <UsernameSetupModal user={user} onComplete={() => notify('Welcome to LectureNote AI!')} />;
  }

  return (
    <div className="min-h-screen h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden">
      {/* Strict 3-Zone Workspace Top Bar */}
      <header className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 lg:px-6 py-3 flex items-center justify-between gap-8 shrink-0">
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label="Toggle courses sidebar"
            className="lg:hidden p-1.5 text-slate-600 dark:text-slate-300 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
          <button
            type="button"
            onClick={() => setSection('notes')}
            className="font-display text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
          >
            LectureNote AI
          </button>
        </div>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
          <button
            type="button"
            onClick={() => setSection('notes')}
            className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
              section === 'notes'
                ? 'text-blue-700 dark:text-blue-400 border-b-2 border-blue-700 dark:border-blue-400'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Library
          </button>
          <button
            type="button"
            onClick={() => setSection('record')}
            className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
              section === 'record'
                ? 'text-blue-700 dark:text-blue-400 border-b-2 border-blue-700 dark:border-blue-400'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Record
          </button>
          <button
            type="button"
            onClick={() => setSection('shared')}
            className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
              section === 'shared'
                ? 'text-blue-700 dark:text-blue-400 border-b-2 border-blue-700 dark:border-blue-400'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Shared{pendingShareCount > 0 ? ` (${pendingShareCount})` : ''}
          </button>
          <button
            type="button"
            onClick={() => setSection('streaks')}
            className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
              section === 'streaks'
                ? 'text-blue-700 dark:text-blue-400 border-b-2 border-blue-700 dark:border-blue-400'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Streaks{pendingPactCount > 0 ? ` (${pendingPactCount})` : ''}
          </button>
        </nav>

        <div className="shrink-0">
          <button
            type="button"
            onClick={() => setSection('record')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Mic className="w-3.5 h-3.5" />
            <span>Record Lecture</span>
          </button>
        </div>
      </header>

      {/* Main Shell: Sidebar + Active Viewport */}
      <div className="flex-1 flex min-h-0 relative">
        {/* Sidebar: Courses, Folders & Notes */}
        <aside
          className={`${
            mobileMenuOpen ? 'fixed inset-y-14 left-0 z-40 flex' : 'hidden lg:flex'
          } w-72 shrink-0 flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden`}
        >
          {/* Mobile Section Links */}
          <div className="md:hidden grid grid-cols-4 border-b border-slate-200 dark:border-slate-800 text-xs font-medium">
            {(['notes', 'record', 'shared', 'streaks'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => {
                  setSection(tab);
                  setMobileMenuOpen(false);
                }}
                className={`py-2.5 capitalize text-center ${
                  section === tab
                    ? 'text-blue-700 dark:text-blue-400 font-semibold'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          {/* Search & Courses Tree */}
          <div className="p-4 space-y-3 border-b border-slate-200 dark:border-slate-800">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSection('notes');
                }}
                placeholder="Search notes..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>

            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Courses &amp; Folders
              </span>
              <button
                type="button"
                onClick={() => setShowNewCourseForm((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Course</span>
              </button>
            </div>

            {showNewCourseForm && (
              <form
                onSubmit={handleCreateCourseForm}
                className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2"
              >
                <input
                  type="text"
                  value={newCourseCode}
                  onChange={(e) => setNewCourseCode(e.target.value)}
                  placeholder="Code (e.g. CSC 301)"
                  maxLength={20}
                  required
                  className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md"
                />
                <input
                  type="text"
                  value={newCourseName}
                  onChange={(e) => setNewCourseName(e.target.value)}
                  placeholder="Subject Name"
                  maxLength={80}
                  required
                  className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md"
                />
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    {COURSE_COLORS.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        aria-label={`Color ${c.id}`}
                        onClick={() => setNewCourseColor(c.id)}
                        className={`w-4 h-4 rounded-xs ${c.dotClass} ${
                          newCourseColor === c.id ? 'ring-2 ring-offset-1 ring-slate-900 dark:ring-white' : ''
                        }`}
                      />
                    ))}
                  </div>
                  <button
                    type="submit"
                    className="px-2.5 py-1 text-xs font-semibold text-white bg-blue-700 rounded-md cursor-pointer"
                  >
                    Add
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Course & Notes List */}
          <div className="flex-1 overflow-y-auto p-3 space-y-4">
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => {
                  setSelectedCourseFilter('all');
                  setSelectedFolderFilter('');
                  setSection('notes');
                }}
                className={`w-full px-2.5 py-1.5 text-xs font-medium rounded-md flex items-center justify-between cursor-pointer ${
                  selectedCourseFilter === 'all' && !selectedFolderFilter
                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                }`}
              >
                <span>All Lecture Notes</span>
                <span className="font-mono tabular-nums text-[11px]">{notes.length}</span>
              </button>

              {courses.map((course) => {
                const isExpanded = expandedCourses[course.id] ?? true;
                const cFolders = folders.filter((f) => f.courseId === course.id);
                const cNotesCount = notes.filter((n) => n.courseId === course.id).length;
                const colorClass =
                  COURSE_COLORS.find((c) => c.id === course.color)?.dotClass || 'bg-blue-600';

                return (
                  <div key={course.id} className="space-y-0.5">
                    <div className="group flex items-center justify-between gap-1 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800/60 pr-1">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCourseFilter(course.id);
                          setSelectedFolderFilter('');
                          setSection('notes');
                        }}
                        className={`flex-1 px-2 py-1.5 text-left text-xs flex items-center gap-2 min-w-0 cursor-pointer ${
                          selectedCourseFilter === course.id && !selectedFolderFilter
                            ? 'font-semibold text-blue-700 dark:text-blue-400'
                            : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <span
                          onClick={(e) => {
                            e.stopPropagation();
                            setExpandedCourses((prev) => ({
                              ...prev,
                              [course.id]: !isExpanded,
                            }));
                          }}
                          className="text-slate-400 hover:text-slate-700"
                        >
                          {isExpanded ? (
                            <ChevronDown className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5" />
                          )}
                        </span>
                        <span className={`w-2 h-2 rounded-xs shrink-0 ${colorClass}`} />
                        <span className="truncate">{course.code}</span>
                      </button>

                      <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                        <button
                          type="button"
                          title="Add folder"
                          onClick={() =>
                            setNewFolderForCourse(
                              newFolderForCourse === course.id ? null : course.id
                            )
                          }
                          className="p-1 text-slate-400 hover:text-blue-700 cursor-pointer"
                        >
                          <FolderPlus className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Delete course"
                          onClick={() => handleDeleteCourse(course.id)}
                          className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                      <span className="font-mono tabular-nums text-[11px] text-slate-400 pr-1">
                        {cNotesCount}
                      </span>
                    </div>

                    {newFolderForCourse === course.id && (
                      <form onSubmit={handleCreateFolderForm} className="pl-7 pr-2 py-1 flex gap-1">
                        <input
                          type="text"
                          value={newFolderName}
                          onChange={(e) => setNewFolderName(e.target.value)}
                          placeholder="Folder name..."
                          maxLength={80}
                          autoFocus
                          className="flex-1 px-2 py-1 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                        />
                        <button
                          type="submit"
                          className="px-2 py-1 text-xs font-medium text-white bg-blue-700 rounded cursor-pointer"
                        >
                          Add
                        </button>
                      </form>
                    )}

                    {isExpanded && cFolders.length > 0 && (
                      <div className="pl-7 space-y-0.5">
                        {cFolders.map((folder) => (
                          <div
                            key={folder.id}
                            className="group flex items-center justify-between rounded-md hover:bg-slate-50 dark:hover:bg-slate-800/60 pr-1"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedCourseFilter(course.id);
                                setSelectedFolderFilter(folder.id);
                                setSection('notes');
                              }}
                              className={`flex-1 px-2 py-1 text-left text-xs flex items-center gap-1.5 min-w-0 cursor-pointer ${
                                selectedFolderFilter === folder.id
                                  ? 'font-semibold text-blue-700 dark:text-blue-400'
                                  : 'text-slate-600 dark:text-slate-400'
                              }`}
                            >
                              <FolderIcon className="w-3 h-3 shrink-0" />
                              <span className="truncate">{folder.name}</span>
                            </button>
                            <button
                              type="button"
                              title="Delete folder"
                              onClick={() => handleDeleteFolder(folder.id)}
                              className="p-1 text-slate-400 hover:text-red-600 opacity-0 group-hover:opacity-100 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Filtered Lecture Notes List */}
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1">
              <p className="px-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Lectures ({filteredNotes.length})
              </p>
              {filteredNotes.length === 0 ? (
                <p className="px-2 py-3 text-xs text-slate-500 dark:text-slate-400">
                  No lecture notes match this filter yet.
                </p>
              ) : (
                filteredNotes.map((n) => {
                  const isSelected = section === 'notes' && activeNote?.id === n.id;
                  const c = courses.find((item) => item.id === n.courseId);
                  return (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => {
                        setSelectedNoteId(n.id);
                        setSection('notes');
                        setMobileMenuOpen(false);
                      }}
                      className={`w-full px-2.5 py-2 text-left rounded-lg transition-colors space-y-0.5 cursor-pointer ${
                        isSelected
                          ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-900 dark:text-blue-100'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/60 text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      <p className="text-xs font-medium truncate">{n.title}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {c ? c.code : 'Unfiled'}
                        {n.sharedFromUsername ? ` · @${n.sharedFromUsername}` : ''}
                      </p>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Sidebar Account & Streak Footer */}
          <div className="p-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 space-y-2.5">
            <button
              type="button"
              onClick={() => {
                setSection('streaks');
                setMobileMenuOpen(false);
              }}
              className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs hover:border-amber-500 transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
                <Flame className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span className="font-mono tabular-nums">{profile.currentStreak}d Streak</span>
              </span>
              <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {profile.totalPoints} XP
              </span>
            </button>

            <div className="flex items-center justify-between gap-2 px-1">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {profile.displayName}
                </p>
                <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                  @{profile.username}
                </p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={handleToggleTheme}
                  aria-label="Toggle theme"
                  className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => void signOutUser()}
                  aria-label="Sign out"
                  title="Sign out"
                  className="p-1.5 text-slate-500 hover:text-red-600 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </aside>

        {/* Active Main Viewport */}
        <main className="flex-1 overflow-y-auto min-w-0">
          {section === 'record' && (
            <LectureRecorderView
              profile={profile}
              courses={courses}
              folders={folders}
              activePacts={activePacts}
              onCreateCourseQuick={(code, name) => handleCreateCourse(code, name)}
              onNoteCreated={(newId) => {
                setSelectedNoteId(newId);
                setSection('notes');
                notify('Lecture transcribed and saved (+30 Scholar XP)!');
              }}
            />
          )}

          {section === 'shared' && (
            <SharedNotesView
              profile={profile}
              courses={courses}
              incomingShares={incomingShares}
              outgoingShares={outgoingShares}
              activePacts={activePacts}
              onAcceptedNoteOpen={(newId) => {
                setSelectedNoteId(newId);
                setSection('notes');
              }}
              onNotify={notify}
            />
          )}

          {section === 'streaks' && (
            <StreaksLeaderboardView
              profile={profile}
              discoverableProfiles={discoverableProfiles}
              studyPacts={studyPacts}
              onNotify={notify}
            />
          )}

          {section === 'notes' &&
            (activeNote ? (
              <NoteWorkspace
                note={activeNote}
                courses={courses}
                folders={folders}
                profile={profile}
                activePacts={activePacts}
                onOpenShareModal={() => setShareModalNote(activeNote)}
                onNoteDeleted={() => setSelectedNoteId(null)}
                onNotify={notify}
              />
            ) : (
              <div className="h-full flex items-center justify-center p-6 lg:p-12">
                <div className="max-w-xl w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                  <img
                    src="/src/assets/images/empty_study_desk_1796382724405.jpg"
                    alt="Organized course folders and lecture notepad"
                    referrerPolicy="no-referrer"
                    className="w-full h-52 object-cover"
                  />
                  <div className="p-8 space-y-4">
                    <div className="space-y-1.5">
                      <p className="text-xs font-medium text-blue-700 dark:text-blue-400">
                        Ready for Class · @{profile.username}
                      </p>
                      <h2 className="font-display text-2xl font-semibold text-slate-900 dark:text-slate-100">
                        Record your first lecture note
                      </h2>
                      <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                        Capture live classroom speech, upload an audio recording, or paste rough
                        notes. LectureNote AI turns them into organized study guides, practice
                        quizzes, and shareable notes.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      <button
                        type="button"
                        onClick={() => setSection('record')}
                        className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
                      >
                        <Mic className="w-4 h-4" />
                        <span>Record or Import Lecture</span>
                      </button>
                      {pendingShareCount > 0 && (
                        <button
                          type="button"
                          onClick={() => setSection('shared')}
                          className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Inbox className="w-4 h-4" />
                          <span>View {pendingShareCount} Shared Request(s)</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ))}
        </main>
      </div>

      {shareModalNote && (
        <ShareNoteModal
          note={shareModalNote}
          courses={courses}
          currentProfile={profile}
          discoverableProfiles={discoverableProfiles}
          onClose={() => setShareModalNote(null)}
          onShared={(recipientUsername) => {
            setShareModalNote(null);
            notify(`Sent share request to @${recipientUsername}.`);
          }}
        />
      )}

      {toastMsg && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 max-w-sm bg-slate-900 dark:bg-white text-white dark:text-slate-900 px-4 py-3 rounded-xl shadow-lg text-xs font-medium flex items-center gap-3"
        >
          <BookOpen className="w-4 h-4 shrink-0 text-blue-400 dark:text-blue-700" />
          <span>{toastMsg}</span>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <LectureStudioApp />
    </ErrorBoundary>
  );
}
