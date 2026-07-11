import { assertValidDomain, assertValidPort } from "../validators/sanitize";

export interface NginxTemplateInput {
  domain: string;
  hostPort: number;
}

/**
 * Builds a reverse-proxy server block that forwards `domain` to the
 * container's published loopback port. TLS is intentionally not templated
 * here — run `certbot --nginx -d <domain>` after the site is enabled, which
 * rewrites this file in place to add the `listen 443 ssl;` block and
 * redirect. Re-running the panel's app-creation flow will not overwrite a
 * certbot-modified file unless the app is explicitly recreated.
 */
export function buildNginxServerBlock(input: NginxTemplateInput): string {
  const domain = assertValidDomain(input.domain);
  const hostPort = assertValidPort(input.hostPort, "Host port");

  return [
    `# Managed by vps-management-panel — do not edit outside the panel unless`,
    `# you also disable panel management for this app, changes may be`,
    `# overwritten on the next deploy.`,
    `server {`,
    `    listen 80;`,
    `    listen [::]:80;`,
    `    server_name ${domain};`,
    ``,
    `    location / {`,
    `        proxy_pass http://127.0.0.1:${hostPort};`,
    `        proxy_http_version 1.1;`,
    `        proxy_set_header Upgrade $http_upgrade;`,
    `        proxy_set_header Connection "upgrade";`,
    `        proxy_set_header Host $host;`,
    `        proxy_set_header X-Real-IP $remote_addr;`,
    `        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`,
    `        proxy_set_header X-Forwarded-Proto $scheme;`,
    `        proxy_read_timeout 60s;`,
    `    }`,
    `}`,
    ``,
  ].join("\n");
}
