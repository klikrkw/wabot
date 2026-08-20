import type { Request, Response } from "express";
import { z } from "zod";
import type { WhatsAppService } from "./whatsapp.service.js";
import { getUser } from "../../auth.js";

const sessionSchema = z.object({
  sessionId: z
    .string()
    .regex(
      /^[a-zA-Z0-9_-]{2,100}$/,
      "sessionId hanya boleh huruf, angka, _ dan -",
    ),
});

const sendSchema = z.object({
  jid: z.string().min(5),
  text: z.string().min(1).max(10000),
});

export class WhatsAppController {
  constructor(private readonly service: WhatsAppService) {}

  sessions = async (req: Request, res: Response) => {
    const user = getUser(req);
    const data = await this.service.listSessions(user.id);
    return res.json({ data });
  };

  createSession = async (req: Request, res: Response) => {
    const user = getUser(req);
    const body = sessionSchema.parse(req.body);
    const data = await this.service.createSession(user.id, body.sessionId);
    return res.status(201).json({ message: "Session dibuat", data });
  };

  deleteSession = async (req: Request, res: Response) => {
    const user = getUser(req);
    await this.service.deleteSession(user.id, String(req.params.sessionId));
    return res.json({ message: "Session dihapus" });
  };

  status = async (req: Request, res: Response) => {
    const user = getUser(req);
    const data = await this.service.getStateForUser(
      user.id,
      String(req.params.sessionId),
    );
    return res.json({ data });
  };

  connect = async (req: Request, res: Response) => {
    const user = getUser(req);
    await this.service.connect(user.id, String(req.params.sessionId));
    return res.json({
      message: "Connection process started",
      data: await this.service.getStateForUser(
        user.id,
        String(req.params.sessionId),
      ),
    });
  };

  logout = async (req: Request, res: Response) => {
    const user = getUser(req);
    await this.service.logout(user.id, String(req.params.sessionId));
    return res.json({ message: "Logged out" });
  };

  send = async (req: Request, res: Response) => {
    const user = getUser(req);
    const body = sendSchema.parse(req.body);
    const result = await this.service.sendText(
      user.id,
      String(req.params.sessionId),
      body.jid,
      body.text,
    );
    return res.json({ message: "Message sent", data: result });
  };
}
