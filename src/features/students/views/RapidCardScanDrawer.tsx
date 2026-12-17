import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { CheckCircle2, CircleAlert, SkipForward } from 'lucide-react';
import { Button } from '../../../components/common/Button';
import { request } from '../../../services/apiClient';
import { Drawer, getOpenDrawerCount } from '../../../components/common/Drawer';
import { soundManager } from '../../../utils/audioFeedback';
import { toast } from '../../../context';
import { isValidRfidUid } from '../../../utils/rfid';
import hawiTapCardImg from '../../../assets/illustrations/Hawi Tap Card.png';
import hawiCelebrateImg from '../../../assets/illustrations/Hawi Celebrate.png';
import type { StudentRecord } from '../models';
import { formatYearLevel } from '../../../utils/formatters';
import { getCourseAbbreviation, normalizeCourse } from '../../../utils/courseUtils';

export interface RapidCardScanDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  students?: StudentRecord[];
  cardlessStudents: StudentRecord[];
  onCardScannedForStudent: (
    studentId: string,
    uid: string,
    cardNumber?: string
  ) => Promise<{ success: boolean; message: string }> | { success: boolean; message: string };
}

export function sanitizePrintedCardSuffix(raw: string): string {
  return raw
    .replace(/^RFID-?/i, '')
    .replace(/^-+/, '')
    .replace(/[^A-Z0-9-]/gi, '')
    .toUpperCase();
}

export function formatPrintedCardNumber(raw: string): string {
  const suffix = sanitizePrintedCardSuffix(raw);
  return suffix ? `RFID-${suffix}` : '';
}

const SUFFIX_SET = new Set(['jr', 'jr.', 'sr', 'sr.', 'ii', 'iii', 'iv', 'v', 'vi']);
const SURNAME_PARTICLES = new Set(['de', 'del', 'dela', 'delos', 'la', 'las', 'los', 'san', 'sta', 'sta.', 'santo', 'santa']);

export function getLastNameSortKey(rawName?: string | null): string {
  const cleaned = (rawName || '').trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';
  const commaIdx = cleaned.indexOf(',');
  if (commaIdx > 0) {
    return `${cleaned.slice(0, commaIdx).trim()} ${cleaned.slice(commaIdx + 1).trim()}`.toLowerCase();
  }
  const tokens = cleaned.split(' ').filter(Boolean);
  while (tokens.length > 1 && SUFFIX_SET.has(tokens[tokens.length - 1].toLowerCase())) {
    tokens.pop();
  }
  if (tokens.length <= 1) return cleaned.toLowerCase();
  let surnameStart = tokens.length - 1;
  while (surnameStart > 1 && SURNAME_PARTICLES.has(tokens[surnameStart - 1].toLowerCase())) {
    surnameStart--;
  }
  const surname = tokens.slice(surnameStart).join(' ');
  const rest = tokens.slice(0, surnameStart).join(' ');
  return `${surname} ${rest}`.toLowerCase();
}

