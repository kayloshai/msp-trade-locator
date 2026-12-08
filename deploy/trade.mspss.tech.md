# Deploying to trade.mspss.tech

Your specific setup: this VPS already runs msp-quotation-generator on
`gala.mspss.tech`/`server.mspss.tech` (Caddy, ufw, and Node are already
installed and configured for it). This adds the trade locator alongside it
as a second, independent app on `trade.mspss.tech` - own SQLite database,
own systemd service, own port (`4100`, vs. msp-quotation-generator's
`4000`/`4002`) - without touching that app's config.

Unlike msp-quotation-generator, this app runs as `root` (matches how this
VPS is already set up - see the note in
[`trade-locator-api.service`](trade-locator-api.service)) and has no
staging environment or branch-promotion pipeline: everything here deploys
straight from `main`.

## 1. Skip the OS-level setup

Node, Caddy, and ufw are already on the box. Just confirm nothing else is
already listening on the port this app wants:

```bash
sudo ss -ltnp | grep :4100   # should print nothing
```

If something's already on 4100, pick a different `PORT` in step 3 and in
[`trade-locator-api.service`](trade-locator-api.service) and
[`Caddyfile`](Caddyfile) below, and use that port everywhere instead.

## 2. DNS

Add an explicit A record for `trade` pointing at the same VPS IP
`gala.mspss.tech`/`server.mspss.tech` already resolves to. Don't rely on a
wildcard record picking it up - this project hit exactly that: a `*` record
pointed at unrelated shared hosting and `trade` resolved there until an
explicit `trade A <vps-ip>` record was added. Confirm against the
authoritative nameserver (bypasses local DNS cache) before moving on:

```bash
dig @ns.dns1.co.za trade.mspss.tech +short   # should print the VPS IP
```

## 3. Get the code on the box

```bash
sudo mkdir -p /opt/msp-trade-locator
sudo chown $USER:$USER /opt/msp-trade-locator
git clone -b main git@github.com:kayloshai/msp-trade-locator.git /opt/msp-trade-locator
cd /opt/msp-trade-locator
npm install
```

