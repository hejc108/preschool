'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import useSWR from 'swr';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  HeartPulse,
  Layers,
  Lock,
  LogOut,
  Phone,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  UserCheck,
  Utensils,
} from 'lucide-react';
import {
  AbsenceRequest,
  AuthorizedPickup,
  MealException,
  MedicationRequest,
  ParentContact,
  Student,
} from '@/lib/types/schema';
import { useLanguage } from '@/lib/i18n/LanguageContext';
import { hasRealAllergy, translateAllergy } from '@/lib/utils/studentClassification';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { useActiveRole } from '@/components/auth/ActiveRoleContext';
import { RoleSwitcher } from '@/components/auth/RoleSwitcher';
import { AnnouncementsStrip } from '@/components/pwa/AnnouncementsStrip';
import { NotificationBell } from '@/components/pwa/NotificationBell';
import { MenuTodayCard } from '@/components/pwa/MenuTodayCard';
import { useRoleRealtimeSync } from '@/lib/hooks/useRoleRealtimeSync';
import {
  readCachedClassAttendance,
  readVerifiedTeacherClasses,
  writeCachedClassAttendance,
  writeVerifiedTeacherClasses,
} from '@/lib/utils/teacherClassCache';

export interface AssignedClass {
  id: string;
  name: string;
}

export type TeacherAttendanceStatus =
  | 'UNMARKED'
  | 'PRESENT'
  | 'PRESENT_LATE'
  | 'ABSENT_EXCUSED'
  | 'ABSENT_UNEXCUSED';

export interface ApprovedAbsenceSummary {
  id: string;
  start_date: string;
  end_date: string;
  reason: string;
  is_fee_credited: boolean;
}

export interface TeacherStudent extends Student {
  attendance: TeacherAttendanceStatus;
  has_attendance_record?: boolean;
  attendance_notes?: string;
  approved_absence?: ApprovedAbsenceSummary | null;
  checkedOut: boolean;
  checkoutReason: string;
  is_official?: boolean;
  is_non_regular?: boolean;
}

function getTodayVietnamDateClient(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().split('T')[0];
  }
}

function formatShortDateVN(isoDate?: string | null): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate || '';
  const [, mm, dd] = isoDate.split('-');
  return `${dd}/${mm}`;
}

function normalizeStudentAttendance(student: any): TeacherStudent {
  const raw = student?.attendance;
  let normalized: TeacherAttendanceStatus = 'UNMARKED';
  if (
    raw === 'PRESENT' ||
    raw === 'PRESENT_LATE' ||
    raw === 'ABSENT_EXCUSED' ||
    raw === 'ABSENT_UNEXCUSED' ||
    raw === 'UNMARKED'
  ) {
    normalized = raw;
  } else if (raw === 'ABSENT') {
    normalized = student?.approved_absence ? 'ABSENT_EXCUSED' : 'ABSENT_UNEXCUSED';
  }
  return {
    ...student,
    attendance: normalized,
    has_attendance_record: Boolean(student?.has_attendance_record),
    attendance_notes: student?.attendance_notes || '',
    approved_absence: student?.approved_absence || null,
  };
}

function translateReasonTag(tag: string, language: string): string {
  if (language !== 'en') return tag;
  const tagMap: Record<string, string> = {
    '#Biếng_ăn': '#Poor_appetite',
    '#Chỉ_uống_canh': '#Soup_only',
    '#Khó_tiêu': '#Indigestion',
    '#Mệt_mỏi': '#Fatigued',
    '#Dị_ứng_thức_ăn': '#Food_allergy',
  };
  return tagMap[tag] || tag;
}

const PICKUP_REL_KEY_MAP: Record<string, string> = {
  'Bà Ngoại': 'pwa_parent.rel_maternal_grandma',
  'Ông Ngoại': 'pwa_parent.rel_maternal_grandpa',
  'Bà Nội': 'pwa_parent.rel_paternal_grandma',
  'Ông Nội': 'pwa_parent.rel_paternal_grandpa',
  'Bác': 'pwa_parent.rel_uncle_elder',
  'Cô': 'pwa_parent.rel_aunt_paternal',
  'Chú': 'pwa_parent.rel_uncle_paternal',
  'Dì': 'pwa_parent.rel_aunt_maternal',
  'Tài xế': 'pwa_parent.rel_driver',
  'Người quen / Họ hàng': 'pwa_parent.rel_relative',
  'Mẹ': 'pwa_parent.rel_mother',
  'Bố': 'pwa_parent.rel_father',
  'Ba': 'pwa_parent.rel_father',
  'Cha': 'pwa_parent.rel_father',
  'Phụ huynh': 'pwa_parent.rel_parent',
  'Người giám hộ': 'pwa_parent.rel_guardian',
};

const CHECKOUT_REASON_EN_MAP: Record<string, string> = {
  'Người thân đón (Đã đối soát khuôn mặt)': 'Authorized relative pickup (Face verified)',
  'Người thân đón (Đã đối soát khuôn mặt & SĐT)': 'Authorized relative pickup (Face & phone verified)',
  'Phụ huynh bận công việc đột xuất': 'Parent busy with unexpected work',
  'Kẹt xe giờ cao điểm': 'Heavy rush-hour traffic',
  'Đón bé muộn do thời tiết mưa to': 'Late pickup due to heavy rain',
  'Người thân đón thay (Đã xác minh khuôn mặt)': 'Authorized relative pickup (Face verified)',
};

function formatCheckoutReasonDisplay(reason: string, language: string): string {
  if (language !== 'en' || !reason) return reason;
  return CHECKOUT_REASON_EN_MAP[reason] || reason;
}

const jsonFetcher = async (url: string) => {
  const res = await fetch(url);
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json.message || json.error || `Request failed (${res.status})`);
  }
  return json;
};

function getActiveClassStorageKey(email?: string | null): string {
  const normalized = (email || '').trim().toLowerCase();
  return normalized
    ? `suongmai_teacher_active_class_id:${normalized}`
    : 'suongmai_teacher_active_class_id';
}

