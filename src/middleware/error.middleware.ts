import { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { ValidationError } from "../validators/sanitize";
import { SystemCommandError } from "../services/SystemService";
import { logger } from "../config/logger";

/** Central error handler. Must be registered last, after all routes. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorMiddleware(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof ZodError) {
    res.status(400).json({ error: "Invalid request", details: err.flatten() });
    return;
  }

  if (err instanceof ValidationError) {
    res.status(400).json({ error: err.message });
    return;
  }

  if (err instanceof SystemCommandError) {
    logger.error({ err, command: err.command, args: err.args, stderr: err.stderr }, "system command failed");
    res.status(502).json({ error: "A system operation failed while processing this request." });
    return;
  }

  if (err instanceof Error && err.message.includes("already registered")) {
    res.status(409).json({ error: err.message });
    return;
  }

  logger.error({ err, path: req.path, method: req.method }, "unhandled error");
  res.status(500).json({ error: "Internal server error" });
}

export function notFoundMiddleware(req: Request, res: Response): void {
  res.status(404).json({ error: `No route for ${req.method} ${req.path}` });
}
