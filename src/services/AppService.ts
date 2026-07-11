import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { env } from "../config/env";
import { logger } from "../config/logger";
import { appRegistry } from "./AppRegistry";
import { portAllocator } from "./PortAllocator";
import { gitService } from "./GitService";
import { dockerService } from "./DockerService";
import { nginxService } from "./NginxService";
import { envFileService } from "./EnvFileService";
import { buildDockerComposeFile } from "../templates/dockerCompose.template";
import { buildNextJsDockerfile } from "../templates/dockerfile.template";
import {
  assertValidAppName,
  assertValidDomain,
  assertValidPort,
  assertValidComposeServiceName,
  assertPathWithinRoot,
  ValidationError,
} from "../validators/sanitize";
import { CreateAppInput, ManagedApp, ContainerSummaryView } from "../types";

export interface AppWithStatus extends ManagedApp {
  container: ContainerSummaryView | null;
}

const DEFAULT_INDEX_HTML = [
  "<!doctype html>",
  '<html lang="en">',
  "  <head>",
  '    <meta charset="utf-8" />',
  "    <title>New site</title>",
  "  </head>",
  "  <body>",
  "    <h1>It works.</h1>",
  "    <p>Replace this file at <code>public/index.html</code>.</p>",
  "  </body>",
  "</html>",
  "",
].join("\n");

/**
 * Orchestrates the end-to-end "create app" pipeline described in the
 * project brief: validate input, materialize an app directory, generate a
 * docker-compose.yml (and Dockerfile where needed), bring the container up,
 * and wire host Nginx to it. Every step re-validates its own inputs even
 * though the route layer validates first — this class must be safe to call
 * from anywhere, not just the current HTTP routes.
 */
export class AppService {
  async listApps(): Promise<AppWithStatus[]> {
    const [apps, containers] = await Promise.all([appRegistry.list(), dockerService.listContainers()]);
    const byName = new Map(containers.map((c) => [c.name, c]));
    return apps.map((app) => ({ ...app, container: byName.get(app.composeServiceName) ?? null }));
  }

  async getApp(id: string): Promise<AppWithStatus | undefined> {
    const app = await appRegistry.getById(id);
    if (!app) return undefined;
    const container = await dockerService.getContainerByName(app.composeServiceName);
    return {
      ...app,
      container: container
        ? {
            id: container.Id,
            name: app.composeServiceName,
            image: container.Image,
            status: container.Status,
            state: container.State,
            ports: container.Ports.map((p) => ({
              privatePort: p.PrivatePort,
              publicPort: p.PublicPort,
              type: p.Type,
              ip: p.IP,
            })),
            createdAt: new Date(container.Created * 1000).toISOString(),
          }
        : null,
    };
  }

  async createApp(input: CreateAppInput): Promise<ManagedApp> {
    const name = assertValidAppName(input.name);
    const domain = assertValidDomain(input.domain);
    const type = input.type;
    let internalPort = assertValidPort(input.internalPort, "Internal port");
    const composeServiceName = assertValidComposeServiceName(name);

    if (type === "static") {
      // The static site is served by an nginx:alpine container which always listens on 80 internally.
      internalPort = 80;
    } else if (type === "nextjs" && !input.repoUrl) {
      throw new ValidationError("repoUrl is required for type 'nextjs'.");
    }

    if (await appRegistry.getByName(name)) {
      throw new ValidationError(`App name '${name}' is already in use.`);
    }
    if (await appRegistry.getByDomain(domain)) {
      throw new ValidationError(`Domain '${domain}' is already in use.`);
    }

    const appDir = assertPathWithinRoot(env.APPS_ROOT, path.join(env.APPS_ROOT, name));
    const appId = crypto.randomUUID();
    const hostPort = await portAllocator.allocate();

    logger.info({ name, domain, type, appId, hostPort }, "creating app");

    try {
      await fs.mkdir(appDir, { recursive: false });

      if (type === "static") {
        const publicDir = path.join(appDir, "public");
        await fs.mkdir(publicDir, { recursive: true });
        if (input.repoUrl) {
          await gitService.clone(input.repoUrl, publicDir);
        } else {
          await fs.writeFile(path.join(publicDir, "index.html"), DEFAULT_INDEX_HTML);
        }
      } else {
        // nextjs: clone into ./src, generate a standalone-build Dockerfile at the app root.
        const srcDir = path.join(appDir, "src");
        await gitService.clone(input.repoUrl!, srcDir);
        await fs.writeFile(path.join(appDir, "Dockerfile"), buildNextJsDockerfile(internalPort));
      }

      const composeContent = buildDockerComposeFile({
        appId,
        composeServiceName,
        type,
        internalPort,
        hostPort,
      });
      const composeFilePath = path.join(appDir, "docker-compose.yml");
      await fs.writeFile(composeFilePath, composeContent);

      const envFilePath = path.join(appDir, ".env");
      const record: ManagedApp = {
        id: appId,
        name,
        domain,
        type,
        internalPort,
        hostPort,
        repoUrl: input.repoUrl,
        composeServiceName,
        appDir,
        composeFilePath,
        envFilePath,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      await envFileService.initEmpty(record);
      await dockerService.composeUp(appDir);
      await nginxService.publishSite(domain, hostPort);
      await appRegistry.add(record);

      logger.info({ appId, name, domain }, "app created successfully");
      return record;
    } catch (err) {
      logger.error({ err, name, domain }, "app creation failed, rolling back");
      await this.bestEffortCleanup(appDir, domain);
      throw err;
    }
  }

  async deleteApp(id: string): Promise<void> {
    const app = await appRegistry.getById(id);
    if (!app) throw new ValidationError(`No app found with id ${id}`);

    await dockerService.composeDown(app.appDir).catch((err) => logger.warn({ err }, "compose down failed during delete"));
    await nginxService.removeSite(app.domain).catch((err) => logger.warn({ err }, "nginx removeSite failed during delete"));
    await fs.rm(app.appDir, { recursive: true, force: true });
    await appRegistry.remove(id);
  }

  private async bestEffortCleanup(appDir: string, domain: string): Promise<void> {
    await dockerService.composeDown(appDir).catch(() => undefined);
    await nginxService.removeSite(domain).catch(() => undefined);
    await fs.rm(appDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export const appService = new AppService();
