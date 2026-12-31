#!/usr/bin/env bash
# Builds and starts GitHub Custom UI with the plugin of this repo, and a tunnel for GitHub.
set -euo pipefail
cd "$(dirname "$0")"

# The key belongs to the saved data. With another one, the app has to be registered again.
if ! grep -qs '^ENCRYPTION_KEY=.' .env; then
  if [[ -s .env && -n $(tail -c 1 .env) ]]; then echo >>.env; fi
  touch .env
  chmod 600 .env
  echo "ENCRYPTION_KEY=$(openssl rand -base64 32)" >>.env
fi

docker compose build --pull app
# A tunnel gets a new address each time, so it stays the same one while the app is started again.
docker compose up --detach tunnel

host=
for _ in {1..60}; do
  if curl --silent --fail http://127.0.0.1:2000/ready >/dev/null; then
    host=$(curl --silent http://127.0.0.1:2000/quicktunnel | sed -n 's/.*"hostname":"\([a-z0-9.-]*\)".*/\1/p')
    [[ -n $host ]] && break
  fi
  sleep 1
done

if [[ -n $host ]]; then
  export WEBHOOK_URL="https://$host/webhooks/github"
  echo
  echo "To see live progress of the workflows, let them know the address:"
  echo "  gh variable set BACKEND_URL --body https://$host"
else
  echo
  echo "WARNING: There is no tunnel, so open pages do not update by themselves. 'docker compose logs tunnel' says why."
  echo "Before you register the app, stop this and try again. An app that is registered without a tunnel never gets one."
fi
echo
echo "Starting http://localhost:4000. The first time, open the setup link below instead."
echo
exec docker compose up app
