#!/usr/bin/env bash
# Pulls the latest deployed branch, rebuilds, and restarts the API.
#
# Run this ON THE VPS, from inside the app's checkout:
#   cd /opt/msp-trade-locator && deploy/redeploy.sh

set -euo pipefail

SERVICE_NAME="${SERVICE_NAME:-trade-locator-api}"
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

cd "$APP_DIR"
# `npm install` on the box can rewrite yarn.lock (the repo's tracked lockfile -
# see "packageManager" in package.json), which then blocks the next pull. The
# committed lockfile is the source of truth, so drop any local edit to it
# first. `git checkout --` fails if the path isn't tracked, so only run it for
# lockfiles git actually knows about.
for lockfile in yarn.lock package-lock.json; do
  if git ls-files --error-unmatch "$lockfile" > /dev/null 2>&1; then
    git checkout -- "$lockfile"
  fi
done
git pull
npm install
npm run build
sudo systemctl restart "$SERVICE_NAME"
sudo systemctl status "$SERVICE_NAME" --no-pager
