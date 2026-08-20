import crypto from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { and, eq, gt } from "drizzle-orm";
import { db } from "./database/client.js";
import { authSessions, users } from "./database/schema.js";

const COOKIE = "wa_sid";
const TTL_DAYS = 7;

type Role = "admin" | "operator" | "user";
export type AuthUser = {
  id: string;
  username: string;
  displayName: string;
  role: Role;
  active: boolean;
};

type RequestWithUser = Request & { user?: AuthUser };
export function getUser(req: Request): AuthUser {
  if (!req.user) throw new Error("Unauthenticated");
  return req.user;
}

function hashPassword(
  password: string,
  salt = crypto.randomBytes(16).toString("hex"),
) {
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${hash}`;
}
// function verifyPassword(password: string, stored: string) {
//   const [prefix, salt, hash] = stored.split(":");
//   if (prefix !== "scrypt" || !salt || !hash) return false;
//   const actual = crypto.scryptSync(password, salt, 64).toString("hex");
//   return crypto.timingSafeEqual(
//     Buffer.from(actual, "hex"),
//     Buffer.from(hash, "hex"),
//   );
// }
export function verifyPassword(password: string, stored: string): boolean {
  const [prefix, salt, storedHash] = stored.split(":");

  if (prefix !== "scrypt" || !salt || !storedHash) {
    return false;
  }

  const hash = crypto.scryptSync(password, salt, 64);

  const expected = Buffer.from(storedHash, "hex");

  return (
    expected.length === hash.length && crypto.timingSafeEqual(hash, expected)
  );
}

export async function ensureAdmin(username: string, password: string) {
  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.username, username))
    .limit(1);
  if (existing.length) return;
  await db.insert(users).values({
    username,
    passwordHash: hashPassword(password),
    displayName: "Administrator",
    role: "admin",
  });
}
export async function login(username: string, password: string) {
  const rows = await db
    .select({
      id: users.id,
      username: users.username,
      displayName: users.displayName,
      role: users.role,
      passwordHash: users.passwordHash,
      active: users.active,
    })
    .from(users)
    .where(eq(users.username, username))
    .limit(1);
  const user = rows[0];
  if (!user || !user.active || !verifyPassword(password, user.passwordHash))
    throw new Error("Username atau password salah");
  const sid = crypto.randomBytes(48).toString("base64url");
  const expiresAt = new Date(Date.now() + TTL_DAYS * 86400000);
  await db.insert(authSessions).values({ id: sid, userId: user.id, expiresAt });
  return {
    sid,
    user: {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      role: user.role as Role,
    },
    expiresAt,
  };
}
export async function logout(sid?: string) {
  if (sid) await db.delete(authSessions).where(eq(authSessions.id, sid));
}

export async function authMiddleware(
  req: RequestWithUser,
  res: Response,
  next: NextFunction,
) {
  try {
    const sid = req.cookies?.[COOKIE] as string | undefined;
    if (!sid)
      return res.status(401).json({ message: "Authentication required" });
    const rows = await db
      .select({
        userId: users.id,
        username: users.username,
        displayName: users.displayName,
        role: users.role,
        active: users.active,
      })
      .from(authSessions)
      .innerJoin(users, eq(authSessions.userId, users.id))
      .where(
        and(
          eq(authSessions.id, sid),
          gt(authSessions.expiresAt, new Date()),
          eq(users.active, true),
        ),
      )
      .limit(1);
    if (!rows[0]) return res.status(401).json({ message: "Session expired" });
    req.user = {
      id: rows[0].userId,
      username: rows[0].username,
      displayName: rows[0].displayName,
      role: rows[0].role as Role,
      active: rows[0].active,
    };
    next();
  } catch (e) {
    next(e);
  }
}
export function requireRole(...roles: Role[]) {
  return (req: RequestWithUser, res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role))
      return res.status(403).json({ message: "Forbidden" });
    next();
  };
}
export const authCookieName = COOKIE;
