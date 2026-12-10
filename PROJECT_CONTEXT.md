# Project: Mam Non Suong Mai (PWA)

> **Tài liệu ngữ cảnh gốc (Persistent Project Context)** cho mọi phiên làm việc kỹ thuật và AI Agents trên hệ thống vận hành trực tuyến **Trường Mầm non Sương Mai**.
> Đọc đồng thời với `AGENTS.md` (quy chuẩn 5 vai trò & 9 nguyên tắc quản trị) và `docs/RESILIENCE_AND_BACKUP_ARCHITECTURE.md` trước khi lập kế hoạch hoặc viết mã.

- **Môi trường:** **LIVE PRODUCTION SYSTEM** — `https://www.mamnonsuongmai.edu.vn` (redirect 308/301 từ `nonsuongmai.edu.vn` và `www.nonsuongmai.edu.vn`).
- **Múi giờ chuẩn bất biến:** `Asia/Ho_Chi_Minh` (UTC+7). Mọi tính toán ngày học, lịch thực đơn, mốc khóa sổ báo bếp/nghỉ phép và cron job bắt buộc neo theo UTC+7.
- **Đối tượng sử dụng:** Ban Giám Hiệu (`SUPER_ADMIN`, `SCHOOL_ADMIN`), Nhân viên bếp/y tế (`STAFF`), Giáo viên (`TEACHER`), Phụ huynh (`PARENT`) — hỗ trợ tài khoản đa vai trò (đặc biệt `TEACHER <-> PARENT`).
- **Quy mô lớp chính thức (5 lớp):** `Nhà trẻ`, `Mầm`, `Chồi`, `Lá 1`, `Lá 2` (ánh xạ canonical slug `c-*` ↔ UUID tại `src/lib/constants/classes.ts`).

---

## 1. Technology Stack & Folder Map

### 1.1. Tech Stack thực tế (`package.json`)
- **Framework:** Next.js `14.2.24` (App Router), React `18.3.1`, TypeScript `5.7.3`, TailwindCSS `3.4.17`.
- **Client Data & UI:** `swr` `2.5.1`, `lucide-react` `0.475.0`, `framer-motion` `12.4.7`, `date-fns` `4.1.0`, đa ngôn ngữ `vi`/`en` (`src/lib/i18n/LanguageContext.tsx`).
- **Văn bản, Đa phương tiện & Xuất file:** `@tiptap/*` (`3.33.1`), `docx` (`9.15.3`), `mammoth` (`1.13.0`), `node-html-parser` (`9.0.7`), `html-to-image` (`1.11.13`), `xlsx` (`0.18.5`), `pptxgenjs` (`4.0.1`), `qrcode.react` (`4.2.0`).
- **Database, Auth, Storage, Realtime:** Supabase Cloud (`@supabase/ssr` `0.5.2`, `@supabase/supabase-js` `2.48.1`).
  - **Client (`src/lib/supabase/client.ts`):** `createBrowserClient` + runtime key fallback (`/api/auth/public-key`) + đồng bộ Realtime JWT (`/api/auth/realtime-token`).
  - **Server (`src/lib/supabase/server.ts`):** `executeWithPrivilegedFallback` theo 4 tầng ưu tiên: (1) `SUPABASE_SERVICE_ROLE_KEY` hợp lệ (`service_role` JWT hoặc `sb_secret_*`) → (2) HS256 JWT ngắn hạn ký bằng `SUPABASE_JWT_SECRET` nhúng `active_role`/`roles`/`profile_id` → (3) OAuth `access_token` của caller → (4) `anon` key.
- **Auth & Session:** Google OAuth PKCE (`/auth` → `/auth/callback`) + bộ **HMAC-SHA256 Signed Cookies** (`src/lib/utils/cookieSigner.ts`: `suongmai_session`, `suongmai_user_email`, `suongmai_user_role`, `suongmai_active_role`, `suongmai_username`, `suongmai_has_children`, `suongmai_sb_token`, `suongmai_sb_refresh`) + bảo vệ tầng Edge (`src/middleware.ts`).
- **PWA & Web Push:** `public/manifest.json` (`standalone`), `public/sw.js` (SW cache + push/click/resubscribe), `web-push` `4.0.0` (RFC 8291/8292 VAPID, `urgency: 'high'`, `apns-priority: '10'`, `apns-push-type: 'alert'`).
- **Tích hợp ngoài & Cron (`vercel.json`):**
  - Google Drive API v3 (`src/lib/documents/googleDriveService.ts` — Service Account JWT + Shared Drive).
  - TTS & AI: Google Translate TTS (`src/app/api/announcements/tts-synthesize/route.ts`, timeout 6s + WAV fallback) và Pollinations.ai (`src/lib/ai/aiGenerator.ts`).
  - Vercel Cron: `/api/cron/keep-alive` (`0 0 */3 * *`) và `/api/cron/expire-documents` (`5 0 * * *` = `07:05 GMT+7`).

