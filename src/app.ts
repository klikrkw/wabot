import express from "express";
import cookieParser from "cookie-parser";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WhatsAppController } from "./modules/whatsapp/whatsapp.controller.js";
import { createWhatsAppRouter } from "./modules/whatsapp/whatsapp.routes.js";
import { WhatsAppService } from "./modules/whatsapp/whatsapp.service.js";
import { createAuthRouter } from "./auth.routes.js";
import { createChatRouter } from "./chat.routes.js";
import { createBotRuleRouter } from "./bot-rule.routes.js";
import { createQueueRouter } from "./queue.routes.js";
import { createCampaignRouter } from "./campaign.routes.js";
import { createAnalyticsRouter } from "./analytics.routes.js";
import { createApiTokenRouter } from "./api-token.routes.js";
import { createWebhookRouter } from "./webhook.routes.js";
import { createPublicApiRouter } from "./public-api.routes.js";
import usersRoutes from "./users/users.routes.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export function createApp(service: WhatsAppService) {
  const app = express();
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());
  app.use(express.static(path.resolve(__dirname, "../public")));
  app.get("/health", (_req, res) =>
    res.json({ status: "ok", service: "whatsapp-bot" }),
  );
  app.use("/api/auth", createAuthRouter());
  app.use(
    "/api/whatsapp",
    createWhatsAppRouter(new WhatsAppController(service)),
  );
  app.use("/api/chat", createChatRouter());
  app.use("/api/bot-rules", createBotRuleRouter());
  app.use("/api/queue", createQueueRouter());
  app.use("/api/campaigns", createCampaignRouter());
  app.use("/api/analytics", createAnalyticsRouter());
  app.use("/api/api-tokens", createApiTokenRouter());
  app.use("/api/webhooks", createWebhookRouter());
  app.use("/api/v1", createPublicApiRouter(service));
  app.use("/api/users", usersRoutes);

  app.use(
    (
      error: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      console.error(error);
      const message =
        error instanceof Error ? error.message : "Internal server error";
      const status =
        error instanceof Error && error.name === "ZodError" ? 400 : 500;
      res.status(status).json({ message });
    },
  );
  return app;
}
