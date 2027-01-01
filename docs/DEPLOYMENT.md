# Deployment checklist

The website **and** the API run on Vercel, as one project on one address. The
database is on Supabase, which also starts the hourly jobs. Do the steps in this
order.

## 1. Database (Supabase)

1. If the project is paused, open it on supabase.com and press
   **Resume project**.
2. Copy both connection strings from **Connect**:
   - **Transaction pooler**, port `6543`, with `?pgbouncer=true` at the end:
     what the running API uses (`DATABASE_URL`).
   - **Session pooler**, port `5432`: only for migrations. They hang or fail
     on port 6543.
3. Prepare the tables from `apps/api`, with `DATABASE_URL` set to the
   **5432** address:

   | The database is | Run |
   |---|---|
   | new and empty | `npx prisma migrate deploy`, then `npm run seed` |
   | the existing one, made with `db push` | see below, once |

**The existing database, once** (done on 1 Jan 2027, skip it). Its tables are already there, so the
baseline migration must be marked as done and not run:

```bash
# Must say "No difference detected". If not, stop: the tables differ from the schema.
npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --exit-code
npx prisma migrate resolve --applied 20261231000000_baseline
npx prisma migrate status   # "Database schema is up to date!"
```

This only writes one line in Prisma's own `_prisma_migrations` table. Never
run `migrate deploy` on this database before it: the deploy would fail,
because the tables exist.

## 2. Website and API (Vercel)

The Express API (`apps/api`) is compiled first and then served by
`apps/web/pages/api/[...path].js`, under `/api`. `apps/web/vercel.json` sets the
build command and the region (Tokyo, next to the database).

| Setting | Value |
|---|---|
| Root directory | `apps/web`, with "Include files outside the root directory" on |
| Node.js version | 22 or later |
| Build, install, output | leave the defaults |

Every production build first applies new migrations to the real database
(`npm run migrate:vercel`). Preview builds don't touch it.

Variables, for **Production**:

| Name | Value |
|---|---|
| `DATABASE_URL` | Supabase, port 6543, with `pgbouncer=true&connection_limit=5` |
| `MIGRATE_DATABASE_URL` | Supabase, port 5432 |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `CRON_SECRET` | three different long random values: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `JWT_ACCESS_EXPIRES`, `JWT_REFRESH_EXPIRES` | `15m`, `7d` |
| `FRONTEND_URL` | the site's own address, `https://`, no `/` at the end. Every other origin is refused |
| `TRUST_PROXY` | `1`. Without it all users share one rate limit |
| `CLOUDINARY_*` | from the Cloudinary dashboard (uploads and backups) |
| `RESEND_API_KEY`, `EMAIL_FROM` | from Resend. Until your domain is verified there, email only reaches your own address |

Don't set `NEXT_PUBLIC_API_URL`: without it the site uses its own address.

What is different from a server that is always on:

- Several copies of the API can run at once, so counts that protect an account
  (wrong sign-ins) are in the `Counter` table and not in memory. Only the
  general limit of 1000 requests per user is counted per copy.
- A switched-off account can keep working for up to 30 seconds on another copy.
- Work after the answer needs `inBackground()` (`utils/background.ts`).
- A request can be 4.5 MB at most, so an uploaded file can be 4 MB.

## 3. Hourly jobs (Supabase)

Nothing on Vercel is always on, so the database calls the site every hour and
the site runs the jobs that are due. Once, from `apps/api`, with
`MIGRATE_DATABASE_URL` and `CRON_SECRET` set to the values from step 2:

```bash
npx ts-node scripts/schedule-jobs.ts https://<site>
```

To see the last calls: `select * from net._http_response order by created desc limit 5;`
(202 = started). Run the script again after changing the address or the secret.

## 4. GitHub

- Secret `DATABASE_URL` (port 6543) under **Settings > Secrets and variables >
  Actions**, for the *Keep database awake* workflow. Run it once by hand.
- Optional: under **Settings > Branches**, let `main` accept only changes whose
  CI checks have passed.

## 5. After the first deploy

- [ ] `https://<site>/api/health` answers `{"success":true,...}`
- [ ] Sign in, then reload the page: still signed in
- [ ] Each role signs in and lands in its own portal
- [ ] Upload a school logo (Cloudinary)
- [ ] "Forgot password?" sends an email (Resend)
- [ ] Super admin > Backup > **Back up now** says it is saved
- [ ] Change the seeded super admin password

## Changing the database later

1. Edit `apps/api/prisma/schema.prisma`.
2. With `DATABASE_URL` pointing at a **local** database, run
   `npm run prisma:migrate --workspace=api -- --name what_changed`. It writes a
   new folder in `prisma/migrations`: commit it.
3. Push. CI checks that the migrations match the schema, and the production build
   applies them before the new version goes live.

No more `prisma db push` on the real database: it changes tables without
leaving a migration behind.
