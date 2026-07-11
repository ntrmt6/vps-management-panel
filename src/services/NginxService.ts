import fs from "node:fs/promises";
import path from "node:path";
import { env } from "../config/env";
import { logger } from "../config/logger";
import { systemService } from "./SystemService";
import { assertValidDomain, assertPathWithinRoot } from "../validators/sanitize";
import { buildNginxServerBlock } from "../templates/nginx.template";

/**
 * All writes to /etc/nginx happen here, and only here. Every method
 * re-validates the domain and confirms the resolved file path stays inside
 * the configured sites-available/sites-enabled directories before doing any
 * filesystem or process work.
 */
export class NginxService {
  private availablePath(domain: string): string {
    return assertPathWithinRoot(env.NGINX_SITES_AVAILABLE, path.join(env.NGINX_SITES_AVAILABLE, domain));
  }

  private enabledPath(domain: string): string {
    return assertPathWithinRoot(env.NGINX_SITES_ENABLED, path.join(env.NGINX_SITES_ENABLED, domain));
  }

  /** Writes the sites-available config, symlinks it into sites-enabled, validates, and reloads. */
  async publishSite(domain: string, hostPort: number): Promise<void> {
    const validDomain = assertValidDomain(domain);
    const availableFile = this.availablePath(validDomain);
    const enabledLink = this.enabledPath(validDomain);

    const config = buildNginxServerBlock({ domain: validDomain, hostPort });
    await fs.writeFile(availableFile, config, { mode: 0o644 });

    await this.ensureSymlink(availableFile, enabledLink);

    await this.testAndReload();
  }

  async removeSite(domain: string): Promise<void> {
    const validDomain = assertValidDomain(domain);
    const availableFile = this.availablePath(validDomain);
    const enabledLink = this.enabledPath(validDomain);

    await fs.rm(enabledLink, { force: true });
    await fs.rm(availableFile, { force: true });

    await this.testAndReload();
  }

  private async ensureSymlink(target: string, linkPath: string): Promise<void> {
    try {
      const existing = await fs.readlink(linkPath);
      if (existing === target) return;
      await fs.rm(linkPath, { force: true });
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== "ENOENT") throw err;
    }
    await fs.symlink(target, linkPath);
  }

  /**
   * Runs `nginx -t` before reloading so a malformed config never gets
   * activated. If validation fails, the newly-written site is left in
   * sites-available/sites-enabled but the live Nginx process is untouched —
   * callers should surface the error and let the operator (or a future
   * rollback call) remove the offending file.
   *
   * The panel runs as an unprivileged service user, so the reload step
   * shells out to `sudo -n systemctl reload nginx` — a single fixed
   * command with no caller-influenced arguments, permitted via a narrowly
   * scoped NOPASSWD sudoers rule (see scripts/sudoers-vps-panel.example).
   * `-n` (non-interactive) makes sudo fail fast instead of hanging on a
   * password prompt if the sudoers rule is missing or misconfigured.
   */
  private async testAndReload(): Promise<void> {
    if (!env.NGINX_MANAGED) {
      logger.warn("NGINX_MANAGED=false — skipping `nginx -t` and reload");
      return;
    }
    await systemService.run("nginx", ["-t"], { timeoutMs: 15_000 });
    await systemService.run("sudo", ["-n", "systemctl", "reload", "nginx"], { timeoutMs: 15_000 });
  }
}

export const nginxService = new NginxService();
