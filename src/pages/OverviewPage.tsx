import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Calendar,
  ChevronDown,
  CreditCard,
  History,
  MapPin,
  ScanLine,
  Users,
} from 'lucide-react';
import { adminService } from '../services/adminService';
import { studentService } from '../features/students/services/studentService';
import { useAcademicTerm } from '../context/AcademicTermContext';
import { request } from '../services/apiClient';
import { toast } from '../context';
import type { StudentRosterStats } from '../features/students/models';
import type { AcademicTerm, DashboardMetrics, EventRecord } from '../types';
import hawiPeeking from '../assets/illustrations/Hawi Peeking.png?inline';
// TEMP: Scan-to-Confirmation Time Tracking (Testing Only — remove before production)
import { ScanTimingTestPanel } from '../components/testing/ScanTimingTestPanel';
import { cn } from '../utils/cn';
import { getEventStatus } from '../utils/status';

type LiveOverviewData = {
  mode: 'live';
  metrics: DashboardMetrics;
  roster: StudentRosterStats;
  event: EventRecord | null;
  eventsInTerm?: EventRecord[];
  checkpoints?: Array<{ name: string; total: number }>;
};

type HistoricalOverviewData = {
  mode: 'historical';
  term: AcademicTerm;
  events: EventRecord[];
  totalScans: number;
  trend: Array<{ day: string; timeIns: number; timeOuts: number }>;
  checkpoints: Array<{ name: string; total: number }>;
  roster: StudentRosterStats;
};

type EventOverviewData = {
  mode: 'event';
  event: EventRecord;
  term: AcademicTerm;
  eventsInTerm: EventRecord[];
  totalScans: number;
  uniqueStudents: number;
  trend: Array<{ day: string; timeIns: number; timeOuts: number }>;
  checkpoints: Array<{ name: string; total: number }>;
  roster: StudentRosterStats;
};

type OverviewData = LiveOverviewData | HistoricalOverviewData | EventOverviewData;

const OVERVIEW_CACHE_PREFIX = 'presnt_overview_cache:';

function readOverviewCache(key: string): OverviewData | null {
  try {
    const raw =
      window.localStorage.getItem(`${OVERVIEW_CACHE_PREFIX}${key}`) ||
      window.localStorage.getItem(`${OVERVIEW_CACHE_PREFIX}latest`);
    if (!raw) return null;
    return JSON.parse(raw) as OverviewData;
  } catch {
    return null;
  }
}

function writeOverviewCache(key: string, payload: OverviewData) {
  try {
    const serialized = JSON.stringify(payload);
    window.localStorage.setItem(`${OVERVIEW_CACHE_PREFIX}${key}`, serialized);
    window.localStorage.setItem(`${OVERVIEW_CACHE_PREFIX}latest`, serialized);
  } catch {
    // Ignore storage quota errors
  }
}

const formatDay = (date: string) =>
  new Intl.DateTimeFormat('en-PH', {
    month: 'short',
    day: 'numeric',
    timeZone: 'Asia/Manila',
  }).format(new Date(`${date}T00:00:00+08:00`));

const formatEventDateRange = (startDate?: string, endDate?: string) => {
  if (!startDate) return '';
  const fmt = (d: string) =>
    new Intl.DateTimeFormat('en-PH', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'Asia/Manila',
    }).format(new Date(`${d.substring(0, 10)}T00:00:00+08:00`));
  const s = fmt(startDate);
  const e = endDate ? fmt(endDate) : s;
  return s === e ? s : `${s} – ${e}`;
};

const number = (value?: number) => (value === undefined ? '—' : value.toLocaleString());

const isEventInTerm = (event: EventRecord, term?: AcademicTerm | null): boolean => {
  if (!term?.start_date || !term?.end_date) return true;
  const termStart = term.start_date.substring(0, 10);
  const termEnd = term.end_date.substring(0, 10);
  const eventStart = (event.start_date || '').substring(0, 10);
  const eventEnd = (event.end_date || event.start_date || '').substring(0, 10);
  if (!eventStart) return false;
  return eventStart <= termEnd && eventEnd >= termStart;
};

