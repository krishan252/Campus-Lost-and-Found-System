# UniTrace Sprint 2 implementation notes

This update is an overlay for the current `krishan252/Campus-Lost-and-Found-System` `main` branch inspected at commit `476bbbf7038998ab7db4378205ac02d89a7390d3` (10 December 2026 package preparation).

## Sprint 2 items covered

- CLFR-62: retained existing approved-only public report routes and explicit public field selection.
- CLFR-63: retained claim submission and private evidence validation.
- CLFR-64: added a partial unique index for active claims (`PENDING` or `VERIFIED`) per claimant/report, a unique index for one approved claim per report, report-row locking to serialize submit/approve, and a `409` duplicate response.
- CLFR-65: added `GET /api/v1/claims/mine` and the `/claims` React page.
- CLFR-66: added administrator queue and detail endpoints plus `/admin/claims` dashboard.
- CLFR-67: added manual evidence review and verification note recording. Verification is an administrator decision, not an automatic text-matching algorithm.
- CLFR-68: added verified-claim approval, found-report closure, and rejection of competing active claims in one transaction.
- CLFR-69: added rejection reason validation and claimant-visible rejection state.
- CLFR-70: added claimant-only, post-approval collection detail release.
- CLFR-71: added PostgreSQL-backed API integration tests and updated the test plan.

## New API endpoints

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| GET | `/api/v1/claims/mine` | USER | Current user's claims only |
| GET | `/api/v1/claims/:id/collection-details` | Winning USER claimant | Release collection instructions after approval |
| GET | `/api/v1/admin/claims/queue` | ADMIN | Pending and verified queue |
| GET | `/api/v1/admin/claims/:id` | ADMIN | Private evidence review detail |
| POST | `/api/v1/admin/claims/:id/verify` | ADMIN | Verify a pending claim with `verificationNote` |
| POST | `/api/v1/admin/claims/:id/approve` | ADMIN | Approve a verified claim and close the report |
| POST | `/api/v1/admin/claims/:id/reject` | ADMIN | Reject pending/verified claim with `reason` |

Existing `POST /api/v1/claims` remains the submission endpoint.

## Claim lifecycle

`PENDING -> VERIFIED -> APPROVED`

`PENDING -> REJECTED`

`VERIFIED -> REJECTED`

The database prevents duplicate active claims for the same `(reportId, claimantId)` and prevents a second APPROVED claim for a report. Approval closes the associated found report and rejects other active claims for that report.

## Migration ordering

The enum change is intentionally in its own migration (`20261210100000_sprint2_claim_status_approved`) because PostgreSQL requires a newly added enum value to be committed before later SQL uses it. The following migration adds lifecycle columns and unique partial indexes (`20261210100500_sprint2_claim_fields_and_guards`).

## Security notes

- Public responses never expose ownership evidence, secret identifying attributes, storage location or finder contact.
- Only ADMIN endpoints return claimant evidence and finder's private secret attributes for comparison.
- The verification note records what the admin reviewed; the server does not claim to algorithmically determine ownership.
- Collection details are returned only when the claim is APPROVED, belongs to the authenticated user, and the report is CLOSED.
- Collection responses use `Cache-Control: private, no-store`.
- Audit metadata records claim IDs/report IDs/reasons/verification notes, but never copies ownership evidence or private secret attributes.

## Apply the overlay

See `README_FIRST.txt` at the archive root. Extract the archive into the root of the existing repository and overwrite only the listed source files. Preserve `.env`, local database files and `node_modules`.
