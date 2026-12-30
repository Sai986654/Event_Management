#!/usr/bin/env bash
set -euo pipefail

# Deploy Vedika360 Face Match Service (InsightFace) on your Oracle Cloud VM.
# Automatically reuses career-agent-caddy's Docker network when present (no port 80/443 conflict!).
#
# Usage:
#   bash face-service/deploy-oracle.sh
#   bash face-service/deploy-oracle.sh --pull

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
COMPOSE_FILE="${REPO_ROOT}/docker-compose.oracle.yml"
SHARED_OVERLAY="${REPO_ROOT}/docker-compose.oracle.shared-caddy.yml"
ENV_FILE="${SCRIPT_DIR}/.env.oracle"

DO_PULL=false
if [[ "${1:-}" == "--pull" ]]; then
  DO_PULL=true
fi

if ! command -v docker >/dev/null 2>&1; then
  echo "Error: docker is not installed on this VM." >&2
  exit 1
fi

if ! docker compose version >/dev/null 2>&1; then
  echo "Error: 'docker compose' plugin is not installed." >&2
  exit 1
fi

if [[ ! -f "${ENV_FILE}" ]]; then
  echo "Error: ${ENV_FILE} not found." >&2
  echo "Create it with:" >&2
  echo "  cp face-service/.env.oracle.example face-service/.env.oracle" >&2
  echo "  # then edit FACE_DOMAIN and FACE_SERVICE_API_KEY" >&2
  exit 1
fi

get_env_value() {
  local key="$1"
  grep -E "^${key}=" "${ENV_FILE}" | tail -n 1 | cut -d '=' -f 2- | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' || true
}

FACE_DOMAIN="$(get_env_value FACE_DOMAIN)"
FACE_SERVICE_API_KEY="$(get_env_value FACE_SERVICE_API_KEY)"
SHARED_DOCKER_NETWORK="$(get_env_value SHARED_DOCKER_NETWORK)"

if [[ -z "${FACE_SERVICE_API_KEY}" || "${FACE_SERVICE_API_KEY}" == "change-me-to-a-long-random-secret" ]]; then
  echo "Error: Set a strong FACE_SERVICE_API_KEY in ${ENV_FILE} before deploying." >&2
  echo "Hint: openssl rand -hex 32" >&2
  exit 1
fi

if [[ "${DO_PULL}" == "true" ]]; then
  echo "Pulling latest git changes..."
  git -C "${REPO_ROOT}" pull --ff-only
fi

COMPOSE_ARGS=(-f "${COMPOSE_FILE}")
USING_SHARED_CADDY=false

if [[ -n "${SHARED_DOCKER_NETWORK}" ]] && docker network inspect "${SHARED_DOCKER_NETWORK}" >/dev/null 2>&1; then
  echo "Detected existing network '${SHARED_DOCKER_NETWORK}' -> attaching face-service to share career-agent-caddy (no port 80/443 conflict)."
  COMPOSE_ARGS+=(-f "${SHARED_OVERLAY}")
  USING_SHARED_CADDY=true
elif [[ -n "${FACE_DOMAIN}" ]]; then
  if docker ps --format '{{.Names}}' | grep -q 'caddy'; then
    echo "Warning: A Caddy container is already running, but network '${SHARED_DOCKER_NETWORK:-<empty>}' was not found." >&2
    echo "Check existing networks with: docker network ls" >&2
    echo "Set SHARED_DOCKER_NETWORK in ${ENV_FILE} and re-run." >&2
    exit 1
  fi
  echo "FACE_DOMAIN=${FACE_DOMAIN} detected -> enabling standalone Caddy HTTPS profile."
  COMPOSE_ARGS+=(--profile https)
else
  echo "Starting face-service on 127.0.0.1:8000 only."
fi

COMPOSE_ARGS+=(--env-file "${ENV_FILE}")

echo "Building and starting containers..."
docker compose "${COMPOSE_ARGS[@]}" up -d --build

echo "Waiting for face-service health check..."
for i in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:8000/health | grep -q '"ready":true'; then
    echo "face-service is ready!"
    break
  fi
  if [[ "${i}" -eq 30 ]]; then
    echo "Timed out waiting for face-service to become ready. Recent logs:" >&2
    docker compose "${COMPOSE_ARGS[@]}" logs --tail=50 face-service >&2
    exit 1
  fi
  sleep 3
done

if [[ "${USING_SHARED_CADDY}" == "true" && -n "${FACE_DOMAIN}" ]]; then
  echo ""
  echo "Next step: add this block to ~/career-agent-v1/Caddyfile and reload Caddy:"
  echo ""
  cat <<EOF
${FACE_DOMAIN} {
	encode gzip
	request_body {
		max_size 25MB
	}
	header {
		Strict-Transport-Security "max-age=31536000; includeSubDomains"
		X-Content-Type-Options "nosniff"
		-Server
	}
	reverse_proxy vedika360-face-service:8000 {
		health_uri /health
		health_interval 30s
		health_timeout 10s
	}
}
EOF
  echo ""
  echo "Then reload Caddy (zero downtime):"
  echo "  docker exec career-agent-caddy caddy reload --config /etc/caddy/Caddyfile"
fi

echo ""
echo "Backend env vars to set (Render):"
if [[ -n "${FACE_DOMAIN}" ]]; then
  echo "  FACE_SERVICE_URL=https://${FACE_DOMAIN}"
else
  echo "  FACE_SERVICE_URL=http://127.0.0.1:8000"
fi
echo "  FACE_SERVICE_API_KEY=<value from face-service/.env.oracle>"
echo "  FACE_MATCH_THRESHOLD=0.42"
