// Run against a local /paperseal/ mount or a deployed Pages URL using synthetic fixtures.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { chromium } = require("playwright-core");

const dist = path.resolve("dist-web");
const fixtures = process.env.PAPERSEAL_QA_DIR;
const files = new Map();
function index(folder) {
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) index(file);
    else files.set(path.relative(dist, file).split(path.sep).join("/"), file);
  }
}
index(dist);
files.set("", files.get("index.html"));

async function dropLocalFiles(page, paths) {
  const cdp = await page.context().newCDPSession(page);
  try {
    // During cold navigation the DOM can exist before CSS has put the drop
    // target on screen. Keep the editor blocked until the real point is hittable.
    const point = await page.waitForFunction(() => {
      const stage = document.getElementById("stage");
      if (!stage) return false;
      const rect = stage.getBoundingClientRect();
      const x = rect.left + 40, y = rect.top + 40;
      return stage.contains(document.elementFromPoint(x, y)) && { x, y };
    });
    const { x, y } = await point.jsonValue();
    await point.dispose();
    const data = { items: [], files: paths, dragOperationsMask: 1 };
    for (const type of ["dragEnter", "dragOver", "drop"])
      await cdp.send("Input.dispatchDragEvent", { type, x, y, data });
  } finally {
    await cdp.detach();
  }
}

async function verifyTouch(page, base) {
  const q = id => page.locator("#" + id);
  const ready = () => page.waitForFunction(() => !document.querySelector("#open").disabled);
  const cdp = await page.context().newCDPSession(page);
  async function swipe(x, y, dx, dy) {
    // Send real touch input so the browser can cancel presses to pan the PDF.
    await cdp.send("Input.dispatchTouchEvent", { type:"touchStart", touchPoints:[{ x, y }] });
    for (let n = 1; n <= 5; n++) {
      await cdp.send("Input.dispatchTouchEvent", {
        type:"touchMove", touchPoints:[{ x:x + n * dx / 5, y:y + n * dy / 5 }],
      });
    }
    // End the gesture at rest. A high-velocity fling suppresses the next tap in Chrome.
    await new Promise(resolve => setTimeout(resolve, 140));
    await cdp.send("Input.dispatchTouchEvent", { type:"touchEnd", touchPoints:[] });
    await ready();
  }
  await page.setViewportSize({ width:390, height:844 });
  await page.goto(base);
  await q("tryExample").tap();
  await ready();
  assert.equal(await q("total").innerText(), "3");
  const paper = await q("paper").boundingBox();
  assert.ok(paper.x >= 0 && paper.x + paper.width <= 391);
  const x = paper.x + paper.width / 2, y = paper.y + paper.height / 2;
  await swipe(x, y, 10, -70);
  assert.match(await q("count").textContent(), /普通章 0 页/);
  await page.touchscreen.tap(x, y);
  await ready();
  const mark = q("paper .mark.selected");
  const initial = await mark.boundingBox();
  await swipe(x, y, 40, 75);
  assert.ok((await mark.boundingBox()).y > initial.y + 60);
  await q("undo").tap();
  await ready();
  assert.ok(Math.abs((await mark.boundingBox()).y - initial.y) < 1);
  await q("redo").tap();
  await ready();
  assert.ok((await mark.boundingBox()).y > initial.y + 60);
  await q("remove").tap();
  await ready();
  assert.match(await q("count").textContent(), /普通章 0 页/);
  assert.ok(await q("redo").isDisabled());
  await page.setViewportSize({ width:844, height:390 });
  await q("zoom").selectOption("width");
  assert.ok(await q("zoomIn").isDisabled(), "Fit width is already larger than 300% in landscape");
  await q("zoomOut").tap();
  assert.equal(await q("zoom").inputValue(), "3");
  await q("zoom").selectOption("fit");
  await page.setViewportSize({ width:390, height:844 });
  await q("showSettings").tap();
  await q("seamMode").selectOption("none");
  await ready();
  await q("panelDone").tap();
  assert.ok(await q("save").isDisabled());
  // Moving to a real document must not apply the demonstration stamp.
  await q("pdfFile").setInputFiles(path.join(fixtures, "input.pdf"));
  await q("leaveDialog button[value=discard]").tap();
  await ready();
  assert.equal(await q("activeSeal option").count(), 1);
  assert.equal(await q("seamMode").inputValue(), "all", "Trial settings should not affect actual documents");
  await q("showLibrary").tap();
  const chooser = page.waitForEvent("filechooser");
  await q("importSeal").tap();
  await (await chooser).setFiles(path.join(fixtures, "mark.png"));
  await q("rememberSeal").check();
  await q("sealForm button[value=ok]").tap();
  await ready();
  await q("panelDone").tap();
  await page.reload();
  await ready();
  assert.equal(await q("activeSeal option").count(), 2);
  assert.equal(await q("total").textContent(), "—");
  const savedSeal = await q("activeSeal").inputValue();
  assert.ok(savedSeal);
  await page.setViewportSize({ width:820, height:1180 });
  await q("tryExample").tap();
  await ready();
  assert.equal(await q("activeSeal").inputValue(), "example", "The sample must not use a saved seal");
  await q("pdfFile").setInputFiles(path.join(fixtures, "input.pdf"));
  await ready();
  assert.equal(await q("activeSeal").inputValue(), savedSeal);
  await q("overlays").tap();
  await ready();
  await q("next").tap();
  await q("overlays").tap();
  await ready();
  assert.match(await q("count").textContent(), /普通章 2 页/);
  const downloaded = page.waitForEvent("download");
  await q("save").tap();
  const result = await downloaded;
  assert.equal(await result.failure(), null);
  assert.match(result.suggestedFilename(), /已盖章\.pdf$/);
  await cdp.detach();
}

