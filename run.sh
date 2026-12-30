#!/bin/sh
# Watchdog runner: restart ANICADE Bots if it ever exits.
# Token comes from the environment only — never hardcode it here.
# Usage: TELEGRAM_BOT_TOKEN=... nohup ./run.sh >> bot.log 2>&1 &
cd "$(dirname "$0")" || exit 1
if [ -z "$TELEGRAM_BOT_TOKEN" ]; then
  echo "[WATCHDOG] TELEGRAM_BOT_TOKEN missing, not starting" >&2
  exit 1
fi
while true; do
  echo "[WATCHDOG] $(date -u +%FT%TZ) starting ANICADE Bots"
  node index.js
  echo "[WATCHDOG] $(date -u +%FT%TZ) bot exited ($?), restarting in 5s"
  sleep 5
done
