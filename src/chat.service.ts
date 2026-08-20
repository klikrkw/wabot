import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "./database/client.js";
import { whatsappMessages } from "./database/schema.js";

export type ChatSummary = {
  remoteJid: string;
  name: string | null;
  lastText: string | null;
  lastTimestamp: string | null;
  fromMe: boolean;
  unread: number;
};

export async function listChats(sessionId: string, page = 1, pageSize = 30) {
  const offset = (page - 1) * pageSize;
  const rows = await db.execute(sql`
    SELECT remote_jid AS "remoteJid",
           COALESCE(MAX(sender_name) FILTER (WHERE sender_name IS NOT NULL), remote_jid) AS name,
           (ARRAY_AGG(text ORDER BY message_timestamp DESC NULLS LAST, created_at DESC))[1] AS "lastText",
           MAX(message_timestamp) AS "lastTimestamp",
           (ARRAY_AGG(from_me ORDER BY message_timestamp DESC NULLS LAST, created_at DESC))[1] AS "fromMe",
           COUNT(*) FILTER (WHERE from_me = false) AS total_incoming
    FROM whatsapp_messages
    WHERE session_id = ${sessionId} AND remote_jid IS NOT NULL
    GROUP BY remote_jid
    ORDER BY MAX(message_timestamp) DESC NULLS LAST
    LIMIT ${pageSize} OFFSET ${offset}
  `);
  return (rows.rows as any[]).map((r) => ({
    remoteJid: r.remoteJid,
    name: r.name,
    lastText: r.lastText,
    lastTimestamp: r.lastTimestamp
      ? new Date(r.lastTimestamp).toISOString()
      : null,
    fromMe: Boolean(r.fromMe),
    unread: Number(r.total_incoming),
  }));
}
export async function listMessages(
  sessionId: string,
  remoteJid: string,
  page = 1,
  pageSize = 50,
) {
  const rows = await db
    .select({
      id: whatsappMessages.id,
      messageId: whatsappMessages.messageId,
      remoteJid: whatsappMessages.remoteJid,
      senderName: whatsappMessages.senderName,
      fromMe: whatsappMessages.fromMe,
      text: whatsappMessages.text,
      messageType: whatsappMessages.messageType,
      messageTimestamp: whatsappMessages.messageTimestamp,
      createdAt: whatsappMessages.createdAt,
    })
    .from(whatsappMessages)
    .where(
      and(
        eq(whatsappMessages.sessionId, sessionId),
        eq(whatsappMessages.remoteJid, remoteJid),
      ),
    )
    .orderBy(
      desc(whatsappMessages.messageTimestamp),
      desc(whatsappMessages.createdAt),
    )
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  return rows.reverse();
}