To update later: `deploy/redeploy.sh` (pulls, installs, builds, and restarts
`trade-locator-api` in one go; pass `SERVICE_NAME=<name>` if your service
isn't named `trade-locator-api`).

`sqlite3`'s prebuilt native binary needs a newer glibc than Ubuntu 22.04
ships - if the service crash-loops with `ERR_DLOPEN_FAILED: GLIBC_2.38 not
found`, rebuild it from source instead:

```bash
sudo apt install -y build-essential python3
npm rebuild sqlite3 --build-from-source
```

## 4. Secrets in their own env file

Create `/etc/msp-trade-locator.env` - must be **separate** from
`/etc/msp-quotation-generator.env`, since the two apps don't share a
database or user table:

```bash
sudo tee /etc/msp-trade-locator.env > /dev/null <<'EOF'
PORT=4100
SQLITE_DB_PATH=/opt/msp-trade-locator/server/data.sqlite
CORS_ORIGIN=https://trade.mspss.tech
SESSION_COOKIE_NAME=tl_session
COOKIE_SECURE=true
RESEND_API_KEY=paste-a-resend.com-api-key-here
EMAIL_FROM=noreply@trade.mspss.tech
APP_URL=https://trade.mspss.tech
EOF
sudo chmod 600 /etc/msp-trade-locator.env
```

`RESEND_API_KEY`/`EMAIL_FROM` are required here (unlike
msp-quotation-generator's optional admin-invite emails) - without a working
key, signup verification and password-reset emails silently fail to send.
Get a key at resend.com and verify `trade.mspss.tech` as a sending domain
there first.

(`API_HOST` is deliberately *not* set in this shared file - it's pinned to
`127.0.0.1` directly in the systemd unit below, so it can't accidentally be
overridden to something that exposes the API off the box.)

Persist the real API URL in `.env.production` (gitignored, stays on the
box, and Vite loads it automatically on every future `npm run build`):

```bash
echo "VITE_API_URL=https://trade.mspss.tech" > .env.production
npm run build
```

## 5. systemd unit

```bash
sudo cp deploy/trade-locator-api.service /etc/systemd/system/trade-locator-api.service
sudo systemctl daemon-reload
sudo systemctl enable --now trade-locator-api
sudo systemctl status trade-locator-api --no-pager   # should show "active (running)"
journalctl -u trade-locator-api -f                   # tail logs
```

If you changed `PORT` in step 4, also edit
`/etc/systemd/system/trade-locator-api.service` to match before enabling it.

## 6. Add trade.mspss.tech to Caddy

**Append, don't overwrite** `/etc/caddy/Caddyfile` - it already has
msp-quotation-generator's blocks in it. A glued-together append (no
newline between the previous block's closing `}` and this one's leading
`#` comment) breaks Caddy's parser with `unexpected EOF`, so always lead
with an explicit blank line:

```bash
printf '\n' | sudo tee -a /etc/caddy/Caddyfile >/dev/null
cat deploy/Caddyfile | sudo tee -a /etc/caddy/Caddyfile
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

If this is the very first certificate request after DNS just started
resolving, `reload` may not be enough - it doesn't reset Caddy's ACME
retry/backoff timer. Force an immediate fresh attempt with:

```bash
sudo systemctl restart caddy
journalctl -u caddy -f   # watch for "certificate obtained successfully"
```

**`/etc/caddy/Caddyfile` is server-only - never sync it to/from a Mac or
PC.** This block has silently vanished from the live file more than once
(root cause still unconfirmed, suspected to be some local sync/backup tool
touching it), which surfaces as every request to `trade.mspss.tech` failing
the TLS handshake outright (`tlsv1 alert internal error` /
`ERR_SSL_PROTOCOL_ERROR`) even though the Let's Encrypt cert is still on
disk - check `journalctl -u caddy --since "2 min ago" | grep domains` after
a restart; if `trade.mspss.tech` isn't in the `"domains"` list Caddy logs,
the block is missing and needs re-appending (commands above). To make a
silent overwrite much harder, the file is kept immutable on this VPS:

```bash
sudo chattr +i /etc/caddy/Caddyfile   # lock it
lsattr /etc/caddy/Caddyfile           # confirm the "i" flag is set
```

Any deliberate future edit (adding another app's block, re-appending this
one, etc.) needs to unlock it first, then re-lock it afterward:

```bash
sudo chattr -i /etc/caddy/Caddyfile
# ...edit, validate, reload...
sudo chattr +i /etc/caddy/Caddyfile
```

## 7. Firewall

Already enabled for the other app; nothing new to open since this app is
reachable only through Caddy on the ports already allowed (80/443).

```bash
sudo ufw status
```

## 8. Verify

```bash
curl -I https://trade.mspss.tech           # 200
curl -I https://trade.mspss.tech/api/auth/me   # 401 (reaches the API through Caddy)
curl -I https://gala.mspss.tech            # confirm the other app is still fine
```

Then load `https://trade.mspss.tech` in a browser and run through
signup -> verify email -> log in -> (optionally) enroll TOTP in account
settings, to confirm the whole stack works end to end, not just that the
server answers.

## Redeploying after changes

```bash
cd /opt/msp-trade-locator && deploy/redeploy.sh
```

This pulls `main`, runs `npm install` and `npm run build`, then restarts
`trade-locator-api`. `npm install` alone does **not** rebuild `dist/` -
`redeploy.sh` always runs `npm run build` too, so the live bundle never
goes stale relative to `node_modules`.

If `git pull` is blocked by a locally-modified lockfile on the box
(`yarn.lock` or `package-lock.json`), that's always safe to discard - the
committed lockfile is the source of truth for a deploy target:

```bash
git checkout -- yarn.lock package-lock.json
git pull
```

## What's intentionally not here

- **Staging environment** - unlike msp-quotation-generator's
  `development` -> `staging` -> `production` pipeline, this app deploys
  straight from `main`. Add one later the same way if this app grows
  enough to need it.
- **Nightly encrypted backups** - msp-quotation-generator's `backup.sh`
  isn't wired up for this app's database yet. Worth adding if real user
  data starts accumulating here.
- **Running as a dedicated service user** - this VPS runs everything as
  `root` by convention; see the comment in
  [`trade-locator-api.service`](trade-locator-api.service).
