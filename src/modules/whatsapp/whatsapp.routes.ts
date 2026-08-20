import { Router } from "express";
import { WhatsAppController } from "./whatsapp.controller.js";
import { authMiddleware, requireRole } from "../../auth.js";
export function createWhatsAppRouter(controller: WhatsAppController) {
  const router = Router();
  router.use(authMiddleware);
  router.get("/sessions", controller.sessions);
  router.post(
    "/sessions",
    requireRole("admin", "user"),
    controller.createSession,
  );
  router.delete(
    "/sessions/:sessionId",
    requireRole("admin", "user"),
    controller.deleteSession,
  );
  router.get("/:sessionId/status", controller.status);
  router.post("/:sessionId/connect", controller.connect);
  router.post("/:sessionId/logout", controller.logout);
  router.post("/:sessionId/send", controller.send);
  return router;
}
