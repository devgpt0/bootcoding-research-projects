"""Turn a resume file into plain text, OCRing image-based PDF content too.

PDFs are read page by page. Searchable text is kept, and pages containing
embedded images are rendered with Poppler and OCRed with Tesseract. OCR lines
already present in the text layer are removed to limit duplicate content.

System tools: Poppler (pdftoppm), Tesseract; antiword for legacy .doc files.
"""
import difflib
import io
import os
import re
import sys
import tempfile

MIN_CHARS = 50


def _normalized_line(line):
    return re.sub(r"[^\w]+", "", line.casefold(), flags=re.UNICODE)


def _merge_native_and_ocr(native, ocr):
    """Append OCR-only lines while filtering likely duplicates of native text."""
    native_lines = [line.strip() for line in native.splitlines() if line.strip()]
    normalized_native = [_normalized_line(line) for line in native_lines]
    additions = []
    for line in ocr.splitlines():
        line = line.strip()
        normalized = _normalized_line(line)
        if len(normalized) < 3:
            continue
        duplicate = False
        for existing in normalized_native:
            if not existing:
                continue
            shorter, longer = sorted((normalized, existing), key=len)
            if shorter in longer and len(shorter) / len(longer) >= 0.82:
                duplicate = True
                break
            if min(len(normalized), len(existing)) >= 8 and difflib.SequenceMatcher(
                None, normalized, existing
            ).ratio() >= 0.88:
                duplicate = True
                break
        if not duplicate:
            additions.append(line)
    return "\n".join(native_lines + additions)


def _resources_have_images(resources, visited=None):
    """Check image XObjects without decoding image bytes; follow nested forms."""
    visited = visited or set()
    try:
        resources = resources.get_object()
        xobjects = resources.get("/XObject")
        if not xobjects:
            return False
        for ref in xobjects.get_object().values():
            obj = ref.get_object()
            identity = id(obj)
            if identity in visited:
                continue
            visited.add(identity)
            subtype = str(obj.get("/Subtype", ""))
            if subtype == "/Image":
                return True
            if subtype == "/Form" and _resources_have_images(obj.get("/Resources"), visited):
                return True
    except Exception:
        return False
    return False


def _page_has_images(page):
    """Detect image XObjects, including images nested inside form XObjects."""
    return _resources_have_images(page.get("/Resources"))


def _pdf_page_text(data):
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(data))
    return reader, [(page.extract_text() or "") for page in reader.pages]


def _ocr_pdf_pages(data, page_numbers):
    """Render selected 1-based PDF pages and recognize text using Tesseract."""
    from pdf2image import convert_from_bytes
    import pytesseract

    result = {}
    for page_number in page_numbers:
        images = convert_from_bytes(
            data, first_page=page_number, last_page=page_number, dpi=250
        )
        if images:
            result[page_number] = pytesseract.image_to_string(images[0])
            images[0].close()
    return result


def _pdf_with_pypdf(data):
    reader, pages = _pdf_page_text(data)
    native = "\n".join(pages)
    if not native.strip():
        raise RuntimeError(
            "PDF has no extractable text layer. Install Poppler and Tesseract, "
            "then install pdf2image and pytesseract to OCR scanned PDFs."
        )
    return native


def _pdf_with_ocr(data):
    """Extract native text and supplement it with OCR on image-containing pages."""
    reader, pages = _pdf_page_text(data)
    image_pages = [index + 1 for index, page in enumerate(reader.pages)
                   if _page_has_images(page)]
    thin_pages = [index + 1 for index, page_text in enumerate(pages)
                  if len(page_text.strip()) < MIN_CHARS]
    pages_to_ocr = sorted(set(image_pages + thin_pages))
    if not pages_to_ocr:
        return "\n".join(pages)

    try:
        ocr_pages = _ocr_pdf_pages(data, pages_to_ocr)
    except Exception as exc:
        if not any(page.strip() for page in pages):
            raise RuntimeError(
                "OCR dependencies are missing or unavailable. Install Python packages "
                "pdf2image and pytesseract, plus system tools Poppler and Tesseract."
            ) from exc
        print(
            "Warning: PDF contains image pages, but OCR could not run. Install "
            "pdf2image/pytesseract, Poppler, and Tesseract to extract image text.",
            file=sys.stderr,
        )
        return "\n".join(pages)

    for page_number, ocr_text in ocr_pages.items():
        index = page_number - 1
        pages[index] = _merge_native_and_ocr(pages[index], ocr_text)
    return "\n".join(pages)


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
        return _pdf_with_ocr(data)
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
    if ext == ".pdf":
        return _pdf_with_ocr(data)
    try:
        import textract
    except ImportError:
        return _fallback_to_text(ext, data)

    with tempfile.NamedTemporaryFile(suffix=ext, delete=False) as tmp:
        tmp.write(data)
        path = tmp.name
    try:
        return textract.process(path).decode("utf-8", errors="ignore")
    finally:
        os.remove(path)
