import {
  Queue,
  Worker,
  type Job,
  type QueueOptions,
  type WorkerOptions,
} from "bullmq";
import { env } from "./config/env.js";
import type { WhatsAppService } from "./modules/whatsapp/whatsapp.service.js";
import { db } from "./database/client.js";
import { campaigns, campaignRecipients } from "./database/schema.js";
import { eq, sql } from "drizzle-orm";

export type SendMessageJob = {
  userId: string;
  sessionId: string;
  jid: string;
  text: string;
};
export type BroadcastJob = {
  userId: string;
  sessionId: string;
  recipients: string[];
  text: string;
  spacingMs?: number;
};
export type CampaignRecipientJob = {
  userId: string;
  campaignId: string;
  recipientId: string;
  sessionId: string;
  phone: string;
  name?: string;
  message: string;
};
export type QueueJob = SendMessageJob | BroadcastJob | CampaignRecipientJob;
const connection = {
  host: env.REDIS_HOST,
  port: env.REDIS_PORT,
  ...(env.REDIS_PASSWORD ? { password: env.REDIS_PASSWORD } : {}),
};
export const messageQueue = new Queue<QueueJob>("whatsapp-messages", {
  connection,
  defaultJobOptions: {
    attempts: 4,
    backoff: { type: "exponential", delay: 2000 },
    removeOnComplete: 500,
    removeOnFail: 1000,
  },
} satisfies QueueOptions);

export function startQueueWorker(whatsapp: WhatsAppService) {
  const worker = new Worker<QueueJob>(
    "whatsapp-messages",
    async (job: Job<QueueJob>) => {
      if (job.name === "send-text") {
        const d = job.data as SendMessageJob;
        await whatsapp.sendText(d.userId, d.sessionId, d.jid, d.text);
        return { sent: 1 };
      }
      if (job.name === "broadcast") {
        const d = job.data as BroadcastJob;
        let sent = 0;
        for (let i = 0; i < d.recipients.length; i++) {
          await whatsapp.sendText(
            d.userId,
            d.sessionId,
            d.recipients[i],
            d.text,
          );
          sent++;
          if (d.spacingMs && i < d.recipients.length - 1)
            await sleep(d.spacingMs);
          await job.updateProgress(
            Math.round((sent / d.recipients.length) * 100),
          );
        }
        return { sent };
      }
      if (job.name === "campaign-recipient") {
        const d = job.data as CampaignRecipientJob;
        const [c] = await db
          .select({ status: campaigns.status })
          .from(campaigns)
          .where(eq(campaigns.id, d.campaignId))
          .limit(1);
        if (!c || c.status === "cancelled") {
          await db
            .update(campaignRecipients)
            .set({ status: "cancelled", updatedAt: new Date() })
            .where(eq(campaignRecipients.id, d.recipientId));
          return { cancelled: true };
        }
        await db
          .update(campaignRecipients)
          .set({ status: "sending", updatedAt: new Date() })
          .where(eq(campaignRecipients.id, d.recipientId));
        await db
          .update(campaigns)
          .set({ status: "running", updatedAt: new Date() })
          .where(eq(campaigns.id, d.campaignId));
        try {
          const text = renderTemplate(d.message, d.name, d.phone);
          await whatsapp.sendText(
            d.userId,
            d.sessionId,
            `${d.phone}@s.whatsapp.net`,
            text,
          );
          await db
            .update(campaignRecipients)
            .set({
              status: "sent",
              sentAt: new Date(),
              updatedAt: new Date(),
              error: null,
            })
            .where(eq(campaignRecipients.id, d.recipientId));
          await db
            .update(campaigns)
            .set({
              sent: sql`${campaigns.sent}+1`,
              pending: sql`GREATEST(${campaigns.pending}-1,0)`,
              updatedAt: new Date(),
            })
            .where(eq(campaigns.id, d.campaignId));
          await maybeCompleteCampaign(d.campaignId);
          return { sent: 1 };
        } catch (error) {
          const message =
            error instanceof Error ? error.message : String(error);
          const maxAttempts = Number(job.opts.attempts ?? 1);
          const finalAttempt = job.attemptsMade + 1 >= maxAttempts;
          if (finalAttempt) {
            await db
              .update(campaignRecipients)
              .set({ status: "failed", error: message, updatedAt: new Date() })
              .where(eq(campaignRecipients.id, d.recipientId));
            await db
              .update(campaigns)
              .set({
                failed: sql`${campaigns.failed}+1`,
                pending: sql`GREATEST(${campaigns.pending}-1,0)`,
                updatedAt: new Date(),
              })
              .where(eq(campaigns.id, d.campaignId));
            await maybeCompleteCampaign(d.campaignId);
          } else {
            await db
              .update(campaignRecipients)
              .set({ status: "pending", error: message, updatedAt: new Date() })
              .where(eq(campaignRecipients.id, d.recipientId));
          }
          throw error;
        }
      }
      throw new Error(`Unknown queue job: ${job.name}`);
    },
    { connection, concurrency: env.QUEUE_CONCURRENCY } satisfies WorkerOptions,
  );
  worker.on("completed", (job) =>
    console.log(`[queue] completed ${job.name}:${job.id}`),
  );
  worker.on("failed", (job, err) =>
    console.error(`[queue] failed ${job?.name}:${job?.id}`, err.message),
  );
  return worker;
}
export async function queueSend(data: SendMessageJob, delay = 0) {
  return messageQueue.add("send-text", data, {
    delay,
    jobId: `send-${randomId()}`,
  });
}
export async function queueBroadcast(data: BroadcastJob, delay = 0) {
  return messageQueue.add("broadcast", data, {
    delay,
    jobId: `broadcast-${randomId()}`,
  });
}
export async function queueCampaignRecipient(
  data: CampaignRecipientJob,
  delay = 0,
) {
  return messageQueue.add("campaign-recipient", data, {
    delay,
    jobId: `campaign-${data.campaignId}-${data.recipientId}`,
  });
}
function randomId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}
function renderTemplate(text: string, name?: string, phone?: string) {
  return text
    .replace(/{{\s*name\s*}}/gi, name || "")
    .replace(/{{\s*phone\s*}}/gi, phone || "");
}
async function maybeCompleteCampaign(id: string) {
  const rows = await db
    .select({ pending: campaigns.pending })
    .from(campaigns)
    .where(eq(campaigns.id, id))
    .limit(1);
  if (rows[0]?.pending === 0)
    await db
      .update(campaigns)
      .set({ status: "completed", updatedAt: new Date() })
      .where(eq(campaigns.id, id));
}
