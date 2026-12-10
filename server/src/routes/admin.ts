import { Router } from 'express';
import { z } from 'zod';
import { ClaimStatus } from '@prisma/client';
import { prisma } from '../lib/db.js';
import { ApiError } from '../lib/errors.js';
import { requireAuth, requireAdmin } from '../middleware/guards.js';
import { assertCanModerate } from '../services/reportRules.js';
import {
  assertClaimCanBeApproved,
  assertClaimCanBeRejected,
  assertClaimCanBeVerified,
  rejectClaimSchema,
  verifyClaimSchema
} from '../services/claimRules.js';

export const adminRouter = Router();
adminRouter.use(requireAuth, requireAdmin);

const reportInclude = {
  reporter: { select: { id: true, fullName: true, email: true } },
  category: true,
  location: true,
  privateDetails: true,
  images: { select: { id: true, mimeType: true, sizeBytes: true } }
} as const;

// Existing Sprint 1 report moderation.
adminRouter.get('/reports/pending', async (_req, res, next) => {
  try {
    const reports = await prisma.report.findMany({
      where: { status: 'PENDING_REVIEW' },
      include: reportInclude,
      orderBy: { createdAt: 'asc' }
    });
    res.json({ success: true, data: { reports } });
  } catch (error) { next(error); }
});

adminRouter.get('/reports/:id', async (req, res, next) => {
  try {
    const report = await prisma.report.findUnique({ where: { id: req.params.id }, include: reportInclude });
    if (!report) throw new ApiError(404, 'Report not found.');
    res.json({ success: true, data: { report } });
  } catch (error) { next(error); }
});

async function decideReport(reportId: string, adminId: string, decision: 'APPROVED' | 'REJECTED', reason?: string) {
  return prisma.$transaction(async (tx) => {
    const current = await tx.report.findUnique({ where: { id: reportId } });
    if (!current) throw new ApiError(404, 'Report not found.');
    assertCanModerate(current.status);
    const result = await tx.report.updateMany({
      where: { id: reportId, status: 'PENDING_REVIEW' },
      data: { status: decision, lastReviewReason: decision === 'REJECTED' ? reason ?? 'No reason provided' : null }
    });
    if (!result.count) throw new ApiError(409, 'Report was already reviewed.');
    await tx.moderationReview.create({ data: { reportId, reviewerId: adminId, decision, reason: reason || null } });
    await tx.auditEvent.create({
      data: { actorId: adminId, action: `REPORT_${decision}`, entityType: 'REPORT', entityId: reportId, metadata: { reason: reason || null } }
    });
  });
}

adminRouter.post('/reports/:id/approve', async (req, res, next) => {
  try {
    await decideReport(req.params.id, req.user!.id, 'APPROVED');
    res.json({ success: true, message: 'Report approved. It is now visible in the public repository.' });
  } catch (error) { next(error); }
});

adminRouter.post('/reports/:id/reject', async (req, res, next) => {
  try {
    const { reason } = z.object({ reason: z.string().trim().min(5).max(500) }).parse(req.body);
    await decideReport(req.params.id, req.user!.id, 'REJECTED', reason);
    res.json({ success: true, message: 'Report rejected with reason.' });
  } catch (error) { next(error); }
});

// CLFR-66: queue contains only claims that still require an administrator decision.
// The selected private attributes are visible to administrators only.
adminRouter.get('/claims/queue', async (_req, res, next) => {
  try {
    const claims = await prisma.claim.findMany({
      where: { status: { in: ['PENDING', 'VERIFIED'] } },
      select: {
        id: true,
        reportId: true,
        ownershipEvidence: true,
        status: true,
        verificationNote: true,
        verifiedAt: true,
        createdAt: true,
        claimant: { select: { id: true, fullName: true, email: true } },
        report: {
          select: {
            id: true,
            title: true,
            publicDescription: true,
            reportType: true,
            status: true,
            eventDate: true,
            category: { select: { id: true, name: true } },
            location: { select: { id: true, name: true } },
            privateDetails: { select: { secretAttributes: true } }
          }
        }
      },
      orderBy: { createdAt: 'asc' }
    });
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ success: true, data: { claims } });
  } catch (error) { next(error); }
});

// CLFR-67: full review record for the selected claim.
adminRouter.get('/claims/:id', async (req, res, next) => {
  try {
    const claim = await prisma.claim.findUnique({
      where: { id: req.params.id },
      select: {
        id: true,
        reportId: true,
        ownershipEvidence: true,
        status: true,
        rejectionReason: true,
        verificationNote: true,
        verifiedAt: true,
        approvedAt: true,
        createdAt: true,
        updatedAt: true,
        claimant: { select: { id: true, fullName: true, email: true } },
        report: {
          select: {
            id: true,
            title: true,
            publicDescription: true,
            reportType: true,
            status: true,
            eventDate: true,
            category: { select: { id: true, name: true } },
            location: { select: { id: true, name: true } },
            privateDetails: { select: { secretAttributes: true } }
          }
        }
      }
    });
    if (!claim) throw new ApiError(404, 'Claim not found.');
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ success: true, data: { claim } });
  } catch (error) { next(error); }
});

