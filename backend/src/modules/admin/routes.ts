import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { HttpError, requireAuth, validateBody, type AuthedRequest } from '../../middleware/index.js';
import { computeAdminStats, isSuperAdmin, listBusinessesForAdmin, setBusinessStatus } from './repo.js';

export const adminRouter = Router();
adminRouter.use(requireAuth);

async function requireSuperAdmin(req: Request, _res: Response, next: NextFunction) {
  try {
    const userId = (req as unknown as AuthedRequest).userId;
    if (!(await isSuperAdmin(userId))) throw new HttpError(403, 'FORBIDDEN');
    next();
  } catch (err) {
    next(err);
  }
}
adminRouter.use(requireSuperAdmin);

const statusSchema = z.object({ status: z.enum(['active', 'suspended']) });

// Overview: platform stats + every business with its owner (SPEC §4.5)
adminRouter.get('/businesses', async (_req, res, next) => {
  try {
    const businesses = await listBusinessesForAdmin();
    res.json({ stats: computeAdminStats(businesses), businesses });
  } catch (err) {
    next(err);
  }
});

// Activate / suspend a business account
adminRouter.patch('/businesses/:businessId/status', validateBody(statusSchema), async (req, res, next) => {
  try {
    const businessId = String(req.params.businessId);
    if (!z.string().uuid().safeParse(businessId).success) throw new HttpError(404, 'BUSINESS_NOT_FOUND');
    const updated = await setBusinessStatus(businessId, req.body.status);
    if (!updated) throw new HttpError(404, 'BUSINESS_NOT_FOUND');
    res.json({ ok: true, status: req.body.status });
  } catch (err) {
    next(err);
  }
});
