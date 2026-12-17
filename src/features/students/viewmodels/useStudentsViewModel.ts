import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import type {
  StudentRecord,
  StudentRosterStats,
  RegisterStudentPayload,
  InventoryCard,
  BulkImportStudentRow,
  BulkImportFailureItem,
  BulkImportResult,
  UpdateStudentPayload,
} from '../models';
import { studentService } from '../services';
import { academicTermService } from '../../../services/academicTermService';
import { request } from '../../../services/apiClient';
import { toast } from '../../../context';
import type { SmartBulkSyncItem, SmartBulkSyncSummary } from '../../../types';

const ARCHIVED_STORAGE_KEY = 'presnt_archived_students';
const LOST_CARDS_STORAGE_KEY = 'presnt_lost_cards';
type StudentSortField = 'created_at' | 'name' | 'student_id' | 'course' | 'year_level';
type StudentSortDirection = 'asc' | 'desc';
export type BulkStudentAction = 'unlink' | 'archive' | 'delete';

export interface LostCardRecord {
  id: string;
  cardNumber: number;
  uid: string;
  previousStudentName?: string;
  previousStudentId?: string;
  revokedAt: string;
  reason: 'lost';
}

export interface UseStudentsViewModelReturn {
  students: StudentRecord[];
  filteredStudents: StudentRecord[];
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  sort: StudentSortField;
  setSort: (value: StudentSortField) => void;
  direction: StudentSortDirection;
  setDirection: (value: StudentSortDirection) => void;
  isLoading: boolean;
  isSubmitting: boolean;
  page: number;
  setPage: (v: number) => void;
  total: number;
  studentStats: StudentRosterStats;
  error: string;

  // Inventory Cards State
  inventoryCards: InventoryCard[];
  unassignedCards: InventoryCard[];
  cardlessStudents: StudentRecord[];
  lostCards: LostCardRecord[];

  // Modals & Drawers
  isAddDrawerOpen: boolean;
  setIsAddDrawerOpen: (v: boolean) => void;
  isRapidScanOpen: boolean;
  setIsRapidScanOpen: (v: boolean) => void;
  isBulkImportOpen: boolean;
  setIsBulkImportOpen: (v: boolean) => void;

  // Archiving
  archivedStudentIds: string[];
  handleArchiveStudent: (studentId: string) => Promise<boolean>;
  handleDeleteStudent: (studentId: string) => Promise<boolean>;
  handleRestoreStudent: (studentId: string) => Promise<void>;
  handleRestoreLostCard: (uid: string) => void;
  handleBulkStudentAction: (studentIds: string[], action: BulkStudentAction) => Promise<{ succeeded: string[]; failed: string[]; failures: { id: string; name: string; message: string }[] }>;

  // Actions
  handleRegisterStudent: (payload: RegisterStudentPayload) => Promise<void>;
  handleCardScannedForStudent: (studentId: string, uid: string, cardNumber?: string) => Promise<{ success: boolean; message: string }>;
  handleAutoPairSequential: () => Promise<{ pairedCount: number }>;
  handleBulkImport: (newStudents: BulkImportStudentRow[], autoPair: boolean, onProgress?: (current: number, total: number) => void) => Promise<BulkImportResult>;
  handleQuickPair: (studentId: string, cardUid: string, cardNumber?: string) => Promise<{ success: boolean; message: string }>;
  handleUnlinkCard: (studentId: string, reason?: 'lost' | 'returned') => Promise<void>;
  handleUpdateStudent: (studentId: string, payload: UpdateStudentPayload) => Promise<StudentRecord>;
  handleResetPassword: (studentId: string, newPassword: string) => Promise<boolean>;
  uploadStudentAvatar: (studentId: string, imageBase64: string) => Promise<string>;
  removeStudentAvatar: (studentId: string) => Promise<void>;
  handleSmartSync: (targetTermId: string, syncStudents: SmartBulkSyncItem[]) => Promise<SmartBulkSyncSummary>;
  loadStudents: () => Promise<void>;
}

