import fs from "node:fs/promises";
import path from "node:path";
import { parse as parseDotenv } from "dotenv";
import { ManagedApp, EnvRecord } from "../types";
import { assertPathWithinRoot, assertValidEnvKey, assertValidEnvValue } from "../validators/sanitize";
import { dockerService } from "./DockerService";
import { logger } from "../config/logger";

function envFilePathFor(app: ManagedApp): string {
  return assertPathWithinRoot(app.appDir, path.join(app.appDir, ".env"));
}

function serializeEnv(vars: EnvRecord): string {
  const lines = Object.entries(vars).map(([key, value]) => {
    const safeKey = assertValidEnvKey(key);
    const safeValue = assertValidEnvValue(value);
    const escaped = safeValue.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    return `${safeKey}="${escaped}"`;
  });
  return lines.join("\n") + "\n";
}

/**
 * Reads, edits, and writes back per-app `.env` files, then performs a
 * targeted restart of just that app's container so the new values take
 * effect. Every key/value is validated before it is ever written to disk —
 * dotenv's own parser is only used for *reading*, never for constructing the
 * file we write (we serialize ourselves, deterministically, so there is no
 * ambiguity about how a value round-trips).
 */
export class EnvFileService {
  async read(app: ManagedApp): Promise<EnvRecord> {
    const filePath = envFilePathFor(app);
    try {
      const raw = await fs.readFile(filePath, "utf-8");
      return parseDotenv(raw);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return {};
      throw err;
    }
  }

  async write(app: ManagedApp, variables: EnvRecord): Promise<EnvRecord> {
    const filePath = envFilePathFor(app);
    const existing = await this.read(app);
    const merged: EnvRecord = { ...existing, ...variables };

    const content = serializeEnv(merged);
    await fs.writeFile(filePath, content, { mode: 0o600 });

    logger.info({ appId: app.id, keys: Object.keys(variables) }, "updated app .env, restarting container");
    await dockerService.composeRestart(app.appDir, app.composeServiceName);

    return merged;
  }

  async initEmpty(app: ManagedApp): Promise<void> {
    const filePath = envFilePathFor(app);
    await fs.writeFile(filePath, "", { mode: 0o600, flag: "wx" }).catch((err) => {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    });
  }
}

export const envFileService = new EnvFileService();
