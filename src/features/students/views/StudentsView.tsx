import React, { useMemo, useState, useEffect } from 'react';
import { useStudentsViewModel, type BulkStudentAction } from '../viewmodels';
import { Button } from '../../../components/common/Button';
import { formatYearLevel } from '../../../utils/formatters';
import { Dropdown } from '../../../components/common/Dropdown';
import { Checkbox } from '../../../components/common/Checkbox';
import { Modal } from '../../../components/common/Modal';
import { EmptyState } from '../../../components/common/EmptyState';
import { LoadingState } from '../../../components/common/LoadingState';
import { StudentAvatar } from '../../../components/common/DefaultAvatar';
import { AddStudentDrawer } from './AddStudentDrawer';
import { RapidCardScanDrawer } from './RapidCardScanDrawer';
import { BulkStudentImportModal } from './BulkStudentImportModal';
import { BulkPhotoImportModal } from './BulkPhotoImportModal';
import { RegisterActionsDropdown } from './RegisterActionsDropdown';
import { StudentProfileDrawer } from './StudentProfileDrawer';
import { ExcuseStudentsModal } from './ExcuseStudentsModal';
import { studentService } from '../services/studentService';
import { useAcademicTerm } from '../../../context/AcademicTermContext';
import type { StudentRecord } from '../models';
import {
  getAllKnownCourses,
  areCoursesEqual,
} from '../../../utils/courseUtils';
import {
  Search,
  Radio,
  ArchiveRestore,
  GraduationCap,
  Users,
  UserCheck,
  Archive,
  ArrowDownAZ,
  Layers,
  Link2Off,
  Trash2,
  CheckCircle2,
  ShieldCheck,
  Calendar,
} from 'lucide-react';
import hawiTapCardImg from '../../../assets/illustrations/Hawi Tap Card.png';
import hawiBoxImg from '../../../assets/illustrations/Hawi Box.png';
import hawiTrashCanImg from '../../../assets/illustrations/Hawi Trash Can.png';

