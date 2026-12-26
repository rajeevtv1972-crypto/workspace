# Workspace PDF

A browser-based PDF toolbox. Once the required files and options are selected, processing starts automatically. Filter by category or press Ctrl/⌘ + K to search. When processing completes, the user gets a Download button; the file downloads only after that button is clicked, and the same button remains available as Download again. Selected files are processed locally in the visitor's browser; the conversion code does not upload documents to a Workspace conversion server.

## Tools

- PDF to Word: for digital PDFs with a selectable text layer, extracts text spans, fonts and coordinates without OCR; converts horizontal placements to real Word tab elements (not visible `\\t` text); groups text into editable Word paragraphs; detects ruled vector grids; and rebuilds Parts, Labour, Totals and Amount in Words grids as native Word tables with editable cells. The Totals table uses a borderless layout spacer cell to preserve its right-hand position. Genuine embedded images such as logos remain separate image objects. The flow layout uses slightly compacted vertical gaps to prevent the original tables from spilling onto extra pages, and ignores static PDF page labels so they cannot force blank pages. It does not put full-page screenshots behind the Word document.
- Word to PDF: converts DOCX to PDF with LibreOffice compiled to WebAssembly, running in a browser worker. This uses an office document layout engine rather than HTML reconstruction, so page geometry, fonts, floating objects, images, tables, headers/footers and section breaks are handled much more faithfully. The first use downloads the roughly 240 MB engine from a CORS-enabled static runtime host; the browser caches it for later conversions. The DOCX file itself is processed locally and is not uploaded. Word conversion can be cancelled during loading or processing. If the local engine stops responding, Workspace releases the stalled worker, preserves the selected file and offers an explicit retry rather than silently starting another heavyweight worker for a document-load stall. The known export/save-stage recovery still retries once. Older binary .doc files are not supported.
- Merge PDF: combines multiple PDFs in the chosen order. Use the up and down buttons to reorder files.
- Split PDF: extracts selected pages into a new PDF. Tap page numbers or enter ranges.
- Delete pages: removes selected pages from a new copy. At least one page must remain.
- Page numbers: adds centered numbers at the top or bottom, respecting page rotation.
- PDF to Text: saves selectable text in a UTF-8 TXT file. Reading order depends on the original PDF.
- Compress PDF: re-renders pages as optimized JPEG images. This can reduce size for image-heavy PDFs, but text in the compressed output is no longer selectable. If the result would be larger, the tool leaves the original untouched and reports that.
- PDF to JPG: renders pages and packages the JPGs into a ZIP.
- JPG to PDF: combines JPG and PNG files into one PDF with manual ordering and JPEG orientation support.
- Rotate PDF: rotates all pages by 90, 180, or 270 degrees.
- OCR PDF: recognizes English text on scanned pages and adds an invisible searchable text layer to the original pages without re-encoding the scans.

## PDF-to-Word layout model and limitations

The converter does not place a full-page screenshot behind the Word document. Text is rebuilt as normal Word paragraphs so it can be selected, edited, copied and reflowed naturally. Detected ruled grids become native Word tables with editable cells. Original embedded images (such as a logo) remain separate picture objects.

Text and table cells are real Word content. Users can select and edit paragraphs, change table values, insert or remove rows and columns, and apply Word table formatting. Table reconstruction currently depends on visible vector rules; borderless tables may need manual reconstruction. This non-OCR mode stops with an error for scanned/image-only PDFs instead of creating an empty or misleading document. Decorative vector artwork that is not a text/table object may not be reproduced. Exact font reproduction depends on the original fonts being available in the PDF and in the Word viewer. Scanned text that is only part of an image is not editable unless OCR is performed first.

## Browser libraries and Word-to-PDF runtime

The static page loads docx.js, pdf-lib, JSZip and Tesseract.js on demand from public CDNs. PDF tools that need rendering load the pinned PDF.js 6.5.438 legacy module and matching worker on demand; both come from the same versioned CDN package. Word-to-PDF pins `@matbee/libreoffice-converter` v2.7.2 and its worker bundle from unpkg/esm.sh. The small Emscripten loader and pthread worker are hosted same-origin in `/wasm/`; the larger WebAssembly and filesystem binaries are fetched from the matching v2.7.2 GitHub Pages runtime at `https://matbeedotcom.github.io/libreoffice-document-converter/wasm/`.

The document being converted remains in the browser. The LibreOffice engine is cached by the browser after its first download.

## Deployment

Deploy the repository root as a static site (no build command; output directory `.`) on Cloudflare Pages.

No backend is required for these browser tools. The old Render service configuration and backend folder are retained in the repository for reference but are not used by the frontend.

## Word-to-PDF isolation headers

Cloudflare Pages must serve the site with `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` so the browser can use `SharedArrayBuffer` for the LibreOffice WebAssembly worker. These headers are configured in the repository's `_headers` file. External script and font references use CORS mode.

## Other limitations

- Word-to-PDF layout fidelity depends on the fonts available in the LibreOffice WebAssembly build. Fonts not included in that runtime may be substituted, which can alter line wrapping.
- OCR is English-only in this first version and may misread low-quality scans.
- Compression rasterizes text and may not reduce PDFs that are already compact.
- Large PDFs can use significant browser memory. The tool UI applies per-tool page and file-size limits.

## Browser smoke tests

With Playwright, Pillow, ReportLab, Poppler and DejaVu Sans installed, serve the repository root and run `python tests/pdf-smoke.py` and `python tests/organize-smoke.py`. Set `WORKSPACE_URL` for a deployed site and optionally `CHROMIUM_PATH` for an existing browser. Both tests generate synthetic local files. They check editable Word tables, image rendering, compression, OCR, page ordering, rotations, numbering, text export and input limits.

Run `python tests/office-stall.py` for deterministic Word-to-PDF lifecycle regression coverage (blocked engine initialization, conversion timeout, explicit cancellation and retry, one save-stage retry). That test uses a stubbed worker and does not claim to verify actual document rendering fidelity.
