FROM python:3.12-slim

RUN apt-get update && apt-get install -y --no-install-recommends tesseract-ocr-eng \
    && rm -rf /var/lib/apt/lists/*

ENV TESSDATA_PREFIX=/usr/share/tesseract-ocr/5/tessdata \
    PYTHONUNBUFFERED=1

WORKDIR /srv/ocr
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY worker.py .
USER 65532:65532
EXPOSE 8080
CMD ["waitress-serve", "--listen=0.0.0.0:8080", "--threads=1", "--max-request-body-size=4194304", "worker:app"]
