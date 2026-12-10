-- Add the final claim lifecycle state in its own migration so PostgreSQL
-- commits the new enum value before later migrations reference it.
ALTER TYPE "ClaimStatus" ADD VALUE IF NOT EXISTS 'APPROVED';
