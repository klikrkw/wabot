import { Router } from 'express';
import { z } from 'zod';
import { authMiddleware, requireRole } from './auth.js';
import { createRule, deleteRule, listRules, updateRule } from './bot-rule.service.js';

const ruleSchema = z.object({
  name: z.string().min(2).max(150),
  priority: z.coerce.number().int().min(1).max(9999).default(100),
  matchType: z.enum(['exact', 'contains', 'starts_with', 'regex', 'all']).default('contains'),
  pattern: z.string().min(1).max(2000),
  response: z.string().min(1).max(10000),
  active: z.boolean().default(true),
  stopProcessing: z.boolean().default(true),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).nullable().default(null),
  startTime: z.string().regex(/^([01]\\d|2[0-3]):[0-5]\\d$/).nullable().default(null),
  endTime: z.string().regex(/^([01]\\d|2[0-3]):[0-5]\\d$/).nullable().default(null),
});

export function createBotRuleRouter() {
  const r = Router();
  r.use(authMiddleware);
  r.get('/:sessionId', async (req, res) => res.json({ data: await listRules(String(req.params.sessionId)) }));
  r.post('/:sessionId', requireRole('admin'), async (req, res) => {
    const body = ruleSchema.parse(req.body);
    const data = await createRule({
      sessionId: String(req.params.sessionId), ...body,
    });
    res.status(201).json({ message: 'Rule dibuat', data });
  });
  r.patch('/:sessionId/:id', requireRole('admin'), async (req, res) => {
    const body = ruleSchema.partial().parse(req.body);
    const data = await updateRule(String(req.params.id), {
      ...body,
    });
    if (!data) return res.status(404).json({ message: 'Rule tidak ditemukan' });
    res.json({ message: 'Rule diperbarui', data });
  });
  r.delete('/:sessionId/:id', requireRole('admin'), async (req, res) => {
    await deleteRule(String(req.params.id));
    res.json({ message: 'Rule dihapus' });
  });
  return r;
}