// CLFR-67: an authorized officer manually compares the evidence with the
// private identifying attributes, then records what was checked.
adminRouter.post('/claims/:id/verify', async (req, res, next) => {
  try {
    const { verificationNote } = verifyClaimSchema.parse(req.body);
    await prisma.$transaction(async (tx) => {
      const current = await tx.claim.findUnique({
        where: { id: req.params.id },
        select: { id: true, reportId: true, status: true, report: { select: { status: true, reportType: true } } }
      });
      if (!current) throw new ApiError(404, 'Claim not found.');
      assertClaimCanBeVerified(current.status);
      if (current.report.status !== 'APPROVED' || current.report.reportType !== 'FOUND') {
        throw new ApiError(409, 'The found-item report is no longer available for verification.');
      }
      const updated = await tx.claim.updateMany({
        where: { id: current.id, status: 'PENDING' },
        data: { status: 'VERIFIED', verificationNote, verifiedAt: new Date() }
      });
      if (!updated.count) throw new ApiError(409, 'Claim status changed. Refresh and try again.');
      await tx.auditEvent.create({
        data: {
          actorId: req.user!.id,
          action: 'CLAIM_VERIFIED',
          entityType: 'CLAIM',
          entityId: current.id,
          metadata: { reportId: current.reportId }
        }
      });
    });
    res.json({ success: true, message: 'Claim verified. It can now be approved or rejected.' });
  } catch (error) { next(error); }
});

// CLFR-68: approve only a verified claim. Lock the report row so a new claim
// cannot race with closure. Reject competing active claims in the same transaction.
adminRouter.post('/claims/:id/approve', async (req, res, next) => {
  try {
    await prisma.$transaction(async (tx) => {
      const firstRead = await tx.claim.findUnique({ where: { id: req.params.id }, select: { reportId: true } });
      if (!firstRead) throw new ApiError(404, 'Claim not found.');

      await tx.$queryRaw`SELECT "id" FROM "Report" WHERE "id" = ${firstRead.reportId} FOR UPDATE`;

      const claim = await tx.claim.findUnique({
        where: { id: req.params.id },
        select: { id: true, reportId: true, status: true, report: { select: { status: true, reportType: true } } }
      });
      if (!claim) throw new ApiError(404, 'Claim not found.');
      assertClaimCanBeApproved(claim.status);
      if (claim.report.status !== 'APPROVED' || claim.report.reportType !== 'FOUND') {
        throw new ApiError(409, 'The found-item report is no longer available for approval.');
      }

      const closedReport = await tx.report.updateMany({
        where: { id: claim.reportId, status: 'APPROVED', reportType: 'FOUND' },
        data: { status: 'CLOSED' }
      });
      if (!closedReport.count) throw new ApiError(409, 'This item has already been closed or claimed.');

      const approvedClaim = await tx.claim.updateMany({
        where: { id: claim.id, status: 'VERIFIED' },
        data: { status: 'APPROVED' as ClaimStatus, approvedAt: new Date(), rejectionReason: null }
      });
      if (!approvedClaim.count) throw new ApiError(409, 'Claim status changed. Refresh and try again.');

      await tx.claim.updateMany({
        where: {
          reportId: claim.reportId,
          id: { not: claim.id },
          status: { in: ['PENDING', 'VERIFIED'] }
        },
        data: { status: 'REJECTED', rejectionReason: 'Another claimant was approved for this item.' }
      });

      await tx.auditEvent.create({
        data: {
          actorId: req.user!.id,
          action: 'CLAIM_APPROVED',
          entityType: 'CLAIM',
          entityId: claim.id,
          metadata: { reportId: claim.reportId }
        }
      });
    });
    res.json({ success: true, message: 'Claim approved. The found item is closed and collection details are released to the approved claimant.' });
  } catch (error) { next(error); }
});

// CLFR-69: reject pending or verified claims with an explicit reason.
adminRouter.post('/claims/:id/reject', async (req, res, next) => {
  try {
    const { reason } = rejectClaimSchema.parse(req.body);
    await prisma.$transaction(async (tx) => {
      const current = await tx.claim.findUnique({ where: { id: req.params.id }, select: { id: true, reportId: true, status: true } });
      if (!current) throw new ApiError(404, 'Claim not found.');
      assertClaimCanBeRejected(current.status);
      const updated = await tx.claim.updateMany({
        where: { id: current.id, status: { in: ['PENDING', 'VERIFIED'] } },
        data: { status: 'REJECTED', rejectionReason: reason }
      });
      if (!updated.count) throw new ApiError(409, 'Claim status changed. Refresh and try again.');
      await tx.auditEvent.create({
        data: {
          actorId: req.user!.id,
          action: 'CLAIM_REJECTED',
          entityType: 'CLAIM',
          entityId: current.id,
          metadata: { reportId: current.reportId }
        }
      });
    });
    res.json({ success: true, message: 'Claim rejected. The claimant can see the reason in My Claims.' });
  } catch (error) { next(error); }
});
