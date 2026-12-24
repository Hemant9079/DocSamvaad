from hmac import compare_digest
from math import floor, sqrt
import os
from time import monotonic

from flask import Flask, jsonify, request
import pymupdf

MAX_PDF_BYTES = 4 * 1024 * 1024
MAX_SCAN_PAGES = 20
MAX_RENDER_PIXELS = 8_000_000
MAX_TEXT_LENGTH = 200_000
app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = MAX_PDF_BYTES


@app.post("/ocr")
def read_scanned_pages():
    token = os.environ.get("OCR_SERVICE_TOKEN", "").strip().encode()
    supplied = request.headers.get("Authorization", "").encode()
    if not token or not compare_digest(supplied, b"Bearer " + token):
        return jsonify(error="Unauthorized OCR request."), 401
    if request.mimetype != "application/pdf":
        return jsonify(error="Send an application/pdf request."), 415

    try:
        pages = [int(value) for value in request.headers.get("X-OCR-Pages", "").split(",")]
    except ValueError:
        return jsonify(error="Provide valid page numbers."), 400
    if not pages or len(set(pages)) != len(pages) or min(pages) < 1:
        return jsonify(error="Provide unique, positive page numbers."), 400
    if len(pages) > MAX_SCAN_PAGES:
        return jsonify(error="Split the PDF into files with 20 or fewer scanned pages."), 422

    raw = request.get_data()
    deadline = monotonic() + 45
    extracted = []
    total_chars = 0
    language = os.environ.get("OCR_LANGUAGE", "eng")
    tessdata = os.environ.get("TESSDATA_PREFIX")
    try:
        with pymupdf.open(stream=raw, filetype="pdf") as pdf:
            if pdf.needs_pass or len(pdf) > 250 or max(pages) > len(pdf):
                return jsonify(error="The PDF is protected or its page count is invalid."), 422
            for number in pages:
                if monotonic() >= deadline:
                    return jsonify(error="OCR took too long. Split the PDF and retry."), 504
                page = pdf[number - 1]
                rect = page.rect
                if rect.is_empty:
                    extracted.append({"page": number, "text": ""})
                    continue
                dpi = min(200, floor(72 * sqrt(MAX_RENDER_PIXELS / rect.get_area())))
                if dpi < 36:
                    return jsonify(error="A PDF page is too large to render for OCR."), 422
                textpage = page.get_textpage_ocr(language=language, dpi=dpi, full=True, tessdata=tessdata)
                text = page.get_text("text", textpage=textpage).strip()
                total_chars += len(text)
                if total_chars > MAX_TEXT_LENGTH:
                    return jsonify(error="The PDF contains too much text. Split it into smaller files."), 422
                extracted.append({"page": number, "text": text})
    except pymupdf.FileDataError:
        return jsonify(error="Could not read the PDF."), 422
    except RuntimeError as error:
        app.logger.warning("OCR engine failed (%s)", type(error).__name__)
        return jsonify(error="The OCR engine could not process this PDF."), 502
    return jsonify(pages=extracted)
