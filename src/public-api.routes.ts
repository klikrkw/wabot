import { Router } from "express";
import { z } from "zod";
import { apiTokenMiddleware } from "./api-token.js";
import type { WhatsAppService } from "./modules/whatsapp/whatsapp.service.js";
import { listChats, listMessages } from "./chat.service.js";
import { dashboardAnalytics } from "./analytics.service.js";

export function createPublicApiRouter(service: WhatsAppService) {
  const router = Router();
  router.use(apiTokenMiddleware);
  // router.get('/sessions',async(_req,res)=>res.json({data:await service.listSessions()}));
  router.get("/sessions", async (req, res) => {
    const user = req.user;

    if (!user) {
      return res.status(401).json({
        message: "Authentication required",
      });
    }

    const data = await service.listSessions(user.id);

    return res.json({
      data,
    });
  });
  router.get("/:sessionId/status", async (req, res) =>
    res.json({
      data: service.getState(z.string().parse(req.params.sessionId)),
    }),
  );
  router.post("/:sessionId/send", async (req, res) => {
    const user = req.user;

    if (!user) {
      return res.status(401).json({
        message: "Authentication required",
      });
    }

    const sid = z.string().parse(req.params.sessionId);

    const b = z
      .object({
        jid: z.string().min(5),
        text: z.string().min(1).max(20000),
      })
      .parse(req.body);

    const result = await service.sendText(user.id, sid, b.jid, b.text);

    return res.json({
      data: {
        sent: true,
        result,
      },
    });
  });
  router.get("/:sessionId/chats", async (req, res) => {
    const sid = z.string().parse(req.params.sessionId);
    const q = z
      .object({
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(1).max(100).default(30),
      })
      .parse(req.query);
    res.json({ data: await listChats(sid, q.page, q.pageSize) });
  });
  router.get("/:sessionId/chats/:jid/messages", async (req, res) => {
    const sid = z.string().parse(req.params.sessionId);
    const q = z
      .object({
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(1).max(100).default(50),
      })
      .parse(req.query);
    res.json({
      data: await listMessages(sid, req.params.jid, q.page, q.pageSize),
    });
  });
  router.get("/:sessionId/analytics", async (req, res) => {
    const q = z
      .object({
        from: z.coerce.date().optional(),
        to: z.coerce.date().optional(),
      })
      .parse(req.query);
    res.json({
      data: await dashboardAnalytics(
        z.string().parse(req.params.sessionId),
        q.from,
        q.to,
      ),
    });
  });
  return router;
}