function OverviewSkeleton() {
  return (
    <div data-testid="overview-skeleton" className="space-y-6 pb-8 animate-in fade-in-50 duration-200">
      {/* Hero Banner Skeleton */}
      <section className="relative rounded-[28px] bg-[#351567] px-6 py-7 sm:px-9 sm:py-9 overflow-hidden shadow-md">
        <div className="relative z-10 max-w-[70%] space-y-3">
          <div className="h-8 sm:h-10 w-48 sm:w-64 rounded-2xl bg-white/20 animate-pulse" />
          <div className="h-4 w-60 sm:w-80 rounded-xl bg-white/15 animate-pulse" />
          <div className="h-3 w-36 rounded-lg bg-white/10 animate-pulse" />
          <div className="pt-2">
            <div className="h-7 w-28 rounded-full bg-white/15 animate-pulse" />
          </div>
        </div>
        <div className="pointer-events-none absolute -bottom-4 -right-2 sm:-bottom-[22px] sm:-right-2.5 md:-bottom-[26px] md:-right-3 z-20 opacity-30">
          <img
            src={hawiPeeking}
            alt=""
            onError={(e) => {
              e.currentTarget.style.display = 'none';
            }}
            className="h-[195px] sm:h-[235px] md:h-[265px] w-auto object-contain drop-shadow-2xl"
          />
        </div>
      </section>

      {/* 4 Metric KPI Cards Skeleton */}
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="rounded-3xl border border-[#E5E0EB] bg-white p-5 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <div className="h-3.5 w-20 rounded-md bg-[#FAF8FC] animate-pulse" />
              <div className="h-8 w-8 rounded-xl bg-[#FAF8FC] animate-pulse" />
            </div>
            <div className="h-8 w-16 rounded-lg bg-purple-100/70 animate-pulse" />
            <div className="h-3 w-32 rounded-md bg-slate-100 animate-pulse" />
          </div>
        ))}
      </section>

      {/* Main Charts Row Skeleton */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Attendance Volume Chart Skeleton */}
        <div className="rounded-3xl border border-[#E5E0EB] bg-white p-6 shadow-xs lg:col-span-2 flex flex-col justify-between h-[360px]">
          <div className="flex items-center justify-between">
            <div className="space-y-1.5">
              <div className="h-5 w-44 rounded-md bg-purple-50 animate-pulse" />
              <div className="h-3 w-56 rounded-md bg-slate-100 animate-pulse" />
            </div>
            <div className="flex items-center gap-2">
              <div className="h-4 w-16 rounded-md bg-emerald-50 animate-pulse" />
              <div className="h-4 w-16 rounded-md bg-rose-50 animate-pulse" />
            </div>
          </div>
          <div className="flex items-end justify-between gap-3 h-48 pt-6 pb-4 px-2">
            {[40, 75, 55, 90, 30, 65, 80].map((h, idx) => (
              <div key={idx} className="flex-1 flex flex-col items-center gap-2 h-full justify-end">
                <div
                  style={{ height: `${h}%` }}
                  className="w-full max-w-[42px] rounded-t-xl bg-purple-100/60 animate-pulse"
                />
                <div className="h-2.5 w-7 rounded-sm bg-slate-100 animate-pulse" />
              </div>
            ))}
          </div>
        </div>

        {/* Checkpoint Activity Skeleton */}
        <div className="rounded-3xl border border-[#E5E0EB] bg-white p-6 shadow-xs flex flex-col justify-between h-[360px]">
          <div className="space-y-1.5">
            <div className="h-5 w-36 rounded-md bg-purple-50 animate-pulse" />
            <div className="h-3 w-48 rounded-md bg-slate-100 animate-pulse" />
          </div>
          <div className="space-y-3 py-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="flex items-center justify-between p-2.5 rounded-2xl bg-[#FAF8FC]">
                <div className="flex items-center gap-2.5">
                  <div className="h-7 w-7 rounded-xl bg-purple-100/80 animate-pulse" />
                  <div className="h-3.5 w-28 rounded-md bg-slate-200 animate-pulse" />
                </div>
                <div className="h-4 w-12 rounded-full bg-slate-100 animate-pulse" />
              </div>
            ))}
          </div>
          <div className="h-3 w-20 rounded-md bg-purple-50 animate-pulse self-end" />
        </div>
      </section>
    </div>
  );
}

