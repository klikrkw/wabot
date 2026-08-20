import { Router } from "express";
import { z } from "zod";

import { authMiddleware, getUser } from "./auth.js";

import { messageQueue, queueBroadcast, queueSend } from "./queue.js";

import type { SendMessageJob, BroadcastJob } from "./queue.js";

const router = Router();

router.use(authMiddleware);

const sessionSchema = z.string().min(1).max(100);

const jidSchema = z.string().min(5).max(255);

const sendSchema = z.object({
  sessionId: sessionSchema,
  jid: jidSchema,
  text: z.string().min(1).max(10000),
  runAt: z.coerce.date().optional(),
});

const broadcastSchema = z.object({
  sessionId: sessionSchema,
  recipients: z.array(jidSchema).min(1).max(10000),
  text: z.string().min(1).max(10000),
  spacingMs: z.number().int().min(0).max(600000).default(1500),
  runAt: z.coerce.date().optional(),
});

const schedulerSchema = z
  .object({
    schedulerId: z.string().min(1).max(150),
    sessionId: sessionSchema,
    jid: jidSchema,
    text: z.string().min(1).max(10000),
    everyMs: z.number().int().min(1000).optional(),
    pattern: z.string().min(5).optional(),
  })
  .refine((x) => Boolean(x.everyMs || x.pattern), {
    message: "everyMs atau pattern wajib diisi",
  });

/**
 * Job ownership
 *
 * Semua job baru harus memiliki userId.
 * Job lama yang tidak memiliki userId tidak
 * akan ditampilkan kepada user.
 */
function isOwnedByUser(jobData: unknown, userId: string): boolean {
  if (!jobData || typeof jobData !== "object") {
    return false;
  }

  const data = jobData as {
    userId?: unknown;
  };

  return data.userId === userId;
}

/**
 * Namespace scheduler berdasarkan user.
 *
 * Contoh:
 * user A + "daily-report"
 * => "user:<uuid>:daily-report"
 *
 * user B dapat menggunakan schedulerId
 * "daily-report" tanpa bentrok.
 */
function schedulerKey(userId: string, schedulerId: string): string {
  return `user:${userId}:${schedulerId}`;
}

/**
 * GET /jobs
 *
 * Hanya menampilkan queue job milik
 * user yang sedang login.
 */
router.get("/jobs", async (req, res, next) => {
  try {
    const user = getUser(req);

    const jobs = await messageQueue.getJobs(
      ["waiting", "active", "delayed", "completed", "failed"],
      0,
      99,
      true,
    );

    const data = jobs
      .filter((job) => isOwnedByUser(job.data, user.id))
      .map((job) => ({
        id: job.id,
        name: job.name,
        state: job.finishedOn
          ? "completed"
          : job.failedReason
            ? "failed"
            : job.processedOn
              ? "active"
              : job.delay
                ? "delayed"
                : "waiting",
        data: job.data,
        progress: job.progress,
        failedReason: job.failedReason,
        createdAt: job.timestamp,
      }));

    return res.json({
      data,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /send
 */
router.post("/send", async (req, res, next) => {
  try {
    const user = getUser(req);

    const body = sendSchema.parse(req.body);

    const delay = body.runAt
      ? Math.max(0, body.runAt.getTime() - Date.now())
      : 0;

    const data: SendMessageJob = {
      userId: user.id,
      sessionId: body.sessionId,
      jid: body.jid,
      text: body.text,
    };

    const job = await queueSend(data, delay);

    return res.status(202).json({
      data: {
        jobId: job.id,
        delay,
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /broadcast
 */
router.post("/broadcast", async (req, res, next) => {
  try {
    const user = getUser(req);

    const body = broadcastSchema.parse(req.body);

    const delay = body.runAt
      ? Math.max(0, body.runAt.getTime() - Date.now())
      : 0;

    const data: BroadcastJob = {
      userId: user.id,
      sessionId: body.sessionId,
      recipients: body.recipients,
      text: body.text,
      spacingMs: body.spacingMs,
    };

    const job = await queueBroadcast(data, delay);

    return res.status(202).json({
      data: {
        jobId: job.id,
        recipients: body.recipients.length,
        delay,
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * DELETE /jobs/:id
 *
 * User hanya boleh menghapus job
 * miliknya sendiri.
 */
router.delete("/jobs/:id", async (req, res, next) => {
  try {
    const user = getUser(req);

    const job = await messageQueue.getJob(String(req.params.id));

    if (!job) {
      return res.status(404).json({
        message: "Job tidak ditemukan",
      });
    }

    if (!isOwnedByUser(job.data, user.id)) {
      return res.status(404).json({
        message: "Job tidak ditemukan",
      });
    }

    await job.remove();

    return res.json({
      message: "Job dihapus",
    });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /schedulers
 */
router.post("/schedulers", async (req, res, next) => {
  try {
    const user = getUser(req);

    const body = schedulerSchema.parse(req.body);

    const repeat = body.everyMs
      ? {
          every: body.everyMs,
        }
      : {
          pattern: body.pattern!,
        };

    const key = schedulerKey(user.id, body.schedulerId);

    await messageQueue.upsertJobScheduler(key, repeat, {
      name: "send-text",
      data: {
        userId: user.id,
        sessionId: body.sessionId,
        jid: body.jid,
        text: body.text,
      } satisfies SendMessageJob,
    });

    return res.status(201).json({
      message: "Scheduler disimpan",
      schedulerId: body.schedulerId,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /schedulers
 *
 * BullMQ scheduler API tidak menyediakan
 * filter arbitrary userId pada data scheduler,
 * jadi kita namespace ID berdasarkan user.
 */
router.get("/schedulers", async (req, res, next) => {
  try {
    const user = getUser(req);

    const prefix = `user:${user.id}:`;

    const schedulers = await messageQueue.getJobSchedulers(0, 99, true);

    const data = schedulers.filter((scheduler) =>
      scheduler.id?.startsWith(prefix),
    );

    return res.json({
      data,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * DELETE /schedulers/:id
 */
router.delete("/schedulers/:id", async (req, res, next) => {
  try {
    const user = getUser(req);

    const key = schedulerKey(user.id, String(req.params.id));

    const removed = await messageQueue.removeJobScheduler(key);

    return res.json({
      removed,
    });
  } catch (error) {
    next(error);
  }
});

export function createQueueRouter() {
  return router;
}