### 1.2. Biến môi trường (chỉ tên biến — cấm lưu giá trị secret trong repo)
- **Supabase:** `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET`.
- **Session & Cron:** `SESSION_SECRET`, `CRON_SECRET`.
- **Web Push (VAPID):** `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`.
- **Google Drive Archive:** `GOOGLE_SERVICE_ACCOUNT_KEY`, `GOOGLE_DRIVE_ARCHIVE_ROOT_FOLDER_ID`.

### 1.3. Folder Map cốt lõi
```text
├── public/
│   ├── manifest.json                 # Cấu hình PWA standalone (theme #D32F2F)
│   ├── sw.js                         # Service Worker (caching + Web Push + notificationclick)
│   ├── sounds/                       # Âm báo chuông (SM1.wav, SM2.wav, SM3.wav, ...)
│   └── images/, icons/, audio/       # Tài nguyên tĩnh (logo, meals, announcements)
├── supabase/migrations/              # 29 file SQL migration (00001 -> 00028; có 2 file 00009_*)
├── src/
│   ├── middleware.ts                 # Edge RBAC guard + đồng bộ active_role cookie theo route
│   ├── app/
│   │   ├── layout.tsx                # RootLayout, Google Font Tinos (NĐ30), SW auto-update script
│   │   ├── auth/                     # /auth, /auth/callback, /auth/pending-approval
│   │   ├── teacher/                  # Cổng PWA Giáo viên (/teacher, /menu, /announcements, /lesson-plans/new)
│   │   ├── parent/                   # Cổng PWA Phụ huynh (/parent, /menu, /health, /announcements)
│   │   ├── admin/                    # Cổng Admin Web (/dashboard, /documents, /announcements, /menu, /health, /kitchen, /students, /users, /admissions, /qr-codes, /settings/*)
│   │   └── api/
│   │       ├── auth/                 # check-my-status, switch-role, logout, public-key, realtime-token, refresh-session
│   │       ├── teacher/              # classes, attendance, attendance/kitchen-report
│   │       ├── parent/               # health, pickups, pickups/upload
│   │       ├── absences/             # GET/POST/PATCH/PUT đơn xin nghỉ phép
│   │       ├── daily-activities/     # Điểm danh, dặn thuốc, ngoại lệ bữa ăn trong ngày
│   │       ├── announcements/        # CRUD, [id]/read, [id]/audio, stats, upload, tts-synthesize, tts-dictionary
│   │       ├── pwa/announcements/    # Re-export API thông báo cho PWA
│   │       ├── notifications/        # VAPID config, đăng ký/hủy PushSubscription, test push (Admin only)
│   │       ├── admin/                # documents/*, menu/*, health, students/*, users, teacher-assignments, system-settings, auth, change-password, pending-users
│   │       ├── users/approvals/      # Duyệt tài khoản đăng ký mới & gán đa vai trò
│   │       └── cron/                 # keep-alive, expire-documents
│   ├── components/
│   │   ├── auth/                     # ActiveRoleContext.tsx, RoleSwitcher.tsx
│   │   ├── pwa/                      # DualRoleShell.tsx, TeacherPortalView.tsx, ParentPortalView.tsx, MenuTodayCard.tsx, MonthlyMenuView.tsx, AnnouncementsStrip.tsx, NotificationBell.tsx
│   │   ├── admin/                    # MenuCycleSettingsPanel.tsx, MultiRoleEditorModal.tsx, documents/*
│   │   └── announcements/            # AnnouncementPosterCard.tsx, AnnouncementAudioPlayer.tsx
│   └── lib/
│       ├── auth/sessionContext.ts    # Layer-1 RBAC: getSessionContext, requireActiveRole, assertTeacherClassAccess, assertTeacherStudentAccess, assertParentStudentAccess
│       ├── supabase/                 # client.ts, server.ts
│       ├── notifications/            # pushPayload.ts
│       ├── menu/                     # menuCycleService.ts
│       ├── documents/                # documentService.ts, validation.ts, docxGeneratorService.ts, docxHtmlExtractorService.ts, googleDriveService.ts, templates.ts
│       ├── announcements/            # announcementStore.ts, posterTemplates.ts, ttsDictionary.ts, ttsVoices.ts
│       ├── admin/                    # multiRoleUserService.ts
│       ├── constants/classes.ts      # Canonical 5 lớp (UUID <-> slug <-> tên lớp)
│       ├── hooks/                    # useRoleRealtimeSync.ts, useHealthWithRealtime.ts, useStudentsWithRealtime.ts
│       └── utils/                    # cookieSigner.ts, menuHelper.ts, healthHelper.ts, studentClassification.ts, teacherClassCache.ts
└── vercel.json, next.config.mjs      # Redirect tên miền, header no-cache cho /sw.js & /auth, Vercel Crons
```

