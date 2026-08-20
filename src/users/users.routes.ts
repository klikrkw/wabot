import { Router } from "express";

import {
  createUser,
  deleteUser,
  findUserById,
  listUsers,
  updateUser,
} from "./users.service.js";

import { authMiddleware, getUser, requireRole } from "../auth.js";

const router = Router();

/**
 * GET /api/users
 */
router.get("/", authMiddleware, requireRole("admin"), async (_req, res) => {
  try {
    const users = await listUsers();

    res.json({
      data: users,
    });
  } catch (error) {
    console.error("GET /api/users", error);

    res.status(500).json({
      message: "Gagal mengambil data user",
    });
  }
});

/**
 * GET /api/users/:id
 */
router.get("/:id", authMiddleware, requireRole("admin"), async (req, res) => {
  try {
    const user = await findUserById(String(req.params.id));

    if (!user) {
      return res.status(404).json({
        message: "User tidak ditemukan",
      });
    }

    res.json({
      data: user,
    });
  } catch (error) {
    console.error("GET /api/users/:id", error);

    res.status(500).json({
      message: "Gagal mengambil user",
    });
  }
});

/**
 * POST /api/users
 */
router.post("/", authMiddleware, requireRole("admin"), async (req, res) => {
  try {
    const { username, name, password, role, active } = req.body;

    if (
      typeof username !== "string" ||
      typeof name !== "string" ||
      typeof password !== "string"
    ) {
      return res.status(422).json({
        message: "Username, nama dan password wajib diisi",
      });
    }

    const user = await createUser({
      username,
      name,
      password,
      role,
      active,
    });

    res.status(201).json({
      data: user,
      message: "User berhasil dibuat",
    });
  } catch (error) {
    console.error("POST /api/users", error);

    res.status(422).json({
      message: error instanceof Error ? error.message : "Gagal membuat user",
    });
  }
});

/**
 * PATCH /api/users/:id
 */
router.patch("/:id", authMiddleware, requireRole("admin"), async (req, res) => {
  try {
    const user = await updateUser(String(req.params.id), req.body);

    res.json({
      data: user,
      message: "User berhasil diperbarui",
    });
  } catch (error) {
    console.error("PATCH /api/users/:id", error);

    res.status(422).json({
      message:
        error instanceof Error ? error.message : "Gagal memperbarui user",
    });
  }
});

/**
 * DELETE /api/users/:id
 */
router.delete(
  "/:id",
  authMiddleware,
  requireRole("admin"),
  async (req, res) => {
    try {
      const currentUser = getUser(req);

      await deleteUser(String(req.params.id), currentUser.id);

      res.json({
        message: "User berhasil dihapus",
      });
    } catch (error) {
      console.error("DELETE /api/users/:id", error);

      res.status(422).json({
        message:
          error instanceof Error ? error.message : "Gagal menghapus user",
      });
    }
  },
);

export default router;
