# VPS Management Panel

A self-hosted, lightweight panel for running your own apps and static sites
on an unmanaged Ubuntu VPS: each app runs in its own Docker container, host
Nginx reverse-proxies domains to those containers, and everything is driven
through a small authenticated TypeScript API.

## Architecture

```
Browser / API client
        │  JWT bearer token
        ▼
Express API (127.0.0.1:4000)
        │
        ├── AppService            orchestrates the create/delete pipeline
        │     ├── AppRegistry     JSON-file store of managed app records
        │     ├── PortAllocator   picks a free host port per app
        │     ├── GitService      validated `git clone` (spawn, no shell)
        │     ├── DockerService   dockerode (list/inspect) + `docker compose` CLI
        │     └── NginxService    writes site config, symlinks, reload
        │
        └── EnvFileService        per-app .env read/edit/write + restart
                │
                ▼
        SystemService  ← the ONLY module allowed to spawn a process
                │           (docker / git / nginx / sudo — allowlisted binaries,
                │            args always passed as an array, shell: false)
                ▼
   Docker Engine (unix socket) · docker compose CLI · host Nginx · sudo systemctl
```

Every user-supplied string (domain, app name, port, git URL, env var
key/value) is validated in `src/validators/sanitize.ts` **before** it can
reach `SystemService`, a compose/Nginx template, or a filesystem path. See
the "Security model" section below for the specifics.

## Project layout

```
src/
  config/        env parsing (zod) + logger
  types/         shared TypeScript types
  validators/    sanitize.ts (regex/allowlist guards) + schemas.ts (zod request schemas)
  services/
    SystemService.ts    safe spawn() wrapper, binary allowlist
    DockerService.ts    dockerode + `docker compose` orchestration
    NginxService.ts     site config write/symlink/test/reload
    GitService.ts       validated git clone
    AppRegistry.ts      JSON-file app store, serialized writes
    PortAllocator.ts    free host port selection
    AppService.ts       create/list/delete pipeline (the orchestrator)
    EnvFileService.ts   per-app .env read/edit/write + restart
  templates/     docker-compose.yml / Dockerfile / nginx server block generators
  middleware/    JWT auth guard, central error handler
  routes/        auth, apps, apps/:id/env
  app.ts         Express app factory (helmet, cors, rate limiting)
  index.ts       process entrypoint
scripts/
  generate-password-hash.ts   interactive bcrypt hash generator for .env
  vps-panel.service           systemd unit
  sudoers-vps-panel.example   NOPASSWD rule for `systemctl reload nginx`
```

## Prerequisites (Ubuntu host)

- Node.js 20+
- Docker Engine + the `docker compose` plugin (`docker compose version` should work)
- Nginx installed at the host level (`apt install nginx`)
- A dedicated, unprivileged system user to run the panel (referred to below as `panel`)

## Setup

```bash
# 1. Create a system user for the panel and add it to the docker group
sudo useradd --system --create-home --shell /usr/sbin/nologin panel
sudo usermod -aG docker panel

# 2. Deploy the code
sudo mkdir -p /opt/vps-panel
sudo chown panel:panel /opt/vps-panel
sudo -u panel git clone <this-repo> /opt/vps-panel
cd /opt/vps-panel
sudo -u panel npm ci
sudo -u panel npm run build

# 3. Configure
sudo -u panel cp .env.example .env
# Generate a strong JWT secret:
openssl rand -hex 64
# Generate the admin password hash:
sudo -u panel npm run hash-password
# Edit .env and fill in ADMIN_USERNAME, ADMIN_PASSWORD_HASH, JWT_SECRET, APPS_ROOT

# 4. Allow the panel to reload Nginx without a password (nothing else)
sudo visudo -cf scripts/sudoers-vps-panel.example
sudo cp scripts/sudoers-vps-panel.example /etc/sudoers.d/vps-panel
sudo chmod 440 /etc/sudoers.d/vps-panel

# 5. Point APPS_ROOT at a directory the panel user owns
sudo mkdir -p /opt/vps-panel/apps
sudo chown panel:panel /opt/vps-panel/apps

# 6. Install and start the systemd service
sudo cp scripts/vps-panel.service /etc/systemd/system/vps-panel.service
sudo systemctl daemon-reload
sudo systemctl enable --now vps-panel
sudo systemctl status vps-panel
```