export const StudentsView: React.FC = () => {
  const [studentTab, setStudentTab] = useState<'active' | 'archived'>('active');
  const { terms, selectedTerm, setSelectedTerm, activeTerm } = useAcademicTerm();
  const {
    students,
    filteredStudents,
    searchQuery,
    setSearchQuery,
    sort,
    setSort,
    direction,
    setDirection,
    isLoading,
    isSubmitting,
    page,
    setPage,
    studentStats,
    error,
    cardlessStudents,
    isAddDrawerOpen,
    setIsAddDrawerOpen,
    isRapidScanOpen,
    setIsRapidScanOpen,
    isBulkImportOpen,
    setIsBulkImportOpen,
    archivedStudentIds,
    handleArchiveStudent,
    handleBulkStudentAction,
    handleDeleteStudent,
    handleRestoreStudent,
    handleRegisterStudent,
    handleCardScannedForStudent,
    handleBulkImport,
    handleSmartSync,
    handleQuickPair,
    handleUnlinkCard,
    handleUpdateStudent,
    handleResetPassword,
    uploadStudentAvatar,
    removeStudentAvatar,
    loadStudents,
  } = useStudentsViewModel(studentTab === 'archived', selectedTerm?.id);

  const [selectedStudentForProfile, setSelectedStudentForProfile] = useState<StudentRecord | null>(null);
  const [isProfileDrawerOpen, setIsProfileDrawerOpen] = useState(false);
  const [isBulkPhotoImportOpen, setIsBulkPhotoImportOpen] = useState(false);
  useEffect(() => {
    const studentNumber = new URLSearchParams(window.location.search).get('profile');
    if (!studentNumber) return;
    let active = true;
    void (async () => {
      for (const archived of [false, true]) {
        const result = await studentService.getStudents(1, studentNumber, 'created_at', 'desc', 25, archived);
        const student = result.students.find(item => item.student_id === studentNumber);
        if (student) {
          if (active) { setStudentTab(archived ? 'archived' : 'active'); setSelectedStudentForProfile(student); setIsProfileDrawerOpen(true); }
          break;
        }
      }
    })().catch(() => {});
    return () => { active = false; };
  }, []);
  const [courseFilter, setCourseFilter] = useState('all');
  const [yearLevelFilter, setYearLevelFilter] = useState('all');
  const [cardStatusFilter, setCardStatusFilter] = useState<'all' | 'with_card' | 'claimed' | 'unclaimed' | 'without_card'>('all');
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [pendingBulkAction, setPendingBulkAction] = useState<BulkStudentAction | null>(null);
  const [isBulkExcuseOpen, setIsBulkExcuseOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [deleteConfirmation, setDeleteConfirmation] = useState('');
  const isBulkDeleteConfirmed =
    deleteConfirmation.trim().replace(/^"|"$/g, '').toUpperCase() === 'DELETE';
  const [bulkFailures, setBulkFailures] = useState<{ id: string; name: string; message: string }[]>([]);

  useEffect(() => {
    setSelectedStudentIds([]);
    setBulkFailures([]);
  }, [page, studentTab, courseFilter, yearLevelFilter, cardStatusFilter, searchQuery]);

  // Split students into active and archived cohorts
  const activeStudents = useMemo(
    () => filteredStudents.filter((s) => !archivedStudentIds.includes(s.id)),
    [filteredStudents, archivedStudentIds]
  );

  const { claimedCardCount, unclaimedCardCount } = useMemo(() => {
    let claimed = 0;
    let unclaimed = 0;
    for (const s of students) {
      if (s.archived_at || !s.rfid_uid) continue;
      if (s.card_claimed_at) claimed++;
      else unclaimed++;
    }
    return { claimedCardCount: claimed, unclaimedCardCount: unclaimed };
  }, [students]);

  const archivedStudents = useMemo(
    () => filteredStudents.filter((s) => archivedStudentIds.includes(s.id)),
    [filteredStudents, archivedStudentIds]
  );

  const currentCohort = studentTab === 'active' ? activeStudents : archivedStudents;

  const courses = useMemo(() => {
    const studentCourses = students
      .map((s) => s.course)
      .filter((c): c is string => Boolean(c));
    return getAllKnownCourses(studentCourses);
  }, [students]);

  // Filtered rows for current cohort with real-time as-you-type search
  const visibleStudents = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return currentCohort.filter((student) => {
      const matchesCourse = courseFilter === 'all' || areCoursesEqual(student.course, courseFilter);
      if (!matchesCourse) return false;
      const matchesYear = yearLevelFilter === 'all' || String(student.year_level ?? '') === yearLevelFilter;
      if (!matchesYear) return false;
      if (cardStatusFilter === 'with_card' && !student.rfid_uid) return false;
      if (cardStatusFilter === 'claimed' && (!student.rfid_uid || !student.card_claimed_at)) return false;
      if (cardStatusFilter === 'unclaimed' && (!student.rfid_uid || Boolean(student.card_claimed_at))) return false;
      if (cardStatusFilter === 'without_card' && (Boolean(student.rfid_uid) || Boolean(student.is_lsg_admin))) return false;
      if (!q) return true;
      const nameMatch = student.name.toLowerCase().includes(q);
      const idMatch = student.student_id.toLowerCase().includes(q);
      const rfidMatch = student.rfid_uid ? student.rfid_uid.toLowerCase().includes(q) : false;
      const cardNumMatch = (student as any).card_number ? String((student as any).card_number).toLowerCase().includes(q) : false;
      const emailMatch = student.email ? student.email.toLowerCase().includes(q) : false;
      return nameMatch || idMatch || rfidMatch || cardNumMatch || emailMatch;
    });
  }, [currentCohort, courseFilter, yearLevelFilter, cardStatusFilter, searchQuery]);
  const PAGE_SIZE = 25;
  const totalFiltered = visibleStudents.length;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / PAGE_SIZE));
  const currentPage = Math.min(Math.max(1, page), totalPages);

  const pagedStudents = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return visibleStudents.slice(start, start + PAGE_SIZE);
  }, [visibleStudents, currentPage]);

  const selectedStudents = visibleStudents.filter((student) => selectedStudentIds.includes(student.id));
  const selectedWithCards = selectedStudents.filter((student) => Boolean(student.rfid_uid));
  const allPagedSelected = pagedStudents.length > 0 && pagedStudents.every((student) => selectedStudentIds.includes(student.id));

  const runBulkAction = async () => {
    if (!pendingBulkAction || bulkBusy) return;
    const ids = pendingBulkAction === 'unlink' ? selectedWithCards.map((student) => student.id) : selectedStudents.map((student) => student.id);
    if (!ids.length || (pendingBulkAction === 'delete' && !isBulkDeleteConfirmed)) return;
    setBulkBusy(true);
    try {
      const result = await handleBulkStudentAction(ids, pendingBulkAction);
      setSelectedStudentIds(result.failed);
      setBulkFailures(result.failures);
      setPendingBulkAction(null);
      setDeleteConfirmation('');
    } finally {
      setBulkBusy(false);
    }
  };

  // Keep active profile student synced with latest student data
  const activeProfileStudent = useMemo(() => {
    if (!selectedStudentForProfile) return null;
    return students.find((s) => s.id === selectedStudentForProfile.id) || selectedStudentForProfile;
  }, [selectedStudentForProfile, students]);

  const yearLabel = formatYearLevel;

  return (
    <div className="mx-auto w-full max-w-[1180px] space-y-5 text-slate-900">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-extrabold leading-tight text-slate-900">Students</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Super Admin Registration Suite · continuous desktop scanner, bulk import, and student roster.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <RegisterActionsDropdown
            onAddStudent={() => setIsAddDrawerOpen(true)}
            onRapidScan={() => setIsRapidScanOpen(true)}
            onBulkImport={() => setIsBulkImportOpen(true)}
            onBulkPhotoImport={() => setIsBulkPhotoImportOpen(true)}
          />
        </div>
      </div>

      {/* KPI Headline Metrics */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <button
          type="button"
          onClick={() => {
            setStudentTab('active');
            setCardStatusFilter('all');
            setPage(1);
          }}
          aria-pressed={studentTab === 'active' && cardStatusFilter === 'all'}
          className={`relative p-4 sm:p-5 text-left transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#7026B7] ${
            studentTab === 'active' && cardStatusFilter === 'all' ? 'bg-[#FAF6FE]' : 'hover:bg-[#FCFBFD]'
          }`}
        >
          {studentTab === 'active' && cardStatusFilter === 'all' && (
            <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-0.5 bg-[#7026B7]" />
          )}
          <p className="text-xs font-medium text-slate-500">Active students</p>
          <p className="text-2xl font-bold tracking-tight text-slate-900 mt-1 tabular-nums">
            {isLoading && students.length === 0 ? '—' : studentStats.active.toLocaleString()}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">Total students currently enrolled</p>
        </button>

        <div
          className={`relative p-4 sm:p-5 flex items-center justify-between gap-2 transition-colors ${
            cardStatusFilter === 'with_card' || cardStatusFilter === 'claimed' || cardStatusFilter === 'unclaimed'
              ? 'bg-[#FAF6FE]'
              : 'hover:bg-[#FCFBFD]'
          }`}
        >
          {(cardStatusFilter === 'with_card' || cardStatusFilter === 'claimed' || cardStatusFilter === 'unclaimed') && (
            <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-0.5 bg-[#7026B7]" />
          )}
          <button
            type="button"
            onClick={() => {
              setStudentTab('active');
              setCardStatusFilter((prev) => (prev === 'with_card' ? 'all' : 'with_card'));
              setPage(1);
            }}
            aria-pressed={cardStatusFilter === 'with_card'}
            className="min-w-0 text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-[#7026B7] rounded-md"
          >
            <p className="text-xs font-medium text-slate-500">Students with cards</p>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-2xl font-bold tracking-tight text-emerald-600 tabular-nums">
                {isLoading && students.length === 0 ? '—' : studentStats.with_cards.toLocaleString()}
              </span>
              <span className="text-[11px] font-semibold text-emerald-700">
                {studentStats.active > 0 ? `${Math.round((studentStats.with_cards / studentStats.active) * 100)}%` : '0%'}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">Ready to tap in for attendance</p>
          </button>
          {studentTab === 'active' && !isLoading && (claimedCardCount > 0 || unclaimedCardCount > 0) && (
            <div className="flex shrink-0 flex-col items-end gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setStudentTab('active');
                  setCardStatusFilter((prev) => (prev === 'claimed' ? 'all' : 'claimed'));
                  setPage(1);
                }}
                className={`inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-bold tabular-nums transition-colors cursor-pointer ${
                  cardStatusFilter === 'claimed'
                    ? 'border-emerald-500 bg-emerald-600 text-white'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                }`}
              >
                {claimedCardCount.toLocaleString()} Claimed
              </button>
              <button
                type="button"
                onClick={() => {
                  setStudentTab('active');
                  setCardStatusFilter((prev) => (prev === 'unclaimed' ? 'all' : 'unclaimed'));
                  setPage(1);
                }}
                className={`inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-bold tabular-nums transition-colors cursor-pointer ${
                  cardStatusFilter === 'unclaimed'
                    ? 'border-amber-500 bg-amber-600 text-white'
                    : 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                }`}
              >
                {unclaimedCardCount.toLocaleString()} Not claimed
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            setStudentTab('active');
            setCardStatusFilter((prev) => (prev === 'without_card' ? 'all' : 'without_card'));
            setPage(1);
          }}
          aria-pressed={cardStatusFilter === 'without_card'}
          className={`relative p-4 sm:p-5 text-left transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#7026B7] ${
            cardStatusFilter === 'without_card' ? 'bg-[#FAF6FE]' : 'hover:bg-[#FCFBFD]'
          }`}
        >
          {cardStatusFilter === 'without_card' && (
            <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-0.5 bg-[#7026B7]" />
          )}
          {(() => {
            const withoutCardsCount =
              studentTab === 'active' && students.length > 0
                ? cardlessStudents.length
                : studentStats.without_cards;
            return (
              <>
                <p className="text-xs font-medium text-slate-500">Students without cards</p>
                <div className="flex items-baseline gap-2 mt-1">
                  <span className="text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
                    {isLoading && students.length === 0 ? '—' : withoutCardsCount.toLocaleString()}
                  </span>
                  <span className="text-[11px] font-semibold text-amber-700">
                    {studentStats.active > 0 ? `${Math.round((withoutCardsCount / studentStats.active) * 100)}%` : '0%'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  {withoutCardsCount === 0 ? 'Every student has a card' : 'Needs an RFID card to tap in'}
                </p>
              </>
            );
          })()}
        </button>
      </div>

      {/* Main Section */}
      <div className="space-y-3">
        {/* Toolbar: Search & Filters (Matching icons and styling) */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 flex-1">
            <label className="flex h-10 min-w-[200px] flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-slate-500 transition-all focus-within:border-[#7026B7] focus-within:ring-4 focus-within:ring-purple-100 sm:max-w-[280px]">
              <Search className="h-4 w-4 shrink-0 text-slate-400" />
              <span className="sr-only">Search</span>
              <input
                type="search"
                value={searchQuery}
                onChange={(event) => {
                  setPage(1);
                  setSearchQuery(event.target.value);
                }}
                placeholder="Search by name, ID or RFID…"
                className="w-full bg-transparent text-xs text-slate-900 outline-none placeholder:text-slate-400"
              />
            </label>

            <Dropdown
              value={courseFilter}
              onChange={(val) => {
                setCourseFilter(val);
                setPage(1);
              }}
              icon={<GraduationCap className="h-4 w-4" />}
              className="w-auto"
              buttonClassName="h-10 min-w-[170px] max-w-[280px] justify-between px-3 text-xs"
              menuClassName="min-w-[260px] max-w-[360px] max-h-72 shadow-2xl"
              options={[
                {
                  value: 'all',
                  label: 'All Courses',
                  icon: <GraduationCap className="h-3.5 w-3.5 text-slate-400" />,
                },
                ...courses.map((c) => ({
                  value: c,
                  label: c,
                  icon: <GraduationCap className="h-3.5 w-3.5 text-brand-700" />,
                })),
              ]}
            />

            <Dropdown
              value={yearLevelFilter}
              onChange={(val) => { setYearLevelFilter(val); setPage(1); }}
              icon={<Layers className="h-4 w-4" />}
              options={[
                { value: 'all', label: 'All Years' },
                { value: '1', label: '1st Year' },
                { value: '2', label: '2nd Year' },
                { value: '3', label: '3rd Year' },
                { value: '4', label: '4th Year' },
              ]}
            />

            <Dropdown
              value={selectedTerm?.id || 'all'}
              onChange={(val) => {
                if (val === 'all') {
                  setSelectedTerm(null);
                } else {
                  const term = terms.find((t) => t.id === val || t.semester === val);
                  if (term) setSelectedTerm(term);
                }
                setPage(1);
              }}
              icon={<Calendar className="h-4 w-4" />}
              className="w-auto"
              buttonClassName="h-10 min-w-[180px] justify-between px-3 text-xs font-semibold"
              options={terms.length > 0 ? [
                { value: 'all', label: 'All Semesters / Terms', icon: <Calendar className="h-3.5 w-3.5 text-slate-400" /> },
                ...terms.map((t) => ({
                  value: t.id,
                  label: `${t.school_year} · ${t.semester}`,
                  icon: <Calendar className="h-3.5 w-3.5 text-brand-700" />,
                  activeDot: t.id === activeTerm?.id || Boolean(t.is_active),
                }))
              ] : [
                { value: 'all', label: 'All Semesters / Terms', icon: <Calendar className="h-3.5 w-3.5 text-slate-400" /> },
                { value: '2nd Sem', label: '2026-2027 · 2nd Sem', icon: <Calendar className="h-3.5 w-3.5 text-brand-700" />, activeDot: true },
                { value: '1st Sem', label: '2026-2027 · 1st Sem', icon: <Calendar className="h-3.5 w-3.5 text-brand-700" />, activeDot: false },
              ]}
            />

            <Dropdown
              value={studentTab}
              onChange={(val: any) => { setStudentTab(val); setPage(1); setCourseFilter('all'); setYearLevelFilter('all'); }}
              icon={studentTab === 'active' ? <Users className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
              options={[
                {
                  value: 'active',
                  label: `Active Students (${studentStats.active})`,
                  icon: <UserCheck className="h-3.5 w-3.5 text-brand-700" />,
                },
                {
                  value: 'archived',
                  label: `Archived (${studentStats.archived})`,
                  icon: <Archive className="h-3.5 w-3.5 text-slate-500" />,
                },
              ]}
            />
            <Dropdown
              value={`${sort}:${direction}`}
              onChange={(value) => {
                const [field, order] = value.split(':');
                setSort(field as typeof sort);
                setDirection(order as typeof direction);
                setPage(1);
              }}
              icon={<ArrowDownAZ className="h-4 w-4" />}
              options={[
                { value: 'created_at:desc', label: 'Newest first' },
                { value: 'created_at:asc', label: 'Oldest first' },
                { value: 'name:asc', label: 'Name A–Z' },
                { value: 'name:desc', label: 'Name Z–A' },
                { value: 'year_level:asc', label: 'Year level 1–4' },
                { value: 'year_level:desc', label: 'Year level 4–1' },
                { value: 'student_id:asc', label: 'Student ID ascending' },
                { value: 'student_id:desc', label: 'Student ID descending' },
              ]}
            />
          </div>
        </div>

        {bulkFailures.length > 0 && (
          <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
            <p className="font-extrabold">Could not update {bulkFailures.length} selected student{bulkFailures.length === 1 ? '' : 's'}:</p>
            <ul className="mt-1.5 space-y-1">
              {bulkFailures.map((failure) => <li key={failure.id}><span className="font-bold">{failure.name}:</span> {failure.message}</li>)}
            </ul>
          </div>
        )}

        {/* Students Table */}
        <div className="relative flex flex-col gap-2 2xl:block">
          <aside aria-label="Bulk student actions" aria-live="polite" className="flex h-9 w-full shrink-0 gap-1 2xl:absolute 2xl:right-[calc(100%+16px)] 2xl:top-12 2xl:h-auto 2xl:w-32 2xl:flex-col">
            {selectedStudents.length > 0 && (
              <>
                {studentTab === 'active' && <button type="button" disabled={bulkBusy} onClick={() => setIsBulkExcuseOpen(true)} className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-xs font-bold text-[#7026B7] transition-colors hover:bg-purple-100 focus-visible:outline-2 focus-visible:outline-[#7026B7] disabled:opacity-40"><ShieldCheck className="h-3.5 w-3.5 shrink-0" /> Mark Excused</button>}
                {studentTab === 'active' && <button type="button" disabled={bulkBusy} onClick={() => setPendingBulkAction('archive')} className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2 text-xs font-bold text-[#7026B7] transition-colors hover:bg-purple-100 focus-visible:outline-2 focus-visible:outline-[#7026B7] disabled:opacity-40"><Archive className="h-3.5 w-3.5 shrink-0" /> Archive</button>}
                <button type="button" disabled={bulkBusy || selectedWithCards.length > 0} onClick={() => setPendingBulkAction('delete')} title={selectedWithCards.length > 0 ? 'Students with linked cards cannot be deleted. Return cards first.' : 'Delete selected students'} className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2 text-xs font-bold text-rose-700 transition-colors hover:bg-rose-100 focus-visible:outline-2 focus-visible:outline-rose-500 disabled:opacity-40"><Trash2 className="h-3.5 w-3.5 shrink-0" /> Delete</button>
                {studentTab === 'active' && <button type="button" disabled={!selectedWithCards.length || bulkBusy} onClick={() => setPendingBulkAction('unlink')} className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-xs font-bold text-emerald-700 transition-colors hover:bg-emerald-100 focus-visible:outline-2 focus-visible:outline-emerald-600 disabled:opacity-40"><Link2Off className="h-3.5 w-3.5 shrink-0" /> Return cards</button>}
                <button type="button" disabled={bulkBusy} onClick={() => setSelectedStudentIds([])} className="inline-flex h-9 items-center rounded-lg px-2 text-xs font-semibold text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40">Clear</button>
              </>
            )}
          </aside>
        <div className="w-full min-w-0 overflow-x-auto rounded-2xl border border-slate-200 bg-white p-2.5">
          {error && (
            <div role="alert" className="mb-2 flex items-center justify-between rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
              <span>{error}</span>
              <button type="button" onClick={() => void loadStudents()} className="underline">
                Retry
              </button>
            </div>
          )}
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                <th className="px-3 py-3">
                  <div className="flex items-center gap-3">
                    <Checkbox
                      aria-label={`Select all students on this page (${pagedStudents.length})`}
                      checked={allPagedSelected}
                      disabled={!pagedStudents.length || bulkBusy}
                      onChange={(event) => {
                        if (event.target.checked) {
                          const next = new Set([...selectedStudentIds, ...pagedStudents.map((s) => s.id)]);
                          setSelectedStudentIds(Array.from(next));
                        } else {
                          const pagedIds = new Set(pagedStudents.map((s) => s.id));
                          setSelectedStudentIds(selectedStudentIds.filter((id) => !pagedIds.has(id)));
                        }
                      }}
                    />
                    <span>Student</span>
                    {selectedStudents.length > 0 && <span className="font-bold text-[#7026B7]">{selectedStudents.length} selected</span>}
                  </div>
                </th>
                <th className="px-3 py-3">Course</th>
                <th className="px-3 py-3">Year level</th>
                <th className="px-3 py-3">RFID card</th>
                <th className="px-3 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {pagedStudents.map((student) => {
                const isStudentArchived = archivedStudentIds.includes(student.id);
                return (
                  <tr
                    key={student.id}
                    onClick={() => {
                      setSelectedStudentForProfile(student);
                      setIsProfileDrawerOpen(true);
                    }}
                    className={`border-b border-slate-200 last:border-b-0 cursor-pointer transition-colors group ${selectedStudentIds.includes(student.id) ? 'bg-purple-50/70 hover:bg-purple-50' : 'hover:bg-slate-50'}`}
                  >
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-2.5">
                        <span className="inline-flex" onClick={(event) => event.stopPropagation()}>
                          <Checkbox aria-label={`Select ${student.name}`} checked={selectedStudentIds.includes(student.id)} disabled={bulkBusy} onChange={(event) => setSelectedStudentIds((previous) => event.target.checked ? [...previous, student.id] : previous.filter((id) => id !== student.id))} />
                        </span>
                        <StudentAvatar
                          src={student.avatar_url}
                          alt={student.name}
                          className="h-8 w-8 group-hover:scale-105 transition-transform"
                        />
                        <div>
                          <div className="flex items-center gap-1.5">
                            <p className="font-bold text-slate-900 leading-snug group-hover:text-brand-700 transition-colors">
                              {student.name}
                            </p>
                            {student.is_lsg_admin && (
                              <span className="inline-flex items-center rounded-md bg-purple-50 border border-purple-200 px-1.5 py-0.5 text-[9.5px] font-bold text-[#7026B7]">
                                Admin
                              </span>
                            )}
                          </div>
                          <p className="text-[10px] font-mono text-slate-500">{student.student_id}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3 font-semibold text-slate-900">{student.course || '—'}</td>
                    <td className="px-3 py-3 text-slate-500">{yearLabel(student.year_level)}</td>

                    {/* RFID Card column */}
                    <td className="px-3 py-3">
                      {student.rfid_uid ? (
                        <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-brand-50 border border-brand-200 text-brand-900 font-mono text-[11px] font-semibold">
                          <Radio className="w-3 h-3 text-brand-700" />
                          {student.rfid_uid}
                        </div>
                      ) : (
                        <span className="text-slate-400 text-[11px] italic">
                          {isStudentArchived ? 'Unlinked (Archived)' : 'No card linked'}
                        </span>
                      )}
                    </td>

                    {/* Actions column */}
                    <td className="px-3 py-3 text-right">
                      {isStudentArchived ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleRestoreStudent(student.id);
                          }}
                          title="Restore student to active roster"
                          className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-3 py-1 rounded-xl transition-all cursor-pointer shadow-2xs"
                        >
                          <ArchiveRestore className="w-3.5 h-3.5" />
                          Restore
                        </button>
                      ) : (
                        <div className="flex items-center justify-end">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedStudentForProfile(student);
                              setIsProfileDrawerOpen(true);
                            }}
                            title={student.rfid_uid ? 'View student profile & attendance history' : 'Link RFID card to student'}
                            className={`inline-flex items-center gap-1 text-[11px] font-bold px-3 py-1 rounded-xl transition-all cursor-pointer shadow-2xs ${
                              student.rfid_uid
                                ? 'text-slate-700 bg-white hover:bg-brand-50 hover:text-brand-700 hover:border-brand-200 border border-slate-200'
                                : 'text-brand-700 bg-brand-50 hover:bg-brand-100 border border-brand-200'
                            }`}
                          >
                            {student.rfid_uid ? 'View Profile →' : 'Link Card →'}
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {!visibleStudents.length && (
            isLoading ? (
              <LoadingState
                title="Loading students…"
                description="Getting student roster and card assignment records…"
              />
            ) : (
              <EmptyState
                variant={
                  error
                    ? 'error'
                    : searchQuery || courseFilter !== 'all'
                    ? 'no-search-results'
                    : 'empty-list'
                }
                title={
                  error
                    ? 'Unable to load students'
                    : studentTab === 'archived'
                    ? 'No archived students'
                    : searchQuery || courseFilter !== 'all' || yearLevelFilter !== 'all'
                    ? 'No students match your search'
                    : 'No active students found'
                }
                description={
                  error
                    ? 'Check your backend connection and try again.'
                    : studentTab === 'archived'
                    ? 'Students you archive will appear here safely preserved.'
                    : searchQuery || courseFilter !== 'all' || yearLevelFilter !== 'all'
                    ? 'Try adjusting your search terms or clearing filters.'
                    : 'Get started by adding a student or importing a bulk CSV roster.'
                }
                action={
                  error
                    ? {
                        label: 'Retry Loading',
                        variant: 'primary',
                        onClick: () => void loadStudents(),
                      }
                    : searchQuery || courseFilter !== 'all' || yearLevelFilter !== 'all'
                    ? {
                        label: 'Clear Filters',
                        variant: 'secondary',
                        onClick: () => {
                          setSearchQuery('');
                          setCourseFilter('all');
                          setYearLevelFilter('all');
                          setPage(1);
                        },
                      }
                    : studentTab === 'archived'
                    ? {
                        label: 'View Active Students',
                        variant: 'secondary',
                        onClick: () => {
                          setStudentTab('active');
                          setPage(1);
                        },
                      }
                    : {
                        label: 'Add Student',
                        variant: 'primary',
                        onClick: () => setIsAddDrawerOpen(true),
                      }
                }
              />
            )
          )}

          <div className="flex items-center justify-between gap-3 border-t border-slate-200 px-3 py-3 text-xs text-slate-500">
            <span>
              {totalFiltered.toLocaleString()} {studentTab} students · Page {currentPage} of {totalPages}
            </span>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={currentPage <= 1 || isLoading}
                onClick={() => setPage(currentPage - 1)}
              >
                Previous
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={currentPage >= totalPages || isLoading}
                onClick={() => setPage(currentPage + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        </div>
        </div>
      </div>

      <Modal
        isOpen={pendingBulkAction !== null}
        onClose={() => { if (!bulkBusy) { setPendingBulkAction(null); setDeleteConfirmation(''); } }}
        title={pendingBulkAction === 'unlink' ? 'Return selected cards' : pendingBulkAction === 'archive' ? 'Archive selected students' : 'Delete selected students'}
        description={`${pendingBulkAction === 'unlink' ? selectedWithCards.length : selectedStudents.length} selected student${(pendingBulkAction === 'unlink' ? selectedWithCards.length : selectedStudents.length) === 1 ? '' : 's'}`}
        maxWidth="md"
      >
        <div className="space-y-4 text-sm text-slate-700">
          <div className={`flex items-center gap-3 rounded-2xl px-3 py-2 ${pendingBulkAction === 'delete' ? 'bg-rose-50' : pendingBulkAction === 'unlink' ? 'bg-emerald-50' : 'bg-[#F8F2FF]'}`}>
            <img
              src={pendingBulkAction === 'unlink' ? hawiTapCardImg : pendingBulkAction === 'archive' ? hawiBoxImg : hawiTrashCanImg}
              alt=""
              className="h-20 w-20 shrink-0 object-contain"
            />
            <p className="leading-relaxed text-[#24133F]">
              {pendingBulkAction === 'unlink'
                ? 'Confirm these physical cards were received. They will become available for another student.'
                : pendingBulkAction === 'archive'
                ? 'Students with cards need a recorded return, loss, or damage report first. Attendance history stays preserved.'
                : 'Students with cards need a recorded handoff first. Students with attendance history cannot be deleted; archive them instead.'}
            </p>
          </div>
          {pendingBulkAction === 'delete' && (
            <div className="space-y-1.5 text-xs font-semibold text-slate-700">
              <div className="flex items-center justify-between">
                <span>Type <strong className="font-bold">"DELETE"</strong> to confirm</span>
                {isBulkDeleteConfirmed && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 animate-in fade-in">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Matched
                  </span>
                )}
              </div>
              <div className="relative">
                <input
                  value={deleteConfirmation}
                  onChange={(event) => setDeleteConfirmation(event.target.value.toUpperCase())}
                  disabled={bulkBusy}
                  autoComplete="off"
                  placeholder="DELETE"
                  className={`w-full rounded-xl border px-3.5 py-2.5 text-xs font-sans font-bold tracking-wider outline-none transition-all ${
                    isBulkDeleteConfirmed
                      ? 'border-emerald-500 bg-emerald-50/20 text-slate-900 pr-10 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100'
                      : 'border-slate-300 text-slate-800 focus:border-rose-500 focus:ring-2 focus:ring-rose-100'
                  } placeholder:text-slate-400 placeholder:font-normal placeholder:tracking-normal`}
                />
                {isBulkDeleteConfirmed && (
                  <CheckCircle2 className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-emerald-600 animate-in fade-in" />
                )}
              </div>
            </div>
          )}
          <div className="flex justify-end gap-2.5 border-t border-[#F1EEF4] pt-4 pb-1">
            <Button type="button" variant="secondary" size="md" disabled={bulkBusy} onClick={() => { setPendingBulkAction(null); setDeleteConfirmation(''); }}>Cancel</Button>
            <Button type="button" variant={pendingBulkAction === 'delete' ? 'danger' : pendingBulkAction === 'unlink' ? 'success' : 'primary'} size="md" isLoading={bulkBusy} disabled={pendingBulkAction === 'delete' && !isBulkDeleteConfirmed} onClick={() => void runBulkAction()} leftIcon={pendingBulkAction === 'unlink' ? <Link2Off className="h-4 w-4" /> : pendingBulkAction === 'archive' ? <Archive className="h-4 w-4" /> : <Trash2 className="h-4 w-4" />}>
              {pendingBulkAction === 'unlink' ? 'Return cards' : pendingBulkAction === 'archive' ? 'Archive students' : 'Delete students'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Slide-in Drawer: Student Profile & Scan History */}
      <StudentProfileDrawer
        isOpen={isProfileDrawerOpen}
        onClose={() => setIsProfileDrawerOpen(false)}
        student={activeProfileStudent}
        onUnlinkCard={handleUnlinkCard}
        onQuickPair={handleQuickPair}
        onUpdateStudent={handleUpdateStudent}
        onResetPassword={handleResetPassword}
        onOpenRapidScan={() => setIsRapidScanOpen(true)}
        isArchived={activeProfileStudent ? archivedStudentIds.includes(activeProfileStudent.id) : false}
        onArchiveStudent={handleArchiveStudent}
        onRestoreStudent={handleRestoreStudent}
        onDeleteStudent={handleDeleteStudent}
        onUploadAvatar={uploadStudentAvatar}
        onRemoveAvatar={removeStudentAvatar}
        onAdminRoleChanged={() => void loadStudents()}
        availableCourses={courses}
      />

      {/* Slide-in Drawer: Add Single Student */}
      <AddStudentDrawer
        isOpen={isAddDrawerOpen}
        onClose={() => setIsAddDrawerOpen(false)}
        onSubmit={handleRegisterStudent}
        isSubmitting={isSubmitting}
        availableCourses={courses}
      />

      {/* Slide-in Drawer: Rapid Continuous RFID Scanner */}
      <RapidCardScanDrawer
        isOpen={isRapidScanOpen}
        onClose={() => setIsRapidScanOpen(false)}
        students={students}
        cardlessStudents={cardlessStudents}
        onCardScannedForStudent={handleCardScannedForStudent}
      />

      {/* Modal: Bulk Student Import */}
      <BulkStudentImportModal
        isOpen={isBulkImportOpen}
        onClose={() => setIsBulkImportOpen(false)}
        onImport={handleBulkImport}
        onSmartSync={handleSmartSync}
        targetTerm={selectedTerm || activeTerm}
        existingStudents={students}
      />

      {/* Modal: Bulk Mark Excused */}
      <ExcuseStudentsModal
        isOpen={isBulkExcuseOpen}
        onClose={() => setIsBulkExcuseOpen(false)}
        students={selectedStudents.map((s) => ({
          id: s.id,
          name: s.name,
          student_id: s.student_id,
        }))}
        onSuccess={() => setSelectedStudentIds([])}
      />

      {/* Modal: Bulk Photo Import */}
      <BulkPhotoImportModal
        isOpen={isBulkPhotoImportOpen}
        onClose={() => setIsBulkPhotoImportOpen(false)}
        onSuccess={() => {
          setIsBulkPhotoImportOpen(false);
          void loadStudents();
        }}
        existingStudents={students}
      />

    </div>
  );
};
