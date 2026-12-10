
-- Prevent duplicate active claims by the same claimant
-- for the same found-item report.
CREATE UNIQUE INDEX "Claim_one_active_per_report_claimant_key"
ON "Claim" ("reportId", "claimantId")
WHERE "status" IN ('PENDING', 'VERIFIED');
