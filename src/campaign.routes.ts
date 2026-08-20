import { Router } from "express";
import { z } from "zod";

import { authMiddleware, getUser } from "./auth.js";

import {
  cancelCampaign,
  createCampaign,
  createContact,
  deleteContact,
  deleteTemplate,
  getCampaign,
  listCampaigns,
  listContacts,
  listTemplates,
  saveTemplate,
} from "./campaign.service.js";

const router = Router();

router.use(authMiddleware);

const session = z.string().min(1).max(100);

const sessionId = (req: Parameters<Parameters<typeof router.get>[1]>[0]) =>
  session.parse(req.params.sessionId);

/**
 * Contacts
 */

router.get("/:sessionId/contacts", async (req, res, next) => {
  try {
    const user = getUser(req);
    const sid = session.parse(req.params.sessionId);

    const data = await listContacts(user.id, sid);

    return res.json({
      data,
    });
  } catch (error) {
    next(error);
  }
});

router.post("/:sessionId/contacts", async (req, res, next) => {
  try {
    const user = getUser(req);

    const sid = session.parse(req.params.sessionId);

    const body = z
      .object({
        phone: z.string().min(8),
        name: z.string().max(150).optional(),
        tags: z.array(z.string().max(50)).optional(),
      })
      .parse(req.body);

    const data = await createContact(user.id, sid, body);

    return res.status(201).json({
      data,
    });
  } catch (error) {
    next(error);
  }
});

router.delete("/:sessionId/contacts/:id", async (req, res, next) => {
  try {
    const user = getUser(req);

    const sid = session.parse(req.params.sessionId);

    await deleteContact(user.id, sid, String(req.params.id));

    return res.json({
      message: "Contact dihapus",
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Templates
 */

router.get("/:sessionId/templates", async (req, res, next) => {
  try {
    const user = getUser(req);

    const sid = session.parse(req.params.sessionId);

    const data = await listTemplates(user.id, sid);

    return res.json({
      data,
    });
  } catch (error) {
    next(error);
  }
});

router.post("/:sessionId/templates", async (req, res, next) => {
  try {
    const user = getUser(req);

    const sid = session.parse(req.params.sessionId);

    const body = z
      .object({
        id: z.string().uuid().optional(),
        name: z.string().min(1).max(150),
        body: z.string().min(1).max(20000),
        mediaUrl: z.string().url().nullable().optional(),
        active: z.boolean().optional(),
      })
      .parse(req.body);

    const data = await saveTemplate(user.id, sid, body);

    return res.status(body.id ? 200 : 201).json({
      data,
    });
  } catch (error) {
    next(error);
  }
});

router.delete("/:sessionId/templates/:id", async (req, res, next) => {
  try {
    const user = getUser(req);

    const sid = session.parse(req.params.sessionId);

    await deleteTemplate(user.id, sid, String(req.params.id));

    return res.json({
      message: "Template dihapus",
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Campaigns
 */

router.get("/:sessionId", async (req, res, next) => {
  try {
    const user = getUser(req);

    const sid = session.parse(req.params.sessionId);

    const data = await listCampaigns(user.id, sid);

    return res.json({
      data,
    });
  } catch (error) {
    next(error);
  }
});

router.get("/:sessionId/:id", async (req, res, next) => {
  try {
    const user = getUser(req);

    const sid = session.parse(req.params.sessionId);

    const data = await getCampaign(user.id, sid, String(req.params.id));

    if (!data) {
      return res.status(404).json({
        message: "Campaign tidak ditemukan",
      });
    }

    return res.json({
      data,
    });
  } catch (error) {
    next(error);
  }
});

router.post("/:sessionId", async (req, res, next) => {
  try {
    const user = getUser(req);

    const sid = session.parse(req.params.sessionId);

    const body = z
      .object({
        name: z.string().min(1).max(180),
        message: z.string().min(1).max(20000),
        mediaUrl: z.string().url().nullable().optional(),
        recipientIds: z.array(z.string().uuid()).optional(),
        recipients: z
          .array(
            z.object({
              phone: z.string().min(8),
              name: z.string().max(150).optional(),
            }),
          )
          .optional(),
        spacingMs: z.number().int().min(1000).max(600000).default(1500),
        scheduledAt: z.coerce.date().optional(),
      })
      .parse(req.body);

    const campaign = await createCampaign(user.id, {
      sessionId: sid,
      ...body,
    });

    return res.status(201).json({
      data: campaign,
    });
  } catch (error) {
    next(error);
  }
});

router.post("/:sessionId/:id/cancel", async (req, res, next) => {
  try {
    const user = getUser(req);

    const sid = session.parse(req.params.sessionId);

    const campaign = await cancelCampaign(user.id, sid, String(req.params.id));

    if (!campaign) {
      return res.status(404).json({
        message: "Campaign tidak dapat dibatalkan",
      });
    }

    return res.json({
      data: campaign,
    });
  } catch (error) {
    next(error);
  }
});

export function createCampaignRouter() {
  return router;
}
