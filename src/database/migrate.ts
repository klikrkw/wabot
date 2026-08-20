import { sql } from "drizzle-orm";
import { db, pool } from "./client.js";
await db.execute(sql`
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE TABLE IF NOT EXISTS users (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), username varchar(100) NOT NULL UNIQUE,
 password_hash text NOT NULL, display_name varchar(150) NOT NULL, role varchar(30) NOT NULL DEFAULT 'operator',
 active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT users_role_check 
 CHECK (role IN ('admin', 'operator', 'user'))
);
CREATE INDEX IF NOT EXISTS users_role_idx
    ON users(role);

CREATE INDEX IF NOT EXISTS users_active_idx
    ON users(active);
    
CREATE TABLE IF NOT EXISTS auth_sessions (
 id varchar(128) PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS auth_sessions_user_idx ON auth_sessions(user_id);
CREATE TABLE IF NOT EXISTS whatsapp_sessions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), session_id varchar(100) NOT NULL UNIQUE,
 phone_number varchar(30), push_name varchar(150), status varchar(30) NOT NULL DEFAULT 'idle', creds jsonb, qr text,
 connected_at timestamptz, last_connected_at timestamptz, last_error text,
 auto_reply_enabled boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS whatsapp_auth_keys (
 session_id varchar(100) NOT NULL, key_type varchar(100) NOT NULL, key_id varchar(255) NOT NULL, value jsonb NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(session_id,key_type,key_id)
);
CREATE INDEX IF NOT EXISTS whatsapp_auth_keys_lookup_idx ON whatsapp_auth_keys(session_id,key_type);
CREATE TABLE IF NOT EXISTS whatsapp_messages (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), session_id varchar(100) NOT NULL, message_id varchar(255) NOT NULL,
 remote_jid varchar(255), participant varchar(255), from_me boolean NOT NULL DEFAULT false, sender_name varchar(255),
 message_type varchar(100), text text, raw_message jsonb, message_timestamp timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(session_id,message_id)
);
CREATE INDEX IF NOT EXISTS whatsapp_messages_session_idx ON whatsapp_messages(session_id);
CREATE INDEX IF NOT EXISTS whatsapp_messages_chat_idx ON whatsapp_messages(session_id,remote_jid,message_timestamp);
CREATE TABLE IF NOT EXISTS bot_rules (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), session_id varchar(100) NOT NULL,
 name varchar(150) NOT NULL, priority integer NOT NULL DEFAULT 100,
 match_type varchar(30) NOT NULL DEFAULT 'contains', pattern text NOT NULL,
 response text NOT NULL, active boolean NOT NULL DEFAULT true,
 stop_processing boolean NOT NULL DEFAULT true, days_of_week jsonb,
 start_time varchar(5), end_time varchar(5),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS bot_rules_session_idx ON bot_rules(session_id);
CREATE INDEX IF NOT EXISTS bot_rules_active_idx ON bot_rules(session_id,active);
CREATE TABLE IF NOT EXISTS contacts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), session_id varchar(100) NOT NULL, phone varchar(30) NOT NULL,
 name varchar(150), tags jsonb NOT NULL DEFAULT '[]'::jsonb, active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(session_id, phone)
);
CREATE INDEX IF NOT EXISTS contacts_session_idx ON contacts(session_id);
CREATE TABLE IF NOT EXISTS message_templates (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), session_id varchar(100) NOT NULL, name varchar(150) NOT NULL,
 body text NOT NULL, media_url text, active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS message_templates_session_idx ON message_templates(session_id);
CREATE TABLE IF NOT EXISTS campaigns (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), session_id varchar(100) NOT NULL, name varchar(180) NOT NULL,
 message text NOT NULL, media_url text, status varchar(30) NOT NULL DEFAULT 'draft', scheduled_at timestamptz,
 spacing_ms integer NOT NULL DEFAULT 1500, total integer NOT NULL DEFAULT 0, sent integer NOT NULL DEFAULT 0,
 failed integer NOT NULL DEFAULT 0, pending integer NOT NULL DEFAULT 0,
 created_by uuid REFERENCES users(id) ON DELETE SET NULL,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS campaigns_session_idx ON campaigns(session_id);
CREATE INDEX IF NOT EXISTS campaigns_status_idx ON campaigns(status);
CREATE TABLE IF NOT EXISTS campaign_recipients (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
 contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL, phone varchar(30) NOT NULL, name varchar(150),
 status varchar(30) NOT NULL DEFAULT 'pending', job_id varchar(180), error text, sent_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS campaign_recipients_campaign_idx ON campaign_recipients(campaign_id);
CREATE INDEX IF NOT EXISTS campaign_recipients_status_idx ON campaign_recipients(campaign_id,status);

`);

await db.execute(sql`
CREATE TABLE IF NOT EXISTS api_tokens (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 name varchar(120) NOT NULL, token_hash varchar(128) NOT NULL UNIQUE, token_prefix varchar(16) NOT NULL,
 active boolean NOT NULL DEFAULT true, last_used_at timestamptz, expires_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS api_tokens_user_idx ON api_tokens(user_id);
CREATE INDEX IF NOT EXISTS api_tokens_active_idx ON api_tokens(active);
CREATE TABLE IF NOT EXISTS webhooks (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), session_id varchar(100) NOT NULL, name varchar(150) NOT NULL,
 url text NOT NULL, secret varchar(255), events jsonb NOT NULL DEFAULT '[]'::jsonb, active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS webhooks_session_idx ON webhooks(session_id);
CREATE INDEX IF NOT EXISTS webhooks_active_idx ON webhooks(session_id,active);
CREATE TABLE IF NOT EXISTS webhook_deliveries (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), webhook_id uuid NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE,
 event varchar(100) NOT NULL, payload jsonb NOT NULL, status varchar(30) NOT NULL DEFAULT 'pending',
 response_status integer, response_body text, attempts integer NOT NULL DEFAULT 0,
 delivered_at timestamptz, next_attempt_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS webhook_deliveries_webhook_idx ON webhook_deliveries(webhook_id);
CREATE INDEX IF NOT EXISTS webhook_deliveries_status_idx ON webhook_deliveries(status);
`);

await pool.end();
console.log("Database migrated.");
