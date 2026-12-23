import { $, editor, labels, usingOtherSeal } from "./editor-state.js";
import { defaults } from "./classic.js";
import { isWeb } from "./platform.js";

export function status(message, error = false) {
  $("status").textContent = message;
  $("status").title = message;
  $("status").classList.toggle("error", error);
}

export async function work(fn) {
  if (editor.busy) return;
  editor.busy = true;
  controls();
  try {
    await fn();
  } catch (e) {
    status(String(e.message || e), true);
  } finally {
    editor.busy = false;
    controls();
  }
}

export function syncSetup() {
  for (const key of Object.keys(defaults)) {
    const el = $(key);
    if (el.type === "checkbox") el.checked = editor.classic.cfg[key];
    else el.value = editor.classic.cfg[key];
    el.disabled = editor.busy;
  }
  $("calibrate").disabled = editor.busy || !editor.classic.image;
  $("replacePrimary").hidden = !usingOtherSeal();
  $("replacePrimary").disabled = editor.busy;
  $("classicTolerance").hidden = !editor.classic.cfg.stampWhite;
  $("seamPickRow").hidden = editor.classic.cfg.seamMode !== "custom";
  $("seamPick").disabled = !editor.pdf || editor.busy;
  $("seamPick").checked = editor.classic.seamPages.includes(editor.current);
  $("pickCount").textContent = "（已选 " + editor.classic.seamPages.length + " 页，至少两页）";
  $("activeSeal").value = editor.classic.image ? String(editor.classic.image.id) : "";
  for (const key of ["importSeal", "manageLocalImages", "activeSeal", "outputMode"])
    $(key).disabled = editor.busy;
  if (!isWeb) {
    $("folder").disabled = $("destination").disabled = editor.busy;
    $("destination").value = editor.destination;
    $("folderPath").hidden = editor.destination !== "folder";
    $("folderPath").textContent = $("folderPath").title = editor.folderPath;
  }
  $("classicHint").textContent = !editor.classic.image
    ? "从印章图片列表选择常用章，或点「导入」。"
    : usingOtherSeal()
      ? "当前主章为「" +
        editor.classic.primary.name +
        "」。点击预览可追加「" +
        editor.classic.image.name +
        "」。"
      : editor.classic.cfg.normalMode === "custom"
        ? "在预览中点击盖章位置。同页再点可移位，双击普通章可清除本页点位。"
        : editor.classic.cfg.normalMode === "none"
          ? "普通章已关闭。可翻页检查骑缝章。"
          : "点击预览可调整普通章位置。已单独定位的页会保留各自的位置。";
}

export function controls() {
  syncSetup();
  const active = Boolean(editor.pdf) && !editor.busy;
  for (const id of ["open", "openEmpty"]) $(id).disabled = editor.busy;
  for (const id of ["stamp", "signature", "page"]) $(id).disabled = !active;
  $("zoom").disabled = !active;
  $("seam").disabled = !active || editor.pages.length < 2;
  $("seam").title = "添加后可设置页边、页码、沿边位置和最大分割数";
  $("save").disabled = !active || !editor.marks.length;
  if (!isWeb) $("openOutput").disabled = editor.busy || !editor.hasSavedCopy;
  $("undo").disabled = !active || !editor.history.length;
  $("repeat").disabled = !active;
  $("repeat").setAttribute("aria-pressed", String(editor.repeat));
  $("repeat").textContent = editor.repeat ? "退出连续签章" : "连续签章";
  $("repeatHint").hidden = !editor.repeat;
  $("repeatHint").textContent = editor.brush
    ? "每点击一次放置一枚" + labels[editor.brush.kind] + "，可翻页。Esc 退出。"
    : "请选择印章或签字图片，再点击页面。Esc 退出。";
  $("overlays").classList.toggle("repeating", editor.repeat && Boolean(editor.brush));
  $("first").disabled = $("prev").disabled = !active || editor.current === 0;
  $("last").disabled = $("next").disabled = !active || editor.current + 1 === editor.pages.length;
  $("total").textContent = editor.pdf ? editor.pages.length : "—";
  $("page").value = editor.current + 1;
  $("page").max = editor.pages.length;
  const seam = editor.marks.find((m) => m.classic && m.seam),
    regular = editor.marks.find((m) => m.classic && !m.seam);
  const extras = editor.marks.filter((m) => !m.classic).length;
  $("count").textContent = editor.pdf
    ? "普通章 " +
      (regular?.targets.length || 0) +
      " 页 · 骑缝章 " +
      (seam?.targets.length || 0) +
      " 页" +
      (extras ? " · 追加 " + extras + " 项" : "")
    : "";
  if (seam) {
    const index = editor.marks.indexOf(seam);
    const here = editor.placements.filter((p) => p.mark === index && p.page === editor.current);
    if (here.length === 2)
      $("count").textContent +=
        " · 本页衔接第 " + (here[0].group + 1) + "、" + (here[1].group + 1) + " 组";
  }
  const mark = editor.marks[editor.selected];
  $("selection").hidden = !mark || mark.classic;
  if (mark && !mark.classic) {
    $("selectedTitle").textContent = labels[mark.kind];
    $("mm").value = mark.mm;
    $("mm").disabled = !active || mark.kind !== "signature";
    $("remove").disabled = $("settings").disabled = !active;
    $("moveHint").hidden = editor.repeat;
    $("moveHint").textContent = mark.seam
      ? "沿页边拖动可调整整组位置；宽度指原始完整印章。"
      : "拖动标记可调整当前页的位置。";
  }
  if (isWeb) document.dispatchEvent(new Event("paperseal:controls"));
}
