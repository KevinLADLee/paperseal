// Run against built static assets: node web/tests/themes.cjs http://127.0.0.1:4176/
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");

async function verify(browser, base, viewport, blocked) {
  const mobile = viewport.width < 600;
  const page = await browser.newPage({ viewport, isMobile: mobile, hasTouch: mobile });
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const activate = selector => mobile ? page.locator(selector).tap() : page.locator(selector).click();
  const ready = () => page.waitForFunction(() => !document.querySelector("#open").disabled);
  const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
  const pixels = () => page.locator("#canvas").evaluate(canvas => canvas.toDataURL());
  const mark = page.locator("#overlays .mark.selected");

  async function switchTheme() {
    const next = await theme() === "supabase" ? "vercel" : "supabase";
    await activate('header button[data-dialog="themes"]');
    await activate(`dialog#themes button[value="${next}"]`);
    await page.locator("dialog#themes").waitFor({ state: "hidden" });
    assert.equal(await theme(), next);
    if (!blocked) assert.equal(await page.evaluate(() => localStorage.getItem("paperseal.theme")), next);
    return next;
  }

  try {
    if (blocked) {
      await page.addInitScript(() => {
        Object.defineProperty(window, "localStorage", {
          get() { throw new DOMException("Storage disabled", "SecurityError"); },
        });
      });
    }
    await page.goto(base);
    await ready();
    const chosen = await switchTheme();
    await page.reload();
    await ready();
    if (!blocked) assert.equal(await theme(), chosen, "Theme lost on reload");

    await activate("#tryExample");
    await ready();
    await activate("#overlays");
    await ready();
    await mark.waitFor();
    const initial = await mark.boundingBox();
    const original = await pixels();
    await switchTheme();
    assert.ok(await pixels() === original, "Theme changed the PDF canvas");
    assert.deepEqual(await mark.boundingBox(), initial, "Theme moved the stamp");
    assert.deepEqual(errors, []);
    console.log("PASS themes", viewport, blocked ? "storage blocked" : "storage enabled");
  } finally {
    await page.close();
  }
}

async function main(base) {
  assert.ok(base, "Pass the URL of the PaperSeal web app");
  const browser = await chromium.launch({ channel: process.env.PAPERSEAL_BROWSER || undefined });
  try {
    for (const [width, height] of [[390, 844], [320, 640], [1440, 900]]) {
      for (const blocked of [false, true]) await verify(browser, base, { width, height }, blocked);
    }
  } finally {
    await browser.close();
  }
}

main(process.argv[2]).catch(error => { console.error(error); process.exitCode = 1; });
