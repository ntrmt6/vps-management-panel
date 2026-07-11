import path from "node:path";

/**
 * These validators are the last line of defense before any user-supplied
 * string touches the filesystem, Docker, or Nginx. Every value that reaches
 * SystemService, DockerService, or NginxService MUST have passed through one
 * of these first. Reject on any doubt — do not attempt to "clean" input.
 */

const DOMAIN_RE =
  /^(?=.{1,253}$)(?!-)[a-zA-Z0-9-]{1,63}(?<!-)(\.(?!-)[a-zA-Z0-9-]{1,63}(?<!-))+$/;

const APP_NAME_RE = /^[a-z][a-z0-9-]{0,42}[a-z0-9]$|^[a-z]$/;

const COMPOSE_SERVICE_RE = /^[a-z][a-z0-9_-]{0,62}$/;

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

/** Validates a fully-qualified domain name (RFC 1035-ish, ASCII only). */
export function assertValidDomain(domain: unknown): string {
  if (typeof domain !== "string") {
    throw new ValidationError("Domain must be a string");
  }
  const value = domain.trim().toLowerCase();
  if (!DOMAIN_RE.test(value)) {
    throw new ValidationError(
      "Invalid domain name. Expected a plain FQDN like 'app.example.com' with no scheme, path, port, or wildcard.",
    );
  }
  return value;
}

/**
 * Validates a panel-internal app name. This string becomes a directory name
 * under APPS_ROOT, a Docker Compose project/service name, and part of the
 * Nginx config filename — so it is restricted to a conservative slug format.
 */
export function assertValidAppName(name: unknown): string {
  if (typeof name !== "string") {
    throw new ValidationError("App name must be a string");
  }
  const value = name.trim().toLowerCase();
  if (!APP_NAME_RE.test(value)) {
    throw new ValidationError(
      "Invalid app name. Use 1-44 lowercase letters, digits, and hyphens; must start with a letter and not end with a hyphen.",
    );
  }
  return value;
}

export function assertValidComposeServiceName(name: unknown): string {
  if (typeof name !== "string") {
    throw new ValidationError("Service name must be a string");
  }
  if (!COMPOSE_SERVICE_RE.test(name)) {
    throw new ValidationError("Invalid Docker Compose service name.");
  }
  return name;
}

export function assertValidPort(port: unknown, label = "Port"): number {
  const n = typeof port === "string" ? Number(port) : port;
  if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > 65535) {
    throw new ValidationError(`${label} must be an integer between 1 and 65535.`);
  }
  return n;
}

/**
 * Only permit https:// git remotes with a plain host/path — no shell
 * metacharacters, no `--upload-pack` style option smuggling (git treats a
 * leading '-' as a flag), no ssh/local file paths.
 */
const GIT_URL_RE = /^https:\/\/[a-zA-Z0-9.-]+(:[0-9]+)?\/[a-zA-Z0-9._~\-/]+(\.git)?$/;

export function assertValidGitUrl(url: unknown): string {
  if (typeof url !== "string") {
    throw new ValidationError("Repository URL must be a string");
  }
  const value = url.trim();
  if (value.startsWith("-")) {
    throw new ValidationError("Invalid repository URL.");
  }
  if (!GIT_URL_RE.test(value)) {
    throw new ValidationError(
      "Invalid repository URL. Only https:// git remotes are supported (e.g. https://github.com/owner/repo.git).",
    );
  }
  return value;
}

/**
 * Ensures `candidate` resolves to a path inside `root`, preventing path
 * traversal (`../..`) from ever reaching a filesystem or Docker operation.
 */
export function assertPathWithinRoot(root: string, candidate: string): string {
  const resolvedRoot = path.resolve(root);
  const resolvedCandidate = path.resolve(candidate);
  const relative = path.relative(resolvedRoot, resolvedCandidate);
  if (relative === "" || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new ValidationError("Resolved path escapes the allowed root directory.");
  }
  return resolvedCandidate;
}

/** Environment variable key validation for the .env manager. */
const ENV_KEY_RE = /^[A-Z_][A-Z0-9_]*$/;

export function assertValidEnvKey(key: unknown): string {
  if (typeof key !== "string" || !ENV_KEY_RE.test(key)) {
    throw new ValidationError(
      `Invalid environment variable name${typeof key === "string" ? `: '${key}'` : ""}. Use upper-case letters, digits, and underscores, starting with a letter or underscore.`,
    );
  }
  return key;
}

/** Environment variable values may not contain raw newlines (dotenv would split them into new keys). */
export function assertValidEnvValue(value: unknown): string {
  if (typeof value !== "string") {
    throw new ValidationError("Environment variable value must be a string");
  }
  if (/[\r\n\0]/.test(value)) {
    throw new ValidationError("Environment variable value may not contain newlines or null bytes.");
  }
  return value;
}
