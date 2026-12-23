#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
cd "$ROOT_DIR"

PROJECT_NAME="call-calendar-docker-smoke-$$"
COMPOSE=(docker compose --project-name "$PROJECT_NAME" --file docker-compose.yml)
TEMP_DIR=$(mktemp -d)

cleanup() {
  status=$?
  trap - EXIT
  if [ "$status" -ne 0 ]; then
    "${COMPOSE[@]}" logs app || true
  fi
  "${COMPOSE[@]}" down --volumes --rmi local --remove-orphans || true
  rm -rf "$TEMP_DIR"
  exit "$status"
}
trap cleanup EXIT

export APP_PORT
APP_PORT=$(node --input-type=module -e 'import { createServer } from "node:net"; const server = createServer(); server.listen(0, "127.0.0.1", () => { console.log(server.address().port); server.close(); });')
export OWNER_LOGIN="owner-docker-smoke"
export OWNER_PASSWORD_HASH
OWNER_PASSWORD_HASH=$(node --input-type=module -e 'import { Algorithm, hash } from "@node-rs/argon2"; console.log(await hash("docker-smoke-owner-password-38", { algorithm: Algorithm.Argon2id }));')
export CSRF_SECRET="docker-smoke-csrf-secret-38-with-at-least-256-bits"
export APP_ORIGIN="https://docker-smoke.invalid"
export TRUST_PROXY="true"
BASE_URL="http://127.0.0.1:$APP_PORT"
FORWARDED_HTTPS=(--header "X-Forwarded-Proto: https")

wait_for_app() {
  for _ in $(seq 1 100); do
    if curl --fail --silent "${FORWARDED_HTTPS[@]}" "$BASE_URL/health" >"$TEMP_DIR/health.json"; then
      node --input-type=module -e 'import { readFileSync } from "node:fs"; const health = JSON.parse(readFileSync(process.argv[1], "utf8")); if (health.status !== "ok") throw new Error("Unexpected health response");' "$TEMP_DIR/health.json"
      return
    fi
    sleep 0.2
  done
  printf 'Application did not become healthy\n' >&2
  return 1
}

check_homepage() {
  curl --fail --silent --show-error "${FORWARDED_HTTPS[@]}" "$BASE_URL/" >"$TEMP_DIR/homepage.html"
  grep -q '<div id="root"></div>' "$TEMP_DIR/homepage.html"
}

"${COMPOSE[@]}" build app
"${COMPOSE[@]}" up --detach app
wait_for_app
check_homepage
printf 'Production container health and homepage: OK\n'

curl --fail --silent --show-error \
  "${FORWARDED_HTTPS[@]}" \
  --dump-header "$TEMP_DIR/login-headers.txt" \
  --output "$TEMP_DIR/login.json" \
  --header "Origin: $APP_ORIGIN" \
  --header "Content-Type: application/json" \
  --data '{"login":"owner-docker-smoke","password":"docker-smoke-owner-password-38"}' \
  "$BASE_URL/api/owner/session"
CSRF_TOKEN=$(node --input-type=module -e 'import { readFileSync } from "node:fs"; const body = JSON.parse(readFileSync(process.argv[1], "utf8")); if (!body.csrfToken) throw new Error("Missing CSRF token"); console.log(body.csrfToken);' "$TEMP_DIR/login.json")
SESSION_ID=$(node --input-type=module -e 'import { readFileSync } from "node:fs"; const headers = readFileSync(process.argv[1], "utf8"); const match = headers.match(/^set-cookie:\s*owner_session=([^;]+)/im); if (!match) throw new Error("Missing owner session cookie"); console.log(match[1]);' "$TEMP_DIR/login-headers.txt")

curl --fail --silent --show-error \
  "${FORWARDED_HTTPS[@]}" \
  --output "$TEMP_DIR/meeting-type.json" \
  --header "Origin: $APP_ORIGIN" \
  --header "X-CSRF-Token: $CSRF_TOKEN" \
  --header "Content-Type: application/json" \
  --cookie "owner_session=$SESSION_ID" \
  --data '{"name":"Docker smoke persistence #38","description":"Created before the production container restart.","durationMinutes":30}' \
  "$BASE_URL/api/owner/meeting-types"
MEETING_TYPE_ID=$(node --input-type=module -e 'import { readFileSync } from "node:fs"; const meetingType = JSON.parse(readFileSync(process.argv[1], "utf8")); if (!meetingType.id) throw new Error("Meeting type was not created"); console.log(meetingType.id);' "$TEMP_DIR/meeting-type.json")

"${COMPOSE[@]}" restart app
wait_for_app
check_homepage
curl --fail --silent --show-error "${FORWARDED_HTTPS[@]}" "$BASE_URL/api/meeting-types" >"$TEMP_DIR/meeting-types-after-restart.json"
node --input-type=module -e 'import { readFileSync } from "node:fs"; const catalog = JSON.parse(readFileSync(process.argv[1], "utf8")); const matches = catalog.items.filter((item) => item.id === process.argv[2] && item.name === "Docker smoke persistence #38" && item.durationMinutes === 30); if (matches.length !== 1) throw new Error("Created meeting type did not survive restart");' "$TEMP_DIR/meeting-types-after-restart.json" "$MEETING_TYPE_ID"
printf 'Production restart with the same volume: data persisted\n'
