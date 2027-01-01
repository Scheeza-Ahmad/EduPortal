# CLAUDE.md — EduPortal Project Context

> Single source of truth for Claude (AI assistant) when helping with this
> codebase. Paste this at the start of every new Claude session.
> Update whenever a major decision is made or a phase is completed.

---

## Project Overview

**Name:** EduPortal (school management portal — demo)
**Team:** S26CS044 — University of Central Punjab, Lahore
**Developer:** Scheeza Ahmad (AI/ML Engineer, AWS Lead, Scrum Master)
**GitHub:** Scheeza-Ahmad
**Mode:** Demo for one school | Free tier only | End-to-end complete build
**Stage:** Feature build and all ten audit fix phases done (phases.txt).
Next: the first deploy (docs/DEPLOYMENT.md).

EduPortal is a full-stack school management portal covering:
authentication, role-based access, student profiles, timetable,
subjects, activities, submissions, grading, attendance, announcements,
leave requests, coordinator wing reports, school finance (fees, payments,
receipts) and smart automations — all on free tier hosting.

---

## Tech Stack (Free Tier Final)

| Layer        | Choice                                         | Free Limit         |
|--------------|------------------------------------------------|--------------------|
| Frontend     | Next.js 16 (App Router), React 19 + TypeScript | Vercel free        |
| Styling      | Tailwind CSS + shadcn/ui                       | —                  |
| Backend      | Node.js + Express + TypeScript, inside the web app (`pages/api`) | Vercel free |
| ORM          | Prisma                                         | —                  |
| Database     | PostgreSQL via Supabase                        | 500MB free         |
| Auth         | JWT + bcrypt (rounds=12) + refresh tokens      | —                  |
| File Upload  | Cloudinary (NOT AWS S3)                        | 25GB free          |
| Email        | Resend                                         | 3,000/month free   |
| PDF          | @react-pdf/renderer                            | —                  |
| Cron Jobs    | Supabase pg_cron → `POST /api/jobs/run` hourly; node-cron in dev | —    |
| Hosting FE   | Vercel                                         | Free               |
| Hosting BE   | Vercel, same project and address as the website | Free              |
| DB Hosting   | Supabase                                       | Free               |
| CI/CD        | GitHub Actions                                 | Free               |

---

## Security Stack (Applied from Phase 1 — never skip)

| Library              | Purpose                                          |
|----------------------|--------------------------------------------------|
| Helmet.js            | Secure HTTP headers (XSS, clickjacking, MIME)    |
| express-rate-limit   | 5 wrong logins / account; 1000 requests / user / 15 min |
| bcrypt (rounds=12)   | Password hashing (native `bcrypt`, not bcryptjs) |
| JWT httpOnly cookie  | Refresh token — XSS-safe storage                |
| JWT memory storage   | Access token — never in localStorage             |
| Zod                  | Input validation on every API endpoint           |
| CORS whitelist       | Only FRONTEND_URL allowed                        |
| Soft delete          | isActive=false, never hard delete                |
| Audit log            | Every admin/super action auto-recorded           |
| RBAC middleware      | Every route protected by role check              |

---

## Roles

| Role         | Scope              | Key Responsibility                                   |
|--------------|--------------------|------------------------------------------------------|
| super_admin  | Platform-wide      | Schools, branding, features, audit, backups          |
| school_admin | One school         | Students, teachers, classes, timetable, reports      |
| coordinator  | One wing (junior/senior) | Oversees teachers, reviews monthly reports, wing report |
| teacher      | Assigned subjects  | Activities, grading, attendance, monthly report      |
| finance      | One school         | Fee setup, student fees, payments, receipts, reports |
| student      | Own data only      | View, submit, track progress, fees, leave requests   |
| parent       | — (not built)      | Enum value kept in the DB only; no portal or routes  |

Super admin account is SEEDED — never self-registerable.
All other accounts created by the role above them (school admin creates
teachers, students, coordinators and finance users).
A coordinator is a teacher with `isCoordinator` + `coordinatorWing` set.