export function TeacherPortalView() {
  const { t, language } = useLanguage();
  const {
    activeRole,
    serverSyncedRole,
    profileId,
    isLoading: isLoadingSession,
    waitForRoleSync,
    email,
    fullName,
    avatarUrl,
    linkedStudents,
    assignedClassIds: sessionAssignedClassIds,
    refreshSession,
    logout,
  } = useActiveRole();

  const [activeTab, setActiveTab] = useState<'ATTENDANCE' | 'MEDICATION' | 'MEALS' | 'CHECKOUT'>('ATTENDANCE');
  const [attendanceFilter, setAttendanceFilter] = useState<'ALL' | 'UNMARKED' | 'PRESENT' | 'EXCUSED'>('ALL');
  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [refreshingClass, setRefreshingClass] = useState<boolean>(false);
  const [isFinalizingKitchen, setIsFinalizingKitchen] = useState<boolean>(false);
  const [processingAbsenceIds, setProcessingAbsenceIds] = useState<Record<string, boolean>>({});
  const todayVN = useMemo(() => getTodayVietnamDateClient(), []);

  // Per-class local optimistic state synced from SWR + sessionStorage cache
  const [localRosterClassId, setLocalRosterClassId] = useState<string>('');
  const [localStudents, setLocalStudents] = useState<TeacherStudent[]>([]);
  const [localMedications, setLocalMedications] = useState<MedicationRequest[]>([]);
  const [localMealExceptions, setLocalMealExceptions] = useState<MealException[]>([]);

  // Medication Modal
  const [showAddMedModal, setShowAddMedModal] = useState(false);
  const [newMedStudentId, setNewMedStudentId] = useState('');
  const [newMedSlot, setNewMedSlot] = useState<'SLOT_1130' | 'SLOT_1430'>('SLOT_1130');
  const [newMedName, setNewMedName] = useState('');
  const [newMedDosage, setNewMedDosage] = useState('');
  const [newMedNotes, setNewMedNotes] = useState('');

  // Meal Exceptions Form
  const [selectedStudentForMeal, setSelectedStudentForMeal] = useState('');
  const [selectedIntakeLevel, setSelectedIntakeLevel] = useState<'HALF' | 'REFUSED'>('HALF');
  const [selectedTags, setSelectedTags] = useState<string[]>(['#Biếng_ăn']);

  // Checkout Modals
  const [showLateCheckoutModal, setShowLateCheckoutModal] = useState(false);
  const [lateStudentId, setLateStudentId] = useState<string | null>(null);
  const [lateReason, setLateReason] = useState('Phụ huynh bận công việc đột xuất');
  const [viewPickupStudentId, setViewPickupStudentId] = useState<string | null>(null);

  const isAdminViewingTeacher =
    activeRole === 'SCHOOL_ADMIN' || activeRole === 'SUPER_ADMIN';
  const isTeacherReady = Boolean(email && (activeRole === 'TEACHER' || isAdminViewingTeacher));
  const isTeacherRealtimeReady = isTeacherReady && serverSyncedRole === activeRole;

  const fetchAsTeacher = useCallback(
    async (url: string) => {
      if (activeRole === 'TEACHER') {
        const aligned = await waitForRoleSync('TEACHER');
        if (!aligned) {
          throw new Error('ROLE_SWITCH_CANCELLED');
        }
      }
      return jsonFetcher(url);
    },
    [activeRole, waitForRoleSync]
  );

  // Per-email verified class cache prevents blank/unassigned flash during role switch or reload,
  // while SWR ALWAYS revalidates in background on mount to pick up live BGH changes.
  const cachedClasses = useMemo(() => {
    const raw = readVerifiedTeacherClasses(email);
    if (activeRole === 'TEACHER' && sessionAssignedClassIds.length > 0) {
      return raw.filter((c) => sessionAssignedClassIds.includes(c.id));
    }
    return raw;
  }, [email, activeRole, sessionAssignedClassIds]);

  // 1. Assigned classes (role-prefixed SWR key)
  const {
    data: classesPayload,
    error: classesError,
    isLoading: loadingClasses,
    mutate: mutateClasses,
  } = useSWR(
    isTeacherReady ? ['role', activeRole, 'classes', email] : null,
    () => fetchAsTeacher('/api/teacher/classes'),
    {
      revalidateOnMount: true,
      revalidateOnFocus: true,
      keepPreviousData: true,
      refreshInterval: 60000,
    }
  );

  const hasVerifiedClassPayload = Boolean(
    classesPayload?.success === true && Array.isArray(classesPayload.classes)
  );

  const serverClasses: AssignedClass[] = useMemo(() => {
    if (!hasVerifiedClassPayload) return [];
    return classesPayload.classes.map((c: any) => ({
      id: c.class_id || c.id,
      name: c.class_name || c.name,
    }));
  }, [classesPayload, hasVerifiedClassPayload]);

  // Synchronize verified cache strictly when authoritative server response succeeds
  useEffect(() => {
    if (!email || !hasVerifiedClassPayload) return;
    writeVerifiedTeacherClasses(email, classesPayload?.email, serverClasses);
    if (serverClasses.length === 0 && typeof window !== 'undefined') {
      window.sessionStorage.removeItem(getActiveClassStorageKey(email));
    }
  }, [email, classesPayload, hasVerifiedClassPayload, serverClasses]);

  const assignedClasses: AssignedClass[] = useMemo(() => {
    if (hasVerifiedClassPayload) {
      return serverClasses;
    }
    return cachedClasses;
  }, [hasVerifiedClassPayload, serverClasses, cachedClasses]);

  // Synchronously resolve activeClass on first render from selectedClassId -> sessionStorage -> assignedClasses[0]
  const activeClass: AssignedClass | null = useMemo(() => {
    if (assignedClasses.length === 0) return null;
    if (selectedClassId) {
      const exact = assignedClasses.find((c) => c.id === selectedClassId);
      if (exact) return exact;
    }
    if (typeof window !== 'undefined' && email) {
      const savedClassId = window.sessionStorage.getItem(getActiveClassStorageKey(email));
      const fromStorage = assignedClasses.find((c) => c.id === savedClassId);
      if (fromStorage) return fromStorage;
    }
    return assignedClasses[0];
  }, [assignedClasses, selectedClassId, email]);

  const handleSelectClass = (c: AssignedClass) => {
    if (activeClass?.id === c.id) return;
    setSelectedClassId(c.id);
    setAttendanceFilter('ALL');
    if (typeof window !== 'undefined') {
      window.sessionStorage.setItem(getActiveClassStorageKey(email), c.id);
    }
  };

  const cachedAttendance = useMemo(
    () => readCachedClassAttendance(email, activeClass?.id),
    [email, activeClass?.id]
  );

  // 2. Class roster, attendance, medications, meal exceptions (role-prefixed SWR key + keepPreviousData)
  const {
    data: attendancePayload,
    isLoading: loadingStudents,
    mutate: mutateAttendance,
  } = useSWR(
    isTeacherReady && activeClass
      ? ['role', activeRole, 'attendance', activeClass.id, todayVN]
      : null,
    () =>
      fetchAsTeacher(
        `/api/teacher/attendance?class_id=${encodeURIComponent(
          activeClass!.id
        )}&class_name=${encodeURIComponent(activeClass!.name)}&date=${encodeURIComponent(todayVN)}`
      ),
    {
      revalidateOnMount: true,
      revalidateOnFocus: true,
      keepPreviousData: true,
      refreshInterval: 30000,
    }
  );

  // Guard against showing Class A's keepPreviousData temporarily while switching to Class B
  const matchingAttendancePayload = useMemo(() => {
    if (!attendancePayload || !activeClass) return null;
    if (attendancePayload.class_id && attendancePayload.class_id !== activeClass.id) {
      return null;
    }
    return attendancePayload;
  }, [attendancePayload, activeClass]);

  const isLocalRosterReady = Boolean(activeClass && localRosterClassId === activeClass.id);

  const students: TeacherStudent[] = useMemo(() => {
    if (isLocalRosterReady) return localStudents;
    if (Array.isArray(matchingAttendancePayload?.students)) {
      return matchingAttendancePayload.students.map(normalizeStudentAttendance);
    }
    if (Array.isArray(cachedAttendance?.students)) {
      return cachedAttendance.students.map(normalizeStudentAttendance);
    }
    return [];
  }, [isLocalRosterReady, localStudents, matchingAttendancePayload, cachedAttendance]);

  const medications: MedicationRequest[] = useMemo(() => {
    if (isLocalRosterReady) return localMedications;
    if (Array.isArray(matchingAttendancePayload?.medications)) {
      return matchingAttendancePayload.medications;
    }
    if (Array.isArray(cachedAttendance?.medications)) {
      return cachedAttendance.medications;
    }
    return [];
  }, [isLocalRosterReady, localMedications, matchingAttendancePayload, cachedAttendance]);

  const mealExceptions: MealException[] = useMemo(() => {
    if (isLocalRosterReady) return localMealExceptions;
    if (Array.isArray(matchingAttendancePayload?.meal_exceptions)) {
      return matchingAttendancePayload.meal_exceptions;
    }
    if (Array.isArray(cachedAttendance?.meal_exceptions)) {
      return cachedAttendance.meal_exceptions;
    }
    return [];
  }, [isLocalRosterReady, localMealExceptions, matchingAttendancePayload, cachedAttendance]);

  const hasCachedRoster = Boolean(
    isLocalRosterReady ||
      (matchingAttendancePayload && Array.isArray(matchingAttendancePayload.students)) ||
      cachedAttendance
  );

  const showLoadingStudents = Boolean(activeClass) && !hasCachedRoster && loadingStudents;

  useEffect(() => {
    if (!activeClass) {
      setLocalRosterClassId('');
      setLocalStudents([]);
      setLocalMedications([]);
      setLocalMealExceptions([]);
      return;
    }
    if (!matchingAttendancePayload) return;

    const nextStudents: TeacherStudent[] = Array.isArray(matchingAttendancePayload.students)
      ? matchingAttendancePayload.students.map(normalizeStudentAttendance)
      : [];
    const nextMeds: MedicationRequest[] = Array.isArray(matchingAttendancePayload.medications)
      ? matchingAttendancePayload.medications
      : [];
    const nextMeals: MealException[] = Array.isArray(matchingAttendancePayload.meal_exceptions)
      ? matchingAttendancePayload.meal_exceptions
      : [];

    setLocalRosterClassId(activeClass.id);
    setLocalStudents(nextStudents);
    setLocalMedications(nextMeds);
    setLocalMealExceptions(nextMeals);
    writeCachedClassAttendance(email, activeClass.id, {
      ...matchingAttendancePayload,
      students: nextStudents,
    });

    if (nextStudents.length > 0) {
      setNewMedStudentId((prev) =>
        nextStudents.some((s) => s.id === prev) ? prev : nextStudents[0].id
      );
      setSelectedStudentForMeal((prev) =>
        nextStudents.some((s) => s.id === prev) ? prev : nextStudents[0].id
      );
    }
  }, [activeClass, matchingAttendancePayload, email]);

  const updateStudentsOptimistic = useCallback(
    (updater: (prev: TeacherStudent[]) => TeacherStudent[]) => {
      const next = updater(students);
      if (activeClass) {
        setLocalRosterClassId(activeClass.id);
        setLocalStudents(next);
        setLocalMedications(medications);
        setLocalMealExceptions(mealExceptions);
        const nextPayload = {
          ...(matchingAttendancePayload || {}),
          success: true,
          class_id: activeClass.id,
          class_name: activeClass.name,
          students: next,
          medications,
          meal_exceptions: mealExceptions,
        };
        writeCachedClassAttendance(email, activeClass.id, nextPayload);
        void mutateAttendance(nextPayload, { revalidate: false });
      } else {
        setLocalStudents(next);
      }
      return next;
    },
    [
      students,
      medications,
      mealExceptions,
      activeClass,
      matchingAttendancePayload,
      email,
      mutateAttendance,
    ]
  );

  const updateMedicationsOptimistic = useCallback(
    (updater: (prev: MedicationRequest[]) => MedicationRequest[]) => {
      const next = updater(medications);
      if (activeClass) {
        setLocalRosterClassId(activeClass.id);
        setLocalStudents(students);
        setLocalMedications(next);
        setLocalMealExceptions(mealExceptions);
        const nextPayload = {
          ...(matchingAttendancePayload || {}),
          success: true,
          class_id: activeClass.id,
          class_name: activeClass.name,
          students,
          medications: next,
          meal_exceptions: mealExceptions,
        };
        writeCachedClassAttendance(email, activeClass.id, nextPayload);
        void mutateAttendance(nextPayload, { revalidate: false });
      } else {
        setLocalMedications(next);
      }
      return next;
    },
    [
      students,
      medications,
      mealExceptions,
      activeClass,
      matchingAttendancePayload,
      email,
      mutateAttendance,
    ]
  );

  const updateMealExceptionsOptimistic = useCallback(
    (updater: (prev: MealException[]) => MealException[]) => {
      const next = updater(mealExceptions);
      if (activeClass) {
        setLocalRosterClassId(activeClass.id);
        setLocalStudents(students);
        setLocalMedications(medications);
        setLocalMealExceptions(next);
        const nextPayload = {
          ...(matchingAttendancePayload || {}),
          success: true,
          class_id: activeClass.id,
          class_name: activeClass.name,
          students,
          medications,
          meal_exceptions: next,
        };
        writeCachedClassAttendance(email, activeClass.id, nextPayload);
        void mutateAttendance(nextPayload, { revalidate: false });
      } else {
        setLocalMealExceptions(next);
      }
      return next;
    },
    [
      students,
      medications,
      mealExceptions,
      activeClass,
      matchingAttendancePayload,
      email,
      mutateAttendance,
    ]
  );

  // 3. Kitchen report status (strictly bound to activeClass.id)
  const { data: rawKitchenReportData, mutate: mutateKitchenReport } = useSWR(
    isTeacherReady && activeClass
      ? ['role', activeRole, 'kitchen-report', activeClass.id, todayVN]
      : null,
    () =>
      fetchAsTeacher(
        `/api/teacher/attendance/kitchen-report?class_id=${encodeURIComponent(
          activeClass!.id
        )}&date=${encodeURIComponent(todayVN)}`
      ),
    {
      revalidateOnMount: true,
      revalidateOnFocus: true,
      keepPreviousData: false,
      refreshInterval: 30000,
    }
  );

  const kitchenReportData = useMemo(() => {
    if (!rawKitchenReportData || !activeClass) return null;
    if (rawKitchenReportData.class_id && rawKitchenReportData.class_id !== activeClass.id) {
      return null;
    }
    return rawKitchenReportData;
  }, [rawKitchenReportData, activeClass]);

  const isKitchenLocked =
    kitchenReportData?.uiState === 'PAST_CUTOFF_LOCKED' ||
    kitchenReportData?.uiState === 'MAX_UPDATES_REACHED' ||
    kitchenReportData?.uiState === 'WEEKEND';

  // 4. Class-scoped PENDING absence requests for today via /api/absences
  // keepPreviousData: false ensures Class A requests NEVER flash under Class B
  const {
    data: absencesPayload,
    error: absencesError,
    mutate: mutateAbsences,
  } = useSWR(
    isTeacherReady && activeClass
      ? ['role', activeRole, 'absences', activeClass.id, todayVN]
      : null,
    () =>
      fetchAsTeacher(
        `/api/absences?class_id=${encodeURIComponent(
          activeClass!.id
        )}&date=${encodeURIComponent(todayVN)}&pending_only=1`
      ),
    {
      revalidateOnMount: true,
      revalidateOnFocus: true,
      keepPreviousData: false,
      refreshInterval: 30000,
    }
  );

  // Defense-in-depth UI class & pending-only scoping
  const pendingAbsences: AbsenceRequest[] = useMemo(() => {
    if (!activeClass || !absencesPayload) return [];
    if (absencesPayload.class_id && absencesPayload.class_id !== activeClass.id) {
      return [];
    }
    const raw: AbsenceRequest[] = Array.isArray(absencesPayload.absences)
      ? absencesPayload.absences
      : [];
    const verifiedRosterIds = Array.isArray(matchingAttendancePayload?.students)
      ? new Set<string>(matchingAttendancePayload.students.map((s: any) => s.id))
      : null;

    return raw.filter((abs) => {
      const isPending =
        abs.status === 'SUBMITTED_VALID' || abs.status === 'SUBMITTED_LATE';
      if (!isPending) return false;
      if (abs.class_id !== activeClass.id) return false;
      if (verifiedRosterIds && !verifiedRosterIds.has(abs.student_id)) return false;
      if (abs.start_date && abs.end_date) {
        if (abs.start_date > todayVN || abs.end_date < todayVN) return false;
      }
      return true;
    });
  }, [activeClass, absencesPayload, matchingAttendancePayload, todayVN]);

  // 5. Daily & Monthly Cycle Menu via /api/admin/menu
  const { data: menuPayload, mutate: mutateMenu } = useSWR(
    isTeacherReady ? ['role', activeRole, 'menu'] : null,
    () => fetchAsTeacher('/api/admin/menu'),
    {
      revalidateOnMount: true,
      keepPreviousData: true,
      refreshInterval: 120000,
    }
  );

  // Prefetch adjacent assigned classes in background so switching classes is instant
  useEffect(() => {
    if (!serverClasses || serverClasses.length <= 1) return;
    const nextClass = serverClasses.find((c) => c.id !== activeClass?.id);
    if (nextClass) {
      void fetchAsTeacher(
        `/api/teacher/attendance?class_id=${encodeURIComponent(
          nextClass.id
        )}&class_name=${encodeURIComponent(nextClass.name)}&date=${encodeURIComponent(todayVN)}`
      ).catch(() => {});
    }
  }, [serverClasses, activeClass, todayVN, fetchAsTeacher]);

  const activeClassIdRef = useRef<string | null>(activeClass?.id || null);
  useEffect(() => {
    activeClassIdRef.current = activeClass?.id || null;
  }, [activeClass]);

  const classStudentIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    classStudentIdsRef.current = new Set(students.map((s) => s.id));
  }, [students]);

  const matchesActiveClassStudent = useCallback((payload: any) => {
    if (!activeClassIdRef.current) return false;
    const sid = payload?.new?.student_id ?? payload?.old?.student_id ?? payload?.new?.id;
    if (!sid || classStudentIdsRef.current.size === 0) return true;
    return classStudentIdsRef.current.has(sid);
  }, []);

  // Supabase Realtime sync scoped cleanly to TEACHER role + assigned class
  useRoleRealtimeSync({
    channelName: email ? `teacher-portal-${profileId || email}` : null,
    enabled: isTeacherRealtimeReady,
    debounceMs: 250,
    handlers: [
      {
        table: 'teacher_class_assignments',
        onEvent: () => {
          void mutateClasses();
          void refreshSession();
        },
      },
      {
        table: 'user_roles',
        onEvent: () => {
          void refreshSession();
          void mutateClasses();
        },
      },
      {
        table: 'attendance_records',
        match: matchesActiveClassStudent,
        onEvent: () => {
          if (activeClassIdRef.current) void mutateAttendance();
        },
      },
      {
        table: 'medication_requests',
        match: matchesActiveClassStudent,
        onEvent: () => {
          if (activeClassIdRef.current) void mutateAttendance();
        },
      },
      {
        table: 'meal_exceptions',
        match: matchesActiveClassStudent,
        onEvent: () => {
          if (activeClassIdRef.current) void mutateAttendance();
        },
      },
      {
        table: 'students',
        onEvent: () => {
          if (activeClassIdRef.current) void mutateAttendance();
        },
      },
      {
        table: 'absence_requests',
        match: matchesActiveClassStudent,
        onEvent: () => {
          if (activeClassIdRef.current) {
            void mutateAbsences();
            void mutateAttendance();
          }
        },
      },
      {
        table: 'kitchen_daily_reports',
        onEvent: () => {
          if (activeClassIdRef.current) void mutateKitchenReport();
        },
      },
      {
        table: 'kitchen_meal_orders',
        onEvent: () => {
          if (activeClassIdRef.current) void mutateKitchenReport();
        },
      },
      {
        table: 'weekly_menus',
        onEvent: () => {
          void mutateMenu();
        },
      },
      {
        table: 'menu_cycle_configs',
        onEvent: () => {
          void mutateMenu();
        },
      },
      {
        table: 'menu_calendar_assignments',
        onEvent: () => {
          void mutateMenu();
        },
      },
    ],
  });

  const ownChildIds = useMemo(
    () => new Set(linkedStudents.map((c) => c.student_id || c.id)),
    [linkedStudents]
  );

  // PWA Teacher: Nguyên tắc hòa nhập bình đẳng - 100% học sinh trong lớp (chính quy & hòa nhập/bổ sung) đều được tính vào sĩ số thực tế
  const officialStudents = useMemo(() => students, [students]);

  const attendanceSummary = useMemo(() => {
    let present = 0;
    let excused = 0;
    let unexcused = 0;
    let unmarked = 0;
    for (const s of officialStudents) {
      if (s.attendance === 'PRESENT' || s.attendance === 'PRESENT_LATE') {
        present++;
      } else if (s.attendance === 'ABSENT_EXCUSED') {
        excused++;
      } else if (s.attendance === 'ABSENT_UNEXCUSED') {
        unexcused++;
      } else {
        unmarked++;
      }
    }
    return {
      total: officialStudents.length,
      present,
      excused,
      unexcused,
      unmarked,
    };
  }, [officialStudents]);

  const filteredStudents = useMemo(() => {
    if (attendanceFilter === 'UNMARKED') {
      return students.filter((s) => s.attendance === 'UNMARKED');
    }
    if (attendanceFilter === 'PRESENT') {
      return students.filter(
        (s) => s.attendance === 'PRESENT' || s.attendance === 'PRESENT_LATE'
      );
    }
    if (attendanceFilter === 'EXCUSED') {
      return students.filter((s) => s.attendance === 'ABSENT_EXCUSED');
    }
    return students;
  }, [students, attendanceFilter]);

  const handleRefreshClassAssignment = async () => {
    setRefreshingClass(true);
    try {
      await Promise.all([refreshSession(), mutateClasses(), mutateMenu()]);
    } finally {
      setTimeout(() => setRefreshingClass(false), 400);
    }
  };

  // --- ATTENDANCE & KITCHEN ---
  const postTeacherAction = async (
    payload: Record<string, any>
  ): Promise<{ ok: boolean; json: any; error?: string }> => {
    try {
      if (activeRole === 'TEACHER') {
        const aligned = await waitForRoleSync('TEACHER');
        if (!aligned) {
          return { ok: false, json: {}, error: 'ROLE_SWITCH_CANCELLED' };
        }
      }
      const res = await fetch('/api/teacher/attendance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json.success === false) {
        await mutateAttendance();
        return { ok: false, json, error: json.message || json.error || `HTTP ${res.status}` };
      }
      return { ok: true, json };
    } catch (e: any) {
      await mutateAttendance();
      return { ok: false, json: {}, error: e?.message || t('pwa_teacher.err_server_connect') };
    }
  };

  const syncAttendanceToDb = async (
    records: Array<{ student_id: string; status: string; notes?: string | null }>
  ) => {
    const result = await postTeacherAction({
      action: 'UPSERT_ATTENDANCE',
      date: todayVN,
      records,
    });
    if (!result.ok && result.error !== 'ROLE_SWITCH_CANCELLED') {
      console.error('Failed to sync attendance to DB:', result.error);
    }
    return result;
  };

  const handleSelectAllPresent = () => {
    if (isKitchenLocked) return;
    const updated = updateStudentsOptimistic((prev) =>
      prev.map((s) => {
        const keepExcused =
          s.attendance === 'ABSENT_EXCUSED' || Boolean(s.approved_absence);
        return {
          ...s,
          attendance: (keepExcused ? 'ABSENT_EXCUSED' : 'PRESENT') as TeacherAttendanceStatus,
          has_attendance_record: true,
        };
      })
    );
    void syncAttendanceToDb(
      updated.map((s) => ({
        student_id: s.id,
        status: s.attendance === 'UNMARKED' ? 'PRESENT' : s.attendance,
        notes:
          s.attendance === 'ABSENT_EXCUSED'
            ? s.attendance_notes ||
              (s.approved_absence?.reason
                ? `Nghỉ có phép: ${s.approved_absence.reason}`
                : 'Nghỉ có phép')
            : null,
      }))
    );
  };

  const handleToggleAttendance = (
    id: string,
    targetAction: 'PRESENT' | 'PRESENT_LATE' | 'ABSENT'
  ) => {
    if (isKitchenLocked) return;
    const targetStudent = students.find((s) => s.id === id);
    const resolvedDbStatus: TeacherAttendanceStatus =
      targetAction === 'ABSENT'
        ? targetStudent?.approved_absence
          ? 'ABSENT_EXCUSED'
          : 'ABSENT_UNEXCUSED'
        : targetAction;

    const notesValue =
      resolvedDbStatus === 'ABSENT_EXCUSED'
        ? targetStudent?.attendance_notes ||
          (targetStudent?.approved_absence?.reason
            ? `Nghỉ có phép: ${targetStudent.approved_absence.reason}`
            : 'Nghỉ có phép')
        : null;

    updateStudentsOptimistic((prev) =>
      prev.map((s) =>
        s.id === id
          ? {
              ...s,
              attendance: resolvedDbStatus,
              has_attendance_record: true,
              attendance_notes: notesValue || '',
            }
          : s
      )
    );
    void syncAttendanceToDb([
      {
        student_id: id,
        status: resolvedDbStatus,
        notes: notesValue,
      },
    ]);
  };

  // Teacher in TEACHER mode (or Admin scoped by class) approves or rejects pending absence in selected class
  const handleUpdateAbsenceStatus = async (
    absenceId: string,
    targetStatus: 'APPROVED' | 'REJECTED'
  ) => {
    if (processingAbsenceIds[absenceId]) return;
    const targetAbsence = pendingAbsences.find((a) => a.id === absenceId);
    setProcessingAbsenceIds((prev) => ({ ...prev, [absenceId]: true }));

    // 1. Optimistically remove from the top PENDING queue immediately
    mutateAbsences(
      (prev: any) =>
        prev
          ? {
              ...prev,
              absences: Array.isArray(prev.absences)
                ? prev.absences.filter((a: any) => a.id !== absenceId)
                : [],
            }
          : prev,
      { revalidate: false }
    );

    // 2. When APPROVED, immediately sync student's attendance card to "Nghỉ có phép" (ABSENT_EXCUSED)
    // (When REJECTED, remove from pending queue without marking excused absence.)
    if (targetStatus === 'APPROVED' && targetAbsence) {
      const coversToday =
        (!targetAbsence.start_date || targetAbsence.start_date <= todayVN) &&
        (!targetAbsence.end_date || targetAbsence.end_date >= todayVN);
      if (coversToday) {
        updateStudentsOptimistic((prev) =>
          prev.map((s) =>
            s.id === targetAbsence.student_id
              ? {
                  ...s,
                  attendance: 'ABSENT_EXCUSED',
                  has_attendance_record: true,
                  attendance_notes: targetAbsence.reason
                    ? `Nghỉ có phép: ${targetAbsence.reason}`
                    : 'Nghỉ có phép',
                  approved_absence: {
                    id: targetAbsence.id,
                    start_date: targetAbsence.start_date,
                    end_date: targetAbsence.end_date,
                    reason: targetAbsence.reason || '',
                    is_fee_credited: Boolean(targetAbsence.is_fee_credited),
                  },
                }
              : s
          )
        );
      }
    }

    try {
      if (activeRole === 'TEACHER') {
        const aligned = await waitForRoleSync('TEACHER');
        if (!aligned) return;
      }
      const res = await fetch('/api/absences', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: absenceId,
          status: targetStatus,
          acknowledged_by_teacher: true,
        }),
      });
      if (!res.ok) {
        await Promise.all([mutateAbsences(), mutateAttendance()]);
      } else {
        await Promise.all([mutateAbsences(), mutateAttendance()]);
      }
    } catch (err) {
      console.error('Failed to update absence status:', err);
      await Promise.all([mutateAbsences(), mutateAttendance()]);
    } finally {
      setProcessingAbsenceIds((prev) => {
        const next = { ...prev };
        delete next[absenceId];
        return next;
      });
    }
  };

  const handleDispatchToKitchen = async () => {
    if (!activeClass || isKitchenLocked || isFinalizingKitchen) return;

    // Count all attending students safely (PRESENT + PRESENT_LATE + UNMARKED; excludes ABSENT_EXCUSED & ABSENT_UNEXCUSED)
    const officialPresentCount = officialStudents.filter(
      (s) =>
        s.attendance === 'PRESENT' ||
        s.attendance === 'PRESENT_LATE' ||
        s.attendance === 'UNMARKED'
    ).length;
    const unmarkedNote =
      attendanceSummary.unmarked > 0
        ? t('pwa_teacher.confirm_unmarked_note', { count: attendanceSummary.unmarked })
        : '';

    const isUpdate = kitchenReportData?.report && kitchenReportData.report.update_count === 0;
    const confirmMessage = isUpdate
      ? t('pwa_teacher.confirm_kitchen_update', {
          className: activeClass.name,
          present: officialPresentCount,
          total: officialStudents.length,
          note: unmarkedNote,
        })
      : t('pwa_teacher.confirm_kitchen_finalize', {
          className: activeClass.name,
          present: officialPresentCount,
          total: officialStudents.length,
          note: unmarkedNote,
        });

    if (typeof window !== 'undefined' && !window.confirm(confirmMessage)) {
      return;
    }

    setIsFinalizingKitchen(true);
    try {
      if (activeRole === 'TEACHER') {
        const aligned = await waitForRoleSync('TEACHER');
        if (!aligned) return;
      }

      // Preserve exact ABSENT_EXCUSED vs ABSENT_UNEXCUSED status; promote remaining UNMARKED to PRESENT
      const normalizedRecords = students.map((s) => {
        const finalStatus = s.attendance === 'UNMARKED' ? 'PRESENT' : s.attendance;
        return {
          student_id: s.id,
          status: finalStatus,
          notes:
            finalStatus === 'ABSENT_EXCUSED'
              ? s.attendance_notes ||
                (s.approved_absence?.reason
                  ? `Nghỉ có phép: ${s.approved_absence.reason}`
                  : 'Nghỉ có phép')
              : s.attendance_notes || null,
        };
      });

      await syncAttendanceToDb(normalizedRecords);

      updateStudentsOptimistic((prev) =>
        prev.map((s) =>
          s.attendance === 'UNMARKED'
            ? { ...s, attendance: 'PRESENT', has_attendance_record: true }
            : s
        )
      );

      const res = await fetch('/api/teacher/attendance/kitchen-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          class_id: activeClass.id,
          present_count: officialPresentCount,
          submitted_by: email || fullName || 'Giáo viên',
        }),
      });
      const json = await res.json();

      if (!res.ok || !json.success) {
        alert(`⚠️ ${json.error || t('pwa_teacher.err_kitchen_finalize')}`);
        await mutateKitchenReport();
        return;
      }

      await mutateKitchenReport();
      alert(
        `⚡ ${json.message || t('pwa_teacher.kitchen_success_title')}\n\n${t('pwa_teacher.kitchen_success_detail', {
          className: activeClass.name,
          present: officialPresentCount,
          total: officialStudents.length,
        })}`
      );
    } catch (e: any) {
      alert(`⚠️ ${t('pwa_teacher.err_kitchen_prefix', { error: e.message || e })}`);
    } finally {
      setIsFinalizingKitchen(false);
    }
  };

  // --- MEDICATION & MEALS & CHECKOUT ---
  const handleAddMedication = async (e: React.FormEvent) => {
    e.preventDefault();
    const student = students.find((s) => s.id === newMedStudentId);
    const tempMed: MedicationRequest = {
      id: `m-${Date.now()}`,
      student_id: newMedStudentId,
      student_name: student?.full_name || t('common.child'),
      date: new Date().toISOString().split('T')[0],
      time_slot: newMedSlot,
      medication_name: newMedName,
      dosage: newMedDosage,
      instructions: newMedNotes,
      status: 'PENDING',
    };
    updateMedicationsOptimistic((prev) => [tempMed, ...prev]);
    setShowAddMedModal(false);
    setNewMedName('');
    setNewMedDosage('');
    setNewMedNotes('');

    const result = await postTeacherAction({
      action: 'ADD_MEDICATION',
      student_id: tempMed.student_id,
      time_slot: tempMed.time_slot,
      medication_name: tempMed.medication_name,
      dosage: tempMed.dosage,
      instructions: tempMed.instructions,
    });
    if (result.ok) {
      if (result.json?.medication) {
        updateMedicationsOptimistic((prev) =>
          prev.map((m) => (m.id === tempMed.id ? result.json.medication : m))
        );
      }
      mutateAttendance();
    } else if (result.error && result.error !== 'ROLE_SWITCH_CANCELLED') {
      alert(`⚠️ ${t('pwa_teacher.err_save_med', { error: result.error })}`);
    }
  };

  const handleAdministerMed = async (medId: string) => {
    updateMedicationsOptimistic((prev) =>
      prev.map((m) => (m.id === medId ? { ...m, status: 'ADMINISTERED' } : m))
    );
    const result = await postTeacherAction({
      action: 'ADMINISTER_MEDICATION',
      id: medId,
    });
    if (result.ok) {
      mutateAttendance();
    } else if (result.error && result.error !== 'ROLE_SWITCH_CANCELLED') {
      alert(`⚠️ ${t('pwa_teacher.err_update_med', { error: result.error })}`);
    }
  };

  const handleSaveMealException = async (e: React.FormEvent) => {
    e.preventDefault();
    const student = students.find((s) => s.id === selectedStudentForMeal);
    const newEx: MealException = {
      id: `me-${Date.now()}`,
      student_id: selectedStudentForMeal,
      student_name: student?.full_name || t('common.child'),
      date: new Date().toISOString().split('T')[0],
      meal_type: 'LUNCH',
      intake_level: selectedIntakeLevel,
      reason_tags: selectedTags,
      created_at: new Date().toISOString(),
    };
    updateMealExceptionsOptimistic((prev) => [newEx, ...prev]);
    const result = await postTeacherAction({
      action: 'ADD_MEAL_EXCEPTION',
      student_id: selectedStudentForMeal,
      meal_type: 'LUNCH',
      intake_level: selectedIntakeLevel,
      reason_tags: selectedTags,
    });
    if (result.ok) {
      mutateAttendance();
      alert(`${t('teacher.btn_save_meal_exception')}: ${student?.full_name}`);
    } else if (result.error && result.error !== 'ROLE_SWITCH_CANCELLED') {
      alert(`⚠️ ${t('pwa_teacher.err_save_meal', { error: result.error })}`);
    }
  };

  const handleToggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((item) => item !== tag) : [...prev, tag]
    );
  };

  const handleMassCheckout = async () => {
    updateStudentsOptimistic((prev) => prev.map((s) => ({ ...s, checkedOut: true })));
    const result = await postTeacherAction({
      action: 'CHECKOUT',
      student_ids: students.map((s) => s.id),
    });
    if (result.ok) {
      mutateAttendance();
      alert(`✅ ${t('teacher.checkout_done')}`);
    } else if (result.error && result.error !== 'ROLE_SWITCH_CANCELLED') {
      alert(`⚠️ ${t('pwa_teacher.err_checkout', { error: result.error })}`);
    }
  };

  const handleQuickCheckoutStudent = async (
    studentId: string,
    reason = 'Người thân đón (Đã đối soát khuôn mặt)'
  ) => {
    updateStudentsOptimistic((prev) =>
      prev.map((s) => (s.id === studentId ? { ...s, checkedOut: true, checkoutReason: reason } : s))
    );
    const result = await postTeacherAction({
      action: 'CHECKOUT',
      student_ids: [studentId],
      checkout_reason: reason,
    });
    if (result.ok) {
      mutateAttendance();
    } else if (result.error && result.error !== 'ROLE_SWITCH_CANCELLED') {
      alert(`⚠️ ${t('pwa_teacher.err_confirm_checkout', { error: result.error })}`);
    }
  };

  const handleSaveLateCheckout = async () => {
    if (!lateStudentId) return;
    const targetId = lateStudentId;
    const targetReason = lateReason;
    updateStudentsOptimistic((prev) =>
      prev.map((s) =>
        s.id === targetId ? { ...s, checkedOut: true, checkoutReason: targetReason } : s
      )
    );
    setShowLateCheckoutModal(false);
    setLateStudentId(null);
    const result = await postTeacherAction({
      action: 'CHECKOUT',
      student_ids: [targetId],
      checkout_reason: targetReason,
    });
    if (result.ok) {
      mutateAttendance();
    } else if (result.error && result.error !== 'ROLE_SWITCH_CANCELLED') {
      alert(`⚠️ ${t('pwa_teacher.err_late_pickup', { error: result.error })}`);
    }
  };

  // Strict non-blocking gates so transitions never render fullscreen blocking cards
  const isWaitingInitialClasses =
    !hasVerifiedClassPayload && !classesError && assignedClasses.length === 0;

  const hasFatalClassLoadError =
    !hasVerifiedClassPayload && Boolean(classesError) && assignedClasses.length === 0;

  const isAuthoritativeUnassigned =
    !isLoadingSession &&
    !loadingClasses &&
    !classesError &&
    hasVerifiedClassPayload &&
    serverClasses.length === 0;

  const renderCalmHeaderBar = () => (
    <header className="px-2.5 sm:px-3 py-2 bg-primary-700 text-white flex items-center justify-between gap-1.5 sm:gap-2 shadow-md">
      <div className="flex items-center gap-2 flex-1 min-w-0 overflow-hidden">
        {avatarUrl ? (
          <img
            src={avatarUrl}
            alt={fullName || t('teacher.app_title')}
            className="w-7 h-7 sm:w-8 sm:h-8 rounded-full object-cover border border-white/40 shrink-0"
          />
        ) : (
          <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white/20 flex items-center justify-center font-bold text-xs text-white shrink-0">
            SM
          </div>
        )}
        <span className="font-bold text-xs sm:text-sm leading-tight truncate line-clamp-1">
          {t('teacher.app_title')}
        </span>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        <NotificationBell portalRole="TEACHER" />
        <RoleSwitcher currentPortal="TEACHER" />
        <LanguageSwitcher compact />
      </div>
    </header>
  );

  // API / Auth / RLS error state (distinct from genuinely having 0 assigned classes!)
  if (hasFatalClassLoadError) {
    return (
      <div className="min-h-dvh bg-slate-50 text-slate-800 flex flex-col max-w-md mx-auto border-x border-slate-200 shadow-2xl font-sans relative pb-24 overflow-x-hidden overflow-x-clip min-w-0 max-w-full sm:max-w-md w-full">
        {renderCalmHeaderBar()}
        <div className="flex-1 flex flex-col justify-center items-center p-4">
          <div className="w-full bg-white border border-slate-200 rounded-2xl p-6 text-center shadow-lg">
            <div className="inline-flex items-center justify-center w-14 h-14 bg-rose-50 border border-rose-200 rounded-2xl mb-4 text-rose-600">
              <AlertCircle className="w-7 h-7" />
            </div>
            <h2 className="text-lg font-bold text-slate-900 mb-2">
              {t('pwa_teacher.err_load_classes_title')}
            </h2>
            <p className="text-slate-600 text-xs leading-relaxed mb-5">
              {t('pwa_teacher.err_load_classes_desc')}
            </p>
            <button
              onClick={handleRefreshClassAssignment}
              disabled={refreshingClass}
              className="w-full py-3 bg-primary-700 hover:bg-primary-800 text-white font-bold text-sm rounded-full transition-all shadow-sm cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${refreshingClass ? 'animate-spin' : ''}`} />
              <span>{t('pwa_teacher.btn_retry_classes')}</span>
            </button>
            <button
              onClick={logout}
              className="w-full mt-3 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs rounded-full transition-all cursor-pointer flex items-center justify-center gap-1.5"
            >
              <LogOut className="w-3.5 h-3.5 text-slate-500" />
              <span>{t('admin.sidebar.logout')}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Unassigned Teacher Empty State (strictly rendered ONLY when HTTP 200 success: true returned 0 classes)
  if (isAuthoritativeUnassigned) {
    return (
      <div className="min-h-dvh bg-slate-50 text-slate-800 flex flex-col max-w-md mx-auto border-x border-slate-200 shadow-2xl font-sans relative pb-24 overflow-x-hidden overflow-x-clip min-w-0 max-w-full sm:max-w-md w-full">
        {renderCalmHeaderBar()}

        <div className="flex-1 flex flex-col justify-center items-center p-4">
          <div className="w-full bg-white border border-slate-200 rounded-2xl p-6 text-center shadow-lg">
            <div className="inline-flex items-center justify-center w-14 h-14 bg-amber-50 border border-amber-200 rounded-2xl mb-4 text-amber-600">
              <ShieldAlert className="w-7 h-7" />
            </div>
            <h2 className="text-lg font-bold text-slate-900 mb-2">
              {t('pwa_teacher.no_class_title')}
            </h2>
            <p className="text-slate-600 text-xs leading-relaxed mb-5">
              {t('pwa_teacher.no_class_desc')}
            </p>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-700 font-medium mb-5 flex items-center justify-center gap-2">
              <Phone className="w-4 h-4 text-slate-500 shrink-0" />
              <span>{t('pwa_teacher.board_hotline')} <strong>028.3896.1234</strong></span>
            </div>
            <button
              onClick={handleRefreshClassAssignment}
              disabled={refreshingClass}
              className="w-full py-3 bg-primary-700 hover:bg-primary-800 text-white font-bold text-sm rounded-full transition-all shadow-sm cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${refreshingClass ? 'animate-spin' : ''}`} />
              <span>{t('pwa_teacher.btn_recheck_assignment')}</span>
            </button>
            <button
              onClick={logout}
              className="w-full mt-3 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs rounded-full transition-all cursor-pointer flex items-center justify-center gap-1.5"
            >
              <LogOut className="w-3.5 h-3.5 text-slate-500" />
              <span>{t('admin.sidebar.logout')}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-800 flex flex-col max-w-md mx-auto border-x border-slate-200 shadow-2xl font-sans relative pb-24 overflow-x-hidden overflow-x-clip min-w-0 max-w-full sm:max-w-md w-full">
      {/* Mobile Top Header — Calm UI Hướng A: Warm Brand Red + Frosted Glass Pill Toggle, Zero /admin links, Zero overflow */}
      <header className="px-2.5 sm:px-3 py-2 bg-primary-700 text-white flex items-center justify-between gap-1.5 sm:gap-2 sticky top-0 z-20 shadow-md">
        <div className="flex items-center gap-1.5 sm:gap-2 flex-1 min-w-0 overflow-hidden">
          {avatarUrl ? (
            <img
              src={avatarUrl}
              alt={fullName || t('teacher.app_title')}
              className="w-7 h-7 sm:w-8 sm:h-8 rounded-full object-cover border border-white/40 shrink-0"
            />
          ) : (
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white/20 flex items-center justify-center font-bold text-xs text-white shrink-0">
              SM
            </div>
          )}
          <div className="flex-1 min-w-0 overflow-hidden">
            <h1 className="font-bold text-white text-xs sm:text-sm leading-tight truncate line-clamp-1">
              {t('teacher.app_title')}
            </h1>

            {assignedClasses.length > 1 ? (
              <div className="flex items-center gap-1 mt-0.5 max-w-full overflow-hidden">
                <div className="relative inline-block max-w-full">
                  <select
                    value={activeClass?.id || ''}
                    onChange={(e) => {
                      const sel = assignedClasses.find((c) => c.id === e.target.value);
                      if (sel) handleSelectClass(sel);
                    }}
                    className="bg-white/15 hover:bg-white/25 text-white font-bold text-[11px] leading-tight py-0.5 pl-2 pr-5 rounded-full border border-white/25 appearance-none cursor-pointer focus:outline-none max-w-full truncate"
                  >
                    {assignedClasses.map((c) => (
                      <option key={c.id} value={c.id} className="text-slate-900 font-bold bg-white">
                        {t('pwa_teacher.class_label', { name: c.name })}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-3 h-3 text-white absolute right-1.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-rose-100 font-medium leading-tight truncate line-clamp-1">
                {activeClass ? t('pwa_teacher.class_label', { name: activeClass.name }) : t('common.school_name')}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <NotificationBell portalRole="TEACHER" />
          <RoleSwitcher currentPortal="TEACHER" />
          <LanguageSwitcher compact />
          <button
            onClick={logout}
            className="p-1 sm:p-1.5 bg-white/15 hover:bg-white/25 text-white rounded-full transition-colors cursor-pointer shrink-0"
            title={t('admin.sidebar.logout')}
            aria-label={t('admin.sidebar.logout')}
          >
            <LogOut className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-white" />
          </button>
        </div>
      </header>

      {/* Non-blocking background sync/retry banner when cached classes are shown during transient error */}
      {classesError && cachedClasses.length > 0 && (
        <div className="bg-amber-50 border-b border-amber-200 px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] text-amber-800">
          <span className="truncate font-medium">
            {t('pwa_teacher.cached_assignment_banner')}
          </span>
          <button
            type="button"
            onClick={handleRefreshClassAssignment}
            disabled={refreshingClass}
            className="font-bold text-primary-700 hover:underline shrink-0 cursor-pointer"
          >
            {t('pwa_teacher.btn_resync')}
          </button>
        </div>
      )}

      {/* Multi-Class Quick Switch Bar (Calm UI) */}
      {assignedClasses.length > 1 && (
        <div className="bg-primary-800/95 px-3 py-1.5 flex items-center gap-1.5 overflow-x-auto border-b border-primary-600/40 sticky top-[44px] sm:top-[48px] z-10 shadow-2xs">
          <span className="text-[10px] text-rose-200 whitespace-nowrap font-semibold flex items-center gap-1 shrink-0">
            <Layers className="w-3 h-3 text-rose-200" /> {t('pwa_teacher.select_class')}
          </span>
          <div className="flex items-center gap-1">
            {assignedClasses.map((c) => {
              const isActive = activeClass?.id === c.id;
              return (
                <button
                  key={c.id}
                  onClick={() => handleSelectClass(c)}
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold transition-colors shrink-0 cursor-pointer flex items-center gap-1 ${
                    isActive
                      ? 'bg-white text-slate-900 font-bold shadow-xs'
                      : 'bg-white/10 text-rose-100 hover:bg-white/20 hover:text-white'
                  }`}
                >
                  {isActive && <span className="w-1.5 h-1.5 rounded-full bg-[#86EFAC]" />}
                  <span>{c.name}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 4 Main Mobile Navigation Tabs */}
      <div className="grid grid-cols-4 bg-white border-b border-slate-200 text-[11px] font-bold text-center">
        <button
          onClick={() => setActiveTab('ATTENDANCE')}
          className={`py-3 px-1 transition-all border-b-2 flex flex-col items-center gap-1 cursor-pointer min-w-0 ${
            activeTab === 'ATTENDANCE'
              ? 'border-primary-700 text-primary-700 bg-rose-50/60 font-extrabold'
              : 'border-transparent text-slate-400'
          }`}
        >
          <UserCheck className="w-4 h-4 shrink-0" />
          <span className="truncate max-w-full leading-tight">{t('teacher.tab_attendance')}</span>
        </button>

        <button
          onClick={() => setActiveTab('MEDICATION')}
          className={`py-3 px-1 transition-all border-b-2 flex flex-col items-center gap-1 relative cursor-pointer min-w-0 ${
            activeTab === 'MEDICATION'
              ? 'border-primary-700 text-primary-700 bg-rose-50/60 font-extrabold'
              : 'border-transparent text-slate-400'
          }`}
        >
          <HeartPulse className="w-4 h-4 shrink-0" />
          <span className="truncate max-w-full leading-tight">{t('teacher.tab_medication')}</span>
          {medications.filter((m) => m.status === 'PENDING').length > 0 && (
            <span className="absolute top-1.5 right-3 w-2 h-2 rounded-full bg-[#86EFAC] ring-1 ring-slate-300" />
          )}
        </button>

        <button
          onClick={() => setActiveTab('MEALS')}
          className={`py-3 px-1 transition-all border-b-2 flex flex-col items-center gap-1 cursor-pointer min-w-0 ${
            activeTab === 'MEALS'
              ? 'border-primary-700 text-primary-700 bg-rose-50/60 font-extrabold'
              : 'border-transparent text-slate-400'
          }`}
        >
          <Utensils className="w-4 h-4 shrink-0" />
          <span className="truncate max-w-full leading-tight">{t('teacher.tab_meals')}</span>
        </button>

        <button
          onClick={() => setActiveTab('CHECKOUT')}
          className={`py-3 px-1 transition-all border-b-2 flex flex-col items-center gap-1 cursor-pointer min-w-0 ${
            activeTab === 'CHECKOUT'
              ? 'border-primary-700 text-primary-700 bg-rose-50/60 font-extrabold'
              : 'border-transparent text-slate-400'
          }`}
        >
          <LogOut className="w-4 h-4 shrink-0" />
          <span className="truncate max-w-full leading-tight">{t('teacher.tab_checkout')}</span>
        </button>
      </div>

      {/* Role-scoped Announcements Strip */}
      <div className="px-4 pt-3">
        <AnnouncementsStrip portalRole="TEACHER" />
      </div>

      {/* --- TAB 1: MORNING ATTENDANCE --- */}
      <div className={activeTab === 'ATTENDANCE' ? 'p-4 space-y-4 flex-1 overflow-y-auto pb-28' : 'hidden'}>
          {kitchenReportData?.isWeekend && (
            <div className="p-3.5 bg-slate-100 border border-slate-300 rounded-2xl text-xs text-slate-700 flex items-center gap-2.5 shadow-2xs">
              <span className="text-xl shrink-0">📅</span>
              <div>
                <p className="font-bold text-slate-800">{t('pwa_teacher.weekend_banner_title')}</p>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  {t('pwa_teacher.weekend_banner_desc')}
                </p>
              </div>
            </div>
          )}

          {/* Compact 1-Line Summary Bar + Quick Status Filter Pills */}
          <div className="bg-white border border-rose-100 p-3 rounded-2xl shadow-2xs space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] leading-snug text-slate-600 font-semibold min-w-0 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                {(isWaitingInitialClasses || showLoadingStudents) && officialStudents.length === 0 ? (
                  <span>{t('pwa_teacher.summary_loading')}</span>
                ) : (
                  <>
                    <span className="whitespace-nowrap">
                      {t('pwa_teacher.stat_total')} <strong className="text-slate-900">{attendanceSummary.total}</strong>
                    </span>
                    <span className="text-slate-300">•</span>
                    <span className="whitespace-nowrap">
                      {t('pwa_teacher.stat_present')} <strong className="text-emerald-700">{attendanceSummary.present}</strong>
                    </span>
                    <span className="text-slate-300">•</span>
                    <span className="whitespace-nowrap">
                      {t('pwa_teacher.stat_excused')}{' '}
                      <strong className="text-amber-700">{attendanceSummary.excused}</strong>
                    </span>
                    <span className="text-slate-300">•</span>
                    <span className="whitespace-nowrap">
                      {t('pwa_teacher.stat_unmarked')}{' '}
                      <strong className="text-slate-800">{attendanceSummary.unmarked}</strong>
                    </span>
                    {attendanceSummary.unexcused > 0 && (
                      <>
                        <span className="text-slate-300">•</span>
                        <span className="whitespace-nowrap">
                          {t('pwa_teacher.stat_absent')} <strong className="text-rose-600">{attendanceSummary.unexcused}</strong>
                        </span>
                      </>
                    )}
                  </>
                )}
              </div>

              <button
                type="button"
                onClick={handleSelectAllPresent}
                disabled={isKitchenLocked || Boolean(kitchenReportData?.isWeekend)}
                className="px-2.5 py-1.5 rounded-full text-[11px] font-bold border border-primary-600 text-primary-700 hover:bg-rose-50 disabled:opacity-50 flex items-center gap-1 transition-all cursor-pointer shadow-2xs whitespace-nowrap shrink-0"
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-primary-700 shrink-0" />
                <span>{t('teacher.btn_select_all')}</span>
              </button>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {(
                [
                  { key: 'ALL', label: t('pwa_teacher.filter_all'), count: attendanceSummary.total },
                  { key: 'UNMARKED', label: t('pwa_teacher.filter_unmarked'), count: attendanceSummary.unmarked },
                  { key: 'PRESENT', label: t('pwa_teacher.filter_present'), count: attendanceSummary.present },
                  { key: 'EXCUSED', label: t('pwa_teacher.filter_excused'), count: attendanceSummary.excused },
                ] as const
              ).map((pill) => {
                const isSelected = attendanceFilter === pill.key;
                return (
                  <button
                    key={pill.key}
                    type="button"
                    onClick={() => setAttendanceFilter(pill.key)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer border ${
                      isSelected
                        ? 'bg-primary-700 text-white border-primary-700 shadow-2xs'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {pill.label} ({pill.count})
                  </button>
                );
              })}
            </div>
          </div>

          {/* Thực đơn hôm nay cho Giáo viên (Thu gọn mặc định để ưu tiên diện tích cho danh sách điểm danh) */}
          <MenuTodayCard
            menuPayload={menuPayload}
            fullViewHref="/teacher/menu"
            collapsible
            defaultCollapsed={true}
          />

          {/* Non-blocking error notice if secondary pending leave query failed — never blocks attendance */}
          {absencesError && pendingAbsences.length === 0 && (
            <div className="px-3 py-2 bg-amber-50 border border-amber-200 rounded-xl flex items-center justify-between gap-2 text-[11px] text-amber-800">
              <span className="truncate font-medium">
                {t('pwa_teacher.err_load_absences')}
              </span>
              <button
                type="button"
                onClick={() => void mutateAbsences()}
                className="font-bold text-primary-700 hover:underline shrink-0 cursor-pointer"
              >
                {t('pwa_teacher.btn_retry')}
              </button>
            </div>
          )}

          {/* Top Action Queue: STRICTLY PENDING leave requests for selected class & today; collapsed when 0 */}
          {pendingAbsences.length > 0 && (
            <section
              aria-label={t('pwa_teacher.pending_absences_title')}
              className="bg-rose-50/50 border border-rose-200/80 rounded-2xl p-3 space-y-2.5 shadow-2xs"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4 text-primary-700 shrink-0" />
                  <span>{t('pwa_teacher.pending_absences_title')}</span>
                </h3>
                <span className="px-2 py-0.5 rounded-full bg-primary-700 text-white text-[10px] font-extrabold">
                  {pendingAbsences.length}
                </span>
              </div>

              <div className="space-y-2">
                {pendingAbsences.map((abs) => {
                  const isOwnChild = ownChildIds.has(abs.student_id);
                  const isBusy = Boolean(processingAbsenceIds[abs.id]);

                  return (
                    <div
                      key={abs.id}
                      className="p-3 bg-white border border-slate-200 rounded-xl text-xs space-y-2 text-slate-800 shadow-2xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900 flex items-center gap-1.5 min-w-0">
                          <span className="truncate text-sm">{abs.student_name}</span>
                          {isOwnChild && (
                            <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200 text-[10px] font-semibold shrink-0">
                              {t('pwa_teacher.own_child_badge')}
                            </span>
                          )}
                        </span>
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded-full font-semibold border shrink-0 whitespace-nowrap ${
                            abs.is_fee_credited
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-slate-100 text-slate-600 border-slate-200'
                          }`}
                        >
                          {abs.status === 'SUBMITTED_LATE'
                            ? t('pwa_teacher.badge_late_830')
                            : t('pwa_teacher.badge_valid_830')}
                        </span>
                      </div>

                      <p className="text-slate-600 leading-relaxed">
                        <span className="font-mono text-[11px] text-slate-500">
                          {formatShortDateVN(abs.start_date)}
                          {abs.end_date && abs.end_date !== abs.start_date
                            ? ` → ${formatShortDateVN(abs.end_date)}`
                            : ''}
                        </span>
                        {abs.reason ? (
                          <>
                            {' '}• <em className="text-slate-700">&quot;{abs.reason}&quot;</em>
                          </>
                        ) : null}
                      </p>

                      <div className="flex items-center justify-end gap-2 pt-0.5">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleUpdateAbsenceStatus(abs.id, 'REJECTED')}
                          className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 font-semibold rounded-full text-xs transition-colors cursor-pointer"
                        >
                          {t('pwa_teacher.btn_reject')}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleUpdateAbsenceStatus(abs.id, 'APPROVED')}
                          className="px-3.5 py-1.5 bg-primary-700 hover:bg-primary-800 disabled:opacity-50 text-white font-bold rounded-full text-xs transition-colors cursor-pointer flex items-center gap-1"
                        >
                          <Check className="w-3.5 h-3.5 shrink-0" />
                          <span>{isBusy ? t('pwa_teacher.btn_processing') : t('pwa_teacher.btn_approve')}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Student Roll Call List */}
          {(isWaitingInitialClasses || showLoadingStudents) && students.length === 0 ? (
            <div className="space-y-2.5">
              <div className="h-24 bg-white rounded-2xl border border-slate-200" />
              <div className="h-24 bg-white rounded-2xl border border-slate-200" />
              <div className="h-24 bg-white rounded-2xl border border-slate-200" />
            </div>
          ) : students.length === 0 ? (
            <div className="py-14 text-center text-slate-400 text-xs bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs">
              {t('pwa_teacher.empty_class', { name: activeClass?.name || '...' })}
            </div>
          ) : filteredStudents.length === 0 ? (
            <div className="py-10 text-center text-slate-500 text-xs bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-2">
              <p className="font-semibold text-slate-700">
                {t('pwa_teacher.empty_filter')}
              </p>
              <button
                type="button"
                onClick={() => setAttendanceFilter('ALL')}
                className="px-3 py-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer"
              >
                {t('pwa_teacher.btn_view_all_count', { count: attendanceSummary.total })}
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredStudents.map((student) => {
                const hasMedToday = medications.some((m) => m.student_id === student.id);
                const hasAllergy = hasRealAllergy(student.allergies);
                const isAttendanceDisabled = isKitchenLocked || Boolean(kitchenReportData?.isWeekend);
                const isAbsentExcused = student.attendance === 'ABSENT_EXCUSED';
                const isAbsentUnexcused = student.attendance === 'ABSENT_UNEXCUSED';
                const isUnmarked = student.attendance === 'UNMARKED';
                const excusedReason =
                  student.approved_absence?.reason ||
                  (student.attendance_notes
                    ? student.attendance_notes.replace(/^Nghỉ có phép:\s*/i, '')
                    : '');
                const multiDayRange =
                  student.approved_absence &&
                  student.approved_absence.end_date &&
                  student.approved_absence.end_date !== student.approved_absence.start_date
                    ? `${formatShortDateVN(student.approved_absence.start_date)} → ${formatShortDateVN(
                        student.approved_absence.end_date
                      )}`
                    : '';

                return (
                  <div
                    key={student.id}
                    className={`p-3.5 bg-white border rounded-2xl space-y-2.5 shadow-sm ${
                      isAbsentExcused ? 'border-amber-200/90 bg-amber-50/20' : 'border-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        {student.avatar_url ? (
                          <img
                            src={student.avatar_url}
                            alt={student.full_name}
                            className="w-10 h-10 rounded-full border-2 border-rose-200 object-cover shrink-0"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-full bg-rose-50 border border-rose-200 text-primary-800 flex items-center justify-center font-bold text-xs shrink-0">
                            {student.full_name.charAt(0)}
                          </div>
                        )}
                        <div className="min-w-0">
                          <h4 className="font-bold text-slate-900 text-sm truncate">
                            {student.full_name}
                          </h4>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs text-slate-400 font-mono">
                              {student.student_code}
                            </span>
                            {isUnmarked && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-500 font-semibold whitespace-nowrap">
                                {t('pwa_teacher.badge_unmarked')}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap justify-end shrink-0">
                        {isAbsentExcused && (
                          <span className="text-[10px] px-2 py-0.5 bg-amber-50 text-amber-800 border border-amber-200 rounded-full font-bold whitespace-nowrap">
                            {t('pwa_teacher.badge_excused_short')}
                          </span>
                        )}
                        {hasMedToday && (
                          <span className="text-[10px] px-2 py-0.5 bg-rose-50 text-rose-700 border border-rose-200 rounded-full font-bold flex items-center gap-1 whitespace-nowrap">
                            {language === 'en' ? 'Medication' : 'Có dặn thuốc'}
                          </span>
                        )}
                        {hasAllergy && (
                          <span className="text-[10px] px-2 py-0.5 bg-slate-100 text-slate-700 border border-slate-200 rounded-full font-bold">
                            {translateAllergy(student.allergies, language)}
                          </span>
                        )}
                      </div>
                    </div>

                    {isAbsentExcused && (excusedReason || multiDayRange) && (
                      <div className="px-2.5 py-1.5 rounded-xl bg-amber-50/70 border border-amber-200/70 text-[11px] text-amber-900 flex items-center justify-between gap-2">
                        <span className="truncate">
                          {excusedReason
                            ? t('pwa_teacher.excused_reason_prefix', { reason: excusedReason })
                            : t('pwa_teacher.excused_approved_default')}
                        </span>
                        {multiDayRange && (
                          <span className="font-mono text-[10px] text-amber-700 shrink-0">
                            {multiDayRange}
                          </span>
                        )}
                      </div>
                    )}

                    <div className="grid grid-cols-3 gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => handleToggleAttendance(student.id, 'PRESENT')}
                        disabled={isAttendanceDisabled}
                        className={`h-[38px] px-2 rounded-xl text-xs md:text-sm font-medium whitespace-nowrap transition-all flex items-center justify-center cursor-pointer ${
                          student.attendance === 'PRESENT'
                            ? 'bg-emerald-600 text-white shadow-sm font-bold'
                            : 'bg-slate-100 text-slate-600 border border-slate-200 hover:bg-slate-200'
                        }`}
                      >
                        {t('teacher.btn_present')}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggleAttendance(student.id, 'PRESENT_LATE')}
                        disabled={isAttendanceDisabled}
                        className={`h-[38px] px-2 rounded-xl text-xs md:text-sm font-medium whitespace-nowrap transition-all flex items-center justify-center cursor-pointer ${
                          student.attendance === 'PRESENT_LATE'
                            ? 'bg-slate-700 text-white shadow-sm font-bold'
                            : 'bg-slate-100 text-slate-600 border border-slate-200 hover:bg-slate-200'
                        }`}
                      >
                        {t('teacher.btn_late')}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggleAttendance(student.id, 'ABSENT')}
                        disabled={isAttendanceDisabled}
                        className={`h-[38px] px-2 rounded-xl text-xs md:text-sm font-medium whitespace-nowrap transition-all flex items-center justify-center cursor-pointer ${
                          isAbsentExcused
                            ? 'bg-amber-600 text-white shadow-sm font-bold'
                            : isAbsentUnexcused
                            ? 'bg-rose-500 text-white shadow-sm font-bold'
                            : 'bg-slate-100 text-slate-600 border border-slate-200 hover:bg-slate-200'
                        }`}
                      >
                        {isAbsentExcused ? t('pwa_teacher.badge_excused_short') : t('teacher.btn_absent')}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Fixed Bottom Dispatch Button */}
          <div className="fixed bottom-0 left-0 right-0 max-w-md mx-auto p-3 bg-white/95 border-t border-rose-100 backdrop-blur-md z-30">
            {(() => {
              const uiState =
                kitchenReportData?.uiState ||
                (isKitchenLocked ? 'PAST_CUTOFF_LOCKED' : 'NOT_FINALIZED');
              const report = kitchenReportData?.report;

              const formatSubmittedTime = (isoString?: string) => {
                if (!isoString) return '';
                try {
                  return new Intl.DateTimeFormat(language === 'en' ? 'en-GB' : 'vi-VN', {
                    timeZone: 'Asia/Ho_Chi_Minh',
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: false,
                  }).format(new Date(isoString));
                } catch {
                  return '';
                }
              };

              const submittedTime = formatSubmittedTime(
                report?.last_submitted_at || report?.first_submitted_at
              );

              if (uiState === 'WEEKEND') {
                return (
                  <button
                    disabled
                    className="w-full py-3.5 px-4 rounded-full font-bold text-sm bg-slate-100 text-slate-400 border border-slate-200 shadow-2xs flex items-center justify-center gap-2 cursor-not-allowed"
                  >
                    <span>{t('pwa_teacher.kitchen_weekend')}</span>
                  </button>
                );
              }

              if (uiState === 'PAST_CUTOFF_LOCKED') {
                return (
                  <button
                    disabled
                    className="w-full py-3.5 px-4 rounded-full font-bold text-sm bg-slate-100 text-slate-400 border border-slate-200 shadow-2xs flex items-center justify-center gap-2 cursor-not-allowed text-center"
                  >
                    <Lock className="w-4 h-4 shrink-0 text-slate-400" />
                    <span className="truncate">
                      {t('pwa_teacher.kitchen_locked_8am')}
                    </span>
                  </button>
                );
              }

              if (uiState === 'MAX_UPDATES_REACHED') {
                return (
                  <button
                    disabled
                    className="w-full py-3.5 px-4 rounded-full font-bold text-sm bg-slate-100 text-slate-500 border border-slate-300 shadow-2xs flex items-center justify-center gap-2 cursor-not-allowed text-center"
                  >
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span className="truncate">
                      {t('pwa_teacher.kitchen_max_updates', {
                        time: submittedTime || t('pwa_teacher.this_morning'),
                        count: report?.final_count ?? officialStudents.length,
                      })}
                    </span>
                  </button>
                );
              }

              if (uiState === 'FINALIZED_CAN_UPDATE') {
                return (
                  <button
                    onClick={handleDispatchToKitchen}
                    disabled={isFinalizingKitchen}
                    className="w-full py-3.5 px-4 rounded-full font-extrabold text-sm bg-emerald-600 hover:bg-emerald-700 text-white shadow-lg shadow-emerald-600/30 flex items-center justify-center gap-2 transition-all cursor-pointer text-center"
                  >
                    <CheckCircle2 className="w-4 h-4 text-white shrink-0" />
                    <span className="truncate">
                      {isFinalizingKitchen
                        ? t('pwa_teacher.kitchen_updating')
                        : t('pwa_teacher.kitchen_can_update', {
                            time: submittedTime || t('pwa_teacher.this_morning'),
                            count: report?.final_count ?? officialStudents.length,
                          })}
                    </span>
                  </button>
                );
              }

              return (
                <button
                  onClick={handleDispatchToKitchen}
                  disabled={isFinalizingKitchen}
                  className="w-full py-3.5 px-4 rounded-full font-extrabold text-sm bg-primary-700 hover:bg-primary-800 text-white shadow-xl shadow-primary-700/30 flex items-center justify-center gap-2 transition-all cursor-pointer"
                >
                  <Sparkles className="w-5 h-5 text-white shrink-0" />
                  <span>
                    {isFinalizingKitchen
                      ? t('pwa_teacher.kitchen_finalizing')
                      : t('teacher.btn_dispatch_kitchen')}
                  </span>
                </button>
              );
            })()}
          </div>
      </div>

      {/* --- TAB 2: FAST MEDICATION LOGGER --- */}
      <div className={activeTab === 'MEDICATION' ? 'p-4 space-y-4 flex-1 overflow-y-auto pb-28' : 'hidden'}>
          <div className="flex items-center justify-between gap-2 bg-white border border-slate-200 p-3.5 rounded-convent shadow-sm min-w-0">
            <div className="min-w-0 flex-1">
              <h3 className="font-bold text-slate-900 text-sm truncate">{t('teacher.med_title')}</h3>
              <p className="text-xs text-sky-600 font-semibold truncate">{t('teacher.no_photo_rule')}</p>
            </div>

            <button
              onClick={() => setShowAddMedModal(true)}
              className="flex items-center gap-1.5 bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold px-3 py-2 rounded-pill shadow transition-all cursor-pointer shrink-0 whitespace-nowrap"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>{t('teacher.btn_add_med')}</span>
            </button>
          </div>

          <div className="space-y-3">
            {medications.map((med) => (
              <div
                key={med.id}
                className="p-4 bg-white border border-slate-200 rounded-convent space-y-3 shadow-sm text-slate-800"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-[10px] font-bold font-mono px-2.5 py-0.5 bg-sky-50 text-sky-800 rounded-pill border border-sky-200">
                      {med.time_slot === 'SLOT_1130' ? t('teacher.slot_1130') : t('teacher.slot_1430')}
                    </span>
                    <h4 className="font-bold text-slate-900 text-base mt-1">{med.student_name}</h4>
                  </div>

                  <span
                    className={`text-xs px-2.5 py-1 rounded-pill font-bold border ${
                      med.status === 'ADMINISTERED'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-slate-100 text-slate-700 border-slate-200'
                    }`}
                  >
                    {med.status === 'ADMINISTERED'
                      ? t('teacher.med_status_done')
                      : t('teacher.med_status_pending')}
                  </span>
                </div>

                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs space-y-1">
                  <div>
                    <strong className="text-slate-700">{t('teacher.med_name')}</strong>{' '}
                    <span className="text-sky-700 font-bold">{med.medication_name}</span>
                  </div>
                  <div>
                    <strong className="text-slate-700">{t('teacher.med_dosage')}</strong> {med.dosage}
                  </div>
                  {med.instructions && (
                    <div className="text-slate-500">
                      {t('teacher.med_instructions')} {med.instructions}
                    </div>
                  )}
                </div>

                {med.status !== 'ADMINISTERED' ? (
                  <button
                    onClick={() => handleAdministerMed(med.id)}
                    className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-pill shadow-md transition-all cursor-pointer"
                  >
                    {t('teacher.btn_administer')}
                  </button>
                ) : (
                  <span className="block text-center text-xs text-emerald-600 font-bold">
                    {t('teacher.administer_done')}
                  </span>
                )}
              </div>
            ))}
          </div>

          {showAddMedModal && (
            <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
              <div className="bg-white border border-slate-200 rounded-convent max-w-sm w-full p-5 space-y-3.5 text-xs shadow-2xl text-slate-800">
                <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
                  <h3 className="font-bold text-sky-900 text-sm">{t('teacher.med_title')}</h3>
                  <button
                    onClick={() => setShowAddMedModal(false)}
                    className="text-slate-400 hover:text-slate-800 cursor-pointer"
                  >
                    ✕
                  </button>
                </div>

                <form onSubmit={handleAddMedication} className="space-y-3">
                  <div>
                    <label className="block text-slate-700 font-semibold mb-1">
                      {t('common.child')} (*)
                    </label>
                    <select
                      value={newMedStudentId}
                      onChange={(e) => setNewMedStudentId(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-slate-800"
                    >
                      {students.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.full_name} ({s.student_code})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-slate-700 font-semibold mb-1">
                      {t('teacher.med_time_slot')}
                    </label>
                    <select
                      value={newMedSlot}
                      onChange={(e) => setNewMedSlot(e.target.value as 'SLOT_1130' | 'SLOT_1430')}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-sky-700 font-bold"
                    >
                      <option value="SLOT_1130">{t('teacher.slot_1130')}</option>
                      <option value="SLOT_1430">{t('teacher.slot_1430')}</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-slate-700 font-semibold mb-1">
                      {t('teacher.med_name_label')}
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g., Siro Ho Astex"
                      value={newMedName}
                      onChange={(e) => setNewMedName(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-slate-800"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-700 font-semibold mb-1">
                      {t('teacher.med_dosage_label')}
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g., 5ml"
                      value={newMedDosage}
                      onChange={(e) => setNewMedDosage(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-slate-800"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-700 font-semibold mb-1">
                      {t('teacher.med_notes_label')}
                    </label>
                    <input
                      type="text"
                      placeholder="..."
                      value={newMedNotes}
                      onChange={(e) => setNewMedNotes(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-slate-800"
                    />
                  </div>

                  <button
                    type="submit"
                    className="w-full py-3 bg-sky-600 hover:bg-sky-700 text-white font-bold rounded-pill shadow-md transition-all mt-2 cursor-pointer"
                  >
                    {t('common.save')}
                  </button>
                </form>
              </div>
            </div>
          )}
      </div>

      {/* --- TAB 3: MEAL EXCEPTIONS TAGGING --- */}
      <div className={activeTab === 'MEALS' ? 'p-4 space-y-4 flex-1 overflow-y-auto pb-28' : 'hidden'}>
          <MenuTodayCard
            menuPayload={menuPayload}
            fullViewHref="/teacher/menu"
            collapsible
          />

          <div className="p-3.5 bg-sky-50 border border-sky-200 rounded-convent text-xs space-y-1 text-slate-800">
            <span className="font-bold text-sky-900 block">{t('teacher.meal_rules_title')}</span>
            <p className="text-slate-700">{t('pwa_teacher.meal_rules_desc')}</p>
          </div>

          <form
            onSubmit={handleSaveMealException}
            className="p-4 bg-white border border-slate-200 rounded-convent space-y-3.5 text-xs shadow-sm text-slate-800"
          >
            <h4 className="font-bold text-sky-900 text-sm">{t('teacher.meal_tag_form_title')}</h4>

            <div>
              <label className="block text-slate-700 font-semibold mb-1">{t('common.child')} (*)</label>
              <select
                value={selectedStudentForMeal}
                onChange={(e) => setSelectedStudentForMeal(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-slate-800"
              >
                {students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name} ({s.student_code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-slate-700 font-semibold mb-1">
                {t('teacher.meal_level_label')}
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedIntakeLevel('HALF')}
                  className={`py-2.5 rounded-pill text-xs font-bold border transition-all cursor-pointer ${
                    selectedIntakeLevel === 'HALF'
                      ? 'bg-slate-700 text-white border-slate-700 shadow-md'
                      : 'bg-slate-100 text-slate-600 border-slate-200'
                  }`}
                >
                  {t('teacher.intake_half')}
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedIntakeLevel('REFUSED')}
                  className={`py-2.5 rounded-pill text-xs font-bold border transition-all cursor-pointer ${
                    selectedIntakeLevel === 'REFUSED'
                      ? 'bg-rose-600 text-white border-rose-500 shadow-md'
                      : 'bg-slate-100 text-slate-600 border-slate-200'
                  }`}
                >
                  {t('teacher.intake_refused')}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-slate-700 font-semibold mb-1.5">
                {t('pwa_teacher.meal_reason_tags_label')}
              </label>
              <div className="flex flex-wrap gap-2">
                {['#Biếng_ăn', '#Chỉ_uống_canh', '#Khó_tiêu', '#Mệt_mỏi', '#Dị_ứng_thức_ăn'].map(
                  (tag) => {
                    const isSelected = selectedTags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => handleToggleTag(tag)}
                        className={`px-3 py-1.5 rounded-pill text-xs font-semibold transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-sky-600 text-white border border-sky-500 shadow-sm'
                            : 'bg-slate-100 text-slate-600 border border-slate-200 hover:bg-slate-200'
                        }`}
                      >
                        {translateReasonTag(tag, language)}
                      </button>
                    );
                  }
                )}
              </div>
            </div>

            <button
              type="submit"
              className="w-full py-2.5 bg-sky-600 hover:bg-sky-700 text-white font-bold rounded-pill shadow transition-all mt-1 cursor-pointer"
            >
              {t('teacher.btn_save_meal_exception')}
            </button>
          </form>

          <div className="space-y-2.5">
            <h4 className="font-bold text-slate-700 text-xs uppercase tracking-wider">
              {t('teacher.meal_exception_list')}
            </h4>
            {mealExceptions.map((ex) => (
              <div
                key={ex.id}
                className="p-3 bg-white border border-slate-200 rounded-xl flex items-center justify-between text-xs shadow-sm"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <h5 className="font-bold text-slate-900 text-sm">{ex.student_name}</h5>
                    <span className="font-mono text-[10px] px-2.5 py-0.5 bg-sky-50 text-sky-800 font-bold rounded-pill border border-sky-200">
                      {ex.intake_level === 'HALF'
                        ? t('teacher.intake_half')
                        : ex.intake_level === 'REFUSED'
                        ? t('teacher.intake_refused')
                        : ex.intake_level}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 mt-1">
                    {ex.reason_tags.map((tag) => (
                      <span
                        key={tag}
                        className="px-2 py-0.5 bg-sky-50 border border-sky-200 text-sky-700 rounded-pill font-mono text-[10px]"
                      >
                        {translateReasonTag(tag, language)}
                      </span>
                    ))}
                  </div>
                </div>
                <span className="text-[10px] text-slate-400 font-mono">
                  {new Date(ex.created_at || '').toLocaleTimeString(
                    language === 'vi' ? 'vi-VN' : 'en-US'
                  )}
                </span>
              </div>
            ))}
          </div>
      </div>

      {/* --- TAB 4: AFTERNOON HANDOVER & CHECKOUT --- */}
      <div className={activeTab === 'CHECKOUT' ? 'p-4 space-y-4 flex-1 overflow-y-auto pb-28' : 'hidden'}>
          <div className="p-4 bg-white border border-slate-200 rounded-convent space-y-3 shadow-sm text-slate-800">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">{t('teacher.checkout_title')}</h3>
                <p className="text-xs text-slate-500">16:30 - 17:00 PM</p>
              </div>
              <span className="text-xs font-mono text-emerald-700 font-bold bg-emerald-50 px-2.5 py-1 rounded-pill border border-emerald-200">
                17:00 PM
              </span>
            </div>

            <button
              onClick={handleMassCheckout}
              className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs rounded-pill shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{t('teacher.btn_mass_checkout')}</span>
            </button>
          </div>

          {(isWaitingInitialClasses || showLoadingStudents) && students.length === 0 ? (
            <div className="space-y-2.5">
              <div className="h-24 bg-white rounded-2xl border border-slate-200" />
              <div className="h-24 bg-white rounded-2xl border border-slate-200" />
              <div className="h-24 bg-white rounded-2xl border border-slate-200" />
            </div>
          ) : students.length === 0 ? (
            <div className="py-14 text-center text-slate-400 text-xs bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs">
              {t('pwa_teacher.empty_class', { name: activeClass?.name || '...' })}
            </div>
          ) : (
            <div className="space-y-2.5">
              {students.map((student) => {
                const activePickups = (student.authorized_pickups || []).filter(
                  (p: AuthorizedPickup) => p.is_active !== false && p.approval_status !== 'REJECTED'
                );

                return (
                  <div
                    key={student.id}
                    className="p-3.5 bg-white border border-slate-200 rounded-convent text-xs shadow-sm space-y-2.5 overflow-x-hidden min-w-0"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 min-w-0">
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        {student.avatar_url ? (
                          <img
                            src={student.avatar_url}
                            alt={student.full_name}
                            className="w-10 h-10 rounded-full border-2 border-sky-200 object-cover shrink-0"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-full bg-sky-50 border border-sky-200 text-sky-700 flex items-center justify-center font-bold text-xs shrink-0">
                            {student.full_name.charAt(0)}
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <h4 className="font-bold text-slate-900 text-sm truncate">
                            {student.full_name}
                          </h4>
                          <span className="text-slate-400 font-mono text-[11px] block">
                            {student.student_code}
                          </span>
                          {student.checkoutReason && (
                            <div className="text-[11px] text-slate-600 font-semibold mt-0.5 leading-snug break-words">
                              {formatCheckoutReasonDisplay(student.checkoutReason, language)}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-1.5 flex-wrap shrink-0">
                        {activePickups.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setViewPickupStudentId(student.id)}
                            className="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-pill font-bold flex items-center gap-1 transition-all shadow-2xs cursor-pointer whitespace-nowrap"
                          >
                            <UserCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            <span>{t('pwa_teacher.btn_verify_pickups', { count: activePickups.length })}</span>
                          </button>
                        )}

                        {student.checkedOut ? (
                          <span className="px-3 py-1.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-pill font-bold flex items-center gap-1 shrink-0 whitespace-nowrap">
                            <Check className="w-3.5 h-3.5 shrink-0" /> {t('teacher.checkout_done')}
                          </span>
                        ) : (
                          <button
                            onClick={() => {
                              setLateStudentId(student.id);
                              setShowLateCheckoutModal(true);
                            }}
                            className="px-3 py-1.5 bg-slate-700 hover:bg-slate-800 text-white rounded-pill font-bold transition-all shadow flex items-center gap-1 shrink-0 cursor-pointer whitespace-nowrap"
                          >
                            <UserCheck className="w-3.5 h-3.5 shrink-0" />
                            <span>{t('teacher.checkout_late')}</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {activePickups.length > 0 && (
                      <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] bg-slate-50/70 -mx-3.5 -mb-3.5 px-3.5 py-2 rounded-b-convent">
                        <div className="flex items-center gap-2 overflow-x-auto py-0.5">
                          <span className="text-[10px] text-slate-500 font-semibold shrink-0">
                            {t('pwa_teacher.authorized_pickups_label')}
                          </span>
                          {activePickups.map((p: AuthorizedPickup) => {
                            const relKey = PICKUP_REL_KEY_MAP[p.relationship];
                            const relDisplay = relKey ? t(relKey) : p.relationship;
                            return (
                              <div
                                key={p.id}
                                onClick={() => setViewPickupStudentId(student.id)}
                                className="inline-flex items-center gap-1.5 bg-white border border-emerald-200 rounded-pill px-2 py-0.5 text-[11px] cursor-pointer hover:border-emerald-400 transition-all shrink-0"
                              >
                                {p.avatar_url ? (
                                  <img
                                    src={p.avatar_url}
                                    alt={p.name}
                                    className="w-4 h-4 rounded-full object-cover border border-emerald-500 shrink-0"
                                  />
                                ) : (
                                  <div className="w-4 h-4 rounded-full bg-emerald-100 text-emerald-800 text-[9px] font-bold flex items-center justify-center shrink-0">
                                    {p.name.charAt(0)}
                                  </div>
                                )}
                                <span className="font-bold text-slate-800">{p.name}</span>
                                <span className="text-[10px] text-slate-500">({relDisplay})</span>
                              </div>
                            );
                          })}
                        </div>
                        <button
                          type="button"
                          onClick={() => setViewPickupStudentId(student.id)}
                          className="text-[11px] text-emerald-700 font-bold hover:underline shrink-0 ml-2 cursor-pointer whitespace-nowrap"
                        >
                          {t('pwa_teacher.btn_verify_arrow')}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Pickup Cross-Check Modal */}
          {viewPickupStudentId &&
            (() => {
              const st = students.find((s) => s.id === viewPickupStudentId);
              if (!st) return null;
              const activePickups = (st.authorized_pickups || []).filter(
                (p: AuthorizedPickup) => p.is_active !== false && p.approval_status !== 'REJECTED'
              );
              const inactivePickups = (st.authorized_pickups || []).filter(
                (p: AuthorizedPickup) => p.is_active === false
              );

              return (
                <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                  <div className="bg-white border border-slate-200 rounded-convent max-w-md w-full p-5 space-y-4 text-xs shadow-2xl text-slate-800 max-h-[90vh] overflow-y-auto">
                    <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
                      <h3 className="font-bold text-sky-900 text-sm flex items-center gap-1.5">
                        <UserCheck className="w-4 h-4 text-emerald-600" />
                        <span>{t('pwa_teacher.modal_verify_pickup_title')}</span>
                      </h3>
                      <button
                        type="button"
                        onClick={() => setViewPickupStudentId(null)}
                        className="text-slate-400 hover:text-slate-800 text-sm p-1 rounded-full cursor-pointer"
                      >
                        ✕
                      </button>
                    </div>

                    <div className="p-3 bg-sky-50 border border-sky-200 rounded-2xl flex items-center gap-3">
                      {st.avatar_url ? (
                        <img
                          src={st.avatar_url}
                          alt={st.full_name}
                          className="w-12 h-12 rounded-full border-2 border-sky-400 object-cover shrink-0"
                        />
                      ) : (
                        <div className="w-12 h-12 rounded-full bg-sky-100 text-sky-800 font-bold text-sm flex items-center justify-center shrink-0">
                          {st.full_name.charAt(0)}
                        </div>
                      )}
                      <div>
                        <h4 className="font-bold text-slate-900 text-sm">{st.full_name}</h4>
                        <span className="text-xs text-sky-700 font-mono font-semibold">
                          {st.student_code}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-2">
                      {activePickups.length === 0 ? (
                        <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-center text-slate-600 text-xs">
                          {t('pwa_teacher.no_active_pickups')}
                        </div>
                      ) : (
                        activePickups.map((pickup: AuthorizedPickup) => {
                          const relKey = PICKUP_REL_KEY_MAP[pickup.relationship];
                          const relDisplay = relKey ? t(relKey) : pickup.relationship;
                          return (
                            <div
                              key={pickup.id}
                              className="p-3 bg-emerald-50/50 border-2 border-emerald-300 rounded-2xl flex items-center justify-between gap-3"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                {pickup.avatar_url ? (
                                  <img
                                    src={pickup.avatar_url}
                                    alt={pickup.name}
                                    className="w-14 h-14 rounded-full border-2 border-emerald-500 object-cover shrink-0"
                                  />
                                ) : (
                                  <div className="w-14 h-14 rounded-full bg-emerald-100 text-emerald-800 border-2 border-emerald-400 font-bold text-base flex items-center justify-center shrink-0">
                                    {pickup.name?.charAt(0) || 'U'}
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <span className="px-2 py-0.5 bg-white text-emerald-800 font-bold text-[10px] rounded-pill border border-emerald-300">
                                    {relDisplay}
                                  </span>
                                  <h4 className="font-extrabold text-slate-900 text-sm truncate mt-0.5">
                                    {pickup.name}
                                  </h4>
                                  <a
                                    href={`tel:${pickup.phone}`}
                                    className="text-sky-700 font-mono font-bold text-xs inline-flex items-center gap-1 mt-0.5 hover:underline"
                                  >
                                    <Phone className="w-3 h-3 fill-current" />
                                    <span>{pickup.phone}</span>
                                  </a>
                                </div>
                              </div>
                            </div>
                          );
                        })
                      )}

                      {inactivePickups.length > 0 && (
                        <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl space-y-1">
                          <span className="font-bold text-rose-700 text-[11px] block">
                            {t('pwa_teacher.paused_pickups_title', { count: inactivePickups.length })}
                          </span>
                          {inactivePickups.map((ip: AuthorizedPickup) => {
                            const relKey = PICKUP_REL_KEY_MAP[ip.relationship];
                            const relDisplay = relKey ? t(relKey) : ip.relationship;
                            return (
                              <div key={ip.id} className="text-[11px] text-rose-800">
                                • {ip.name} ({relDisplay}) - {ip.phone}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      {st.parents?.map((parent: ParentContact, idx: number) => {
                        const parentRelKey = PICKUP_REL_KEY_MAP[parent.relationship];
                        const parentRelDisplay = parentRelKey
                          ? t(parentRelKey)
                          : parent.relationship;
                        return (
                          <div
                            key={idx}
                            className="p-2 bg-slate-50 border border-slate-200 rounded-xl flex items-center gap-2 min-w-0"
                          >
                            <img
                              src={parent.avatar_url}
                              alt={parent.name}
                              className="w-8 h-8 rounded-full border border-slate-300 object-cover shrink-0"
                            />
                            <div className="min-w-0 text-[11px]">
                              <span className="font-bold block text-slate-800 truncate">{parent.name}</span>
                              <span className="text-slate-500 block text-[10px] truncate">
                                {parentRelDisplay}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="pt-2 border-t border-slate-200 flex gap-2">
                      <button
                        type="button"
                        onClick={() => setViewPickupStudentId(null)}
                        className="w-1/3 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-pill cursor-pointer"
                      >
                        {t('pwa_notifications.close')}
                      </button>
                      {!st.checkedOut && (
                        <button
                          type="button"
                          onClick={() => {
                            handleQuickCheckoutStudent(
                              st.id,
                              'Người thân đón (Đã đối soát khuôn mặt & SĐT)'
                            );
                            setViewPickupStudentId(null);
                          }}
                          className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-pill shadow-md flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Check className="w-4 h-4 shrink-0" />
                          <span>{t('pwa_teacher.btn_confirm_handover')}</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })()}

          {/* Late Checkout Modal */}
          {showLateCheckoutModal &&
            (() => {
              const currentLateStudent = students.find((s) => s.id === lateStudentId);
              return (
                <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                  <div className="bg-white border border-slate-200 rounded-convent max-w-md w-full p-5 space-y-4 text-xs shadow-2xl text-slate-800 max-h-[90vh] overflow-y-auto">
                    <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
                      <h3 className="font-bold text-slate-900 text-sm flex items-center gap-1.5">
                        <ShieldAlert className="w-4 h-4 text-slate-700" />
                        {t('teacher.modal_late_checkout')}
                      </h3>
                      <button
                        onClick={() => setShowLateCheckoutModal(false)}
                        className="text-slate-400 hover:text-slate-800 cursor-pointer"
                      >
                        ✕
                      </button>
                    </div>

                    {currentLateStudent && (
                      <div className="p-3 bg-sky-50 border border-sky-200 rounded-xl flex items-center gap-3">
                        {currentLateStudent.avatar_url && (
                          <img
                            src={currentLateStudent.avatar_url}
                            alt={currentLateStudent.full_name}
                            className="w-12 h-12 rounded-full border-2 border-sky-400 object-cover shrink-0"
                          />
                        )}
                        <div>
                          <h4 className="font-bold text-slate-900 text-sm">
                            {currentLateStudent.full_name}
                          </h4>
                          <span className="text-xs text-sky-700 font-mono font-semibold">
                            {currentLateStudent.student_code}
                          </span>
                        </div>
                      </div>
                    )}

                    <div className="space-y-3 pt-1">
                      <div>
                        <label className="block text-slate-700 font-semibold mb-1">
                          {t('teacher.late_pickup_reason_label')}
                        </label>
                        <select
                          value={lateReason}
                          onChange={(e) => setLateReason(e.target.value)}
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-slate-800"
                        >
                          <option value="Phụ huynh bận công việc đột xuất">
                            1.{' '}
                            {language === 'en'
                              ? 'Parent busy with unexpected work'
                              : 'Phụ huynh bận công việc đột xuất'}
                          </option>
                          <option value="Kẹt xe giờ cao điểm">
                            2.{' '}
                            {language === 'en' ? 'Heavy rush-hour traffic' : 'Kẹt xe giờ cao điểm'}
                          </option>
                          <option value="Đón bé muộn do thời tiết mưa to">
                            3.{' '}
                            {language === 'en'
                              ? 'Late pickup due to heavy rain'
                              : 'Đón bé muộn do thời tiết mưa to'}
                          </option>
                          <option value="Người thân đón thay (Đã xác minh khuôn mặt)">
                            4.{' '}
                            {language === 'en'
                              ? 'Authorized relative pickup (Face verified)'
                              : 'Người thân đón thay (Đã xác minh khuôn mặt)'}
                          </option>
                        </select>
                      </div>

                      <button
                        onClick={handleSaveLateCheckout}
                        className="w-full py-3 bg-slate-800 hover:bg-slate-900 text-white font-bold rounded-pill shadow transition-all mt-2 flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Check className="w-4 h-4" />
                        <span>{t('teacher.btn_confirm_face_handover')}</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}
      </div>
    </div>
  );
}
