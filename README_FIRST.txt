UNITRACE — FULL SPRINT 2 UPDATE OVERLAY

Target repository:
https://github.com/krishan252/Campus-Lost-and-Found-System

Target base inspected:
main @ 476bbbf7038998ab7db4378205ac02d89a7390d3

IMPORTANT: This is a source overlay ZIP for your existing repository, not a replacement for the full repository. It contains every file added or modified for the Sprint 2 claim workflow. It intentionally does not contain .git, .env, node_modules, uploads, or your database.

1. BACK UP YOUR PROJECT AND DATABASE

- Commit or stash any unfinished work.
- Back up your local PostgreSQL database.
- Confirm the current branch is feature/sprint2-claims-workflow.
- Stop the frontend/backend dev servers and Prisma Studio before regenerating Prisma Client on Windows.

2. EXTRACT THE ZIP INTO YOUR EXISTING PROJECT ROOT

For example, extract into:
E:\clfr-sprint1

The ZIP contains server\..., client\..., and docs\... paths. Allow those files to overwrite the matching existing source files. Do not copy the archive's contents into a nested new project folder.

You can also use PowerShell after extracting the archive to a temporary folder:

$source = 'E:\UniTrace_Sprint2_Full_Update'
$destination = 'E:\clfr-sprint1'
Copy-Item "$source\server" "$destination\server" -Recurse -Force
Copy-Item "$source\client" "$destination\client" -Recurse -Force
Copy-Item "$source\docs" "$destination\docs" -Recurse -Force

3. CHECK FOR EXISTING DUPLICATE ACTIVE CLAIMS BEFORE MIGRATION

In Supabase SQL Editor or local psql, run:

SELECT "reportId", "claimantId", COUNT(*)
FROM "Claim"
WHERE "status" IN ('PENDING', 'VERIFIED')
GROUP BY "reportId", "claimantId"
HAVING COUNT(*) > 1;

Also check for more than one previously approved claim per report:

SELECT "reportId", COUNT(*)
FROM "Claim"
WHERE "status" = 'APPROVED'
GROUP BY "reportId"
HAVING COUNT(*) > 1;

Both queries must return no rows. If they return rows, stop and resolve the existing data carefully before applying the unique indexes. Do not delete claims automatically.

NOTE: This corrected archive includes the missing `auditEvents AuditEvent[]` inverse relation on the `User` model. It fixes Prisma schema validation and does not require a database migration by itself.

4. APPLY MIGRATIONS TO YOUR LOCAL DATABASE

Open PowerShell:

cd E:\clfr-sprint1\server
npx prisma migrate deploy
npx prisma format
npx prisma validate
npx prisma generate

Make sure server\.env points to your LOCAL development database for local checks. Do not run integration tests against production Supabase.

5. RUN TESTS AND BUILDS FROM PROJECT ROOT

cd E:\clfr-sprint1
npm run test
npm run build

The PostgreSQL-backed integration tests create and delete temporary test users/reports/claims, so the configured DATABASE_URL must be a disposable/local/test DB. GitHub Actions will run the same migrations and tests against its temporary PostgreSQL service.

6. RUN THE APP

Terminal 1:
cd E:\clfr-sprint1
npm run dev:server

Terminal 2:
cd E:\clfr-sprint1
npm run dev:client

Student route: http://localhost:5173/claims
Admin route: http://localhost:5173/admin/claims

7. MANUAL TEST

- Sign in as a USER who is not the reporter of an approved FOUND item.
- Submit a claim and confirm it appears in My Claims as PENDING.
- Sign in as ADMIN, open Claims Queue, compare the submitted evidence with the private identifying attributes, enter a verification note and click Verify.
- Click Approve. Confirm the found report becomes CLOSED and competing active claims are rejected.
- Sign in as the approved claimant. My Claims should show collection information.
- Sign in as another USER and confirm the collection details are not accessible.

8. COMMIT AND PUSH YOUR SPRINT 2 BRANCH

Review the staged files first. Do not stage .env, database backups, uploads or node_modules.

cd E:\clfr-sprint1
git status --short
git add client/src/api.ts client/src/components/Layout.tsx client/src/main.tsx client/src/pages/AdminClaimsPage.tsx client/src/pages/ClaimFormPage.tsx client/src/pages/HomePage.tsx client/src/pages/MyClaimsPage.tsx client/src/styles.sprint2.css
git add server/prisma/schema.prisma server/prisma/migrations/20261210100000_sprint2_claim_status_approved server/prisma/migrations/20261210100500_sprint2_claim_fields_and_guards
git add server/src/routes/admin.ts server/src/routes/claims.ts server/src/services/claimRules.ts server/tests/claimRules.test.ts server/tests/claims.integration.test.ts
git add docs/SPRINT2_IMPLEMENTATION.md docs/TEST_PLAN.md
git diff --cached --name-status
git commit -m "feat: complete Sprint 2 claims workflow"
git push -u origin feature/sprint2-claims-workflow

Then open a pull request from feature/sprint2-claims-workflow into main. Wait for GitHub Actions and peer review before merging.

9. DEPLOY DATABASE MIGRATIONS

After merging, apply the two new migrations to Supabase using the Supabase SESSION pooler (port 5432) or another supported direct migration connection:

cd E:\clfr-sprint1\server
npx prisma migrate deploy

For Vercel runtime, keep DATABASE_URL configured with the appropriate Supabase transaction pooler settings for Prisma 5/serverless. If environment variables change, redeploy Vercel.

NEVER RUN prisma migrate reset ON THE SHARED OR HOSTED DATABASE.

See docs\SPRINT2_IMPLEMENTATION.md and docs\TEST_PLAN.md for endpoint details and acceptance cases.