---

## 2. Core Business Modules & Data Flows

1. **Đăng nhập & Chuyển vai trò (`TEACHER <-> PARENT`)**
   - `/auth` (Google OAuth) → `GET /auth/callback` tạo hồ sơ `PENDING` cho người mới và **tuyệt đối giữ nguyên `role`/`approval_status`** với tài khoản đã tồn tại.
   - `ActiveRoleProvider` (`src/components/auth/ActiveRoleContext.tsx`) hydrate nhanh từ cookie + `localStorage` (`suongmai_auth_user`), sau đó đối soát server qua `GET /api/auth/check-my-status`.
   - `DualRoleShell` (`src/components/pwa/DualRoleShell.tsx`) bọc `/teacher` và `/parent`. Đổi vai trò gọi `POST /api/auth/switch-role` (xác thực `user_roles`, cập nhật `rpc_set_active_role_context`, ký lại `suongmai_active_role`, đồng bộ Realtime JWT, điều hướng `/teacher` ↔ `/parent`). Mobile PWA tách biệt hoàn toàn khỏi `/admin`.

2. **Điểm danh, Sinh hoạt lớp & Chốt suất ăn Báo bếp**
   - `GET /api/teacher/classes` đọc chính xác lớp được giao từ `teacher_class_assignments`.
   - `GET /api/teacher/attendance?class_id=&date=` tải song song `students`, `attendance_records`, `medication_requests`, `meal_exceptions`, `pickup_authorizations` (fallback `authorized_pickups`), và đơn nghỉ `APPROVED` phủ ngày đó (tự hiển thị `ABSENT_EXCUSED` nếu chưa ghi đè). Trên cổng GV, mọi học sinh trong lớp hiển thị hòa nhập bình đẳng (`is_official = true`).
   - `POST /api/teacher/attendance` xử lý `UPSERT_ATTENDANCE`, `CHECKOUT`, `ADD_MEDICATION`, `ADMINISTER_MEDICATION`, `ADD_MEAL_EXCEPTION`.
   - `GET/POST /api/teacher/attendance/kitchen-report` chốt sĩ số báo bếp vào `kitchen_daily_reports` (fallback `kitchen_meal_orders`). **Quy tắc khóa cứng (UTC+7):** khóa vào Thứ 7/Chủ nhật (`WEEKEND`) và từ **08:00 sáng** (`PAST_CUTOFF_LOCKED`); trước 08:00 chỉ được cập nhật phát sinh tối đa **1 lần** sau khi chốt (`update_count <= 1`).

3. **Đơn xin nghỉ phép (`src/app/api/absences/route.ts`)**
   - Phụ huynh gửi `POST /api/absences`: gửi trước **08:30 GMT+7** (hoặc ngày tương lai) → `SUBMITTED_VALID` (`is_fee_credited = true`); từ 08:30 cùng ngày hoặc quá khứ → `SUBMITTED_LATE` (`is_fee_credited = false`).
   - Giáo viên duyệt `PATCH /api/absences` (`APPROVED` / `REJECTED`). **Quy tắc đa vai trò:** GV được phép duyệt đơn của chính con mình nếu bé học lớp GV phụ trách.
   - Khi `APPROVED`, server tự động upsert `ABSENT_EXCUSED` vào `attendance_records` cho dải ngày nghỉ (`start_date..end_date`, tối đa 31 ngày) theo nguyên tắc **không phá hủy** (không ghi đè bản ghi đã có `checked_out_at` hoặc `PRESENT`/`PRESENT_LATE` trong quá khứ).