Per-school features are switched on/off by the super admin
(`School` feature flags, checked by `requireFeature` on the API and
`hasFeature` on the web): featureAttendance, featureTimetable,
featureAnnouncements, featureReportCards, featureBadges, featureCalendar,
featureLeaveRequests, featureMonthlyReports, featureCoordinator,
featureFinance, featureConsentForms, featureAiInsights, featureSms,
featureUrdu.

---

## Prisma Schema (models — high level)

Source of truth: `apps/api/prisma/schema.prisma`. Every change needs a
migration (`npm run prisma:migrate`), made on a local database; never
`db push` on Supabase. `20261231000000_baseline` creates everything up to
Fix Phase 10; Supabase was made with `db push`, so there the baseline was
marked as applied once (1 Jan 2027).

- **Auth & users:** User (role, schoolId, isActive, noEmail,
  mustChangePassword), RefreshToken (rotatedAt for reuse detection),
  PasswordResetToken (attempts, max 5), AuditLog, Notification, Counter
- **School:** School (feature flags, branding), SchoolSettings,
  AcademicDate
- **Academics:** Class, Subject, ClassSubjectTemplate, TeacherSubject,
  TeacherProfile, StudentProfile, ParentProfile (unused), TimetableSlot
- **Work & results:** Activity, Submission, Grade, Attendance, Badge
- **Communication:** Announcement, LeaveRequest (student), TeacherLeave,
  ConsentForm, ConsentResponse
- **Coordinator:** MonthlyReport (teacher → coordinator), WingReport
  (coordinator → admin)
- **Finance:** FeeStructure, StudentFee, FeePayment (idempotencyKey),
  DiscountPolicy, LateFeeRule, ReceiptCounter, FinanceReport

Enums: Role, ActivityType, AttendanceStatus, BadgeType, LeaveStatus, Wing,
FeeStatus, ReportStatus.

Money fields are `Decimal @db.Decimal(12, 2)` — never Float.

---

## Build Order

Feature build (Phases 0–7 in phases.txt) is done for super admin, school
admin, coordinator, teacher, finance and student. The parent portal was
dropped.

The audit fix phases in phases.txt, one at a time, each tested before the
next:

- [x] Fix Phases 1–6 — auth, data integrity, money, sessions, backups/uploads, frontend bugs
- [x] Seven bugs from the full test, then the small bugs (see phases.txt)
- [x] Fix Phase 7 — design foundation
- [x] Fix Phase 8 — page redesign
- [x] Fix Phase 9 — transitions
- [x] Fix Phase 10 — tests, CI, migration baseline, docs, library upgrades

---

## Folder Structure

```
eduportal/
├── apps/
│   ├── web/                        # Next.js frontend
│   │   ├── app/
│   │   │   ├── (auth)/             # /login (one step, no role picker), /change-password
│   │   │   ├── super-admin/        # dashboard, schools, audit, backup
│   │   │   ├── admin/              # school admin portal
│   │   │   ├── coordinator/        # coordinator portal
│   │   │   ├── teacher/            # teacher portal
│   │   │   ├── finance/            # finance portal (setup wizard first)
│   │   │   └── student/            # student portal
│   │   ├── components/             # Shared UI (shadcn/ui in components/ui), app-shell.tsx
│   │   └── lib/                    # api client, store, Branding/Features contexts, dates
│   └── api/                        # Express backend
│       ├── src/
│       │   ├── routes/             # auth, super, admin, coordinator, teacher, finance, student, upload
│       │   ├── controllers/        # Business logic per route
│       │   ├── middleware/         # auth.ts, rbac.ts, featureCheck.ts, errorHandler.ts
│       │   ├── jobs/               # Cron + on-event job files
│       │   └── utils/              # audit, mailer, emailTemplate, money, time, backup, uploadPolicy...
│       ├── scripts/restore-backup.ts
│       ├── tests/                  # Jest + Supertest; support/ has the test school
│       └── prisma/
│           ├── schema.prisma
│           ├── migrations/
│           └── seed.ts             # Seeds super admin account
│   └── e2e/                        # Playwright: every page per role + main journeys
├── docs/DEPLOYMENT.md
├── .env.example
├── phases.txt
└── CLAUDE.md                       # This file
```

