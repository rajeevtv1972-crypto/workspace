const cards = [...document.querySelectorAll(".tool-card")];
const search = document.getElementById("toolSearch");
const emptyState = document.getElementById("emptyState");
const toolCount = document.getElementById("toolCount");
const filters = document.querySelector(".filters");
const glider = document.getElementById("glider");
let selectedFilter = filters.querySelector("[aria-pressed=true]");
const help = document.getElementById("help");

function alignFilter() {
  glider.style.width = selectedFilter.offsetWidth + "px";
  glider.style.transform = "translateX(" + selectedFilter.offsetLeft + "px)";
  filters.classList.add("ready");
}

function updateTools() {
  const words = search.value.toLowerCase().trim().split(/\s+/);
  const category = selectedFilter.dataset.filter;
  let visible = 0;
  cards.forEach(card => {
    const terms = (card.dataset.name + " " + card.textContent).toLowerCase();
    card.hidden = (category !== "all" && category !== card.dataset.category) ||
      !words.every(word => terms.includes(word));
    if (!card.hidden) visible++;
  });
  emptyState.hidden = visible !== 0;
  const countText = visible === cards.length ? visible + " tools" : visible + " of " + cards.length + " tools";
  if (toolCount.textContent !== countText) toolCount.textContent = countText;
}

function filterBy(button) {
  selectedFilter.setAttribute("aria-pressed", "false");
  selectedFilter = button;
  button.setAttribute("aria-pressed", "true");
  alignFilter();
  updateTools();
}

filters.querySelectorAll("button").forEach(button => button.onclick = () => filterBy(button));
new ResizeObserver(alignFilter).observe(filters);
document.fonts.ready.then(alignFilter);
search.addEventListener("input", updateTools);
document.getElementById("clearSearch").onclick = () => {
  search.value = "";
  filterBy(filters.querySelector("button"));
  search.focus();
};
if (/Mac|iPhone|iPad/.test(navigator.platform)) document.querySelector("kbd").textContent = "⌘ K";
document.getElementById("helpButton").onclick = () => help.showModal();
document.getElementById("year").textContent = new Date().getFullYear();

const reveal = new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    entry.target.classList.add("reveal");
    reveal.unobserve(entry.target);
  }
});
cards.forEach(card => reveal.observe(card));

const overlay = document.getElementById("converterOverlay");
const dialog = overlay.querySelector(".converter-dialog");
const pdfInput = document.getElementById("pdfInput");
const uploadZone = document.getElementById("uploadZone");
const convertButton = document.getElementById("convertButton");
const selectedFile = document.getElementById("selectedFile");
const converterError = document.getElementById("converterError");
const conversionStatus = document.getElementById("conversionStatus");
const progressBar = document.getElementById("progressBar");
const toolOptions = document.getElementById("toolOptions");
const toolTitle = document.getElementById("converterTitle");
const converterToolIcon = document.getElementById("converterToolIcon");
const fileOrder = document.getElementById("fileOrder");
const closeButton = document.getElementById("closeConverter");
const cancelOfficeButton = document.getElementById("cancelOfficeButton");
let activeOfficeAttempt = null;
let openerCard;
let rangeTimer;
let pageCount = 0;
const toolDescription = document.querySelector(".converter-heading p");
const uploadStrong = uploadZone.querySelector("strong");
const uploadHint = document.getElementById("uploadHint");
const chooseFileButton = document.getElementById("chooseFile");

const pageTool = { accept: ".pdf,application/pdf", kind: "pdf", multiple: false, hint: "PDF · Up to 20 MB · 100 pages maximum" };
const TOOL_CONFIG = {
  "Delete pages": { ...pageTool, description: "Choose pages to remove. The remaining pages stay in their original order." },
  "Page numbers": { ...pageTool, description: "Add numbers at the top or bottom center of every page, starting at 1." },
  "PDF to Text": { ...pageTool, description: "Save selectable text as a plain text file. For scans, use OCR PDF first." },
  "PDF to Word": { accept: ".pdf,application/pdf", kind: "pdf", multiple: false, hint: "PDF · Up to 20 MB · 20 pages maximum", description: "Convert selectable PDF text into editable Word paragraphs and native tables, including ruled and confidently aligned tables. Scans need OCR first." },
  "Merge PDF": { accept: ".pdf,application/pdf", kind: "pdf", multiple: true, hint: "Select 2–10 PDF files · Up to 20 MB each", description: "Combine multiple PDFs into one document." },
  "Split PDF": { ...pageTool, description: "Choose the pages you want in a new PDF." },
  "Compress PDF": { accept: ".pdf,application/pdf", kind: "pdf", multiple: false, hint: "PDF · Up to 20 MB · 50 pages maximum", description: "Reduce file size by rebuilding pages as optimized images." },
  "Word to PDF": { accept: ".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document", kind: "docx", multiple: false, hint: "DOCX · Up to 25 MB · First use downloads a ~240 MB engine, then it is cached", description: "Convert a DOCX to PDF on your device using LibreOffice." },
  "PDF to JPG": { accept: ".pdf,application/pdf", kind: "pdf", multiple: false, hint: "PDF · Up to 20 MB · 50 pages maximum", description: "Turn each PDF page into a high-quality JPG image." },
  "JPG to PDF": { accept: ".jpg,.jpeg,.png,image/jpeg,image/png", kind: "image", multiple: true, hint: "Up to 25 JPG or PNG images · 15 MB each", description: "Combine images into a single PDF document." },
  "Rotate PDF": { ...pageTool, description: "Rotate every page in your PDF." },
  "OCR PDF": { accept: ".pdf,application/pdf", kind: "pdf", multiple: false, hint: "Scanned PDF · Up to 15 pages · 20 MB", description: "Recognize scanned text and create a searchable PDF. English OCR is enabled in this version." }
};
let activeTool = "PDF to Word";
let chosenFiles = [];
let converting = false;
let conversionComplete = false;
let readyBlob = null;
let readyFilename = "";
let readyOption = null;

function updateWorkflow() {
  // This reflects the existing selection/conversion state without polling or
  // altering processing, retries, result bytes, or the user's explicit download.
  const current = conversionComplete && !convertButton.hidden ? 3 : chosenFiles.length ? 2 : 1;
  document.querySelectorAll("#workflowSteps li").forEach((step, i) => {
    const number = i + 1;
    if (number === current) step.setAttribute("aria-current", "step");
    else step.removeAttribute("aria-current");
    step.classList.toggle("done", number < current);
  });
}

// Keep browsing and searching independent of the conversion libraries.
const libraries = {
  PDFLib: "pdf-lib@1.17.1/dist/pdf-lib.min.js",
  JSZip: "jszip@3.10.2/dist/jszip.min.js",
  Tesseract: "tesseract.js@5/dist/tesseract.min.js",
  docx: "docx@8.5.0/build/index.umd.js"
};
const toolLibraries = {
  "PDF to Word": ["docx"],
  "PDF to Text": [],
  "Word to PDF": ["JSZip"],
  "PDF to JPG": ["JSZip"],
  "OCR PDF": ["Tesseract", "PDFLib"]
};
const loading = new Map();
function loadLibrary(name, deadlineMs = 0) {
  if (window[name]) return;
  if (!loading.has(name)) {
    const script = document.createElement("script");
    script.crossOrigin = "anonymous";
    script.src = "https://cdn.jsdelivr.net/npm/" + libraries[name];
    let timer;
    const request = new Promise((resolve, reject) => {
      if (deadlineMs) timer = setTimeout(() => reject(new Error("The local conversion library did not load in time. Please try again.")), deadlineMs);
      script.onerror = () => reject(new Error("Could not load the conversion tool. Check your connection and try again."));
      script.onload = () => window[name] ? resolve() : script.onerror();
      document.head.append(script);
    });
    loading.set(name, request.finally(() => {
      clearTimeout(timer);
      script.remove();
      loading.delete(name);
    }));
  }
  return loading.get(name);
}

const PDF_JS_ROOT = "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/";
let pdfjsLib;
let pdfJsLoading;
function getPdfJs() {
  if (!pdfJsLoading) {
    pdfJsLoading = import(PDF_JS_ROOT + "legacy/build/pdf.min.mjs").then(reader => {
      reader.GlobalWorkerOptions.workerSrc = PDF_JS_ROOT + "legacy/build/pdf.worker.min.mjs";
      pdfjsLib = reader;
      return reader;
    }).catch(() => {
      pdfJsLoading = undefined;
      throw new Error("The PDF reader could not load. Check your internet connection and try again.");
    });
  }
  return pdfJsLoading;
}

function openTool(toolName, card) {
  openerCard = card;
  document.querySelectorAll("header,main,footer").forEach(node => node.inert = true);
  activeTool = toolName;
  const config = TOOL_CONFIG[toolName];
  overlay.classList.add("open");
  overlay.setAttribute("aria-hidden", "false");
  document.body.style.overflow = "hidden";
  toolTitle.textContent = toolName;
  const icon = card.querySelector(".tool-icon");
  converterToolIcon.className = icon.className;
  converterToolIcon.replaceChildren(icon.firstElementChild.cloneNode(true));
  toolDescription.textContent = config.description;
  uploadStrong.textContent = config.multiple ? "Choose files or drop them here" : "Choose a file or drop it here";
  uploadHint.textContent = config.hint;
  chooseFileButton.textContent = config.multiple ? "Select files" : "Select file";
  pdfInput.accept = config.accept;
  pdfInput.multiple = config.multiple;
  resetTool();
  renderToolOptions();
  dialog.scrollTop = 0;
  chooseFileButton.focus({preventScroll:true});
}
function closeTool() {
  if (converting) return;
  resetTool();
  document.querySelectorAll("header,main,footer").forEach(node => node.inert = false);
  overlay.classList.remove("open");
  overlay.setAttribute("aria-hidden", "true");
  document.body.style.overflow = "";
  openerCard.focus({preventScroll:true});
}
function resetTool() {
  clearTimeout(rangeTimer);
  pageCount = 0;
  fileOrder.replaceChildren();
  fileOrder.hidden = true;
  document.getElementById("pageChoices")?.remove();
  document.getElementById("removeFile").disabled = false;
  chosenFiles = [];
  conversionComplete = false;
  readyBlob = null;
  readyFilename = "";
  converting = false;
  pdfInput.value = "";
  uploadZone.hidden = false;
  selectedFile.hidden = true;
  converterError.hidden = true;
  conversionStatus.hidden = true;
  cancelOfficeButton.hidden = true;
  cancelOfficeButton.disabled = false;
  progressBar.classList.remove("indeterminate");
  progressBar.style.width = "12%";
  convertButton.disabled = true;
  convertButton.hidden = true;
  convertButton.textContent = "Download";
  dialog.classList.remove("busy");
  document.getElementById("selectedFileName").textContent = "";
  document.getElementById("selectedFileSize").textContent = "";
  updateWorkflow();
}
function renderToolOptions() {
  toolOptions.innerHTML = "";
  toolOptions.hidden = true;
  if (activeTool === "Split PDF" || activeTool === "Delete pages") {
    const remove = activeTool === "Delete pages";
    toolOptions.innerHTML = `<label class="option-field"><span>Pages to ${remove ? "delete" : "extract"}</span>
      <input id="splitRange" type="text" autocomplete="off" value="${remove ? "" : "1-"}" placeholder="1, 3-5">
      <small>Tap page numbers or enter ranges like 1, 3-5. ${remove ? "Keep at least one page." : "Use 1- for all pages."}</small></label>`;
    toolOptions.hidden = false;
  } else if (activeTool === "Page numbers") {
    toolOptions.innerHTML = '<label class="option-field"><span>Position</span><select id="numberPosition"><option value="bottom">Bottom center</option><option value="top">Top center</option></select></label>';
    toolOptions.hidden = false;
  } else if (activeTool === "Rotate PDF") {
    toolOptions.innerHTML = '<label class="option-field"><span>Rotation</span><select id="rotateAngle"><option value="90">90° clockwise</option><option value="180">180°</option><option value="270">90° counter-clockwise</option></select></label>';
    toolOptions.hidden = false;
  } else if (activeTool === "Compress PDF") {
    toolOptions.innerHTML = '<label class="option-field"><span>Image quality</span><select id="compressQuality"><option value="0.55">Smaller file</option><option value="0.72" selected>Recommended</option><option value="0.86">Higher quality</option></select><small>Compression rasterizes pages. Text will no longer be selectable in the compressed copy.</small></label>';
    toolOptions.hidden = false;
  }
}
function formatBytes(bytes) {
  if (bytes < 1024) return bytes + " B";
  return bytes < 1024 * 1024 ? (bytes / 1024).toFixed(0) + " KB" : (bytes / (1024 * 1024)).toFixed(2) + " MB";
}
function fileExtension(name) {
  const match = (name || "").toLowerCase().match(/\.([^.]+)$/);
  return match ? match[1] : "";
}
function validateFiles(files) {
  const config = TOOL_CONFIG[activeTool];
  if (!files.length) return "Please choose a file first.";
  if (activeTool === "Merge PDF" && files.length < 2) return "Choose at least two PDFs to merge.";
  if (!config.multiple && files.length > 1) return "Choose just one file for this tool.";
  if (files.length > (config.multiple ? (activeTool === "JPG to PDF" ? 25 : 10) : 1)) {
    return activeTool === "JPG to PDF" ? "Choose no more than 25 images." : "Choose no more than 10 files.";
  }
  for (const file of files) {
    const ext = fileExtension(file.name);
    const allowed = config.kind === "pdf" ? ext === "pdf" : config.kind === "docx" ? ext === "docx" : ["jpg", "jpeg", "png"].includes(ext);
    if (!allowed) return activeTool === "Word to PDF" ? "Please choose a DOCX Word document." : config.kind === "image" ? "Please choose JPG or PNG images." : "Please choose a PDF file.";
    const maxSize = activeTool === "OCR PDF" ? 20 * 1024 * 1024 : activeTool === "JPG to PDF" ? 15 * 1024 * 1024 : activeTool === "Word to PDF" ? 25 * 1024 * 1024 : 20 * 1024 * 1024;
    if (file.size > maxSize) return "One of the selected files is too large. Please choose smaller files.";
    if (!file.size) return "One of the selected files is empty.";
  }
  return "";
}
function showFiles(fileList) {
  if (converting) return;
  converterError.hidden = true;
  chosenFiles = [];
  conversionComplete = false;
  readyBlob = null;
  readyFilename = "";
  selectedFile.hidden = true;
  conversionStatus.hidden = true;
  convertButton.hidden = true;
  convertButton.disabled = true;
  const files = [...fileList];
  const problem = validateFiles(files);
  if (problem) {
    converterError.textContent = problem;
    converterError.hidden = false;
    return;
  }

  // A new selection always starts a fresh job and discards any previous result.
  chosenFiles = files;
  conversionComplete = false;
  readyBlob = null;
  readyFilename = "";
  uploadZone.hidden = true;
  convertButton.hidden = true;
  convertButton.disabled = true;
  conversionStatus.hidden = false;
  progressBar.style.width = "4%";
  progressBar.classList.remove("indeterminate");
  document.getElementById("statusMessage").textContent = "File selected. Preparing your conversion…";

  document.getElementById("selectedFileName").textContent = files.length === 1 ? files[0].name : files.length + " files selected";
  const total = files.reduce((sum, file) => sum + file.size, 0);
  document.getElementById("selectedFileSize").textContent = files.length === 1 ? formatBytes(total) : formatBytes(total) + " total";
  selectedFile.querySelector(".selected-file-icon").textContent = {pdf:"PDF", image:"IMG", docx:"DOCX"}[TOOL_CONFIG[activeTool].kind];
  selectedFile.hidden = false;
  if (files.length > 1) renderFileOrder();
  startProcessing();
}

