import { Router } from "express";
import { appService } from "../services/AppService";
import { createAppSchema, appIdParamSchema } from "../validators/schemas";
import { asyncHandler } from "../utils/asyncHandler";
import envRoutes from "./env.routes";

const router = Router();

router.use("/:id/env", envRoutes);

// GET /api/apps — dashboard: registered apps merged with live container status.
router.get(
  "/",
  asyncHandler(async (_req, res) => {
    const apps = await appService.listApps();
    res.json({ apps });
  }),
);

router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const { id } = appIdParamSchema.parse(req.params);
    const app = await appService.getApp(id);
    if (!app) {
      res.status(404).json({ error: "App not found" });
      return;
    }
    res.json({ app });
  }),
);

// POST /api/apps — creation pipeline: validate -> compose -> nginx -> registry.
router.post(
  "/",
  asyncHandler(async (req, res) => {
    const parsed = createAppSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid request body", details: parsed.error.flatten() });
      return;
    }
    const app = await appService.createApp(parsed.data);
    res.status(201).json({ app });
  }),
);

router.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const { id } = appIdParamSchema.parse(req.params);
    await appService.deleteApp(id);
    res.status(204).send();
  }),
);

export default router;
