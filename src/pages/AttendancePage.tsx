import { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { UserAvatar } from '../components/common/DefaultAvatar';
import {
  Activity,
  AlertCircle,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  GraduationCap,
  Plus,
  Search,
  Users,
  MapPin,
  Pencil,
  CheckCircle2,
  Trash2,
  X,
  ArrowLeft,
  Loader2,
} from 'lucide-react';
import { useToast } from '../context';
import { Button } from '../components/common/Button';
import { Dropdown } from '../components/common/Dropdown';
import { Drawer } from '../components/common/Drawer';
import { DeleteConfirmationModal } from '../components/common/DeleteConfirmationModal';
import { EmptyState } from '../components/common/EmptyState';
import { LoadingState } from '../components/common/LoadingState';
import { CreateEventModal } from '../features/events/views/CreateEventModal';
import { EditTimeWindowDrawer } from '../features/events/views/EditTimeWindowDrawer';
import {
  AssignOfficersDrawer,
  type AssignedOfficer,
} from '../features/events/views/AssignOfficersDrawer';
import { adminService } from '../services/adminService';
import { useAcademicTerm } from '../context/AcademicTermContext';
import { getEventStatus, getSessionStatus } from '../utils/status';
import type { EventRecord, SessionRecord } from '../types';
import hawiQuestionImg from '../assets/illustrations/Hawi Question.png';

interface SessionItem {
  id: string;
  name: string;
  date: string;
  timeInStart: string;
  timeInEnd: string;
  timeOutStart: string;
  timeOutEnd: string;
  timeWindow: string;
  status: 'Active' | 'Upcoming' | 'Completed';
  officers: AssignedOfficer[];
}

interface DaySchedule {
  dayId: string;
  dayLabel: string;
  dateStr: string;
  ymd: string;
  sessions: SessionItem[];
  status: 'Active' | 'Upcoming' | 'Not Started';
}

interface EventData {
  id: string;
  name: string;
  description: string | null;
  startDate: string;
  endDate: string;
  dateRange: string;
  durationDays: number;
  status: 'Ongoing' | 'Upcoming' | 'Completed';
  days: DaySchedule[];
}

function formatTo12(timeStr: string): string {
  if (!timeStr) return '--:--';
  const [hStr, mStr] = timeStr.split(':');
  const h = parseInt(hStr, 10) || 0;
  const m = parseInt(mStr, 10) || 0;
  const period = h >= 12 ? 'PM' : 'AM';
  const hr = h % 12 || 12;
  return `${hr}:${String(m).padStart(2, '0')} ${period}`;
}

export function getAcademicYear(dateStr?: string | null): string {
  if (!dateStr) return '';
  const d = new Date(dateStr.slice(0, 10) + 'T00:00:00');
  if (isNaN(d.getTime())) return '';
  const year = d.getFullYear();
  const month = d.getMonth(); // 0 = Jan, 7 = Aug
  return month >= 7 ? `A.Y. ${year}–${year + 1}` : `A.Y. ${year - 1}–${year}`;
}

function formatDateDisplay(dateStr: string) {
  if (!dateStr) return '';
  return new Date(`${dateStr.slice(0, 10)}T00:00:00+08:00`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'Asia/Manila',
  });
}

function formatDateRangeLabel(startDate: string, endDate: string): { label: string; daysCount: number } {
  try {
    const d1 = new Date(`${startDate.slice(0, 10)}T00:00:00+08:00`);
    const d2 = new Date(`${endDate.slice(0, 10)}T00:00:00+08:00`);
    const daysCount = Math.max(1, Math.ceil((d2.getTime() - d1.getTime()) / (1000 * 60 * 60 * 24)) + 1);
    const startFormatted = d1.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'Asia/Manila' });
    const endFormatted = d2.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'Asia/Manila' });
    const rangeText = startDate === endDate ? startFormatted : `${startFormatted} - ${endFormatted}`;
    return {
      label: `${rangeText} · ${daysCount} ${daysCount === 1 ? 'day' : 'days'}`,
      daysCount,
    };
  } catch {
    return { label: `${startDate} - ${endDate}`, daysCount: 1 };
  }
}

