"""Exercise the document organization tools with synthetic files and Poppler."""
import io
import os
import re
import tempfile
from pathlib import Path
from subprocess import check_output
from xml.etree import ElementTree

from PIL import Image, ImageOps
from playwright.sync_api import expect, sync_playwright
from reportlab.pdfgen import canvas

BASE = os.environ.get("WORKSPACE_URL", "http://127.0.0.1:8766")


def make_pdf(path, labels):
    pdf = canvas.Canvas(str(path), pagesize=(300, 200))
    for i, label in enumerate(labels):
        pdf.setPageRotation(i % 4 * 90)
        pdf.drawString(30, 80, label)
        pdf.showPage()
    pdf.save()
    return path


def check_pages(data, labels):
    text = check_output(["pdftotext", "-", "-"], input=data).decode()
    assert [page.strip() for page in text.removesuffix("\f").split("\f")] == labels, text


def check_numbers(data, labels, position):
    # ReportLab's rotated pages all display at 300 × 200 points.
    doc = ElementTree.fromstring(check_output(["pdftotext", "-bbox", "-", "-"], input=data))
    pages = doc.findall(".//{*}page")
    assert len(pages) == len(labels)
    for n, page in enumerate(pages, 1):
        words = {word.text: word.attrib for word in page.findall("{*}word")}
        assert labels[n - 1] in words and str(n) in words, words
        number = words[str(n)]
        x = (float(number["xMin"]) + float(number["xMax"])) / 2
        y = (float(number["yMin"]) + float(number["yMax"])) / 2
        assert abs(x - 150) < 2, (n, x)
        expected_y = 25 if position == "top" else 175
        assert abs(y - expected_y) < 25, (n, y)


def make_photos(root):
    # Distinct quadrants expose both rotations and reflections in phone photos.
    image = Image.new("RGB", (120, 80), "red")
    image.paste("yellow", (60, 0, 120, 40))
    image.paste("green", (0, 40, 60, 80))
    image.paste("black", (60, 40, 120, 80))
    photos = []
    for orientation in range(1, 9):
        exif = Image.Exif()
        exif[274] = orientation
        photo = root / f"orientation-{orientation}.jpg"
        image.save(photo, exif=exif)
        photos.append(photo)
    return photos


