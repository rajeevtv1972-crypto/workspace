"""End-to-end DOCX checks for generic, merged, borderless, and crop/rotation PDFs."""
import io,os,tempfile,zipfile
from pathlib import Path
from urllib.parse import urlsplit
from lxml import etree
from reportlab.pdfgen import canvas
from pypdf import PdfReader,PdfWriter
from playwright.sync_api import sync_playwright
from docx import Document
BASE=os.getenv("WORKSPACE_URL","http://127.0.0.1:8766")
NS={"w":"http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
def pdfs(root):
    generic=root/"generic.pdf";c=canvas.Canvas(str(generic),pagesize=(450,400))
    c.setFont("Helvetica-Bold",18);c.drawString(32,365,"GENERIC INVENTORY")
    c.setFont("Helvetica",12)
    for y in (320,290,230,200):c.line(45,y,370,y)
    c.line(170,260,370,260)
    for x in (45,370):c.line(x,200,x,320)
    for x in (170,265):c.line(x,200,x,290)
    c.setFont("Helvetica-Bold",12);c.drawCentredString(207.5,300,"MERGED HEADING")
    c.setFont("Helvetica",12)
    for x,y,s in [(54,266,"ALPHA"),(250,270,"12"),(350,270,"48"),(250,240,"3"),(350,240,"9"),(54,210,"BETA"),(250,210,"5"),(350,210,"15")]:c.drawRightString(x,y,s) if x in (250,350) else c.drawString(x,y,s)
    c.setFillColorRGB(.05,.22,.7);c.drawString(40,160,"BLUE CAPTION");c.setFillColorRGB(0,0,0)
    c.drawString(40,140,"BLACK CAPTION")
    c.showPage()
    c.setFont("Helvetica-Bold",15);c.drawString(32,375,"BORDERLESS REPORT")
    c.setFont("Helvetica",12)
    for y,row in [(330,("Product","Units","Amount")),(307,("Chair","12","125.00")),(284,("Desk","7","240.00")),(261,("Lamp","5","35.00"))]:
        for x,t in zip((48,186,298),row):c.drawString(x,y,t)
    c.drawString(40,206,"Amount in words is an ordinary sentence.")
    c.drawString(40,188,"Please see Page 2 of 4 for details.")
    for y,ls,rs in [(140,"Left prose one","Right prose one"),(122,"Left prose two","Right prose two"),(104,"Left prose three","Right prose three")]:
        c.drawString(40,y,ls);c.drawString(220,y,rs)
    c.showPage();c.save()
    raw=root/"raw-crop.pdf";c=canvas.Canvas(str(raw),pagesize=(450,400))
    c.drawString(50,310,"VISIBLE CROP TEXT");c.drawString(5,380,"OUTSIDE CROP")
    c.showPage();c.save()
    reader=PdfReader(raw);page=reader.pages[0];page.cropbox.lower_left=(40,50);page.cropbox.upper_right=(420,360)
    crop=root/"crop.pdf";writer=PdfWriter();writer.add_page(page);writer.write(crop)
    rawrot=root/"raw-rotate.pdf";c=canvas.Canvas(str(rawrot),pagesize=(400,500))
    c.translate(80,50);c.rotate(90);c.drawString(0,0,"UPRIGHT ROTATED TEXT");c.showPage();c.save()
    rotated=root/"rotated.pdf";reader=PdfReader(rawrot);page=reader.pages[0];page.rotate(90);writer=PdfWriter();writer.add_page(page);writer.write(rotated)
    invoice=root/"invoice.pdf";c=canvas.Canvas(str(invoice),pagesize=(595,842))
    c.setFont("Helvetica-Bold",18);c.drawString(32,800,"SYNTHETIC SERVICE INVOICE")
    def grid(xs,ys,rows):
        c.setFont("Helvetica",8)
        for y in ys:c.line(xs[0],y,xs[-1],y)
        for x in xs:c.line(x,ys[-1],x,ys[0])
        for i,row in enumerate(rows):
            for x,label in zip(xs,row):c.drawString(x+2,ys[i]-14,label)
    xs=[30,105,225,280,315,355,410,460,505,560]
    grid(xs,[750,728,706],[
        ["Part Number","Description","HSN","UOM","Qty","Rate","CGST","SGST","Total Value"],
        ["X1","Demo part","9988","Nos","2","50.00","9.00","9.00","118.00"]
    ])
    grid(xs,[680,658,636],[
        ["Labour","Description","SAC Code","UOM","Qty","Rate","CGST","SGST","Total Value"],
        ["L1","Demo labour","9999","Nos","1","20.00","1.80","1.80","23.60"]
    ])
    grid([330,465,560],[610,588,566],[["Round Off","0.40"],["Grand Total","142.00"]])
    grid([30,145,560],[540,518],[["Amount in Words","One hundred forty two only"]])
    c.save()
    return generic,crop,rotated,invoice
def text(el):return "".join(el.xpath(".//w:t/text()",namespaces=NS))
def test():
    with tempfile.TemporaryDirectory() as tmp,sync_playwright() as w:
        root=Path(tmp);files=pdfs(root)
        opts={"args":["--no-sandbox","--disable-dev-shm-usage"]}
        if os.getenv("CHROMIUM_PATH"):opts["executable_path"]=os.environ["CHROMIUM_PATH"]
        browser=w.chromium.launch(**opts)
        ctx_opts={"accept_downloads":True,"ignore_https_errors":True}
        proxy=os.getenv("WORKSPACE_BROWSER_PROXY")
        if proxy:ctx_opts["proxy"]={"server":proxy,"bypass":"127.0.0.1,localhost"}
        ctx=browser.new_context(**ctx_opts);page=ctx.new_page()
        sent=[];errors=[];page.on("pageerror",lambda e:errors.append(str(e)));page.on("request",lambda r:sent.append(r.url) if r.method not in ("GET","HEAD","OPTIONS") else None)
        page.goto(BASE,wait_until="domcontentloaded",timeout=60000)
        for source in files:
            page.locator(".tool-card").filter(has=page.locator("strong",has_text="PDF to Word")).click()
            page.locator("#pdfInput").set_input_files(source)
            page.wait_for_function('!document.querySelector("#convertButton").hidden && !document.querySelector("#convertButton").disabled && ["Download","Try again"].includes(document.querySelector("#convertButton").textContent)',timeout=120000)
            btn=page.locator("#convertButton");assert btn.inner_text()=="Download",(source.name,page.locator("#converterError").inner_text(),errors)
            with page.expect_download() as pending:btn.click()
            data=Path(pending.value.path()).read_bytes()
            if os.getenv("WORKSPACE_DOCX_OUTPUT"):
                out=Path(os.environ["WORKSPACE_DOCX_OUTPUT"]);out.mkdir(parents=True,exist_ok=True);(out/(source.stem+".docx")).write_bytes(data)
            xml=etree.fromstring(zipfile.ZipFile(io.BytesIO(data)).read("word/document.xml"))
            doc=Document(io.BytesIO(data)) # ensure an actual editable DOCX is readable
            if source==files[0]:
                tables=xml.xpath(".//w:tbl",namespaces=NS)
                print("Detected table rows",[[[text(cell) for cell in row.xpath("./w:tc",namespaces=NS)] for row in tab.xpath("./w:tr",namespaces=NS)] for tab in tables],flush=True)
                assert len(tables)==2,len(tables)
                assert len(tables[0].xpath("./w:tblGrid/w:gridCol",namespaces=NS))==3
                assert tables[0].xpath(".//w:gridSpan[@w:val='3']",namespaces=NS),"Horizontal merge missing"
                assert tables[0].xpath(".//w:vMerge[@w:val='restart']",namespaces=NS),"Vertical merge missing"
                assert text(tables[0]).count("MERGED HEADING")==1
                for token in ("ALPHA","BETA","12","48","3","9","5","15"):assert token in text(tables[0]),token
                assert "Chair" in text(tables[1]) and "240.00" in text(tables[1])
                assert len(tables[1].xpath("./w:tr",namespaces=NS))==4
                assert tables[1].xpath(".//w:tblBorders/w:top[@w:val='nil']",namespaces=NS),"Borderless table gained visible rules"
                assert xml.xpath(".//w:r[w:t='GENERIC INVENTORY']/w:rPr/w:b[not(@w:val='false')]",namespaces=NS),"Original bold heading lost"
                assert xml.xpath(".//w:p[w:r/w:t='GENERIC INVENTORY']/w:pPr/w:ind[@w:left='640']",namespaces=NS),"Heading position lost"
                assert "Amount in words is an ordinary sentence." in text(xml) and "Please see Page 2 of 4 for details." in text(xml)
                assert "Left prose three" in text(xml) and "Right prose three" in text(xml)
                assert len(doc.tables)==2
                for caption in ["BLACK CAPTION","BLUE CAPTION"]:
                    run=xml.xpath(".//w:r[w:t="+repr(caption)+"]",namespaces=NS)[0]
                    color=run.xpath("./w:rPr/w:color/@w:val",namespaces=NS)[0]
                    if caption=="BLACK CAPTION":assert color=="000000",color
                    else:assert color!="000000",color
            elif source==files[1]:
                assert "VISIBLE CROP TEXT" in text(xml) and "OUTSIDE CROP" not in text(xml),text(xml)
                size=xml.xpath(".//w:pgSz",namespaces=NS)[0]
                assert size.get("{"+NS["w"]+"}w")=="7600" and size.get("{"+NS["w"]+"}h")=="6200"
            elif source==files[2]:
                assert "UPRIGHT ROTATED TEXT" in text(xml),text(xml)
                size=xml.xpath(".//w:pgSz",namespaces=NS)[0]
                assert size.get("{"+NS["w"]+"}w")=="10000" and size.get("{"+NS["w"]+"}h")=="8000"
            else:
                tables=xml.xpath(".//w:tbl",namespaces=NS)
                assert len(tables)==4,len(tables)
                for tab,expected in zip(tables,["Demo part","Demo labour","142.00","One hundred forty two only"]):
                    assert expected in text(tab),(expected,text(tab))
            assert "source page" in page.locator("#statusMessage").inner_text()
            assert "editable table" in page.locator("#statusMessage").inner_text()
            print("PASS",source.name,flush=True)
            page.locator("#closeConverter").click()
        assert not sent,sent
        assert not errors,errors
        browser.close()
if __name__=="__main__":test()
