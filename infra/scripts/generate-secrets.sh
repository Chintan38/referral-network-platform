#!/usr/bin/env bash
# Prints fresh production secrets in .env format. Requires openssl.
set -euo pipefail

echo "JWT_ACCESS_SECRET=$(openssl rand -base64 48 | tr -d '\n')"
echo "OTP_PEPPER=$(openssl rand -base64 48 | tr -d '\n')"
echo "APP_ENCRYPTION_KEY=$(openssl rand -base64 32 | tr -d '\n')"
echo "APP_ENCRYPTION_KEY_ID=k$(date +%Y%m%d)"
echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)"
echo "REDIS_PASSWORD=$(openssl rand -hex 24)"
