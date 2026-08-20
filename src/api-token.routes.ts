import { Router } from "express";
import { z } from "zod";
import { authMiddleware, getUser, requireRole } from "./auth.js";
import { createApiToken, listApiTokens, revokeApiToken } from "./api-token.js";
const router = Router();
router.use(authMiddleware);
router.get("/", async (req, res) =>
  res.json({ data: await listApiTokens(getUser(req).id) }),
);
router.post("/", requireRole("admin"), async (req, res) => {
  const b = z
    .object({
      name: z.string().min(1).max(120),
      expiresAt: z.coerce.date().optional().nullable(),
    })
    .parse(req.body);
  const token = await createApiToken(getUser(req).id, b.name, b.expiresAt);
  res.status(201).json({
    data: {
      token,
      message: "Token hanya ditampilkan sekali. Simpan dengan aman.",
    },
  });
});
router.delete("/:id", requireRole("admin"), async (req, res) => {
  const { id } = req.params;

  if (typeof id !== "string") {
    return res.status(400).json({
      message: "Invalid token id",
    });
  }

  await revokeApiToken(getUser(req).id, id);

  return res.json({
    message: "Token revoked",
  });
});
export function createApiTokenRouter() {
  return router;
}