def check_images(data, files):
    info = check_output(["pdfinfo", "-"], input=data)
    assert int(re.search(rb"Pages:\s+(\d+)", info)[1]) == len(files), info
    for number, file in enumerate(files, 1):
        ppm = check_output(["pdftoppm", "-f", str(number), "-singlefile", "-r", "72", "-"], input=data)
        with Image.open(io.BytesIO(ppm)) as image, Image.open(file) as original:
            expected = ImageOps.exif_transpose(original)
            assert image.size == expected.size, (file, image.size)
            for x, y in ((1, 1), (3, 1), (1, 3), (3, 3)):
                point = (x * image.width // 4, y * image.height // 4)
                a, b = image.getpixel(point), expected.getpixel(point)
                assert all(abs(u - v) <= 5 for u, v in zip(a, b)), (file, point, a, b)


def test():
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
        root = Path(tmp)
        labels = ["Alpha", "Bravo", "Charlie", "Delta"]
        source = make_pdf(root / "pages.pdf", labels)
        other = make_pdf(root / "extra.pdf", ["Echo"])
        jpg, png = root / "red.jpg", root / "blue.png"
        Image.new("RGB", (120, 80), "red").save(jpg)
        Image.new("RGB", (80, 120), "blue").save(png)

        options = {"args": ["--no-sandbox", "--disable-dev-shm-usage"]}
        if os.environ.get("CHROMIUM_PATH"):
            options["executable_path"] = os.environ["CHROMIUM_PATH"]
        browser = p.chromium.launch(**options)
        ctx_options = {"accept_downloads": True, "ignore_https_errors": True}
        proxy = os.environ.get("WORKSPACE_BROWSER_PROXY")
        if proxy:
            ctx_options["proxy"] = {"server": proxy, "bypass": "127.0.0.1,localhost"}
        page = browser.new_page(**ctx_options)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(BASE, wait_until="domcontentloaded", timeout=60000)
        upload = page.locator("#pdfInput")
        button = page.locator("#convertButton")
        error = page.locator("#converterError")
        close = page.locator("#closeConverter")

        def open_tool(name):
            page.locator(".tool-card").filter(has=page.locator("strong", has_text=name)).click()
            expect(page.locator("#converterTitle")).to_have_text(name)

        def download():
            expect(button).to_be_visible(timeout=30000)
            assert button.inner_text() == "Download", error.text_content()
            with page.expect_download() as pending:
                button.click()
            expect(button).to_have_text("Download again")
            return Path(pending.value.path()).read_bytes()

        open_tool("Merge PDF")
        upload.set_input_files(source)
        expect(error).to_be_visible()
        upload.set_input_files([source, other])
        check_pages(download(), labels + ["Echo"])
        page.locator('#fileOrder [title="Move down"]').first.click()
        check_pages(download(), ["Echo"] + labels)
        close.click()
        print("PASS Merge PDF", flush=True)

        open_tool("Split PDF")
        pages = page.locator("#splitRange")
        pages.fill("5")
        upload.set_input_files(source)
        expect(error).to_be_visible()
        pages.fill("1, 3-")
        pages.press("Tab")
        check_pages(download(), ["Alpha", "Charlie", "Delta"])
        close.click()
        print("PASS Split PDF", flush=True)

        open_tool("Delete pages")
        pages.fill("1-4")
        upload.set_input_files(source)
        expect(error).to_be_visible()
        pages.fill("2-3")
        pages.press("Tab")
        check_pages(download(), ["Alpha", "Delta"])
        page.get_by_role("button", name="Delete page 2", exact=True).click()
        expect(pages).to_have_value("3")
        check_pages(download(), ["Alpha", "Bravo", "Delta"])
        close.click()
        print("PASS Delete pages", flush=True)

        open_tool("Rotate PDF")
        upload.set_input_files(source)
        for angle in (90, 180, 270):
            if angle != 90:
                page.locator("#rotateAngle").select_option(str(angle))
            data = download()
            check_pages(data, labels)
            info = check_output(["pdfinfo", "-f", "1", "-l", "4", "-"], input=data)
            rotations = [int(x) for x in re.findall(rb"rot:\s+(\d+)", info)]
            assert rotations == [(angle + i * 90) % 360 for i in range(4)], rotations
        close.click()
        print("PASS Rotate PDF", flush=True)

        open_tool("JPG to PDF")
        upload.set_input_files([png, jpg])
        expect(button).to_be_visible()
        page.locator('#fileOrder [title="Move up"]').last.click()
        check_images(download(), [jpg, png])
        page.locator("#removeFile").click()
        photos = make_photos(root)
        upload.set_input_files(photos)
        check_images(download(), photos)
        close.click()
        print("PASS JPG to PDF", flush=True)

        open_tool("Page numbers")
        upload.set_input_files(source)
        check_numbers(download(), labels, "bottom")
        page.locator("#numberPosition").select_option("top")
        check_numbers(download(), labels, "top")
        close.click()
        print("PASS Page numbers", flush=True)

        open_tool("PDF to Text")
        upload.set_input_files(source)
        text = download().decode("utf-8-sig")
        assert text.strip().split("\n\n") == labels, text
        page.locator("#removeFile").click()
        upload.set_input_files(make_pdf(root / "blank.pdf", [""]))
        expect(error).to_contain_text("OCR")
        close.click()
        print("PASS PDF to Text", flush=True)

        oversized = make_pdf(root / "oversized.pdf", ["Test"] * 101)
        for tool in ("Split PDF", "Delete pages", "Rotate PDF", "Page numbers", "PDF to Text"):
            open_tool(tool)
            if tool in ("Split PDF", "Delete pages"):
                pages.fill("1")
            upload.set_input_files(oversized)
            expect(error).to_contain_text("100")
            close.click()
        print("PASS 100-page limits", flush=True)

        assert not errors, errors
        browser.close()


if __name__ == "__main__":
    test()