function renderFileOrder() {
  fileOrder.hidden = false;
  fileOrder.replaceChildren();
  chosenFiles.forEach((file, index) => {
    const row = document.createElement("li");
    const label = document.createElement("span");
    label.textContent = (index + 1) + ". " + file.name;
    label.title = file.name;
    row.append(label);
    for (const direction of [-1, 1]) {
      const button = document.createElement("button");
      button.title = direction < 0 ? "Move up" : "Move down";
      button.textContent = direction < 0 ? "↑" : "↓";
      button.setAttribute("aria-label", button.title + " " + file.name);
      const target = index + direction;
      button.disabled = !chosenFiles[target];
      button.onclick = () => {
        if (converting) return;
        [chosenFiles[index], chosenFiles[target]] = [chosenFiles[target], file];
        renderFileOrder();
        fileOrder.children[target].querySelector("button:enabled").focus();
        startProcessing();
      };
      row.append(button);
    }
    fileOrder.append(row);
  });
}
function setProgress(percent, message) {
  progressBar.classList.remove("indeterminate");
  progressBar.style.width = Math.max(4, Math.min(100, percent)) + "%";
  document.getElementById("statusMessage").textContent = message;
}
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
function safeBaseName(filename) {
  return (filename || "document").replace(/\.[^.]+$/, "").replace(/[^a-z0-9-_ ]/gi, "").trim().slice(0, 70) || "document";
}
function getPDFLib() {
  if (!window.PDFLib) throw new Error("The PDF editing library could not load. Refresh the page and try again.");
  return window.PDFLib;
}
async function loadPdfJs(file,{fontInfo=false}={}) {
  const reader = await getPdfJs();
  const task = reader.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    isEvalSupported: false,
    fontExtraProperties:fontInfo,
    isOffscreenCanvasSupported: false,
    disableWorkerRendering: true,
    cMapUrl: PDF_JS_ROOT + "cmaps/",
    cMapPacked: true,
    standardFontDataUrl: PDF_JS_ROOT + "standard_fonts/",
    wasmUrl: PDF_JS_ROOT + "wasm/",
    iccUrl: PDF_JS_ROOT + "iccs/"
  });
  try {
    return await task.promise;
  } catch (error) {
    await task.destroy().catch(() => {});
    throw error;
  }
}
function getResolvedPdfFonts(page, content) {
  const resolved = {};
  try {
    for (const key of Object.keys(content.styles || {})) {
      try {
        const font = page.commonObjs.get(key);
        resolved[key] = {
          name: font?.name || font?.fallbackName || key,
          isBold: font?.isBold === true || font?.bold === true || font?.black === true,
          isItalic: font?.isItalic === true || font?.italic === true
        };
      } catch (_) {
        resolved[key] = { name: key, isBold: false, isItalic: false };
      }
    }
  } catch (_) {}
  return resolved;
}

function inferPdfFont(item, style, fontMeta) {
  const name = String(fontMeta?.name || item.fontName || "");
  const family = String(style?.fontFamily || "").toLowerCase();
  let font = "Arial";
  if (/times|cambria|georgia/i.test(name) || (family.includes("serif") && !family.includes("sans"))) {
    font = "Times New Roman";
  } else if (/courier|consolas|monaco/i.test(name) || family.includes("mono")) {
    font = "Courier New";
  } else if (/symbol/i.test(name)) {
    font = "Symbol";
  } else if (family && !family.includes("sans")) {
    const candidate = family.replace(/[^a-z0-9 ._-]/gi, "").trim();
    if (candidate && candidate.length <= 48) font = candidate;
  }

  const bold = fontMeta?.isBold === true || /bold|black|heavy|semibold|demi|bd\b/i.test(name);
  const italics = fontMeta?.isItalic === true || /italic|oblique|slant|it\b/i.test(name);
  const matrix = item.transform || [0,0,0,0,0,0];
  const size = Math.hypot(matrix[0] || 0, matrix[1] || 0) || Math.abs(matrix[3] || 0) || item.height || 10;
  return { font, bold, italics, size: Math.max(4, Math.min(72, size)) };
}

function medianChannel(values) {
  if (!values.length) return 255;
  values.sort((a,b)=>a-b);
  return values[Math.floor(values.length/2)];
}

function pdfAnnotationColorToWord(rgb) {
  const palette=[
    ["yellow",[255,255,0]],["brightGreen",[0,255,0]],["turquoise",[0,255,255]],
    ["pink",[255,0,255]],["blue",[0,0,255]],["red",[255,0,0]],
    ["darkBlue",[0,0,128]],["teal",[0,128,128]],["green",[0,128,0]],
    ["violet",[128,0,128]],["darkRed",[128,0,0]],["darkYellow",[128,128,0]],
    ["darkGray",[128,128,128]],["lightGray",[192,192,192]]
  ];
  let best="yellow",distance=Infinity;
  for(const [name,color] of palette) {
    const d=Math.pow((rgb[0]||0)-color[0],2)+
      Math.pow((rgb[1]||0)-color[1],2)+
      Math.pow((rgb[2]||0)-color[2],2);
    if(d<distance) {distance=d;best=name;}
  }
  return best;
}

function buildPdfMarkupAnnotationBoxes(annotations,viewport) {
  const boxes=[];
  for(const annotation of annotations||[]) {
    const subtype=String(annotation.subtype||"");
    if(!["Highlight","Underline","StrikeOut","Squiggly"].includes(subtype)) continue;
    const quads=Array.from(annotation.quadPoints||[]);
    const rgb=annotation.color?Array.from(annotation.color):[255,255,0];
    for(let i=0;i+7<quads.length;i+=8) {
      const xs=[],ys=[];
      for(let p=0;p<8;p+=2) {
        const point=transformPdfPoint(viewport.transform,quads[i+p],quads[i+p+1]);
        xs.push(point[0]);ys.push(point[1]);
      }
      boxes.push({
        subtype,
        left:Math.min(...xs),
        right:Math.max(...xs),
        top:Math.min(...ys),
        bottom:Math.max(...ys),
        highlight:subtype==="Highlight"?pdfAnnotationColorToWord(rgb):undefined
      });
    }
  }
  return boxes;
}

function applyPdfMarkupToFont(font,box,annotationBoxes) {
  for(const annotation of annotationBoxes||[]) {
    const overlapWidth=Math.max(0,Math.min(box.right,annotation.right)-Math.max(box.left,annotation.left));
    const overlapHeight=Math.max(0,Math.min(box.bottom,annotation.bottom)-Math.max(box.top,annotation.top));
    const area=Math.max(1,(box.right-box.left)*(box.bottom-box.top));
    if((overlapWidth*overlapHeight)/area<0.08) continue;
    if(annotation.subtype==="Highlight") font.highlight=annotation.highlight||"yellow";
    if(annotation.subtype==="Underline"||annotation.subtype==="Squiggly") font.underline=true;
    if(annotation.subtype==="StrikeOut") font.strike=true;
  }
  return font;
}

function sampleCanvasPixel(data, width, height, x, y) {
  x = Math.max(0,Math.min(width-1,Math.round(x)));
  y = Math.max(0,Math.min(height-1,Math.round(y)));
  const offset = (y*width+x)*4;
  return [data[offset],data[offset+1],data[offset+2],data[offset+3]];
}

function sampleLocalBackground(imageData, rect) {
  const {data,width,height} = imageData;
  const cx = (rect.left+rect.right)/2;
  const cy = (rect.top+rect.bottom)/2;
  // Sample a ring outside the text rectangle so thin table borders and
  // anti-aliased glyph edges do not become the fill color of the cleared area.
  const gap = Math.max(8,Math.min(16,Math.round(Math.min(rect.width,rect.height)*0.22)));
  const samples = [];
  const fractions = [0.08,0.2,0.35,0.5,0.65,0.8,0.92];
  for (const fraction of fractions) {
    samples.push(sampleCanvasPixel(data,width,height,rect.left+(rect.width*fraction),rect.top-gap));
    samples.push(sampleCanvasPixel(data,width,height,rect.left+(rect.width*fraction),rect.bottom+gap));
    samples.push(sampleCanvasPixel(data,width,height,rect.left-gap,rect.top+(rect.height*fraction)));
    samples.push(sampleCanvasPixel(data,width,height,rect.right+gap,rect.top+(rect.height*fraction)));
  }
  const usable = samples.filter(pixel=>pixel[3]>180);
  if (!usable.length) return [255,255,255];
  return [
    medianChannel(usable.map(pixel=>pixel[0])),
    medianChannel(usable.map(pixel=>pixel[1])),
    medianChannel(usable.map(pixel=>pixel[2]))
  ];
}

