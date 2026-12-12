# Deploying nFilter

This guide puts nFilter on one server: a **Linux cloud server** (Ubuntu 22.04/24.04 shown, other distros are
similar) or a **Windows 10 VPS**. Both run the same pieces:

| Piece | What it is | Listens on |
| --- | --- | --- |
| Web app | `next start` (pages + API) | `127.0.0.1:3000` |
| Worker | `npm run worker` (`scripts/worker.ts`): queued email/SMS/WhatsApp sends, index rebuilds | nothing |
| MySQL 8 | the data | `127.0.0.1:3306` |
| Reverse proxy | nginx (Linux) or Caddy/IIS (Windows): HTTPS in front of the web app | `80`, `443` |

Only ports 80 and 443 (plus SSH or RDP for you) should be open to the internet.

> **HTTPS is required for logging in.** In production the session cookie carries the `Secure` flag
> (`src/lib/auth.ts`), so browsers only keep it over HTTPS. Over plain `http://<server-ip>:3000` the login form
> succeeds but you are sent straight back to the login page. `http://localhost:3000` on the server itself works,
> which is handy for a first check.

Contents: [Prerequisites](#1-prerequisites) · [Get the code](#2-get-the-code) · [MySQL](#3-create-the-mysql-database-and-user) ·
[.env.local](#4-configure-envlocal) · [Install and build](#5-install-migrate-and-build) ·
[Run on Linux](#6-run-on-linux) · [Run on Windows](#7-run-on-windows-10-vps) · [Updating](#8-updating-after-git-pull) ·
[Backup and restore](#9-backup-and-restore) · [Firewall](#10-firewall-and-ports) · [Troubleshooting](#11-troubleshooting)

---

## 1. Prerequisites

- **Node.js 20.9 or newer** (Next.js 16 requires it). Use the current LTS (22 or 24); Node 20 is out of support.
- **MySQL 8.0 or newer** (8.4 LTS is fine). JSON functions are required, so MariaDB and MySQL 5.7 won't work.
- **Git**.
- A domain name pointing at the server (an `A` record), for HTTPS.

### Linux (Ubuntu)

```bash
sudo apt update
sudo apt install -y git mysql-server nginx
# Node.js LTS from NodeSource (or use nvm)
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
node -v && npm -v && mysql --version
```

### Windows 10 VPS

Install these with their normal installers, then open a **new** PowerShell window so `PATH` is updated:

- Node.js LTS: <https://nodejs.org> (the `.msi`; tick "Add to PATH").
- MySQL: <https://dev.mysql.com/downloads/installer/> or the MySQL 8.4 MSI. Choose "Server only", keep port
  3306, and set a root password. It installs MySQL as a Windows service that starts with Windows.
- Git for Windows: <https://git-scm.com/download/win>.

```powershell
node -v; npm -v; git --version
& "C:\Program Files\MySQL\MySQL Server 8.4\bin\mysql.exe" --version   # adjust 8.4 / 8.0 to your version
```

Optionally add `C:\Program Files\MySQL\MySQL Server 8.x\bin` to the system `PATH` so `mysql` and `mysqldump`
work in any window.

## 2. Get the code

```bash
# Linux
sudo mkdir -p /opt/nfilter && sudo chown $USER: /opt/nfilter
git clone <your-repo-url> /opt/nfilter
cd /opt/nfilter
```

```powershell
# Windows
mkdir C:\Users\Public\WebApplication -Force
git clone <your-repo-url> C:\Users\Public\WebApplication\nfilter
cd C:\Users\Public\WebApplication\nfilter
```

The rest of this guide runs commands from that folder.

## 3. Create the MySQL database and user

Log in as root (`sudo mysql` on Ubuntu, `mysql -u root -p` on Windows) and run, with your own strong password:

```sql
CREATE DATABASE nfilter CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE USER 'nfilter'@'localhost' IDENTIFIED BY 'change-me';
CREATE USER 'nfilter'@'127.0.0.1' IDENTIFIED BY 'change-me';
GRANT ALL ON nfilter.* TO 'nfilter'@'localhost';
GRANT ALL ON nfilter.* TO 'nfilter'@'127.0.0.1';
FLUSH PRIVILEGES;
```

Both hosts are created because MySQL matches `localhost` and `127.0.0.1` as different hosts depending on how
the app connects. Check the login before going on:

```bash
mysql -u nfilter -p -h 127.0.0.1 nfilter -e "SELECT 1"
```

MySQL on Ubuntu listens on `127.0.0.1` only by default. On Windows it listens on all interfaces, so keep port
3306 closed in the firewall (section 10).

## 4. Configure `.env.local`

```bash
cp .env.example .env.local          # Linux
copy .env.example .env.local        # Windows
```

Then edit `.env.local`. A production example:

```dotenv
# Database. URL-encode the password if it has special characters (see Troubleshooting).
DATABASE_URL=mysql://nfilter:change-me@127.0.0.1:3306/nfilter?allowPublicKeyRetrieval=true

# Email through SMTP (leave EMAIL_PROVIDER=mock to record messages in the outbox without sending)
EMAIL_PROVIDER=smtp
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=news@example.com
SMTP_PASS=your-smtp-password
SMTP_FROM="Acme <news@example.com>"
# SMTP_REPLY_TO=support@example.com
SMS_PROVIDER=mock
WHATSAPP_PROVIDER=mock

# Background jobs: the separate worker process does the sending, the web app doesn't.
NFILTER_WORKER=off
WORKER_CONCURRENCY=4
ACTIONS_INLINE_LIMIT=0
```

What the settings do:

| Variable | Meaning |
| --- | --- |
| `DATABASE_URL` | MySQL connection. `allowPublicKeyRetrieval=true` lets MySQL 8's default `caching_sha2_password` login work without TLS; it is fine when MySQL is on the same server. For a remote database, use TLS instead. |
| `EMAIL_PROVIDER` | `mock` or `smtp`. With `smtp`, fill in `SMTP_*`. `SMTP_SECURE` defaults to `true` on port 465 (implicit TLS); on 587 use `false` and the connection is upgraded with STARTTLS. |
| `SMTP_FROM` / `SMTP_REPLY_TO` | Default sender and reply-to address. |
| `SMS_PROVIDER`, `WHATSAPP_PROVIDER` | Only `mock` exists today. |
| `NFILTER_WORKER=off` | Stops the web app from running its own in-process worker (`src/instrumentation.ts`). Set it when you run the separate worker below. If you don't run a separate worker, leave it unset, or queued sends will never go out. |
| `WORKER_CONCURRENCY` | Jobs one worker runs at once (1 to 32, default 4). |
| `ACTIONS_INLINE_LIMIT` | Runs with up to this many rows are sent inside the web request (default 500). `0` queues every run for the worker, which is best in production. |
| `WORKER_POLL_MS` | Optional: how often the worker checks the queue (default 2000 ms). |
| `MYSQLDUMP` | Optional: full path to `mysqldump` for `npm run db:backup` (useful on Windows, section 9). |
| `TEST_DATABASE_URL` | Only for running tests. Not needed on a server. |

Both the web app and the worker read `.env.local` from the app folder. After changing it, restart both
(`pm2 restart all`).

Two `.env` gotchas: values are expanded, so a literal `$` must be written `\$`; and wrap values with spaces in
double quotes.

## 5. Install, migrate and build

```bash
npm ci                 # exact versions from package-lock.json
npm run db:migrate     # creates or updates the tables (drizzle/ migrations)
npm run build          # production build into .next/
```

- Run `npm ci` **without** `NODE_ENV=production` set (and without `--omit=dev`). The build needs dev
  dependencies (TypeScript, Tailwind), and the worker and `db:*` scripts run through `tsx`, which is a dev
  dependency.
- Don't run `npm run db:seed` on a real server; it loads demo data.
- Quick check: `npx next start -p 3000`, then open `http://localhost:3000` on the server. Stop it with Ctrl+C
  and set up a process manager below.

After the first start, open the site and **sign up right away**: the first account becomes the owner of any data
that existed before accounts were added.

## 6. Run on Linux

### 6a. pm2 (recommended)

Create `ecosystem.config.cjs` in the app folder (it works on Windows too):

```js
// ecosystem.config.cjs
module.exports = {
  apps: [
    {
      name: "nfilter",
      cwd: __dirname,
      script: "node_modules/next/dist/bin/next",
      args: "start -p 3000 -H 127.0.0.1",
      instances: 1, // keep one: the login rate limit is per process
      env: { NODE_ENV: "production", NFILTER_WORKER: "off" },
    },
    {
      name: "nfilter-worker",
      cwd: __dirname,
      script: "node_modules/tsx/dist/cli.mjs",
      args: "--conditions=react-server scripts/worker.ts",
      env: { NODE_ENV: "production" },
    },
  ],
};
```

```bash
sudo npm install -g pm2
pm2 start ecosystem.config.cjs
pm2 status                       # both should be "online"
pm2 save                         # remember this process list
pm2 startup                      # prints a sudo command: run it so pm2 starts on boot
pm2 install pm2-logrotate        # keep log files from growing forever
```

`-H 127.0.0.1` keeps port 3000 off the internet; nginx is the only way in. Drop it while testing without nginx.

### 6b. systemd (alternative to pm2)

`/etc/systemd/system/nfilter.service`:

```ini
[Unit]
Description=nFilter web
After=network.target mysql.service

[Service]
User=YOUR_USER
WorkingDirectory=/opt/nfilter
Environment=NODE_ENV=production NFILTER_WORKER=off
ExecStart=/usr/bin/node node_modules/next/dist/bin/next start -p 3000 -H 127.0.0.1
Restart=always

[Install]
WantedBy=multi-user.target
```

`/etc/systemd/system/nfilter-worker.service`:

```ini
[Unit]
Description=nFilter worker
After=network.target mysql.service

[Service]
User=YOUR_USER
WorkingDirectory=/opt/nfilter
Environment=NODE_ENV=production
ExecStart=/usr/bin/node node_modules/tsx/dist/cli.mjs --conditions=react-server scripts/worker.ts
Restart=always

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now nfilter nfilter-worker
systemctl status nfilter nfilter-worker
journalctl -u nfilter -f          # logs
```

With systemd, replace `pm2 stop/restart all` in section 8 with `sudo systemctl stop/restart nfilter nfilter-worker`.

### 6c. nginx reverse proxy with HTTPS (certbot)

`/etc/nginx/sites-available/nfilter`:

```nginx
server {
    listen 80;
    server_name nfilter.example.com;

    client_max_body_size 50m;   # CSV imports

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_read_timeout 300s;    # long imports/exports
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/nfilter /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx

sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d nfilter.example.com     # adds HTTPS and the http -> https redirect
sudo certbot renew --dry-run                    # renewal is automatic; this checks it
```

## 7. Run on Windows 10 VPS

Run these in PowerShell from `C:\Users\Public\WebApplication\nfilter`, after section 5.

### 7a. pm2

```powershell
npm install -g pm2 pm2-windows-startup
```

**Don't use `pm2 start npm -- start` on Windows.** pm2 then tries to run `npm` as a JavaScript file and fails
with `Script not found: ...\start` (or starts and immediately errors). Point pm2 at the Next.js script itself:

```powershell
pm2 start node_modules\next\dist\bin\next --name nfilter -- start
```

The worker needs the same treatment (`pm2 start npm -- run worker` fails the same way):

```powershell
pm2 start node_modules\tsx\dist\cli.mjs --name nfilter-worker -- --conditions=react-server scripts/worker.ts
```

Or, simpler and identical to Linux, use the `ecosystem.config.cjs` from section 6a:

```powershell
pm2 start ecosystem.config.cjs
pm2 status
```

Remember `NFILTER_WORKER=off` in `.env.local` (or the ecosystem file) when the worker runs separately.

### 7b. Start on boot

```powershell
pm2 save                 # remember the process list
pm2-startup install      # from pm2-windows-startup: runs "pm2 resurrect" when Windows starts
```

`pm2-windows-startup` uses a registry "Run" entry, so pm2 comes back when **your user logs in**. On a VPS that
nobody logs into after a reboot, add a Task Scheduler task instead: trigger "At startup", "Run whether user is
logged on or not", action `C:\Program Files\nodejs\pm2.cmd` (or `%APPDATA%\npm\pm2.cmd`) with argument
`resurrect`, start in the app folder, running as the same user that ran `pm2 save`.

### 7c. HTTPS on Windows

Logins need HTTPS (see the top of this guide). The simplest option is **Caddy**, which gets and renews Let's
Encrypt certificates by itself:

1. Download `caddy.exe` from <https://caddyserver.com/download> to `C:\caddy\`.
2. Create `C:\caddy\Caddyfile`:

   ```
   nfilter.example.com {
       reverse_proxy 127.0.0.1:3000
   }
   ```

3. Install it as a service (in an Administrator PowerShell):

   ```powershell
   sc.exe create caddy start= auto binPath= "C:\caddy\caddy.exe run --config C:\caddy\Caddyfile"
   sc.exe start caddy
   ```

Ports 80 and 443 must be open (section 10) and the domain must point at the VPS. If you prefer IIS, use the
URL Rewrite and Application Request Routing modules as a reverse proxy to `http://127.0.0.1:3000`, and
win-acme for the certificate.

## 8. Updating after `git pull`

```bash
git pull
npm run db:backup -- ../nfilter-backup-before-update.sql   # Windows: ..\nfilter-backup-before-update.sql
pm2 stop all
npm ci
npm run db:migrate
npm run build
pm2 restart all
pm2 status
```

- Back up before every migration; some migrations rewrite tables and can't be undone without the backup.
- Stop before `npm ci` and `build`: on Windows, running processes lock files in `node_modules` and `.next`, and
  on both systems the worker shouldn't run against a half-migrated database.
- If the update changed `.env.example`, compare it with your `.env.local` and add new settings.
- If something breaks, see [Restore](#restore), check out the previous commit (`git checkout <old-commit>`),
  and run `npm ci`, `npm run build`, `pm2 restart all` again.

## 9. Backup and restore

### Backup

```bash
npm run db:backup -- ../backups/nfilter-2026-12-12.sql
```

It uses `mysqldump` when it finds it (the `MYSQLDUMP` setting, the usual macOS/Linux paths, or `PATH`) and
otherwise writes the same kind of SQL file itself. On Windows, either add MySQL's `bin` folder to `PATH` or
point at it in `.env.local`:

```dotenv
MYSQLDUMP="C:\Program Files\MySQL\MySQL Server 8.4\bin\mysqldump.exe"
```

Scheduled daily backup:

```bash
# Linux: crontab -e
0 2 * * * cd /opt/nfilter && npm run db:backup -- /opt/nfilter-backups/nfilter-$(date +\%F).sql >> /opt/nfilter-backups/backup.log 2>&1
```

On Windows, create a Task Scheduler task (daily) that runs `cmd.exe` with:

```
/c cd /d C:\Users\Public\WebApplication\nfilter && npm run db:backup -- C:\nfilter-backups\nfilter-%date:~-4%%date:~3,2%%date:~0,2%.sql
```

Copy backups off the server too (object storage, another machine). Delete old ones now and then.

### Restore

Stop the app and worker first (`pm2 stop all`), then load the file into the database:

```bash
# Linux / macOS
mysql -u nfilter -p -h 127.0.0.1 nfilter < ../backups/nfilter-2026-12-12.sql
```

```powershell
# Windows: PowerShell has no "<" redirect, so go through cmd
cmd /c "mysql -u nfilter -p -h 127.0.0.1 nfilter < C:\nfilter-backups\nfilter-2026-12-12.sql"
```

To restore into a fresh database instead, create it (section 3) and load the file there. Then `pm2 restart all`.

## 10. Firewall and ports

Open: **22** (SSH, Linux) or **3389** (RDP, Windows), **80** and **443**. Keep **3000** and **3306** closed to
the internet. Check your cloud provider's firewall / security group as well as the server's own.

```bash
# Linux (ufw)
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'      # 80 + 443
sudo ufw enable
sudo ufw status
```

```powershell
# Windows (Administrator PowerShell)
New-NetFirewallRule -DisplayName "nFilter HTTP/HTTPS" -Direction Inbound -Protocol TCP -LocalPort 80,443 -Action Allow
# Testing without a proxy only; remove it afterwards:
# New-NetFirewallRule -DisplayName "nFilter 3000 (temp)" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow
```

On Windows, MySQL listens on all interfaces; make sure no inbound rule allows 3306 (`Get-NetFirewallRule |
Where-Object DisplayName -like "*MySQL*"`), or set `bind-address=127.0.0.1` in `C:\ProgramData\MySQL\MySQL
Server 8.x\my.ini` and restart the MySQL service.

## 11. Troubleshooting

### Logs first

```bash
pm2 status
pm2 logs                         # all processes, live
pm2 logs nfilter --lines 200     # web app only
pm2 logs nfilter-worker --lines 200
```

Log files live in `~/.pm2/logs/` (Windows: `C:\Users\<you>\.pm2\logs\`). With systemd: `journalctl -u nfilter -n 200`.

### `Access denied for user 'nfilter'@'localhost'`

- Test the same login by hand: `mysql -u nfilter -p -h 127.0.0.1 nfilter`. If that fails, it's MySQL, not the app.
- The user may exist for `localhost` but not `127.0.0.1` (or the other way round). Create both, as in section 3.
- Reset the password: `ALTER USER 'nfilter'@'localhost' IDENTIFIED BY 'new-pass';` (and for `'127.0.0.1'`).
- `RSA public key is not available client side` or `caching_sha2_password` errors: add
  `?allowPublicKeyRetrieval=true` to `DATABASE_URL`.
- Make sure the app reads the file you edited: it must be named `.env.local` and sit in the app folder
  (on Windows, check it isn't `.env.local.txt`: `dir -Force`).

### Special characters in the database password

`DATABASE_URL` is a URL, so characters such as `@ : / ? # % &` in the password break it (typical symptoms: access
denied, `ENOTFOUND`, or "Invalid URL"). URL-encode the password:

```bash
node -e "console.log(encodeURIComponent(process.argv[1]))" "p@ss#w/rd"
# p%40ss%23w%2Frd  ->  DATABASE_URL=mysql://nfilter:p%40ss%23w%2Frd@127.0.0.1:3306/nfilter?allowPublicKeyRetrieval=true
```

A `$` must also be escaped as `\$` because `.env` values are expanded. Easiest of all: use a long password made of
letters and digits only.

### Login works but I'm sent back to the login page

You are on plain HTTP. The session cookie is `Secure` in production, so the browser drops it. Use the HTTPS
address (sections 6c / 7c), or `http://localhost:3000` on the server itself.

### pm2 on Windows: `Script not found ...\start`

You ran `pm2 start npm -- start`. Use `pm2 start node_modules\next\dist\bin\next --name nfilter -- start` or the
ecosystem file (section 7a). Then `pm2 delete <old-name>` and `pm2 save`.

### `pm2 : File ...\pm2.ps1 cannot be loaded because running scripts is disabled`

PowerShell's execution policy blocks npm's global scripts. Run `pm2` from `cmd.exe`, or allow local scripts once:
`Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.

### Emails stay "queued"

No worker is running while `NFILTER_WORKER=off` is set. Check `pm2 status` for `nfilter-worker` and its logs.
SMTP errors (wrong host, port, `SMTP_SECURE`, or credentials) show up in the worker log and in the run's outbox
page.

### Port 3000 already in use (`EADDRINUSE`)

Another copy is still running: `pm2 status`, or find it with `sudo lsof -i :3000` (Linux) /
`netstat -ano | findstr :3000` then `taskkill /PID <pid> /F` (Windows).

### Build or `npm ci` fails with `EPERM` / `EBUSY` on Windows

Files are locked by a running process. `pm2 stop all`, close editors or terminals in the folder, and try again.

### 502 Bad Gateway from nginx / Caddy

The web app isn't running or isn't on port 3000: `pm2 status`, `pm2 logs nfilter`, and
`curl -I http://127.0.0.1:3000` on the server.
