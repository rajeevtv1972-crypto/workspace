"""Regression test for Word engine watchdog/cancel and resource-safe retries.
Uses a synthetic document and an explicitly stubbed engine, not a conversion-quality test.
The real pinned LibreOffice engine remains responsible for all production conversion.
"""
import os
from pathlib import Path
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
import tempfile
from zipfile import ZipFile

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ENGINE = """
export class WorkerBrowserConverter {
  constructor(opts) {
    this.opts=opts; this.id=++window.__qaOffice.created;
    this.worker={terminate:()=>window.__qaOffice.terminated++};
  }
  async initialize() {
    if (window.__qaOffice.scenario === 'initialize') return new Promise(()=>{});
    this.opts.onProgress({percent:100,message:'Ready'});
  }
  async convert() {
    this.opts.onProgress({percent:30,message:window.__qaOffice.scenario === 'save' ? 'Saving...' : 'Loading document...'});
    return new Promise(()=>{});
  }
}
"""

class IsolatedServer(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cross-Origin-Embedder-Policy", "require-corp")
        super().end_headers()
    def log_message(self, *_args):
        pass


def synthetic_docx(root):
    path = root / "synthetic.docx"
    with ZipFile(path, "w") as z:
        z.writestr("[Content_Types].xml", "<Types xmlns='http://schemas.openxmlformats.org/package/2006/content-types'/>")
        z.writestr("word/document.xml", "<w:document xmlns:w='http://schemas.openxmlformats.org/wordprocessingml/2006/main'><w:body><w:p><w:r><w:t>Test</w:t></w:r></w:p></w:body></w:document>")
    return path


def run():
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(IsolatedServer, directory=str(ROOT)))
    Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_port}"
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
        source = synthetic_docx(Path(tmp))
        args = {"args": ["--no-sandbox", "--disable-dev-shm-usage"]}
        if os.environ.get("CHROMIUM_PATH"):
            args["executable_path"] = os.environ["CHROMIUM_PATH"]
        browser = p.chromium.launch(**args)
        ctx = browser.new_context()
        # No external dependencies are needed for these lifecycle unit cases.
        # Module globals live in the main page realm.
        engine = ENGINE.replace("window.__qaOffice", "globalThis.__qaOffice")
        def route(r):
            u = r.request.url
            if "esm.sh/@matbee/" in u:
                r.fulfill(content_type="application/javascript", headers={"Access-Control-Allow-Origin":"*"}, body=engine)
            elif "unpkg.com/@matbee/" in u:
                r.fulfill(content_type="application/javascript",headers={"Access-Control-Allow-Origin":"*"},body="/*"+"x"*10001+"*/")
            elif "jszip@" in u:
                r.fulfill(content_type="application/javascript",headers={"Access-Control-Allow-Origin":"*"},body="window.JSZip={loadAsync:async()=>({file:()=>true})}")
            elif u.startswith(url):
                r.continue_()
            else:
                r.abort()
        ctx.route("**/*", route)
        page = ctx.new_page()
        page.add_init_script("window.__qaOffice={scenario:'load',created:0,terminated:0}")
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.clock.install()
        page.goto(url,wait_until="domcontentloaded")
        assert page.evaluate("crossOriginIsolated")
        page.get_by_role("button",name="Word to PDF",exact=False).click()
        page.locator("#pdfInput").set_input_files(source)
        expect(page.locator("#statusMessage")).to_have_text("Loading document...")
        expect(page.locator("#cancelOfficeButton")).to_be_visible()
        page.clock.fast_forward(45100)
        expect(page.locator("#converterError")).to_contain_text("did not finish loading this document")
        expect(page.locator("#convertButton")).to_have_text("Try again")
        expect(page.locator("#closeConverter")).to_be_enabled()
        expect(page.locator("#removeFile")).to_be_enabled()
        expect(page.locator("#cancelOfficeButton")).to_be_hidden()
        assert page.evaluate("__qaOffice.created===1 && __qaOffice.terminated===1"),page.evaluate("__qaOffice")

        # Explicit retry should start only one new worker; cancel during initialization.
        page.evaluate("__qaOffice.scenario='initialize'")
        page.locator("#convertButton").click()
        page.wait_for_function("__qaOffice.created===2")
        expect(page.locator("#cancelOfficeButton")).to_be_visible()
        page.locator("#cancelOfficeButton").click()
        expect(page.locator("#converterError")).to_contain_text("Conversion cancelled")
        expect(page.locator("#convertButton")).to_have_text("Try again")
        expect(page.locator("#convertButton")).to_be_focused()
        assert page.evaluate("__qaOffice.terminated===2"),page.evaluate("__qaOffice")

        # A native initialization timeout also stops without automatically
        # allocating a replacement WASM worker.
        page.locator("#convertButton").click()
        page.wait_for_function("__qaOffice.created===3")
        page.clock.fast_forward(150100)
        expect(page.locator("#converterError")).to_contain_text("could not start")
        expect(page.locator("#convertButton")).to_have_text("Try again")
        assert page.evaluate("__qaOffice.created===3 && __qaOffice.terminated===3")

        # The pre-existing save-stage workaround still retries once, not forever.
        page.evaluate("__qaOffice.scenario='save'")
        page.locator("#convertButton").click()
        expect(page.locator("#statusMessage")).to_have_text("Saving...")
        page.clock.fast_forward(45100)
        expect(page.locator("#statusMessage")).to_contain_text("Restarting")
        page.clock.fast_forward(1100)
        page.wait_for_function("__qaOffice.created===5")
        expect(page.locator("#statusMessage")).to_have_text("Saving...")
        page.clock.fast_forward(90100)
        expect(page.locator("#convertButton")).to_have_text("Try again")
        assert page.evaluate("__qaOffice.created===5 && __qaOffice.terminated===5"),page.evaluate("__qaOffice")
        expect(page.locator("#closeConverter")).to_be_enabled()
        page.locator("#closeConverter").click()
        expect(page.get_by_role("button",name="Word to PDF",exact=False)).to_be_focused()
        assert not errors,errors

        # A CDN module request that never resolves must time out too (before a
        # WASM worker can even be constructed).
        held = []
        network_page = ctx.new_page()
        network_page.route("**/esm.sh/@matbee/**", lambda request: held.append(request))
        network_page.add_init_script("window.__qaOffice={scenario:'load',created:0,terminated:0}")
        network_page.clock.install()
        network_page.goto(url,wait_until="domcontentloaded")
        network_page.get_by_role("button",name="Word to PDF",exact=False).click()
        network_page.locator("#pdfInput").set_input_files(source)
        expect(network_page.locator("#statusMessage")).to_have_text("Loading the private LibreOffice conversion engine…")
        network_page.wait_for_timeout(150)
        assert held,"Expected the pending module request"
        network_page.clock.fast_forward(60100)
        expect(network_page.locator("#converterError")).to_contain_text("worker download did not finish in time")
        expect(network_page.locator("#convertButton")).to_have_text("Try again")
        assert network_page.evaluate("__qaOffice.created===0")
        for request in held:
            request.abort()
        network_page.close()
        browser.close()
        print("PASS: network/init/load deadlines, explicit cancellation, one save retry, focus and modal recovery")


if __name__ == "__main__":
    run()