function sampleTextInk(imageData, rect, background) {
  const {data,width,height} = imageData;
  const values = [[],[],[]];
  const left = Math.max(0,Math.floor(rect.left));
  const right = Math.min(width-1,Math.ceil(rect.right));
  const top = Math.max(0,Math.floor(rect.top));
  const bottom = Math.min(height-1,Math.ceil(rect.bottom));
  const step = Math.max(1,Math.floor(Math.min(rect.width,rect.height)/30));

  for (let y=top;y<=bottom;y+=step) {
    for (let x=left;x<=right;x+=step) {
      const pixel = sampleCanvasPixel(data,width,height,x,y);
      const contrast = Math.max(
        Math.abs(pixel[0]-background[0]),
        Math.abs(pixel[1]-background[1]),
        Math.abs(pixel[2]-background[2])
      );
      if (contrast > 75 && pixel[3] > 180) {
        values[0].push(pixel[0]);
        values[1].push(pixel[1]);
        values[2].push(pixel[2]);
      }
    }
  }

  if (!values[0].length) return "111111";
  return values.map(channel=>medianChannel(channel).toString(16).padStart(2,"0")).join("").toUpperCase();
}

function sampledWordColor(imageData, geometry, renderScale) {
  // Neutral anti-aliased ink should remain black, not grey. Only retain
  // clear saturated color from the actual glyphs; never make text invisible
  // when a dark PDF background cannot be represented in Word.
  const rect={left:geometry.x*renderScale,top:geometry.y*renderScale,
    right:(geometry.x+geometry.width)*renderScale,bottom:(geometry.y+geometry.height)*renderScale};
  rect.width=rect.right-rect.left;rect.height=rect.bottom-rect.top;
  const background=sampleLocalBackground(imageData,rect);
  const ink=sampleTextInk(imageData,rect,background);
  const rgb=[0,2,4].map(i=>parseInt(ink.slice(i,i+2),16));
  return Math.max(...rgb)-Math.min(...rgb)>=38&&Math.min(...rgb)<180&&Math.min(...background)>180?ink:"000000";
}
function buildEditableTextItems(content, resolvedFonts, viewport, renderScale, imageData, excludedItems = new Set(), annotationBoxes = []) {
  const output=[];
  for(const item of content.items||[]) {
    if(!item||excludedItems.has(item)||typeof item.str!=="string"||!item.str.trim())continue;
    const geometry=pdfItemGeometry(item,viewport,content.styles,resolvedFonts);
    if(!geometry.visible)continue;
    const box={left:geometry.x,top:geometry.y,right:geometry.x+geometry.width,bottom:geometry.y+geometry.height};
    applyPdfMarkupToFont(geometry.font,box,annotationBoxes);
    output.push({...geometry,text:item.str,color:sampledWordColor(imageData,geometry,renderScale)});
  }
  return {items:output};
}

function multiplyPdfMatrices(a, b) {
  return [
    a[0]*b[0] + a[2]*b[1],
    a[1]*b[0] + a[3]*b[1],
    a[0]*b[2] + a[2]*b[3],
    a[1]*b[2] + a[3]*b[3],
    a[0]*b[4] + a[2]*b[5] + a[4],
    a[1]*b[4] + a[3]*b[5] + a[5]
  ];
}

function transformPdfPoint(matrix, x, y) {
  return [
    matrix[0]*x + matrix[2]*y + matrix[4],
    matrix[1]*x + matrix[3]*y + matrix[5]
  ];
}

function mergePdfLineSegments(segments, orientation) {
  const sorted = [...segments].sort((a,b) =>
    a.position-b.position || a.start-b.start
  );
  const merged = [];
  for (const segment of sorted) {
    const current = merged[merged.length-1];
    if (
      current &&
      Math.abs(current.position-segment.position) <= 1.35 &&
      segment.start <= current.end + 3.2
    ) {
      current.position = (current.position*current.count+segment.position)/(current.count+1);
      current.count += 1;
      current.start = Math.min(current.start,segment.start);
      current.end = Math.max(current.end,segment.end);
    } else {
      merged.push({
        orientation,
        position:segment.position,
        start:segment.start,
        end:segment.end,
        count:1
      });
    }
  }
  return merged;
}

function detectPdfTableRegions(operatorList, viewport, content, resolvedFonts, layout) {
  const OPS = pdfjsLib.OPS;
  if (!OPS || OPS.constructPath === undefined) return [];

  const horizontalSegments = [];
  const verticalSegments = [];
  const stateStack = [];
  let matrix = viewport.transform.slice();

  for (let i=0;i<operatorList.fnArray.length;i++) {
    const fn = operatorList.fnArray[i];
    const args = operatorList.argsArray[i] || [];

    if (fn === OPS.save) {
      stateStack.push(matrix.slice());
      continue;
    }
    if (fn === OPS.restore) {
      if (stateStack.length) matrix = stateStack.pop();
      continue;
    }
    if (fn === OPS.transform && args && args.length >= 6) {
      matrix = multiplyPdfMatrices(matrix,args);
      continue;
    }
    if (fn !== OPS.constructPath || typeof args[0] !== "number") continue;
    // PDF.js 6.5 packs its DrawOPS and coordinates into a single float buffer.
    // Only painted outlines provide table rules; ignore unpainted clip paths.
    if (args[0] === OPS.endPath) continue;
    const path = args[1]?.[0];
    if (!ArrayBuffer.isView(path)) continue;
    let currentPoint = null;
    let subpathStart = null;

    const addSegment = (p1,p2) => {
      const a=transformPdfPoint(matrix,p1[0],p1[1]);
      const b=transformPdfPoint(matrix,p2[0],p2[1]);
      if(Math.abs(a[1]-b[1])<=1.5 && Math.abs(a[0]-b[0])>=10) {
        const x0=Math.min(a[0],b[0]), x1=Math.max(a[0],b[0]);
        const y=(a[1]+b[1])/2;
        horizontalSegments.push({position:y,start:x0,end:x1});
      } else if(Math.abs(a[0]-b[0])<=1.5 && Math.abs(a[1]-b[1])>=7.5) {
        const y0=Math.min(a[1],b[1]), y1=Math.max(a[1],b[1]);
        verticalSegments.push({
          position:(a[0]+b[0])/2,
          start:y0,
          end:y1
        });
      }
    };

    const draw = { move:0, line:1, cubic:2, quadratic:3, close:4 };
    for (let cursor=0; cursor<path.length;) {
      const op = path[cursor++];
      if (op===draw.move || op===draw.line) {
        const next=[path[cursor++],path[cursor++]];
        if (!next.every(Number.isFinite)) break;
        if (op===draw.move) subpathStart=next;
        else if (currentPoint) addSegment(currentPoint,next);
        currentPoint=next;
      } else if (op===draw.close) {
        if (currentPoint && subpathStart) addSegment(currentPoint,subpathStart);
        currentPoint=subpathStart;
      } else if (op===draw.cubic || op===draw.quadratic) {
        cursor+=op===draw.cubic?6:4;
        currentPoint=cursor<=path.length?[path[cursor-2],path[cursor-1]]:null;
      } else break;
    }
  }

  const allHorizontal=mergePdfLineSegments(horizontalSegments,"h");
  const horizontal=allHorizontal.filter(line=>line.end-line.start>=65);
  const vertical=mergePdfLineSegments(verticalSegments,"v");
  if (allHorizontal.length<2||vertical.length<3)return [];

  // A PDF may draw two adjacent tables with one shared/continuous vertical
  // rule. Connected-component detection merges those tables incorrectly.
  // Instead, compare the vertical-column signature at each horizontal rule.
  const horizontalGroups=[];
  for(const line of horizontal) {
    let group=horizontalGroups.find(candidate =>
      Math.abs(candidate.start-line.start)<=3 &&
      Math.abs(candidate.end-line.end)<=3
    );
    if(!group) {
      group={start:line.start,end:line.end,lines:[]};
      horizontalGroups.push(group);
    }
    group.lines.push(line);
  }

  const candidates=[];
  for(const group of horizontalGroups) {
    group.lines.sort((a,b)=>a.position-b.position);
    const lineData=group.lines.map(line=>{
      const xs=vertical
        .filter(v =>
          v.position>=group.start-2 &&
          v.position<=group.end+2 &&
          v.start<=line.position+1.5 &&
          v.end>=line.position-1.5
        )
        .map(v=>v.position)
        .sort((a,b)=>a-b);
      return {line,xs};
    });

    const clusters=[];
    for(const entry of lineData) {
      const current=clusters[clusters.length-1];
      let similarity=0;
      if(current) {
        const previous=current.entries[current.entries.length-1].xs;
        const a=new Set(previous.map(x=>Math.round(x*2)/2));
        const b=new Set(entry.xs.map(x=>Math.round(x*2)/2));
        let intersection=0;
        for(const value of a) if(b.has(value)) intersection++;
        similarity=intersection/Math.max(1,a.size+b.size-intersection);
      }

      if(
        !current ||
        similarity<0.58 ||
        entry.line.position-current.entries[current.entries.length-1].line.position>48
      ) {
        clusters.push({entries:[entry]});
      } else {
        current.entries.push(entry);
      }
    }

    for(const cluster of clusters) {
      if(cluster.entries.length<2) continue;
      const ys=cluster.entries.map(entry=>entry.line.position).sort((a,b)=>a-b);
      const y0=ys[0], y1=ys[ys.length-1];
      if(y1-y0<15) continue;

      const relevantVerticals=vertical.filter(v=>{
        const overlap=Math.max(0,Math.min(v.end,y1)-Math.max(v.start,y0));
        return (
          v.position>=group.start-2 &&
          v.position<=group.end+2 &&
          overlap/Math.max(1,y1-y0)>=0.62
        );
      });

      const xs=[];
      for(const v of relevantVerticals) {
        if(!xs.some(x=>Math.abs(x-v.position)<1.5)) xs.push(v.position);
      }
      xs.sort((a,b)=>a-b);
      if(xs.length<3 || ys.length<2 || xs[xs.length-1]-xs[0]<65) continue;

      candidates.push({
        x0:xs[0],
        x1:xs[xs.length-1],
        y0,
        y1,
        columns:xs,
        rows:ys
      });
    }
  }

  candidates.sort((a,b)=>(a.y0-b.y0)||(a.x0-b.x0));
  const regions=[];
  for(const candidate of candidates) {
    const duplicate=regions.some(region =>
      Math.abs(region.x0-candidate.x0)<2 &&
      Math.abs(region.x1-candidate.x1)<2 &&
      Math.abs(region.y0-candidate.y0)<2 &&
      Math.abs(region.y1-candidate.y1)<2
    );
    if(!duplicate) regions.push(candidate);
  }
  const tableCues = [
    "description","qty","quantity","rate","amount","total","hsn","sac",
    "uom","discount","part","labour","cgst","sgst","value","item","number"
  ];
  const legacy=regions.filter(region => {
    const text=(content?.items||[])
      .filter(item=>item && typeof item.str==="string" && item.str.trim())
      .filter(item=>{
        const g=pdfItemGeometry(item,viewport,content.styles,resolvedFonts);
        const x=g.centerX;
        const y=g.centerY;
        return x>=region.x0-4 && x<=region.x1+4 &&
          y>=region.y0-4 && y<=region.y1+4;
      })
      .map(item=>item.str.toLowerCase())
      .join(" ");
    const score=tableCues.filter(cue=>new RegExp("\\b"+cue+"\\b","i").test(text)).length;
    const isDetailedInvoiceTable=region.columns.length>=7 && score>=4;
    const isTotalsTable=region.columns.length===3 &&
      /\bround\s+off\b/i.test(text) &&
      /\bgrand\s+total\b/i.test(text);

    if(isDetailedInvoiceTable) {
      region.kind=/\bpart\s+number\b|\bhsn\b/i.test(text)
        ? "parts"
        : /\bsac\s+code\b/i.test(text)
          ? "labour"
          : "details";
      return true;
    }
    const isAmountWordsTable=region.columns.length===3 &&
      /\bamount\s+in\s+words\b/i.test(text);
    if(isTotalsTable) {
      region.kind="totals";
      return true;
    }
    if(isAmountWordsTable) {
      region.kind="amountWords";
      return true;
    }
    return false;
  });
  const geometries=(content.items||[]).filter(x=>x?.str?.trim()).map(item=>({...pdfItemGeometry(item,viewport,content.styles,resolvedFonts),text:item.str})).filter(g=>g.visible);
  // Use all painted horizontal segments (including partial row boundaries) for
  // arbitrary ruled tables. Retain the historical invoice-specific parser for
  // its well-tested forms, then handle other grids independently.
  const generic=layout.detectRuledTables(allHorizontal,vertical,geometries,legacy);
  return [...legacy,...generic].sort((a,b)=>a.y0-b.y0||a.x0-b.x0);
}

