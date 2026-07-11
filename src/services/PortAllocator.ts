import net from "node:net";
import { env } from "../config/env";
import { appRegistry } from "./AppRegistry";

/**
 * Picks a free host port for a new app's container binding. "Free" means
 * both: not already recorded against another managed app, and not currently
 * bindable-checked on 127.0.0.1 (catches ports used by something the panel
 * doesn't know about).
 */
export class PortAllocator {
  async allocate(): Promise<number> {
    const used = await appRegistry.allocatedPorts();

    for (let port = env.PORT_RANGE_MIN; port <= env.PORT_RANGE_MAX; port++) {
      if (used.has(port)) continue;
      if (await this.isPortFree(port)) {
        return port;
      }
    }

    throw new Error(
      `No free host port available in range ${env.PORT_RANGE_MIN}-${env.PORT_RANGE_MAX}. Widen PORT_RANGE_MIN/PORT_RANGE_MAX.`,
    );
  }

  private isPortFree(port: number): Promise<boolean> {
    return new Promise((resolve) => {
      const tester = net
        .createServer()
        .once("error", () => resolve(false))
        .once("listening", () => {
          tester.close(() => resolve(true));
        })
        .listen(port, "127.0.0.1");
    });
  }
}

export const portAllocator = new PortAllocator();
