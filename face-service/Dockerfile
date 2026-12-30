FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    INSIGHTFACE_HOME=/models

WORKDIR /app

# System libs required by OpenCV, InsightFace compilation, and pillow-heif
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    libgl1 \
    libglib2.0-0 \
    libgomp1 \
    libheif-dev \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir --upgrade pip \
    && pip install --no-cache-dir -r requirements.txt

COPY app.py .

# Pre-download the InsightFace model pack at build time so cold starts are fast.
# Override with --build-arg INSIGHTFACE_MODEL=buffalo_s for smaller RAM footprint.
ARG INSIGHTFACE_MODEL=buffalo_l
ENV INSIGHTFACE_MODEL=${INSIGHTFACE_MODEL}
RUN python -c "from insightface.app import FaceAnalysis; app = FaceAnalysis(name='${INSIGHTFACE_MODEL}', providers=['CPUExecutionProvider']); app.prepare(ctx_id=-1, det_size=(640, 640))"

EXPOSE 8000

CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8000"]