4. **Thực đơn 4 tuần & Chu kỳ tháng**
   - `weekly_menus` lưu ma trận `week_number (1..4)` × `day_of_week (MONDAY..FRIDAY)` × `meal_type (BREAKFAST, LUNCH_MAIN, LUNCH_SOUP, DESSERT, AFTERNOON_SNACK)` + `allergens` + `image_url`.
   - `menuCycleService.ts` + `menuHelper.ts` tính tuần thực đơn theo giờ Việt Nam qua 2 chế độ: `AUTO_ROTATE_4` (có `week_5_fallback` `1..4`) hoặc `MANUAL_CALENDAR` (`menu_calendar_assignments`).
   - Admin quản lý gọn trong `/admin/menu` (tích hợp tab/modal Cấu hình chu kỳ; `/admin/menu/settings` redirect sang `/admin/menu?tab=cycle`). PWA (`/parent/menu`, `/teacher/menu`) dùng chung `MonthlyMenuView` + `MenuTodayCard`, tự động cảnh báo dị ứng theo `students.allergies`.

5. **Thông báo Đa phương tiện & Audio AI — FR-02 (`/admin/announcements`, `/api/announcements`)**
   - Studio thiết kế Poster 2 cột + xuất `.PNG` (`html-to-image`) + tổng hợp Audio TTS (`POST /api/announcements/tts-synthesize` dùng từ điển `tts_pronunciations`, lưu bucket `announcement-audios`).
   - Lượt đọc (`POST /api/announcements/[id]/read`) lưu đồng bộ trên `read_receipts` và `announcement_reads` (phân tách theo `role_context`).

6. **Quản lý Văn bản & Hồ sơ — FR-01 (`/admin/documents`)**
   - **Zero Mobile Visibility:** Tuyệt đối chỉ tồn tại trên Admin Web; cấm liên kết hay hiển thị trên `/teacher`, `/parent`.
   - **6 trạng thái SRS:** `DRAFT` → `SUBMITTED` → `APPROVED` / `WITHDRAWN` / `SUPERSEDED` / `EXPIRED` (`src/lib/documents/validation.ts`, `documentService.ts`). Chỉ `SUPER_ADMIN` được `APPROVE`, `REJECT`, `SUPERSEDE`, `WITHDRAW`, `EXPIRE`, xóa vĩnh viễn bản `DRAFT` và xem tài liệu `SUPER_ADMIN_ONLY`.
   - Hỗ trợ tải file (bucket private `school-documents`, ≤25MB, Signed URL 60 phút), đọc `.docx` vào Tiptap A4 Studio (`mammoth`), xuất `.docx` chuẩn Nghị định 30/2020 (`docx`, font `Times New Roman`/`Tinos` 14pt).
   - **Bất biến Google Drive:** Khi `APPROVED`, hệ thống cấp số hiệu nguyên tử (`generate_next_document_number`), lưu bản `.docx` và sao lưu sang Google Shared Drive (`Năm <YYYY>/<Danh mục>`). **Tuyệt đối không bao giờ xóa tệp trên Google Drive** khi văn bản hết hạn, bị thay thế, thu hồi hay xóa khỏi DB. Văn bản dài hạn (`expiration_date IS NULL`) không bao giờ bị cron tự động hết hạn.

7. **Sổ Sức khỏe WHO, Ủy quyền đón trẻ & Quản trị**
   - **Sức khỏe (`/admin/health`, `/parent/health`):** `health_records` tính BMI 2 chữ số thập phân (`healthHelper.ts`: `<14.0` Nhẹ cân, `14.0–17.5` Bình thường, `17.5–19.0` & `>19.0` Thừa cân theo ngôn ngữ sư phạm), đồng bộ Realtime qua `useHealthWithRealtime.ts`.
   - **Đón trẻ (`/api/parent/pickups`):** Quản lý danh sách người đón và ảnh chân dung (bucket `pickup-avatars`) trên `pickup_authorizations` (fallback `authorized_pickups`).
   - **Quản trị tài khoản & học sinh:** `/admin/students`, `/admin/users`, `/admin/users/approvals` (`multiRoleUserService.ts`), `/admin/admissions`, `/admin/kitchen`, `/admin/qr-codes`, `/admin/settings/*`, Giáo án AI (`/teacher/lesson-plans/new`).

