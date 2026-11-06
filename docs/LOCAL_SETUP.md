# Run the platform on your computer

Written for Windows 10 (22H2) or Windows 11. macOS and Linux differences are at the end.

## 1. Computer requirements

- 8 GB RAM minimum, 16 GB recommended (Docker Desktop uses 2 to 4 GB)
- 15 GB free disk space
- Hardware virtualisation enabled in BIOS/UEFI (needed by Docker Desktop; on by default on most laptops)
- Internet access to registry.npmjs.org, binaries.prisma.sh and Docker Hub during installation
- Free ports: 3000 (web), 4000 (API), 5432 (PostgreSQL), 6379 (Redis), 1025 and 8025 (Mailpit), 9000 and 9001 (MinIO)

## 2. Software to install

| Software           | Version                 | Where                                          | Used for                                                |
| ------------------ | ----------------------- | ---------------------------------------------- | ------------------------------------------------------- |
| Node.js            | 22 LTS (22.12 or newer) | https://nodejs.org (Windows Installer .msi)    | Runs the API, web app and tools                         |
| pnpm               | 10.28.0                 | `npm install -g pnpm@10.28.0`                  | Installs the project's packages                         |
| WSL 2              | latest                  | `wsl --install`                                | Required by Docker Desktop on Windows                   |
| Docker Desktop     | latest                  | https://www.docker.com/products/docker-desktop | PostgreSQL 16, Redis 7, Mailpit and MinIO in containers |
| Visual Studio Code | latest (optional)       | https://code.visualstudio.com                  | Editing the code                                        |
| Git for Windows    | latest (optional)       | https://git-scm.com                            | Version control; Git Bash runs the `.sh` helper scripts |

Docker Desktop is free for businesses with fewer than 250 employees and less than USD 10 million
annual revenue; larger organisations need a paid Docker subscription.

### Install steps

1. **Node.js**: run the .msi. Keep the defaults. The "Tools for Native Modules" option is not needed.
2. **pnpm**: open a new PowerShell window and run:
   ```powershell
   npm install -g pnpm@10.28.0
   ```
3. **WSL 2**: open PowerShell **as Administrator** and run, then restart the computer:
   ```powershell
   wsl --install
   ```
4. **Docker Desktop**: run the installer, keep "Use WSL 2 instead of Hyper-V" ticked, restart if asked,
   then start Docker Desktop and wait until it shows "Engine running".

### Check the installation

Open a new PowerShell window (normal user):

```powershell
node -v            # v22.x.x (22.12 or newer)
pnpm -v            # 10.28.0
docker version     # shows Client and Server sections
docker compose version
```

If `pnpm -v` fails with "running scripts is disabled on this system", allow local scripts once:

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
```

## 3. Get the project

Extract `referral-network-platform-phase-1.zip` to a short path, for example `C:\dev`.
Short paths avoid Windows path-length errors inside `node_modules`.

```powershell
cd C:\dev\referral-network-platform
```

## 4. Configure

```powershell
Copy-Item .env.example .env
notepad .env
```

In `.env`, change `SEED_SUPER_ADMIN_EMAIL=admin@example.com` to the email you will sign in with.
In local development no real email is sent: every email is caught by Mailpit. Leave the other
values as they are.

## 5. First run

Run these once, in the project folder:

```powershell
docker compose up -d        # starts PostgreSQL, Redis, Mailpit and MinIO
docker compose ps           # postgres, redis and minio should show "healthy" after a few seconds

pnpm install                # downloads packages (a few minutes the first time)
pnpm build:packages         # builds the plugin SDK, shared package and bundled plugins
pnpm db:migrate             # creates the database tables
pnpm db:seed                # loads modules, settings and makes your email a Super Admin
```

## 6. Start the application

Use two PowerShell windows, both in the project folder.

Window 1, the API (also runs the background jobs in development):

```powershell
pnpm dev:api
```

Wait for `API listening on port 4000`.

Window 2, the web app:

```powershell
pnpm dev:web
```

Wait for `Ready`.

## 7. Sign in

1. Open http://localhost:3000 (use `localhost`, not `127.0.0.1`).
2. Click **Sign in**, enter the email from `SEED_SUPER_ADMIN_EMAIL`, click **Email me a sign-in code**.
3. Open Mailpit at http://localhost:8025, open the newest email and copy the 6-digit code.
4. Enter the code. The Administration menu appears because the account is a Super Admin.

Other addresses work too: any new email registers a normal member account.

Useful addresses:

| Address                       | What it is                                              |
| ----------------------------- | ------------------------------------------------------- |
| http://localhost:3000         | Web app                                                 |
| http://localhost:4000/v1/docs | API documentation (OpenAPI)                             |
| http://localhost:8025         | Mailpit: all emails sent by the platform                |
| http://localhost:9001         | MinIO console (user `rnp`, password `rnp-minio-secret`) |

## 8. Run the automated tests (optional)

```powershell
pnpm db:migrate:test        # once, and again after new migrations
pnpm test                   # unit tests
pnpm test:e2e               # end-to-end tests against PostgreSQL and Redis
```

## 9. Daily use

Start:

```powershell
docker compose up -d
pnpm dev:api                # window 1
pnpm dev:web                # window 2
```

Stop: press `Ctrl+C` in both windows, then:

```powershell
docker compose stop
```

Start again from an empty database (deletes all local data):

```powershell
docker compose down -v
docker compose up -d
pnpm db:migrate
pnpm db:seed
```

## 10. Problems and fixes

| Symptom                                                                             | Fix                                                                                                                                                                                                |
| ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm` is not recognised                                                            | Close and reopen PowerShell. If it still fails, run `npm install -g pnpm@10.28.0` again.                                                                                                           |
| "running scripts is disabled on this system"                                        | `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`                                                                                                                                              |
| Docker: "WSL 2 installation is incomplete" or "Virtualization support not detected" | Run `wsl --update` as Administrator; enable virtualisation (Intel VT-x / AMD-V) in BIOS.                                                                                                           |
| `docker compose up` says port 5432 is already allocated                             | Another PostgreSQL is installed. Stop its Windows service, or change `'5432:5432'` to `'5433:5432'` in `docker-compose.yml` and use port 5433 in `DATABASE_URL` and `TEST_DATABASE_URL` in `.env`. |
| `prisma generate` or `db:migrate` fails while downloading                           | The computer must reach binaries.prisma.sh. Behind a company proxy, set `HTTPS_PROXY` before running pnpm.                                                                                         |
| API stops with "Invalid environment configuration"                                  | `.env` is missing or a secret was shortened. Copy `.env.example` to `.env` again.                                                                                                                  |
| `ECONNREFUSED` on port 5432 or 6379                                                 | Docker Desktop is not running or `docker compose up -d` was not run.                                                                                                                               |
| Sign-in says "Origin not allowed"                                                   | Open the site as http://localhost:3000.                                                                                                                                                            |
| No email in Mailpit                                                                 | Check window 1 for errors. In Admin → Settings → Email, the provider must be SMTP, host `localhost`, port `1025`.                                                                                  |
| Errors about long paths during `pnpm install`                                       | Move the project to a shorter folder such as `C:\dev\rnp`.                                                                                                                                         |

## macOS and Linux

- macOS: install Node.js 22 (installer from nodejs.org, or `brew install node@22`), then
  `npm install -g pnpm@10.28.0`, and Docker Desktop for Mac.
- Linux: install Node.js 22 (for example with nvm), `npm install -g pnpm@10.28.0`, and Docker Engine
  with the Compose plugin.
- Use `cp .env.example .env` instead of `Copy-Item`. All other commands are the same.
