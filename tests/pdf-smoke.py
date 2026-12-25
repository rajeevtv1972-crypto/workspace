"""Run against a Workspace Pages URL or local static server. Uses no user files."""
import io
import os
import random
import tempfile
import zipfile
from pathlib import Path
from subprocess import check_output

from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright
from reportlab.pdfgen import canvas

BASE = os.environ.get("WORKSPACE_URL", "http://127.0.0.1:8766")
VERSION = os.environ.get("WORKSPACE_PDFJS_VERSION", "6.5.438")


def make_inputs(folder):
    pdf = folder / "sample-invoice.pdf"
    c = canvas.Canvas(str(pdf), pagesize=(450, 400))
    c.setFont("Helvetica", 18)
    c.drawString(32, 365, "WORKSPACE SAMPLE INVOICE")
    c.setFont("Helvetica", 12)
    for y in (310, 285, 260):
        c.line(45, y, 365, y)
    for x in (45, 235, 365):
        c.line(x, 260, x, 310)
    for x, y, s in [(52, 293, "Round Off"), (245, 293, "0.00"), (52, 268, "Grand Total"), (245, 268, "125.00")]:
        c.drawString(x, y, s)
    c.showPage()
    c.save()
    scan = folder / "sample-scan.pdf"
    img = folder / "synthetic.png"
    pixels = random.Random(25).randbytes(700 * 480 * 3)
    Image.frombytes("RGB", (700, 480), pixels).save(img)
    c = canvas.Canvas(str(scan), pagesize=(500, 440))
    c.drawImage(str(img), 20, 25, width=460, height=190)
    c.setFont("Helvetica-Bold", 23)
    c.drawString(25, 385, "WORKSPACE SAMPLE")
    c.drawString(25, 345, "LOCAL PDF CHECK")
    c.save()
    ocr = folder / "sample-ocr.pdf"
    label = Image.new("RGB", (1100, 350), "white")
    font = ImageFont.truetype("DejaVuSans.ttf", 74)
    draw = ImageDraw.Draw(label)
    draw.text((50, 40), "WORKSPACE SAMPLE", font=font, fill="black")
    draw.text((50, 170), "LOCAL PDF CHECK", font=font, fill="black")
    label.save(img)
    c = canvas.Canvas(str(ocr), pagesize=(550, 175))
    c.drawImage(str(img), 0, 0, width=550, height=175)
    c.showPage()
    c.save()
    one_line = folder / "one-line.pdf"
    c = canvas.Canvas(str(one_line))
    c.drawString(32, 365, "ONE EDITABLE LINE")
    c.save()
    blank = folder / "blank.pdf"
    c = canvas.Canvas(str(blank))
    c.showPage()
    c.save()
    blank_scan = folder / "blank-scan.pdf"
    Image.new("RGB", (1100, 350), "white").save(img)
    c = canvas.Canvas(str(blank_scan), pagesize=(550, 175))
    c.drawImage(str(img), 0, 0, width=550, height=175)
    c.save()
    return pdf, scan, ocr, one_line, blank, blank_scan