---

## 3. Database Schema, RBAC/RLS & Notification Rules

### 3.1. Các bảng cốt lõi & Nguồn chân lý (Source of Truth)
| Nhóm | Bảng & Cột trọng yếu | Nguồn chân lý & Ràng buộc |
| :--- | :--- | :--- |
| **Người dùng & Vai trò** | `profiles` (`id`, `auth_user_id`, `email`, `full_name`, `role`, `approval_status`, `is_temporary`), `user_roles` (`user_id`, `role_name`), `system_settings` (`key`, `value`) | `user_roles` là nguồn chân lý đa vai trò; trigger đồng bộ role ưu tiên cao nhất về `profiles.role`. Role legacy `ADMIN` chuẩn hóa thành `SCHOOL_ADMIN`. |
| **Lớp & Quan hệ** | `classes` (`id`, `name`, `grade_level`, `main_teacher_id`), `students` (`id`, `student_code`, `full_name`, `class_id`, `allergies`, `status`, `is_non_regular`, `citizen_id`), `teacher_class_assignments` (`teacher_id`, `teacher_email`, `class_id`, `class_name`, `academic_year`), `student_parents` (`student_id`, `parent_user_id`, `relationship`) | **`teacher_class_assignments` là nguồn chân lý duy nhất cho phạm vi lớp của GV** (view tương thích `class_teachers`). `student_parents` đồng bộ trigger 2 chiều với `student_guardians`. |
| **Vận hành hằng ngày** | `attendance_records` (`UNIQUE(student_id, date)`), `absence_requests` (`student_id`, `start_date`, `end_date`, `status`, `submitted_by`, `is_fee_credited`), `medication_requests`, `meal_exceptions`, `kitchen_daily_reports` (`UNIQUE(class_id, report_date)`), `kitchen_meal_orders`, `pickup_authorizations`, `health_records` (`UNIQUE(student_id, term)`), `student_applications` | Tối ưu index trong `00026` & `00028` (`idx_absence_requests_student_status_dates`, `idx_attendance_records_date_student`). 16 bảng vận hành đã bật `supabase_realtime` (`00014`). |
| **Thực đơn** | `weekly_menus` (`week_number`, `day_of_week`, `meal_type`, `dish_name`, `allergens`, `image_url`), `menu_cycle_configs` (`id='default'`, `cycle_mode`, `week_5_fallback`), `menu_calendar_assignments` (`UNIQUE(year, month, week_of_month)`) | Migration `00009_weekly_menus`, `00015`, `00027`. |
| **Thông báo & Push** | `announcements` (`target_role`, `notification_channel`, `class_id`, `category`, `status`, `metadata`, `audio_url`, `voice_type`, `target_audience`, `school_id`), `announcement_reads`, `read_receipts`, `push_subscriptions`, `tts_pronunciations` | Migration `00013`, `00021`–`00026`. |
| **Văn bản (FR-01)** | `document_categories`, `school_documents` (`status`, `document_number`, `effective_date`, `expiration_date`, `visibility_scope`, `creation_mode`, `editor_content_html`, `generated_docx_path`, `drive_sync_status`), `document_number_counters`, `document_audit_logs` | Unique index không phân biệt hoa/thường cho `document_number` trên tập `APPROVED`; sinh số hiệu nguyên tử bằng `pg_advisory_xact_lock`. |

### 3.2. Phân quyền 2 Lớp (Layer-1 API + Layer-2 Postgres RLS)
Mọi API Route Handler bắt buộc kiểm tra Layer-1 bằng `requireActiveRole(request, allowedRoles)` (`src/lib/auth/sessionContext.ts`), kết hợp Layer-2 Postgres RLS dùng các hàm SQL chuẩn (`00013` & `00028`): `current_profile_id()`, `current_active_role()`, `is_admin_active()`, `is_teacher_for_class(p_class_id)`, `is_teacher_for_student(p_student_id)`, `is_parent_for_student(p_student_id)`.

