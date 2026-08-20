import { Router } from 'express';
import { z } from 'zod';
import { authMiddleware } from './auth.js';
import { dashboardAnalytics } from './analytics.service.js';
const router=Router(); router.use(authMiddleware);
router.get('/:sessionId',async(req,res)=>{const q=z.object({from:z.coerce.date().optional(),to:z.coerce.date().optional()}).parse(req.query);res.json({data:await dashboardAnalytics(z.string().min(1).parse(req.params.sessionId),q.from,q.to)});});
export function createAnalyticsRouter(){return router;}
