import { Router } from "express";
import { appRegistry } from "../services/AppRegistry";
import { envFileService } from "../services/EnvFileService";
import { envUpdateSchema, appIdParamSchema } from "../validators/schemas";
import { asyncHandler } from "../utils/asyncHandler";

// Mounted at /api/apps/:id/env — merged into apps.routes' router tree via routes/index.ts.
const router = Router({ mergeParams: true });

async function loadAppOr404(id: string) {
  return appRegistry.getById(id);
}

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const { id } = appIdParamSchema.parse(req.params);
    const app = await loadAppOr404(id);
    if (!app) {
      res.status(404).json({ error: "App not found" });
      return;
    }
    const variables = await envFileService.read(app);
    res.json({ variables });
  }),
);

router.put(
  "/",
  asyncHandler(async (req, res) => {
    const { id } = appIdParamSchema.parse(req.params);
    const app = await loadAppOr404(id);
    if (!app) {
      res.status(404).json({ error: "App not found" });
      return;
    }

    const parsed = envUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid request body", details: parsed.error.flatten() });
      return;
    }

    const variables = await envFileService.write(app, parsed.data.variables);
    res.json({ variables, restarted: true });
  }),
);

export default router;
