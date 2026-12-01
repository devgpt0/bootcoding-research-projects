"""Turn a resume file into plain text using the Python `textract` library (runs locally, no cloud, no LLM).

  .txt                          read directly
  .pdf .docx .doc .rtf .odt     textract's built-in extractors
  .png .jpg .jpeg               textract + Tesseract OCR
  scanned PDF (no text layer)   automatically retried with OCR (method="tesseract")

System tools textract needs:  poppler-utils (pdftotext), tesseract-ocr, antiword (only for .doc)
"""
import os
import tempfile

MIN_CHARS = 50  # a PDF yielding less than this is treated as scanned and retried with OCR


def file_to_text(name, data):
    ext = os.path.splitext(name)[1].lower()
    if ext == ".txt":
        return data.decode("utf-8", errors="ignore")
    try:
        import textract
    except ImportError as exc:
        raise RuntimeError("The 'textract' package is not installed (pip install textract). See README.") from exc

    with tempfile.NamedTemporaryFile(suffix=ext, delete=False) as tmp:
        tmp.write(data)
        path = tmp.name
    try:
        text = textract.process(path).decode("utf-8", errors="ignore")
        if ext == ".pdf" and len(text.strip()) < MIN_CHARS:
            text = textract.process(path, method="tesseract").decode("utf-8", errors="ignore")
        return text
    finally:
        os.remove(path)
