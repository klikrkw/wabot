import { asc, eq } from 'drizzle-orm';
import { db } from './database/client.js';
import { botRules } from './database/schema.js';

export type MatchType = 'exact' | 'contains' | 'starts_with' | 'regex' | 'all';
export type BotRule = typeof botRules.$inferSelect;

function normalize(value: string) { return value.trim().toLowerCase(); }
function timeAllowed(rule: BotRule, date = new Date()) {
  const days = Array.isArray(rule.daysOfWeek) ? (rule.daysOfWeek as number[]) : null;
  if (days?.length && !days.includes(date.getDay())) return false;
  if (!rule.startTime || !rule.endTime) return true;
  const current = date.getHours() * 60 + date.getMinutes();
  const [sh, sm] = rule.startTime.split(':').map(Number); const [eh, em] = rule.endTime.split(':').map(Number);
  const start = sh * 60 + sm; const end = eh * 60 + em;
  return start <= end ? current >= start && current <= end : current >= start || current <= end;
}
function matches(rule: BotRule, text: string) {
  const value = normalize(text); const pattern = normalize(rule.pattern);
  switch (rule.matchType as MatchType) {
    case 'exact': return value === pattern;
    case 'starts_with': return value.startsWith(pattern);
    case 'regex': try { return new RegExp(rule.pattern, 'i').test(text); } catch { return false; }
    case 'all': return true;
    default: return value.includes(pattern);
  }
}
export async function listRules(sessionId: string) { return db.select().from(botRules).where(eq(botRules.sessionId, sessionId)).orderBy(asc(botRules.priority), asc(botRules.createdAt)); }
export async function createRule(input: typeof botRules.$inferInsert) { return (await db.insert(botRules).values(input).returning())[0]; }
export async function updateRule(id: string, input: Partial<typeof botRules.$inferInsert>) { return (await db.update(botRules).set({ ...input, updatedAt: new Date() }).where(eq(botRules.id, id)).returning())[0] ?? null; }
export async function deleteRule(id: string) { await db.delete(botRules).where(eq(botRules.id, id)); }
export async function findMatchingRules(sessionId: string, text: string, date = new Date()) {
  const rules = await listRules(sessionId);
  return rules.filter(rule => rule.active && timeAllowed(rule, date) && matches(rule, text));
}
