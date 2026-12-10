# UniTrace Sprint 2 Test Plan and Acceptance Checklist

Run tests only against a local or CI test database. Never point the integration test suite at the production Supabase database because tests create and delete temporary users, reports and claims.

## Prerequisites

- Node.js 20+ (Node 22 recommended).
- Dependencies installed with `npm --prefix server ci` and `npm --prefix client ci`.
- `server/.env` points to a local test database.
- All Prisma migrations have been applied with `npx prisma migrate deploy` from `server/`.
- Prisma Client generated with `npx prisma generate`.

## Automated checks

From the repository root:

```powershell
npm run test
npm run build
```

The test suite includes:
- Claim evidence schema validation.
- Claim eligibility and lifecycle transition rules.
- Public report field-selection regression tests.
- PostgreSQL-backed API integration tests for claim creation, duplicate prevention, My Claims, admin authorization, verification, approval, rejection, competing claims and collection detail release.

CI uses a temporary PostgreSQL service and runs migrations before tests.

## CLFR-62 — Safe public report details

- [ ] Public repository returns only approved reports.
- [ ] Public detail route returns only approved report details.
- [ ] Public response excludes reporter identity, secret attributes, storage location, finder contact, audit events and moderation notes.
- [ ] Unapproved or missing report IDs return 404.
- [ ] Public approved photos are served only for approved reports.

## CLFR-63 — Submit ownership claim

- [ ] Authenticated USER can submit an ownership claim for an approved FOUND report.
- [ ] Evidence must contain at least 20 and at most 1000 characters.
- [ ] Unknown request properties (including client-supplied role or claimant ID) are rejected.
- [ ] Claim submission for LOST, pending, rejected or closed reports returns 404.
- [ ] A report author cannot claim their own report (403).
- [ ] Claimant evidence is not returned by public report APIs.
- [ ] Submission is recorded in the audit log without copying the evidence into audit metadata.

## CLFR-64 — Prevent duplicate active claims

- [ ] Same claimant cannot have more than one PENDING or VERIFIED claim for the same report.
- [ ] PostgreSQL partial unique index enforces the restriction, including concurrent requests.
- [ ] Different claimants may submit claims while the item remains approved for review.
- [ ] A rejected claim does not block a later resubmission by that claimant.
- [ ] An approved claim is unique per report.
- [ ] Preflight SQL returns no existing duplicate active claims before the index migration is applied.

## CLFR-65 — My Claims view

- [ ] USER can retrieve only their own claims.
- [ ] My Claims page displays item title, claim reference, submitted date and status.
- [ ] Pending and verified claims show an informative state.
- [ ] Rejected claims show the rejection reason.
- [ ] Approved claims load collection details using the dedicated protected endpoint.
- [ ] ADMIN cannot use the student claims API.

## CLFR-66 — Admin pending claims dashboard

- [ ] ADMIN can view PENDING and VERIFIED claims in the queue.
- [ ] Queue displays claimant name, email, item title, location, date and status.
- [ ] Selecting a claim loads the detailed evidence and private identifying attributes.
- [ ] USER receives 403 from admin claim endpoints.
- [ ] Queue and detail responses use private, no-store cache headers.

## CLFR-67 — Verify claim against private identifying attributes

- [ ] Admin can compare private claimant evidence with the secret identifying attributes recorded by the finder.
- [ ] Only PENDING claims can be verified.
- [ ] Verification requires a note explaining what was compared.
- [ ] Verification changes status to VERIFIED and records verifiedAt.
- [ ] Verification event is recorded in the audit log without exposing evidence in metadata.
- [ ] Public reports and ordinary student claim views never expose the finder's secret attributes.

## CLFR-68 — Approve verified claim

- [ ] Only VERIFIED claims can be approved.
- [ ] Approval is performed in a database transaction.
- [ ] The associated approved FOUND report changes to CLOSED.
- [ ] Only one claim per report can reach APPROVED.
- [ ] Competing PENDING or VERIFIED claims for that report are rejected with a clear reason.
- [ ] Approval is recorded in the audit log.

## CLFR-69 — Reject invalid claim

- [ ] Admin can reject a PENDING or VERIFIED claim.
- [ ] Rejection requires a reason of at least 5 characters.
- [ ] Rejection reason is visible to the claimant in My Claims.
- [ ] Rejected claims cannot be approved or verified later.
- [ ] Rejection is recorded in the audit log.

## CLFR-70 — Release collection details after claim approval

- [ ] Collection details endpoint requires authentication.
- [ ] Only the claimant whose claim is APPROVED can access collection details.
- [ ] The report must be CLOSED before collection details are released.
- [ ] A different authenticated user receives 404.
- [ ] PENDING, VERIFIED or REJECTED claims cannot access collection details.
- [ ] Endpoint returns storage/collection location and finder contact only; it does not return secret identifying attributes.
- [ ] Responses are marked `private, no-store`.

## CLFR-71 — Sprint 2 integration test preparation

- [ ] PostgreSQL integration tests pass locally against a disposable/local test DB.
- [ ] GitHub Actions applies all migrations to its temporary PostgreSQL database.
- [ ] All backend tests pass.
- [ ] Backend TypeScript build passes.
- [ ] Frontend TypeScript/Vite build passes.
- [ ] Student-to-admin-to-approved-collection happy path is manually demonstrated.
- [ ] Unauthorized access and duplicate/concurrent claim cases are demonstrated.

## Manual end-to-end demonstration

1. Sign in as a USER who did not submit the found report.
2. Open an approved FOUND item and submit a claim with identifying evidence.
3. Open My Claims and show PENDING.
4. Sign in as ADMIN and open Claims Queue.
5. Compare claimant evidence with the private identifying attribute; enter a verification note and verify.
6. Approve the VERIFIED claim.
7. Confirm the found report is CLOSED and any competing active claims are rejected.
8. Sign in as the winning claimant and show collection details in My Claims.
9. Sign in as a different USER and confirm the collection details endpoint returns 404.

## Database migration safety

Before applying the new active-claim unique index to an existing database, run:

```sql
SELECT "reportId", "claimantId", COUNT(*)
FROM "Claim"
WHERE "status" IN ('PENDING', 'VERIFIED')
GROUP BY "reportId", "claimantId"
HAVING COUNT(*) > 1;
```

The query must return no rows. Also confirm there is no more than one APPROVED claim per report before applying the migration. Do not delete or reset records automatically; investigate and resolve any legacy conflicts deliberately.

Never run `prisma migrate reset` against a shared or hosted database.
