import {
  pgTable,
  uuid,
  varchar,
  text,
  jsonb,
  timestamp,
  uniqueIndex,
  index,
  primaryKey,
  boolean,
  integer,
  unique,
} from "drizzle-orm/pg-core";

export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    username: varchar("username", { length: 100 }).notNull(),
    passwordHash: text("password_hash").notNull(),
    displayName: varchar("display_name", { length: 150 }).notNull(),
    role: varchar("role", { length: 30 }).notNull().default("operator"),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    usernameUnique: uniqueIndex("users_username_uq").on(table.username),
  }),
);

export const authSessions = pgTable(
  "auth_sessions",
  {
    id: varchar("id", { length: 128 }).primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({ userIdx: index("auth_sessions_user_idx").on(table.userId) }),
);

export const whatsappSessions = pgTable(
  "whatsapp_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: varchar("session_id", { length: 100 }).notNull(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, {
        onDelete: "cascade",
      }),
    phoneNumber: varchar("phone_number", { length: 30 }),
    pushName: varchar("push_name", { length: 150 }),
    status: varchar("status", { length: 30 }).notNull().default("idle"),
    creds: jsonb("creds"),
    qr: text("qr"),
    connectedAt: timestamp("connected_at", { withTimezone: true }),
    lastConnectedAt: timestamp("last_connected_at", { withTimezone: true }),
    lastError: text("last_error"),
    autoReplyEnabled: boolean("auto_reply_enabled").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    sessionUnique: uniqueIndex("whatsapp_sessions_session_id_uq").on(
      table.sessionId,
    ),
  }),
);

export const whatsappAuthKeys = pgTable(
  "whatsapp_auth_keys",
  {
    sessionId: varchar("session_id", { length: 100 }).notNull(),
    keyType: varchar("key_type", { length: 100 }).notNull(),
    keyId: varchar("key_id", { length: 255 }).notNull(),
    value: jsonb("value").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.sessionId, table.keyType, table.keyId] }),
    lookup: index("whatsapp_auth_keys_lookup_idx").on(
      table.sessionId,
      table.keyType,
    ),
  }),
);

export const whatsappMessages = pgTable(
  "whatsapp_messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: varchar("session_id", { length: 100 }).notNull(),
    messageId: varchar("message_id", { length: 255 }).notNull(),
    remoteJid: varchar("remote_jid", { length: 255 }),
    participant: varchar("participant", { length: 255 }),
    fromMe: boolean("from_me").notNull().default(false),
    senderName: varchar("sender_name", { length: 255 }),
    messageType: varchar("message_type", { length: 100 }),
    text: text("text"),
    rawMessage: jsonb("raw_message"),
    messageTimestamp: timestamp("message_timestamp", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    messageUnique: uniqueIndex("whatsapp_messages_session_message_uq").on(
      table.sessionId,
      table.messageId,
    ),
    sessionIdx: index("whatsapp_messages_session_idx").on(table.sessionId),
    chatIdx: index("whatsapp_messages_chat_idx").on(
      table.sessionId,
      table.remoteJid,
      table.messageTimestamp,
    ),
  }),
);

export const botRules = pgTable(
  "bot_rules",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: varchar("session_id", { length: 100 }).notNull(),
    name: varchar("name", { length: 150 }).notNull(),
    priority: integer("priority").notNull().default(100),
    matchType: varchar("match_type", { length: 30 })
      .notNull()
      .default("contains"),
    pattern: text("pattern").notNull(),
    response: text("response").notNull(),
    active: boolean("active").notNull().default(true),
    stopProcessing: boolean("stop_processing").notNull().default(true),
    daysOfWeek: jsonb("days_of_week"),
    startTime: varchar("start_time", { length: 5 }),
    endTime: varchar("end_time", { length: 5 }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    sessionIdx: index("bot_rules_session_idx").on(table.sessionId),
    activeIdx: index("bot_rules_active_idx").on(table.sessionId, table.active),
  }),
);

export const contacts = pgTable(
  "contacts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: varchar("session_id", { length: 100 }).notNull(),
    phone: varchar("phone", { length: 30 }).notNull(),
    name: varchar("name", { length: 150 }),
    tags: jsonb("tags").$type<string[]>().default([]),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    phoneIdx: uniqueIndex("contacts_session_phone_uq").on(
      table.sessionId,
      table.phone,
    ),
    sessionIdx: index("contacts_session_idx").on(table.sessionId),
  }),
);

