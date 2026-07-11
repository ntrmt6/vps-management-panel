import { AppType } from "../types";
import { assertValidComposeServiceName, assertValidPort } from "../validators/sanitize";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ComposeTemplateInput {
  appId: string;
  composeServiceName: string;
  type: AppType;
  internalPort: number;
  hostPort: number;
}

/**
 * Builds a `docker-compose.yml` document for a managed app.
 *
 * Every interpolated value is re-validated here (defense in depth — this
 * function may be called from more than one place over time) before being
 * placed in the YAML. Ports are coerced through assertValidPort, so no
 * string can smuggle a YAML control character into the port fields, and the
 * service name is restricted to the same slug pattern used for the
 * filesystem directory.
 *
 * Host-side binding is pinned to 127.0.0.1: the container is reachable only
 * through the host Nginx reverse proxy, never directly from the public
 * internet.
 */
export function buildDockerComposeFile(input: ComposeTemplateInput): string {
  const serviceName = assertValidComposeServiceName(input.composeServiceName);
  const internalPort = assertValidPort(input.internalPort, "Internal port");
  const hostPort = assertValidPort(input.hostPort, "Host port");
  if (!UUID_RE.test(input.appId)) {
    throw new Error("Invalid appId");
  }

  const labels = [
    `    labels:`,
    `      - "vps-panel.managed=true"`,
    `      - "vps-panel.app-id=${input.appId}"`,
  ];

  if (input.type === "static") {
    return [
      `services:`,
      `  ${serviceName}:`,
      `    image: nginx:alpine`,
      `    container_name: ${serviceName}`,
      `    restart: unless-stopped`,
      ...labels,
      `    ports:`,
      `      - "127.0.0.1:${hostPort}:80"`,
      `    volumes:`,
      `      - ./public:/usr/share/nginx/html:ro`,
      `    env_file:`,
      `      - .env`,
      ``,
    ].join("\n");
  }

  // nextjs (and any future Dockerfile-based type)
  return [
    `services:`,
    `  ${serviceName}:`,
    `    build:`,
    `      context: .`,
    `      dockerfile: Dockerfile`,
    `    container_name: ${serviceName}`,
    `    restart: unless-stopped`,
    ...labels,
    `    ports:`,
    `      - "127.0.0.1:${hostPort}:${internalPort}"`,
    `    env_file:`,
    `      - .env`,
    `    environment:`,
    `      - PORT=${internalPort}`,
    `      - NODE_ENV=production`,
    ``,
  ].join("\n");
}
