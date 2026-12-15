#!/bin/sh
set -eu

image=${1:?Pass the name of a local Yap-o-Meter image}
container=$(docker run --detach --pull never --read-only --cap-drop ALL \
  --security-opt no-new-privileges --health-interval 1s \
  --env PORT=5123 --publish 127.0.0.1::5123 "$image")
trap 'docker rm --force "$container" >/dev/null' EXIT
trap 'exit 1' INT TERM

attempt=0
until [ "$(docker inspect --format '{{.State.Health.Status}}' "$container")" = healthy ]; do
  attempt=$((attempt + 1))
  if [ "$attempt" -ge 20 ] || [ "$(docker inspect --format '{{.State.Running}}' "$container")" != true ]; then
    echo "The classroom container did not become healthy." >&2
    exit 1
  fi
  sleep 1
done

origin="http://$(docker port "$container" 5123/tcp)"
fetch() {
  curl --fail --silent --show-error --max-time 5 "$origin$1"
}
[ "$(fetch /api/health)" = '{"status":"ok"}' ]
bundle=$(fetch / | sed -n 's/.*src="\(\/assets\/index-[[:alnum:]_-]*\.js\)".*/\1/p')
[ -n "$bundle" ]
fetch "$bundle" >/dev/null
fetch /sw.js | grep -Fq "\"$bundle\""
docker exec "$container" node -e 'if (!process.getuid() || require("node:fs").existsSync("node_modules/vite")) process.exit(1)'
docker stop --time 8 "$container" >/dev/null
status=$(docker inspect --format '{{.State.ExitCode}}' "$container")
echo "Non-root, read-only classroom served $bundle on a custom port. Shutdown exit code $status."
[ "$status" = 0 ]
