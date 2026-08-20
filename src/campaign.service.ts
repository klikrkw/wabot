import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "./database/client.js";
import {
  campaignRecipients,
  campaigns,
  contacts,
  messageTemplates,
} from "./database/schema.js";
import { messageQueue, queueCampaignRecipient } from "./queue.js";
import { AuthRepository } from "./modules/whatsapp/auth.repository.js";

const authRepository = new AuthRepository();

async function assertSessionOwner(userId: string, sessionId: string) {
  const session = await authRepository.getSession(userId, sessionId);
  if (!session) throw new Error("Session tidak ditemukan");
  return session;
}

export async function listContacts(userId: string, sessionId: string) {
  await assertSessionOwner(userId, sessionId);
  return db
    .select()
    .from(contacts)
    .where(eq(contacts.sessionId, sessionId))
    .orderBy(desc(contacts.createdAt));
}

export async function createContact(
  userId: string,
  sessionId: string,
  data: { phone: string; name?: string; tags?: string[] },
) {
  await assertSessionOwner(userId, sessionId);
  const [row] = await db
    .insert(contacts)
    .values({
      sessionId,
      phone: normalizePhone(data.phone),
      name: data.name ?? null,
      tags: data.tags ?? [],
    })
    .onConflictDoUpdate({
      target: [contacts.sessionId, contacts.phone],
      set: {
        name: data.name ?? null,
        tags: data.tags ?? [],
        active: true,
        updatedAt: new Date(),
      },
    })
    .returning();
  return row;
}

export async function deleteContact(
  userId: string,
  sessionId: string,
  id: string,
) {
  await assertSessionOwner(userId, sessionId);
  await db
    .delete(contacts)
    .where(and(eq(contacts.sessionId, sessionId), eq(contacts.id, id)));
}

export async function listTemplates(userId: string, sessionId: string) {
  await assertSessionOwner(userId, sessionId);
  return db
    .select()
    .from(messageTemplates)
    .where(eq(messageTemplates.sessionId, sessionId))
    .orderBy(desc(messageTemplates.createdAt));
}

export async function saveTemplate(
  userId: string,
  sessionId: string,
  data: {
    id?: string;
    name: string;
    body: string;
    mediaUrl?: string | null;
    active?: boolean;
  },
) {
  await assertSessionOwner(userId, sessionId);
  if (data.id) {
    const [row] = await db
      .update(messageTemplates)
      .set({
        name: data.name,
        body: data.body,
        mediaUrl: data.mediaUrl ?? null,
        active: data.active ?? true,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(messageTemplates.id, data.id),
          eq(messageTemplates.sessionId, sessionId),
        ),
      )
      .returning();
    return row;
  }
  const [row] = await db
    .insert(messageTemplates)
    .values({
      sessionId,
      name: data.name,
      body: data.body,
      mediaUrl: data.mediaUrl ?? null,
      active: data.active ?? true,
    })
    .returning();
  return row;
}

export async function deleteTemplate(
  userId: string,
  sessionId: string,
  id: string,
) {
  await assertSessionOwner(userId, sessionId);
  await db
    .delete(messageTemplates)
    .where(
      and(
        eq(messageTemplates.sessionId, sessionId),
        eq(messageTemplates.id, id),
      ),
    );
}

export async function listCampaigns(userId: string, sessionId: string) {
  await assertSessionOwner(userId, sessionId);
  return db
    .select()
    .from(campaigns)
    .where(eq(campaigns.sessionId, sessionId))
    .orderBy(desc(campaigns.createdAt));
}

export async function getCampaign(
  userId: string,
  sessionId: string,
  id: string,
) {
  await assertSessionOwner(userId, sessionId);
  const [campaign] = await db
    .select()
    .from(campaigns)
    .where(and(eq(campaigns.sessionId, sessionId), eq(campaigns.id, id)))
    .limit(1);
  if (!campaign) return null;
  const recipients = await db
    .select()
    .from(campaignRecipients)
    .where(eq(campaignRecipients.campaignId, id))
    .orderBy(desc(campaignRecipients.createdAt));
  return { campaign, recipients };
}