export function OverviewPage() {
  const { terms, selectedTerm, setSelectedTerm, activeTerm } = useAcademicTerm();
  const currentTerm = selectedTerm || activeTerm || terms[0];
  const isViewingActive = Boolean(activeTerm && currentTerm ? currentTerm.id === activeTerm.id : true);

  const [data, setData] = useState<OverviewData | null>(() => readOverviewCache('latest'));
  const [loading, setLoading] = useState<boolean>(() => !readOverviewCache('latest'));
  const [hoveredDay, setHoveredDay] = useState<number | null>(null);
  const [selectedScope, setSelectedScope] = useState<string>('auto');
  const [isEventTrayOpen, setIsEventTrayOpen] = useState(false);
  const [isClosingTray, setIsClosingTray] = useState(false);
  const isPillOpen = isEventTrayOpen && !isClosingTray;
  const [eventsInTerm, setEventsInTerm] = useState<EventRecord[]>(() => {
    const cached = readOverviewCache('latest');
    if (!cached) return [];
    return cached.mode === 'historical' ? cached.events : cached.eventsInTerm ?? [];
  });
  const closeTimerRef = useRef<NodeJS.Timeout | null>(null);

  const closeTrayWithAnim = useCallback((onComplete?: () => void) => {
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    setIsClosingTray(true);
    const count = eventsInTerm.length + 1;
    const isTest = typeof process !== 'undefined' && process.env?.NODE_ENV === 'test';
    const duration = isTest ? 10 : Math.min(260, 120 + count * 25);
    closeTimerRef.current = setTimeout(() => {
      setIsEventTrayOpen(false);
      setIsClosingTray(false);
      onComplete?.();
    }, duration);
  }, [eventsInTerm.length]);

  const toggleEventTray = useCallback(() => {
    if (isPillOpen) {
      closeTrayWithAnim();
    } else {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
      setIsClosingTray(false);
      setIsEventTrayOpen(true);
    }
  }, [isPillOpen, closeTrayWithAnim]);

  const handleSelectScope = useCallback((scope: string) => {
    closeTrayWithAnim(() => {
      setSelectedScope(scope);
    });
  }, [closeTrayWithAnim]);

  // Reset event filter and show loading whenever academic term changes
  const prevTermIdRef = useRef<string | undefined>(currentTerm?.id);
  const currentTermRef = useRef(currentTerm);
  currentTermRef.current = currentTerm;
  const termsRef = useRef(terms);
  termsRef.current = terms;

  useEffect(() => {
    if (prevTermIdRef.current !== currentTerm?.id) {
      prevTermIdRef.current = currentTerm?.id;
      setSelectedScope('auto');
      setIsEventTrayOpen(false);
      setIsClosingTray(false);
      setLoading(true);
    }
  }, [currentTerm?.id]);

  const currentTermId = currentTerm?.id;
  const currentTermStartDate = currentTerm?.start_date;
  const currentTermEndDate = currentTerm?.end_date;

  const refresh = useCallback(async () => {
    const term = currentTermRef.current;
    const allTerms = termsRef.current;
    const cacheKey = `${currentTermId || 'default'}:${selectedScope}`;

    // Fast-path when browser is offline: immediately render cached snapshot without waiting on timeouts
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const cached = readOverviewCache(cacheKey);
      if (cached) {
        setData(cached);
        setEventsInTerm(cached.mode === 'historical' ? cached.events : cached.eventsInTerm ?? []);
      }
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const allEvents = await adminService.getEvents().catch(() => [] as EventRecord[]);
      const termEvents = (allEvents || []).filter((e) => isEventInTerm(e, term));
      setEventsInTerm(termEvents);

      // Determine active / ongoing event in active operations
      let activeRes: any = null;
      if (isViewingActive || !term) {
        activeRes = await adminService.getActiveEvent().catch(() => null);
      }

      const ongoingEvent =
        termEvents.find((e) => getEventStatus(e.start_date, e.end_date) === 'ongoing') ||
        activeRes?.event ||
        null;

      // Resolve which event to target
      let targetEvent: EventRecord | null = null;
      if (selectedScope !== 'overview') {
        if (selectedScope !== 'auto') {
          targetEvent = termEvents.find((e) => e.id === selectedScope) || null;
        } else if (ongoingEvent) {
          targetEvent = ongoingEvent;
        }
      }

      if (targetEvent) {
        // Mode 3: Specific Event Focused Overview
        const [reportRes, roster] = await Promise.all([
          request.get<any>('/reports', {
            params: {
              eventId: targetEvent.id,
              limit: 1,
            },
          }),
          studentService.getRosterStats().catch(() => ({ total: 0, active: 0, archived: 0, with_cards: 0, without_cards: 0 })),
        ]);

        const trend = Array.isArray(reportRes?.trend) ? reportRes.trend : [];
        const rawCheckpoints = Array.isArray(reportRes?.checkpoints) ? reportRes.checkpoints : [];
        const checkpoints = rawCheckpoints
          .map((c: any) => ({
            name: c.name || 'Checkpoint',
            total: c.total ?? (c.inScans ?? 0) + (c.outScans ?? 0),
          }))
          .sort((a: any, b: any) => b.total - a.total);

        const nextData: OverviewData = {
          mode: 'event',
          event: targetEvent,
          term: term || allTerms[0],
          eventsInTerm: termEvents,
          totalScans: reportRes?.summary?.totalScans ?? 0,
          uniqueStudents: reportRes?.summary?.uniqueStudents ?? reportRes?.summary?.studentsCheckedIn ?? 0,
          trend,
          checkpoints,
          roster,
        };
        setData(nextData);
        writeOverviewCache(cacheKey, nextData);
      } else if (isViewingActive || !term) {
        // Mode 1: Live Today Operations + term-wide checkpoint totals so All Events matches Total Scans
        const [metrics, roster, reportRes] = await Promise.all([
          adminService.getMetrics(),
          studentService.getRosterStats(),
          request
            .get<any>('/reports', {
              params: {
                ...(term?.id ? { termId: term.id } : {}),
                limit: 1,
              },
            })
            .catch(() => null),
        ]);
        const rawCheckpoints = Array.isArray(reportRes?.checkpoints) ? reportRes.checkpoints : [];
        const checkpoints = rawCheckpoints
          .map((c: any) => ({
            name: c.name || 'Checkpoint',
            total: c.total ?? (c.inScans ?? 0) + (c.outScans ?? 0),
          }))
          .sort((a: any, b: any) => b.total - a.total);

        const nextData: OverviewData = {
          mode: 'live',
          metrics,
          roster,
          event: activeRes?.event || null,
          eventsInTerm: termEvents,
          checkpoints: checkpoints.length > 0 ? checkpoints : undefined,
        };
        setData(nextData);
        writeOverviewCache(cacheKey, nextData);
      } else {
        // Mode 2: Historical Term Archive
        const [reportRes, roster] = await Promise.all([
          request.get<any>('/reports', {
            params: {
              termId: term.id,
              startDate: term.start_date ? term.start_date.substring(0, 10) : undefined,
              endDate: term.end_date ? term.end_date.substring(0, 10) : undefined,
              limit: 1,
            },
          }),
          studentService.getRosterStats().catch(() => ({ total: 0, active: 0, archived: 0, with_cards: 0, without_cards: 0 })),
        ]);

        const trend = Array.isArray(reportRes?.trend) ? reportRes.trend : [];
        const rawCheckpoints = Array.isArray(reportRes?.checkpoints) ? reportRes.checkpoints : [];
        const checkpoints = rawCheckpoints
          .map((c: any) => ({
            name: c.name || 'Checkpoint',
            total: c.total ?? (c.inScans ?? 0) + (c.outScans ?? 0),
          }))
          .sort((a: any, b: any) => b.total - a.total);

        const nextData: OverviewData = {
          mode: 'historical',
          term,
          events: termEvents,
          totalScans: reportRes?.summary?.totalScans ?? 0,
          trend,
          checkpoints,
          roster,
        };
        setData(nextData);
        writeOverviewCache(cacheKey, nextData);
      }
    } catch (err: any) {
      const cached = readOverviewCache(cacheKey);
      if (cached) {
        setData((prev) => prev ?? cached);
      }
      const msg = err?.response?.data?.error?.message || (cached ? 'Could not refresh overview. Showing cached view.' : 'Could not load overview data while offline.');
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [isViewingActive, currentTermId, currentTermStartDate, currentTermEndDate, selectedScope]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const handleOnline = () => {
      void refresh();
    };
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('online', handleOnline);
    };
  }, [refresh]);

  // Derived metrics and chart inputs depending on mode
  const isHistorical = data?.mode === 'historical';
  const isEventMode = data?.mode === 'event';
  const isCustomScope = isHistorical || isEventMode;

  const days = isCustomScope
    ? (data?.trend || []).map((t) => ({ date: t.day, timeIns: t.timeIns, timeOuts: t.timeOuts }))
    : data?.metrics.attendanceByDay ?? [];

  const locations = isCustomScope
    ? (data?.checkpoints || []).map((c, i) => ({ id: String(i), name: c.name, scans: c.total }))
    : data?.checkpoints && data.checkpoints.length > 0
    ? data.checkpoints.map((c, i) => ({ id: String(i), name: c.name, scans: c.total }))
    : (data?.metrics.locationActivity || []).map((loc) => ({
        id: loc.id,
        name: loc.name,
        scans: loc.scansToday,
      }));

  const totalPeriodScans = isCustomScope
    ? data?.totalScans ?? 0
    : days.reduce((sum, d) => sum + d.timeIns + d.timeOuts, 0);

  const maxSingleMetric = Math.max(1, ...days.map((d) => Math.max(d.timeIns, d.timeOuts)));
  const yAxisMax = Math.max(4, Math.ceil(maxSingleMetric * 1.25));
  const yAxisMid = Math.round(yAxisMax / 2);
  const hasCheckpointActivity = locations.length > 0;
  const today = !isCustomScope ? days.at(-1) : undefined;
  const cardRate = data?.roster.active ? Math.round((data.roster.with_cards / data.roster.active) * 100) : 0;
  const hasAttendance = days.some((day) => day.timeIns + day.timeOuts > 0);

  if (loading && !data) {
    return <OverviewSkeleton />;
  }

  if (!data) {
    return (
      <div className="flex flex-col items-center justify-center rounded-3xl border border-[#E5E0EB] bg-white px-6 py-16 text-center">
        <p className="text-base font-extrabold text-[#24133F]">Overview unavailable offline</p>
        <p className="mt-1 max-w-sm text-xs text-[#756883]">
          No cached overview snapshot is saved yet. Reconnect to the internet and try again.
        </p>
        <button
          type="button"
          onClick={() => void refresh()}
          className="mt-4 rounded-xl bg-[#7026B7] px-4 py-2 text-xs font-bold text-white shadow-[0_4px_0_0_#451475] hover:bg-[#631FA4] active:translate-y-[2px] active:shadow-none transition-all cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-8">
      {/* Hero Banner */}
      {isEventMode ? (
        <section className="relative rounded-[28px] bg-[#351567] px-6 py-7 text-white sm:px-9 sm:py-9">
          <div className="relative z-10 max-w-[75%] sm:max-w-[70%]">
            <h1 className="text-2xl font-black uppercase tracking-wide sm:text-4xl">
              {data.event.name}
            </h1>
            <p className="mt-2 text-sm font-medium text-[#EEE1FA]">
              {formatEventDateRange(data.event.start_date, data.event.end_date)}
              {data.event.description ? ` · ${data.event.description}` : ''}
            </p>
            <p className="text-xs text-[#D7B9FA] font-medium mt-0.5">
              Notre Dame of Midsayap College
            </p>
            <button
              type="button"
              onClick={toggleEventTray}
              className="mt-3.5 inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-white/15 hover:bg-white/25 active:scale-95 text-xs font-bold text-white transition-all duration-200 cursor-pointer backdrop-blur-xs shadow-xs"
            >
              <span>{isPillOpen ? 'Close' : 'Change Event'}</span>
              <ChevronDown className={cn("h-3.5 w-3.5 transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]", isPillOpen && "rotate-180")} />
            </button>
          </div>
          <div className="pointer-events-none absolute -bottom-4 -right-2 sm:-bottom-[22px] sm:-right-2.5 md:-bottom-[26px] md:-right-3 z-20">
            <img
              src={hawiPeeking}
              alt=""
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
              className="h-[195px] sm:h-[235px] md:h-[265px] w-auto object-contain drop-shadow-2xl"
            />
          </div>
        </section>
      ) : isHistorical ? (
        <section className="relative rounded-[28px] bg-[#351567] px-6 py-7 text-white sm:px-9 sm:py-9">
          <div className="relative z-10 max-w-[75%] sm:max-w-[70%]">
            <h1 className="text-2xl font-black uppercase tracking-wide sm:text-4xl">
              OVERVIEW
            </h1>
            <p className="mt-2 text-sm font-medium text-[#EEE1FA]">
              Attendance across all events ({data.term.school_year} · {data.term.semester})
            </p>
            <p className="text-xs text-[#D7B9FA] font-medium mt-0.5">
              Notre Dame of Midsayap College
            </p>
            <button
              type="button"
              onClick={toggleEventTray}
              className="mt-3.5 inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-white/15 hover:bg-white/25 active:scale-95 text-xs font-bold text-white transition-all duration-200 cursor-pointer backdrop-blur-xs shadow-xs"
            >
              <span>{isPillOpen ? 'Close' : 'Select Event'}</span>
              <ChevronDown className={cn("h-3.5 w-3.5 transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]", isPillOpen && "rotate-180")} />
            </button>
          </div>
          <div className="pointer-events-none absolute -bottom-4 -right-2 sm:-bottom-[22px] sm:-right-2.5 md:-bottom-[26px] md:-right-3 z-20">
            <img
              src={hawiPeeking}
              alt=""
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
              className="h-[195px] sm:h-[235px] md:h-[265px] w-auto object-contain drop-shadow-2xl"
            />
          </div>
        </section>
      ) : (
        <section className="relative rounded-[28px] bg-[#351567] px-6 py-7 text-white sm:px-9 sm:py-9">
          <div className="relative z-10 max-w-[70%] sm:max-w-[65%]">
            <h1 className="text-2xl font-black uppercase tracking-wide sm:text-4xl">
              OVERVIEW
            </h1>
            <p className="mt-2 text-sm font-medium text-[#EEE1FA]">
              Attendance across all events
            </p>
            <p className="text-xs text-[#D7B9FA] font-medium mt-0.5">
              Notre Dame of Midsayap College
            </p>
            <button
              type="button"
              onClick={toggleEventTray}
              className="mt-3.5 inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-white/15 hover:bg-white/25 active:scale-95 text-xs font-bold text-white transition-all duration-200 cursor-pointer backdrop-blur-xs shadow-xs"
            >
              <span>{isPillOpen ? 'Close' : 'Select Event'}</span>
              <ChevronDown className={cn("h-3.5 w-3.5 transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]", isPillOpen && "rotate-180")} />
            </button>
          </div>
          <div className="pointer-events-none absolute -bottom-4 -right-2 sm:-bottom-[22px] sm:-right-2.5 md:-bottom-[26px] md:-right-3 z-20">
            <img
              src={hawiPeeking}
              alt=""
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
              className="h-[195px] sm:h-[235px] md:h-[265px] w-auto object-contain drop-shadow-2xl"
            />
          </div>
        </section>
      )}

      {/* Historical Context Callout Banner */}
      {isHistorical && (
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-2xl border border-purple-300 bg-white px-5 py-3.5 shadow-xs">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-purple-100 text-[#7026B7]">
              <History className="h-4 w-4" />
            </div>
            <div>
              <p className="text-xs font-bold text-[#24133F]">
                Viewing Historical Term Archive ({data.term.school_year} · {data.term.semester})
              </p>
              <p className="text-[11px] text-[#756883] mt-0.5">
                Overview metrics and charts reflect aggregate records for this academic term.
              </p>
            </div>
          </div>

          {activeTerm && (
            <button
              type="button"
              onClick={() => setSelectedTerm(activeTerm)}
              className="inline-flex items-center justify-center gap-1.5 self-start sm:self-auto px-3 py-1.5 rounded-xl text-xs font-bold text-white bg-[#7026B7] hover:bg-[#5E1E9E] transition-all active:scale-95 shadow-xs cursor-pointer shrink-0"
            >
              <span>Return to Live Today</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {/* When Event Tray is open, it replaces the contents below with scrollable purple cards */}
      {isEventTrayOpen ? (
        <section
          className={cn(
            'space-y-4 transition-all duration-300 ease-out',
            isClosingTray ? 'opacity-0 -translate-y-2' : 'animate-in fade-in-50 slide-in-from-top-3 duration-300 fill-mode-forwards'
          )}
        >
          <style>{`
            @keyframes mobileCardEnter {
              0% {
                opacity: 0;
                transform: translateY(-14px);
              }
              100% {
                opacity: 1;
                transform: translateY(0);
              }
            }
            @keyframes mobileCardExit {
              0% {
                opacity: 1;
                transform: translateY(0);
              }
              100% {
                opacity: 0;
                transform: translateY(-10px);
              }
            }
          `}</style>

          <div className="flex items-center justify-between px-1">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#756883]">
              Select Event
            </h3>
            <span className="text-xs font-semibold text-[#A59CAC]">
              {eventsInTerm.length} {eventsInTerm.length === 1 ? 'event' : 'events'} recorded
            </span>
          </div>

          {/* Selectable items: exclude whichever item is currently displayed in the top container */}
          {(() => {
            const selectableItems = isEventMode
              ? [
                  {
                    id: 'overview',
                    name: 'OVERVIEW',
                    subtext: 'Attendance across all events',
                    dateText: undefined,
                    isOngoing: false,
                  },
                  ...eventsInTerm
                    .filter((ev) => ev.id !== data?.event?.id)
                    .map((ev) => ({
                      id: ev.id,
                      name: ev.name,
                      subtext: undefined,
                      dateText: formatEventDateRange(ev.start_date, ev.end_date),
                      isOngoing: getEventStatus(ev.start_date, ev.end_date) === 'ongoing',
                    })),
                ]
              : eventsInTerm.map((ev) => ({
                  id: ev.id,
                  name: ev.name,
                  subtext: undefined,
                  dateText: formatEventDateRange(ev.start_date, ev.end_date),
                  isOngoing: getEventStatus(ev.start_date, ev.end_date) === 'ongoing',
                }));

            return (
              <div className="max-h-[600px] overflow-y-auto pr-1.5 pb-2 [scrollbar-width:thin]">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {selectableItems.map((item, index) => (
                    <div
                      key={item.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => handleSelectScope(item.id)}
                      style={{
                        animation: isClosingTray
                          ? `mobileCardExit 180ms cubic-bezier(0.25, 1, 0.5, 1) ${(selectableItems.length - 1 - index) * 28}ms both`
                          : `mobileCardEnter 340ms cubic-bezier(0.16, 1, 0.3, 1) ${index * 45}ms both`,
                      }}
                      className="relative overflow-hidden rounded-[24px] bg-[#351567] hover:bg-[#2A1054] hover:-translate-y-0.5 active:scale-[0.99] p-5 sm:p-6 text-white transition-all duration-200 cursor-pointer shadow-md group"
                    >
                      <div className="relative z-10 max-w-[70%] sm:max-w-[75%] space-y-1">
                        <h4 className="text-base sm:text-lg font-black tracking-wide uppercase text-white truncate">
                          {item.name}
                        </h4>
                        {item.subtext && (
                          <p className="text-xs font-medium text-[#EEE1FA]">
                            {item.subtext}
                          </p>
                        )}
                        {item.dateText && (
                          <p className="text-xs font-medium text-[#EEE1FA]">
                            {item.dateText}
                          </p>
                        )}
                        <p className="text-[11px] text-[#D7B9FA] font-medium pt-0.5 truncate">
                          Notre Dame of Midsayap College
                        </p>
                        {item.isOngoing && (
                          <span className="inline-flex items-center gap-1 mt-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/25 text-emerald-200 border border-emerald-400/30">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                            Ongoing
                          </span>
                        )}
                      </div>
                      <div className="pointer-events-none absolute -bottom-3 -right-2 sm:-bottom-4 sm:-right-2 z-20">
                        <img
                          src={hawiPeeking}
                          alt=""
                          onError={(e) => {
                            e.currentTarget.style.display = 'none';
                          }}
                          className="h-24 sm:h-28 w-auto object-contain drop-shadow-xl transition-transform group-hover:scale-105"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}
        </section>
      ) : (
        <div className="space-y-6 animate-in fade-in-50 slide-in-from-top-2 duration-300 ease-out fill-mode-forwards">
          {/* 4 Metric KPI Cards */}
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {/* Card 1 */}
        <div className="rounded-3xl border border-[#E5E0EB] bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#756883]">
              {isEventMode ? 'Event Scans' : (isHistorical ? 'Term Scans' : 'Total Scans')}
            </span>
            <div className="rounded-xl bg-[#FAF8FC] p-2 text-[#7026B7]">
              <ScanLine className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-2xl font-black text-[#24133F]">
            {number(isEventMode ? data.totalScans : (isHistorical ? data.totalScans : totalPeriodScans))}
          </p>
          <p className="mt-1 text-[11px] text-[#A59CAC]">
            {isEventMode
              ? 'Total scans for this event'
              : (isHistorical ? 'Total scans in semester' : 'Total scans recorded across all events')}
          </p>
        </div>

        {/* Card 2 */}
        <div className="rounded-3xl border border-[#E5E0EB] bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#756883]">
              {isEventMode ? 'Attendees' : (isHistorical ? 'Term Events' : 'Active students')}
            </span>
            <div className="rounded-xl bg-[#FAF8FC] p-2 text-[#7026B7]">
              {isHistorical ? <Calendar className="h-4 w-4" /> : <Users className="h-4 w-4" />}
            </div>
          </div>
          <p className="mt-3 text-2xl font-black text-[#24133F]">
            {number(
              isEventMode
                ? data.uniqueStudents
                : (isHistorical ? data.events.length : data?.roster.active)
            )}
          </p>
          <p className="mt-1 text-[11px] text-[#A59CAC]">
            {isEventMode
              ? 'Unique student attendees'
              : (isHistorical ? 'Events scheduled in term' : 'Registered active students')}
          </p>
        </div>

        {/* Card 3 */}
        <div className="rounded-3xl border border-[#E5E0EB] bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#756883]">
              {isEventMode ? 'Turnout Rate' : 'Cards assigned'}
            </span>
            <div className="rounded-xl bg-[#FAF8FC] p-2 text-[#7026B7]">
              <CreditCard className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-2xl font-black text-[#24133F]">
            {isEventMode
              ? `${data.roster.active ? Math.round((data.uniqueStudents / data.roster.active) * 100) : 0}%`
              : `${cardRate}%`}
          </p>
          <p className="mt-1 text-[11px] text-[#A59CAC]">
            {isEventMode ? 'Of active student roster' : 'Students with RFID card'}
          </p>
        </div>

        {/* Card 4 */}
        <div className="rounded-3xl border border-[#E5E0EB] bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#756883]">
              {isEventMode ? 'Checkpoints' : (isHistorical ? 'Active Checkpoints' : 'Checkpoints')}
            </span>
            <div className="rounded-xl bg-[#FAF8FC] p-2 text-[#7026B7]">
              <MapPin className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-2xl font-black text-[#24133F]">
            {number(
              isCustomScope
                ? data.checkpoints.filter((c) => c.total > 0).length || data.checkpoints.length
                : data?.metrics.totalLocations
            )}
          </p>
          <p className="mt-1 text-[11px] text-[#A59CAC]">
            {isEventMode
              ? 'Active checkpoints used'
              : (isHistorical ? 'Locations with activity' : 'Configured scan locations')}
          </p>
        </div>
      </section>

      {/* Main Charts Row */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-3 min-w-0">
        {/* Attendance Volume Chart */}
        <div className="min-w-0 rounded-3xl border border-[#E5E0EB] bg-white p-6 shadow-xs lg:col-span-2 flex flex-col justify-between">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-[#24133F]">
                  {isEventMode
                    ? `${data.event.name} Attendance`
                    : (isHistorical ? `Attendance volume (${data.term.semester})` : 'Attendance volume')}
                </h2>
                <span className="rounded-full bg-purple-50 border border-purple-200/80 px-2 py-0.5 text-[11px] font-bold text-[#7026B7]">
                  {totalPeriodScans} {totalPeriodScans === 1 ? 'scan' : 'scans'}
                </span>
              </div>
              <p className="text-xs text-[#756883] mt-0.5">
                {isEventMode
                  ? `Daily scans recorded for ${data.event.name}`
                  : (isHistorical
                      ? `Daily scans recorded across ${data.term.school_year} ${data.term.semester}`
                      : 'Total daily scans recorded by date')}
              </p>
            </div>

            <div className="flex items-center gap-4">
              {/* Legend: Green for Time-In, Red for Time-Out */}
              <div className="flex items-center gap-3 text-[11px] font-semibold text-[#756883]">
                <div className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#10B981]" />
                  <span className="font-bold text-emerald-700">Time-In</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#EF4444]" />
                  <span className="font-bold text-rose-700">Time-Out</span>
                </div>
              </div>

              <Link
                to={isCustomScope ? '/reports' : '/attendance'}
                className="inline-flex items-center gap-1 text-xs font-bold text-[#7026B7] hover:underline shrink-0"
              >
                {isCustomScope ? 'View Reports' : 'Full logs'} <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
          </div>

          <div className="mt-6 flex gap-3 h-52">
            {/* Y-Axis Scale Marks */}
            <div className="flex flex-col justify-between text-[10px] font-semibold text-[#A59CAC] pb-6 shrink-0 text-right w-6 tabular-nums">
              <span>{yAxisMax}</span>
              <span>{yAxisMid}</span>
              <span>0</span>
            </div>

            {/* Main Chart Area */}
            <div className="relative flex-1 flex flex-col justify-between">
              {/* Horizontal Grid Guidelines */}
              <div className="pointer-events-none absolute inset-x-0 top-0 bottom-6 flex flex-col justify-between z-0">
                <div className="w-full border-b border-dashed border-slate-100" />
                <div className="w-full border-b border-dashed border-slate-100" />
                <div className="w-full border-b border-slate-200" />
              </div>

              {hasAttendance ? (
                <div className="relative z-10 flex-1 flex items-end gap-2 sm:gap-4 pb-6 overflow-x-auto [scrollbar-width:thin]">
                  {days.map((day, idx) => {
                    const inHeight =
                      day.timeIns > 0 ? Math.min(100, Math.round((day.timeIns / yAxisMax) * 100)) : 0;
                    const outHeight =
                      day.timeOuts > 0 ? Math.min(100, Math.round((day.timeOuts / yAxisMax) * 100)) : 0;
                    const total = day.timeIns + day.timeOuts;
                    const isHovered = hoveredDay === idx;
                    const isToday = !isHistorical && day.date === today?.date;

                    return (
                      <div
                        key={day.date}
                        onMouseEnter={() => setHoveredDay(idx)}
                        onMouseLeave={() => setHoveredDay(null)}
                        className={`relative flex-1 min-w-[38px] flex flex-col items-center justify-end h-full rounded-xl transition-all cursor-pointer py-1 ${
                          isHovered ? 'bg-purple-50/50' : ''
                        }`}
                      >
                        {/* Floating Tooltip */}
                        {isHovered && (
                          <div className="absolute -top-14 z-30 flex flex-col items-center pointer-events-none animate-in fade-in zoom-in-95 duration-100">
                            <div className="rounded-xl bg-white border border-[#E5E0EB] px-3 py-1.5 text-center text-[#24133F] shadow-lg text-[11px] whitespace-nowrap">
                              <span className="font-extrabold text-xs text-[#24133F]">
                                {formatDay(day.date)}{' '}
                                <span className="font-semibold text-[#7026B7] text-[10px]">
                                  ({total} {total === 1 ? 'scan' : 'scans'})
                                </span>
                              </span>
                              <div className="flex items-center justify-center gap-2 mt-0.5 text-[11px]">
                                <span className="flex items-center gap-1 text-emerald-600 font-bold">
                                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                                  In: {day.timeIns}
                                </span>
                                <span className="text-slate-300">·</span>
                                <span className="flex items-center gap-1 text-rose-600 font-bold">
                                  <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
                                  Out: {day.timeOuts}
                                </span>
                              </div>
                            </div>
                            <div className="h-1.5 w-1.5 -rotate-45 bg-white border-b border-r border-[#E5E0EB] -mt-1" />
                          </div>
                        )}

                        {/* Side-by-side Pair of Bars */}
                        <div className="w-full flex justify-center items-end gap-1.5 sm:gap-2.5 h-full">
                          {/* Time In Bar (Green) */}
                          <div className="flex flex-col items-center justify-end h-full">
                            {day.timeIns > 0 ? (
                              <>
                                <span
                                  className={`text-[11px] font-bold mb-1.5 tabular-nums transition-colors ${
                                    isHovered ? 'text-emerald-700 scale-110 font-extrabold' : 'text-emerald-600'
                                  }`}
                                >
                                  {day.timeIns}
                                </span>
                                <div
                                  style={{ height: `${inHeight}%` }}
                                  className="w-4 sm:w-6 md:w-7 rounded-t-lg bg-[#10B981] shadow-xs transition-all duration-300 hover:brightness-110"
                                  title={`Time In: ${day.timeIns}`}
                                />
                              </>
                            ) : (
                              <div className="h-1.5 w-4 sm:w-6 md:w-7 rounded-full bg-slate-200" title="Time In: 0" />
                            )}
                          </div>

                          {/* Time Out Bar (Red) */}
                          <div className="flex flex-col items-center justify-end h-full">
                            {day.timeOuts > 0 ? (
                              <>
                                <span
                                  className={`text-[11px] font-bold mb-1.5 tabular-nums transition-colors ${
                                    isHovered ? 'text-rose-700 scale-110 font-extrabold' : 'text-rose-600'
                                  }`}
                                >
                                  {day.timeOuts}
                                </span>
                                <div
                                  style={{ height: `${outHeight}%` }}
                                  className="w-4 sm:w-6 md:w-7 rounded-t-lg bg-[#EF4444] shadow-xs transition-all duration-300 hover:brightness-110"
                                  title={`Time Out: ${day.timeOuts}`}
                                />
                              </>
                            ) : (
                              <div className="h-1.5 w-4 sm:w-6 md:w-7 rounded-full bg-slate-200" title="Time Out: 0" />
                            )}
                          </div>
                        </div>

                        {/* Date Label under baseline */}
                        <div className="absolute -bottom-5 flex items-center justify-center">
                          <span
                            className={`text-[10px] font-semibold whitespace-nowrap transition-colors ${
                              isToday
                                ? 'text-[#7026B7] font-bold'
                                : isHovered
                                ? 'text-slate-900 font-bold'
                                : 'text-[#756883]'
                            }`}
                          >
                            {formatDay(day.date)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="h-full w-full flex items-center justify-center text-xs text-[#756883] pb-6">
                  {isEventMode
                    ? `No attendance scans recorded for ${data.event.name} yet.`
                    : isHistorical
                    ? 'No attendance scans recorded for this semester.'
                    : 'No attendance scans recorded for this period yet.'}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Checkpoint Activity List */}
        <div className="min-w-0 rounded-3xl border border-[#E5E0EB] bg-white shadow-xs overflow-hidden flex flex-col justify-between">
          <div className="p-6 pb-2">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-[#24133F]">Checkpoint activity</h2>
              <Link to="/locations" className="text-xs font-bold text-[#7026B7] hover:underline">
                Manage
              </Link>
            </div>
            <p className="text-xs text-[#756883] mt-0.5">
              {isEventMode
                ? `Distribution across scan locations for ${data.event.name}`
                : isHistorical
                ? `Distribution across scan locations in ${data.term.semester}`
                : 'Distribution across scan locations'}
            </p>
          </div>

          <div className="mt-2 space-y-1.5 max-h-[290px] overflow-y-auto px-6 pb-6 [scrollbar-width:thin]">
            {hasCheckpointActivity ? (
              locations.map((loc) => {
                const hasScans = loc.scans > 0;
                return (
                  <div
                    key={loc.id}
                    className="flex items-center justify-between py-2 px-3 rounded-xl hover:bg-[#FAF8FC] transition-colors border border-transparent hover:border-[#F1EEF4]"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 pr-3">
                      <div
                        className={cn(
                          'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors',
                          hasScans ? 'bg-[#F5F0FA] text-[#7026B7]' : 'bg-slate-100 text-slate-400'
                        )}
                      >
                        <MapPin className="h-3.5 w-3.5" />
                      </div>
                      <span className="text-xs font-semibold text-[#24133F] truncate">{loc.name}</span>
                    </div>
                    <span
                      className={cn(
                        'text-[11px] font-bold px-2.5 py-0.5 rounded-full shrink-0 tabular-nums',
                        hasScans
                          ? 'bg-purple-50 text-[#7026B7] border border-purple-200/80'
                          : 'bg-slate-50 text-slate-400 border border-slate-200/60'
                      )}
                    >
                      {loc.scans} {loc.scans === 1 ? 'scan' : 'scans'}
                    </span>
                  </div>
                );
              })
            ) : (
              <p className="py-8 text-center text-xs text-[#756883]">
                {isHistorical
                  ? 'No scan activity at checkpoints for this semester.'
                  : 'No scan activity at checkpoints today.'}
              </p>
            )}
          </div>
        </div>
      </section>
        </div>
      )}

      {/* TEMP: Scan-to-Confirmation Time Tracking (Testing Only — remove before production) */}
      <ScanTimingTestPanel />
    </div>
  );
}

export default OverviewPage;