function pdfItemGeometry(item, viewport, styles, resolvedFonts) {
  const raw=item.transform||[0,0,0,0,0,0];
  const matrix=multiplyPdfMatrices(viewport.transform,raw);
  const style=styles?.[item.fontName]||{};
  const font=inferPdfFont({...item,transform:matrix},style,resolvedFonts[item.fontName]);
  const scale=Math.hypot(viewport.transform[0],viewport.transform[1])||1;
  const ascent=Math.max(.55,Math.min(1.1,Math.abs(style.ascent??.82)));
  const descent=Math.max(.08,Math.min(.45,Math.abs(style.descent??.22)));
  const width=(Number.isFinite(item.width)&&item.width>0?item.width*scale:font.size*String(item.str||"").length*.28);
  const xlen=Math.hypot(matrix[0],matrix[1])||1,ylen=Math.hypot(matrix[2],matrix[3])||1;
  const along=[matrix[0]/xlen,matrix[1]/xlen],up=[matrix[2]/ylen,matrix[3]/ylen];
  const corners=[];
  for(const x of [0,width])for(const y of [-font.size*descent,font.size*ascent])
    corners.push([matrix[4]+along[0]*x+up[0]*y,matrix[5]+along[1]*x+up[1]*y]);
  const xs=corners.map(p=>p[0]),ys=corners.map(p=>p[1]);
  const l=Math.min(...xs),r=Math.max(...xs),t=Math.min(...ys),b=Math.max(...ys);
  const left=Math.max(0,l),right=Math.min(viewport.width,r),top=Math.max(0,t),bottom=Math.min(viewport.height,b);
  const visible=right>left+.1&&bottom>top+.1;
  return {x:left,y:top,width:Math.max(1,right-left),height:Math.max(1,bottom-top),
    centerX:(left+right)/2,centerY:(top+bottom)/2,font,visible,
    horizontal:Math.abs(along[1])<.12&&along[0]>.9};
}

function findPdfTableCellIndex(value, boundaries) {
  for(let i=0;i<boundaries.length-1;i++) {
    if(value>=boundaries[i]-0.8 && value<boundaries[i+1]-0.2) return i;
  }
  if(value>=boundaries[boundaries.length-1]-0.2) return boundaries.length-2;
  return -1;
}

function splitPdfTableTextAcrossColumns(item, geometry, region) {
  const first=findPdfTableCellIndex(geometry.x+0.2,region.columns);
  const last=findPdfTableCellIndex(geometry.x+geometry.width-0.2,region.columns);
  if(first<0 || last<=first) {
    return [{text:String(item.str||""),geometry}];
  }

  const font=geometry.font;
  const measureCanvas=document.createElement("canvas");
  const measureContext=measureCanvas.getContext("2d");
  let parts=[];
  if(measureContext) {
    measureContext.font=(font.bold?"bold ":"")+(font.italics?"italic ":"")+
      Math.max(4,font.size)+"px "+font.font;
    const matcher=/\S+\s*/g;
    let match;
    while((match=matcher.exec(String(item.str||"")))!==null) {
      parts.push({text:match[0],width:measureContext.measureText(match[0]).width});
    }
  }
  if(parts.length<2) {
    parts=String(item.str||"").split(/(\s+)/).filter(Boolean).map(text=>({
      text,
      width:Math.max(1,text.length)
    }));
  }

  const total=parts.reduce((sum,part)=>sum+part.width,0)||1;
  const scale=geometry.width/total;
  let cursor=geometry.x;
  const groups=[];
  for(const part of parts) {
    const width=Math.max(0.2,part.width*scale);
    const col=findPdfTableCellIndex(cursor+width/2,region.columns);
    const current=groups[groups.length-1];
    if(current && current.col===col) {
      current.text+=part.text;
      current.width+=width;
    } else {
      groups.push({col,text:part.text,x:cursor,width});
    }
    cursor+=width;
  }

  const usable=groups.filter(group=>group.col>=0);
  if(usable.length<2) return [{text:String(item.str||""),geometry}];
  return usable.map(group=>({
    text:group.text,
    geometry:{
      ...geometry,
      x:group.x,
      width:group.width,
      centerX:group.x+group.width/2
    }
  }));
}

function borderlessCellBorders(){return Object.fromEntries(["top","bottom","left","right"].map(k=>[k,{style:"nil",size:0,color:"FFFFFF"}]))}

function buildPdfTableBlocks(regions, content, resolvedFonts, viewport, renderScale, imageData, annotationBoxes = [], layout) {
  const excludedItems=new Set();
  const tables=[];

  for(const region of regions) {
    const rowCount=region.rows.length-1;
    const colCount=region.columns.length-1;
    if(rowCount<1 || colCount<2) continue;

    const cells=Array.from({length:rowCount},()=>Array.from({length:colCount},()=>[]));
    for(const item of content.items||[]) {
      if(!item || excludedItems.has(item) || typeof item.str!=="string" || !item.str.trim()) continue;
      const geometry=pdfItemGeometry(item,viewport,content.styles,resolvedFonts);
      if(!geometry.visible||!geometry.horizontal)continue;
      if(
        geometry.centerX<region.x0-1.5 ||
        geometry.centerX>region.x1+1.5 ||
        geometry.centerY<region.y0-1.5 ||
        geometry.centerY>region.y1+1.5
      ) continue;

      const row=findPdfTableCellIndex(geometry.centerY,region.rows);
      if(row<0) continue;

      // Keep text intact when the original PDF has a merged cell across columns.
      const span=layout.locateCell(region,geometry);
      const chunks=span&&span.colSpan>1&&geometry.x>=region.columns[span.c]-1&&geometry.x+geometry.width<=region.columns[span.c+span.colSpan]+1
        ? [{text:item.str,geometry}]:splitPdfTableTextAcrossColumns(item,geometry,region);
      const assignments=chunks.map(chunk=>({chunk,cell:layout.locateCell(region,chunk.geometry)}));
      if(assignments.some(entry=>!entry.cell))continue;
      let assigned=false;
      for(const {chunk,cell} of assignments) {
        const col=cell.c;
        const annotationBox={
          left:chunk.geometry.x,
          top:chunk.geometry.y,
          right:chunk.geometry.x+chunk.geometry.width,
          bottom:chunk.geometry.y+chunk.geometry.height
        };
        applyPdfMarkupToFont(chunk.geometry.font,annotationBox,annotationBoxes);
        cells[cell.r][col].push({
          item:{...item,str:chunk.text},
          geometry:chunk.geometry,
          color:sampledWordColor(imageData,chunk.geometry,renderScale)
        });
        assigned=true;
      }
      if(assigned) excludedItems.add(item);
    }

    const rows=[];
    for(let r=0;r<rowCount;r++) {
      const docxCells=[];
      for(let c=0;c<colCount;c++) {
        const cell=region.cells?.[r]?.[c]||{r,c,colSpan:1,rowSpan:1};
        // docx 8.5's Table constructor inserts continuation cells for rowSpan.
        if(cell.r!==r||cell.c!==c)continue;
        const entries=cells[r][c].sort((a,b)=>
          a.geometry.centerY-b.geometry.centerY || a.geometry.x-b.geometry.x
        );
        const lineGroups=[];
        for(const entry of entries) {
          let line=lineGroups[lineGroups.length-1];
          const tolerance=Math.max(1.4,Math.min(2.6,entry.geometry.font.size*0.22));
          if(!line || Math.abs(line.centerY-entry.geometry.centerY)>tolerance) {
            line={centerY:entry.geometry.centerY,entries:[]};
            lineGroups.push(line);
          }
          line.entries.push(entry);
          line.centerY=line.entries.reduce((sum,value)=>sum+value.geometry.centerY,0)/line.entries.length;
        }

        const paragraphs=[];
        for(const line of lineGroups) {
          line.entries.sort((a,b)=>a.geometry.x-b.geometry.x);
          const runs=[];
          let previousRight=null;
          let referenceSize=8;
          for(const entry of line.entries) {
            const text=String(entry.item.str||"");
            if(!text) continue;
            if(
              previousRight!==null &&
              entry.geometry.x-previousRight>Math.max(1.8,entry.geometry.font.size*0.18) &&
              !text.startsWith(" ")
            ) {
              runs.push(new docx.TextRun({text:" "}));
            }
            runs.push(new docx.TextRun({
              text,
              font:entry.geometry.font.font,
              size:Math.max(8,Math.round(entry.geometry.font.size*2)),
              bold:entry.geometry.font.bold,
              italics:entry.geometry.font.italics,
              underline:entry.geometry.font.underline?{type:"single"}:undefined,
              strike:entry.geometry.font.strike||undefined,
              highlight:entry.geometry.font.highlight,
              color:entry.color||"000000"
            }));
            previousRight=Math.max(previousRight??0,entry.geometry.x+entry.geometry.width);
            referenceSize=Math.max(referenceSize,entry.geometry.font.size);
          }
          if(runs.length) {
            const paragraphAlignment =
              region.kind==="borderless" ? "left"
                : region.kind==="generic"
                ? layout.cellAlignment(line.entries,region.columns[c],region.columns[c+cell.colSpan])
                : region.kind==="totals"
                ? (c===0 ? (docx.AlignmentType?.LEFT || "left") : (docx.AlignmentType?.RIGHT || "right"))
                : region.kind==="amountWords"
                  ? (docx.AlignmentType?.LEFT || "left")
                  : (r===0 || c!==2 ? (docx.AlignmentType?.CENTER || "center") : (docx.AlignmentType?.LEFT || "left"));
            const isGeneral=["generic","borderless"].includes(region.kind);
            const leftIndent=isGeneral&&paragraphAlignment==="left"
              ? Math.max(0,Math.round((Math.min(...line.entries.map(e=>e.geometry.x))-region.columns[c])*20)-26):0;
            paragraphs.push(new docx.Paragraph({
              alignment:paragraphAlignment,
              indent:leftIndent?{left:leftIndent}:undefined,
              spacing:{before:0,after:0,line:Math.max(100,Math.round(referenceSize*23)),lineRule:"exact"},
              children:runs
            }));
          }
        }
        if(!paragraphs.length) paragraphs.push(new docx.Paragraph({text:""}));

        const cellWidth=Math.max(120,Math.round((region.columns[c+cell.colSpan]-region.columns[c])*20));
        docxCells.push(new docx.TableCell({
          width:{size:cellWidth,type:"dxa"},
          columnSpan:cell.colSpan>1?cell.colSpan:undefined,
          rowSpan:cell.rowSpan>1?cell.rowSpan:undefined,
          margins:{top:18,bottom:18,left:26,right:26},
          verticalAlign:"center",
          borders:region.kind==="borderless"?borderlessCellBorders():{
            top:{style:"single",size:4,color:"9A9A9A"},
            bottom:{style:"single",size:4,color:"9A9A9A"},
            left:{style:"single",size:4,color:"9A9A9A"},
            right:{style:"single",size:4,color:"9A9A9A"}
          },
          children:paragraphs
        }));
      }

      if(region.kind==="totals" && region.x0>20) {
        docxCells.unshift(new docx.TableCell({
          width:{size:Math.round(region.x0*20),type:"dxa"},
          margins:{top:0,bottom:0,left:0,right:0},
          borders:{
            top:{style:"nil",size:0,color:"FFFFFF"},
            bottom:{style:"nil",size:0,color:"FFFFFF"},
            left:{style:"nil",size:0,color:"FFFFFF"},
            right:{style:"nil",size:0,color:"FFFFFF"}
          },
          children:[new docx.Paragraph({children:[new docx.TextRun({text:""})]})]
        }));
      }

      const rowHeight=Math.max(100,Math.round((region.rows[r+1]-region.rows[r])*20));
      rows.push(new docx.TableRow({
        height:{value:rowHeight,rule:"atLeast"},
        tableHeader:r===0&&!["generic","borderless"].includes(region.kind),
        cantSplit:true,
        children:docxCells
      }));
    }

    let columnWidths=region.columns.slice(0,-1).map((x,index)=>
      Math.max(120,Math.round((region.columns[index+1]-x)*20))
    );
    if(region.kind==="totals" && region.x0>20) {
      columnWidths=[Math.round(region.x0*20),...columnWidths];
    }
    const tableWidth=columnWidths.reduce((sum,value)=>sum+value,0);
    const table=new docx.Table({
      rows,
      width:{size:tableWidth,type:"dxa"},
      columnWidths,
      layout:"fixed",
      alignment:"left",
      margins:{top:18,bottom:18,left:26,right:26},
      borders:region.kind==="borderless"?{...borderlessCellBorders(),insideHorizontal:{style:"nil",size:0},insideVertical:{style:"nil",size:0}}:{
        top:{style:"single",size:4,color:"8C8C8C"},
        bottom:{style:"single",size:4,color:"8C8C8C"},
        left:{style:"single",size:4,color:"8C8C8C"},
        right:{style:"single",size:4,color:"8C8C8C"},
        insideHorizontal:{style:"single",size:4,color:"A6A6A6"},
        insideVertical:{style:"single",size:4,color:"A6A6A6"}
      },
      indent:{size:region.kind==="totals" ? 0 : Math.round(region.x0*20),type:"dxa"}
    });
    tables.push({region,table,text:cells.flat(2).map(entry=>entry.item.str).join(" ").toLowerCase()});
  }

  return {tables,excludedItems};
}

