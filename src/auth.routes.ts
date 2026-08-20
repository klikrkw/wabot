import { Router, type Request, type Response } from "express";
import { z } from "zod";

import {
  authCookieName,
  authMiddleware,
  getUser,
  login,
  logout,
} from "./auth.js";

const loginSchema = z.object({
  username: z
    .string()
    .trim()
    .min(1, "Username wajib diisi")
    .max(100, "Username terlalu panjang"),

  password: z.string().min(1, "Password wajib diisi"),
});

export function createAuthRouter() {
  const router = Router();

  /**
   * POST /api/auth/login
   */
  router.post("/login", async (req: Request, res: Response) => {
    try {
      const body = loginSchema.parse(req.body);

      const result = await login(body.username, body.password);

      /**
       * HTTP-only session cookie.
       *
       * Browser tidak dapat membaca cookie ini
       * melalui JavaScript.
       */
      res.cookie(authCookieName, result.sid, {
        httpOnly: true,

        sameSite: "lax",

        secure: process.env.NODE_ENV === "production",

        expires: result.expiresAt,

        path: "/",
      });

      res.status(200).json({
        user: result.user,
        expiresAt: result.expiresAt,
      });
    } catch (error) {
      /**
       * Validation error.
       */
      if (error instanceof z.ZodError) {
        res.status(422).json({
          message: "Data login tidak valid",
          errors: error.flatten().fieldErrors,
        });

        return;
      }

      /**
       * Login gagal.
       *
       * Jangan mengembalikan detail apakah
       * username atau password yang salah.
       */
      res.status(401).json({
        message: "Username atau password salah",
      });
    }
  });

  /**
   * POST /api/auth/logout
   */
  router.post(
    "/logout",
    authMiddleware,
    async (req: Request, res: Response) => {
      try {
        const sid = req.cookies?.[authCookieName];

        /**
         * Session cookie tidak ditemukan.
         * Tetap clear cookie agar client bersih.
         */
        if (sid) {
          await logout(sid);
        }

        res.clearCookie(authCookieName, {
          httpOnly: true,
          sameSite: "lax",
          secure: process.env.NODE_ENV === "production",
          path: "/",
        });

        res.status(200).json({
          message: "Logged out",
        });
      } catch (error) {
        console.error("[Auth] logout error", error);

        /**
         * Walaupun penghapusan session gagal,
         * cookie browser tetap dihapus.
         */
        res.clearCookie(authCookieName, {
          httpOnly: true,
          sameSite: "lax",
          secure: process.env.NODE_ENV === "production",
          path: "/",
        });

        res.status(500).json({
          message: "Gagal logout",
        });
      }
    },
  );

  /**
   * GET /api/auth/me
   */
  router.get("/me", authMiddleware, (req: Request, res: Response) => {
    try {
      const user = getUser(req);

      res.status(200).json({
        user,
      });
    } catch {
      res.status(401).json({
        message: "Authentication required",
      });
    }
  });

  return router;
}