export const useStudentsViewModel = (showArchived = false, termId?: string): UseStudentsViewModelReturn => {
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [unassignedPool, setUnassignedPool] = useState<InventoryCard[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [sort, setSort] = useState<StudentSortField>('name');
  const [direction, setDirection] = useState<StudentSortDirection>('asc');
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const archivedStudentIds = useMemo(() => students.filter((student) => Boolean(student.archived_at)).map((student) => student.id), [students]);
  const legacyArchiveMigrationStarted = useRef(false);
  const legacyCardMigrationStarted = useRef(false);

  const [lostCards, setLostCards] = useState<LostCardRecord[]>([]);

  // Drawer / Modal triggers
  const [isAddDrawerOpen, setIsAddDrawerOpen] = useState(false);
  const [isRapidScanOpen, setIsRapidScanOpen] = useState(false);
  const [isBulkImportOpen, setIsBulkImportOpen] = useState(false);

  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [studentStats, setStudentStats] = useState<StudentRosterStats>({ active: 0, with_cards: 0, without_cards: 0, archived: 0 });
  const [error, setError] = useState('');
  const requestId = useRef(0);
  const silentSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (silentSyncTimerRef.current) {
        clearTimeout(silentSyncTimerRef.current);
      }
    };
  }, []);

  const loadStatsAndInventory = useCallback(async () => {
    try {
      const [stats, inventory] = await Promise.all([
        studentService.getRosterStats(termId),
        request.get<{cards: {id: string; uid: string; status: string; created_at: string; last_holder?: {student_name: string; student_number: string}}[]; total: number}>('/cards?limit=100'),
      ]);
      setStudentStats(stats);
      setUnassignedPool(inventory.cards.filter(card => card.status === 'available').map((card, index) => ({ id: card.id, cardNumber: index + 1, uid: card.uid, status: 'unassigned' as const, registeredAt: card.created_at })));
      setLostCards(inventory.cards.filter(card => card.status === 'lost').map((card, index) => ({ id: card.id, cardNumber: index + 1, uid: card.uid, previousStudentName: card.last_holder?.student_name, previousStudentId: card.last_holder?.student_number, revokedAt: card.created_at, reason: 'lost' as const })));
    } catch {
      // Non-fatal stats/inventory refresh error
    }
  }, [termId]);

  const loadStudents = useCallback(async (includeMeta = true, silent = false) => {
    const currentRequest = ++requestId.current;
    if (!silent) {
      setIsLoading(true);
    }
    setError('');
    try {
      const [data] = await Promise.all([
        studentService.getStudents(1, '', sort, direction, 100, showArchived, true, termId),
        ...(includeMeta ? [loadStatsAndInventory()] : []),
      ]);
      if (currentRequest === requestId.current) {
        setStudents(data.students);
        setTotal(data.total);
      }
    } catch (err: any) {
      if (currentRequest === requestId.current && !silent) {
        setError(err?.response?.data?.error?.message || 'Could not load students. Try again.');
      }
    } finally {
      if (currentRequest === requestId.current && !silent) setIsLoading(false);
    }
  }, [sort, direction, showArchived, termId, loadStatsAndInventory]);

  const scheduleSilentSync = useCallback(() => {
    if (silentSyncTimerRef.current) {
      clearTimeout(silentSyncTimerRef.current);
    }
    silentSyncTimerRef.current = setTimeout(() => {
      silentSyncTimerRef.current = null;
      void loadStudents(true, true);
    }, 4000);
  }, [loadStudents]);

  useEffect(() => {
    void loadStatsAndInventory();
  }, [loadStatsAndInventory]);

  useEffect(() => {
    void loadStudents(false);
  }, [loadStudents]);

  useEffect(() => {
    if (legacyArchiveMigrationStarted.current) return;
    legacyArchiveMigrationStarted.current = true;
    let ids: string[] = [];
    try {
      const parsed: unknown = JSON.parse(localStorage.getItem(ARCHIVED_STORAGE_KEY) || '[]');
      if (Array.isArray(parsed)) ids = parsed.filter((id): id is string => typeof id === 'string');
    } catch {
      return;
    }
    if (!ids.length) return;
    void Promise.allSettled(ids.map((id) => studentService.archiveStudent(id))).then((results) => {
      const failed = ids.filter((_, index) => results[index].status === 'rejected');
      if (failed.length) localStorage.setItem(ARCHIVED_STORAGE_KEY, JSON.stringify(failed));
      else localStorage.removeItem(ARCHIVED_STORAGE_KEY);
      if (failed.length) toast.error(`${failed.length} previously archived student${failed.length === 1 ? '' : 's'} could not be moved to the database.`);
      void loadStudents();
    });
  }, [loadStudents]);

  useEffect(() => {
    if (legacyCardMigrationStarted.current) return;
    legacyCardMigrationStarted.current = true;
    let legacy: LostCardRecord[] = [];
    try {
      const parsed: unknown = JSON.parse(localStorage.getItem(LOST_CARDS_STORAGE_KEY) || '[]');
      if (Array.isArray(parsed)) legacy = parsed.filter((card): card is LostCardRecord => typeof card?.uid === 'string');
    } catch { return; }
    if (!legacy.length) return;
    void (async () => {
      const pending: LostCardRecord[] = [];
      for (const card of legacy) {
        try {
          const uid = card.uid.trim();
          const existing = await request.get<{ cards: { uid: string; status: string }[] }>(`/cards?q=${encodeURIComponent(uid)}&limit=100`);
          const match = existing.cards.find(item => item.uid.toUpperCase() === uid.toUpperCase());
          if (match?.status === 'lost') continue;
          if (match && match.status !== 'available') { pending.push(card); continue; }
          if (!match) await request.post(`/cards/${encodeURIComponent(uid)}/actions`, { action: 'register', note: 'Imported from previous browser card list' });
          await request.post(`/cards/${encodeURIComponent(uid)}/actions`, { action: 'lost', note: `Previous holder: ${card.previousStudentName || 'unknown'} (${card.previousStudentId || 'unknown'})` });
        } catch { pending.push(card); }
      }
      if (pending.length) {
        localStorage.setItem(LOST_CARDS_STORAGE_KEY, JSON.stringify(pending));
        toast.error(`${pending.length} older lost-card flag${pending.length === 1 ? '' : 's'} need review in RFID Cards.`);
      } else localStorage.removeItem(LOST_CARDS_STORAGE_KEY);
      void loadStudents();
    })();
  }, [loadStudents]);

  // Reorder the current page during the click, then replace it with the server's
  // correctly paginated result when the request completes.
  const filteredStudents = useMemo(() => [...students].sort((a, b) => {
    const left = a[sort];
    const right = b[sort];
    if (left == null && right == null) return a.id.localeCompare(b.id);
    if (left == null) return 1;
    if (right == null) return -1;
    const comparison = typeof left === 'number' && typeof right === 'number'
      ? left - right
      : String(left).localeCompare(String(right), undefined, { sensitivity: 'base' });
    return (direction === 'asc' ? comparison : -comparison) || a.id.localeCompare(b.id);
  }), [students, sort, direction]);

  // Combine assigned cards from real backend students + unassigned cards + lost cards
  const inventoryCards = useMemo<InventoryCard[]>(() => {
    const assignedFromStudents: InventoryCard[] = students
      .filter((s): s is StudentRecord & { rfid_uid: string } => Boolean(s.rfid_uid))
      .map((s, idx) => ({
        id: `assigned-${s.id}`,
        cardNumber: idx + 1,
        uid: s.rfid_uid,
        status: 'assigned' as const,
        assignedToStudentId: s.id,
        assignedToStudentName: s.name,
        registeredAt: s.created_at,
      }));

    const assignedUids = new Set(assignedFromStudents.map((c) => c.uid.toUpperCase()));
    const lostUids = new Set(lostCards.map((c) => c.uid.toUpperCase()));

    const remainingUnassigned = unassignedPool
      .filter((c) => !assignedUids.has(c.uid.toUpperCase()) && !lostUids.has(c.uid.toUpperCase()))
      .map((c, idx) => ({
        ...c,
        cardNumber: assignedFromStudents.length + idx + 1,
      }));

    const formattedLostCards: InventoryCard[] = lostCards.map((l, idx) => ({
      id: l.id,
      cardNumber: assignedFromStudents.length + remainingUnassigned.length + idx + 1,
      uid: l.uid,
      status: 'lost' as const,
      assignedToStudentId: l.previousStudentId,
      assignedToStudentName: l.previousStudentName,
      registeredAt: l.revokedAt,
    }));

    return [...remainingUnassigned, ...assignedFromStudents, ...formattedLostCards];
  }, [students, unassignedPool, lostCards]);

  // Unassigned cards available for pairing
  const unassignedCards = useMemo(
    () => inventoryCards.filter((c) => c.status === 'unassigned'),
    [inventoryCards]
  );

  // Students who do not have an RFID card paired yet (excluding Admin accounts)
  const cardlessStudents = useMemo(
    () => students.filter((s) => !s.archived_at && !s.rfid_uid && !s.is_lsg_admin),
    [students]
  );

  // 1. Register Single Student
  const handleRegisterStudent = async (payload: RegisterStudentPayload) => {
    setIsSubmitting(true);
    try {
      const created = await studentService.registerStudent(payload);

      // Optimistic update so newly registered student & card reflect immediately
      setStudents((prev) => [created, ...prev.filter((s) => s.id !== created.id)]);
      setTotal((prev) => prev + 1);

      if (payload.rfid_uid) {
        setUnassignedPool((prev) =>
          prev.filter((c) => c.uid.toUpperCase() !== payload.rfid_uid?.toUpperCase())
        );
      }

      setIsAddDrawerOpen(false);
      toast.success(`Student "${created.name}" registered successfully!`);
      await loadStudents();
    } catch (err: any) {
      const apiMsg = err?.response?.data?.error?.message || err?.message || 'Failed to register student. Please try again.';
      toast.error(apiMsg);
      throw err;
    } finally {
      setIsSubmitting(false);
    }
  };

  // 3. Scan & Pair to Single Student
  const handleCardScannedForStudent = async (studentId: string, uid: string, cardNumber?: string) => {
    const clean = uid.trim().toUpperCase();

    // Check if card is already assigned to another student
    const alreadyAssignedStudent = students.find(
      (s) => s.rfid_uid?.trim().toUpperCase() === clean && s.id !== studentId
    );
    if (alreadyAssignedStudent) {
      const msg = `Card ${clean} is already assigned to ${alreadyAssignedStudent.name} (${alreadyAssignedStudent.student_id})!`;
      toast.error(msg);
      return { success: false, message: msg };
    }

    const targetStudent = students.find((s) => s.id === studentId);
    const previousUid = targetStudent?.rfid_uid;
    const previousCardNumber = targetStudent?.card_number;
    const wasCardless = !previousUid;

    // Instant optimistic update (0ms UI transition to next student in queue)
    setStudents((prev) =>
      prev.map((s) => (s.id === studentId ? { ...s, rfid_uid: clean, card_number: cardNumber || s.card_number } : s))
    );
    setUnassignedPool((prev) => prev.filter((c) => c.uid.toUpperCase() !== clean));
    if (wasCardless) {
      setStudentStats((prev) => ({
        ...prev,
        with_cards: prev.with_cards + 1,
        without_cards: Math.max(0, prev.without_cards - 1),
      }));
    }

    try {
      if (previousUid && previousUid.trim().toUpperCase() !== clean) {
        try {
          await request.post(`/cards/${encodeURIComponent(previousUid)}/actions`, { action: 'return' });
        } catch {
          // Fallback handled on backend
        }
      }
      const updated = await studentService.updateStudent(studentId, { rfid_uid: clean, card_number: cardNumber || undefined });
      setStudents((prev) =>
        prev.map((s) =>
          s.id === studentId
            ? { ...s, rfid_uid: updated.rfid_uid ?? clean, card_number: updated.card_number ?? cardNumber ?? s.card_number }
            : s
        )
      );
      toast.success(`Card ${updated.card_number || cardNumber || clean} successfully linked to ${targetStudent?.name || 'student'}!`);
      // Debounced silent background re-sync so rapid consecutive taps never pile up 700-row reloads
      scheduleSilentSync();
      return { success: true, message: `Card ${updated.card_number || cardNumber || clean} successfully linked to student!` };
    } catch (err: any) {
      // Revert optimistic update on failure
      setStudents((prev) =>
        prev.map((s) => (s.id === studentId ? { ...s, rfid_uid: previousUid, card_number: previousCardNumber } : s))
      );
      if (wasCardless) {
        setStudentStats((prev) => ({
          ...prev,
          with_cards: Math.max(0, prev.with_cards - 1),
          without_cards: prev.without_cards + 1,
        }));
      }
      const apiMsg = err?.response?.data?.error?.message || err?.message || 'Failed to link card to student.';
      toast.error(apiMsg);
      return { success: false, message: apiMsg };
    }
  };

  // 4. Auto-Pair Available Stock to Students with Sequential Numbering
  const handleAutoPairSequential = async () => {
    const available = [...unassignedCards];
    const unlinked = [...cardlessStudents];
    const pairCount = Math.min(available.length, unlinked.length);

    if (pairCount === 0) {
      toast.info('No unassigned cards or cardless students available to pair.');
      return { pairedCount: 0 };
    }

    let successCount = 0;
    for (let i = 0; i < pairCount; i++) {
      try {
        await studentService.updateStudent(unlinked[i].id, { rfid_uid: available[i].uid });
        successCount++;
      } catch {
        // continue
      }
    }

    if (successCount > 0) {
      const pairedUids = new Set(available.slice(0, successCount).map((c) => c.uid.toUpperCase()));
      setUnassignedPool((prev) => prev.filter((c) => !pairedUids.has(c.uid.toUpperCase())));
      toast.success(`Auto-paired ${successCount} student${successCount === 1 ? '' : 's'} with RFID cards!`);
      await loadStudents();
    }

    return { pairedCount: successCount };
  };

  // 5. Bulk Import Students from CSV via batched POST /api/v1/students/bulk (with single-POST fallback)
  const handleBulkImport = async (
    newRows: BulkImportStudentRow[],
    autoPair: boolean,
    onProgress?: (current: number, total: number) => void
  ): Promise<BulkImportResult> => {
    const available = [...unassignedCards];
    let cardIdx = 0;
    let successCount = 0;
    let failureCount = 0;
    let lastError = '';
    const failedItems: BulkImportFailureItem[] = [];
    const usedUids = new Set<string>();

    const preparedPayloads = newRows.map((row) => {
      let uid = row.rfid_uid || undefined;
      if (!uid && autoPair && cardIdx < available.length) {
        uid = available[cardIdx].uid;
        cardIdx++;
      }
      const cleanId = row.student_id.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
      return {
        student_id: row.student_id.trim(),
        name: row.name.trim(),
        email: (row.email || `${cleanId}@ndmc.edu.ph`).trim().toLowerCase(),
        temporary_password: row.temporary_password || '',
        course: row.course || 'BS Information Technology',
        year_level: row.year_level || 1,
        rfid_uid: uid,
      };
    });

    const BATCH_SIZE = 25;
    let bulkEndpointAvailable = true;

    for (let i = 0; i < preparedPayloads.length; i += BATCH_SIZE) {
      const batch = preparedPayloads.slice(i, i + BATCH_SIZE);

      if (bulkEndpointAvailable) {
        try {
          const result = await studentService.bulkRegisterStudents(batch);
          successCount += result.summary.created_count;
          failureCount += result.summary.failed_count;
          for (const created of result.created) {
            if (created.rfid_uid) usedUids.add(created.rfid_uid.toUpperCase());
          }
          if (result.failed.length > 0) {
            for (const f of result.failed) {
              failedItems.push({
                student_id: f.student_id,
                name: f.name,
                error: f.error,
              });
            }
            lastError = result.failed[result.failed.length - 1].error;
          }
          onProgress?.(Math.min(i + batch.length, preparedPayloads.length), preparedPayloads.length);
          continue;
        } catch (err: any) {
          if (err?.response?.status === 404) {
            bulkEndpointAvailable = false;
          } else {
            const batchError = err?.response?.data?.error?.message || err?.message || 'Bulk registration failed';
            failureCount += batch.length;
            lastError = batchError;
            for (const row of batch) {
              failedItems.push({
                student_id: row.student_id,
                name: row.name,
                error: batchError,
              });
            }
            onProgress?.(Math.min(i + batch.length, preparedPayloads.length), preparedPayloads.length);
            continue;
          }
        }
      }

      // Fallback for older backend deployments without /students/bulk
      const CONCURRENCY = 4;
      for (let j = 0; j < batch.length; j += CONCURRENCY) {
        const chunk = batch.slice(j, j + CONCURRENCY);
        await Promise.all(
          chunk.map(async (payload) => {
            try {
              await studentService.registerStudent(payload);
              successCount++;
              if (payload.rfid_uid) usedUids.add(payload.rfid_uid.toUpperCase());
            } catch (err: any) {
              const rowErr = err?.response?.data?.error?.message || err?.message || 'Registration failed';
              failureCount++;
              lastError = rowErr;
              failedItems.push({
                student_id: payload.student_id,
                name: payload.name,
                error: rowErr,
              });
            }
          })
        );
        onProgress?.(Math.min(i + j + chunk.length, preparedPayloads.length), preparedPayloads.length);
      }
    }

    if (usedUids.size > 0) {
      setUnassignedPool((prev) => prev.filter((c) => !usedUids.has(c.uid.toUpperCase())));
    }

    await loadStudents();

    if (successCount > 0 && failureCount === 0) {
      toast.success(`Imported ${successCount} student${successCount === 1 ? '' : 's'} to the system!`);
    } else if (successCount > 0 && failureCount > 0) {
      toast.info(`Imported ${successCount} student${successCount === 1 ? '' : 's'}; ${failureCount} flagged (${lastError}).`);
    } else {
      toast.error(`Bulk import flagged ${failureCount} error${failureCount === 1 ? '' : 's'}: ${lastError || 'Could not register students.'}`);
    }

    return {
      createdCount: successCount,
      failed: failedItems,
    };
  };

  // 6. Quick Inline Link & Unlink Card
  const handleQuickPair = async (studentId: string, cardUid: string, cardNumber?: string): Promise<{ success: boolean; message: string }> => {
    return await handleCardScannedForStudent(studentId, cardUid, cardNumber);
  };

  const handleUnlinkCard = async (studentId: string, reason: 'lost' | 'returned' = 'returned') => {
    try {
      const targetStudent = students.find((s) => s.id === studentId);
      const oldUid = targetStudent?.rfid_uid;

      if (oldUid) {
        try {
          await request.post(`/cards/${encodeURIComponent(oldUid)}/actions`, { action: reason === 'lost' ? 'lost' : 'return' });
        } catch (actionErr) {
          console.warn('Card action return failed, falling back to direct student card unlinking:', actionErr);
          await studentService.updateStudent(studentId, { rfid_uid: null });
        }
      } else {
        await studentService.updateStudent(studentId, { rfid_uid: null });
      }

      if (oldUid) {
        if (reason === 'returned') {
          toast.success(`Card ${oldUid} returned to available stock.`);
        } else {
          toast.success(`Card ${oldUid} reported lost and blocked from scanning.`);
        }
      } else {
        toast.success('Card unlinked successfully.');
      }

      await loadStudents();
    } catch (err: any) {
      const msg = err?.response?.data?.error?.message || err?.message || 'Failed to unlink card.';
      toast.error(msg);
    }
  };

  const handleRestoreLostCard = (uid: string) => {
    const cleaned = uid.trim().toUpperCase();
    void request.post(`/cards/${encodeURIComponent(cleaned)}/actions`, { action: 'restore' }).then(() => {
      toast.success(`Card ${cleaned} restored to available stock.`);
      void loadStudents();
    }).catch((error: any) => toast.error(error?.response?.data?.error?.message || 'Could not restore card.'));
  };

  const handleDeleteStudent = async (studentId: string): Promise<boolean> => {
    const student = students.find((s) => s.id === studentId);
    if (!student) return false;

    try {
      await studentService.deleteStudent(studentId);

      setStudents((prev) => prev.filter((s) => s.id !== studentId));
      toast.success(`Student "${student.name}" permanently deleted.`);
      await loadStudents();
      return true;
    } catch (err: any) {
      const msg = err?.response?.data?.error?.message || err?.message || 'Failed to delete student.';
      toast.error(msg);
      return false;
    }
  };

  const handleBulkStudentAction = async (studentIds: string[], action: BulkStudentAction) => {
    const targets = studentIds.map((id) => students.find((student) => student.id === id)).filter((student): student is StudentRecord => Boolean(student));
    const succeeded: string[] = [];
    const failed: string[] = [];
    const failures: { id: string; name: string; message: string }[] = [];
    let firstError = '';
    for (const student of targets) {
      try {
        if (action === 'delete') {
          await studentService.deleteStudent(student.id);
        } else if (action === 'archive') {
          await studentService.archiveStudent(student.id);
        } else if (student.rfid_uid) {
          await request.post(`/cards/${encodeURIComponent(student.rfid_uid)}/actions`, { action: 'return' });
        }
        succeeded.push(student.id);
      } catch (err: any) {
        failed.push(student.id);
        const message = err?.response?.data?.error?.message || err?.message || 'Action failed.';
        failures.push({ id: student.id, name: student.name, message });
        if (!firstError) firstError = message;
      }
    }

    if (action === 'delete' && succeeded.length) {
      setStudents((previous) => previous.filter((student) => !succeeded.includes(student.id)));
      setTotal((previous) => Math.max(0, previous - succeeded.length));
    }
    if (succeeded.length) await loadStudents();

    const label = action === 'unlink' ? 'returned' : action === 'archive' ? 'archived' : 'deleted';
    if (succeeded.length) toast.success(`${succeeded.length} student${succeeded.length === 1 ? '' : 's'} ${label}.`);
    if (failed.length) toast.error(`${failed.length} student${failed.length === 1 ? '' : 's'} failed. ${firstError}`);
    return { succeeded, failed, failures };
  };

  const handleArchiveStudent = async (studentId: string) => {
    const student = students.find((s) => s.id === studentId);
    if (!student) return false;

    try {
      await studentService.archiveStudent(studentId);

      toast.success(`Student "${student.name}" archived. Attendance history preserved.`);
      await loadStudents();
      return true;
    } catch (err: any) {
      const msg = err?.response?.data?.error?.message || err?.message || 'Failed to archive student.';
      toast.error(msg);
      return false;
    }
  };

  const handleRestoreStudent = async (studentId: string) => {
    const student = students.find((s) => s.id === studentId);
    try {
      await studentService.restoreStudent(studentId);

      toast.success(student ? `Student "${student.name}" restored to active roster.` : 'Student restored.');
      await loadStudents();
    } catch (err: any) {
      const msg = err?.response?.data?.error?.message || err?.message || 'Failed to restore student.';
      toast.error(msg);
    }
  };

  const handleUpdateStudent = async (studentId: string, payload: UpdateStudentPayload) => {
    setIsSubmitting(true);
    try {
      const updated = await studentService.updateStudent(studentId, payload);
      toast.success(`Student "${updated.name}" updated successfully!`);
      await loadStudents();
      return updated;
    } catch (err: any) {
      const msg = err?.response?.data?.error?.message || err?.message || 'Failed to update student.';
      toast.error(msg);
      throw err;
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetPassword = async (studentId: string, newPassword: string): Promise<boolean> => {
    setIsSubmitting(true);
    try {
      await studentService.resetPassword(studentId, newPassword);
      const student = students.find((s) => s.id === studentId);
      toast.success(
        student
          ? `Password for student "${student.name}" reset successfully.`
          : 'Student password reset successfully.'
      );
      await loadStudents();
      return true;
    } catch (err: any) {
      const msg = err?.response?.data?.error?.message || err?.message || 'Failed to reset student password.';
      toast.error(msg);
      throw err;
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUploadAvatar = async (studentId: string, imageBase64: string) => {
    setIsSubmitting(true);
    try {
      const res = await studentService.uploadAvatar(studentId, imageBase64);
      toast.success('Profile picture updated successfully!');
      setStudents((prev) =>
        prev.map((s) => (s.id === studentId ? { ...s, avatar_url: res.avatar_url } : s))
      );
      return res.avatar_url;
    } catch (err: any) {
      const msg = err?.response?.data?.error?.message || err?.message || 'Failed to upload profile picture.';
      toast.error(msg);
      throw err;
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRemoveAvatar = async (studentId: string): Promise<void> => {
    try {
      await studentService.removeAvatar(studentId);
      setStudents((previous) => previous.map((student) => student.id === studentId ? { ...student, avatar_url: null } : student));
      toast.success('Student photo removed.');
    } catch (err: any) {
      toast.error(err?.response?.data?.error?.message || 'Failed to remove student photo.');
      throw err;
    }
  };

  const handleSmartSync = async (
    targetTermId: string,
    syncStudents: SmartBulkSyncItem[]
  ): Promise<SmartBulkSyncSummary> => {
    setIsSubmitting(true);
    try {
      const summary = await academicTermService.bulkSyncStudents(targetTermId, syncStudents);
      await loadStudents();
      return summary;
    } finally {
      setIsSubmitting(false);
    }
  };

  return {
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
    total,
    studentStats,
    error,

    // Inventory Cards
    inventoryCards,
    unassignedCards,
    cardlessStudents,
    lostCards,

    // Drawers & Modals
    isAddDrawerOpen,
    setIsAddDrawerOpen,
    isRapidScanOpen,
    setIsRapidScanOpen,
    isBulkImportOpen,
    setIsBulkImportOpen,

    // Archiving
    archivedStudentIds,
    handleArchiveStudent,
    handleDeleteStudent,
    handleRestoreStudent,
    handleRestoreLostCard,
    handleBulkStudentAction,

    // Handlers
    handleRegisterStudent,
    handleCardScannedForStudent,
    handleAutoPairSequential,
    handleBulkImport,
    handleSmartSync,
    handleQuickPair,
    handleUnlinkCard,
    handleUpdateStudent,
    handleResetPassword,
    uploadStudentAvatar: handleUploadAvatar,
    removeStudentAvatar: handleRemoveAvatar,
    loadStudents,
  };
};
