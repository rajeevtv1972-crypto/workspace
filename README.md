# Workspace PDF

A browser-based PDF toolbox. Once the required files and options are selected, processing starts automatically. Filter by category or press Ctrl/⌘ + K to search. When processing completes, the user gets a Download button; the file downloads only after that button is clicked, and the same button remains available as Download again. Selected files are processed locally in the visitor's browser; the conversion code does not upload documents to a Workspace conversion server.

## Tools

- PDF to Word: processes selectable digital PDF text without OCR. Uses the PDF.js page viewport (crop origin, rotation and dimensions), reconstructs editable Word paragraphs and native ruled tables, recognizes rectangular merged cells, and conservatively infers borderless numeric tables from repeated word alignment. Preserves the existing invoice-specific detector for Parts, Labour, Totals and Amount in Words grids. Embedded images stay separate. The conversion reports the source page and editable-table counts. It does not put full-page screenshots behind the document.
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

Text and table cells are real Word content. The converter combines a geometry-based ruled-grid parser (including rectangular row/column merges) with a conservative borderless heuristic requiring at least three repeated, separated columns, three aligned rows and numeric entries. Irregular or ambiguous structures remain editable paragraphs rather than guessed cells. It corrects crop origins and page rotation using PDF.js viewport transforms and preserves neutral black ink and clearly saturated source text colours where reliably sampled. Source page count, table count and pages without selectable text appear after conversion. Text that is part of a scan needs OCR first. Mixed documents may contain non-editable image content.

Research: [Microsoft's explanation of PDF reflow](https://support.microsoft.com/en-au/word/opening-pdfs-in-word) describes why PDF coordinates do not guarantee paragraph or table structure; [PDF.js PDFPageProxy and coordinate API](https://mozilla.github.io/pdf.js/api/draft/module-pdfjsLib-PDFPageProxy.html) exposes text and drawing operations; [Camelot's lattice versus stream extraction methods](https://camelot-py.readthedocs.io/en/latest/user/how-it-works.html) explain rule-based and alignment-based detection. Native output uses [WordprocessingML tables](https://learn.microsoft.com/en-us/office/open-xml/word/working-with-wordprocessingml-tables), including rectangular gridSpan/vMerge where supported by the existing docx.js generator. No Camelot or server-side conversion engine is added.

Exact visual identity is not guaranteed: Word reflows editable content when fonts or line metrics differ, complex rotated text, decorative paths, images, irregular borderless tables and nonrectangular merges may need manual adjustment. Scanned/image-only PDFs are rejected in this non-OCR mode, and no document is uploaded to a conversion server. Crop coordinates are respected for visible layout; cropping is not a secure redaction method.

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

With Playwright, Pillow, ReportLab, Poppler and DejaVu Sans installed, serve the repository root and run `python tests/pdf-smoke.py` and `python tests/organize-smoke.py`. Set `WORKSPACE_URL` for a deployed site and optionally `CHROMIUM_PATH` for an existing browser. Both tests generate synthetic local files. Run `node --test tests/pdf-layout.test.mjs` for pure geometry regression tests and `python tests/pdf-word-layout.py` for general ruled and borderless tables, merged cells, color, crop and page rotation. They check editable Word tables, image rendering, compression, OCR, page ordering, rotations, numbering, text export and input limits.

Run `python tests/office-stall.py` for deterministic Word-to-PDF lifecycle regression coverage (blocked engine initialization, conversion timeout, explicit cancellation and retry, one save-stage retry). That test uses a stubbed worker and does not claim to verify actual document rendering fidelity.
