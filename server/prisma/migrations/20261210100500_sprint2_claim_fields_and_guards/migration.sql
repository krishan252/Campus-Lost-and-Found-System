-- Sprint 2 claim lifecycle: verification metadata and race-safe active claims.
-- This migration is additive. It does not drop or reset existing data.

ALTER TABLE "Claim"
  ADD COLUMN IF NOT EXISTS "rejectionReason" TEXT,
  ADD COLUMN IF NOT EXISTS "verificationNote" TEXT,
  ADD COLUMN IF NOT EXISTS "verifiedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "approvedAt" TIMESTAMP(3);

-- A claimant may have only one active (pending or verified) claim
-- for one report. A rejected claim can be submitted again.
CREATE UNIQUE INDEX IF NOT EXISTS "Claim_active_report_claimant_key"
  ON "Claim" ("reportId", "claimantId")
  WHERE "status" IN ('PENDING', 'VERIFIED');

-- A found report can be successfully claimed by at most one claimant.
CREATE UNIQUE INDEX IF NOT EXISTS "Claim_one_approved_per_report_key"
  ON "Claim" ("reportId")
  WHERE "status" = 'APPROVED';
