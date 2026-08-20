import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  WAMessage,
  WASocket,
} from "@whiskeysockets/baileys";

import { Boom } from "@hapi/boom";
import P from "pino";
import QRCode from "qrcode";

import { env } from "../../config/env.js";
import { db } from "../../database/client.js";
import { whatsappMessages } from "../../database/schema.js";
import { findMatchingRules } from "../../bot-rule.service.js";
import { AuthRepository } from "./auth.repository.js";
import { WhatsAppStateStore } from "./state.js";
import type { WhatsAppRuntimeState } from "./whatsapp.types.js";
import type { Server as SocketIOServer } from "socket.io";
import { dispatchWebhook } from "../../webhook.service.js";
import { resolveContactJid } from "./lid-resolver.js";

/**
 * ============================================================
 * WhatsApp Service
 * ============================================================
 *
 * Responsibilities:
 *
 * - Manage WhatsApp sessions
 * - Connect / reconnect
 * - QR code
 * - Save credentials
 * - Receive messages
 * - Resolve LID -> phone when possible
 * - Persist messages
 * - Dispatch webhook
 * - Bot rule / auto reply
 * - Send text
 * - Logout
 *
 * IMPORTANT:
 *
 * We do NOT depend on:
 *
 *   sock.signalRepository?.lidMapping
 *
 * because this is an internal implementation detail and may not
 * be available depending on the Baileys version/build.
 *
 * Instead we maintain our own runtime LID -> PN cache from
 * information that WhatsApp actually sends with messages.
 */
export class WhatsAppService {
  /**
   * Active sockets.
   */
  private readonly sockets = new Map<string, WASocket>();

  /**
   * Prevent multiple connect() calls for the same session.
   */
  private readonly connecting = new Set<string>();

  /**
   * Sessions which intentionally logged out.
   *
   * This prevents connection.update -> close from immediately
   * reconnecting after logout().
   */
  private readonly loggingOut = new Set<string>();

  /**
   * Prevent reconnect timers from being duplicated.
   */
  private readonly reconnectTimers = new Map<
    string,
    ReturnType<typeof setTimeout>
  >();

  private readonly logger = P({ level: env.LOG_LEVEL });

  private readonly auth = new AuthRepository();

  private readonly state = new WhatsAppStateStore();

  private io?: SocketIOServer;

  constructor(io?: SocketIOServer) {
    this.io = io;
  }

  // ============================================================
  // SOCKET.IO
  // ============================================================

  setSocketServer(io: SocketIOServer) {
    this.io = io;
  }

  // ============================================================
  // INITIALIZE
  // ============================================================

  async initialize() {
    // Startup is internal: reconnect every persisted session.
    const sessions = await this.auth.listAllSessions();

    this.logger.info(
      {
        count: sessions.length,
      },
      "Initializing WhatsApp sessions",
    );

    for (const session of sessions) {
      /**
       * Only reconnect sessions that have credentials.
       */
      if (session.creds) {
        void this.connectInternal(session.sessionId);
      }
    }
  }

  // ============================================================
  // SESSION
  // ============================================================

  async listSessions(userId: string) {
    return this.auth.listSessions(userId);
  }

  async createSession(userId: string, sessionId: string) {
    return this.auth.createSession(userId, sessionId);
  }

  private async assertSessionOwner(userId: string, sessionId: string) {
    const session = await this.auth.getSession(userId, sessionId);
    if (!session) {
      throw new Error("Session tidak ditemukan");
    }
    return session;
  }

  async deleteSession(userId: string, sessionId: string) {
    await this.assertSessionOwner(userId, sessionId);
    /**
     * Mark as logout first so connection.close doesn't reconnect.
     */
    this.loggingOut.add(sessionId);

    this.clearReconnectTimer(sessionId);

    await this.logoutInternal(sessionId);

    await this.auth.deleteSession(userId, sessionId);
  }

  getState(sessionId: string): WhatsAppRuntimeState {
    return this.state.get(sessionId);
  }

  async getStateForUser(
    userId: string,
    sessionId: string,
  ): Promise<WhatsAppRuntimeState> {
    await this.assertSessionOwner(userId, sessionId);
    return this.state.get(sessionId);
  }

  // ============================================================
  // CONNECT
  // ============================================================

  async connect(userId: string, sessionId: string) {
    await this.assertSessionOwner(userId, sessionId);
    return this.connectInternal(sessionId);
  }

