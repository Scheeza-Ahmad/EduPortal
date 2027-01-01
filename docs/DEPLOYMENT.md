# Deployment checklist

Website on Vercel, API on Railway, database on Supabase. Do the steps in this
order: each one needs a value from the step before.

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

## 2. API (Railway)

| Setting | Value |
|---|---|
| Root directory | the repository root (it is one npm workspace) |
| Build command | `npm run build:api` |
| Pre-deploy command | `sh -c 'DATABASE_URL="$MIGRATE_DATABASE_URL" npm run prisma:deploy --workspace=api'` |
| Start command | `npm run start --workspace=api` |
| Health check path | `/health` |
| Replicas | 1, and no sleeping: the cron jobs run inside the server |

Variables:

| Name | Value |
|---|---|
| `NODE_ENV` | `production` |
| `DATABASE_URL` | Supabase, port 6543 |
| `MIGRATE_DATABASE_URL` | Supabase, port 5432 |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | two different long random values: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `JWT_ACCESS_EXPIRES`, `JWT_REFRESH_EXPIRES` | `15m`, `7d` |
| `FRONTEND_URL` | the website's address, `https://`, no `/` at the end. Every other origin is refused |
| `TRUST_PROXY` | `1`. Without it all users share one rate limit |
| `COOKIE_SAMESITE` | empty while the website and API are on different domains. `strict` once they share one (`app.school.pk`, `api.school.pk`) |
| `CLOUDINARY_*` | from the Cloudinary dashboard (uploads and backups) |
| `RESEND_API_KEY`, `EMAIL_FROM` | from Resend. Until your domain is verified there, email only reaches your own address |

`PORT` is set by Railway. The cron jobs use Pakistan time by themselves, so
the server's time zone does not matter.

## 3. Website (Vercel)

| Setting | Value |
|---|---|
| Root directory | `apps/web` |
| Framework | Next.js (build and install commands: leave the defaults) |
| Node.js version | 22 |
| `NEXT_PUBLIC_API_URL` | the API's address, `https://`, no `/` at the end |

`NEXT_PUBLIC_API_URL` is built into the site: after changing it, redeploy.
Then check that `FRONTEND_URL` on Railway is exactly this site's address.

## 4. GitHub

- Secret `DATABASE_URL` (port 6543) under **Settings > Secrets and variables >
  Actions**, for the *Keep database awake* workflow. Run it once by hand.
- Optional: under **Settings > Branches**, let `main` accept only changes whose
  CI checks have passed.

## 5. After the first deploy

- [ ] `https://<api>/health` answers `{"success":true,...}`
- [ ] Sign in, then reload the page: still signed in (the cookie works across
      the two sites)
- [ ] Each role signs in and lands in its own portal
- [ ] Upload a school logo (Cloudinary)
- [ ] "Forgot password?" sends an email (Resend)
- [ ] Super admin > Backup > **Back up now** says it is saved
- [ ] Change the seeded super admin password

**Safari and iPhones** block cookies from another site. While the website and
API are on `vercel.app` and `railway.app`, those users have to sign in again
after every reload. One shared domain (step 2, `COOKIE_SAMESITE`) fixes it.

## Changing the database later

1. Edit `apps/api/prisma/schema.prisma`.
2. With `DATABASE_URL` pointing at a **local** database, run
   `npm run prisma:migrate --workspace=api -- --name what_changed`. It writes a
   new folder in `prisma/migrations`: commit it.
3. Push. CI checks that the migrations match the schema, and Railway applies
   them before the new version starts.

No more `prisma db push` on the real database: it changes tables without
leaving a migration behind.
