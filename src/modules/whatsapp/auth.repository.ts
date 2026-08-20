import { and, eq, inArray } from "drizzle-orm";
import {
  AuthenticationCreds,
  AuthenticationState,
  BufferJSON,
  initAuthCreds,
  SignalDataSet,
  SignalDataTypeMap,
} from "@whiskeysockets/baileys";
import { db } from "../../database/client.js";
import { whatsappAuthKeys, whatsappSessions } from "../../database/schema.js";

function encode(value: unknown) {
  return JSON.parse(JSON.stringify(value, BufferJSON.replacer));
}
function decode<T>(value: unknown): T {
  return JSON.parse(JSON.stringify(value), BufferJSON.reviver) as T;
}

export class AuthRepository {
  async listSessions(userId: string) {
    return db
      .select()
      .from(whatsappSessions)
      .where(eq(whatsappSessions.userId, userId))
      .orderBy(whatsappSessions.createdAt);
  }

  /** Internal startup helper. Never expose this directly to an authenticated user. */
  async listAllSessions() {
    return db
      .select()
      .from(whatsappSessions)
      .orderBy(whatsappSessions.createdAt);
  }
  async ensureSession(userId: string, sessionId: string) {
    const existing = await this.getSession(userId, sessionId);
    if (!existing)
      await db.insert(whatsappSessions).values({ userId, sessionId });
  }
  async getSession(userId: string, sessionId: string) {
    const rows = await db
      .select()
      .from(whatsappSessions)
      .where(
        and(
          eq(whatsappSessions.userId, userId),
          eq(whatsappSessions.sessionId, sessionId),
        ),
      )
      .limit(1);
    return rows[0] ?? null;
  }
  async getSessionBySessionId(sessionId: string) {
    const rows = await db
      .select()
      .from(whatsappSessions)
      .where(eq(whatsappSessions.sessionId, sessionId))
      .limit(1);

    return rows[0] ?? null;
  }
  async createSession(userId: string, sessionId: string) {
    const existing = await this.getSession(userId, sessionId);
    if (existing) throw new Error(`Session '${sessionId}' sudah ada`);
    const rows = await db
      .insert(whatsappSessions)
      .values({ sessionId, userId })
      .returning();
    return rows[0];
  }

  async deleteSession(userId: string, sessionId: string) {
    const session = await this.getSession(userId, sessionId);

    if (!session) {
      throw new Error("Session tidak ditemukan");
    }

    await db
      .delete(whatsappAuthKeys)
      .where(eq(whatsappAuthKeys.sessionId, sessionId));

    await db
      .delete(whatsappSessions)
      .where(
        and(
          eq(whatsappSessions.id, session.id),
          eq(whatsappSessions.userId, userId),
        ),
      );
  }
  async updateSession(
    sessionId: string,
    data: Partial<typeof whatsappSessions.$inferInsert>,
  ) {
    await db
      .update(whatsappSessions)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(whatsappSessions.sessionId, sessionId));
  }
  async clearAuth(sessionId: string) {
    await db
      .delete(whatsappAuthKeys)
      .where(eq(whatsappAuthKeys.sessionId, sessionId));
    await this.updateSession(sessionId, {
      creds: null,
      qr: null,
      phoneNumber: null,
      pushName: null,
      connectedAt: null,
      status: "logged_out",
      lastError: null,
    });
  }
  async loadAuthState(sessionId: string): Promise<AuthenticationState> {
    const session = await this.getSessionBySessionId(sessionId);

    if (!session) {
      throw new Error(`Session '${sessionId}' tidak ditemukan`);
    }
    const creds = session?.creds
      ? decode<AuthenticationCreds>(session.creds)
      : initAuthCreds();
    const keys: AuthenticationState["keys"] = {
      get: async (type, ids) => {
        const rows = await db
          .select()
          .from(whatsappAuthKeys)
          .where(
            and(
              eq(whatsappAuthKeys.sessionId, sessionId),
              eq(whatsappAuthKeys.keyType, type),
              inArray(whatsappAuthKeys.keyId, ids),
            ),
          );
        const result: Record<string, any> = {};
        for (const id of ids) {
          const row = rows.find((r) => r.keyId === id);
          if (row) result[id] = decode<any>(row.value);
        }
        return result;
      },
      set: async (data: SignalDataSet) => {
        for (const [type, values] of Object.entries(data) as [
          keyof SignalDataTypeMap,
          Record<string, any>,
        ][]) {
          for (const [id, value] of Object.entries(values)) {
            if (value === null || value === undefined) {
              await db
                .delete(whatsappAuthKeys)
                .where(
                  and(
                    eq(whatsappAuthKeys.sessionId, sessionId),
                    eq(whatsappAuthKeys.keyType, type),
                    eq(whatsappAuthKeys.keyId, id),
                  ),
                );
            } else {
              await db
                .insert(whatsappAuthKeys)
                .values({
                  sessionId,
                  keyType: type,
                  keyId: id,
                  value: encode(value),
                  updatedAt: new Date(),
                })
                .onConflictDoUpdate({
                  target: [
                    whatsappAuthKeys.sessionId,
                    whatsappAuthKeys.keyType,
                    whatsappAuthKeys.keyId,
                  ],
                  set: { value: encode(value), updatedAt: new Date() },
                });
            }
          }
        }
      },
    };
    return { creds, keys };
  }
  async saveCreds(sessionId: string, creds: AuthenticationCreds) {
    await this.updateSession(sessionId, { creds: encode(creds) });
  }
}
