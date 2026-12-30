# Vedika 360 — Face Match Microservice (InsightFace)

Self-hosted FastAPI service used by the Node.js backend to extract L2-normalized
512-dimensional face embeddings with [InsightFace](https://github.com/deepinsight/insightface).

The Node.js backend stores embeddings in PostgreSQL (`instant_photo_faces`) and
runs cosine similarity matching per event — so this service stays **stateless**
and does not need database or R2 credentials.

## Local Run (Docker)

```bash
cd face-service
docker build -t vedika360-face-service .
docker run -p 8000:8000 -e FACE_SERVICE_API_KEY=your-secret vedika360-face-service
```

For lower memory usage (~1 GB RAM instead of ~2 GB), build with `buffalo_s`:

```bash
docker build --build-arg INSIGHTFACE_MODEL=buffalo_s -t vedika360-face-service .
```

## Oracle Cloud VM Deployment (Recommended)

Use [docker-compose.oracle.yml](../docker-compose.oracle.yml) and [deploy-oracle.sh](./deploy-oracle.sh) from the repo root:

```bash
cp face-service/.env.oracle.example face-service/.env.oracle
# Edit FACE_DOMAIN (leave blank for localhost-only) and FACE_SERVICE_API_KEY (openssl rand -hex 32)
bash face-service/deploy-oracle.sh
```

- If `career-agent-caddy` is already running on the same Oracle VM, `deploy-oracle.sh` detects `SHARED_DOCKER_NETWORK` (`career-agent-v1_default`), attaches `vedika360-face-service` to it via [docker-compose.oracle.shared-caddy.yml](../docker-compose.oracle.shared-caddy.yml) (zero port `80`/`443` conflict!), and prints the Caddyfile block + reload command.
- On a fresh VM with no Caddy running, when `FACE_DOMAIN` is set, Caddy starts automatically with Let's Encrypt HTTPS on ports `80`/`443`.
- When `FACE_DOMAIN` is blank, `face-service` binds only to `127.0.0.1:8000`.
- Pass `--pull` (`bash face-service/deploy-oracle.sh --pull`) for subsequent updates.

## Hosting

Deploy this folder as a separate Docker web service (Oracle Cloud Always Free Ampere A1, Render Standard/Pro, Railway,
Fly.io, or a small VPS with >= 2 GB RAM for `buffalo_l` or >= 1 GB RAM for `buffalo_s`).

Then set in the main backend environment:

```env
FACE_SERVICE_URL=https://your-face-service.example.com
FACE_SERVICE_API_KEY=your-secret
FACE_MATCH_THRESHOLD=0.42
```

## Endpoints

- `GET /health` — Readiness check and loaded model info.
- `POST /extract-embeddings` — Multipart `file` upload (supports JPEG, PNG, WebP, HEIC/HEIF with EXIF rotation). Requires `X-API-Key` header if `FACE_SERVICE_API_KEY` is set.
