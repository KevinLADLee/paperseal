import "./app.js";
import { $, editor, usingOtherSeal } from "./editor-state.js";
import { work } from "./controls.js";
import { openPdf } from "./document-actions.js";
import { fitScales } from "./preview.js";

const compact = matchMedia("(max-width:860px), (max-height:500px)");
const sheet = $("sheet");
const body = document.body;
const ranges = [
  [$("opacityRange"), $("stampOpacity")],
  [$("angleRange"), $("stampAngle")],
];

function syncRange(range, field) {
  range.value = field.value;
  const fraction = (range.valueAsNumber - Number(range.min)) / (range.max - range.min);
  range.style.setProperty("--value", fraction * 100 + "%");
}

function syncWorkspace() {
  const { pdf, busy, selected, marks, classic, repeat } = editor;
  const active = pdf && !busy;
  body.classList.toggle("loaded", Boolean(pdf));
  body.classList.toggle("has-seal", Boolean(classic.image));
  $("tryExample").disabled = busy;
  $("remove").disabled = !active || !marks[selected];
  $("redo").disabled = !active || !editor.redo.length;
  $("expand").disabled = !active;
  $("rememberImages").disabled = busy;
  syncZoom();
  $("activeSeal").closest(".seal-list").hidden = $("activeSeal").options.length < 2;
  const seal = classic.image;
  $("currentSeal").textContent = seal?.name || "请选择印章";
  $("sealDetails").textContent = seal ? seal.mm + " mm · " +
    (seal.example ? "示例印章" : typeof seal.id === "number" ? "已保存在本机" : "仅本次使用") : "";
  const thumb = $("thumbnail");
  thumb.hidden = !classic.image;
  if (seal && thumb.getAttribute("src") !== seal.url) thumb.src = seal.url;
  if (!classic.image) thumb.removeAttribute("src");
  $("calibrate").disabled = busy || !classic.image || Boolean(classic.image.example);
  for (const [range, field] of ranges) {
    range.disabled = busy;
    syncRange(range, field);
  }
  $("classicHint").hidden = repeat;
  if (!classic.image) $("classicHint").textContent = "在印章库导入或选择一枚印章";
  else if (!usingOtherSeal() && classic.cfg.normalMode === "custom")
    $("classicHint").textContent = "轻点页面盖章，拖动印章调整位置";
  if (repeat) $("repeatHint").textContent = editor.brush ? "连续签章中，每次点击放置一枚" : "请选择印章或签字图片";
}

function showPanel(panel) {
  sheet.dataset.panel = panel;
  $("panelTitle").textContent = panel === "library" ? "印章库" : "盖章设置";
  sheet.append($("panels"));
  sheet.showModal();
  sheet.querySelector(".panel-body").scrollTop = 0;
}
$("showLibrary").onclick = () => showPanel("library");
$("showSettings").onclick = () => showPanel("settings");
$("panelDone").onclick = $("panelClose").onclick = () => sheet.close();
sheet.onclose = () => document.querySelector("aside").prepend($("panels"));
sheet.onclick = (e) => {
  if (e.target === sheet) sheet.close();
};
for (const button of document.querySelectorAll("[data-dialog]"))
  button.onclick = () => $(button.dataset.dialog).showModal();

function toggleFocus(on) {
  body.classList.toggle("focus", on);
  $("expand").setAttribute("aria-pressed", String(on));
  $("expand").title = on ? "退出专注预览 (Esc)" : "专注预览";
}
$("expand").onclick = () => toggleFocus(!body.classList.contains("focus"));
compact.addEventListener("change", () => {
  if (sheet.open) sheet.close();
  toggleFocus(false);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector("dialog[open]")) toggleFocus(false);
});

function zoomLevel() {
  if ($("zoom").value !== "width" || !editor.pdf) return Number($("zoom").value) || 1;
  const { width, fit } = fitScales(editor.pages[editor.current]);
  return width / fit;
}
function syncZoom() {
  const level = zoomLevel();
  $("zoomOut").disabled = !editor.pdf || editor.busy || level <= 0.75;
  $("zoomIn").disabled = !editor.pdf || editor.busy || level >= 3;
}
function zoomBy(direction) {
  const levels = [0.75, 1, 1.25, 1.5, 2, 3];
  const zoom = $("zoom");
  const current = zoomLevel();
  const next = direction > 0 ? levels.find(n => n > current) ?? 3 : levels.findLast(n => n < current) ?? 0.75;
  zoom.value = next === 1 ? "fit" : String(next);
  zoom.dispatchEvent(new Event("change"));
}
$("zoomIn").onclick = () => zoomBy(1);
$("zoomOut").onclick = () => zoomBy(-1);
$("zoom").addEventListener("change", syncZoom);
new ResizeObserver(syncZoom).observe($("stage"));
for (const [range, field] of ranges) {
  range.oninput = () => {
    field.value = range.value;
    syncRange(range, field);
  };
  // Commit once on release so a slider gesture is one undo step.
  range.onchange = () => field.dispatchEvent(new Event("change"));
}

// Use the normal file and PDF pipeline, without adding the sample to IndexedDB.
$("tryExample").onclick = () => work(async () => {
  const [pdf, stamp] = await Promise.all([fetch("./example.pdf"), fetch("./example.png")]);
  if (!pdf.ok || !stamp.ok) throw Error("示例加载失败，请稍后再试");
  const image = await stamp.blob();
  const url = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(image);
  });
  await openPdf(new File([await pdf.blob()], "设计服务协议（示例）.pdf", { type:"application/pdf" }), {
    name:"纸印示例专用章", mm:42, aspect:1, url, id:"example", group:"stamp", example:true,
  });
});

const status = $("status");
let dismiss;
new MutationObserver(() => {
  clearTimeout(dismiss);
  status.hidden = status.textContent === "就绪";
  if (!status.hidden) dismiss = setTimeout(() => { status.hidden = true; }, status.classList.contains("error") ? 6500 : 2800);
}).observe(status, { childList:true });
document.addEventListener("paperseal:controls", syncWorkspace);
syncWorkspace();