  private async connectInternal(sessionId: string) {
    /**
     * Do not reconnect a session which was intentionally logged out.
     */
    if (this.loggingOut.has(sessionId)) {
      this.logger.debug(
        { sessionId },
        "Connect ignored because session is logging out",
      );

      return;
    }

    /**
     * Already connected.
     */
    if (this.sockets.has(sessionId)) {
      return;
    }

    /**
     * Already connecting.
     */
    if (this.connecting.has(sessionId)) {
      return;
    }

    this.connecting.add(sessionId);

    this.clearReconnectTimer(sessionId);

    try {
      const session = await this.auth.getSessionBySessionId(sessionId);
      if (!session) {
        throw new Error(`Session '${sessionId}' tidak ditemukan`);
      }

      await this.auth.updateSession(sessionId, {
        status: "connecting",
        lastError: null,
      });

      this.state.status(sessionId, "connecting");

      this.emitState(sessionId);

      // ----------------------------------------------------------
      // LOAD AUTH
      // ----------------------------------------------------------

      const authState = await this.auth.loadAuthState(sessionId);

      // ----------------------------------------------------------
      // BAILEYS VERSION
      // ----------------------------------------------------------

      const { version, isLatest } = await fetchLatestBaileysVersion();

      this.logger.info(
        {
          sessionId,
          version: version.join("."),
          isLatest,
        },
        "Creating WhatsApp socket",
      );

      // ----------------------------------------------------------
      // SOCKET
      // ----------------------------------------------------------

      const sock = makeWASocket({
        version,

        auth: authState,

        browser: Browsers.ubuntu("Chrome"),

        printQRInTerminal: false,

        markOnlineOnConnect: false,

        syncFullHistory: false,

        generateHighQualityLinkPreview: false,

        connectTimeoutMs: 60_000,

        qrTimeout: 180_000,

        logger: this.logger,
      });

      this.sockets.set(sessionId, sock);

      // ==========================================================
      // CREDENTIALS UPDATE
      // ==========================================================

      sock.ev.on("creds.update", async (updates) => {
        try {
          Object.assign(authState.creds, updates);

          await this.auth.saveCreds(sessionId, authState.creds);
        } catch (error) {
          this.logger.error(
            {
              error,
              sessionId,
            },
            "Failed to save WhatsApp credentials",
          );
        }
      });

      // ==========================================================
      // CONNECTION UPDATE
      // ==========================================================

      sock.ev.on("connection.update", async (update) => {
        try {
          const { connection, qr, lastDisconnect } = update;

          // ------------------------------------------------------
          // QR
          // ------------------------------------------------------

          if (qr) {
            this.logger.info(
              {
                sessionId,
              },
              "WhatsApp QR generated",
            );

            const qrDataUrl = await QRCode.toDataURL(qr, {
              margin: 2,
              width: 320,
            });

            this.state.set(sessionId, {
              status: "qr",
              qr,
              qrDataUrl,
              lastError: null,
            });

            await this.auth.updateSession(sessionId, {
              status: "qr",
              qr,
              lastError: null,
            });

            this.emit("whatsapp.qr", sessionId, {
              qr,
              qrDataUrl,
            });

            this.emitState(sessionId);
          }

          // ------------------------------------------------------
          // OPEN
          // ------------------------------------------------------

          if (connection === "open") {
            const user = sock.user;

            const phoneNumber = user?.id?.split(":")[0]?.split("@")[0] ?? null;

            const pushName = user?.name ?? null;

            const now = new Date();

            /**
             * Session is definitely alive.
             */
            this.connecting.delete(sessionId);

            this.state.set(sessionId, {
              status: "connected",

              qr: null,

              qrDataUrl: null,

              phoneNumber,

              pushName,

              connectedAt: now.toISOString(),

              lastConnectedAt: now.toISOString(),

              lastError: null,
            });

            await this.auth.updateSession(sessionId, {
              status: "connected",

              qr: null,

              phoneNumber,

              pushName,

              connectedAt: now,

              lastConnectedAt: now,

              lastError: null,
            });

            this.emitState(sessionId);

            this.logger.info(
              {
                sessionId,
                phoneNumber,
                pushName,
              },
              "WhatsApp connected",
            );

            void dispatchWebhook(sessionId, "session.connected", {
              sessionId,

              phoneNumber,

              pushName,

              connectedAt: now.toISOString(),
            });
          }

          // ------------------------------------------------------
          // CLOSE
          // ------------------------------------------------------

          if (connection === "close") {
            const error = lastDisconnect?.error;

            const code = (error as Boom)?.output?.statusCode;

            const loggedOut = code === DisconnectReason.loggedOut;

            const badSession = code === DisconnectReason.badSession;

            const connectionReplaced =
              code === DisconnectReason.connectionReplaced;

            const isIntentionalLogout = this.loggingOut.has(sessionId);

            const errorText =
              error?.message ?? `Connection closed (${code ?? "unknown"})`;

            this.logger.warn(
              {
                sessionId,
                code,
                loggedOut,
                badSession,
                connectionReplaced,
                isIntentionalLogout,
                error: errorText,
              },
              "WhatsApp connection closed",
            );

            // ----------------------------------------------------
            // CLEAN SOCKET
            // ----------------------------------------------------

            this.sockets.delete(sessionId);

            this.connecting.delete(sessionId);

            // ----------------------------------------------------
            // INTENTIONAL LOGOUT
            // ----------------------------------------------------

            if (isIntentionalLogout) {
              this.clearReconnectTimer(sessionId);

              this.state.set(sessionId, {
                status: "logged_out",

                qr: null,

                qrDataUrl: null,

                phoneNumber: null,

                pushName: null,

                connectedAt: null,

                lastError: null,
              });

              this.emitState(sessionId);

              return;
            }

            // ----------------------------------------------------
            // PERMANENT AUTH FAILURE
            // ----------------------------------------------------

            if (loggedOut || badSession || connectionReplaced) {
              this.clearReconnectTimer(sessionId);

              const status = loggedOut ? "logged_out" : "disconnected";

              this.state.set(sessionId, {
                status,

                qr: null,

                qrDataUrl: null,

                lastError: errorText,
              });

              await this.auth.updateSession(sessionId, {
                status,

                lastError: errorText,
              });

              this.emitState(sessionId);

              void dispatchWebhook(sessionId, "session.disconnected", {
                sessionId,

                status,

                error: errorText,
              });

              return;
            }

            // ----------------------------------------------------
            // NORMAL DISCONNECT
            // ----------------------------------------------------

            this.state.set(sessionId, {
              status: "disconnected",

              qr: null,

              qrDataUrl: null,

              lastError: errorText,
            });

            await this.auth.updateSession(sessionId, {
              status: "disconnected",

              lastError: errorText,
            });

            this.emitState(sessionId);

            void dispatchWebhook(sessionId, "session.disconnected", {
              sessionId,

              status: "disconnected",

              error: errorText,
            });

            // ----------------------------------------------------
            // RECONNECT
            // ----------------------------------------------------

            this.scheduleReconnect(sessionId);
          }
        } catch (error) {
          this.logger.error(
            {
              error,
              sessionId,
            },
            "Error handling connection.update",
          );
        }
      });

      // ==========================================================
      // MESSAGE UPSERT
      // ==========================================================

      sock.ev.on("messages.upsert", async ({ messages, type }) => {
        this.logger.debug(
          {
            sessionId,
            type,
            count: messages.length,
            groups: messages.filter(
              (message) => message?.key?.remoteJid?.endsWith("@g.us") ?? false,
            ).length,
          },
          "WhatsApp messages.upsert",
        );

        for (const message of messages) {
          /**
           * Baileys normally sends WAMessage objects.
           *
           * Still guard against malformed/undefined payloads.
           */
          if (!message || !message.key) {
            this.logger.warn(
              {
                sessionId,
              },
              "Skipping invalid WhatsApp message",
            );

            continue;
          }

          try {
            await this.handleMessage(sessionId, message, sock);
          } catch (error) {
            this.logger.error(
              {
                error,
                sessionId,
                messageId: message.key.id,
              },
              "Failed to process WhatsApp message",
            );
          }
        }
      });
    } catch (error) {
      this.sockets.delete(sessionId);

      this.connecting.delete(sessionId);

      const errorText = error instanceof Error ? error.message : String(error);

      this.logger.error(
        {
          error,
          sessionId,
        },
        "Failed to connect WhatsApp",
      );

      this.state.set(sessionId, {
        status: "disconnected",

        lastError: errorText,
      });

      try {
        await this.auth.updateSession(sessionId, {
          status: "disconnected",

          lastError: errorText,
        });
      } catch (dbError) {
        this.logger.error(
          {
            error: dbError,
            sessionId,
          },
          "Failed to update WhatsApp session state",
        );
      }

      this.emitState(sessionId);

      /**
       * Don't immediately reconnect inside catch.
       *
       * Use the same reconnect mechanism.
       */
      this.scheduleReconnect(sessionId);
    } finally {
      this.connecting.delete(sessionId);
    }
  }

