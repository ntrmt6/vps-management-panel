import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import rateLimit from "express-rate-limit";
import { env } from "../config/env";
import { loginSchema } from "../validators/schemas";
import { asyncHandler } from "../utils/asyncHandler";
import { logger } from "../config/logger";

const router = Router();

// Brute-force protection on the single admin login endpoint.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many login attempts. Try again later." },
});

router.post(
  "/login",
  loginLimiter,
  asyncHandler(async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid request body", details: parsed.error.flatten() });
      return;
    }
    const { username, password } = parsed.data;

    // Constant-time-ish: always run bcrypt.compare even on username mismatch,
    // so failed logins don't leak whether the username was correct via timing.
    const usernameMatches = username === env.ADMIN_USERNAME;
    const passwordMatches = await bcrypt.compare(password, env.ADMIN_PASSWORD_HASH);

    if (!usernameMatches || !passwordMatches) {
      logger.warn({ username }, "failed login attempt");
      res.status(401).json({ error: "Invalid credentials." });
      return;
    }

    const token = jwt.sign({ sub: username, username }, env.JWT_SECRET, {
      expiresIn: env.JWT_EXPIRES_IN,
    } as jwt.SignOptions);

    res.json({ token, expiresIn: env.JWT_EXPIRES_IN });
  }),
);

export default router;
