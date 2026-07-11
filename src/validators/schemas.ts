import { z } from "zod";

export const loginSchema = z.object({
  username: z.string().min(1).max(128),
  password: z.string().min(1).max(512),
});

export const createAppSchema = z.object({
  name: z
    .string()
    .min(1)
    .max(44)
    .describe("Internal slug used for directory/service naming"),
  domain: z.string().min(1).max(253),
  type: z.enum(["static", "nextjs"]),
  internalPort: z.coerce.number().int().min(1).max(65535),
  repoUrl: z.string().url().optional(),
});

export const envUpdateSchema = z.object({
  variables: z.record(z.string(), z.string()).refine((obj) => Object.keys(obj).length > 0, {
    message: "At least one environment variable must be provided",
  }),
});

export const appIdParamSchema = z.object({
  id: z.string().min(1),
});
