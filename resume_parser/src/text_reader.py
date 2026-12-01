"""Turn a resume file into plain text.

  .txt                          read directly
  .pdf .docx .doc .rtf .odt     textract's built-in extractors (with pure-Python fallback for .pdf and .docx)
  .png .jpg .jpeg               textract + Tesseract OCR
  scanned PDF (no text layer)   automatically retried with OCR (method="tesseract") when textract is installed

System tools textract needs:  poppler-utils (pdftotext), tesseract-ocr, antiword (only for .doc)
"""
import io
import os
import tempfile

MIN_CHARS = 50  # a PDF yielding less than this is treated as scanned and retried with OCR


def _pdf_with_pypdf(data):
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(data))
    text = "\n".join((page.extract_text() or "") for page in reader.pages)
    if not text.strip():
        raise RuntimeError(
            "PDF has no extractable text layer (likely a scanned PDF). "
            "Install textract + tesseract-ocr to extract scanned PDFs."
        )
    return text


def _docx_with_python_docx(data):
    from docx import Document

    doc = Document(io.BytesIO(data))
    parts = [p.text for p in doc.paragraphs if p.text.strip()]
    for table in doc.tables:
        for row in table.rows:
            cells = [cell.text.strip() for cell in row.cells if cell.text.strip()]
            if cells:
                parts.append(" | ".join(cells))
    return "\n".join(parts)


def _fallback_to_text(ext, data):
    if ext == ".pdf":
        return _pdf_with_pypdf(data)
    if ext == ".docx":
        return _docx_with_python_docx(data)
    raise RuntimeError(
        f"The 'textract' package is not installed and no fallback exists for '{ext}'. "
        "Install textract (or pypdf/python-docx for PDF/DOCX)."
    )


def file_to_text(name, data):
    ext = os.path.splitext(name)[1].lower()
    if ext == ".txt":
        return data.decode("utf-8", errors="ignore")
    try:
        import textract
    except ImportError:
        return _fallback_to_text(ext, data)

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
