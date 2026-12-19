# Staging site: step by step

A staging site is a copy of I2I ERP on the internet where testers try every page with **sample data only**. This guide
puts one online on a free Oracle Cloud server with a free DuckDNS name, from nothing. No earlier server experience is
needed: copy each command as it is, one block at a time.

What you get:

- `https://yourname.duckdns.org` with a real HTTPS certificate (renewed by itself).
- A site-wide password (or an IP allowlist) in front of everything, then the app's own sign-in.
- A STAGING strip on every page. E-invoices, emails and SMS go to test providers only: nothing leaves the server.
- A nightly database backup, and scripts to restore, reset to fresh sample data, and update.

Files used (all in the repo): `infra/staging/` (compose file, Caddy, `.env.example`, scripts), `apps/api/Dockerfile`,
`apps/web/Dockerfile`.

Contents: [1 Oracle account](#1-create-the-oracle-cloud-always-free-account) ·
[2 Server](#2-create-the-ubuntu-arm-server) · [3 Ports](#3-open-ports-80-and-443) · [4 Connect](#4-connect-to-the-server) ·
[5 Docker](#5-install-docker) · [6 DuckDNS](#6-get-a-free-duckdns-name) · [7 Code and .env](#7-get-the-code-and-create-env) ·
[8 Start](#8-start-the-stack) · [9 First-time data](#9-first-time-database-setup) · [10 Update](#10-update-to-a-new-release) ·
[11 Backups](#11-backups-and-restore) · [12 Reset](#12-reset-staging-to-fresh-sample-data) · [13 Logs](#13-read-the-logs) ·
[14 Paid domain or VPS](#14-move-to-a-paid-domain-or-another-server) · [Troubleshooting](#troubleshooting)

---

## 1. Create the Oracle Cloud Always Free account

1. Go to <https://signup.cloud.oracle.com> and sign up. You need an email address, a mobile number and a credit or
   debit card. The card is only checked (a small amount is held and released); Always Free resources are never billed.
2. **Home region**: choose the region nearest your testers (for India: Mumbai or Hyderabad). It **cannot be changed
   later**, and Always Free servers can only be created in it.
3. Wait for the "account is ready" email (minutes, sometimes a few hours), then sign in at <https://cloud.oracle.com>.

Stay on the free tier: do not click "Upgrade to Pay As You Go" unless you mean to. (Upgrading still keeps Always Free
resources free and often makes "Out of capacity" go away, see [Troubleshooting](#capacity-unavailable-when-creating-the-server).)

## 2. Create the Ubuntu Arm server

1. Menu (top left) > **Compute** > **Instances** > **Create instance**.
2. **Name**: `erp-staging`.
3. **Image and shape** > **Edit**:
   - **Image**: Change image > **Canonical Ubuntu** > **22.04** or **24.04** (not "Minimal").
   - **Shape**: Change shape > **Ampere** > `VM.Standard.A1.Flex`, **2 OCPUs** and **12 GB** memory.
     The label "Always Free-eligible" must show.
4. **Networking**: keep "Create new virtual cloud network" and "Assign a public IPv4 address" (on).
5. **Add SSH keys**: choose **Generate a key pair for me** and click **Save private key** (and the public key).
   Keep the private key file safe: it is the only way into the server.
6. **Boot volume**: the default (about 47 GB) is fine; up to 200 GB in total is free.
7. Click **Create**. When the state is **Running**, copy the **Public IP address** from the instance page. Below it is
   called `SERVER_IP`.

Make the public IP permanent (else it can change if the server is stopped): instance page > **Attached VNICs** > the VNIC >
**IPv4 Addresses** > ⋮ next to the address > **Edit** > **Reserved public IP** > create one. One reserved IP is free.

## 3. Open ports 80 and 443

Two firewalls stand in front of the server. Both must let 80 (HTTP, used for the certificate) and 443 (HTTPS) in.
Nothing else is opened: the database and Redis have no public port.

**a) Oracle network rules** (the cloud firewall)

1. Instance page > **Primary VNIC** > the **Subnet** link > **Security Lists** > **Default Security List**.
2. **Add Ingress Rules**, twice:
   - Source CIDR `0.0.0.0/0`, IP protocol **TCP**, destination port range `80`.
   - Source CIDR `0.0.0.0/0`, IP protocol **TCP**, destination port range `443`.
3. Leave the existing rule for port 22 (SSH). If you know your office's fixed IP, you may change that rule's source to
   it for extra safety.

**b) The server's own firewall** (Oracle's Ubuntu images block everything but SSH with iptables). After step 4:

```bash
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
sudo netfilter-persistent save
```

Check: `sudo iptables -L INPUT -n --line-numbers` shows the two ACCEPT lines **above** the line `REJECT all`.
(Do not install or enable `ufw` on these images: it fights with the rules Oracle ships.)

## 4. Connect to the server

From your computer, with the private key saved in step 2:

```bash
# Linux or macOS: protect the key first
chmod 600 ~/Downloads/ssh-key-*.key
ssh -i ~/Downloads/ssh-key-*.key ubuntu@SERVER_IP
```

On Windows 10 or 11, the same `ssh` command works in PowerShell (use the full path of the key file). The user is
always `ubuntu`. Now do step 3b, then update the server:

```bash
sudo apt update && sudo apt -y upgrade
sudo timedatectl set-timezone Asia/Kolkata
sudo reboot     # wait a minute, then ssh in again
```

## 5. Install Docker

```bash
curl -fsSL https://get.docker.com -o get-docker.sh
sudo sh get-docker.sh
sudo usermod -aG docker ubuntu
exit            # sign out and ssh in again so the group change applies
docker run --rm hello-world      # must print "Hello from Docker!"
docker compose version           # must print v2.x
```

Add a swap file, so a build never runs out of memory (see [Out of memory](#out-of-memory)):

```bash
sudo fallocate -l 4G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

## 6. Get a free DuckDNS name

1. Go to <https://www.duckdns.org> and sign in (GitHub, Google, etc.).
2. Under **domains**, type a name (for example `abc-erp-staging`) and click **add domain**.
3. In **current ip**, type `SERVER_IP` and click **update ip**. Your site name is now `abc-erp-staging.duckdns.org`.
4. Check from your computer: `nslookup abc-erp-staging.duckdns.org` must answer `SERVER_IP`.

The server's IP does not change if you reserved it (step 2). If you did not, keep DuckDNS up to date from the server
(the token is on the DuckDNS page; keep it out of the repo):

```bash
mkdir -p ~/duckdns && cd ~/duckdns
echo 'echo url="https://www.duckdns.org/update?domains=abc-erp-staging&token=YOUR_TOKEN&ip=" | curl -s -k -o ~/duckdns/duck.log -K -' > duck.sh
chmod 700 duck.sh
(crontab -l 2>/dev/null; echo "*/5 * * * * ~/duckdns/duck.sh >/dev/null 2>&1") | crontab -
```

## 7. Get the code and create .env

```bash
cd ~
git clone https://github.com/<owner>/<repo>.git erp     # the repo URL from GitHub; a private repo asks for a token
cd ~/erp/infra/staging
cp .env.example .env
chmod 600 .env
nano .env        # edit; Ctrl+O, Enter to save, Ctrl+X to leave
```

Fill in every `CHANGE_ME`. Make each secret on the server with the command shown, and paste the output:

| Variable | What it does | How to make it |
|---|---|---|
| `STAGING_HOSTNAME` | Public name of the site. Caddy gets the HTTPS certificate for it. | Your DuckDNS name, e.g. `abc-erp-staging.duckdns.org` |
| `STAGING_ACCESS` | Who may open the site: `basic` (user and password), `ip` (only `ALLOWED_IPS`), `basic_ip` (both), `open` (none; avoid) | `basic` |
| `BASIC_AUTH_USER` | User name of the site-wide password box (not an app user) | Any name, e.g. `tester` |
| `BASIC_AUTH_HASH` | bcrypt hash of the site-wide password. Keep it in single quotes. | `docker run --rm caddy:2.8-alpine caddy hash-password --plaintext 'your-password'` |
| `ALLOWED_IPS` | For `ip` and `basic_ip`: addresses or ranges, space-separated, in double quotes | Your office IP (search "what is my ip"), e.g. `"203.0.113.10"` |
| `POSTGRES_USER` | Database user | `erp` |
| `POSTGRES_PASSWORD` | Database password (letters and digits only) | `openssl rand -hex 24` |
| `POSTGRES_DB` | Database name | `erp` |
| `REDIS_PASSWORD` | Password of Redis (the job queue) | `openssl rand -hex 24` |
| `QUEUE_PREFIX` | Key prefix of the job queues in Redis | `erp-staging` |
| `JWT_SECRET` | Signs sign-in tokens (at least 32 characters). Changing it signs everyone out. | `openssl rand -hex 32` |
| `GSP_CREDENTIALS_KEY` | Encrypts stored provider passwords (32 bytes) | `openssl rand -hex 32` |
| `TZ` | Time zone of the containers and of backup names | `Asia/Kolkata` |
| `ACCESS_TOKEN_TTL` | How long one sign-in token lasts | `15m` |
| `REFRESH_TOKEN_DAYS` | Days a user stays signed in | `7` |
| `LOGIN_IP_MAX_FAILURES`, `LOGIN_IP_WINDOW_MINUTES` | Failed sign-ins from one address in the window before it is slowed down | `50`, `15` |
| `JOBS_TICK_MS` | How often (ms) the scheduler looks for due scheduled jobs; `0` turns it off | `900000` |
| `GSP_RETRY_DELAY_MS` | First retry delay (ms) of a background job | `30000` |
| `BACKUP_DIR` | Folder of the nightly dumps (outside the repo) | `/home/ubuntu/erp-backups` |
| `BACKUP_KEEP` | How many dumps to keep | `14` |

Set by the compose file and not in `.env`: `NODE_ENV=production`, `APP_ENV=staging` (test providers only, STAGING
strip), `PROCESS_ROLE` (`api` or `worker`), `DATABASE_URL` and `REDIS_URL` (built from the values above).

Write the site-wide password and the generated secrets in your password manager. Never commit `.env` (Git ignores it),
and never paste it into chat, tickets or documents.

## 8. Start the stack

```bash
cd ~/erp/infra/staging
docker compose up -d --build      # the first build takes 5 to 15 minutes on the Arm server
docker compose ps                 # every service "running (healthy)"; migrate "exited (0)"
```

What starts: `postgres` and `redis` (internal only), `migrate` (applies the migrations, then stops), `api`, `worker`
(background jobs), `web`, and `caddy` (ports 80 and 443, the certificate, the password box).

Open `https://STAGING_HOSTNAME` in a browser: the site-wide password box shows, then the app's sign-in page with the
STAGING strip. If the browser warns about the certificate, wait two minutes and see
[Certificate not issued](#certificate-not-issued).

What each site-wide check covers:

- The password box (`basic`, `basic_ip`) covers the web files and `/docs`. It does not cover `/api/*`: the web app
  sends its own `Authorization: Bearer <token>` header on API calls, and that header clashes with the box. `/api/*` is
  protected by the app's own sign-in, its request limits and the sign-in lock.
- The address allowlist (`ip`, `basic_ip`) covers everything, `/api/*` included.

## 9. First-time database setup

The tables were made by the `migrate` service when the stack started (`prisma migrate deploy`). Run it by hand any time:

```bash
docker compose run --rm migrate
```

Load the sample data (only on an empty database; to load it again use [Reset](#12-reset-staging-to-fresh-sample-data)):

```bash
docker compose run --rm --no-deps api seed-staging
```

It loads **ABC Traders (sample)** with one user per role (admin, owner1, sales1, sales2, ctrl1, design1, prod1, purch1,
stores1, qc1, billing1, accts1, service1), three branches, parties, items, HSN codes, ledgers, godowns, machines, BOMs,
number series and approval rules; a few quotations (draft, waiting for approval, approved) and a purchase requisition;
and a second company **XYZ Industries (sample)** with its own admin, to check that one company never sees the other.
Every name, GSTIN and amount is invented.

**The passwords**: each user gets a new random password, printed once at the end of the seed output. They are not
saved anywhere (only their hashes are in the database). Copy them into your password manager right away and give each
tester only the users they need. Lost them? Reset staging, or have the admin set a new password in Users.

## 10. Update to a new release

```bash
cd ~/erp/infra/staging
./scripts/update.sh
```

It takes a backup, pulls the newest code (`git pull --ff-only`), builds the images, runs the migrations **first**
(`migrate` service), then restarts everything. Before the API and the worker start they check the database:

- a migration not applied, or one that failed: they refuse to start ("not at the latest migration");
- the database differs from the schema (someone changed tables by hand: **drift**): they refuse to start and print the
  SQL difference. Fix by restoring a backup or resetting staging. Never "fix" staging tables by hand.

To test a branch before it is merged: `git -C ~/erp fetch && git -C ~/erp checkout <branch>`, then `./scripts/update.sh`.

## 11. Backups and restore

Back up now:

```bash
~/erp/infra/staging/scripts/backup.sh
```

The dump goes to `BACKUP_DIR` (default `/home/ubuntu/erp-backups`), named `erp-staging-YYYYMMDD-HHMMSS.dump`; only the
newest `BACKUP_KEEP` are kept. **Every night at 02:00**:

```bash
(crontab -l 2>/dev/null; echo "0 2 * * * $HOME/erp/infra/staging/scripts/backup.sh >> $HOME/erp-backups/backup.log 2>&1") | crontab -
crontab -l        # shows the line
```

Copy backups off the server now and then (from your computer):
`scp -i <key> ubuntu@SERVER_IP:/home/ubuntu/erp-backups/*.dump .`

Restore one (replaces the whole database; asks you to type RESTORE):

```bash
~/erp/infra/staging/scripts/restore.sh /home/ubuntu/erp-backups/erp-staging-20270105-020000.dump
```

It stops the API and the worker, recreates the database from the dump, applies any newer migrations and starts them again.

Check that backups restore, without touching the live data (once a month; CI runs the same check on every push). It dumps the database, restores it into a new empty database `erp_restore_check`, compares every table's row count and the triggers, then drops the copy:

```bash
cd ~/erp/infra/staging && set -a && . ./.env && set +a
./scripts/restore-check.sh "$(docker compose ps -q postgres)" "$POSTGRES_USER" "${POSTGRES_DB:-erp}"
```

The API counts sign-in and request limits by the user's own address because `TRUST_PROXY=1` is set for it in `docker-compose.yml` (Caddy is the one proxy in front). Logs are JSON lines; each carries the correlation id shown in an error message, so `docker compose logs api | grep <id>` finds the whole request.

## 12. Reset staging to fresh sample data

Deletes everything testers entered and loads the sample data again (asks you to type RESET):

```bash
~/erp/infra/staging/scripts/reset-staging.sh
```

New passwords are printed at the end: copy them before closing the terminal.

## 13. Read the logs

```bash
cd ~/erp/infra/staging
docker compose ps                          # what runs, and its health
docker compose logs -f --tail=100 api      # the API (Ctrl+C to stop following)
docker compose logs --tail=200 worker      # background jobs
docker compose logs --tail=100 caddy       # certificates, the password box, requests
docker compose logs migrate                # the last migration run
docker stats --no-stream                   # memory and CPU of each container
```

Logs are kept per container, at most 5 files of 10 MB each. A tester's report (docs/TESTER_FEEDBACK.md) gives the
time: look at the API log around it.

## 14. Move to a paid domain or another server

**Paid domain**: at your domain provider, add a DNS record `A` for `staging` (or any name) pointing at `SERVER_IP`.
Wait until `nslookup staging.example.com` answers the IP, then set `STAGING_HOSTNAME=staging.example.com` in `.env`
and run `docker compose up -d caddy`. Caddy gets the new certificate itself. No code change.

**Another server (a VPS anywhere, Arm or x86-64)**: Ubuntu 22.04 or 24.04 with at least 2 CPUs and 4 GB memory. Do
steps 4 (firewall: open 80 and 443 in the provider's panel; most VPSs need no iptables step), 5, 7 and 8 there. Move
the data: run `backup.sh` on the old server, copy the dump over with `scp`, run `restore.sh` on the new one. Point the
DNS name at the new IP. The images build on Arm and x86-64 alike.

---

## Troubleshooting

### Capacity unavailable when creating the server

"Out of capacity for shape VM.Standard.A1.Flex" means the region's free Arm servers are all taken for now.

- Try again later (early morning often works), and try each **availability domain** (AD-1, AD-2, AD-3) in step 2.
- Ask for less: 1 OCPU and 6 GB works for a small group of testers; resize later (instance > Edit > shape).
- Upgrade the account to **Pay As You Go**: Always Free resources stay free, and capacity is given first to paying
  accounts. Set a budget alert (Billing > Budgets) at a small amount to be safe.

### Ports blocked: the site does not open

1. On the server: `docker compose ps` shows caddy running, and `curl -I http://localhost` answers (a redirect is fine).
2. Server firewall: `sudo iptables -L INPUT -n --line-numbers`: the ACCEPT lines for 80 and 443 must be above `REJECT`.
   If missing, repeat step 3b.
3. Oracle rules: the subnet's security list has the two ingress rules (step 3a). If the instance uses a **Network
   Security Group**, add the same rules there too.
4. From your computer: `curl -I http://STAGING_HOSTNAME`. A timeout means a firewall; "connection refused" means
   Caddy is not running.

### Certificate not issued

The browser warns, or `docker compose logs caddy` shows errors such as "challenge failed" or "no such host".

- The name must point at this server: `nslookup STAGING_HOSTNAME` = `SERVER_IP`. If not, see the next section.
- Port 80 must be open from the internet (the certificate check comes in on it): see Ports blocked.
- `STAGING_HOSTNAME` in `.env` must be exactly the name, without `https://` and without a slash.
- After fixing: `docker compose restart caddy` and watch `docker compose logs -f caddy`.
- Too many failed tries make Let's Encrypt refuse for about an hour: fix the cause, wait, then restart Caddy.

### DuckDNS points at an old IP

`nslookup` gives an address that is not the server's (common after the server was re-created without a reserved IP).
Open <https://www.duckdns.org>, put the current `SERVER_IP` in **current ip** and click **update ip**; or reserve the IP
(step 2) and use the update cron (step 6). DNS answers can be cached for a few minutes. Then restart Caddy.

### Out of memory

Signs: a build stops with "Killed" or exit code 137; containers restart; `docker stats` shows memory near the limit.

- Make sure the swap file exists: `free -h` shows Swap of 4 GB (step 5).
- Build one image at a time: `docker compose build api`, then `docker compose build web`, then `docker compose up -d`.
- Free disk and memory from old images: `docker system prune -f` (keeps volumes, so no data is lost).
- With a 6 GB server, stop the worker while building: `docker compose stop worker`.

### The password box keeps coming back after signing in

Signs: after the app's sign-in the browser shows the site-wide password box again and again, and
`docker compose logs caddy` shows 401 answers for `/api/...`. The server has an older Caddyfile where the password
check runs in front of `/api/*` and rejects the app's own `Authorization: Bearer` header. Update the code
([step 10](#10-update-to-a-new-release)) so `infra/staging/Caddyfile` has `handle /api/*` before `import access_auth`,
then `docker compose restart caddy`, and sign in again in a fresh tab.

### The API or the worker keeps restarting

`docker compose logs --tail=50 api` says why. Common messages:

- "PDF fonts missing": the image was built without `apps/api/assets`; rebuild with `docker compose build --no-cache api`.
- "APP_ENV=staging but a real provider is configured": a company has SMTP or a real GSP set. Reset staging, or ask the
  owner which company it is; staging only uses the test providers.
- "not at the latest migration" or "drifted": see [Update](#10-update-to-a-new-release).
- "JWT_SECRET must be set": fill it in `.env`, then `docker compose up -d`.