export function AttendancePage() {
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [selectedEventId, setSelectedEventId] = useState<string>(() => searchParams.get('eventId') || '');
  const [eventData, setEventData] = useState<EventData | null>(null);
  const [serverActiveId, setServerActiveId] = useState<string | null>(null);
  const [completedEventIds, setCompletedEventIds] = useState<Set<string>>(new Set());
  const [eventToDelete, setEventToDelete] = useState<{ id: string; name: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [isDeletingEvent, setIsDeletingEvent] = useState(false);
  const [sessionToDelete, setSessionToDelete] = useState<SessionItem | null>(null);
  const [isDeletingSession, setIsDeletingSession] = useState(false);

  // Academic Term Context & Filtering
  const { terms, selectedTerm, setSelectedTerm, activeTerm } = useAcademicTerm();
  const currentTerm = selectedTerm || activeTerm || terms[0];

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [academicTermFilter, setAcademicTermFilter] = useState<string>(currentTerm?.id || 'all');

  // Sync when user changes viewing term in header selector or active term changes
  useEffect(() => {
    if (currentTerm?.id) {
      setAcademicTermFilter(currentTerm.id);
    }
  }, [currentTerm?.id]);

  // Modals state
  const [isCreateEventOpen, setIsCreateEventOpen] = useState(false);
  const [assigningSession, setAssigningSession] = useState<{
    dayId: string;
    session: SessionItem;
    dateStr: string;
  } | null>(null);

  const [highlightedSessionId, setHighlightedSessionId] = useState<string | null>(null);

  const triggerHighlight = (sessionId: string) => {
    setHighlightedSessionId(sessionId);
    setTimeout(() => {
      setHighlightedSessionId((current) => (current === sessionId ? null : current));
    }, 1200);
  };

  const showFeedback = (
    message: string,
    type: 'success' | 'delete' | 'warning' | 'info' = 'success',
    actionLabel?: string,
    onAction?: () => void
  ) => {
    showToast(message, { type, actionLabel, onAction });
  };

  const buildEventSchedule = useCallback(async (ev: EventRecord) => {
    const sessions: SessionRecord[] = await adminService.getSessions(ev.id);
    const serverOfficers = new Map<string, AssignedOfficer[]>();
    await Promise.all(sessions.map(async (session) => {
      let result = await adminService.getSessionOfficers(session.id);
      const legacyKey = `presnt_officers_${session.id}`;
      const legacy = localStorage.getItem(legacyKey);
      if (result.assignments.length === 0 && legacy) {
        try {
          const officers = JSON.parse(legacy) as AssignedOfficer[];
          const assignments = officers.flatMap((officer) => {
            if (!officer.locationId) return [];
            const types: Array<'time_in' | 'time_out'> = officer.dutyType === 'in'
              ? ['time_in'] : officer.dutyType === 'out' ? ['time_out'] : ['time_in', 'time_out'];
            return types.map((type) => ({ admin_id: officer.id, location_id: officer.locationId!, type }));
          });
          if (assignments.length) {
            await adminService.saveSessionOfficers(session.id, assignments);
            result = await adminService.getSessionOfficers(session.id);
          }
          localStorage.removeItem(legacyKey);
        } catch {
          // Keep legacy data available for a later import attempt.
        }
      } else if (result.assignments.length > 0 && legacy) {
        localStorage.removeItem(legacyKey);
      }
      const grouped = new Map<string, AssignedOfficer>();
      for (const assignment of result.assignments) {
        const key = `${assignment.admin_id}:${assignment.location_id}`;
        const existing = grouped.get(key);
        if (existing) {
          existing.dutyType = 'both';
        } else {
          grouped.set(key, {
            id: assignment.admin_id,
            name: assignment.admin_name,
            initials: assignment.admin_name.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() || '').join(''),
            avatarUrl: assignment.admin_avatar_url ?? null,
            role: assignment.admin_role === 'super_admin' ? 'Super Admin' : 'Admin',
            location: assignment.location_name,
            locationId: assignment.location_id,
            dutyType: assignment.type === 'time_in' ? 'in' : 'out',
            status: 'Offline',
          });
        }
      }
      serverOfficers.set(session.id, [...grouped.values()]);
    }));

    const { label: dateRangeLabel, daysCount } = formatDateRangeLabel(ev.start_date, ev.end_date);
    const startObj = new Date(`${ev.start_date.slice(0, 10)}T00:00:00Z`);

    const days: DaySchedule[] = Array.from({ length: daysCount }, (_, idx) => {
      const cur = new Date(startObj.getTime() + idx * 86400000);
      const y = cur.getUTCFullYear();
      const m = String(cur.getUTCMonth() + 1).padStart(2, '0');
      const d = String(cur.getUTCDate()).padStart(2, '0');
      const ymd = `${y}-${m}-${d}`;
      const dateStr = cur.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
      const dayId = `d${idx + 1}`;
      const daySessions = sessions
        .filter((s) => s.date === ymd)
        .map((s): SessionItem => {
          const rawStatus = getSessionStatus(s.date, s.time_in_start, s.time_out_end);
          const status: SessionItem['status'] =
            rawStatus === 'open' ? 'Active' : rawStatus === 'upcoming' ? 'Upcoming' : 'Completed';

          const officers = serverOfficers.get(s.id) ?? [];

          return {
            id: s.id,
            name: s.name,
            date: s.date,
            timeInStart: s.time_in_start,
            timeInEnd: s.time_in_end,
            timeOutStart: s.time_out_start,
            timeOutEnd: s.time_out_end,
            timeWindow: `IN: ${formatTo12(s.time_in_start)} - ${formatTo12(s.time_in_end)} · OUT: ${formatTo12(s.time_out_start)} - ${formatTo12(s.time_out_end)}`,
            status,
            officers,
          };
        });

      const hasActive = daySessions.some((s) => s.status === 'Active');
      const hasAny = daySessions.length > 0;

      return {
        dayId,
        dayLabel: `Day ${idx + 1} - ${dateStr}`,
        dateStr,
        ymd,
        sessions: daySessions,
        status: hasActive ? 'Active' : hasAny ? 'Upcoming' : 'Not Started',
      };
    });

    const allSessionsCompleted =
      sessions.length > 0 &&
      sessions.every((s) => getSessionStatus(s.date, s.time_in_start, s.time_out_end) === 'closed');
    const evRawStatus = allSessionsCompleted
      ? 'completed'
      : getEventStatus(ev.start_date, ev.end_date);
    const evStatus: EventData['status'] =
      evRawStatus === 'ongoing' ? 'Ongoing' : evRawStatus === 'upcoming' ? 'Upcoming' : 'Completed';

    setCompletedEventIds((prev) => {
      const has = prev.has(ev.id);
      if (allSessionsCompleted && !has) {
        const next = new Set(prev);
        next.add(ev.id);
        return next;
      }
      if (!allSessionsCompleted && has) {
        const next = new Set(prev);
        next.delete(ev.id);
        return next;
      }
      return prev;
    });

    setEventData({
      id: ev.id,
      name: ev.name,
      description: ev.description,
      startDate: ev.start_date,
      endDate: ev.end_date,
      dateRange: dateRangeLabel,
      durationDays: daysCount,
      status: evStatus,
      days,
    });
  }, []);

  const lastAutoPromotedEventIdRef = useRef<string | null>(null);

  const loadSchedule = useCallback(
    async (preferredEventId?: string) => {
      setLoading(true);
      setError('');
      try {
        const [allEvents, activeRes] = await Promise.all([
          adminService.getEvents(),
          adminService.getActiveEvent().catch(() => ({ active_event_id: null, event: null })),
        ]);
        setEvents(allEvents);

        // Check sessions of date-ongoing events: if all sessions are closed, treat event as completed (ADL-21)
        const dateOngoingEvents = allEvents.filter(
          (e) => getEventStatus(e.start_date, e.end_date) === 'ongoing'
        );
        const sessionCompletedSet = new Set<string>();
        await Promise.all(
          dateOngoingEvents.map(async (ev) => {
            try {
              const evSessions = await adminService.getSessions(ev.id);
              if (
                evSessions.length > 0 &&
                evSessions.every(
                  (s) => getSessionStatus(s.date, s.time_in_start, s.time_out_end) === 'closed'
                )
              ) {
                sessionCompletedSet.add(ev.id);
              }
            } catch {
              // Non-fatal: fall back to date-based status
            }
          })
        );
        setCompletedEventIds(sessionCompletedSet);

        const effectiveStatus = (ev: EventRecord) =>
          sessionCompletedSet.has(ev.id)
            ? 'completed'
            : getEventStatus(ev.start_date, ev.end_date);

        let activeId: string | null = null;
        if (activeRes && activeRes.active_event_id) {
          const ev = allEvents.find((e) => e.id === activeRes.active_event_id);
          if (ev && effectiveStatus(ev) !== 'completed') {
            activeId = activeRes.active_event_id;
          }
        }

        // Automatic ongoing event promotion
        const ongoingEvent = allEvents.find((e) => effectiveStatus(e) === 'ongoing');
        if (ongoingEvent) {
          const currentEv = allEvents.find((e) => e.id === activeId);
          if (!currentEv || effectiveStatus(currentEv) !== 'ongoing') {
            activeId = ongoingEvent.id;
            if (
              activeRes?.active_event_id !== ongoingEvent.id &&
              lastAutoPromotedEventIdRef.current !== ongoingEvent.id
            ) {
              lastAutoPromotedEventIdRef.current = ongoingEvent.id;
              adminService.setActiveEvent(ongoingEvent.id).catch(() => {
                if (lastAutoPromotedEventIdRef.current === ongoingEvent.id) {
                  lastAutoPromotedEventIdRef.current = null;
                }
              });
            }
          }
        }

        if (activeId) {
          localStorage.setItem('presnt_active_event_id', activeId);
        } else {
          localStorage.removeItem('presnt_active_event_id');
        }
        setServerActiveId(activeId);

        const targetId =
          preferredEventId !== undefined
            ? preferredEventId
            : searchParams.get('eventId') || '';

        if (targetId) {
          const targetEvent = allEvents.find((e) => e.id === targetId);
          if (targetEvent) {
            setSelectedEventId(targetEvent.id);
            await buildEventSchedule(targetEvent);
            return;
          }
        }

        setSelectedEventId('');
        setEventData(null);
      } catch (err: any) {
        setError(err?.response?.data?.error?.message || 'Could not load attendance schedule. Try again.');
      } finally {
        setLoading(false);
      }
    },
    [searchParams, buildEventSchedule]
  );

  const handleSelectEvent = (eventId: string) => {
    setSelectedEventId(eventId);
    setSearchParams({ eventId });
    void loadSchedule(eventId);
  };

  const handleBackToEvents = () => {
    setSelectedEventId('');
    setSearchParams({});
    setEventData(null);
  };

  const handleSetActiveEvent = async (e: React.MouseEvent, eventId: string, eventName: string) => {
    e.stopPropagation();
    if (eventId === serverActiveId) {
      return;
    }
    const ev = events.find((item) => item.id === eventId);
    if (ev && (completedEventIds.has(ev.id) || getEventStatus(ev.start_date, ev.end_date) === 'completed')) {
      showFeedback(`Cannot set completed event "${eventName}" as active.`, 'warning');
      return;
    }
    try {
      await adminService.setActiveEvent(eventId);
      setServerActiveId(eventId);
      localStorage.setItem('presnt_active_event_id', eventId);
      showFeedback(`Event "${eventName}" set as active campus event.`, 'success');
    } catch (err: any) {
      const apiMsg = err?.response?.data?.error?.message || err?.message || 'Failed to set active event.';
      showFeedback(apiMsg, 'warning');
    }
  };

  useEffect(() => {
    void loadSchedule();
  }, [loadSchedule]);

  const handleOpenAssign = (dayId: string, session: SessionItem, dateStr: string) => {
    setAssigningSession({ dayId, session, dateStr });
  };

  const handleSaveAssignedOfficers = async (updatedOfficers: AssignedOfficer[]) => {
    if (!assigningSession) return;
    const targetSessionId = assigningSession.session.id;
    const targetSessionName = assigningSession.session.name;

    const timeInLocationIds = Array.from(
      new Set(
        updatedOfficers
          .filter((o) => o.dutyType !== 'out')
          .map((o) => o.locationId)
          .filter((id): id is string => Boolean(id))
      )
    );

    const timeOutLocationIds = Array.from(
      new Set(
        updatedOfficers
          .filter((o) => o.dutyType !== 'in')
          .map((o) => o.locationId)
          .filter((id): id is string => Boolean(id))
      )
    );

    try {
      const currentLocations = await adminService.getSessionLocations(targetSessionId);
      // Merge with existing session locations so assigning officers never wipes out other session checkpoints
      const mergedTimeIn = Array.from(
        new Set([
          ...currentLocations.time_in_locations.map((l) => l.id),
          ...timeInLocationIds,
        ])
      );
      const mergedTimeOut = Array.from(
        new Set([
          ...currentLocations.time_out_locations.map((l) => l.id),
          ...timeOutLocationIds,
        ])
      );

      const sameIds = (left: string[], right: string[]) => {
        if (left.length !== right.length) return false;
        const sortedRight = [...right].sort();
        return [...left].sort().every((id, index) => id === sortedRight[index]);
      };
      if (!sameIds(mergedTimeIn, currentLocations.time_in_locations.map((location) => location.id)) ||
          !sameIds(mergedTimeOut, currentLocations.time_out_locations.map((location) => location.id))) {
        await adminService.saveSessionLocations(targetSessionId, {
          time_in_location_ids: mergedTimeIn,
          time_out_location_ids: mergedTimeOut,
          skip_notification: true,
        });
      }
      await adminService.saveSessionOfficers(targetSessionId, updatedOfficers.flatMap((officer) => {
        if (!officer.locationId) return [];
        const types: Array<'time_in' | 'time_out'> = officer.dutyType === 'in'
          ? ['time_in'] : officer.dutyType === 'out' ? ['time_out'] : ['time_in', 'time_out'];
        return types.map((type) => ({ admin_id: officer.id, location_id: officer.locationId!, type }));
      }));
      localStorage.removeItem(`presnt_officers_${targetSessionId}`);

      setEventData((prev) =>
        !prev
          ? prev
          : {
              ...prev,
              days: prev.days.map((d) =>
                d.dayId === assigningSession.dayId
                  ? {
                      ...d,
                      sessions: d.sessions.map((s) =>
                        s.id === targetSessionId ? { ...s, officers: updatedOfficers } : s
                      ),
                    }
                  : d
              ),
            }
      );
      triggerHighlight(targetSessionId);
      showFeedback(
        `Saved checkpoints & duty roles for ${targetSessionName}`,
        'success'
      );
    } catch (err: any) {
      const apiMsg = err?.response?.data?.error?.message || err?.message || 'Could not save session checkpoints.';
      showFeedback(apiMsg, 'warning');
    }
  };

  // Session edit time modal state
  const [editingTimeSession, setEditingTimeSession] = useState<{
    dayId: string;
    session: SessionItem;
    targetWindow: 'IN' | 'OUT';
  } | null>(null);
  const [startTimeInput, setStartTimeInput] = useState('07:00');
  const [endTimeInput, setEndTimeInput] = useState('09:00');

  const handleOpenEditTime = (dayId: string, session: SessionItem, targetWindow: 'IN' | 'OUT') => {
    setEditingTimeSession({ dayId, session, targetWindow });
    if (targetWindow === 'IN') {
      setStartTimeInput(session.timeInStart.slice(0, 5));
      setEndTimeInput(session.timeInEnd.slice(0, 5));
    } else {
      setStartTimeInput(session.timeOutStart.slice(0, 5));
      setEndTimeInput(session.timeOutEnd.slice(0, 5));
    }
  };

  const handleSaveEditTime = async (start: string, end: string, _formatted: string) => {
    if (!editingTimeSession) return;
    const { session: targetSession, targetWindow } = editingTimeSession;

    let newInStart = targetSession.timeInStart;
    let newInEnd = targetSession.timeInEnd;
    let newOutStart = targetSession.timeOutStart;
    let newOutEnd = targetSession.timeOutEnd;

    if (targetWindow === 'IN') {
      newInStart = `${start}:00`;
      newInEnd = `${end}:00`;
      // Ensure time_out_start >= newInEnd
      if (newOutStart < newInEnd) {
        newOutStart = newInEnd;
        if (newOutEnd <= newOutStart) {
          const [h] = newOutStart.split(':').map(Number);
          const outEndHr = Math.min(23, (h || 12) + 1);
          newOutEnd = `${String(outEndHr).padStart(2, '0')}:30:00`;
        }
      }
    } else {
      newOutStart = `${start}:00`;
      newOutEnd = `${end}:00`;
      // Ensure time_in_end <= newOutStart
      if (newInEnd > newOutStart) {
        newInEnd = newOutStart;
        if (newInEnd <= newInStart) {
          const [h] = newInEnd.split(':').map(Number);
          const inStartHr = Math.max(0, (h || 1) - 1);
          newInStart = `${String(inStartHr).padStart(2, '0')}:00:00`;
        }
      }
    }

    try {
      await adminService.updateSession(targetSession.id, {
        time_in_start: newInStart,
        time_in_end: newInEnd,
        time_out_start: newOutStart,
        time_out_end: newOutEnd,
      });
      await loadSchedule(selectedEventId);
      triggerHighlight(targetSession.id);
      showFeedback(`Updated ${targetWindow} window for "${targetSession.name}"`, 'success');
    } catch (err: any) {
      const apiMsg = err?.response?.data?.error?.message || err?.message || 'Could not update session time window.';
      showFeedback(apiMsg, 'warning');
    } finally {
      setEditingTimeSession(null);
    }
  };

  // Edit Event Modal state & handlers
  const [isEditEventOpen, setIsEditEventOpen] = useState(false);
  const [editEventName, setEditEventName] = useState('');
  const [editEventDesc, setEditEventDesc] = useState('');
  const [editEventStart, setEditEventStart] = useState('');
  const [editEventEnd, setEditEventEnd] = useState('');
  const [isSavingEvent, setIsSavingEvent] = useState(false);

  const editDurationDays = useMemo(() => {
    if (!editEventStart || !editEventEnd) return 1;
    const s = new Date(editEventStart + 'T00:00:00');
    const e = new Date(editEventEnd + 'T00:00:00');
    const diff = Math.round((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24)) + 1;
    return diff > 0 ? diff : 1;
  }, [editEventStart, editEventEnd]);

  const [editCalMonth, setEditCalMonth] = useState(() => new Date().getMonth());
  const [editCalYear, setEditCalYear] = useState(() => new Date().getFullYear());

  const handleEditDateClick = (dayStr: string) => {
    if (!editEventStart || (editEventStart && editEventEnd && editEventStart !== editEventEnd)) {
      setEditEventStart(dayStr);
      setEditEventEnd(dayStr);
    } else if (editEventStart && (!editEventEnd || editEventStart === editEventEnd)) {
      if (dayStr < editEventStart) {
        setEditEventEnd(editEventStart);
        setEditEventStart(dayStr);
      } else {
        setEditEventEnd(dayStr);
      }
    }
  };

  const handleOpenEditEvent = () => {
    if (!eventData) return;
    setEditEventName(eventData.name);
    setEditEventDesc(eventData.description || '');
    setEditEventStart(eventData.startDate);
    setEditEventEnd(eventData.endDate);
    if (eventData.startDate) {
      const d = new Date(eventData.startDate + 'T00:00:00');
      setEditCalMonth(d.getMonth());
      setEditCalYear(d.getFullYear());
    }
    setIsEditEventOpen(true);
  };

  const handleSaveEditEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventData) return;
    const trimmedName = editEventName.trim();
    if (!trimmedName) {
      showFeedback('Event name is required.', 'warning');
      return;
    }
    if (!editEventStart || !editEventEnd || editEventStart > editEventEnd) {
      showFeedback('Valid Start Date and End Date are required.', 'warning');
      return;
    }

    setIsSavingEvent(true);
    try {
      await adminService.updateEvent(eventData.id, {
        name: trimmedName,
        description: editEventDesc.trim() || null,
        start_date: editEventStart,
        end_date: editEventEnd,
      });
      showFeedback('Event details updated successfully!', 'success');
      setIsEditEventOpen(false);
      await loadSchedule(eventData.id);
    } catch (err: any) {
      const apiMsg = err?.response?.data?.error?.message || err?.message || 'Failed to update event.';
      showFeedback(apiMsg, 'warning');
    } finally {
      setIsSavingEvent(false);
    }
  };

  // Quick-add session to Day state & handler
  const [addingSlotKey, setAddingSlotKey] = useState<string | null>(null);

  const handleQuickAddSession = async (
    day: DaySchedule,
    preset: 'Morning' | 'Afternoon' | 'Evening'
  ) => {
    if (!eventData) return;
    const slotKey = `${day.dayId}-${preset}`;
    setAddingSlotKey(slotKey);

    const dayPrefix = day.dayLabel.split(' - ')[0];
    const sessionName = `${dayPrefix} - ${preset} Session`;

    let timeInStart = '07:00:00';
    let timeInEnd = '08:30:00';
    let timeOutStart = '11:00:00';
    let timeOutEnd = '12:00:00';

    if (preset === 'Afternoon') {
      timeInStart = '13:00:00';
      timeInEnd = '14:30:00';
      timeOutStart = '16:30:00';
      timeOutEnd = '17:30:00';
    } else if (preset === 'Evening') {
      timeInStart = '18:00:00';
      timeInEnd = '19:30:00';
      timeOutStart = '20:30:00';
      timeOutEnd = '21:30:00';
    }

    try {
      await adminService.createSession(eventData.id, {
        name: sessionName,
        date: day.ymd,
        time_in_start: timeInStart,
        time_in_end: timeInEnd,
        time_out_start: timeOutStart,
        time_out_end: timeOutEnd,
      });
      showFeedback(`${preset} Session added to ${dayPrefix}!`, 'success');
      await loadSchedule(eventData.id);
    } catch (err: any) {
      const apiMsg = err?.response?.data?.error?.message || err?.message || 'Failed to create session.';
      showFeedback(apiMsg, 'warning');
    } finally {
      setAddingSlotKey(null);
    }
  };




  const handleDeleteSessionConfirm = async () => {
    if (!sessionToDelete) return;
    setIsDeletingSession(true);
    try {
      await adminService.deleteSession(sessionToDelete.id);
      showFeedback(`Session "${sessionToDelete.name}" deleted successfully.`, 'success');
      setSessionToDelete(null);
      await loadSchedule(selectedEventId);
    } catch (err: any) {
      const apiMsg = err?.response?.data?.error?.message || err?.message || 'Failed to delete session.';
      showFeedback(apiMsg, 'warning');
    } finally {
      setIsDeletingSession(false);
    }
  };

  const handleCopyFromDay1 = async (targetDayId: string) => {
    if (!eventData) return;
    const day1 = eventData.days.find((d) => d.dayId === 'd1');
    const targetDay = eventData.days.find((d) => d.dayId === targetDayId);
    if (!day1 || !targetDay || day1.sessions.length === 0) {
      showFeedback('Day 1 has no configured sessions to copy.', 'warning');
      return;
    }

    try {
      for (const s of day1.sessions) {
        const created = await adminService.createSession(eventData.id, {
          name: s.name.replace(/^Day 1\s*-\s*/i, `${targetDay.dayLabel.split('-')[0].trim()} - `),
          date: targetDay.ymd,
          time_in_start: s.timeInStart,
          time_in_end: s.timeInEnd,
          time_out_start: s.timeOutStart,
          time_out_end: s.timeOutEnd,
        });
        const locIds = s.officers.map((o) => o.locationId).filter((id): id is string => Boolean(id));
        if (locIds.length > 0) {
          await adminService.saveSessionLocations(created.id, {
            time_in_location_ids: locIds,
            time_out_location_ids: locIds,
            skip_notification: true,
          });
        }
      }
      await loadSchedule(eventData.id);
      showFeedback(
        `Copied ${day1.sessions.length} session(s) from Day 1 to ${targetDay.dayLabel.split('-')[0].trim()}`,
        'success'
      );
    } catch (err: any) {
      const apiMsg = err?.response?.data?.error?.message || err?.message || 'Failed to copy sessions from Day 1.';
      showFeedback(apiMsg, 'warning');
    }
  };

  const handleDeleteEventConfirm = async () => {
    if (!eventToDelete) return;
    setIsDeletingEvent(true);
    try {
      await adminService.deleteEvent(eventToDelete.id);
      showFeedback(`Event "${eventToDelete.name}" deleted successfully.`, 'success');
      if (serverActiveId === eventToDelete.id) {
        localStorage.removeItem('presnt_active_event_id');
        setServerActiveId(null);
      }
      const deletedId = eventToDelete.id;
      setEventToDelete(null);
      if (selectedEventId === deletedId) {
        handleBackToEvents();
      }
      await loadSchedule('');
    } catch (err: any) {
      const apiMsg = err?.response?.data?.error?.message || err?.message || 'Failed to delete event.';
      showFeedback(apiMsg, 'warning');
    } finally {
      setIsDeletingEvent(false);
    }
  };

  const handleEventPublished = (createdEvent: EventRecord) => {
    handleSelectEvent(createdEvent.id);
  };

  const academicTermOptions = useMemo(() => {
    return [
      { value: 'all', label: 'All Semesters / Years' },
      ...terms.map((t) => ({
        value: t.id,
        label: `${t.school_year} · ${t.semester}${t.is_active ? ' (Active)' : ''}`,
      })),
    ];
  }, [terms]);

  const toYmd = (val?: string | null) => {
    if (!val) return '';
    return val.substring(0, 10);
  };

  const filteredEventsList = useMemo(() => {
    return events.filter((ev) => {
      if (search.trim()) {
        const q = search.toLowerCase();
        const matchesName = ev.name.toLowerCase().includes(q);
        const matchesDesc = ev.description?.toLowerCase().includes(q);
        if (!matchesName && !matchesDesc) return false;
      }

      if (statusFilter !== 'all') {
        const evRawStatus = completedEventIds.has(ev.id)
          ? 'completed'
          : getEventStatus(ev.start_date, ev.end_date);
        if (evRawStatus !== statusFilter) return false;
      }

      // Filter events by selected semester/term date window
      if (academicTermFilter !== 'all') {
        const targetTerm =
          terms.find((t) => t.id === academicTermFilter) ||
          (academicTermFilter === currentTerm?.id ? currentTerm : null);

        if (targetTerm?.start_date && targetTerm?.end_date) {
          const termStart = toYmd(targetTerm.start_date);
          const termEnd = toYmd(targetTerm.end_date);
          const evStart = toYmd(ev.start_date);
          const evEnd = toYmd(ev.end_date || ev.start_date);

          // Event must fall within/overlap with the semester date range
          if (evStart > termEnd || evEnd < termStart) {
            return false;
          }
        }
      }

      return true;
    });
  }, [events, search, statusFilter, academicTermFilter, terms, currentTerm]);

  return (
    <div className="mx-auto w-full max-w-[1180px] space-y-6 text-[#24133F]">
      {/* Top Header & Navigation */}
      {eventData ? (
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <button
              type="button"
              onClick={handleBackToEvents}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#E5E0EB] bg-white text-[#756883] hover:text-[#24133F] hover:border-brand-700 hover:bg-[#FAF7FD] transition-all shadow-2xs"
              title="Back to All Events"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div>
              <div className="flex items-center gap-1.5 text-xs text-[#756883]">
                <button
                  type="button"
                  onClick={handleBackToEvents}
                  className="hover:text-brand-700 hover:underline"
                >
                  Events & Attendance
                </button>
                <span>/</span>
                <span className="font-semibold text-brand-700">{eventData.name}</span>
              </div>
              <h1 className="text-2xl font-extrabold leading-tight text-[#24133F]">{eventData.name}</h1>
              <p className="text-xs font-semibold text-[#756883] mt-1 flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-[#756883]" />
                <span>{eventData.dateRange}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {(() => {
              const isCompleted = eventData.status === 'Completed' || getEventStatus(eventData.startDate, eventData.endDate) === 'completed';
              if (isCompleted) {
                return (
                  <span className="inline-flex items-center gap-1.5 rounded-xl bg-[#F5F3F8] border border-[#E5E0EB] px-3.5 py-2 text-xs font-semibold text-[#8C8299]">
                    Completed (Inactive)
                  </span>
                );
              }
              if (eventData.id === serverActiveId) {
                return (
                  <span className="inline-flex items-center gap-1.5 rounded-xl bg-[#E4F7EB] border border-[#17B556]/30 px-3 py-2 text-xs font-bold text-[#11883E]">
                    <CheckCircle2 className="h-4 w-4 text-[#17B556]" />
                    Active Campus Event
                  </span>
                );
              }
              return (
                <button
                  type="button"
                  onClick={(e) => void handleSetActiveEvent(e, eventData.id, eventData.name)}
                  className="rounded-xl border border-[#E5E0EB] bg-white px-3.5 py-2 text-xs font-semibold text-[#756883] hover:border-brand-700 hover:text-brand-700 hover:bg-[#FAF7FD] transition-all shadow-2xs"
                >
                  Set as Active Campus Event
                </button>
              );
            })()}

            <button
              type="button"
              onClick={handleOpenEditEvent}
              className="rounded-xl border border-[#E5E0EB] bg-white p-2 text-[#756883] hover:text-[#7026B7] hover:border-[#7026B7]/30 hover:bg-[#FAF7FD] transition-all shadow-2xs cursor-pointer"
              title="Edit Event"
            >
              <Pencil className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setEventToDelete({ id: eventData.id, name: eventData.name })}
              className="rounded-xl border border-[#E5E0EB] bg-white p-2 text-[#756883] hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 transition-all shadow-2xs cursor-pointer"
              title="Delete Event"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold leading-tight">Events &amp; Attendance</h1>
            <p className="text-xs text-[#756883]">
              Manage campus events, attendance sessions, scanning windows, and checkpoints.
            </p>
          </div>
          <Button
            variant="primary"
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={() => setIsCreateEventOpen(true)}
          >
            Create Event
          </Button>
        </div>
      )}

      {error && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {error}
          </span>
          <button type="button" onClick={() => void loadSchedule(selectedEventId)} className="underline">
            Retry
          </button>
        </div>
      )}

      {/* Toolbar: Filters (Events Directory) */}
      {!eventData && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#756883]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search events by name or description..."
                className="h-10 w-60 rounded-xl border border-[#E5E0EB] bg-white pl-9 pr-4 text-xs text-[#24133F] placeholder-[#756883] transition-all focus:border-[#7026B7] focus:outline-none focus:ring-4 focus:ring-purple-100 md:w-72"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded-full text-[#756883] hover:text-[#24133F]"
                  title="Clear search"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            <Dropdown
              value={statusFilter}
              onChange={setStatusFilter}
              icon={<Activity className="h-4 w-4 text-[#756883]" />}
              buttonClassName="h-10 rounded-xl"
              options={[
                { value: 'all', label: 'All Status' },
                { value: 'ongoing', label: 'Ongoing' },
                { value: 'upcoming', label: 'Upcoming' },
                { value: 'completed', label: 'Completed' },
              ]}
            />

            <Dropdown
              value={academicTermFilter}
              onChange={(val) => {
                setAcademicTermFilter(val);
                if (val !== 'all') {
                  const matched = terms.find((t) => t.id === val);
                  if (matched) setSelectedTerm(matched);
                }
              }}
              icon={<GraduationCap className="h-4 w-4 text-[#756883]" />}
              buttonClassName="h-10 rounded-xl font-semibold"
              options={academicTermOptions}
            />
          </div>
        </div>
      )}

      {/* Event Accordion Container */}
      {loading && !eventData ? (
        <div className="rounded-[24px] border border-[#E5E0EB] bg-white">
          <LoadingState
            title="Loading attendance schedule…"
            description="Getting your events, sessions, and checkpoints ready…"
          />
        </div>
      ) : eventData ? (
        /* Event Days Content */
        <div className="space-y-4">
          {eventData.days.map((day) => {
            return (
              <div
                key={day.dayId}
                className="rounded-2xl border border-[#E5E0EB] bg-white overflow-hidden transition-all shadow-2xs"
              >
                {/* Day Header Row */}
                <div className="flex items-center justify-between p-4 bg-[#FCFBFD]">
                  <div className="flex items-center gap-3">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-purple-50 text-[#7026B7]">
                      <Calendar className="h-4 w-4" />
                    </div>
                    <div>
                      <h3 className="text-xs font-bold text-[#24133F]">{day.dayLabel}</h3>
                      <p className="text-[10px] text-[#756883]">
                        {day.sessions.length}{' '}
                        {day.sessions.length === 1 ? 'session' : 'sessions'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {day.dayId !== 'd1' && day.sessions.length === 0 && (
                      <button
                        type="button"
                        onClick={() => void handleCopyFromDay1(day.dayId)}
                        className="flex items-center gap-1 rounded-xl border border-dashed border-[#451475]/40 bg-[#FAF7FD] px-2.5 py-1 text-[11px] font-bold text-[#451475] hover:bg-[#F3EDFB] transition-colors"
                      >
                        <Copy className="h-3 w-3" />
                        <span>Copy from Day 1</span>
                      </button>
                    )}
                    {day.sessions.length === 0 && (
                      <span className="rounded-full bg-slate-100 px-3 py-1 text-[10px] font-bold text-[#756883]">
                        No Sessions
                      </span>
                    )}
                  </div>
                </div>

                {/* Day Sessions List */}
                <div className="border-t border-[#F1EEF4] p-4 space-y-3 bg-[#FAF8FB]/40">
                  {day.sessions.length === 0 ? (
                    <p className="py-4 text-center text-xs text-[#756883]">
                      No sessions configured for this day yet.
                    </p>
                  ) : (
                    day.sessions.map((session) => {
                        const isCancelled = session.name.startsWith('[CANCELLED]');
                        const displaySessionName = isCancelled
                          ? session.name.replace(/^\[CANCELLED\]\s*/, '')
                          : session.name;

                        return (
                          <div
                            key={session.id}
                            className={`rounded-2xl border bg-white p-4 transition-colors duration-200 ${
                              isCancelled
                                ? 'border-slate-200 bg-slate-50/60 opacity-85'
                                : highlightedSessionId === session.id
                                ? 'border-[#451475] ring-2 ring-[#451475]/25'
                                : 'border-[#E5E0EB]'
                            }`}
                          >
                            {/* Session Header */}
                            <div className="flex items-center justify-between">
                              <div>
                                <div className="flex items-center gap-2">
                                  <h4
                                    className={`text-xs font-bold ${
                                      isCancelled ? 'text-slate-400 line-through' : 'text-[#24133F]'
                                    }`}
                                  >
                                    {displaySessionName}
                                  </h4>
                                  {isCancelled && (
                                    <span className="rounded-md bg-rose-50 border border-rose-200 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                                      Cancelled
                                    </span>
                                  )}
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                                  <button
                                    type="button"
                                    onClick={() => handleOpenEditTime(day.dayId, session, 'IN')}
                                    className="group inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:border-emerald-400 hover:bg-emerald-100/80 transition-all cursor-pointer shadow-2xs"
                                    title="Click to edit Time-IN window (Arrivals)"
                                  >
                                    <Clock className="h-3 w-3 text-emerald-600" />
                                    <span>IN: {formatTo12(session.timeInStart)} – {formatTo12(session.timeInEnd)}</span>
                                    <Pencil className="h-2.5 w-2.5 opacity-40 group-hover:opacity-100 transition-opacity text-emerald-700" />
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => handleOpenEditTime(day.dayId, session, 'OUT')}
                                    className="group inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50/70 px-2.5 py-1 text-[11px] font-semibold text-rose-800 hover:border-rose-400 hover:bg-rose-100/80 transition-all cursor-pointer shadow-2xs"
                                    title="Click to edit Time-OUT window (Departures)"
                                  >
                                    <Clock className="h-3 w-3 text-rose-600" />
                                    <span>OUT: {formatTo12(session.timeOutStart)} – {formatTo12(session.timeOutEnd)}</span>
                                    <Pencil className="h-2.5 w-2.5 opacity-40 group-hover:opacity-100 transition-opacity text-rose-700" />
                                  </button>
                                </div>
                              </div>

                              <div className="flex items-center gap-2.5">
                                {/* Status badge */}
<span
                                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                                    session.status === 'Active'
                                      ? 'bg-[#17B556] text-white'
                                      : session.status === 'Upcoming'
                                      ? 'bg-[#F59E0B] text-white'
                                      : 'bg-[#E4F7EB] text-[#11883E] border border-[#17B556]/30'
                                  }`}
                                >
                                  {session.status}
                                </span>


                                {/* Direct Delete Session Button */}
                                <button
                                  type="button"
                                  onClick={() => setSessionToDelete(session)}
                                  title="Delete Session"
                                  className="rounded-lg p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </div>
                            </div>

                            {/* Assigned Checkpoints / Officers Row */}
                            <div className="mt-3.5 border-t border-[#F1EEF4] pt-3">
                              <div className="flex items-center gap-1.5 text-[11px] text-[#756883]">
                                <Users className="h-3.5 w-3.5" />
                                <span>
                                  {session.officers.length > 0
                                    ? `${session.officers.length} ${
                                        session.officers.length === 1
                                          ? 'officer assigned at checkpoint'
                                          : 'officers assigned at checkpoints'
                                      }`
                                    : 'No officers assigned at checkpoints'}
                                </span>
                              </div>

                              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                                {session.officers.map((officer) => (
                                  <div
                                    key={officer.id}
                                    className="flex items-center gap-2 rounded-full border border-[#E5E0EB] bg-white py-1 pl-1.5 pr-3 shadow-2xs"
                                  >
                                    <UserAvatar src={officer.avatarUrl} alt={officer.name} className="h-6 w-6" />
                                    <div className="text-left">
                                      <p className="text-[11px] font-bold leading-tight text-[#24133F]">
                                        {officer.name}
                                      </p>
                                      <p className="flex items-center gap-0.5 text-[9px] text-[#756883]">
                                        <MapPin className="h-2 w-2 text-[#756883]" />
                                        <span>{officer.location}</span>
                                      </p>
                                    </div>
                                    <span
                                      className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${
                                        officer.dutyType === 'in'
                                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                          : officer.dutyType === 'out'
                                          ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                          : 'bg-purple-50 text-[#7026B7] border border-purple-200'
                                      }`}
                                    >
                                      {officer.dutyType === 'in'
                                        ? 'Time IN'
                                        : officer.dutyType === 'out'
                                        ? 'Time OUT'
                                        : 'IN & OUT'}
                                    </span>
                                  </div>
                                ))}

                                <button
                                  type="button"
                                  onClick={() => handleOpenAssign(day.dayId, session, day.dateStr)}
                                  className="flex items-center gap-1 rounded-full border border-dashed border-[#451475] bg-[#FAF7FD] px-3 py-1.5 text-xs font-bold text-[#451475] hover:bg-[#F3EDFB] transition-colors cursor-pointer"
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                  Assign checkpoints / officers
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}

                    {/* Missing Standard Sessions & Add Custom Session Slots */}
                    {(() => {
                      const hasMorning = day.sessions.some((s) => s.name.toLowerCase().includes('morning'));
                      const hasAfternoon = day.sessions.some((s) => s.name.toLowerCase().includes('afternoon'));
                      const hasEvening = day.sessions.some((s) => s.name.toLowerCase().includes('evening'));

                      const missingSlots: Array<{
                        type: 'Morning' | 'Afternoon' | 'Evening';
                        label: string;
                        timeHint: string;
                      }> = [];
                      if (!hasMorning) {
                        missingSlots.push({
                          type: 'Morning',
                          label: 'Add Morning Session',
                          timeHint: 'Typical: 7:00 AM - 8:30 AM · 11:00 AM - 12:00 PM',
                        });
                      }
                      if (!hasAfternoon) {
                        missingSlots.push({
                          type: 'Afternoon',
                          label: 'Add Afternoon Session',
                          timeHint: 'Typical: 1:00 PM - 2:30 PM · 4:30 PM - 5:30 PM',
                        });
                      }
                      if (!hasEvening) {
                        missingSlots.push({
                          type: 'Evening',
                          label: 'Add Evening Session',
                          timeHint: 'Typical: 6:00 PM - 7:30 PM · 8:30 PM - 9:30 PM',
                        });
                      }

                      return (
                        <div className="pt-2 space-y-2">
                          {missingSlots.length > 0 && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                              {missingSlots.map((slot) => {
                                const isAdding = addingSlotKey === `${day.dayId}-${slot.type}`;
                                return (
                                  <button
                                    key={slot.type}
                                    type="button"
                                    disabled={isAdding}
                                    onClick={() => handleQuickAddSession(day, slot.type)}
                                    className="flex items-center justify-between rounded-xl border border-dashed border-[#D4C8E2] bg-white/80 p-3 hover:border-[#7026B7] hover:bg-[#FAF7FD] transition-all text-left group cursor-pointer shadow-2xs disabled:opacity-60"
                                  >
                                    <div className="flex items-center gap-2.5">
                                      <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#FAF7FD] border border-[#E5E0EB] group-hover:border-[#7026B7]/40 text-[#7026B7]">
                                        {isAdding ? (
                                          <Loader2 className="h-4 w-4 animate-spin text-[#7026B7]" />
                                        ) : (
                                          <Plus className="h-4 w-4" />
                                        )}
                                      </div>
                                      <div>
                                        <p className="text-xs font-bold text-[#24133F] group-hover:text-[#7026B7]">
                                          {slot.label}
                                        </p>
                                        <p className="text-[10px] text-[#756883]">{slot.timeHint}</p>
                                      </div>
                                    </div>
                                    <span className="rounded-lg bg-white border border-[#E5E0EB] px-2 py-0.5 text-[10px] font-bold text-[#7026B7] group-hover:bg-[#7026B7] group-hover:text-white transition-colors">
                                      {isAdding ? 'Adding...' : '+ Add'}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
        /* Events Directory List View */
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-[#756883]">
              {filteredEventsList.length} Campus Event{filteredEventsList.length !== 1 ? 's' : ''} Listed
            </p>
          </div>

          {filteredEventsList.length === 0 ? (
            <div className="rounded-[24px] border border-[#E5E0EB] bg-white">
              <EmptyState
                variant={search || statusFilter !== 'all' || academicTermFilter !== 'all' ? 'no-search-results' : 'custom'}
                illustration={hawiQuestionImg}
                title={search || statusFilter !== 'all' || academicTermFilter !== 'all' ? 'No events found' : 'No campus events registered yet'}
                description={
                  search || statusFilter !== 'all' || academicTermFilter !== 'all'
                    ? 'No events match your current semester or filter criteria. Try selecting another semester or clearing filters.'
                    : 'There are currently no campus events registered. Create a new event to configure schedules and attendance sessions.'
                }
                action={
                  search || statusFilter !== 'all' || academicTermFilter !== 'all'
                    ? {
                        label: 'Clear Filters',
                        variant: 'secondary',
                        onClick: () => {
                          setSearch('');
                          setStatusFilter('all');
                          setAcademicTermFilter('all');
                        },
                      }
                    : {
                        label: 'Create Event',
                        variant: 'primary',
                        icon: <Plus className="h-4 w-4" />,
                        onClick: () => setIsCreateEventOpen(true),
                      }
                }
              />
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5">
              {filteredEventsList.map((ev) => {
                const dateInfo = formatDateRangeLabel(ev.start_date, ev.end_date);
                const evRawStatus = completedEventIds.has(ev.id)
                  ? 'completed'
                  : getEventStatus(ev.start_date, ev.end_date);
                const isCompleted = evRawStatus === 'completed';
                const isActiveCampus = ev.id === serverActiveId && !isCompleted;

                return (
                  <div
                    key={ev.id}
                    onClick={() => handleSelectEvent(ev.id)}
                    className="group relative flex flex-col md:flex-row md:items-center justify-between gap-4 rounded-[24px] border border-[#E5E0EB] bg-white p-5 md:p-6 shadow-2xs hover:border-brand-300 hover:shadow-sm transition-all cursor-pointer"
                  >
                    <div className="flex items-start gap-4">
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#F6F4F8] text-[#7026B7]">
                        <Calendar className="h-6 w-6" />
                      </div>
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-bold text-[#24133F]">
                            {ev.name}
                          </h3>
                          <span
                            className={`flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                              evRawStatus === 'ongoing'
                                ? 'bg-[#E4F7EB] text-[#11883E] border border-[#17B556]/20'
                                : evRawStatus === 'upcoming'
                                ? 'bg-purple-50 text-[#7026B7]'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                evRawStatus === 'ongoing'
                                  ? 'bg-[#17B556]'
                                  : evRawStatus === 'upcoming'
                                  ? 'bg-[#7026B7]'
                                  : 'bg-slate-400'
                              }`}
                            />
                            {evRawStatus.charAt(0).toUpperCase() + evRawStatus.slice(1)}
                          </span>
                        </div>

                        {ev.description && (
                          <p className="text-xs text-[#756883] line-clamp-2 max-w-2xl">
                            {ev.description}
                          </p>
                        )}

                        <p className="text-xs font-medium text-[#756883]">
                          {dateInfo.label}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 self-end md:self-center shrink-0">
                      {isCompleted ? (
                        <span className="inline-flex items-center gap-1.5 rounded-xl bg-[#F5F3F8] border border-[#E5E0EB] px-3 py-2 text-xs font-semibold text-[#8C8299]">
                          Completed (Inactive)
                        </span>
                      ) : isActiveCampus ? (
                        <span className="inline-flex items-center gap-1.5 rounded-xl bg-[#E4F7EB] border border-[#17B556]/30 px-3 py-2 text-xs font-bold text-[#11883E]">
                          <CheckCircle2 className="h-3.5 w-3.5 text-[#17B556]" />
                          Active Event
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => void handleSetActiveEvent(e, ev.id, ev.name)}
                          className="rounded-xl border border-[#E5E0EB] bg-white px-3 py-2 text-xs font-semibold text-[#756883] hover:border-brand-500 hover:text-brand-700 hover:bg-[#FAF7FD] transition-all shadow-2xs"
                        >
                          Set as Active
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleSelectEvent(ev.id)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-brand-50 hover:bg-brand-100 text-brand-700 px-4 py-2 text-xs font-bold transition-colors"
                      >
                        <span>Manage Sessions</span>
                        <ChevronRight className="h-4 w-4" />
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setEventToDelete({ id: ev.id, name: ev.name });
                        }}
                        title="Delete Event"
                        className="rounded-xl p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Edit Event Details Drawer */}
      <Drawer
        isOpen={isEditEventOpen}
        onClose={() => setIsEditEventOpen(false)}
        title="Edit Event Details"
        description="Update event information and schedule dates."
        maxWidth="md"
        footer={
          <div className="flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setIsEditEventOpen(false)}
              disabled={isSavingEvent}
              className="rounded-xl border border-[#E5E0EB] bg-white px-4 py-2.5 text-xs font-bold text-[#756883] hover:bg-slate-50 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="edit-event-form"
              disabled={isSavingEvent || !editEventName.trim()}
              className="flex items-center gap-1.5 rounded-xl bg-[#7026B7] hover:bg-[#621FA3] px-5 py-2.5 text-xs font-bold text-white shadow-[0_4px_0_0_#451475] active:translate-y-[2px] active:shadow-none transition-all disabled:opacity-50 cursor-pointer"
            >
              {isSavingEvent ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Saving Changes...</span>
                </>
              ) : (
                <span>Save Changes</span>
              )}
            </button>
          </div>
        }
      >
        <form id="edit-event-form" onSubmit={handleSaveEditEvent} className="space-y-4">
          {/* Event Name */}
          <div>
            <label className="block text-xs font-bold text-[#24133F]">
              Event Name <span className="text-rose-500 font-bold ml-0.5">*</span>
            </label>
            <input
              type="text"
              required
              value={editEventName}
              onChange={(e) => setEditEventName(e.target.value)}
              placeholder="Enter event name (e.g. Foundation Day 2026)"
              className="mt-1.5 w-full rounded-2xl border border-[#E5E0EB] px-4 py-2.5 text-xs text-[#24133F] placeholder-[#756883] focus:border-[#451475] focus:outline-none transition-colors"
            />
          </div>

          {/* Event Description */}
          <div>
            <div className="flex items-center justify-between">
              <label className="block text-xs font-bold text-[#24133F]">
                Event Description <span className="text-[10px] font-normal text-slate-400 ml-1">(Optional)</span>
              </label>
              <span className="text-[10px] text-[#756883]">{editEventDesc.length}/500</span>
            </div>
            <textarea
              rows={3}
              maxLength={500}
              value={editEventDesc}
              onChange={(e) => setEditEventDesc(e.target.value)}
              placeholder="Describe your event..."
              className="mt-1.5 w-full rounded-2xl border border-[#E5E0EB] p-4 text-xs leading-relaxed text-[#24133F] placeholder-[#756883] focus:border-[#451475] focus:outline-none transition-colors resize-none"
            />
          </div>

          {/* Event Dates Display Cards */}
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl border border-[#E5E0EB] bg-white px-3.5 py-2.5 shadow-2xs">
              <span className="block text-[10px] font-bold text-[#756883] uppercase tracking-wider mb-0.5">Start Date</span>
              <div className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-[#451475] shrink-0" />
                <span className="text-xs font-bold text-[#24133F]">
                  {formatDateDisplay(editEventStart) || 'Select on calendar'}
                </span>
              </div>
            </div>

            <div className="rounded-2xl border border-[#E5E0EB] bg-white px-3.5 py-2.5 shadow-2xs">
              <span className="block text-[10px] font-bold text-[#756883] uppercase tracking-wider mb-0.5">End Date</span>
              <div className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-[#451475] shrink-0" />
                <span className="text-xs font-bold text-[#24133F]">
                  {formatDateDisplay(editEventEnd) || 'Select on calendar'}
                </span>
              </div>
            </div>
          </div>

          {/* Interactive Calendar Month View */}
          <div className="rounded-2xl border border-[#E5E0EB] bg-[#FAF8FB]/60 p-3.5">
            <div className="flex items-center justify-between pb-2.5 border-b border-[#F1EEF4]">
              <div className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-[#451475]" />
                <span className="text-xs font-bold text-[#24133F]">
                  {new Date(editCalYear, editCalMonth).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
                </span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    if (editCalMonth === 0) {
                      setEditCalMonth(11);
                      setEditCalYear((y) => y - 1);
                    } else {
                      setEditCalMonth((m) => m - 1);
                    }
                  }}
                  className="rounded-lg p-1 text-[#756883] hover:bg-white hover:text-[#24133F] transition-colors cursor-pointer"
                  aria-label="Previous month"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (editCalMonth === 11) {
                      setEditCalMonth(0);
                      setEditCalYear((y) => y + 1);
                    } else {
                      setEditCalMonth((m) => m + 1);
                    }
                  }}
                  className="rounded-lg p-1 text-[#756883] hover:bg-white hover:text-[#24133F] transition-colors cursor-pointer"
                  aria-label="Next month"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Day headers */}
            <div className="mt-2.5 grid grid-cols-7 text-center text-[10px] font-bold text-[#756883]">
              {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((d) => (
                <div key={d} className="py-1">
                  {d}
                </div>
              ))}
            </div>

            {/* Day cells with range highlighting */}
            <div className="grid grid-cols-7 text-center text-xs">
              {(() => {
                const daysInMonth = new Date(editCalYear, editCalMonth + 1, 0).getDate();
                const firstDay = new Date(editCalYear, editCalMonth, 1).getDay();
                const cells = [];

                for (let i = 0; i < firstDay; i++) {
                  cells.push(<div key={`blank-${i}`} className="h-8" />);
                }

                for (let day = 1; day <= daysInMonth; day++) {
                  const dayStr = `${editCalYear}-${String(editCalMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                  const isStart = dayStr === editEventStart;
                  const isEnd = dayStr === editEventEnd;
                  const inRange = editEventStart && editEventEnd && dayStr > editEventStart && dayStr < editEventEnd;
                  const hasRange = editEventStart && editEventEnd && editEventStart !== editEventEnd;

                  const dayOfWeek = (firstDay + day - 1) % 7;
                  const isRowStart = dayOfWeek === 0;
                  const isRowEnd = dayOfWeek === 6;

                  cells.push(
                    <div key={day} className="relative flex h-8 items-center justify-center py-0.5">
                      {hasRange && (
                        <>
                          {isStart && (
                            <div className={`absolute right-0 top-0.5 bottom-0.5 left-1/2 bg-[#E9D5FF]/60 ${
                              isRowEnd ? 'rounded-r-full' : ''
                            }`} />
                          )}
                          {inRange && (
                            <div className={`absolute inset-x-0 top-0.5 bottom-0.5 bg-[#E9D5FF]/60 ${
                              isRowStart && isRowEnd
                                ? 'rounded-full'
                                : isRowStart
                                ? 'rounded-l-full'
                                : isRowEnd
                                ? 'rounded-r-full'
                                : ''
                            }`} />
                          )}
                          {isEnd && (
                            <div className={`absolute left-0 top-0.5 bottom-0.5 right-1/2 bg-[#E9D5FF]/60 ${
                              isRowStart ? 'rounded-l-full' : ''
                            }`} />
                          )}
                        </>
                      )}

                      <button
                        type="button"
                        onClick={() => handleEditDateClick(dayStr)}
                        className={`relative z-10 flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                          isStart || isEnd
                            ? 'bg-[#451475] font-bold text-white shadow-xs'
                            : inRange
                            ? 'text-[#451475] hover:bg-[#D8B4FE]/40'
                            : 'text-[#24133F] hover:bg-white'
                        }`}
                      >
                        {day}
                      </button>
                    </div>
                  );
                }
                return cells;
              })()}
            </div>
          </div>

          {/* Calculated Duration Box */}
          <div className="flex items-center gap-3.5 rounded-2xl bg-[#F6F4F8] p-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white shadow-xs text-[#451475]">
              <Calendar className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-[#756883]">Event Duration</p>
              <p className="text-sm font-extrabold text-[#24133F]">
                {editDurationDays} {editDurationDays === 1 ? 'day' : 'days'}
              </p>
              <p className="text-[11px] text-[#756883]">
                From {formatDateDisplay(editEventStart)} to {formatDateDisplay(editEventEnd)}
              </p>
            </div>
          </div>

          {/* Tip Box */}
          <div className="flex items-center gap-2 rounded-2xl bg-[#FAF7FD] border border-[#E9DDF8] p-3 text-xs text-[#7026B7]">
            <Clock className="h-4 w-4 shrink-0" />
            <span className="text-[11px]">
              Tip: Extending dates automatically creates new day tabs without affecting existing attendance logs.
            </span>
          </div>
        </form>
      </Drawer>

      {/* Create Event Flow Modal */}
      <CreateEventModal
        isOpen={isCreateEventOpen}
        onClose={() => setIsCreateEventOpen(false)}
        onPublished={handleEventPublished}
      />

      {/* Assign Officers & Checkpoints Drawer */}
      <AssignOfficersDrawer
        isOpen={Boolean(assigningSession)}
        onClose={() => setAssigningSession(null)}
        sessionName={assigningSession?.session.name || ''}
        sessionTime={assigningSession?.session.timeWindow || ''}
        sessionDate={assigningSession?.dateStr || ''}
        hasTimeIn={Boolean(assigningSession?.session.timeInStart && assigningSession?.session.timeInEnd)}
        hasTimeOut={Boolean(assigningSession?.session.timeOutStart && assigningSession?.session.timeOutEnd)}
        sessionStatus={
          assigningSession?.session.status === 'Active'
            ? 'Active'
            : assigningSession?.session.status === 'Upcoming'
            ? 'Upcoming'
            : 'Completed'
        }
        initialAssigned={assigningSession?.session.officers || []}
        onSave={handleSaveAssignedOfficers}
      />

      {/* Edit Session Time Window Drawer */}
      <EditTimeWindowDrawer
        isOpen={Boolean(editingTimeSession)}
        onClose={() => setEditingTimeSession(null)}
        sessionTitle={editingTimeSession ? `${editingTimeSession.session.name}` : ''}
        windowType={editingTimeSession?.targetWindow || 'IN'}
        dateStr={eventData?.days.find((d) => d.dayId === editingTimeSession?.dayId)?.dateStr}
        initialStart={startTimeInput}
        initialEnd={endTimeInput}
        onSave={handleSaveEditTime}
      />

      {/* Delete Event Confirmation Modal */}
      <DeleteConfirmationModal
        isOpen={Boolean(eventToDelete)}
        onClose={() => setEventToDelete(null)}
        onConfirm={() => void handleDeleteEventConfirm()}
        title="Delete Event"
        itemName={eventToDelete ? `event "${eventToDelete.name}"` : undefined}
        description={
          eventToDelete ? (
            <>
              Are you sure you want to delete event <span className="font-bold text-[#24133F]">"{eventToDelete.name}"</span>?
              This will permanently delete the event along with all its sessions, checkpoints, and recorded attendance logs.
            </>
          ) : undefined
        }
        confirmLabel="Delete Event"
        isDeleting={isDeletingEvent}
      />

      {/* Delete Session Confirmation Modal */}
      <DeleteConfirmationModal
        isOpen={Boolean(sessionToDelete)}
        onClose={() => setSessionToDelete(null)}
        onConfirm={() => void handleDeleteSessionConfirm()}
        title="Delete Session"
        itemName={sessionToDelete ? `session "${sessionToDelete.name}"` : undefined}
        description={
          sessionToDelete ? (
            <>
              Are you sure you want to delete session <span className="font-bold text-[#24133F]">"{sessionToDelete.name}"</span>?
              This will permanently delete the session along with its checkpoint assignments and recorded attendance logs.
            </>
          ) : undefined
        }
        confirmLabel="Delete Session"
        isDeleting={isDeletingSession}
      />
    </div>
  );
}

export default AttendancePage;
