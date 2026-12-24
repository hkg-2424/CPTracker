# Practice Log

A personal competitive programming tracker. Start with one Easy, three Medium, and one Hard problem each day. A Medium swap keeps its slot. A Hard exchange takes three more Medium solves, increasing the quota to seven. After the quota is complete, Extra Practice is unlimited.

## Architecture

- Next.js App Router and TypeScript serve the responsive web app. The browser uses Supabase JS for email/password authentication and the Data API.
- Supabase PostgreSQL stores problem metadata, global progress, daily sessions, assignment snapshots, attempt history, extra practice, and revisits in separate tables. Owner-only RLS protects reads. The database grants authenticated clients mutation access through dedicated RPC functions.
- The database locks mutations per account, enforces one session per date and one assignment per problem per session, and keeps historical replacements linked. A required slot counts when its active assignment is solved. Extra Practice records its own activity.
- Allocation prioritizes never-assigned problems, then the least recently assigned. Topics break ties where possible. A stable ordering and saved assignments make the daily set repeatable. Missing inventory leaves open slots, which can be filled after an import.

## Local setup

You need Node.js 22+, npm, and either a Supabase Free project or the local Supabase CLI stack. Docker or another compatible container runtime is required for the local Supabase stack. You can run the automated SQL and browser tests without Docker or hosted credentials.