def test():
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
        root = Path(tmp)
        pdf, scan, ocr, one_line, blank, blank_scan = make_inputs(root)
        options = {"args": ["--no-sandbox", "--disable-dev-shm-usage"]}
        if os.environ.get("CHROMIUM_PATH"):
            options["executable_path"] = os.environ["CHROMIUM_PATH"]
        browser = p.chromium.launch(**options)
        ctx_options = {"accept_downloads": True, "ignore_https_errors": True}
        proxy = os.environ.get("WORKSPACE_BROWSER_PROXY")
        if proxy:
            ctx_options["proxy"] = {"server": proxy, "bypass": "127.0.0.1,localhost"}
        context = browser.new_context(**ctx_options)
        page = context.new_page()
        sent_files = []
        page.on("request", lambda request: sent_files.append(request.url) if request.method not in ("GET", "HEAD", "OPTIONS") else None)
        page.goto(BASE, wait_until="domcontentloaded", timeout=60000)
        for name, source in [("PDF to Word", pdf), ("PDF to Word", one_line), ("PDF to JPG", pdf), ("Compress PDF", scan), ("OCR PDF", ocr)]:
            page.locator(".tool-card").filter(has=page.locator("strong", has_text=name)).click()
            page.locator("#pdfInput").set_input_files(source)
            page.wait_for_function('!document.querySelector("#convertButton").hidden && !document.querySelector("#convertButton").disabled && ["Download","Try again"].includes(document.querySelector("#convertButton").textContent)', timeout=120000)
            button = page.locator("#convertButton")
            assert button.inner_text() == "Download", (name, page.locator("#converterError").inner_text())
            assert page.evaluate("pdfjsLib.version") == VERSION
            with page.expect_download() as pending:
                button.click()
            body = Path(pending.value.path()).read_bytes()
            assert button.inner_text() == "Download again"
            if name == "PDF to Word":
                z = zipfile.ZipFile(io.BytesIO(body))
                doc = z.read("word/document.xml")
                if source == one_line:
                    assert b"ONE EDITABLE LINE" in doc, doc[:3000]
                else:
                    assert b'w:w="9000" w:h="8000" w:orient="landscape"' in doc, "Landscape dimensions changed"
                    assert b"Grand Total" in doc and b"125.00" in doc and b"<w:tbl>" in doc, doc[:3000]
                    assert b"<w:tab/>" in doc and b">\t</w:t>" not in doc
            elif name == "PDF to JPG":
                z = zipfile.ZipFile(io.BytesIO(body))
                with Image.open(io.BytesIO(z.read("page-001.jpg"))) as image:
                    assert image.width >= 900 and image.convert("L").getextrema()[0] < 80
            else:
                assert body.startswith(b"%PDF-")
                if name == "Compress PDF":
                    assert len(body) < source.stat().st_size
                else:
                    text = check_output(["pdftotext", "-", "-"], input=body)
                    assert b"WORKSPACE SAMPLE" in text and b"LOCAL PDF CHECK" in text, text
                    render = ["pdftoppm", "-singlefile", "-r", "72", "-"]
                    original = check_output(render, input=source.read_bytes())
                    assert original.startswith(b"P6") and original == check_output(render, input=body), "OCR altered the scan"
            print("PASS", name, len(body), flush=True)
            page.locator("#closeConverter").click()
        for source in (blank, ocr):
            page.locator(".tool-card").filter(has=page.locator("strong", has_text="PDF to Word")).click()
            page.locator("#pdfInput").set_input_files(source)
            error = page.locator("#converterError")
            error.wait_for(state="visible", timeout=120000)
            assert "does not contain selectable text" in error.inner_text()
            assert "use OCR first" in error.inner_text()
            assert page.locator("#convertButton").inner_text() == "Try again"
            print("PASS", "PDF-to-Word rejects", source.name, flush=True)
            page.locator("#closeConverter").click()
        page.locator(".tool-card").filter(has=page.locator("strong", has_text="OCR PDF")).click()
        page.locator("#pdfInput").set_input_files(blank_scan)
        button = page.locator("#convertButton")
        page.wait_for_function("""["Download","Try again"].includes(document.querySelector("#convertButton").textContent)
            && !document.querySelector("#convertButton").hidden""", timeout=120000)
        if button.inner_text() == "Download":
            with page.expect_download() as pending:
                button.click()
            body = Path(pending.value.path()).read_bytes()
            text = check_output(["pdftotext", "-", "-"], input=body)
            raise AssertionError(("Blank scan was offered as searchable", text))
        assert button.inner_text() == "Try again"
        assert "No searchable text could be added" in page.locator("#converterError").inner_text()
        assert "clearer scan with printed English text" in page.locator("#converterError").inner_text()
        print("PASS", "OCR rejects blank image-only scan", flush=True)
        assert not sent_files, sent_files
        browser.close()


if __name__ == "__main__":
    test()