The panel binds to `127.0.0.1:4000` only — it is never exposed directly to
the internet. Reach it either over SSH port-forwarding
(`ssh -L 4000:localhost:4000 you@vps`) or by adding it as its own Nginx
managed site pointing at `127.0.0.1:4000` with its own TLS cert and
authentication in front, exactly like any other app it manages.

### Next.js apps

The built-in Next.js Dockerfile template assumes the target repo sets
`output: 'standalone'` in `next.config.js`. If a repo doesn't, the build
will still run but the resulting image will be needlessly large (it's a
foundation to extend, not a universal Next.js builder).

### TLS

Nginx site generation only creates the port-80 reverse-proxy block. After a
site is live, issue a certificate the normal way:

```bash
sudo certbot --nginx -d your-domain.com
```

Certbot rewrites the file in `sites-available` in place to add the 443
block and redirect; the panel will not overwrite that file again unless the
app is deleted and recreated.

## API

All routes except `/api/health` and `/api/auth/login` require
`Authorization: Bearer <token>`.

| Method | Path                    | Description                                   |
|--------|-------------------------|------------------------------------------------|
| POST   | `/api/auth/login`       | `{ username, password }` → `{ token }`        |
| GET    | `/api/apps`             | List managed apps + live container status     |
| GET    | `/api/apps/:id`         | Get one app + live container status           |
| POST   | `/api/apps`             | Create an app (see body below)                |
| DELETE | `/api/apps/:id`         | Tear down containers, Nginx site, and files    |
| GET    | `/api/apps/:id/env`     | Parsed key/value `.env` contents               |
| PUT    | `/api/apps/:id/env`     | Merge-update `.env` values, restarts container |

`POST /api/apps` body:

```json
{
  "name": "my-app",
  "domain": "app.example.com",
  "type": "static",
  "internalPort": 3000,
  "repoUrl": "https://github.com/owner/repo.git"
}
```

- `type: "static"` serves `public/` via an `nginx:alpine` container.
  `repoUrl` is optional — omit it to get a placeholder `index.html` you can
  replace by editing files under `<APPS_ROOT>/<name>/public`.
- `type: "nextjs"` requires `repoUrl` and builds the repo with the
  generated Dockerfile (see the Next.js note above). `internalPort` is what
  the app listens on inside the container.

## Security model

- **No shell strings, ever.** `SystemService` spawns processes with
  `shell: false` and an argument array; there is no string concatenation a
  malicious domain/app name could break out of. Only four binaries
  (`docker`, `git`, `nginx`, `sudo`) can be invoked at all, and `sudo` is
  only ever called with one hardcoded argument list
  (`-n systemctl reload nginx`).
- **Strict input validation before any side effect.** `src/validators/sanitize.ts`
  enforces: domain names as plain FQDNs, app names as a conservative
  lowercase slug (also used as the Docker Compose service name and the
  Nginx config filename), ports as integers in range, git URLs restricted
  to `https://`, and filesystem paths checked to resolve inside their
  intended root (blocks `../` traversal).
- **Principle of least privilege.** The panel process itself never runs as
  root. It needs membership in the `docker` group (equivalent to root on
  the host, same as any Docker user) and one narrowly scoped passwordless
  sudo rule for reloading Nginx — nothing else.
- **Auth.** Single admin user, bcrypt-hashed password, JWT bearer tokens
  with a configurable expiry. Login is rate-limited; all API routes share a
  coarser global rate limit. `helmet` sets standard security headers.
- **Container network exposure.** Every app container publishes its port
  bound to `127.0.0.1` only (`127.0.0.1:<hostPort>:<containerPort>` in the
  generated `docker-compose.yml`) — the only way in from the public
  internet is through host Nginx.
- **`.env` files** are written with `0600` permissions and are excluded
  from git via `.gitignore`.

## Local development (without a real Ubuntu host)

Set `NGINX_MANAGED=false` in `.env` to skip `nginx -t` / reload calls, and
point `DOCKER_SOCKET_PATH` at a local Docker Desktop/colima socket. App
creation will still write real compose files and run `docker compose up`,
just without touching Nginx.

```bash
npm install
npm run dev
```