  // ============================================================
  // RECONNECT
  // ============================================================

  private scheduleReconnect(sessionId: string) {
    /**
     * Do not reconnect if user intentionally logged out.
     */
    if (this.loggingOut.has(sessionId)) {
      return;
    }

    /**
     * Socket already exists.
     */
    if (this.sockets.has(sessionId)) {
      return;
    }

    /**
     * A reconnect timer already exists.
     */
    if (this.reconnectTimers.has(sessionId)) {
      return;
    }

    const delay = 3000;

    this.logger.info(
      {
        sessionId,
        delay,
      },
      "Scheduling WhatsApp reconnect",
    );

    const timer = setTimeout(() => {
      this.reconnectTimers.delete(sessionId);

      void this.connectInternal(sessionId);
    }, delay);

    this.reconnectTimers.set(sessionId, timer);
  }

  // ============================================================
  // CLEAR RECONNECT
  // ============================================================

  private clearReconnectTimer(sessionId: string) {
    const timer = this.reconnectTimers.get(sessionId);

    if (!timer) {
      return;
    }

    clearTimeout(timer);

    this.reconnectTimers.delete(sessionId);
  }

  // ============================================================
  // LOGOUT
  // ============================================================

  async logout(userId: string, sessionId: string) {
    await this.assertSessionOwner(userId, sessionId);
    return this.logoutInternal(sessionId);
  }