export const messageTemplates = pgTable(
  "message_templates",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: varchar("session_id", { length: 100 }).notNull(),
    name: varchar("name", { length: 150 }).notNull(),
    body: text("body").notNull(),
    mediaUrl: text("media_url"),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    sessionIdx: index("message_templates_session_idx").on(table.sessionId),
  }),
);

export const campaigns = pgTable(
  "campaigns",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: varchar("session_id", { length: 100 }).notNull(),
    name: varchar("name", { length: 180 }).notNull(),
    message: text("message").notNull(),
    mediaUrl: text("media_url"),
    status: varchar("status", { length: 30 }).notNull().default("draft"),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
    spacingMs: integer("spacing_ms").notNull().default(1500),
    total: integer("total").notNull().default(0),
    sent: integer("sent").notNull().default(0),
    failed: integer("failed").notNull().default(0),
    pending: integer("pending").notNull().default(0),
    createdBy: uuid("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    sessionIdx: index("campaigns_session_idx").on(table.sessionId),
    statusIdx: index("campaigns_status_idx").on(table.status),
  }),
);

export const campaignRecipients = pgTable(
  "campaign_recipients",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id").references(() => contacts.id, {
      onDelete: "set null",
    }),
    phone: varchar("phone", { length: 30 }).notNull(),
    name: varchar("name", { length: 150 }),
    status: varchar("status", { length: 30 }).notNull().default("pending"),
    jobId: varchar("job_id", { length: 180 }),
    error: text("error"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    campaignIdx: index("campaign_recipients_campaign_idx").on(table.campaignId),
    statusIdx: index("campaign_recipients_status_idx").on(
      table.campaignId,
      table.status,
    ),
  }),
);

export const apiTokens = pgTable(
  "api_tokens",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 120 }).notNull(),
    tokenHash: varchar("token_hash", { length: 128 }).notNull().unique(),
    tokenPrefix: varchar("token_prefix", { length: 16 }).notNull(),
    active: boolean("active").notNull().default(true),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    userIdx: index("api_tokens_user_idx").on(table.userId),
    activeIdx: index("api_tokens_active_idx").on(table.active),
  }),
);

export const webhooks = pgTable(
  "webhooks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: varchar("session_id", { length: 100 }).notNull(),
    name: varchar("name", { length: 150 }).notNull(),
    url: text("url").notNull(),
    secret: varchar("secret", { length: 255 }),
    events: jsonb("events").$type<string[]>().notNull().default([]),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    sessionIdx: index("webhooks_session_idx").on(table.sessionId),
    activeIdx: index("webhooks_active_idx").on(table.sessionId, table.active),
  }),
);

export const webhookDeliveries = pgTable(
  "webhook_deliveries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    webhookId: uuid("webhook_id")
      .notNull()
      .references(() => webhooks.id, { onDelete: "cascade" }),
    event: varchar("event", { length: 100 }).notNull(),
    payload: jsonb("payload").notNull(),
    status: varchar("status", { length: 30 }).notNull().default("pending"),
    responseStatus: integer("response_status"),
    responseBody: text("response_body"),
    attempts: integer("attempts").notNull().default(0),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    webhookIdx: index("webhook_deliveries_webhook_idx").on(table.webhookId),
    statusIdx: index("webhook_deliveries_status_idx").on(table.status),
  }),
);

export const whatsappContactMappings = pgTable(
  "whatsapp_contact_mappings",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    sessionId: varchar("session_id", {
      length: 100,
    }).notNull(),

    lid: varchar("lid", {
      length: 100,
    }).notNull(),

    phone: varchar("phone", {
      length: 30,
    }),

    lidJid: varchar("lid_jid", {
      length: 150,
    }).notNull(),

    phoneJid: varchar("phone_jid", {
      length: 150,
    }),

    createdAt: timestamp("created_at").defaultNow().notNull(),

    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => ({
    sessionLidUnique: unique().on(table.sessionId, table.lid),

    sessionPhoneUnique: unique().on(table.sessionId, table.phone),
  }),
);
