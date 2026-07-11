import { assertValidPort } from "../validators/sanitize";

/**
 * Default production Dockerfile for cloned Next.js apps that do not ship
 * their own Dockerfile. Assumes the app's `next.config.js` sets
 * `output: 'standalone'` (documented requirement in README.md) so the build
 * produces a minimal `.next/standalone` server we can run without keeping
 * devDependencies or the full node_modules tree in the final image.
 */
export function buildNextJsDockerfile(internalPort: number): string {
  const port = assertValidPort(internalPort, "Internal port");

  return [
    `# syntax=docker/dockerfile:1`,
    `FROM node:20-alpine AS builder`,
    `WORKDIR /app`,
    `COPY src/package.json src/package-lock.json* ./`,
    `RUN npm ci`,
    `COPY src/ .`,
    `RUN npm run build`,
    ``,
    `FROM node:20-alpine AS runner`,
    `WORKDIR /app`,
    `ENV NODE_ENV=production`,
    `ENV PORT=${port}`,
    `RUN addgroup -S nodejs && adduser -S nextjs -G nodejs`,
    `COPY --from=builder /app/.next/standalone ./`,
    `COPY --from=builder /app/.next/static ./.next/static`,
    `COPY --from=builder /app/public ./public`,
    `USER nextjs`,
    `EXPOSE ${port}`,
    `CMD ["node", "server.js"]`,
    ``,
  ].join("\n");
}
