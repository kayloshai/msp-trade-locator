#!/usr/bin/env bash
# Pulls the latest deployed branch, rebuilds, and restarts the API.
#
# Run this ON THE VPS, from inside the app's checkout:
#   cd /opt/msp-trade-locator && deploy/redeploy.sh

set -euo pipefail

SERVICE_NAME="${SERVICE_NAME:-trade-locator-api}"
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

cd "$APP_DIR"
# `npm install` on the box can rewrite package-lock.json, which then blocks the next pull. The committed
# lockfile is the source of truth, so drop any local edit to it first.
git checkout -- package-lock.json
git pull
npm install
npm run build
sudo systemctl restart "$SERVICE_NAME"
sudo systemctl status "$SERVICE_NAME" --no-pager
