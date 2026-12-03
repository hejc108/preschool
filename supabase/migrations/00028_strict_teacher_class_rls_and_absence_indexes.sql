-- ==============================================================================
-- Migration 00028: Strict Class-Scoped Teacher RLS & Absence Query Indexes
-- Date: 2026-12-03
-- Safety: 100% additive & non-destructive (zero table drops, zero data deletion)
--
-- PRE-CHECK (READ-ONLY) — Run this query in Supabase SQL Editor BEFORE applying
-- Section 2 below to confirm whether any active TEACHER has legacy class links
-- in classes.main_teacher_id or profiles.assigned_class_id without a matching
-- row in public.teacher_class_assignments:
--
--   SELECT p.id, p.email, p.assigned_class_id, c.id AS main_class_id, c.name AS main_class_name
--   FROM public.profiles p
--   JOIN public.user_roles ur ON ur.user_id = p.id AND ur.role_name = 'TEACHER'
--   LEFT JOIN public.classes c ON c.main_teacher_id = p.id
--   WHERE NOT EXISTS (
--     SELECT 1 FROM public.teacher_class_assignments tca
--     WHERE tca.teacher_id = p.id OR LOWER(TRIM(tca.teacher_email)) = LOWER(TRIM(p.email))
--   )
--   AND (c.id IS NOT NULL OR p.assigned_class_id IS NOT NULL);
--
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. ADDITIVE PERFORMANCE INDEXES FOR ATTENDANCE & ABSENCE QUERIES
-- ------------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_absence_requests_student_status_dates
  ON public.absence_requests(student_id, status, start_date, end_date);

CREATE INDEX IF NOT EXISTS idx_absence_requests_status_submitted_at
  ON public.absence_requests(status, submitted_at DESC);

CREATE INDEX IF NOT EXISTS idx_attendance_records_date_student
  ON public.attendance_records(date, student_id);

-- ------------------------------------------------------------------------------
-- 2. HARDEN LAYER-2 RLS HELPERS (STRICTLY CANONICAL teacher_class_assignments)
--    Closes cross-class leak when a teacher is reassigned out of a class whose
--    legacy classes.main_teacher_id or profiles.assigned_class_id was not cleared.
--    Matches sessionContext.ts canonical behavior:
--      - Trusts public.teacher_class_assignments strictly as source of truth.
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_teacher_for_student(p_student_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.current_active_role() = 'TEACHER'
    AND EXISTS (
      SELECT 1
      FROM public.students s
      JOIN public.profiles p ON p.id = public.current_profile_id()
      JOIN public.teacher_class_assignments tca
        ON tca.class_id = s.class_id
       AND (
         tca.teacher_id = p.id
         OR LOWER(TRIM(tca.teacher_email)) = LOWER(TRIM(p.email))
       )
      WHERE s.id = p_student_id
    );
$$;

CREATE OR REPLACE FUNCTION public.is_teacher_for_class(p_class_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.current_active_role() = 'TEACHER'
    AND EXISTS (
      SELECT 1
      FROM public.profiles p
      JOIN public.teacher_class_assignments tca
        ON tca.class_id = p_class_id
       AND (
         tca.teacher_id = p.id
         OR LOWER(TRIM(tca.teacher_email)) = LOWER(TRIM(p.email))
       )
      WHERE p.id = public.current_profile_id()
    );
$$;