async function verify(base) {
  const browser = await chromium.launch({ channel: process.env.PAPERSEAL_BROWSER || undefined });
  try {
    const context = await browser.newContext({ serviceWorkers: "block", hasTouch: true });
    const requests = new Set(), errors = [];
    await context.route("**/*", async route => {
      const req = route.request();
      if (!/^https?:/.test(req.url())) return route.continue();
      const relative = req.url().slice(base.length);
      if (!req.url().startsWith(base) || !files.has(relative) || req.method() !== "GET" || req.postData() !== null) {
        errors.push("Unexpected network request: " + req.method() + " " + req.url());
        return route.abort();
      }
      requests.add(relative);
      await route.continue();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on("pageerror", e => errors.push(e.message));
    context.on("response", r => { if (r.status() >= 400) errors.push(r.status() + " " + r.url()); });
    const q = id => page.locator("#" + id);
    const ready = () => q("open:not([disabled])").waitFor();
    async function drop(filename, buffer) {
      await page.evaluate(({ filename, data }) => {
        const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
        const transfer = new DataTransfer();
        transfer.items.add(new File([bytes], filename, { type: "application/pdf" }));
        for (const type of ["dragover", "drop"])
          document.getElementById("stage").dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: transfer }));
      }, { filename, data: buffer.toString("base64") });
    }
    async function unlock(password) {
      await q("passwordDialog").waitFor();
      await q("sourcePass").fill(password);
      await q("passwordForm button[value=ok]").click();
      await ready();
      assert.equal(await q("total").textContent(), "4");
    }
    async function download() {
      const result = page.waitForEvent("download");
      await q("save").click();
      const file = await result;
      await ready();
      assert.match(file.suggestedFilename(), /已盖章\.pdf$/);
      return fs.readFileSync(await file.path());
    }
    try {
      const inputPdf = path.resolve(fixtures, "input.pdf");
      // Drop a real file before any editor modules run, then finish a cold start.
      const cold = await context.newPage();
      let resume;
      const loading = new Promise(resolve => { resume = resolve; });
      await cold.route("**/app.js", async route => { await loading; await route.fallback(); });
      try {
        await cold.goto(base, { waitUntil: "commit" });
        await cold.locator("#openEmpty:disabled").waitFor();
        await dropLocalFiles(cold, [inputPdf]);
        assert.match(await cold.locator("#status").innerText(), /已接收拖入的文件/);
        resume();
        await cold.waitForFunction(() => document.querySelector("#name").textContent === "input.pdf"
          && !document.querySelector("#open").disabled);
        assert.equal(await cold.locator("#total").innerText(), "4");
        assert.equal(cold.url(), base);
      } finally {
        resume();
        await cold.close();
      }

      let startEditor, loadViewer;
      const editorGate = new Promise(resolve => { startEditor = resolve; });
      const viewerGate = new Promise(resolve => { loadViewer = resolve; });
      await page.route("**/app.js", async route => { await editorGate; await route.fallback(); });
      await page.route("**/vendor/pdf.min.mjs", async route => { await viewerGate; await route.fallback(); });
      await page.goto(base, { waitUntil: "commit" });
      await q("openEmpty").waitFor();
      assert.ok(await q("openEmpty").isDisabled());
      assert.ok(await q("open").isDisabled());
      startEditor();
      await ready();
      async function pick(id) {
        const opened = page.waitForEvent("filechooser");
        await q(id).click();
        return opened;
      }
      async function openManager() {
        await q("manageLocalImages").click();
        await q("library").waitFor();
        assert.equal(await q("libraryTitle").innerText(), "管理本地印章");
      }
      const firstPicker = await pick("openEmpty");
      assert.ok(await firstPicker.element().evaluate(el => el.isConnected));
      // Dismissing the system dialog may produce no change event.
      assert.ok(await q("open").isEnabled());
      await (await pick("openEmpty")).setFiles(inputPdf);
      loadViewer();
      await ready();
      assert.equal(await q("name").innerText(), "input.pdf");
      assert.equal(await q("total").innerText(), "4");
      await (await pick("open")).setFiles(inputPdf);
      await ready();
      assert.equal(await q("pdfFile").inputValue(), "");
      await dropLocalFiles(page, [inputPdf, path.resolve(fixtures, "protected.pdf")]);
      assert.match(await q("status").innerText(), /请一次拖入一份 PDF/);
      await dropLocalFiles(page, [path.resolve(fixtures, "mark.png")]);
      assert.match(await q("status").innerText(), /请拖入 PDF/);
      await dropLocalFiles(page, [path.resolve(fixtures, "protected.pdf")]);
      await unlock("paperseal-test");
      const pixels = () => q("canvas").evaluate(el => el.toDataURL());
      const sourcePixels = await pixels();
      const chooser = page.waitForEvent("filechooser");
      await q("importSeal").click();
      await (await chooser).setFiles(path.join(fixtures, "mark.png"));
      await q("sealName").fill("local-secret-seal");
      await q("sealSize").fill("25.4");
      await q("sealForm button[value=ok]").click();
      await ready();
      await q("overlays").click({ position: { x: 55, y: 75 } });
      await ready();
      assert.match(await q("count").innerText(), /普通章 1 页 · 骑缝章 4 页/);
      await openManager();
      assert.ok(await q("emptyLocalImages").isVisible(), "A session-only seal must stay outside the saved library");
      assert.ok(await q("clearLocalImages").isDisabled());
      await q("closeLibrary").click();
      await (await pick("open")).setFiles(inputPdf);
      await q("leaveDialog button[value=cancel]").click();
      await ready();
      assert.equal(await q("name").innerText(), "protected.pdf");
      assert.match(await q("count").innerText(), /普通章 1 页 · 骑缝章 4 页/);
      const vector = await download();
      await drop("roundtrip.pdf", vector);
      await unlock("paperseal-test");
      assert.notEqual(await pixels(), sourcePixels, "The downloaded page must visibly contain the new stamp");
      const text = await page.evaluate(async () => {
        const { editor } = await import("./editor-state.js");
        return (await (await editor.pdf.getPage(1)).getTextContent()).items.map(i => i.str).join("");
      });
      assert.match(text, /Paperseal fixture/);
      await q("overlays").click({ position: { x: 75, y: 95 } });
      await ready();
      await q("outputSettings summary").click();
      await q("outputMode").selectOption("flat");
      await q("dpi").selectOption("72");
      await q("protection").selectOption("new");
      await q("outputPass").fill("local-new-password");
      const flat = await download();
      await drop("raster-copy.pdf", flat);
      await unlock("local-new-password");
      await page.reload();
      await ready();
      assert.equal(await q("activeSeal option").count(), 1);
      assert.equal(await q("total").innerText(), "—");
      assert.ok(!/local-secret|paperseal-test|local-new-password|data:image/.test(await page.evaluate(() => JSON.stringify(localStorage))));
      await q("rememberImages").check();
      const rememberPicker = page.waitForEvent("filechooser");
      await q("importSeal").click();
      await (await rememberPicker).setFiles(path.join(fixtures, "mark.png"));
      await q("sealForm button[value=ok]").click();
      await ready();
      await page.reload();
      await ready();
      assert.equal(await q("activeSeal option").count(), 2);
      const picker = page.waitForEvent("filechooser");
      await q("openEmpty").click();
      await (await picker).setFiles(path.join(fixtures, "input.pdf"));
      await ready();
      await q("extraTools summary").click();
      await q("rememberImages").check();
      await (await pick("signature")).setFiles(path.join(fixtures, "mark.png"));
      await ready();
      await download();
      await page.reload();
      await ready();
      assert.equal(await q("total").innerText(), "—");
      await openManager();
      const rows = q("savedImages .saved-row");
      assert.equal(await rows.count(), 2);
      await rows.locator("img").evaluateAll(imgs => Promise.all(imgs.map(img => img.decode())));
      await rows.filter({hasText: "印章 ·"}).getByRole("button").click();
      await ready();
      assert.equal(await rows.count(), 1);
      assert.match(await rows.innerText(), /签字图片/);
      await q("closeLibrary").click();
      assert.equal(await q("activeSeal option").count(), 1);
      await page.reload();
      await ready();
      await openManager();
      assert.equal(await rows.count(), 1);
      await q("closeLibrary").click();
      await q("rememberImages").check();
      await (await pick("importSeal")).setFiles(path.join(fixtures, "mark.png"));
      await q("sealForm button[value=ok]").click();
      await ready();
      await openManager();
      page.once("dialog", dialog => dialog.dismiss());
      await q("clearLocalImages").click();
      await ready();
      assert.equal(await rows.count(), 2);
      page.once("dialog", dialog => dialog.accept());
      await q("clearLocalImages").click();
      await ready();
      assert.ok(await q("emptyLocalImages").isVisible());
      await page.reload();
      await ready();
      assert.equal(await q("activeSeal option").count(), 1);
      await openManager();
      assert.equal(await rows.count(), 0);
      assert.ok(await q("clearLocalImages").isDisabled());
      await verifyTouch(page, base);
      assert.deepEqual(errors, []);
      assert.ok(requests.has("wasm/paperseal_web_bg.wasm"));
      console.log("PASS", base, "encrypted drag/drop, visible overlay, preserved text, encrypted raster download, local library, phone gestures, undo/redo, tablet export;", requests.size, "static GET paths");
    } catch (error) {
      console.error(await q("status").textContent().catch(() => ""), errors);
      throw error;
    }
  } finally {
    await browser.close();
  }
}

async function main() {
  if (process.argv[2]) return verify(process.argv[2]);
  const types = { ".svg": "image/svg+xml", ".pdf": "application/pdf", ".png": "image/png", ".mjs": "text/javascript", ".js": "text/javascript", ".html": "text/html", ".css": "text/css", ".wasm": "application/wasm" };
  const server = http.createServer((req, res) => {
    const file = req.url.startsWith("/paperseal/") && files.get(req.url.slice("/paperseal/".length));
    if (!file || req.method !== "GET") { res.writeHead(404).end(); return; }
    res.setHeader("Content-Type", types[path.extname(file)] || "application/octet-stream");
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    await verify("http://127.0.0.1:" + server.address().port + "/paperseal/");
  } finally {
    server.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