async function getPdfObjectAsync(store, objectId) {
  if(!store || !objectId) return null;
  return await new Promise(resolve=>{
    let settled=false;
    const finish=value=>{
      if(settled) return;
      settled=true;
      resolve(value||null);
    };
    try {
      const value=store.get(objectId,finish);
      if(value!==undefined && value!==null) finish(value);
    } catch (_) {
      try {
        const value=store.get(objectId);
        finish(value);
      } catch (_) {
        finish(null);
      }
    }
  });
}

async function pdfImageObjectToPng(imageObject) {
  if(!imageObject) return null;
  const width=Number(imageObject.width);
  const height=Number(imageObject.height);
  if(!Number.isFinite(width)||!Number.isFinite(height)||width<1||height<1||width*height>16000000) return null;

  const canvas=document.createElement("canvas");
  canvas.width=Math.floor(width);
  canvas.height=Math.floor(height);
  const context=canvas.getContext("2d",{alpha:true});
  if(!context) return null;

  let decoded=false;
  const bitmap=imageObject.bitmap || imageObject.canvas || imageObject.image;
  if(bitmap && typeof context.drawImage==="function") {
    try {
      context.drawImage(bitmap,0,0,width,height);
      decoded=true;
    } catch (_) {}
  }

  // Some PDF.js builds expose an ImageBitmap/canvas directly as the object.
  if(!decoded) {
    try {
      context.drawImage(imageObject,0,0,width,height);
      decoded=true;
    } catch (_) {}
  }

  if(!decoded && imageObject.data) {
    const raw=imageObject.data instanceof Uint8Array || imageObject.data instanceof Uint8ClampedArray
      ? imageObject.data
      : null;
    if(raw) {
      const pixelCount=width*height;
      let rgba=null;
      if(raw.length===pixelCount*4) {
        rgba=new Uint8ClampedArray(raw);
      } else if(raw.length===pixelCount*3) {
        rgba=new Uint8ClampedArray(pixelCount*4);
        for(let i=0,j=0;i<raw.length;i+=3,j+=4) {
          rgba[j]=raw[i]; rgba[j+1]=raw[i+1]; rgba[j+2]=raw[i+2]; rgba[j+3]=255;
        }
      } else if(raw.length===pixelCount) {
        rgba=new Uint8ClampedArray(pixelCount*4);
        for(let i=0,j=0;i<raw.length;i++,j+=4) {
          rgba[j]=raw[i]; rgba[j+1]=raw[i]; rgba[j+2]=raw[i]; rgba[j+3]=255;
        }
      } else if(raw.length===Math.ceil(width/8)*height) {
        const rowBytes=Math.ceil(width/8);
        rgba=new Uint8ClampedArray(pixelCount*4);
        for(let y=0;y<height;y++) {
          for(let x=0;x<width;x++) {
            const bit=(raw[y*rowBytes+Math.floor(x/8)]>>(7-(x%8)))&1;
            const value=bit?255:0;
            const j=(y*width+x)*4;
            rgba[j]=value; rgba[j+1]=value; rgba[j+2]=value; rgba[j+3]=255;
          }
        }
      }
      if(rgba) {
        context.putImageData(new ImageData(rgba,Math.floor(width),Math.floor(height)),0,0);
        decoded=true;
      }
    }
  }

  if(!decoded) {
    canvas.width=1;
    canvas.height=1;
    return null;
  }

  const png=await new Promise(resolve=>canvas.toBlob(resolve,"image/png"));
  canvas.width=1;
  canvas.height=1;
  if(!png) return null;
  return new Uint8Array(await png.arrayBuffer());
}

async function extractPdfImageBlocks(page, operatorList, viewport) {
  const OPS=pdfjsLib.OPS;
  if(!OPS) return [];
  const stack=[];
  let matrix=viewport.transform.slice();
  const paints=[];

  for(let i=0;i<operatorList.fnArray.length;i++) {
    const fn=operatorList.fnArray[i];
    const args=operatorList.argsArray[i]||[];
    if(fn===OPS.save) { stack.push(matrix.slice()); continue; }
    if(fn===OPS.restore) { if(stack.length) matrix=stack.pop(); continue; }
    if(fn===OPS.transform && args.length>=6) {
      matrix=multiplyPdfMatrices(matrix,args);
      continue;
    }

    const isImage=fn===OPS.paintImageXObject ||
      fn===OPS.paintJpegXObject ||
      fn===OPS.paintInlineImageXObject;
    if(!isImage) continue;

    const objectId=args[0];
    const object=objectId && typeof objectId==="string"
      ? await getPdfObjectAsync(page.objs,objectId) || await getPdfObjectAsync(page.commonObjs,objectId)
      : objectId;
    if(!object) continue;

    const p1=transformPdfPoint(matrix,0,0);
    const p2=transformPdfPoint(matrix,1,0);
    const p3=transformPdfPoint(matrix,1,1);
    const p4=transformPdfPoint(matrix,0,1);
    const xs=[p1[0],p2[0],p3[0],p4[0]];
    const ys=[p1[1],p2[1],p3[1],p4[1]];
    const x0=Math.min(...xs),x1=Math.max(...xs);
    const y0=Math.min(...ys),y1=Math.max(...ys);
    if(x1-x0<2 || y1-y0<2) continue;

    // PDF.js images are painted in a unit square under the current transform.
    // Rotated/sheared images are skipped rather than placed incorrectly.
    const axisAligned=Math.abs(matrix[1])<0.8 && Math.abs(matrix[2])<0.8;
    if(!axisAligned) continue;

    const bytes=await pdfImageObjectToPng(object);
    if(!bytes || bytes.length<40) continue;
    paints.push({
      bytes,
      x:x0,
      y:y0,
      width:x1-x0,
      height:y1-y0
    });
  }
  return paints;
}

async function makePdfPageBackground(page, content, unitViewport, renderScale, layout) {
  const viewport = page.getViewport({scale:renderScale});
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const context = canvas.getContext("2d",{alpha:false,willReadFrequently:true});
  if (!context) throw new Error("Your browser could not create a canvas for the PDF page.");

  context.fillStyle = "#FFFFFF";
  context.fillRect(0,0,canvas.width,canvas.height);
  await page.render({canvasContext:context,viewport}).promise;

  const originalPixels = context.getImageData(0,0,canvas.width,canvas.height);
  const resolvedFonts = getResolvedPdfFonts(page,content);
  const operatorList=await page.getOperatorList();
  let annotations=[];
  try { annotations=await page.getAnnotations({intent:"display"}); } catch (_) {}
  const annotationBoxes=buildPdfMarkupAnnotationBoxes(annotations,unitViewport);
  const tableRegions=detectPdfTableRegions(operatorList,unitViewport,content,resolvedFonts,layout);
  const geometries=(content.items||[]).filter(item=>item?.str?.trim()).map(item=>({...pdfItemGeometry(item,unitViewport,content.styles,resolvedFonts),text:item.str})).filter(g=>g.visible);
  tableRegions.push(...layout.detectBorderlessTables(geometries,tableRegions,unitViewport.width));
  tableRegions.sort((a,b)=>a.y0-b.y0||a.x0-b.x0);
  const tableBlocks=buildPdfTableBlocks(
    tableRegions,content,resolvedFonts,unitViewport,renderScale,originalPixels,annotationBoxes,layout
  );
  const built=buildEditableTextItems(
    content,resolvedFonts,unitViewport,renderScale,originalPixels,
    tableBlocks.excludedItems,annotationBoxes
  );
  const images=await extractPdfImageBlocks(page,operatorList,unitViewport);

  // The rendered canvas is used only for text colour sampling. It is never
  // embedded as a page-sized picture in Word.
  canvas.width=1;
  canvas.height=1;
  return {built,tables:tableBlocks.tables,images,textCount:geometries.length};
}


function groupEditableItemsIntoLines(items) {
  const ordered=[...items].sort((a,b)=>
    (a.y+a.height/2)-(b.y+b.height/2) || a.x-b.x
  );
  const lines=[];
  for(const item of ordered) {
    const center=item.y+item.height/2;
    let line=null;
    for(let i=lines.length-1;i>=Math.max(0,lines.length-4);i--) {
      const candidate=lines[i];
      const tolerance=Math.max(1.5,Math.min(candidate.fontSize,item.font.size)*0.24);
      if(Math.abs(candidate.center-center)<=tolerance) {
        line=candidate;
        break;
      }
    }
    if(!line) {
      line={top:item.y,bottom:item.y+item.height,center,fontSize:item.font.size,items:[]};
      lines.push(line);
    }
    line.items.push(item);
    line.top=Math.min(line.top,item.y);
    line.bottom=Math.max(line.bottom,item.y+item.height);
    line.fontSize=Math.max(line.fontSize,item.font.size);
    line.center=line.items.reduce((sum,value)=>sum+value.y+value.height/2,0)/line.items.length;
  }
  return lines.sort((a,b)=>a.top-b.top);
}

function makeFlowTextParagraph(line,{modern=false,gap=0}={}) {
  const items=[...line.items].sort((a,b)=>a.x-b.x);
  if(!items.length) return null;

  const runs=[];
  const tabStops=[];
  let previousRight=null;

  for(const item of items) {
    if(previousRight===null && item.x>=2 && !modern) {
      runs.push(new docx.TextRun({children:[new docx.Tab()]}));
      tabStops.push({
        type:docx.TabStopType?.LEFT || "left",
        position:Math.max(120,Math.round(item.x*20))
      });
    } else if(previousRight!==null) {
      const gap=item.x-previousRight;
      if(gap>Math.max(8,item.font.size*0.7)) {
        runs.push(new docx.TextRun({children:[new docx.Tab()]}));
        tabStops.push({
          type:docx.TabStopType?.LEFT || "left",
          position:Math.max(0,Math.round(item.x*20))
        });
      } else if(gap>Math.max(1.5,item.font.size*0.12)) {
        runs.push(new docx.TextRun({text:" "}));
      }
    }

    runs.push(new docx.TextRun({
      text:item.text,
      font:item.font.font,
      size:Math.max(8,Math.round(item.font.size*2)),
      bold:item.font.bold,
      italics:item.font.italics,
      underline:item.font.underline?{type:"single"}:undefined,
      strike:item.font.strike||undefined,
      highlight:item.font.highlight,
      color:item.color||"000000"
    }));
    previousRight=Math.max(previousRight??0,item.x+item.width);
  }

  const uniqueTabs=[];
  for(const tab of tabStops.sort((a,b)=>a.position-b.position)) {
    if(!uniqueTabs.some(existing=>Math.abs(existing.position-tab.position)<40)) {
      uniqueTabs.push(tab);
    }
  }

  return new docx.Paragraph({
    tabStops:uniqueTabs,
    indent:modern?{left:Math.max(0,Math.round(items[0].x*20))}:undefined,
    spacing:{
      before:modern?Math.max(0,Math.round(gap*.84*20)):0,
      after:0,
      line:Math.max(100,Math.round(line.fontSize*21)),
      lineRule:"atLeast"
    },
    children:runs
  });
}

function makeVerticalSpacer(points) {
  // Compact the gaps slightly to absorb Word's line/table layout overhead
  // while keeping the page's overall reading order and two-page structure.
  const twips=Math.max(0,Math.round(points*0.84*20));
  if(twips<8) return null;
  return new docx.Paragraph({
    spacing:{before:twips,after:0,line:20,lineRule:"exact"},
    children:[new docx.TextRun({text:" ",size:2,color:"FFFFFF"})]
  });
}

