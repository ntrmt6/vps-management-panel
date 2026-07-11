import fs from "node:fs/promises";
import path from "node:path";
import { env } from "../config/env";
import { ManagedApp } from "../types";

const REGISTRY_FILE = path.join(env.DATA_DIR, "apps.json");

/**
 * Minimal JSON-file-backed store for managed app records. This is
 * intentionally not a database — the panel manages a handful to a few dozen
 * apps, not thousands, so a single JSON file with atomic writes and an
 * in-process write queue is simpler to operate and back up (`cp
 * data/apps.json backup/`) than adding a DB dependency.
 *
 * All mutating methods are funneled through `#enqueue` so concurrent API
 * requests can never interleave a read-modify-write cycle and silently lose
 * an update.
 */
export class AppRegistry {
  private queue: Promise<unknown> = Promise.resolve();
  private cache: ManagedApp[] | null = null;

  private async load(): Promise<ManagedApp[]> {
    if (this.cache) return this.cache;
    try {
      const raw = await fs.readFile(REGISTRY_FILE, "utf-8");
      this.cache = JSON.parse(raw) as ManagedApp[];
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        this.cache = [];
      } else {
        throw err;
      }
    }
    return this.cache;
  }

  private async persist(apps: ManagedApp[]): Promise<void> {
    await fs.mkdir(env.DATA_DIR, { recursive: true });
    const tmpFile = `${REGISTRY_FILE}.${process.pid}.tmp`;
    await fs.writeFile(tmpFile, JSON.stringify(apps, null, 2), { mode: 0o600 });
    await fs.rename(tmpFile, REGISTRY_FILE);
    this.cache = apps;
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.queue.then(fn, fn);
    this.queue = result.catch(() => undefined);
    return result;
  }

  async list(): Promise<ManagedApp[]> {
    return [...(await this.load())];
  }

  async getById(id: string): Promise<ManagedApp | undefined> {
    return (await this.load()).find((a) => a.id === id);
  }

  async getByDomain(domain: string): Promise<ManagedApp | undefined> {
    return (await this.load()).find((a) => a.domain === domain);
  }

  async getByName(name: string): Promise<ManagedApp | undefined> {
    return (await this.load()).find((a) => a.name === name);
  }

  async add(app: ManagedApp): Promise<ManagedApp> {
    return this.enqueue(async () => {
      const apps = await this.load();
      if (apps.some((a) => a.domain === app.domain || a.name === app.name)) {
        throw new Error(`An app with this name or domain is already registered.`);
      }
      const next = [...apps, app];
      await this.persist(next);
      return app;
    });
  }

  async update(id: string, patch: Partial<ManagedApp>): Promise<ManagedApp> {
    return this.enqueue(async () => {
      const apps = await this.load();
      const idx = apps.findIndex((a) => a.id === id);
      if (idx === -1) throw new Error(`No app registered with id ${id}`);
      const current = apps[idx]!;
      const updated: ManagedApp = { ...current, ...patch, updatedAt: new Date().toISOString() };
      const next = [...apps];
      next[idx] = updated;
      await this.persist(next);
      return updated;
    });
  }

  async remove(id: string): Promise<void> {
    return this.enqueue(async () => {
      const apps = await this.load();
      const next = apps.filter((a) => a.id !== id);
      await this.persist(next);
    });
  }

  /** Every host port currently allocated, used by PortAllocator to avoid collisions. */
  async allocatedPorts(): Promise<Set<number>> {
    return new Set((await this.load()).map((a) => a.hostPort));
  }
}

export const appRegistry = new AppRegistry();
