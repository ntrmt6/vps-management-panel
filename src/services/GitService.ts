import { systemService } from "./SystemService";
import { assertValidGitUrl, assertPathWithinRoot } from "../validators/sanitize";
import { env } from "../config/env";

/**
 * Clones a validated https:// repository URL into a validated destination
 * directory. `--` is passed before positional arguments so git can never
 * interpret the URL as a flag even if validation were somehow bypassed
 * upstream (defense in depth on top of assertValidGitUrl's leading-dash
 * check).
 */
export class GitService {
  async clone(repoUrl: string, destDir: string): Promise<void> {
    const url = assertValidGitUrl(repoUrl);
    const dest = assertPathWithinRoot(env.APPS_ROOT, destDir);

    await systemService.run("git", ["clone", "--depth", "1", "--", url, dest], {
      timeoutMs: 3 * 60_000,
    });
  }
}

export const gitService = new GitService();