1. Run `npm ci`.
2. For hosted Supabase, create a project. Install the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started) and run the commands below from this folder. Run `supabase init` once to generate the CLI configuration alongside the checked-in migrations.

   ```sh
   supabase init
   supabase login
   supabase link --project-ref YOUR_PROJECT_REF
   supabase db push --dry-run
   supabase db push
   ```

   Follow the same migration order on each environment. The [Supabase migration guide](https://supabase.com/docs/guides/deployment/database-migrations) covers remote migration history and updates.

   For the local stack, run `supabase init`, then `supabase start`. The stack applies the migrations on first startup. Get the local API URL and publishable key from `supabase status`. For later migrations use `supabase migration up --local`. The local stack includes an email inbox for testing. [Local Supabase setup](https://supabase.com/docs/guides/local-development/cli/getting-started)

3. Copy [.env.example](.env.example) to `.env.local`. Use the API URL and publishable key from the project's **Connect** dialog. The tracker requires two public build variables. [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys)

   ```dotenv
   NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_REPLACE_ME
   ```

4. Enable the email and password provider in **Authentication → Providers**. In **URL Configuration**, allow the exact app URL `http://localhost:3000/`. Set Site URL to that address for local-only development and to the production Vercel URL after deployment. The app uses the default Supabase verification and password recovery links. [Supabase redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)
5. Run `npm run dev` and open [localhost:3000](http://localhost:3000). Sign up, confirm your account if enabled, and sign in. On hosted Supabase the default email service is restricted to project team addresses and has sending limits. For a personal tracker you can use the address on your Supabase team. You can also create and confirm the account in **Authentication → Users**. For self-service confirmations and recovery sent to other addresses, configure an SMTP provider, which can be a free one. [Supabase email delivery](https://supabase.com/docs/guides/auth/auth-smtp)

## Import the master sheet

For the supplied workbook, open **Problem Library** and select **Use shared workbook**. Every linked account uses the same catalog of 2,697 questions. Linking fills open slots in today's set and keeps existing assignments. Private problems, metadata edits, notes, and history stay with the account. Matching imports can reuse shared metadata and retain their original IDs.

The shared catalog uses permanent slots. Each account packs 16 questions per 32-bit word, with one bit for solved and one for an active revisit. The original 2,697 entries fit in 169 words. The tracker records revisit dates, attempts, and historical assignments separately. Only questions used by an account need a personal reference. New workbook entries should be appended in a later migration without renumbering old slots.

To use your own spreadsheet or add questions beyond the shared workbook, use **Import Problems**.

1. Open **Import Problems** and select `Master_CP_DSA_Sheet.xlsx` or drop it onto the upload area. You can also try the [sample CSV](public/sample-master-problems.csv), which contains real problem rows from the supplied workbook. The app also provides a [blank CSV template](public/problem-template.csv).
2. Inspect the preview, choose the worksheets you want, and review invalid or duplicate rows. Use full problem URLs in URL cells. Excel `HYPERLINK` formulas with literal HTTP(S) targets are also supported. Unrated entries, malformed links, and summary sheets appear in the preview or worksheet messages.
3. Difficulty labels accept Easy/E, Medium/M, and Hard/H. The optional numeric mapping uses Easy up to 1200 and Medium up to 1800 for Codeforces, Easy below 800 and Medium below 1600 for AtCoder, and Easy below 1200 and Medium below 1800 for CodeChef. Higher ratings within the supported platform ranges map to Hard. The preview displays these classifications before import.
4. The first valid row for an identity wins within an upload. A matching platform and problem ID or canonical URL identifies entries already in your library. Updated spreadsheet metadata merges into imported entries, with manual edits taking precedence. Imports preserve notes you wrote in the tracker, archive state, and solve and revisit history.
5. Import the valid rows, then select **Fill open slots** on Today if you already opened that day's session. Correct any invalid rows in the source and reimport when ready. Very large imports write in retryable batches.

## Progress and backups

Use **Mark solved** on the daily card to fulfill its slot. Changes from the library or backlog update global status. Completing a revisit adds a review record with its own date and notes. Use **Log solve details** when you want to record time, method, or a takeaway.

**Settings → Export and recovery** offers a metadata CSV and a full JSON backup. To recover a JSON backup, sign into an empty tracker account, choose the file, and confirm the restore. The restore runs in a single transaction, remaps internal IDs to the destination account, and preserves relationships. It rejects recovery over existing library entries or practice history. Topic Practice progress is included. Calendar completion rate uses recorded sessions as its denominator. The calendar also shows missed days with no session between your first session and today.

## Topic Practice

**Topic Practice** has **54 questions** across four tracks. The seeded catalog links to the original problem pages. Difficulty labels describe the progression within each track. [CSES Problem Set](https://cses.fi/problemset/) · [USACO Guide](https://usaco.guide/)

| Track | Questions | Workbook | CSES | USACO Guide |
| --- | ---: | ---: | ---: | ---: |
| Binary Search | 18 | 10 | 4 | 4 |
| Graphs | 12 | 6 | 4 | 2 |
| Dynamic Programming | 12 | 6 | 4 | 2 |
| Trees | 12 | 6 | 4 | 2 |

Select a track and use **Continue** to jump to its first unfinished question in section order. Record an attempt or a solve in that track. Each final problem unlocks after you solve the rest of its track, and its topic cues are hidden on the challenge card. Track progress is private to your account and uses its own records. Apply the pending Topic Practice migrations with `supabase db push` before launching this version on an existing Supabase project.

## Verification

```sh
npm run lint
npm run typecheck
npm test
npx playwright install chromium
npm run test:e2e
npm run build
```

- `npm test` runs the live migration SQL in embedded PostgreSQL using Supabase-style roles and covers allocation, replacements, shortages, extras, rollover, authorization, repeat imports, recovery, and revisits. It also parses the supplied workbook and checks CSV validation.
- Playwright exercises the UI on desktop and mobile with a local Auth/Data API fixture backed by the same migration SQL. Ports 3210 and 3211 must be available. Set `TRACKER_TEST_CHROMIUM` to reuse an existing compatible Chromium executable.
- For separate-connection concurrency checks, run `npm run test:concurrency` with a disposable local PostgreSQL instance and `psql` on PATH. The test creates and drops its own database. Set `TRACKER_TEST_DB_PORT` and `TRACKER_TEST_DB_USER` as needed. The user needs local permission to create a database and the test roles.
- For a hosted smoke test, verify signup or sign-in, a password-reset email, one small import, a solve, and a reload using your actual Supabase project. The local browser tests use fixture authentication.

## Deploy on Vercel Hobby

1. Create a private repository under your personal GitHub account and push this workspace to its main branch. Include the migration files and lockfile. Keep `.env.local` and credentials out of Git.
2. Apply the migrations to your Supabase Free project. Open Vercel, choose **Add New → Project**, and import your repository. Set framework to Next.js, keep the root directory at the repository root, and select Node.js 22 if needed. [Vercel Git deployments](https://vercel.com/docs/git)
3. Add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` to the Production environment before the first build. Configure Preview only when you want previews to reach a configured Supabase environment. [Vercel environment variables](https://vercel.com/docs/environment-variables)
4. Deploy, then enter the actual Vercel production origin under Supabase **Authentication → URL Configuration**. Set it as Site URL and allow its root as an authentication redirect. Open the deployed URL and run the hosted smoke test.
5. Push app updates to the connected production branch to trigger a deployment. When an update includes a database migration, apply it through `supabase db push` before deploying code that depends on it.

The app uses no paid APIs. Problem links and spreadsheet content come from your library. Authentication and practice data need network access to Supabase.