export async function createCampaign(
  userId: string,
  input: {
    sessionId: string;
    name: string;
    message: string;
    mediaUrl?: string | null;
    recipientIds?: string[];
    recipients?: Array<{ phone: string; name?: string }>;
    spacingMs?: number;
    scheduledAt?: Date;
  },
) {
  const unique = new Map<string, { phone: string; name?: string }>();
  if (input.recipientIds?.length) {
    const rows = await db
      .select()
      .from(contacts)
      .where(eq(contacts.sessionId, input.sessionId));
    for (const row of rows)
      if (input.recipientIds.includes(row.id))
        unique.set(row.phone, {
          phone: row.phone,
          name: row.name ?? undefined,
        });
  }
  for (const r of input.recipients ?? [])
    unique.set(normalizePhone(r.phone), {
      phone: normalizePhone(r.phone),
      name: r.name,
    });
  const recipients = [...unique.values()];
  if (!recipients.length)
    throw new Error("Campaign membutuhkan minimal satu recipient");

  const scheduledAt = input.scheduledAt ?? new Date();
  const [campaign] = await db
    .insert(campaigns)
    .values({
      sessionId: input.sessionId,
      name: input.name,
      message: input.message,
      mediaUrl: input.mediaUrl ?? null,
      status: scheduledAt.getTime() > Date.now() ? "scheduled" : "queued",
      scheduledAt,
      spacingMs: input.spacingMs ?? 1500,
      total: recipients.length,
      pending: recipients.length,
      createdBy: userId,
    })
    .returning();
  const rows = await db
    .insert(campaignRecipients)
    .values(
      recipients.map((r) => ({
        campaignId: campaign.id,
        phone: r.phone,
        name: r.name ?? null,
      })),
    )
    .returning();
  const firstDelay = Math.max(0, scheduledAt.getTime() - Date.now());
  for (let i = 0; i < rows.length; i++) {
    const delay = firstDelay + i * (input.spacingMs ?? 1500);
    const job = await queueCampaignRecipient(
      {
        userId,
        campaignId: campaign.id,
        recipientId: rows[i].id,
        sessionId: input.sessionId,
        phone: rows[i].phone,
        name: rows[i].name ?? undefined,
        message: input.message,
      },
      delay,
    );
    await db
      .update(campaignRecipients)
      .set({ jobId: String(job.id), updatedAt: new Date() })
      .where(eq(campaignRecipients.id, rows[i].id));
  }
  return campaign;
}

export async function cancelCampaign(
  userId: string,
  sessionId: string,
  id: string,
) {
  await assertSessionOwner(userId, sessionId);
  const [campaign] = await db
    .update(campaigns)
    .set({ status: "cancelled", updatedAt: new Date() })
    .where(
      and(
        eq(campaigns.sessionId, sessionId),
        eq(campaigns.id, id),
        sql`${campaigns.status} IN ('draft','scheduled','queued','running')`,
      ),
    )
    .returning();
  if (!campaign) return undefined;
  const pendingRows = await db
    .select({ id: campaignRecipients.id, jobId: campaignRecipients.jobId })
    .from(campaignRecipients)
    .where(
      and(
        eq(campaignRecipients.campaignId, id),
        eq(campaignRecipients.status, "pending"),
      ),
    );
  for (const row of pendingRows)
    if (row.jobId) {
      const job = await messageQueue.getJob(row.jobId);
      if (job) await job.remove().catch(() => {});
    }
  await db
    .update(campaignRecipients)
    .set({ status: "cancelled", updatedAt: new Date() })
    .where(
      and(
        eq(campaignRecipients.campaignId, id),
        eq(campaignRecipients.status, "pending"),
      ),
    );
  return campaign;
}

export function normalizePhone(value: string) {
  let phone = value.replace(/[^0-9]/g, "");
  if (phone.startsWith("0")) phone = "62" + phone.slice(1);
  if (!phone.startsWith("62"))
    throw new Error("Nomor harus menggunakan format Indonesia 62xxxxxxxxxx");
  return phone;
}