async function pdfToWordEditable(file) {
  if (!window.docx) throw new Error("The Word generator could not load. Refresh the page and try again.");
  const layout=await import("./pdf-layout.mjs?v=1");
  const pdf = await loadPdfJs(file,{fontInfo:true});
  if (pdf.numPages > 20) {
    await pdf.loadingTask.destroy();
    throw new Error("PDF-to-Word conversion is limited to 20 pages. Split the PDF into smaller files and convert each part.");
  }

  const sections = [];
  let totalTextItems = 0;
  let totalNativeTables = 0;
  let textlessPages=0;

  try {
    for(let pageNo=1;pageNo<=pdf.numPages;pageNo++) {
      setProgress(4+(pageNo-1)/pdf.numPages*85,"Rebuilding editable content on page "+pageNo+" of "+pdf.numPages+"…");
      const page=await pdf.getPage(pageNo);
      const viewport=page.getViewport({scale:1});
      const pageWidth=viewport.width;
      const pageHeight=viewport.height;
      const content=await page.getTextContent();

      const renderScale=Math.min(2.0,2200/Math.max(pageWidth,pageHeight));
      const background=await makePdfPageBackground(page,content,viewport,renderScale,layout);

      const editableTables=background.tables||[];
      const pageText=(content.items||[])
        .map(item=>String(item?.str||"").toLowerCase())
        .join(" ");
      const strongTableCues=[
        "part number","hsn","sac code","uom","qty","cgst","sgst"
      ].filter(cue=>pageText.includes(cue)).length;
      const hasTableStructureCue=
        strongTableCues>=3 &&
        ["description","total value","taxable amount","discount","rate"].some(cue=>pageText.includes(cue));
      const expectsPartsTable=pageText.includes("part number") && pageText.includes("hsn");
      const expectsLabourTable=pageText.includes("labour") && pageText.includes("sac code");
      const expectsTotalsTable=pageText.includes("round off") && pageText.includes("grand total");
      const expectsAmountWordsTable=pageText.includes("amount in words");
      const hasPartsTable=editableTables.some(entry=>entry.region.kind==="parts"||/part\s+number/.test(entry.text)&&/\bhsn\b/.test(entry.text));
      const hasLabourTable=editableTables.some(entry=>entry.region.kind==="labour"||/\bsac\s+code\b/.test(entry.text));
      const hasTotalsTable=editableTables.some(entry=>entry.region.kind==="totals"||/round\s+off/.test(entry.text)&&/grand\s+total/.test(entry.text));
      const hasAmountWordsTable=editableTables.some(entry=>entry.region.kind==="amountWords"||/amount\s+in\s+words/.test(entry.text));
      if(hasTableStructureCue&&(
        !editableTables.length||
        (expectsPartsTable&&!hasPartsTable)||
        (expectsLabourTable&&!hasLabourTable)||
        (expectsTotalsTable&&!hasTotalsTable)||
        (expectsAmountWordsTable&&!hasAmountWordsTable)
      )) {
        throw new Error("This PDF contains structured invoice tables, but one or more tables could not be confidently rebuilt. The conversion stopped rather than returning an incomplete document.");
      }

      totalNativeTables+=editableTables.length;
      totalTextItems+=background.textCount;
      if(!background.textCount)textlessPages++;

      const lines=groupEditableItemsIntoLines(background.built.items)
        .filter(line => !(line.top>=pageHeight-38&&/^\s*page\s+\d+\s+of\s+\d+\s*$/i.test(line.items.map(item=>item.text).join(" "))));
      const blocks=[
        ...lines.map(line=>({type:"line",top:line.top,bottom:line.bottom,line})),
        ...editableTables.map(entry=>({
          type:"table",
          kind:entry.region.kind,
          top:entry.region.y0,
          bottom:entry.region.y1,
          table:entry.table
        }))
      ].sort((a,b)=>a.top-b.top);

      const bodyChildren=[];
      let flowCursor=0;
      const modernFlow=!editableTables.some(entry=>!["generic","borderless"].includes(entry.region.kind));
      for(const block of blocks) {
        const rawGap=Math.max(0,block.top-flowCursor);
        const spacer=modernFlow&&block.type==="line"?null:makeVerticalSpacer(block.kind==="amountWords" ? Math.min(rawGap,3) : rawGap);
        if(spacer) bodyChildren.push(spacer);

        if(block.type==="line") {
          const paragraph=makeFlowTextParagraph(block.line,{modern:modernFlow,gap:rawGap});
          if(paragraph) bodyChildren.push(paragraph);
          flowCursor=Math.max(flowCursor,block.bottom);
        } else {
          bodyChildren.push(block.table);
          flowCursor=Math.max(flowCursor,block.bottom);
        }
      }

      const imageParagraphs=[];
      for(const image of background.images||[]) {
        const imageRun=new docx.ImageRun({
          type:"png",
          data:image.bytes,
          transformation:{
            width:Math.max(1,image.width*4/3),
            height:Math.max(1,image.height*4/3)
          },
          floating:{
            horizontalPosition:{relative:"page",offset:Math.round(image.x*12700)},
            verticalPosition:{relative:"page",offset:Math.round(image.y*12700)},
            behindDocument:false,
            allowOverlap:true,
            wrap:{type:0,side:"bothSides"},
            zIndex:5
          },
          altText:{
            title:"Embedded PDF image",
            description:"An original image object extracted from the PDF.",
            name:"PDF embedded image"
          }
        });
        imageParagraphs.push(new docx.Paragraph({
          spacing:{before:0,after:0,line:1,lineRule:"exact"},
          children:[imageRun]
        }));
      }

      bodyChildren.unshift(...imageParagraphs);
      sections.push({
        properties:{
          page:{
            size:{
              // docx swaps the supplied dimensions for landscape sections.
              width:Math.round(Math.min(pageWidth,pageHeight)*20),
              height:Math.round(Math.max(pageWidth,pageHeight)*20),
              orientation:pageWidth>pageHeight?"landscape":"portrait"
            },
            margin:{top:0,right:0,bottom:0,left:0,header:0,footer:0}
          }
        },
        children:bodyChildren.length?bodyChildren:[new docx.Paragraph({text:""})]
      });

      page.cleanup();
    }
  } finally {
    await pdf.loadingTask.destroy();
  }

  if(totalTextItems===0) {
    throw new Error("This PDF does not contain selectable text to create an editable Word document. It may be scanned; use OCR first.");
  }

  if(totalNativeTables===0) {
    console.warn("Workspace PDF-to-Word: no confident native tables were detected on this document; text remains editable.");
  }

  setProgress(94,"Packaging editable paragraphs and native Word tables…");
  const document=new docx.Document({
    creator:"Workspace PDF",
    title:safeBaseName(file.name),
    description:"Editable conversion with normal Word paragraphs, native Word tables for detected ruled or regularly aligned grids, and separate embedded image objects.",
    sections
  });

  const blob=await docx.Packer.toBlob(document);
  const summary=sections.length+" source page"+(sections.length===1?"":"s")+" · "+totalNativeTables+" editable table"+(totalNativeTables===1?"":"s")+(textlessPages?" · "+textlessPages+" page"+(textlessPages===1?" has":"s have")+" no selectable text":"");
  return {blob,summary};
}


async function mergePDF(files) {
  const { PDFDocument } = getPDFLib();
  const output = await PDFDocument.create();
  let done = 0;
  for (const file of files) {
    const source = await PDFDocument.load(await file.arrayBuffer());
    const pages = await output.copyPages(source, source.getPageIndices());
    pages.forEach(page => output.addPage(page));
    done++;
    setProgress(10+done/files.length*80,"Adding file "+done+" of "+files.length+"…");
  }
  return new Blob([await output.save({useObjectStreams:true})],{type:"application/pdf"});
}
function parsePageRange(value, count) {
  const text = value.trim();
  const output = new Set();
  for (const token of text.split(",")) {
    const part = token.trim();
    if (!part) throw new Error("Enter a page number after each comma.");
    const match = part.match(/^(\d+)\s*(?:-\s*(\d*)\s*)?$/);
    if (!match) throw new Error("Use page numbers such as 1, 3-5, or 1-.");
    const start = Number(match[1]);
    const end = match[2] === undefined ? start : (match[2] ? Number(match[2]) : count);
    if (start < 1 || end < start || end > count) throw new Error("Page range must be between 1 and "+count+".");
    for (let p=start;p<=end;p++) output.add(p-1);
  }
  if (!output.size) throw new Error("Enter at least one page number.");
  return [...output].sort((a,b)=>a-b);
}
async function loadPageDocument(file) {
  const pdf = await getPDFLib().PDFDocument.load(await file.arrayBuffer());
  if (pdf.getPageCount() > 100) throw new Error("Choose a PDF with 100 pages or fewer.");
  return pdf;
}

function syncPageChoices() {
  const range = document.getElementById("splitRange");
  let indices = [];
  if (range.value.trim()) {
    try { indices = parsePageRange(range.value, pageCount); } catch { /* Show errors when processing. */ }
  }
  const selected = new Set(indices);
  document.querySelectorAll("#pageChoices button").forEach((button, i) => {
    button.setAttribute("aria-pressed", String(selected.has(i)));
  });
}

function renderPageChoices(count, remove) {
  if (pageCount === count) return;
  pageCount = count;
  const range = document.getElementById("splitRange");
  const choices = document.createElement("div");
  choices.id = "pageChoices";
  choices.classList.toggle("remove", remove);
  for (let page = 1; page <= count; page++) {
    const button = document.createElement("button");
    button.textContent = page;
    button.setAttribute("aria-label", (remove ? "Delete page " : "Extract page ") + page);
    button.onclick = () => {
      button.setAttribute("aria-pressed", String(button.getAttribute("aria-pressed") !== "true"));
      range.value = [...choices.querySelectorAll("[aria-pressed=true]")].map(item => item.textContent).join(", ");
      range.dispatchEvent(new Event("input", { bubbles:true }));
    };
    choices.append(button);
  }
  toolOptions.append(choices);
  syncPageChoices();
}

async function splitPDF(file, remove = false) {
  const { PDFDocument } = getPDFLib();
  const source = await loadPageDocument(file);
  renderPageChoices(source.getPageCount(), remove);
  const range = document.getElementById("splitRange").value;
  if (!range.trim()) return null;
  let indices = parsePageRange(range, source.getPageCount());
  if (remove) {
    const excluded = new Set(indices);
    indices = source.getPageIndices().filter(i => !excluded.has(i));
    if (!indices.length) throw new Error("Keep at least one page in the PDF.");
  }
  const output = await PDFDocument.create();
  const pages = await output.copyPages(source,indices);
  pages.forEach(page=>output.addPage(page));
  setProgress(90,"Preparing selected pages…");
  return new Blob([await output.save({useObjectStreams:true})],{type:"application/pdf"});
}

async function numberPages(file) {
  const { StandardFonts, degrees } = getPDFLib();
  const pdf = await loadPageDocument(file);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const top = document.getElementById("numberPosition").value === "top";
  pdf.getPages().forEach((page, index) => {
    const { x, y, width, height } = page.getCropBox();
    const angle = (page.getRotation().angle % 360 + 360) % 360;
    const rotated = angle === 90 || angle === 270;
    const label = String(index + 1);
    const size = Math.min(12, width / 6, height / 6);
    const left = ((rotated ? height : width) - font.widthOfTextAtSize(label, size)) / 2;
    const bottom = top ? (rotated ? width : height) - size * 2 : size * 1.25;
    // Map the displayed baseline back to unrotated page coordinates.
    const [dx, dy] = {
      0:[left, bottom], 90:[width - bottom, left],
      180:[width - left, height - bottom], 270:[bottom, height - left]
    }[angle];
    page.drawText(label, { x:x + dx, y:y + dy, font, size, rotate:degrees(angle) });
  });
  return new Blob([await pdf.save()], {type:"application/pdf"});
}

async function pdfToText(file) {
  const pdf = await loadPdfJs(file);
  const pages = [];
  try {
    if (pdf.numPages > 100) throw new Error("Choose a PDF with 100 pages or fewer.");
    for (let i = 1; i <= pdf.numPages; i++) {
      setProgress(90 * i / pdf.numPages, "Reading page " + i + " of " + pdf.numPages + "…");
      const page = await pdf.getPage(i);
      const {items} = await page.getTextContent();
      pages.push(items.map(item => item.str + (item.hasEOL ? "\n" : "")).join("").trim());
      page.cleanup();
    }
  } finally {
    await pdf.loadingTask.destroy();
  }
  if (!pages.some(Boolean)) throw new Error("No selectable text found. Use OCR PDF first for scanned pages.");
  return new Blob([pages.join("\n\n")], {type:"text/plain;charset=utf-8"});
}

