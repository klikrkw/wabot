import { sql } from 'drizzle-orm';
import { db } from './database/client.js';

export async function dashboardAnalytics(sessionId:string,from?:Date,to?:Date){
  const fromDate=from??new Date(Date.now()-30*86400000); const toDate=to??new Date();
  const [messages,campaigns,contacts,daily]=await Promise.all([
    db.execute(sql`SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE from_me=false)::int AS incoming, COUNT(*) FILTER (WHERE from_me=true)::int AS outgoing FROM whatsapp_messages WHERE session_id=${sessionId} AND created_at BETWEEN ${fromDate} AND ${toDate}`),
    db.execute(sql`SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status='completed')::int AS completed, COALESCE(SUM(sent),0)::int AS sent, COALESCE(SUM(failed),0)::int AS failed, COALESCE(SUM(pending),0)::int AS pending FROM campaigns WHERE session_id=${sessionId} AND created_at BETWEEN ${fromDate} AND ${toDate}`),
    db.execute(sql`SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE active=true)::int AS active FROM contacts WHERE session_id=${sessionId}`),
    db.execute(sql`SELECT date_trunc('day',created_at)::date AS day, COUNT(*)::int AS messages, COUNT(*) FILTER (WHERE from_me=false)::int AS incoming, COUNT(*) FILTER (WHERE from_me=true)::int AS outgoing FROM whatsapp_messages WHERE session_id=${sessionId} AND created_at BETWEEN ${fromDate} AND ${toDate} GROUP BY 1 ORDER BY 1`)
  ]);
  return {period:{from:fromDate.toISOString(),to:toDate.toISOString()},messages:messages.rows[0],campaigns:campaigns.rows[0],contacts:contacts.rows[0],daily:daily.rows};
}
