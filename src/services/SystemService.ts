import { spawn } from "node:child_process";
import { logger } from "../config/logger";

export class SystemCommandError extends Error {
  constructor(
    message: string,
    public readonly command: string,
    public readonly args: string[],
    public readonly exitCode: number | null,
    public readonly stdout: string,
    public readonly stderr: string,
  ) {
    super(message);
    this.name = "SystemCommandError";
  }
}

export interface RunOptions {
  cwd?: string;
  timeoutMs?: number;
  env?: NodeJS.ProcessEnv;
}

/**
 * Only these executables may ever be invoked by the panel. Every call site
 * must reference this map's keys rather than a raw string, so a future
 * refactor cannot accidentally introduce an arbitrary/attacker-influenced
 * binary name.
 */
const ALLOWED_BINARIES = {
  docker: "docker",
  nginx: "nginx",
  git: "git",
  // Used exclusively to run the single fixed command `sudo -n systemctl
  // reload nginx` (see NginxService) under a NOPASSWD sudoers rule scoped
  // to that exact command — see scripts/sudoers-vps-panel.example. Never
  // called with caller-influenced arguments.
  sudo: "sudo",
} as const;

export type AllowedBinary = keyof typeof ALLOWED_BINARIES;

/**
 * Thin, deliberately narrow wrapper around `child_process.spawn`.
 *
 * Hard rules enforced here:
 *   - `shell` is never enabled. Arguments are always passed as an array, so
 *     there is no string concatenation for a shell to reinterpret and no
 *     command injection surface, regardless of what the caller passes as an
 *     individual argument.
 *   - Only binaries in ALLOWED_BINARIES can be executed.
 *   - Every invocation has a timeout and is logged.
 *
 * This class knows nothing about domains, app names, or Docker semantics —
 * that validation happens upstream (see src/validators) before arguments
 * ever reach `run()`. Callers are still responsible for validating any
 * argument that originated from user input.
 */
export class SystemService {
  async run(binary: AllowedBinary, args: string[], options: RunOptions = {}): Promise<{ stdout: string; stderr: string }> {
    const command = ALLOWED_BINARIES[binary];
    if (!command) {
      throw new Error(`Refusing to execute unregistered binary: ${binary}`);
    }
    if (!args.every((a) => typeof a === "string")) {
      throw new Error("All command arguments must be strings");
    }

    const timeoutMs = options.timeoutMs ?? 60_000;

    return new Promise((resolve, reject) => {
      const child = spawn(command, args, {
        cwd: options.cwd,
        env: options.env ?? process.env,
        shell: false,
        stdio: ["ignore", "pipe", "pipe"],
      });

      let stdout = "";
      let stderr = "";
      let timedOut = false;

      const timer = setTimeout(() => {
        timedOut = true;
        child.kill("SIGKILL");
      }, timeoutMs);

      child.stdout.on("data", (chunk) => {
        stdout += chunk.toString();
      });
      child.stderr.on("data", (chunk) => {
        stderr += chunk.toString();
      });

      child.on("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });

      child.on("close", (code) => {
        clearTimeout(timer);
        logger.debug({ command, args, code, cwd: options.cwd }, "system command finished");

        if (timedOut) {
          reject(
            new SystemCommandError(
              `Command timed out after ${timeoutMs}ms: ${command} ${args.join(" ")}`,
              command,
              args,
              code,
              stdout,
              stderr,
            ),
          );
          return;
        }

        if (code !== 0) {
          reject(
            new SystemCommandError(
              `Command failed with exit code ${code}: ${command} ${args.join(" ")}\n${stderr}`,
              command,
              args,
              code,
              stdout,
              stderr,
            ),
          );
          return;
        }

        resolve({ stdout, stderr });
      });
    });
  }
}

export const systemService = new SystemService();
