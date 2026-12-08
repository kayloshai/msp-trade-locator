# Deployment Guide

Current deployment docs live in [`deploy/`](deploy/):

- [`deploy/trade.mspss.tech.md`](deploy/trade.mspss.tech.md) - this
  project's actual environment, concrete commands (same VPS as
  msp-quotation-generator, separate app/database/port)

For the generic headless-VPS recipe this follows (systemd + Caddy, HTTPS
via Let's Encrypt, ufw firewall), see
[`msp-quotation-generator/deploy/README.md`](../msp-quotation-generator/deploy/README.md)
in the sibling repo - the two projects share the same VPS conventions, just
adapted per app (this one runs as `root` and has no staging environment,
unlike that one).

To update a running deployment: `deploy/redeploy.sh` on the VPS.