- **`SUPER_ADMIN`:** Toàn quyền hệ thống, xem học sinh `is_non_regular`, duyệt/thu hồi/thay thế/xóa nháp văn bản, truy cập `/admin/settings/security` và `/admin/settings/email`.
- **`SCHOOL_ADMIN`:** Quản trị vận hành, soạn/trình duyệt văn bản (`DRAFT`/`SUBMITTED`), không duyệt văn bản chính thức, không xem `is_non_regular` (trừ khi bật cờ trong `system_settings`), không vào cài đặt bảo mật/email.
- **`STAFF`:** Chỉ vào `/admin/menu`, `/admin/health`, báo cáo bếp; bị chặn khỏi `/admin/documents` và quản trị tài khoản.
- **`TEACHER` (khóa chặt theo `class_id`):**
  - Bắt buộc qua `assertTeacherClassAccess` / `assertTeacherStudentAccess` và RLS `is_teacher_for_class` / `is_teacher_for_student` — **chỉ tin cậy `public.teacher_class_assignments`** (migration `00028` đã loại bỏ việc đọc rơi rớt từ `classes.main_teacher_id` hoặc `profiles.assigned_class_id`).
  - Tuyệt đối không thấy/sửa học sinh, điểm danh, đơn nghỉ, báo bếp của lớp khác; không gọi được `/api/parent/*` hoặc `/api/admin/*` khi `active_role = 'TEACHER'`.
- **`PARENT` (khóa chặt theo `linkedStudentIds`):**
  - Bắt buộc qua `assertParentStudentAccess` và RLS `is_parent_for_student` (`student_parents` / `student_guardians`).
  - Tuyệt đối không xem dữ liệu học sinh không liên kết, không gọi được `/api/teacher/*`, không thấy thông báo nội bộ (`target_role IN ('TEACHER', 'STAFF')`).

### 3.3. Quy tắc Định tuyến Web Push (Ai được nhận / Cấm nhận)
| Sự kiện | Kênh (`notification_channel`) | Người ĐƯỢC nhận | Người CẤM nhận |
| :--- | :--- | :--- | :--- |
| **Đơn xin nghỉ mới** (`POST /api/absences`) | `TEACHER` (`/teacher`) | Giáo viên được phân công đúng `class_id` của học sinh (từ `teacher_class_assignments`) + Admin giám sát | GV lớp khác, Phụ huynh khác |
| **Duyệt/Từ chối đơn nghỉ** (`PATCH /api/absences`) | `PARENT` (`/parent`) | Đúng phụ huynh nộp đơn (`submitted_by`) + Admin giám sát | Phụ huynh khác, GV lớp khác |
| **Kiểm thử chuông** (`POST /api/notifications`, `action='test'`) | `TEACHER` (`/admin`) | Chỉ `SUPER_ADMIN` / `SCHOOL_ADMIN` gửi trực tiếp (`dispatchDirectWebPush`) tới **duy nhất `PushSubscription` của thiết bị đang kiểm thử** | **CẤM TUYỆT ĐỐI** phát sóng thử nghiệm tới danh sách thiết bị người dùng thật |
| **Thông báo nhà trường / lớp** (`POST`/`PUT /api/announcements`, `status='PUBLISHED'`) | `TEACHER` hoặc `PARENT` | **Quy tắc đích bắt buộc tuân thủ khi bảo trì/nâng cấp:** Cô lập đúng theo `target_role` (`ALL`/`TEACHER`/`PARENT`) và `class_id` (nếu có) — PH chỉ nhận kênh `ALL`/`PARENT` thuộc toàn trường hoặc lớp con mình; GV chỉ nhận kênh `ALL`/`TEACHER` thuộc toàn trường hoặc lớp phụ trách | Không được gửi thông báo nội bộ `TEACHER`/`STAFF` sang thiết bị `PARENT`, không gửi thông báo riêng 1 lớp sang lớp khác |

> **Lưu ý rủi ro đang tồn tại trong code (cần biết để KHÔNG làm trầm trọng hơn và ưu tiên xử lý khi có task riêng):**
> 1. `src/lib/notifications/pushPayload.ts` (dòng 453–459 & 574–578): Khi gửi Push có `targetProfileIds` và gặp endpoint `410/404`, đoạn dọn dẹp đang ghi đè Cloud/Local store bằng mảng đã lọc — có nguy cơ mất subscription của người dùng khác nếu chạm vào luồng cleanup mà không dùng danh sách gốc chưa lọc. Ngoài ra file còn fallback `DEFAULT_VAPID_PRIVATE_KEY` và dùng bảng `profiles` (`push-sub-store@suongmai.local`) làm Cloud Store.
> 2. `src/app/api/announcements/route.ts` (dòng 1422 & 1657): Hiện đang gọi `dispatchContextPushNotification({ payload })` không truyền `targetProfileIds` (broadcast toàn bộ thiết bị).
> 3. `src/app/api/debug/env-check/route.ts` chưa có guard xác thực; `src/app/api/admin/auth/route.ts` (dòng 78–95) thiếu bước kiểm tra mật khẩu cho nhánh non-`sadmin`; `src/app/api/teacher/attendance/kitchen-report/route.ts` còn nhận `mock_time`/`mock_day_of_week` trên Production; `00025_create_read_receipts_table.sql` đang có policy `USING (true)` cho `authenticated`.

