import { and, asc, eq, ne } from "drizzle-orm";

import crypto from "node:crypto";

import { db } from "../database/client.js";

import { users } from "../database/schema.js";

export type UserRole = "admin" | "operator" | "user";

export interface CreateUserInput {
  username: string;
  name: string;
  password: string;
  role: UserRole;
  active?: boolean;
}

export interface UpdateUserInput {
  username?: string;
  name?: string;
  password?: string;
  role?: UserRole;
  active?: boolean;
}

// function hashPassword(password: string): string {
//   const salt = crypto.randomBytes(16).toString("hex");

//   const hash = crypto.scryptSync(password, salt, 64).toString("hex");

//   return `${salt}:${hash}`;
// }

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");

  const hash = crypto.scryptSync(password, salt, 64).toString("hex");

  return `scrypt:${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(":");

  if (parts.length !== 2) {
    return false;
  }

  const [salt, storedHash] = parts;

  const hash = crypto.scryptSync(password, salt, 64);

  const expected = Buffer.from(storedHash, "hex");

  return (
    expected.length === hash.length && crypto.timingSafeEqual(hash, expected)
  );
}

function validateRole(role: string): asserts role is UserRole {
  if (role !== "admin" && role !== "operator" && role !== "user") {
    throw new Error("Role tidak valid");
  }
}

/**
 * LIST USERS
 */
export async function listUsers() {
  return db
    .select({
      id: users.id,
      username: users.username,
      name: users.displayName,
      role: users.role,
      active: users.active,
      createdAt: users.createdAt,
      updatedAt: users.updatedAt,
    })
    .from(users)
    .orderBy(asc(users.createdAt));
}

/**
 * FIND USER
 */
export async function findUserById(id: string) {
  const result = await db
    .select({
      id: users.id,
      username: users.username,
      name: users.displayName,
      role: users.role,
      active: users.active,
      createdAt: users.createdAt,
      updatedAt: users.updatedAt,
    })
    .from(users)
    .where(eq(users.id, id))
    .limit(1);

  return result[0] ?? null;
}

/**
 * FIND BY USERNAME
 */
export async function findUserByUsername(username: string) {
  const result = await db
    .select()
    .from(users)
    .where(eq(users.username, username))
    .limit(1);

  return result[0] ?? null;
}

/**
 * CREATE USER
 */
export async function createUser(input: CreateUserInput) {
  const username = input.username.trim();

  const name = input.name.trim();

  if (!username) {
    throw new Error("Username wajib diisi");
  }

  if (!name) {
    throw new Error("Nama wajib diisi");
  }

  if (input.password.length < 6) {
    throw new Error("Password minimal 6 karakter");
  }

  validateRole(input.role);

  const existing = await findUserByUsername(username);

  if (existing) {
    throw new Error("Username sudah digunakan");
  }

  const passwordHash = hashPassword(input.password);

  const result = await db
    .insert(users)
    .values({
      username,
      displayName: name,
      passwordHash,
      role: input.role,
      active: input.active ?? true,
    })
    .returning({
      id: users.id,
      username: users.username,
      name: users.displayName,
      role: users.role,
      active: users.active,
      createdAt: users.createdAt,
      updatedAt: users.updatedAt,
    });

  return result[0];
}

/**
 * UPDATE USER
 */
export async function updateUser(id: string, input: UpdateUserInput) {
  const current = await findUserById(id);

  if (!current) {
    throw new Error("User tidak ditemukan");
  }

  if (input.role) {
    validateRole(input.role);
  }

  if (input.password !== undefined && input.password.length < 6) {
    throw new Error("Password minimal 6 karakter");
  }

  if (input.username !== undefined) {
    const duplicate = await db
      .select({
        id: users.id,
      })
      .from(users)
      .where(and(eq(users.username, input.username.trim()), ne(users.id, id)))
      .limit(1);

    if (duplicate.length) {
      throw new Error("Username sudah digunakan");
    }
  }

  const updateData: Partial<typeof users.$inferInsert> = {
    updatedAt: new Date(),
  };

  if (input.username !== undefined) {
    updateData.username = input.username.trim();
  }

  if (input.name !== undefined) {
    updateData.displayName = input.name.trim();
  }

  if (input.role !== undefined) {
    updateData.role = input.role;
  }

  if (input.active !== undefined) {
    updateData.active = input.active;
  }

  if (input.password !== undefined) {
    updateData.passwordHash = hashPassword(input.password);
  }

  const result = await db
    .update(users)
    .set(updateData)
    .where(eq(users.id, id))
    .returning({
      id: users.id,
      username: users.username,
      name: users.displayName,
      role: users.role,
      active: users.active,
      createdAt: users.createdAt,
      updatedAt: users.updatedAt,
    });

  return result[0];
}

/**
 * DELETE USER
 */
export async function deleteUser(id: string, currentUserId: string) {
  if (id === currentUserId) {
    throw new Error("Anda tidak dapat menghapus akun sendiri");
  }

  const target = await findUserById(id);

  if (!target) {
    throw new Error("User tidak ditemukan");
  }

  /**
   * Jangan hapus admin aktif terakhir.
   */
  if (target.role === "admin" && target.active) {
    const admins = await db
      .select({
        id: users.id,
      })
      .from(users)
      .where(and(eq(users.role, "admin"), eq(users.active, true)));

    if (admins.length <= 1) {
      throw new Error("Admin aktif terakhir tidak boleh dihapus");
    }
  }

  await db.delete(users).where(eq(users.id, id));
}
