#!/usr/bin/env bash
# Creates a self-signed certificate so Nginx can start before a real certificate is issued.
# Usage: bash infra/scripts/self-signed-cert.sh example.com
# Replace infra/nginx/certs/fullchain.pem and privkey.pem with real certificates
# (for example from certbot) and run: docker compose -f docker-compose.prod.yml restart nginx
set -euo pipefail

DOMAIN="${1:?usage: self-signed-cert.sh <domain>}"
DIR="$(cd "$(dirname "$0")/../nginx/certs" && pwd)"

openssl req -x509 -nodes -newkey rsa:2048 -days 30 \
  -keyout "$DIR/privkey.pem" \
  -out "$DIR/fullchain.pem" \
  -subj "/CN=${DOMAIN}" \
  -addext "subjectAltName=DNS:${DOMAIN}"

echo "Wrote $DIR/fullchain.pem and $DIR/privkey.pem for ${DOMAIN}"
