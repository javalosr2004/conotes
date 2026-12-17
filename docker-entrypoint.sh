#!/bin/sh
set -e
if [ "$(id -u)" = "0" ]; then
  if [ "$(stat -c %u /data)" != "$(id -u node)" ]; then
    chown -R node:node /data
  fi
  exec su-exec node "$@"
fi
exec "$@"