async function rotatePDF(file) {
  const { degrees } = getPDFLib();
  const pdf = await loadPageDocument(file);
  const angle = Number(document.getElementById("rotateAngle").value);
  pdf.getPages().forEach(page=>page.setRotation(degrees((page.getRotation().angle+angle)%360)));
  setProgress(90,"Saving rotated pages…");
  return new Blob([await pdf.save({useObjectStreams:true})],{type:"application/pdf"});
}
async function renderPdfPage(page, scale) {
  const viewport = page.getViewport({scale});
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const context = canvas.getContext("2d",{alpha:false});
  await page.render({canvasContext:context,viewport}).promise;
  return {canvas,viewport};
}
async function compressPDF(file) {
  const { PDFDocument } = getPDFLib();
  const quality = Number(document.getElementById("compressQuality").value);
  const pdf = await loadPdfJs(file);
  if (pdf.numPages > 50) { await pdf.loadingTask.destroy(); throw new Error("Compression is limited to 50 pages per file."); }
  const output = await PDFDocument.create();
  try {
    for (let i=1;i<=pdf.numPages;i++) {
      setProgress(5+(i-1)/pdf.numPages*82,"Optimizing page "+i+" of "+pdf.numPages+"…");
      const page = await pdf.getPage(i);
      const rendered = await renderPdfPage(page,1.45);
      const jpg = rendered.canvas.toDataURL("image/jpeg",quality);
      const bytes = Uint8Array.from(atob(jpg.split(",")[1]),c=>c.charCodeAt(0));
      const image = await output.embedJpg(bytes);
      const outPage = output.addPage([rendered.viewport.width/1.45,rendered.viewport.height/1.45]);
      outPage.drawImage(image,{x:0,y:0,width:outPage.getWidth(),height:outPage.getHeight()});
      rendered.canvas.width=1; rendered.canvas.height=1; page.cleanup();
    }
  } finally {
    await pdf.loadingTask.destroy();
  }
  const optimized = new Blob([await output.save({useObjectStreams:true})],{type:"application/pdf"});
  if (optimized.size >= file.size) {
    throw new Error("This PDF is already smaller than the compressed version we can create in your browser. Your original file has not been changed.");
  }
  return optimized;
}
async function pdfToJpg(file) {
  const pdf = await loadPdfJs(file);
  if (pdf.numPages > 50) { await pdf.loadingTask.destroy(); throw new Error("Image conversion is limited to 50 pages."); }
  const zip = new JSZip();
  try {
    for (let i=1;i<=pdf.numPages;i++) {
      setProgress(5+(i-1)/pdf.numPages*85,"Rendering page "+i+" of "+pdf.numPages+"…");
      const page = await pdf.getPage(i);
      const {canvas}=await renderPdfPage(page,2);
      const data=canvas.toDataURL("image/jpeg",0.92).split(",")[1];
      zip.file("page-"+String(i).padStart(3,"0")+".jpg",data,{base64:true});
      canvas.width=1;canvas.height=1;page.cleanup();
    }
  } finally {
    await pdf.loadingTask.destroy();
  }
  setProgress(95,"Packaging JPG images…");
  return await zip.generateAsync({type:"blob"});
}
// Read only the primary EXIF orientation. Ignore missing or malformed metadata.
function jpegOrientation(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let pos = 2; pos + 4 <= bytes.length && bytes[pos] === 0xff;) {
    const marker = bytes[pos + 1];
    if (marker === 0xda || marker === 0xd9) break; // Start of scan or end of image
    const size = view.getUint16(pos + 2);
    const end = pos + 2 + size;
    if (size < 2 || end > bytes.length) break;
    const tiff = pos + 10;
    pos = end;
    if (marker !== 0xe1 || size < 16 || view.getUint32(tiff - 6) !== 0x45786966 ||
        view.getUint16(tiff - 2) !== 0) continue; // "Exif" followed by two zero bytes
    const little = view.getUint16(tiff) === 0x4949;
    if ((!little && view.getUint16(tiff) !== 0x4d4d) || view.getUint16(tiff + 2, little) !== 42) break;
    const directory = tiff + view.getUint32(tiff + 4, little);
    if (directory < tiff + 8 || directory + 2 > end) break;
    const count = view.getUint16(directory, little);
    for (let i = 0, entry = directory + 2; i < count && entry + 12 <= end; i++, entry += 12) {
      if (view.getUint16(entry, little) !== 0x0112 || view.getUint16(entry + 2, little) !== 3 ||
          view.getUint32(entry + 4, little) !== 1) continue;
      const value = view.getUint16(entry + 8, little);
      return value >= 1 && value <= 8 ? value : 1;
    }
  }
  return 1;
}

async function jpgToPDF(files) {
  const { PDFDocument, pushGraphicsState, concatTransformationMatrix, popGraphicsState } = getPDFLib();
  const output = await PDFDocument.create();
  for (let i=0;i<files.length;i++) {
    setProgress(5+i/files.length*85,"Adding image "+(i+1)+" of "+files.length+"…");
    const file=files[i], bytes=new Uint8Array(await file.arrayBuffer());
    const png = fileExtension(file.name) === "png" || file.type === "image/png";
    const image = png ? await output.embedPng(bytes) : await output.embedJpg(bytes);
    const orientation = png ? 1 : jpegOrientation(bytes);
    const { width: w, height: h } = image;
    const page = output.addPage(orientation >= 5 ? [h, w] : [w, h]);
    // Transform the page in PDF coordinates to avoid re-encoding phone photos.
    const matrix = {
      2: [-1, 0, 0, 1, w, 0], 3: [-1, 0, 0, -1, w, h], 4: [1, 0, 0, -1, 0, h],
      5: [0, -1, -1, 0, h, w], 6: [0, -1, 1, 0, 0, w],
      7: [0, 1, 1, 0, 0, 0], 8: [0, 1, -1, 0, h, 0]
    }[orientation];
    if (matrix) page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...matrix));
    page.drawImage(image, { width: w, height: h });
    if (matrix) page.pushOperators(popGraphicsState());
  }
  return new Blob([await output.save({useObjectStreams:true})],{type:"application/pdf"});
}
let officeEngine = null;
let officeEnginePromise = null;
let officeWorkerBlobUrl = null;

const OFFICE_WASM_BASE = "https://matbeedotcom.github.io/libreoffice-document-converter/wasm/";
const OFFICE_WORKER_BUNDLE = "https://unpkg.com/@matbee/libreoffice-converter@2.7.2/dist/browser.worker.global.js";

// Keep download, initialization and document work bounded, and let the user
// cancel even if a WASM call is stuck synchronously inside the worker.
function checkOfficeCancellation(signal) {
  if (signal?.aborted) throw signal.reason || new DOMException("Conversion cancelled.", "AbortError");
}

async function officeDeadline(task, timeoutMs, signal, message) {
  let timer, onAbort;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new DOMException(message, "TimeoutError")), timeoutMs);
    onAbort = () => reject(signal.reason || new DOMException("Conversion cancelled.", "AbortError"));
    if (signal?.aborted) onAbort();
    else signal?.addEventListener("abort", onAbort, {once:true});
  });
  try { return await Promise.race([task, deadline]); }
  finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

function disposeOfficeEngine(converter) {
  // destroy() asks the worker to reply; a suspended native call cannot do so.
  // Terminate directly and release the application's references.
  converter?.worker?.terminate();
  officeEngine = null;
  officeEnginePromise = null;
}

let officeStage = "";
async function runOfficeTask(converter, task, timeoutMs, signal) {
  try {
    return await officeDeadline(task, timeoutMs, signal,
      "LibreOffice stopped responding. Please try again.");
  } catch (error) {
    disposeOfficeEngine(converter);
    throw error;
  }
}

async function getLibreOfficeEngine(signal) {
  checkOfficeCancellation(signal);
  if (officeEngine) return officeEngine;
  if (officeEnginePromise) return officeEnginePromise;

  if (!window.crossOriginIsolated || !window.SharedArrayBuffer) {
    throw new Error("Open Workspace directly in a new tab in a current browser. Word conversion needs an isolated tab to run locally.");
  }

  officeEnginePromise = (async () => {
    let candidate = null;
    const bundleFetch = new AbortController();
    try {
      setProgress(8, "Loading the private LibreOffice conversion engine…");

      const [library, workerCode] = await officeDeadline(Promise.all([
        import("https://esm.sh/@matbee/libreoffice-converter@2.7.2/browser?bundle"),
        fetch(OFFICE_WORKER_BUNDLE, { mode: "cors", cache: "force-cache", signal: bundleFetch.signal }).then(async response => {
          if (!response.ok) throw new Error("Could not download the LibreOffice worker (" + response.status + ").");
          return await response.text();
        })
      ]), 60000, signal, "The LibreOffice worker download did not finish in time. Please try again.");
      checkOfficeCancellation(signal);
      if (!workerCode || workerCode.length < 10000) {
        throw new Error("The LibreOffice worker download was incomplete.");
      }

      // A Blob worker inherits this site's origin. This keeps the worker
      // same-origin while avoiding a large generated worker bundle in Git.
      officeWorkerBlobUrl = URL.createObjectURL(
        new Blob([workerCode], { type: "text/javascript" })
      );

      if (typeof library.WorkerBrowserConverter !== "function") {
        throw new Error("The LibreOffice browser converter could not be loaded.");
      }

      candidate = new library.WorkerBrowserConverter({
        sofficeJs: new URL("/wasm/soffice.js", window.location.origin).href,
        sofficeWasm: OFFICE_WASM_BASE + "soffice.wasm",
        sofficeData: OFFICE_WASM_BASE + "soffice.data",
        sofficeWorkerJs: new URL("/wasm/soffice.worker.js", window.location.origin).href,
        browserWorkerJs: officeWorkerBlobUrl,
        verbose: false,
        onProgress: info => {
          if (!activeOfficeAttempt || activeOfficeAttempt.signal.aborted) return;
          officeStage = info?.message || "";
          const percent = Math.max(0, Math.min(100, Number(info?.percent) || 0));
          if (officeEngine) {
            setProgress(94 + percent * 0.05, info?.message || "Converting with LibreOffice…");
          } else {
            setProgress(5 + percent * 0.82, info?.message || "Downloading and preparing LibreOffice…");
          }
        },
        onError: error => console.error("Workspace LibreOffice worker:", error)
      });

      await runOfficeTask(candidate, candidate.initialize(), 150000, signal);
      officeEngine = candidate;
      setProgress(94, "LibreOffice is ready. Converting your Word document…");
      return officeEngine;
    } finally {
      bundleFetch.abort();
      if (officeWorkerBlobUrl) {
        URL.revokeObjectURL(officeWorkerBlobUrl);
        officeWorkerBlobUrl = null;
      }
    }
  })().catch(error => {
    officeEnginePromise = null;
    if (error?.name === "AbortError") throw error;
    throw new Error(
      "The local Word conversion engine could not start. " +
      (error?.message || "Please refresh the page and try again.")
    );
  });

  return officeEnginePromise;
}

async function wordToPDF(file, signal) {
  checkOfficeCancellation(signal);
  if (file.size > 25 * 1024 * 1024) {
    throw new Error("Word-to-PDF currently supports DOCX files up to 25 MB.");
  }

  const extension = (file.name.split(".").pop() || "").toLowerCase();
  if (extension !== "docx") {
    throw new Error("Please choose a .docx Word document. Older .doc files are not supported in this version.");
  }

  setProgress(4, "Preparing your Word document…");
  const bytes = new Uint8Array(await file.arrayBuffer());
  // Check the ZIP directory before downloading the large office runtime.
  const invalidDocx = "Choose a valid, unprotected Word document saved as .docx.";
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error(invalidDocx);
  const archive = await JSZip.loadAsync(bytes).catch(() => null);
  checkOfficeCancellation(signal);
  if (!archive?.file("[Content_Types].xml") || !archive.file("word/document.xml")) {
    throw new Error(invalidDocx);
  }

  // A cold worker can stall while saving an image. Retry once with a fresh
  // worker and fresh bytes (the converter can transfer the first buffer).
  let converter = await getLibreOfficeEngine(signal);
  const convert = (engine, data, timeout) => {
    officeStage = "";
    return runOfficeTask(engine,
      engine.convert(data, { outputFormat: "pdf" }, file.name), timeout, signal);
  };
  setProgress(95, "Converting with LibreOffice…");
  let result;
  try {
    result = await convert(converter, bytes, file.size < 1024 * 1024 ? 45000 : 90000);
  } catch (error) {
    if (error.name !== "TimeoutError") throw error;
    // Retain the existing retry only for the known export/save-stage stall.
    // A native document-load stall is not an export race: immediately starting
    // another ~240 MB engine can consume memory without solving the problem.
    if (!/^(?:Saving|Exporting|Reading output)/i.test(officeStage)) {
      const action = /^(?:Loading document|Writing input)/i.test(officeStage) ? "loading" : "converting";
      throw new Error("The local Word engine did not finish " + action + " this document. Try again, or open and save a fresh DOCX copy first. Your original has not been uploaded.");
    }
    checkOfficeCancellation(signal);
    setProgress(5, "Restarting the local Word converter…");
    await officeDeadline(new Promise(resolve => setTimeout(resolve, 1000)), 1500, signal, "Could not restart the local Word engine.");
    converter = await getLibreOfficeEngine(signal);
    result = await convert(converter, new Uint8Array(await file.arrayBuffer()), 90000);
  }

  if (!result?.data || result.data.length < 1000) {
    throw new Error("LibreOffice returned an empty PDF. Please try opening and saving the Word file again.");
  }

  const pdfBytes = new Uint8Array(result.data);
  const validPdf =
    pdfBytes.length >= 5 &&
    pdfBytes[0] === 0x25 &&
    pdfBytes[1] === 0x50 &&
    pdfBytes[2] === 0x44 &&
    pdfBytes[3] === 0x46 &&
    pdfBytes[4] === 0x2d;

  if (!validPdf) {
    throw new Error("The conversion engine returned an invalid PDF file. Your original Word document has not been changed.");
  }

  setProgress(99, "Your PDF is ready to download.");
  return new Blob([pdfBytes], { type: "application/pdf" });
}

