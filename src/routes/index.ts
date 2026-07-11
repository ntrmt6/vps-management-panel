import { Router } from "express";
import authRoutes from "./auth.routes";
import appsRoutes from "./apps.routes";
import { requireAuth } from "../middleware/auth.middleware";

const router = Router();

// Unauthenticated
router.get("/health", (_req, res) => res.json({ status: "ok" }));
router.use("/auth", authRoutes);

// Everything below requires a valid JWT (includes nested /apps/:id/env routes)
router.use("/apps", requireAuth, appsRoutes);

export default router;
