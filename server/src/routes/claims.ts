import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { prisma } from '../lib/db.js';
import { ApiError } from '../lib/errors.js';
import { requireAuth } from '../middleware/guards.js';
import { assertClaimable, assertNoActiveClaim, createClaimSchema } from '../services/claimRules.js';

export const claimsRouter = Router();
claimsRouter.use(requireAuth);

function isPrismaUniqueError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
}

// CLFR-65: only the authenticated claimant can retrieve their own claims.
claimsRouter.get('/mine', async (req, res, next) => {
  try {
    if (req.user!.role !== 'USER') throw new ApiError(403, 'Student or staff access is required.');

    const claims = await prisma.claim.findMany({
      where: { claimantId: req.user!.id },
      select: {
        id: true,
        reportId: true,
        status: true,
        rejectionReason: true,
        verificationNote: true,
        verifiedAt: true,
        approvedAt: true,
        createdAt: true,
        updatedAt: true,
        report: {
          select: {
            id: true,
            title: true,
            publicDescription: true,
            reportType: true,
            status: true,
            eventDate: true,
            category: { select: { id: true, name: true } },
            location: { select: { id: true, name: true } }
          }
        }
      },
      orderBy: { createdAt: 'desc' }
    });

    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ success: true, data: { claims } });
  } catch (error) { next(error); }
});

// CLFR-70: collection details are only available to the winning claimant.
// This response deliberately excludes secret identifying attributes.
claimsRouter.get('/:id/collection-details', async (req, res, next) => {
  try {
    if (req.user!.role !== 'USER') throw new ApiError(404, 'Collection details not available.');

    const claim = await prisma.claim.findFirst({
      where: { id: req.params.id, claimantId: req.user!.id, status: 'ACCEPTED' as never },
      select: {
        id: true,
        status: true,
        report: {
          select: {
            id: true,
            title: true,
            status: true,
            location: { select: { name: true } },
            privateDetails: {
              select: { storageLocation: true, finderContact: true }
            }
          }
        }
      }
    });

    if (!claim || claim.report.status !== 'CLOSED') {
      throw new ApiError(404, 'Collection details not available.');
    }

    res.setHeader('Cache-Control', 'private, no-store');
    res.json({
      success: true,
      data: {
        claimId: claim.id,
        report: { id: claim.report.id, title: claim.report.title, location: claim.report.location },
        collectionDetails: {
          storageLocation: claim.report.privateDetails?.storageLocation ?? null,
          finderContact: claim.report.privateDetails?.finderContact ?? null
        }
      }
    });
  } catch (error) { next(error); }
});

// CLFR-63 + CLFR-64: submit private ownership evidence and serialize competing
// submissions for the same report. The partial unique index is the final guard.
claimsRouter.post('/', rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false }), async (req, res, next) => {
  try {
    if (req.user!.role !== 'USER') throw new ApiError(403, 'Only student or staff accounts can submit claims.');
    const { reportId, ownershipEvidence } = createClaimSchema.parse(req.body);
    const claimantId = req.user!.id;

    const claim = await prisma.$transaction(async (tx) => {
      // Lock the report row so claim submission cannot race with final approval.
      await tx.$queryRaw`SELECT "id" FROM "Report" WHERE "id" = ${reportId} FOR UPDATE`;

      const report = await tx.report.findUnique({
        where: { id: reportId },
        select: { status: true, reportType: true, reporterId: true }
      });
      assertClaimable(report, claimantId);

      const existingActiveClaim = await tx.claim.findFirst({
        where: { reportId, claimantId, status: { in: ['PENDING', 'VERIFIED'] } },
        select: { id: true }
      });
      assertNoActiveClaim(Boolean(existingActiveClaim));

      const created = await tx.claim.create({
        data: { reportId, claimantId, ownershipEvidence },
        select: { id: true, reportId: true, status: true, createdAt: true }
      });
      await tx.auditEvent.create({
        data: {
          actorId: claimantId,
          action: 'CLAIM_SUBMITTED',
          entityType: 'CLAIM',
          entityId: created.id,
          metadata: { reportId } // Never log private ownership evidence.
        }
      });
      return created;
    });

    res.setHeader('Cache-Control', 'private, no-store');
    res.status(201).json({
      success: true,
      message: 'Your claim was submitted for verification.',
      data: { claim }
    });
  } catch (error) {
    if (isPrismaUniqueError(error)) {
      return next(new ApiError(409, 'You already have an active claim for this item.'));
    }
    next(error);
  }
});