---

## API Response Format

Every endpoint returns:
```json
{ "success": true, "data": {} }
{ "success": false, "error": "message here" }
```

---

## API Routes

Full list: `apps/api/src/routes/*.ts`. Main groups:

```
/api/auth         login, logout, refresh, forgot-password, reset-password, change-password
/api/super        stats, analytics, users, schools (+ admin, branding, features),
                  audit-logs, backup, backup/download, impersonate/:userId
/api/admin        dashboard, stats, students (+ bulk-import, bulk-import-names),
                  teachers (+ subjects, coordinator), coordinators, classes,
                  class-subjects, subjects, timetable (+ check-conflict, auto-generate),
                  announcements, report-cards, calendar, finance/users,
                  wing-reports, leave-requests, staff-leaves, consent-forms,
                  at-risk-students, search, school-settings
/api/coordinator  dashboard, teachers, reports, students, announcements,
                  wing-report, teacher-leaves
/api/teacher      dashboard, subjects, classes, activities, submissions, attendance,
                  timetable, announcements, leave-requests, leave, monthly-report,
                  class-fees, fee-defaulters
/api/finance      school-info, setup (settings, late-fee-rule), discount-policies,
                  fee-structure, student-fees, payments (+ /:studentFeeId/quote; Idempotency-Key header),
                  stats, reports
/api/student      dashboard, subjects, activities, submit, submissions, grades,
                  grade-card, attendance, timetable, badges, fees,
                  leave-request(s), ai-insights
/api/notifications  any signed-in role, own only: list, unread-count, :id/read, read-all
/api/upload       POST — file checked by extension, MIME and magic bytes
/api/jobs/run     POST — hourly, by the database, with CRON_SECRET
```

---

## Auth Flow

```
1. POST /api/auth/login
   → validate with Zod
   → check rate limits (5 wrong tries / account / 15min, 100 / IP / 15min)
   → bcrypt.compare(password, hash)
   → generate accessToken (15min, JWT, signed with ACCESS_SECRET)
   → generate refreshToken (7d, JWT, signed with REFRESH_SECRET)
   → set refreshToken as httpOnly + Secure + SameSite=Strict cookie
   → return { success: true, data: { accessToken, user: { id, name, role } } }

2. Every protected request:
   → Authorization: Bearer <accessToken>
   → verifyToken middleware decodes → sets req.user; 401 if the user or
     school is inactive or the role changed (utils/accountStatus.ts, 30s
     memory — code that changes an account calls forgetAccount)
   → requireRole middleware checks req.user.role

3. Token expired (401):
   → frontend calls POST /api/auth/refresh
   → server reads httpOnly cookie, verifies refreshToken
   → rotates it: old token marked revoked + rotatedAt, new pair issued
   → same token again within 30s = another tab → also gets a session
   → reused after the 30s grace = theft → all sessions revoked
```

Reset and account-setup codes live in PasswordResetToken (max 5 wrong
tries). New accounts get a 7-day setup code by email — no password is
ever emailed. Accounts with `noEmail` (bulk import by name) get no email.

---

## RBAC Middleware

```typescript
// middleware/rbac.ts
export const requireRole = (...roles: Role[]) =>
  (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ success: false, error: 'Forbidden' });
    }
    next();
  };

// Route usage:
router.get('/schools', requireRole('super_admin'), getSchools);
router.get('/students', requireRole('school_admin'), getStudents);
router.post('/activities', requireRole('teacher'), createActivity);
```

---

## Automation Jobs (all in apps/api/src/jobs/)

Cron schedules are in PKT (`schedulePkt` in jobs/schedule.ts). Scheduled
jobs are listed in jobs/registry.ts.

