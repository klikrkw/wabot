import { Router } from "express";
import { z } from "zod";
import { authMiddleware } from "./auth.js";
import { listChats, listMessages } from "./chat.service.js";
export function createChatRouter() {
  const r = Router();
  r.use(authMiddleware);
  r.get("/:sessionId/chats", async (req, res) => {
    const q = z
      .object({
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(1).max(100).default(30),
      })
      .parse(req.query);
    res.json({
      data: await listChats(String(req.params.sessionId), q.page, q.pageSize),
    });
  });
  r.get("/:sessionId/chats/:remoteJid/messages", async (req, res) => {
    const q = z
      .object({
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(1).max(100).default(50),
      })
      .parse(req.query);
    res.json({
      data: await listMessages(
        String(req.params.sessionId),
        String(req.params.remoteJid),
        q.page,
        q.pageSize,
      ),
    });
  });
  return r;
}
