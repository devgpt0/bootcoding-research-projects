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
    """Add OCR-only lines while removing exact, wrapped, and near-duplicate text."""
    native_lines = [line.strip() for line in native.splitlines() if line.strip()]
    normalized_native = [_normalized_line(line) for line in native_lines]
    native_compact = "".join(normalized_native)
    native_tokens = {token for line in native_lines for token in re.findall(r"[a-z0-9]+", line.casefold())}
    additions = []
    seen_ocr = set()
    for line in ocr.splitlines():
        line = line.strip()
        normalized = _normalized_line(line)
        if len(normalized) < 3 or normalized in seen_ocr:
            continue
        seen_ocr.add(normalized)
        duplicate = normalized in native_compact
        tokens = re.findall(r"[a-z0-9]+", line.casefold())
        if not duplicate and len(tokens) >= 4:
            meaningful = [token for token in tokens if len(token) > 1]
            overlap = sum(token in native_tokens for token in meaningful) / max(1, len(meaningful))
            duplicate = len(meaningful) >= 4 and overlap >= 0.82
        if not duplicate:
            for existing in normalized_native:
                if not existing:
                    continue
                shorter, longer = sorted((normalized, existing), key=len)
                if len(shorter) >= 6 and shorter in longer and len(shorter) / len(longer) >= 0.65:
                    duplicate = True
                    break
                if min(len(normalized), len(existing)) >= 8 and difflib.SequenceMatcher(
                    None, normalized, existing
                ).ratio() >= 0.84:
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

    reader = PdfReader(io.BytesIO(data), strict=False)
    if reader.is_encrypted and not reader.decrypt(""):
        raise RuntimeError("PDF is password-protected; provide an unlocked copy.")
    pages = []
    for page_number, page in enumerate(reader.pages, 1):
        try:
            pages.append(page.extract_text() or "")
        except Exception as exc:
            print(f"Warning: text layer failed on PDF page {page_number} ({type(exc).__name__}).", file=sys.stderr)
            pages.append("")
    return reader, pages


def _page_ranges(page_numbers):
    ranges = []
    for number in sorted(set(page_numbers)):
        if ranges and number == ranges[-1][1] + 1:
            ranges[-1][1] = number
        else:
            ranges.append([number, number])
    return ranges


def _ocr_pdf_pages(data, page_numbers):
    """Render consecutive selected pages in batches and OCR each with a timeout."""
    from pdf2image import convert_from_bytes
    import pytesseract

    result, failures = {}, {}
    for first_page, last_page in _page_ranges(page_numbers):
        try:
            images = convert_from_bytes(
                data, first_page=first_page, last_page=last_page, dpi=220,
                thread_count=1, timeout=60,
            )
        except Exception as exc:
            for number in range(first_page, last_page + 1):
                failures[number] = type(exc).__name__
            continue
        for offset, image in enumerate(images):
            page_number = first_page + offset
            try:
                result[page_number] = pytesseract.image_to_string(
                    image, config="--psm 3", timeout=60
                )
            except Exception as exc:
                failures[page_number] = type(exc).__name__
            finally:
                image.close()
    return result, failures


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
                   if _page_has_images(page) and len(pages[index].strip()) < 1200]
    thin_pages = [index + 1 for index, page_text in enumerate(pages)
                  if len(page_text.strip()) < MIN_CHARS]
    pages_to_ocr = sorted(set(image_pages + thin_pages))
    if not pages_to_ocr:
        return "\n".join(pages)

    try:
        ocr_pages, failures = _ocr_pdf_pages(data, pages_to_ocr)
    except Exception as exc:
        if not any(page.strip() for page in pages):
            raise RuntimeError(
                "OCR is unavailable. Install pdf2image and pytesseract, plus Poppler and Tesseract."
            ) from exc
        print(
            "Warning: OCR could not run for image pages; searchable PDF text was retained. "
            "Install pdf2image/pytesseract, Poppler, and Tesseract.",
            file=sys.stderr,
        )
        return "\n".join(pages)

    for page_number, ocr_text in ocr_pages.items():
        index = page_number - 1
        pages[index] = _merge_native_and_ocr(pages[index], ocr_text)
    if failures:
        print(f"Warning: OCR failed on {len(failures)} PDF page(s).", file=sys.stderr)
    combined = "\n".join(pages)
    if not combined.strip():
        raise RuntimeError("No text could be extracted from the PDF.")
    return combined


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
    if ext == ".docx":
        try:
            return _docx_with_python_docx(data)
        except Exception:
            pass  # Textract remains a fallback for malformed/unsupported DOCX files.
    if ext in {".png", ".jpg", ".jpeg", ".tif", ".tiff"}:
        try:
            from PIL import Image
            import pytesseract
            image = Image.open(io.BytesIO(data))
            try:
                return pytesseract.image_to_string(image, config="--psm 3", timeout=60)
            finally:
                image.close()
        except Exception as exc:
            raise RuntimeError(
                "Image OCR failed. Install Pillow and pytesseract, plus Tesseract."
            ) from exc
    try:
        import textract
    except ImportError:
        return _fallback_to_text(ext, data)

    with tempfile.NamedTemporaryFile(suffix=ext, delete=False) as tmp:
        tmp.write(data)
        path = tmp.name
    try:
        try:
            return textract.process(path).decode("utf-8", errors="ignore")
        except Exception as exc:
            if ext == ".docx":
                fallback = _docx_with_python_docx(data)
                if fallback.strip():
                    return fallback
            raise RuntimeError(f"Could not extract text from {ext or 'file'} ({type(exc).__name__}).") from exc
    finally:
        try:
            os.remove(path)
        except OSError:
            pass
