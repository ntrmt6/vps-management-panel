import "dotenv/config";
import { z } from "zod";
import path from "node:path";

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  NODE_ENV: z.enum(["development", "production", "test"]).default("production"),
  LOG_LEVEL: z.string().default("info"),

  ADMIN_USERNAME: z.string().min(1, "ADMIN_USERNAME is required"),
  ADMIN_PASSWORD_HASH: z.string().min(1, "ADMIN_PASSWORD_HASH is required (run `npm run hash-password`)"),
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  JWT_EXPIRES_IN: z.string().default("12h"),

  DOCKER_SOCKET_PATH: z.string().default("/var/run/docker.sock"),

  APPS_ROOT: z.string().min(1).default("/opt/vps-panel/apps"),

  NGINX_SITES_AVAILABLE: z.string().default("/etc/nginx/sites-available"),
  NGINX_SITES_ENABLED: z.string().default("/etc/nginx/sites-enabled"),
  NGINX_MANAGED: z
    .string()
    .default("true")
    .transform((v) => v.toLowerCase() !== "false"),

  PORT_RANGE_MIN: z.coerce.number().int().positive().default(10000),
  PORT_RANGE_MAX: z.coerce.number().int().positive().default(20000),
});

function loadEnv() {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    // eslint-disable-next-line no-console
    console.error("Invalid environment configuration:");
    for (const issue of parsed.error.issues) {
      // eslint-disable-next-line no-console
      console.error(`  - ${issue.path.join(".")}: ${issue.message}`);
    }
    process.exit(1);
  }
  return parsed.data;
}

const raw = loadEnv();

export const env = {
  ...raw,
  APPS_ROOT: path.resolve(raw.APPS_ROOT),
  DATA_DIR: path.resolve(process.cwd(), "data"),
};

export type Env = typeof env;
