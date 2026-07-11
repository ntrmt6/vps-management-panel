import Docker from "dockerode";
import path from "node:path";
import { env } from "../config/env";
import { logger } from "../config/logger";
import { systemService } from "./SystemService";
import { assertValidComposeServiceName } from "../validators/sanitize";
import { ContainerSummaryView } from "../types";

const LABEL_MANAGED_BY = "vps-panel.managed";
const LABEL_APP_ID = "vps-panel.app-id";

/**
 * All container introspection goes through the Docker Engine API via
 * dockerode (talking to the Unix socket, no shell involved). Compose
 * lifecycle operations (`up`, `down`, `restart`) go through the `docker
 * compose` CLI via SystemService, because dockerode has no first-class
 * concept of a Compose project — but those calls only ever receive
 * panel-generated, pre-validated paths, never raw user input.
 */
export class DockerService {
  private readonly docker: Docker;

  constructor() {
    this.docker = new Docker({ socketPath: env.DOCKER_SOCKET_PATH });
  }

  async listContainers(): Promise<ContainerSummaryView[]> {
    const containers = await this.docker.listContainers({ all: true });
    return containers.map((c) => ({
      id: c.Id,
      name: (c.Names[0] ?? "").replace(/^\//, ""),
      image: c.Image,
      status: c.Status,
      state: c.State,
      ports: c.Ports.map((p) => ({
        privatePort: p.PrivatePort,
        publicPort: p.PublicPort,
        type: p.Type,
        ip: p.IP,
      })),
      createdAt: new Date(c.Created * 1000).toISOString(),
      managedAppId: c.Labels?.[LABEL_APP_ID],
    }));
  }

  async getContainerByName(name: string) {
    const containers = await this.docker.listContainers({ all: true, filters: JSON.stringify({ name: [name] }) });
    return containers[0] ?? null;
  }

  async restartContainerByName(containerName: string): Promise<void> {
    assertValidComposeServiceName(containerName);
    const container = this.docker.getContainer(containerName);
    await container.restart({ t: 10 });
  }

  async stopContainerByName(containerName: string): Promise<void> {
    assertValidComposeServiceName(containerName);
    const container = this.docker.getContainer(containerName);
    await container.stop({ t: 10 }).catch((err) => {
      // Already stopped is not an error condition for us.
      if (err?.statusCode !== 304) throw err;
    });
  }

  /**
   * Runs `docker compose up -d --build` inside `appDir`. `appDir` must
   * already be a fully-resolved, validated path under APPS_ROOT (see
   * AppService) — this method does not perform path validation itself.
   */
  async composeUp(appDir: string): Promise<void> {
    const composeFile = path.join(appDir, "docker-compose.yml");
    logger.info({ appDir }, "docker compose up -d");
    await systemService.run("docker", ["compose", "-f", composeFile, "up", "-d", "--build"], {
      cwd: appDir,
      timeoutMs: 5 * 60_000,
    });
  }

  async composeDown(appDir: string): Promise<void> {
    const composeFile = path.join(appDir, "docker-compose.yml");
    logger.info({ appDir }, "docker compose down");
    await systemService.run("docker", ["compose", "-f", composeFile, "down", "--volumes"], {
      cwd: appDir,
      timeoutMs: 2 * 60_000,
    });
  }

  async composeRestart(appDir: string, serviceName: string): Promise<void> {
    assertValidComposeServiceName(serviceName);
    const composeFile = path.join(appDir, "docker-compose.yml");
    logger.info({ appDir, serviceName }, "docker compose restart");
    await systemService.run("docker", ["compose", "-f", composeFile, "restart", serviceName], {
      cwd: appDir,
      timeoutMs: 60_000,
    });
  }
}

export const dockerService = new DockerService();
export { LABEL_MANAGED_BY, LABEL_APP_ID };