  private async logoutInternal(sessionId: string) {
    /**
     * Mark BEFORE calling sock.logout().
     *
     * This is important because logout() normally causes
     * connection.update -> close.
     */
    this.loggingOut.add(sessionId);

    this.clearReconnectTimer(sessionId);

    const sock = this.sockets.get(sessionId);

    if (sock) {
      try {
        await sock.logout();
      } catch (error) {
        this.logger.warn(
          {
            error,
            sessionId,
          },
          "WhatsApp logout returned an error",
        );
      }

      this.sockets.delete(sessionId);
    }

    this.connecting.delete(sessionId);

    /**
     * Remove Baileys authentication state.
     */
    await this.auth.clearAuth(sessionId);

    this.state.set(sessionId, {
      status: "logged_out",

      qr: null,

      qrDataUrl: null,

      phoneNumber: null,

      pushName: null,

      connectedAt: null,

      lastError: null,
    });

    this.emitState(sessionId);
  }

  // ============================================================
  // RESET LOGOUT FLAG
  // ============================================================

  /**
   * Call this before connecting a session again after logout,
   * if your API supports reconnecting an intentionally logged-out
   * session.
   */
  allowReconnect(sessionId: string) {
    this.loggingOut.delete(sessionId);
  }

  // ============================================================
  // SEND TEXT
  // ============================================================

  async sendText(userId: string, sessionId: string, jid: string, text: string) {
    await this.assertSessionOwner(userId, sessionId);

    const sock = this.sockets.get(sessionId);

    if (!sock) {
      throw new Error("WhatsApp belum terhubung");
    }

    const target = jid?.trim();

    if (!target) {
      throw new Error("JID WhatsApp tidak boleh kosong");
    }

    const body = text?.trim();

    if (!body) {
      throw new Error("Pesan tidak boleh kosong");
    }

    const isGroup = target.endsWith("@g.us");
    const isPrivate = target.endsWith("@s.whatsapp.net");
    const isLid = target.endsWith("@lid");

    if (!isGroup && !isPrivate && !isLid) {
      throw new Error(
        "Format JID WhatsApp tidak valid. Gunakan @s.whatsapp.net, @g.us, atau @lid",
      );
    }

    this.logger.info(
      {
        sessionId,
        jid: target,
        isGroup,
      },
      "Sending WhatsApp message",
    );

    return sock.sendMessage(target, {
      text: body,
    });
  }