---

## 4. UI/UX & Mobile PWA Standards

### 4.1. Tiêu chuẩn Mobile-First PWA (`/teacher`, `/parent`)
- **Trạng thái mặc định khớp thực tế (UTC+7):** Mọi màn hình điểm danh, đơn nghỉ, thực đơn tuần/tháng (`MonthlyMenuView`, `MenuTodayCard`) phải mở mặc định đúng **ngày, tuần học và tháng thực tế theo `Asia/Ho_Chi_Minh`** (không dùng `new Date().toISOString().split('T')[0]` vì đó là UTC, gây lệch lùi 1 ngày từ 00:00–06:59 giờ Việt Nam — lưu ý bug đang có ở `ParentPortalView.tsx` dòng 105–106).
- **Tối ưu tốc độ tải lần đầu (iOS Safari & Android WebAPK):**
  - Hydrate nhanh từ cookie/cache sạch (`ActiveRoleContext`, `teacherClassCache`), tránh màn hình chờ chặn render khi reload.
  - Hạn chế phình to monolith (`TeacherPortalView.tsx` hiện ~2.676 dòng, `ParentPortalView.tsx` ~1.758 dòng); tính năng mới nên tách component gọn, lazy-load modal nặng.
- **Quy chuẩn Service Worker (`public/sw.js`):**
  - **Tuyệt đối không cache** `/`, `/login`, `/auth*`, `/api/auth*`, `supabase.co`, tham số OAuth `code`/`state` và toàn bộ Next.js RSC prefetch headers (`rsc`, `next-router-prefetch`, `_rsc`).
  - API vận hành nhạy cảm trạng thái (`/api/teacher/classes`, `/api/teacher/attendance`, `/api/teacher/attendance/kitchen-report`, `/api/absences`) dùng **Network-First**.
  - Lưu ý chống rò rỉ cache chéo vai trò trên các API đang dùng `staleWhileRevalidate` (`/api/announcements`, `/api/notifications`, `/api/daily-activities`, `/api/parent/*`) khi người dùng đổi vai trò `TEACHER <-> PARENT` hoặc đăng xuất.
  - Cẩn trọng khi bump `CACHE_NAME` trong `sw.js`: cơ chế `clients.claim()` + `client.navigate()` và `controllerchange -> reload()` trong `layout.tsx` sẽ tự tải lại PWA đang mở trên iOS/Android.

### 4.2. Ngôn ngữ Sư phạm & Tiêu chuẩn Giao diện Admin Web
- **100% Tiếng Việt sư phạm tự nhiên:** **Cấm tuyệt đối** hiển thị mã lỗi/thuật ngữ kỹ thuật (`FK violation`, `PGRST204`, `500 Internal Error`, `RLS error`, `Payload error`, `JWT expired`) trước mặt Hiệu trưởng, Giáo viên, Phụ huynh. Mọi thông báo phải nêu rõ trạng thái và hướng dẫn thao tác tiếp theo.
- **Chuẩn bảng Admin Web 1280px (`AGENTS.md` Mục 6, 8, 9):**
  - Tiêu đề cột `<th>` dùng 1–2 từ lõi IN HOA (`whitespace-nowrap`), không ghép bằng `&` hoặc `/`.
  - Cột `THAO TÁC` giới hạn tối đa **1 nút chính + 1 nút dropdown `⋮`** (~125px), không tràn khung ngang ở 1280px.
  - Không tách cấu hình phụ thành menu cấp 1 trên Sidebar (đặt dạng tab/modal nội bộ + redirect tuyến đường cũ).
  - **Zero Repetition & Single Entry Point:** Không lặp badge/từ khóa quá 2 lần; mỗi chức năng 1 nút mở, chỉ dùng icon `lucide-react` (không trộn emoji vào nút vector); nút hành động chính dùng màu đỏ thương hiệu Sương Mai (`bg-red-600 hover:bg-red-700 text-white`).