export const RapidCardScanDrawer: React.FC<RapidCardScanDrawerProps> = ({
  isOpen,
  onClose,
  students,
  cardlessStudents,
  onCardScannedForStudent,
}) => {
  const [inputValue, setInputValue] = useState('');
  const [assignedCount, setAssignedCount] = useState(0);
  const [isProcessing, setIsProcessing] = useState(false);
  const [queuedCount, setQueuedCount] = useState(0);
  const [lastScanned, setLastScanned] = useState<{
    uid: string;
    studentName: string;
    studentId: string;
  } | null>(null);
  const [pendingNewCard, setPendingNewCard] = useState<{
    student: StudentRecord;
    uid: string;
  } | null>(null);
  const [pendingCardNumberInput, setPendingCardNumberInput] = useState('');
  const [duplicateCardError, setDuplicateCardError] = useState('');
  const [selectedCourse, setSelectedCourse] = useState<string>('ALL');
  const [skippedIds, setSkippedIds] = useState<string[]>([]);
  const [pinnedStudentId, setPinnedStudentId] = useState<string | null>(null);
  const newCardInputRef = useRef<HTMLInputElement>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const isProcessingRef = useRef(false);
  const activeScanUidRef = useRef<string | null>(null);
  const lastAssignedStudentIdRef = useRef<string | null>(null);
  const pendingScansRef = useRef<string[]>([]);
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const successTimerRef = useRef<NodeJS.Timeout | null>(null);
  const cardCheckTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Reset & pre-warm audio context on open
  useEffect(() => {
    if (isOpen) {
      soundManager.init();
      setInputValue('');
      setAssignedCount(0);
      setLastScanned(null);
      isProcessingRef.current = false;
      activeScanUidRef.current = null;
      lastAssignedStudentIdRef.current = null;
      pendingScansRef.current = [];
      setIsProcessing(false);
      setQueuedCount(0);
      setSelectedCourse('ALL');
      setSkippedIds([]);
      setPinnedStudentId(null);
      const timer = setTimeout(() => inputRef.current?.focus(), 120);
      return () => {
        clearTimeout(timer);
        if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
        if (successTimerRef.current) clearTimeout(successTimerRef.current);
        if (cardCheckTimeoutRef.current) clearTimeout(cardCheckTimeoutRef.current);
      };
    }
  }, [isOpen]);

  // Global window listener: redirect hardware scanner keystrokes to active input if drawer is open
  useEffect(() => {
    if (!isOpen) return;

    const handleWindowKeyDown = (e: KeyboardEvent) => {
      // Do not redirect if another drawer is stacked on top
      if (getOpenDrawerCount() > 1) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const target = e.target as HTMLElement | null;

      // If pending new card input is active, ensure focus is redirected there
      if (pendingNewCard) {
        if (target !== newCardInputRef.current && (e.key.length === 1 || e.key === 'Enter')) {
          newCardInputRef.current?.focus();
        }
        return;
      }

      if (target && target.tagName === 'INPUT' && target !== inputRef.current) return;
      if (target && target.tagName === 'TEXTAREA') return;

      if (document.activeElement !== inputRef.current) {
        if (e.key.length === 1) {
          e.preventDefault();
          inputRef.current?.focus();
          setInputValue((prev) => prev + e.key);
        } else if (e.key === 'Enter') {
          inputRef.current?.focus();
        }
      }
    };

    window.addEventListener('keydown', handleWindowKeyDown);
    return () => window.removeEventListener('keydown', handleWindowKeyDown);
  }, [isOpen, pendingNewCard]);

  // Immediately focus new card input whenever pending new card prompt opens
  useEffect(() => {
    if (pendingNewCard) {
      requestAnimationFrame(() => {
        newCardInputRef.current?.focus();
        newCardInputRef.current?.select();
      });
    }
  }, [pendingNewCard]);

  const handleConfirmNewCard = async () => {
    if (!pendingNewCard || !pendingCardNumberInput.trim()) return;
    const { student, uid } = pendingNewCard;
    const cleanSuffix = sanitizePrintedCardSuffix(pendingCardNumberInput);
    if (!cleanSuffix) return;

    const formattedNumber = formatPrintedCardNumber(cleanSuffix);

    const localStudentConflict = (students || []).some(
      (s) => s.card_number?.toUpperCase() === formattedNumber && s.id !== student.id
    );
    if (localStudentConflict || duplicateCardError) {
      soundManager.playErrorBuzz();
      setDuplicateCardError(duplicateCardError || `${formattedNumber} is already registered`);
      return;
    }

    if (cardCheckTimeoutRef.current) {
      clearTimeout(cardCheckTimeoutRef.current);
      cardCheckTimeoutRef.current = null;
    }

    // --- INSTANT OPTIMISTIC ACCEPTANCE (0ms UI delay) ---
    soundManager.playSuccessBeep();
    setAssignedCount((prev) => prev + 1);
    setLastScanned({
      uid,
      studentName: student.name,
      studentId: student.student_id,
    });

    if (successTimerRef.current) clearTimeout(successTimerRef.current);
    successTimerRef.current = setTimeout(() => {
      setLastScanned(null);
    }, 1800);

    // Immediately clear modal and advance queue without waiting for API
    setPendingNewCard(null);
    setPendingCardNumberInput('');
    setDuplicateCardError('');
    setIsProcessing(false);
    isProcessingRef.current = false;
    activeScanUidRef.current = null;
    lastAssignedStudentIdRef.current = student.id;

    // Immediately refocus main USB scanner listener for next tap
    requestAnimationFrame(() => {
      inputRef.current?.focus();
    });

    // Background server sync
    try {
      const res = await onCardScannedForStudent(student.id, uid, formattedNumber);
      if (!res.success) {
        lastAssignedStudentIdRef.current = null;
        soundManager.playErrorBuzz();
        setAssignedCount((prev) => Math.max(0, prev - 1));
        toast.error(res.message || `${formattedNumber} failed to link`);
      }
    } catch (err: any) {
      lastAssignedStudentIdRef.current = null;
      soundManager.playErrorBuzz();
      setAssignedCount((prev) => Math.max(0, prev - 1));
      toast.error(err?.message || `${formattedNumber} failed to link`);
    }
  };

  const handleContainerClick = () => {
    inputRef.current?.focus();
  };

  // Exclude accounts assigned as Admin — admins should not be linked to an RFID card in Rapid Card Scanner
  const eligibleCardlessStudents = useMemo(
    () => cardlessStudents.filter((s) => !s.is_lsg_admin),
    [cardlessStudents]
  );

  // Build available course filter pills from eligible cardless students
  const courseOptions = useMemo(() => {
    const counts = new Map<string, { label: string; count: number }>();
    for (const s of eligibleCardlessStudents) {
      const norm = normalizeCourse(s.course) || 'Unassigned';
      const existing = counts.get(norm);
      if (existing) {
        existing.count += 1;
      } else {
        counts.set(norm, {
          label: norm === 'Unassigned' ? 'Other' : getCourseAbbreviation(norm),
          count: 1,
        });
      }
    }
    return Array.from(counts.entries())
      .map(([value, info]) => ({ value, ...info }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [eligibleCardlessStudents]);

  // Reset selectedCourse to ALL if the selected course no longer has remaining cardless students
  useEffect(() => {
    if (selectedCourse !== 'ALL' && !courseOptions.some((c) => c.value === selectedCourse)) {
      setSelectedCourse('ALL');
    }
  }, [courseOptions, selectedCourse]);

  // Alphabetical A-Z by Last Name, filtered by course, with skipped students rotated to the back
  const orderedQueue = useMemo(() => {
    const filtered =
      selectedCourse === 'ALL'
        ? eligibleCardlessStudents
        : eligibleCardlessStudents.filter((s) => (normalizeCourse(s.course) || 'Unassigned') === selectedCourse);

    const sorted = [...filtered].sort((a, b) =>
      getLastNameSortKey(a.name).localeCompare(getLastNameSortKey(b.name), 'en', { sensitivity: 'base' })
    );

    if (skippedIds.length === 0) return sorted;

    const skipRank = new Map<string, number>();
    skippedIds.forEach((id, idx) => skipRank.set(id, idx));

    const notSkipped: StudentRecord[] = [];
    const skipped: StudentRecord[] = [];
    for (const st of sorted) {
      if (skipRank.has(st.id)) {
        skipped.push(st);
      } else {
        notSkipped.push(st);
      }
    }
    skipped.sort((a, b) => (skipRank.get(a.id) ?? 0) - (skipRank.get(b.id) ?? 0));
    const combined = [...notSkipped, ...skipped];

    if (pinnedStudentId) {
      const idx = combined.findIndex((s) => s.id === pinnedStudentId);
      if (idx > 0) {
        const [pinned] = combined.splice(idx, 1);
        combined.unshift(pinned);
      }
    }
    return combined;
  }, [eligibleCardlessStudents, selectedCourse, skippedIds, pinnedStudentId]);

  const currentStudent = orderedQueue[0];
  const upcomingStudents = orderedQueue.slice(1);

  const handleSkipCurrent = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!currentStudent || orderedQueue.length <= 1) return;
    if (pinnedStudentId === currentStudent.id) setPinnedStudentId(null);
    setSkippedIds((prev) => [...prev.filter((id) => id !== currentStudent.id), currentStudent.id]);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const handleSelectUpcoming = (studentId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setPinnedStudentId(studentId);
    setSkippedIds((prev) => prev.filter((id) => id !== studentId));
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const processScan = useCallback(
    async (rawUid: string) => {
      const clean = rawUid.trim().toUpperCase();
      if (!clean) return;

      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }

      // Hold a second tap until the first card moves the student queue forward.
      if (isProcessingRef.current || currentStudent?.id === lastAssignedStudentIdRef.current) {
        if (clean !== activeScanUidRef.current && pendingScansRef.current.at(-1) !== clean) {
          pendingScansRef.current.push(clean);
          setQueuedCount(pendingScansRef.current.length);
        }
        setInputValue('');
        return;
      }

      const targetStudent = currentStudent;
      if (!targetStudent) {
        soundManager.playErrorBuzz();
        toast.info('All cardless students in queue have been assigned.');
        setInputValue('');
        return;
      }

      // Format validation (< 1ms)
      if (!isValidRfidUid(clean)) {
        soundManager.playErrorBuzz();
        toast.error('Invalid RFID card UID format.');
        setInputValue('');
        return;
      }

      // In-memory duplicate check (< 1ms)
      const duplicateStudent = students?.find(
        (s) => s.rfid_uid?.trim().toUpperCase() === clean && s.id !== targetStudent.id
      );
      if (duplicateStudent) {
        soundManager.playErrorBuzz();
        toast.error(`Card ${clean} is already assigned to ${duplicateStudent.name} (${duplicateStudent.student_id})!`);
        setInputValue('');
        return;
      }

      isProcessingRef.current = true;
      activeScanUidRef.current = clean;
      setIsProcessing(true);
      setInputValue('');

      // Check card registration status in inventory
      let cardLookup: { id: string; uid: string; card_number: string; status: string } | null = null;
      try {
        const res = await request.get<{ card: { id: string; uid: string; card_number: string; status: string } | null }>(
          `/cards/lookup/${encodeURIComponent(clean)}`
        );
        cardLookup = res?.card ?? null;
      } catch {
        // Continue
      }

      if (cardLookup) {
        if (cardLookup.status === 'issued') {
          soundManager.playErrorBuzz();
          toast.error(`Card ${cardLookup.card_number} is already issued to another student!`);
          isProcessingRef.current = false;
          activeScanUidRef.current = null;
          setIsProcessing(false);
          inputRef.current?.focus();
          return;
        }
        if (cardLookup.status === 'lost' || cardLookup.status === 'damaged') {
          soundManager.playErrorBuzz();
          toast.error(`Card ${cardLookup.card_number} is marked as ${cardLookup.status}!`);
          isProcessingRef.current = false;
          activeScanUidRef.current = null;
          setIsProcessing(false);
          inputRef.current?.focus();
          return;
        }

        // Available card in inventory: link directly!
        lastAssignedStudentIdRef.current = targetStudent.id;
        soundManager.playSuccessBeep();
        setAssignedCount((prev) => prev + 1);
        setLastScanned({
          uid: clean,
          studentName: targetStudent.name,
          studentId: targetStudent.student_id,
        });

        if (successTimerRef.current) clearTimeout(successTimerRef.current);
        successTimerRef.current = setTimeout(() => {
          setLastScanned(null);
        }, 1800);

        try {
          const res = await onCardScannedForStudent(targetStudent.id, clean, cardLookup.card_number);
          if (!res.success) {
            lastAssignedStudentIdRef.current = null;
            soundManager.playErrorBuzz();
            setAssignedCount((prev) => Math.max(0, prev - 1));
            setLastScanned(null);
          }
        } catch {
          lastAssignedStudentIdRef.current = null;
          soundManager.playErrorBuzz();
          setAssignedCount((prev) => Math.max(0, prev - 1));
          setLastScanned(null);
        } finally {
          isProcessingRef.current = false;
          activeScanUidRef.current = null;
          setIsProcessing(false);
          inputRef.current?.focus();
        }
      } else {
        // Brand new card: prompt for printed card number so it gets registered in rfid_cards
        setPendingNewCard({ student: targetStudent, uid: clean });
        setPendingCardNumberInput('');
        isProcessingRef.current = false;
        activeScanUidRef.current = null;
        setIsProcessing(false);
        requestAnimationFrame(() => {
          newCardInputRef.current?.focus();
          newCardInputRef.current?.select();
        });
      }
    },
    [currentStudent, students, onCardScannedForStudent]
  );

  useEffect(() => {
    if (!isOpen || isProcessing || !currentStudent || currentStudent.id === lastAssignedStudentIdRef.current) return;
    const nextUid = pendingScansRef.current.shift();
    if (!nextUid) return;
    setQueuedCount(pendingScansRef.current.length);
    void processScan(nextUid);
  }, [isOpen, isProcessing, currentStudent, queuedCount, processScan]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setInputValue(val);

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    // Auto-detect fast hardware scanner typing (220ms idle debounce avoids mid-burst 8-digit truncation;
    // readers that send Enter still submit immediately via handleKeyDown with 0ms delay).
    const clean = val.trim().toUpperCase();
    if (isValidRfidUid(clean) && clean.length >= 8 && clean.length <= 16) {
      debounceTimerRef.current = setTimeout(() => {
        debounceTimerRef.current = null;
        void processScan(clean);
      }, 220);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const rawUid = (e.currentTarget.value || inputValue).trim();
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      void processScan(rawUid);
    }
  };

  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      title="Rapid card scanner"
      maxWidth="lg"
      footer={
        <div className="flex items-center justify-between">
          <span className="text-xs text-[#756883] tabular-nums font-medium">
            {assignedCount} card{assignedCount === 1 ? '' : 's'} assigned this session
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-[#7026B7] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#621FA3] shadow-[0_4px_0_0_#451475] active:translate-y-[2px] active:shadow-none transition-all cursor-pointer"
          >
            Done Scanning
          </button>
        </div>
      }
    >
      <div className="flex flex-1 min-h-0 flex-col gap-3" onClick={handleContainerClick}>
        {/* Course Filter Pills */}
        {courseOptions.length > 1 && (
          <div className="flex shrink-0 flex-wrap items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => {
                setSelectedCourse('ALL');
                requestAnimationFrame(() => inputRef.current?.focus());
              }}
              className={`rounded-xl px-2.5 py-1 text-[11px] font-bold transition-all cursor-pointer ${
                selectedCourse === 'ALL'
                  ? 'bg-[#7026B7] text-white shadow-2xs'
                  : 'bg-white border border-[#E5E0EB] text-[#756883] hover:bg-purple-50 hover:text-[#24133F]'
              }`}
            >
              All ({eligibleCardlessStudents.length})
            </button>
            {courseOptions.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  setSelectedCourse(opt.value);
                  requestAnimationFrame(() => inputRef.current?.focus());
                }}
                className={`rounded-xl px-2.5 py-1 text-[11px] font-bold transition-all cursor-pointer ${
                  selectedCourse === opt.value
                    ? 'bg-[#7026B7] text-white shadow-2xs'
                    : 'bg-white border border-[#E5E0EB] text-[#756883] hover:bg-purple-50 hover:text-[#24133F]'
                }`}
              >
                {opt.label} ({opt.count})
              </button>
            ))}
          </div>
        )}

        {/* Operational Focus Workstation with Hawi Personality */}
        <div className="shrink-0 rounded-2xl border border-[#E5E0EB] bg-white p-4 sm:p-5 space-y-4">
          {currentStudent ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between border-b border-[#F1EEF4] pb-2.5">
                <span className="text-xs font-semibold text-[#756883]">
                  {orderedQueue.length} student{orderedQueue.length === 1 ? '' : 's'} remaining
                </span>
                <span className="inline-flex items-center gap-1.5 text-xs text-amber-700 font-semibold">
                  <span className="h-2 w-2 rounded-full bg-amber-500 animate-pulse" />
                  Waiting for card tap
                </span>
              </div>

              {/* Hawi side-by-side with student target */}
              <div className="flex items-center gap-4">
                <img
                  src={hawiTapCardImg}
                  alt="Hawi Tapping Card"
                  className="h-20 w-20 shrink-0 object-contain drop-shadow-sm select-none"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-lg sm:text-xl font-extrabold text-[#24133F] tracking-tight leading-snug truncate">
                      {currentStudent.name}
                    </h3>
                    {orderedQueue.length > 1 && !pendingNewCard && (
                      <button
                        type="button"
                        onClick={handleSkipCurrent}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#E5E0EB] bg-[#FAF8FC] px-2.5 py-1 text-[11px] font-bold text-[#756883] hover:border-[#7026B7] hover:text-[#7026B7] transition-colors cursor-pointer"
                        title="Move this student to the back of the queue"
                      >
                        Skip
                        <SkipForward className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-[#756883] font-medium mt-0.5">
                    <span className="font-mono text-[#24133F] font-bold">{currentStudent.student_id}</span>
                    {' · '}
                    {currentStudent.course}
                    {' · '}
                    {formatYearLevel(currentStudent.year_level)}
                  </p>
                </div>
              </div>

              {/* Register Card Form — Positioned directly below the names, matching register RFID card modal design */}
              {pendingNewCard && (
                <div className="rounded-2xl border-2 border-[#7026B7] bg-[#FAF8FC] p-4 sm:p-5 space-y-3.5 animate-in fade-in zoom-in-95 duration-150">
                  <div className="flex items-center justify-between rounded-xl border border-[#E5E0EB] bg-white px-4 py-3">
                    <span className="font-semibold text-xs text-[#756883]">Card scanned</span>
                    <span className="font-mono text-xs font-bold text-[#24133F]">{pendingNewCard.uid}</span>
                  </div>

                  <label className="block text-xs font-semibold text-[#24133F]">
                    <span>Printed Card No.</span>
                    <div className="relative mt-1.5 flex items-center rounded-xl border border-[#E5E0EB] bg-white overflow-hidden transition-all focus-within:border-[#7026B7] focus-within:ring-4 focus-within:ring-purple-100">
                      <span className="flex items-center bg-[#F4EFFB] px-3.5 py-2.5 font-mono text-xs font-black text-[#7026B7] border-r border-[#E5E0EB] select-none">
                        RFID-
                      </span>
                      <input
                        ref={(el) => {
                          (newCardInputRef as React.MutableRefObject<HTMLInputElement | null>).current = el;
                          if (el && document.activeElement !== el) {
                            el.focus();
                          }
                        }}
                        type="text"
                        autoFocus
                        value={pendingCardNumberInput}
                        onChange={(e) => {
                          const clean = sanitizePrintedCardSuffix(e.target.value);
                          setPendingCardNumberInput(clean);

                          if (cardCheckTimeoutRef.current) {
                            clearTimeout(cardCheckTimeoutRef.current);
                            cardCheckTimeoutRef.current = null;
                          }

                          if (clean) {
                            const candidate = formatPrintedCardNumber(clean);
                            const localStudentConflict = (students || []).some(
                              (s) => s.card_number?.toUpperCase() === candidate
                            );
                            if (localStudentConflict) {
                              setDuplicateCardError(`${candidate} is already registered`);
                              return;
                            }
                            setDuplicateCardError('');
                            cardCheckTimeoutRef.current = setTimeout(() => {
                              void request
                                .get<{ cards: any[] }>(`/cards?q=${encodeURIComponent(candidate)}`)
                                .then((res) => {
                                  const match = (res.cards || []).some(
                                    (c) => c.card_number?.toUpperCase() === candidate
                                  );
                                  if (match) {
                                    setDuplicateCardError(`${candidate} is already registered`);
                                  }
                                })
                                .catch(() => {});
                            }, 200);
                          } else {
                            setDuplicateCardError('');
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleConfirmNewCard();
                          } else if (e.key === 'Escape') {
                            if (cardCheckTimeoutRef.current) clearTimeout(cardCheckTimeoutRef.current);
                            setPendingNewCard(null);
                            setPendingCardNumberInput('');
                            setDuplicateCardError('');
                            inputRef.current?.focus();
                          }
                        }}
                        placeholder="001"
                        maxLength={27}
                        className="block h-10 w-full px-3 text-xs font-mono font-bold uppercase text-[#24133F] outline-none"
                      />
                    </div>
                    {duplicateCardError ? (
                      <span className="mt-1.5 flex items-center gap-1 text-[11px] font-bold text-rose-600">
                        <CircleAlert className="h-3.5 w-3.5 shrink-0" />
                        {duplicateCardError}
                      </span>
                    ) : (
                      <span className="mt-1.5 block font-normal text-[11px] text-[#756883]">
                        Enter the number printed on this card so it registers in the RFID Cards page.
                      </span>
                    )}
                  </label>

                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E5E0EB]">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        if (cardCheckTimeoutRef.current) clearTimeout(cardCheckTimeoutRef.current);
                        setPendingNewCard(null);
                        setPendingCardNumberInput('');
                        setDuplicateCardError('');
                        inputRef.current?.focus();
                      }}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      disabled={!pendingCardNumberInput.trim() || Boolean(duplicateCardError)}
                      onClick={() => void handleConfirmNewCard()}
                    >
                      Register & Bind Card
                    </Button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="py-4 flex items-center gap-4 text-left">
              <img
                src={hawiCelebrateImg}
                alt="Hawi Celebrate"
                className="h-16 w-16 shrink-0 object-contain select-none"
              />
              <div>
                <h4 className="text-sm font-bold text-[#16883F]">Queue complete!</h4>
                <p className="text-xs text-[#756883] mt-0.5">
                  All active students have been assigned physical RFID cards.
                </p>
              </div>
            </div>
          )}

          {/* HID Keystroke Input Capture */}
          {!pendingNewCard && (
          <div className="pt-2 border-t border-[#F1EEF4]">
            <div className="mb-1.5 flex items-center justify-between">
              <label htmlFor="usb-scanner-input" className="text-xs font-bold text-[#24133F]">
                USB scanner listener
              </label>
            </div>
            <input
              id="usb-scanner-input"
              ref={inputRef}
              type="text"
              value={inputValue}
              onChange={handleInputChange}
              onKeyDown={handleKeyDown}
              placeholder="Tap physical RFID card on scanner..."
              className="w-full rounded-xl border border-[#D5CEDD] bg-[#FAF8FC] px-3.5 py-2.5 text-xs font-mono font-bold text-[#24133F] placeholder:text-[#A59AAB] focus:border-[#7026B7] focus:bg-white focus:outline-none transition-colors"
            />
            {lastScanned && (
              <div className="mt-3 flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50/90 px-3.5 py-2.5 text-xs text-emerald-900 animate-in fade-in duration-150 transition-all">
                <div className="flex items-center gap-2.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                  <div>
                    <p className="font-bold">
                      Card linked to {lastScanned.studentName}
                    </p>
                    <p className="font-mono text-[11px] text-emerald-700 mt-0.5">
                      UID: <span className="font-bold">{lastScanned.uid}</span> · ID: {lastScanned.studentId}
                    </p>
                  </div>
                </div>
                <span className="text-[10px] font-bold text-emerald-700 bg-emerald-100/90 px-2 py-0.5 rounded-md">
                  Linked ✓
                </span>
              </div>
            )}
          </div>
          )}
        </div>

        {/* Full-height scrollable queue: Next in line */}
        {upcomingStudents.length > 0 && !pendingNewCard && (
          <div className="flex flex-1 min-h-0 flex-col rounded-2xl border border-[#E5E0EB] bg-white overflow-hidden">
            <div className="flex shrink-0 items-center justify-between border-b border-[#F1EEF4] px-4 py-2.5 bg-[#FAF8FC]">
              <span className="text-[11px] font-bold text-[#756883]">
                Next in line
              </span>
              <span className="text-[10px] font-medium text-[#A59AAB]">
                Click a student to scan next
              </span>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-[#F6F3FA]">
              {upcomingStudents.map((st, i) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={(e) => handleSelectUpcoming(st.id, e)}
                  className="w-full flex items-center justify-between gap-3 px-4 py-2.5 text-left text-xs hover:bg-[#FAF6FE] transition-colors cursor-pointer group"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-[#24133F] group-hover:text-[#7026B7] truncate">
                      <span className="font-mono text-[11px] text-[#A59AAB] mr-1.5">{i + 2}.</span>
                      {st.name}
                    </p>
                    <p className="text-[11px] text-[#8E7E9F] truncate">
                      {getCourseAbbreviation(st.course || '')} · {formatYearLevel(st.year_level)}
                    </p>
                  </div>
                  <span className="font-mono text-[11px] text-[#A59AAB] shrink-0">{st.student_id}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </Drawer>
  );
};

export default RapidCardScanDrawer;