  // ============================================================
  // HANDLE MESSAGE
  // ============================================================

  private async handleMessage(
    sessionId: string,
    message: WAMessage,
    sock: WASocket,
  ) {
    /**
     * Defensive guard.
     */
    if (!message || !message.key) {
      return;
    }

    const messageId = message.key.id;

    if (!messageId) {
      return;
    }

    const remoteJid = message.key.remoteJid ?? null;
    const participant = message.key.participant ?? null;

    // WhatsApp group messages use:
    //   remoteJid  = <group-id>@g.us
    //   participant = <sender>@s.whatsapp.net (when available)
    //
    // IMPORTANT:
    // Never replace a group JID with participant/phone JID.
    const isGroup = remoteJid?.endsWith("@g.us") ?? false;
    const isBroadcast = remoteJid?.endsWith("@broadcast") ?? false;
    const isPrivate = remoteJid?.endsWith("@s.whatsapp.net") ?? false;

    // ==========================================================
    // RESOLVE LID
    // ==========================================================

    const contact = resolveContactJid(message);

    console.log("[WhatsApp] Contact resolved", {
      remoteJid: message.key.remoteJid ?? null,

      phoneJid: contact.phoneJid,

      participant: message.key.participant ?? null,

      phone: contact.phone,

      // phoneJid: contact.phoneJid,

      lid: contact.lid,
    });

    /**
     * This is the JID we use for external systems / database.
     *
     * If PN mapping exists:
     *
     *   628123456789@s.whatsapp.net
     *
     * Otherwise:
     *
     *   123456789@lid
     *
     * IMPORTANT:
     *
     * We still use original remoteJid when sending reply.
     */
    const resolvedJid =
      isGroup || isBroadcast
        ? remoteJid
        : (contact.phoneJid ?? contact.originalJid ?? remoteJid);

    const phoneJid = contact.phoneJid ?? null;

    const phone = contact.phone ?? null;

    this.logger.debug(
      {
        sessionId,

        messageId,

        remoteJid,
        participant,
        resolvedJid,
        phoneJid,
        phone,
        isGroup,
        isPrivate,
        isBroadcast,
      },
      "Resolved WhatsApp contact",
    );

    // ==========================================================
    // MESSAGE TEXT
    // ==========================================================

    const text =
      message.message?.conversation ??
      message.message?.extendedTextMessage?.text ??
      message.message?.imageMessage?.caption ??
      message.message?.videoMessage?.caption ??
      null;

    // ==========================================================
    // MESSAGE TYPE
    // ==========================================================

    const messageType = message.message
      ? (Object.keys(message.message)[0] ?? null)
      : null;

    // ==========================================================
    // TIMESTAMP
    // ==========================================================

    const timestamp = message.messageTimestamp
      ? new Date(Number(message.messageTimestamp) * 1000)
      : new Date();

    // ==========================================================
    // PERSIST MESSAGE
    // ==========================================================

    try {
      await db
        .insert(whatsappMessages)
        .values({
          sessionId,

          messageId,

          /**
           * Store resolved JID when available.
           *
           * If no mapping is available, original @lid remains.
           */
          // Keep @g.us for group conversations.
          // For private LID chats use the resolved PN when available.
          remoteJid: resolvedJid,

          /**
           * Keep original participant.
           */
          participant,

          fromMe: Boolean(message.key.fromMe),

          senderName: message.pushName ?? null,

          messageType,

          text,

          rawMessage: message.message ?? null,

          messageTimestamp: timestamp,
        })
        .onConflictDoNothing();
    } catch (error) {
      this.logger.error(
        {
          error,
          sessionId,
          messageId,
        },
        "Failed to persist WhatsApp message",
      );
    }

    // ==========================================================
    // SOCKET.IO EVENT
    // ==========================================================

    this.emit("whatsapp.message", sessionId, {
      messageId,

      /**
       * Prefer resolved PN for application layer.
       */
      remoteJid: resolvedJid,

      /**
       * Keep original WhatsApp JID too.
       */
      originalJid: contact.originalJid,

      phone,

      phoneJid,

      participant,

      isGroup,

      isPrivate,

      groupJid: isGroup ? remoteJid : null,

      fromMe: Boolean(message.key.fromMe),

      senderName: message.pushName ?? null,

      text,

      messageType,

      timestamp: timestamp.toISOString(),
    });

    // ==========================================================
    // WEBHOOK
    // ==========================================================

    void dispatchWebhook(
      sessionId,

      message.key.fromMe ? "message.sent" : "message.received",

      {
        sessionId,

        messageId,

        remoteJid: resolvedJid,

        originalJid: contact.originalJid,

        phone,

        phoneJid,

        participant,

        isGroup,

        isPrivate,

        groupJid: isGroup ? remoteJid : null,

        fromMe: Boolean(message.key.fromMe),

        senderName: message.pushName ?? null,

        text,

        messageType,

        timestamp: timestamp.toISOString(),
      },
    );

    // ==========================================================
    // BOT
    // ==========================================================

    /**
     * Don't process our own message.
     */
    if (message.key.fromMe) {
      return;
    }

    /**
     * No text.
     */
    if (!text?.trim()) {
      return;
    }

    /**
     * We must have original WhatsApp JID for reply.
     */
    if (!remoteJid) {
      return;
    }

    /**
     * Don't bot-reply to groups.
     */
    if (remoteJid.endsWith("@g.us") || remoteJid.endsWith("@broadcast")) {
      return;
    }

    try {
      const rules = await findMatchingRules(sessionId, text);

      let replied = false;

      // ========================================================
      // RULES
      // ========================================================

      for (const rule of rules) {
        const response = rule.response
          .replaceAll("{{name}}", message.pushName ?? "")
          .replaceAll("{{phone}}", phone ?? remoteJid.split("@")[0] ?? "");

        /**
         * IMPORTANT:
         *
         * Send using original remoteJid.
         *
         * Don't blindly replace:
         *
         *   123@lid
         *
         * with:
         *
         *   628xxx@s.whatsapp.net
         *
         * because Baileys/WhatsApp may require the original
         * addressing mode.
         */
        await sock.sendMessage(remoteJid, {
          text: response,
        });

        this.emit("whatsapp.bot.reply", sessionId, {
          remoteJid,

          resolvedJid,

          phone,

          ruleId: rule.id,

          ruleName: rule.name,

          text: response,
        });

        void dispatchWebhook(sessionId, "bot.reply", {
          sessionId,

          remoteJid,

          resolvedJid,

          phone,

          ruleId: rule.id,

          ruleName: rule.name,

          text: response,
        });

        replied = true;

        if (rule.stopProcessing) {
          break;
        }
      }

      // ========================================================
      // FALLBACK AUTO REPLY
      // ========================================================

      if (!replied && env.AUTO_REPLY_ENABLED) {
        await sock.sendMessage(remoteJid, {
          text: env.AUTO_REPLY_TEXT,
        });

        this.emit("whatsapp.bot.reply", sessionId, {
          remoteJid,

          resolvedJid,

          phone,

          ruleId: null,

          ruleName: "fallback",

          text: env.AUTO_REPLY_TEXT,
        });

        void dispatchWebhook(sessionId, "bot.reply", {
          sessionId,

          remoteJid,

          resolvedJid,

          phone,

          ruleId: null,

          ruleName: "fallback",

          text: env.AUTO_REPLY_TEXT,
        });
      }
    } catch (error) {
      this.logger.error(
        {
          error,
          sessionId,
          remoteJid,
          messageId,
        },
        "Failed to process WhatsApp bot reply",
      );
    }
  }

  // ============================================================
  // RESOLVE CONTACT
  // ============================================================

  /**
   * Resolve a WAMessage using the standalone LID resolver.
   *
   * IMPORTANT:
   * - Pass the complete WAMessage.
   * - Do not pass sock or message.key separately.
   * - The resolver handles remoteJid, remoteJidAlt,
   *   participant, participantAlt and LID/PN fallbacks.
   */
  private resolveMessageContact(message: WAMessage) {
    return resolveContactJid(message);
  }

  // ============================================================
  // EMIT
  // ============================================================

  private emit(event: string, sessionId: string, payload: unknown) {
    this.io?.to(`whatsapp:${sessionId}`).emit(
      event,
      event === "whatsapp.state"
        ? {
            sessionId,

            ...(payload as object),
          }
        : payload,
    );
  }

  // ============================================================
  // EMIT STATE
  // ============================================================

  private emitState(sessionId: string) {
    this.emit("whatsapp.state", sessionId, this.state.get(sessionId));
  }
}