---

## 5. Production Development Rules & Mandatory Workflow

### 5.1. Quy trình 5 Bước Bắt Buộc (Mandatory Operating Workflow)
Mọi thay đổi trên hệ thống Production **bắt buộc** tuân thủ trình tự:
1. **Read-Only Audit:** Đọc trực tiếp mã nguồn liên quan, kiểm tra schema/migrations (`supabase/migrations/`) và đường dẫn thực tế trước khi đề xuất. Không suy đoán.
2. **Risk Assessment:** Đánh giá rõ ảnh hưởng tới 5 vai trò (`SUPER_ADMIN`, `SCHOOL_ADMIN`, `STAFF`, `TEACHER`, `PARENT`), lớp phụ trách (`class_id`), cache SW trên iOS/Android, và tương thích ngược dữ liệu.
3. **Confirm:** Trình bày phương án và danh sách tệp dự kiến sửa; chỉ thực thi khi người dùng xác nhận (đặc biệt bắt buộc với thay đổi Auth, RLS, Push, Migration DB).
4. **Atomic Execution:** Sửa gọn đúng phạm vi, không phát sinh sửa lan sang luồng đang ổn định; không hardcode secret, không dựa vào ghi đĩa cục bộ trên Vercel Serverless cho dữ liệu quan trọng.
5. **Cross-Role / Device QA & Build Gate:** Kiểm chứng đa vai trò (kể cả tài khoản kép `TEACHER + PARENT`), kiểm tra hiển thị Mobile PWA (375px) & Admin Desktop (1280px), và vượt qua cổng kiểm duyệt kỹ thuật bắt buộc:
   ```bash
   npx tsc --noEmit
   npm run build
   ```

### 5.2. Quy tắc Cấm & An toàn Migration / RLS
- **Cấm sửa Schema hoặc RLS khi chưa đánh giá tác động Migration:**
  - Mọi thay đổi bảng/cột/index/policy phải viết dưới dạng file migration mới tăng dần số thứ tự (`00029_...sql`) theo chuẩn **additive & idempotent** (`IF NOT EXISTS`, `CREATE OR REPLACE`).
  - Bắt buộc chuẩn bị truy vấn **Pre-Check (Read-Only)** trước khi siết RLS hoặc thay đổi constraint (tham khảo mẫu chuẩn tại `supabase/migrations/00028_strict_teacher_class_rls_and_absence_indexes.sql`).
  - Không dùng `DROP TABLE`, không xóa dữ liệu lịch sử điểm danh/sức khỏe/văn bản.
- **Tuyệt đối tránh phụ thuộc trạng thái `globalThis` / file đĩa làm nguồn lưu chính:** Trên Vercel Serverless, `globalThis` và filesystem không chia sẻ giữa các instance; luôn lưu bền vững xuống Supabase PostgreSQL / Storage.

### 5.3. Danh sách Luồng Non-Regression Bắt Buộc Bảo Toàn
Trước khi bàn giao bất kỳ thay đổi nào, phải đảm bảo không phá vỡ các luồng sau:
1. Đăng nhập Google OAuth PKCE (`/auth` → `/auth/callback`) bảo lưu `role` & `approval_status`, và SW bypass 100% OAuth + Next.js RSC prefetch.
2. Chuyển vai trò mượt mà `TEACHER <-> PARENT` qua `DualRoleShell` + `/api/auth/switch-role` + signed cookies.
3. Cô lập dữ liệu lớp nghiêm ngặt cho `TEACHER` theo `teacher_class_assignments` và cô lập theo con cho `PARENT` theo `student_parents`.
4. Luồng đơn xin nghỉ phép: mốc 08:30 GMT+7, GV được duyệt đơn của con mình trong lớp mình dạy, và đồng bộ không phá hủy `APPROVED` → `ABSENT_EXCUSED` vào `attendance_records`.
5. Khóa sổ báo bếp lúc 08:00 GMT+7 / cuối tuần và giới hạn cập nhật phát sinh tối đa 1 lần.
6. Thực đơn 4 tuần & chu kỳ tháng neo theo `Asia/Ho_Chi_Minh` + cảnh báo dị ứng trên PWA.
7. Văn bản hành chính (`/admin/documents`): 6 trạng thái SRS, xuất `.docx` chuẩn NĐ30, sao lưu Google Shared Drive bất biến và **Zero Mobile Visibility**.