| File                        | Schedule (PKT)        | What it does                                   |
|-----------------------------|-----------------------|------------------------------------------------|
| weeklyBackup.ts             | Sun 00:00             | All tables → gzipped JSON → private Cloudinary |
| monthlyReport.ts            | 1st 08:00             | Platform health report → super admin email     |
| storageWarning.ts           | Daily 09:00           | Alert if Cloudinary > 80%                      |
| systemHealthCheck.ts        | Every 6 hours         | DB / service checks → super admin              |
| schoolHealthScore.ts        | Sun 09:00             | Per-school health score                        |
| weeklyPlatformSummary.ts    | Mon 08:00             | Platform summary → super admin                 |
| inactiveSchoolAlert.ts      | 15th 09:00            | Inactive schools → super admin                 |
| inactiveTeacherAlert.ts     | Sun 10:00             | Inactive teachers → school admin               |
| attendanceReminder.ts       | Daily 15:00           | Attendance not marked → class teacher          |
| dueDateLock.ts              | Hourly                | Close submissions after due date               |
| dueDateReminder.ts          | Hourly                | 24hr + 2hr reminders → student email           |
| ungradedReminder.ts         | Daily 10:00           | Ungraded 3+ days → teacher                     |
| performanceSnapshot.ts      | Fri 17:00             | Class averages → teacher email                 |
| weeklyDigest.ts             | Mon 08:00             | Progress summary → student email               |
| reportSubmissionReminder.ts | 25th 09:00            | Monthly report due → teachers                  |
| coordinatorWeeklyAlert.ts   | Sun 10:00             | Wing summary → coordinator                     |
| wingPerformanceEmail.ts     | 1st 09:00             | Monthly wing performance → coordinators        |
| suspiciousLogin.ts          | On event              | Repeated failed logins → super admin email     |
| absenceStreak.ts            | On attendance mark    | 3-day absence → alert teacher                  |
| badgeAward.ts               | On event              | Milestone hit → badge auto-awarded             |
| welcomeEmail.ts             | On account create     | Welcome + 7-day setup code                     |

---

## Key Conventions

- Dates: stored UTC, displayed PKT (UTC+5). Helpers: api `utils/time.ts`,
  web `lib/dates.ts` (never use the browser's local time for "today", never
  `toLocaleDateString`). Shown as "3 Jan 2027" (`dayLabel` / `formatDay`) and
  "January 2027" (`monthLabel` / `formatMonth`), never "2027-01"
- Money: Decimal(12,2) in the DB, all arithmetic in paisa via
  `utils/money.ts`; Decimals are sent to the web as numbers
- Late fine / overdue: never read from the row for an unpaid fee — always
  through `utils/fees.ts`, which works them out from today's date
- Months: "YYYY-MM" checked with `monthKey` (api `utils/time.ts`)
- Attendance rates: present, late and half day count (`utils/attendance.ts`)
- Portal layouts: always `components/app-shell.tsx` (sidebar, header, mobile
  menu, session guard); a layout only passes its nav items
- Colours: only the tokens in `globals.css` (`bg-success-soft`,
  `text-primary-ink`...), never raw Tailwind colours like `bg-red-500`.
  Classes added at run time go outside `@layer`, or Tailwind drops them
- Branding reaches the page through `--brand-*` variables
  (`lib/BrandingContext.tsx`, `lib/color.ts`); fonts are in `app/fonts`
- Forms: every field has a `<Label htmlFor>` or an `aria-label`
- Pages must fit 375px: wide tables scroll inside their own box
- Charts: use `components/recharts.tsx`; never wrap single recharts pieces.
  Colours and axes from `lib/chartTheme.ts`; parts of a whole = `BreakdownBar`,
  not a donut
- Page states (`components/shared`): `Loading` / `LoadingDashboard` skeletons
  (never "Loading..." text), `EmptyState` with a hint, `ErrorState` with retry
- Dashboards start with a `TodayPanel`: today's most useful thing (its title
  is the page's h1)