async function ocrPDF(file) {
  if (!window.Tesseract) throw new Error("The OCR library could not load. Refresh the page and try again.");
  const { PDFDocument, StandardFonts, degrees } = getPDFLib();
  const originalBytes=await file.arrayBuffer();
  const output=await PDFDocument.load(originalBytes);
  const pdf=await loadPdfJs(file);
  if(pdf.numPages>15){await pdf.loadingTask.destroy();throw new Error("OCR is limited to 15 pages to protect your browser's memory.");}
  const font=await output.embedFont(StandardFonts.Helvetica);
  let worker;
  let placedLines=0;
  try {
    worker=await Tesseract.createWorker("eng");
    for(let i=1;i<=pdf.numPages;i++){
      setProgress(5+(i-1)/pdf.numPages*86,"Scanning page "+i+" of "+pdf.numPages+" with OCR…");
      const sourcePage=await pdf.getPage(i);
      const {canvas,viewport}=await renderPdfPage(sourcePage,1.6);
      const recognized=await worker.recognize(canvas);
      const target=output.getPage(i-1);
      // Keep the original scan. Map each invisible line back through the
      // viewport so the text follows the page's rotation and crop box.
      const pixelsPerUnit=Math.hypot(viewport.transform[0],viewport.transform[1]);
      const rotate=degrees(viewport.rotation);
      const lines=recognized.data.lines || [];
      for (const line of lines) {
        const text=String(line.text || "").replace(/\s+/g," ").trim();
        const box=line.bbox;
        if (!text || !box) continue;
        const [x,y]=viewport.convertToPdfPoint(box.x0,box.y1);
        try {
          const width=(box.x1-box.x0)/pixelsPerUnit;
          const height=(box.y1-box.y0)/pixelsPerUnit;
          if (!(width>0 && height>0)) continue;
          const fontSize=Math.min(height,width/font.widthOfTextAtSize(text,1));
          target.drawText(text,{x,y,size:fontSize,font,rotate,opacity:0});
          placedLines++;
        } catch (_) { /* unsupported glyphs in the English text layer */ }
      }
      canvas.width=1;canvas.height=1;sourcePage.cleanup();
    }
  } finally {
    if(worker) await worker.terminate();
    await pdf.loadingTask.destroy();
  }
  if(!placedLines) throw new Error("No searchable text could be added. Try a clearer scan with printed English text. If you can already select the text, OCR is not needed.");
  return new Blob([await output.save({useObjectStreams:true})],{type:"application/pdf"});
}

async function runActiveTool(signal) {
  const file=chosenFiles[0];
  switch(activeTool){
    case "PDF to Word": return {...await pdfToWordEditable(file),name:safeBaseName(file.name)+"-editable.docx"};
    case "Merge PDF": return {blob:await mergePDF(chosenFiles),name:"merged-document.pdf"};
    case "Delete pages": return {blob:await splitPDF(file,true),name:safeBaseName(file.name)+"-remaining.pdf"};
    case "Page numbers": return {blob:await numberPages(file),name:safeBaseName(file.name)+"-numbered.pdf"};
    case "PDF to Text": return {blob:await pdfToText(file),name:safeBaseName(file.name)+".txt"};
    case "Split PDF": return {blob:await splitPDF(file),name:safeBaseName(file.name)+"-selected-pages.pdf"};
    case "Compress PDF": return {blob:await compressPDF(file),name:safeBaseName(file.name)+"-compressed.pdf"};
    case "Word to PDF": return {blob:await wordToPDF(file, signal),name:safeBaseName(file.name)+".pdf"};
    case "PDF to JPG": return {blob:await pdfToJpg(file),name:safeBaseName(file.name)+"-images.zip"};
    case "JPG to PDF": return {blob:await jpgToPDF(chosenFiles),name:"images.pdf"};
    case "Rotate PDF": return {blob:await rotatePDF(file),name:safeBaseName(file.name)+"-rotated.pdf"};
    case "OCR PDF": return {blob:await ocrPDF(file),name:safeBaseName(file.name)+"-searchable.pdf"};
    default: throw new Error("This tool is not available yet.");
  }
}

cards.forEach(card=>card.addEventListener("click",()=>{
  const tool=card.querySelector(".tool-copy strong").textContent;
  openTool(tool,card);
}));
closeButton.addEventListener("click",closeTool);
overlay.addEventListener("click", event => { if(event.target === overlay) closeTool(); });
document.addEventListener("keydown", event => {
  if (!overlay.classList.contains("open")) return;
  if (event.key === "Escape") closeTool();
  if (event.key === "Tab") {
    // A single modal owns the keyboard, including during automatic conversion.
    const targets = [...dialog.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),a[href],[tabindex="0"]')].filter(el => el.getClientRects().length && !el.closest('[hidden],[inert]'));
    if (!targets.length) {
      event.preventDefault();
      conversionStatus.focus();
      return;
    }
    const first = targets[0], last = targets.at(-1), focused = document.activeElement;
    if (event.shiftKey && (focused === first || !targets.includes(focused))) {
      event.preventDefault(); last.focus();
    } else if (!event.shiftKey && (focused === last || !targets.includes(focused))) {
      event.preventDefault(); first.focus();
    }
  }
});
uploadZone.addEventListener("click", event => { if (event.target !== pdfInput) pdfInput.click(); });
pdfInput.addEventListener("change",()=>{const files=[...pdfInput.files];pdfInput.value="";showFiles(files);});
document.getElementById("removeFile").onclick = () => {
  resetTool();
  renderToolOptions();
  chooseFileButton.focus();
};
["dragenter","dragover"].forEach(type=>uploadZone.addEventListener(type,event=>{event.preventDefault();uploadZone.classList.add("dragover");}));
["dragleave","drop"].forEach(type=>uploadZone.addEventListener(type,event=>{event.preventDefault();uploadZone.classList.remove("dragover");}));
uploadZone.addEventListener("drop",event=>showFiles(event.dataTransfer.files));

function currentProcessingOption() {
  return toolOptions.querySelector("input, select")?.value ?? null;
}

toolOptions.addEventListener("input", event => {
  if (!chosenFiles.length) return;
  if (event.target.id !== "splitRange") return startProcessing();
  clearTimeout(rangeTimer);
  syncPageChoices();
  convertButton.hidden = true;
  converterError.hidden = true;
  conversionStatus.hidden = true;
  updateWorkflow();
  rangeTimer = setTimeout(startProcessing, 240);
});

cancelOfficeButton.addEventListener("click", () => {
  if (!activeOfficeAttempt || activeOfficeAttempt.signal.aborted) return;
  cancelOfficeButton.disabled = true;
  activeOfficeAttempt.abort(new DOMException("Conversion cancelled. Select Try again to retry, or remove the file. Your original has not been changed.", "AbortError"));
});

async function startProcessing() {
  if (!chosenFiles.length || converting) return;
  const officeAttempt = activeTool === "Word to PDF" ? new AbortController() : null;
  activeOfficeAttempt = officeAttempt;
  const officeSignal = officeAttempt?.signal;
  cancelOfficeButton.hidden = !officeAttempt;
  cancelOfficeButton.disabled = false;
  clearTimeout(rangeTimer);
  const optionAtStart = currentProcessingOption();
  converting = true;
  conversionComplete = false;
  readyBlob = null;
  readyFilename = "";
  converterError.hidden = true;
  conversionStatus.hidden = false;
  convertButton.hidden = true;
  convertButton.disabled = true;
  setProgress(4, "Processing your file on this device…");
  dialog.classList.add("busy");
  closeButton.disabled = true;
  fileOrder.inert = true;
  document.getElementById("removeFile").disabled = true;
  pdfInput.disabled = true;
  updateWorkflow();
  if (!dialog.contains(document.activeElement) || uploadZone.contains(document.activeElement) || document.activeElement.disabled) conversionStatus.focus({preventScroll:true});

  try {
    const loadingLibraries = Promise.all((toolLibraries[activeTool] || ["PDFLib"]).map(name => loadLibrary(name, officeAttempt ? 60000 : 0)));
    if (officeAttempt) await officeDeadline(loadingLibraries, 60000, officeSignal, "The local conversion library did not load in time. Please try again.");
    else await loadingLibraries;
    checkOfficeCancellation(officeSignal);
    const result = await runActiveTool(officeSignal);
    if (result.blob === null && document.getElementById("splitRange")) {
      conversionStatus.hidden = true;
      return;
    }
    if (!(result.blob instanceof Blob) || result.blob.size === 0 || !result.name) {
      throw new Error("The conversion did not produce a valid file. Please try again.");
    }

    if (optionAtStart !== currentProcessingOption()) return;
    readyBlob = result.blob;
    readyFilename = result.name;
    readyOption = optionAtStart;
    conversionComplete = true;
    setProgress(100, "Ready to download · " + formatBytes(result.blob.size) + (result.summary?" · "+result.summary:""));
    convertButton.textContent = "Download";
    convertButton.disabled = false;
    convertButton.hidden = false;
  } catch (error) {
    if (optionAtStart !== currentProcessingOption()) return;
    readyBlob = null;
    readyFilename = "";
    conversionComplete = false;
    const message = error.message || "Something went wrong. Please try again.";
    if (/encrypted|password/i.test(message)) {
      converterError.textContent = "Choose a PDF without password protection.";
    } else if (/Failed to parse PDF|Invalid PDF|No PDF header|missing PDF/i.test(message)) {
      converterError.textContent = "This file could not be read as a PDF. Check the file and select it again.";
    } else {
      converterError.textContent = message;
    }
    converterError.hidden = false;
    conversionStatus.hidden = true;
    convertButton.textContent = "Try again";
    convertButton.disabled = false;
    convertButton.hidden = false;
  } finally {
    const returnFocus = officeSignal?.aborted || document.activeElement === conversionStatus || document.activeElement === cancelOfficeButton;
    converting = false;
    activeOfficeAttempt = null;
    cancelOfficeButton.hidden = true;
    cancelOfficeButton.disabled = false;
    closeButton.disabled = false;
    fileOrder.inert = false;
    document.getElementById("removeFile").disabled = false;
    pdfInput.disabled = false;
    dialog.classList.remove("busy");
    updateWorkflow();
    if (optionAtStart !== currentProcessingOption()) startProcessing();
    else if (returnFocus && !convertButton.hidden && !convertButton.disabled) convertButton.focus({preventScroll:true});
  }
}

convertButton.addEventListener("click", async () => {
  // Conversion has already finished. Download only after an explicit click.
  if (conversionComplete && readyBlob && readyOption === currentProcessingOption()) {
    downloadBlob(readyBlob, readyFilename);
    convertButton.textContent = "Download again";
    return;
  }

  // On a failed job, allow retry without asking the user to reselect the file.
  if (!converting && chosenFiles.length) {
    await startProcessing();
  }
});

document.addEventListener("keydown", event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    if (!help.open && !overlay.classList.contains("open")) search.focus();
  }
});
