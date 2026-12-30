import io
import logging
import os
from contextlib import asynccontextmanager
from typing import List, Optional

import numpy as np
from fastapi import FastAPI, File, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image, ImageOps

try:
    import pillow_heif

    pillow_heif.register_heif_opener()
except Exception:
    # HEIF support is optional if libheif is unavailable locally
    pass

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("face-service")

MODEL_NAME = os.getenv("INSIGHTFACE_MODEL", "buffalo_l")
DET_SIZE = int(os.getenv("FACE_DET_SIZE", "640"))
API_KEY = os.getenv("FACE_SERVICE_API_KEY", "").strip()
MAX_IMAGE_BYTES = int(os.getenv("MAX_IMAGE_BYTES", str(25 * 1024 * 1024)))
MAX_IMAGE_SIDE = int(os.getenv("MAX_IMAGE_SIDE", "1920"))

face_app = None
model_error: Optional[str] = None


def load_model():
    global face_app, model_error
    try:
        from insightface.app import FaceAnalysis

        providers = ["CPUExecutionProvider"]
        logger.info("Loading InsightFace model '%s' (det_size=%d)...", MODEL_NAME, DET_SIZE)
        app_instance = FaceAnalysis(name=MODEL_NAME, providers=providers)
        app_instance.prepare(ctx_id=-1, det_size=(DET_SIZE, DET_SIZE))
        face_app = app_instance
        model_error = None
        logger.info("InsightFace model '%s' ready.", MODEL_NAME)
    except Exception as exc:
        model_error = str(exc)
        logger.exception("Failed to load InsightFace model: %s", exc)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    load_model()
    yield


app = FastAPI(title="Vedika360 Face Match Service", version="1.0.0", lifespan=lifespan)

cors_origins = [
    o.strip() for o in os.getenv("FACE_SERVICE_CORS_ORIGINS", "").split(",") if o.strip()
]
if cors_origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=cors_origins,
        allow_methods=["GET", "POST"],
        allow_headers=["*"],
    )


def verify_api_key(x_api_key: Optional[str]):
    if API_KEY and x_api_key != API_KEY:
        raise HTTPException(status_code=401, detail="Invalid or missing X-API-Key")


def decode_image_to_bgr(image_bytes: bytes) -> np.ndarray:
    try:
        with Image.open(io.BytesIO(image_bytes)) as img:
            # Respect phone EXIF orientation so rotated selfies match properly
            img = ImageOps.exif_transpose(img).convert("RGB")
            if max(img.size) > MAX_IMAGE_SIDE:
                img.thumbnail((MAX_IMAGE_SIDE, MAX_IMAGE_SIDE), Image.Resampling.LANCZOS)
            rgb = np.array(img, dtype=np.uint8)
            # InsightFace expects BGR uint8 numpy array
            return rgb[:, :, ::-1].copy()
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid or unsupported image: {exc}")


@app.get("/health")
def health():
    ready = face_app is not None
    return {
        "status": "ok" if ready else "degraded",
        "ready": ready,
        "model": MODEL_NAME,
        "detSize": DET_SIZE,
        "error": model_error,
    }


@app.post("/extract-embeddings")
async def extract_embeddings(
    file: UploadFile = File(...),
    x_api_key: Optional[str] = Header(default=None, alias="X-API-Key"),
):
    verify_api_key(x_api_key)

    if face_app is None:
        raise HTTPException(
            status_code=503,
            detail=f"Face recognition model not ready: {model_error or 'initializing'}",
        )

    image_bytes = await file.read()
    if not image_bytes:
        raise HTTPException(status_code=400, detail="Uploaded image is empty")
    if len(image_bytes) > MAX_IMAGE_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"Image exceeds max size of {MAX_IMAGE_BYTES} bytes",
        )

    bgr = decode_image_to_bgr(image_bytes)
    detected_faces = face_app.get(bgr)

    faces: List[dict] = []
    for face in detected_faces:
        emb = getattr(face, "normed_embedding", None)
        if emb is None:
            raw = getattr(face, "embedding", None)
            if raw is None:
                continue
            norm = float(np.linalg.norm(raw))
            if norm == 0:
                continue
            emb = raw / norm

        bbox_raw = getattr(face, "bbox", None)
        bbox = [round(float(v), 2) for v in bbox_raw.tolist()] if bbox_raw is not None else None
        det_score = round(float(getattr(face, "det_score", 0.0)), 4)

        faces.append(
            {
                "embedding": [round(float(v), 6) for v in emb.tolist()],
                "detScore": det_score,
                "bbox": bbox,
            }
        )

    # Sort by largest bounding box area first (useful when a selfie has a background face)
    def bbox_area(item: dict) -> float:
        b = item.get("bbox")
        if not b or len(b) != 4:
            return 0.0
        return max(0.0, b[2] - b[0]) * max(0.0, b[3] - b[1])

    faces.sort(key=bbox_area, reverse=True)

    return {
        "faceCount": len(faces),
        "faces": faces,
        "model": MODEL_NAME,
    }