- Tests: `npm test` (API) and `npm run test:e2e` (browser) start their own
  temporary PostgreSQL; never point them at `apps/api/.env`. A new route is
  role-tested by itself (`access.test.ts` reads the routers). `src/app.ts` is
  the API without port and jobs, `src/index.ts` starts it
- One React version in the whole repo: only the web app depends on React
- Zod 4: `z.record(z.enum(...))` wants every key; use `z.partialRecord`
- Motion: nothing slower than 250ms, and nothing at all under
  prefers-reduced-motion (`prefersReducedMotion()` for motion made in JS).
  Page change = `template.tsx` in each portal; rows in `TableBody` and cards in
  `MotionList` animate by themselves; settings forms save with `SaveButton`
- After a change, reload a list quietly (`await load(true)`), so it updates in
  place instead of turning into a skeleton
- No emoji in the UI or in emails: lucide icons
- Emails: every value put into HTML goes through `escapeHtml` /
  the `emailTemplate.ts` helpers
- Branding: cached per school in localStorage (`school_branding:<schoolId>`);
  the login page keeps the default colours, but shows the name, logo and
  message of the school that signed in last on that browser. The accent
  colour is the stripe down the side (`--spine`)
- Serverless: the API runs as several copies with no clock. Counts that matter go
  in the `Counter` table (`utils/counters.ts`), work after the answer goes through
  `inBackground()`, a new job goes through `schedulePkt` and starts on the hour
- API address in the web app: only `lib/api-url.ts`; live it is the site's own
- Files: uploaded to Cloudinary (4 MB at most, Vercel's limit), only URL stored in DB
- Deletes: always soft (isActive = false), never hard delete
- Pagination: all list endpoints support ?page=1&limit=20
- Passwords: never returned in any API response
- Errors: English messages (Urdu translation added in Phase 6)
- School isolation: every query filtered by schoolId from req.user

---

## Environment Variables

See `.env.example` for the full list with notes.

```bash
DATABASE_URL=                 # Supabase pooler (6543); CLI / db push uses 5432
JWT_ACCESS_SECRET=  JWT_REFRESH_SECRET=  JWT_ACCESS_EXPIRES=15m  JWT_REFRESH_EXPIRES=7d
CLOUDINARY_CLOUD_NAME=  CLOUDINARY_API_KEY=  CLOUDINARY_API_SECRET=
RESEND_API_KEY=  EMAIL_FROM=
NODE_ENV=  PORT=4000  FRONTEND_URL=http://localhost:3000
TRUST_PROXY=  COOKIE_SAMESITE=  CRON_SECRET=  MIGRATE_DATABASE_URL=   # production only
SUPER_ADMIN_EMAIL=  SUPER_ADMIN_PASSWORD=
NEXT_PUBLIC_API_URL=                    # only for an API on another address
```

---

## Current Status

- [x] All portals built (super admin, school admin, coordinator, teacher,
      finance, student)
- [x] Full audit done; fixes running in phases (phases.txt)
- [x] Fix Phases 1–6 merged to main
- [x] Seven bugs from the full test fixed, and the small bugs after them
- [x] Fix Phase 7 — design foundation: tokens, shared shell, fonts, a11y, phones
- [x] Fix Phase 8 — page redesign: login, dashboards, charts, icons, dates
- [x] Fix Phase 9 — transitions & motion
- [x] Fix Phase 10 — tests, CI, migration baseline, docs, library upgrades
- [x] On Supabase: migration baseline marked as applied (1 Jan 2027)
- [ ] First deploy to Vercel (docs/DEPLOYMENT.md)

---

## Decisions Made (do not revisit)

- File storage: Cloudinary (not AWS S3) — free 25GB
- Email: Resend (not Nodemailer) — cleaner API, free tier
- DB hosting: Supabase (not local) — free PostgreSQL
- Backend hosting: Vercel, inside the website (changed Jan 2027; before: Railway).
  Tried and dropped: Supabase Edge Functions (2s CPU limit)
- School inactivity alert: deliberately excluded
- Demo mode: one school only — no multi-school billing UI needed

---

*This is the handoff document. Paste at the start of every Claude session.*
