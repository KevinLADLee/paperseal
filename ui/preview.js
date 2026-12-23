import { $, clamp, editor, labels } from "./editor-state.js";
import { controls, status } from "./controls.js";
import { isWeb } from "./platform.js";

let renderVersion = 0,
  rendering = null;

export function cancelRender() {
  ++renderVersion;
  rendering?.cancel();
}

export function drawOverlays() {
  const layer = $("overlays");
  layer.replaceChildren();
  if (!editor.pdf) return;
  const page = editor.pages[editor.current];
  for (const p of editor.placements.filter((p) => p.page === editor.current)) {
    const el = document.createElement("div");
    el.className = "mark" + (editor.selected === p.mark ? " selected" : "");
    el.dataset.mark = p.mark;
    el.placement = p;
    el.setAttribute("aria-label", labels[editor.marks[p.mark].kind]);
    Object.assign(el.style, {
      left: (100 * p.x) / page.width + "%",
      top: (100 * p.y) / page.height + "%",
      width: (100 * p.width) / page.width + "%",
      height: (100 * p.height) / page.height + "%",
    });
    const img = document.createElement("img");
    img.alt = "";
    img.draggable = false;
    img.src = editor.assets[editor.marks[p.mark].asset].url;
    if (p.vertical_slice) {
      img.style.width = "100%";
      img.style.height = 100 / (p.end - p.start) + "%";
      img.style.top = (-100 * p.start) / (p.end - p.start) + "%";
      img.style.left = "0";
    } else {
      img.style.width = 100 / (p.end - p.start) + "%";
      img.style.left = (-100 * p.start) / (p.end - p.start) + "%";
    }
    el.append(img);
    layer.append(el);
  }
}

function viewportCenter() {
  const r = $("paper").getBoundingClientRect(),
    s = $("stage").getBoundingClientRect();
  return [
    clamp((s.left + s.width / 2 - r.left) / r.width),
    clamp((s.top + s.height / 2 - r.top) / r.height),
  ];
}

export function fitScales(meta) {
  const stage = $("stage");
  const style = isWeb && getComputedStyle(stage);
  const insetX = isWeb ? parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) : 68;
  const insetY = isWeb ? parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) : 54;
  const width = (stage.clientWidth - insetX) / meta.width;
  return { width, fit: Math.min(width, (stage.clientHeight - insetY) / meta.height) };
}

export async function render(center) {
  if (!editor.pdf) return;
  const version = ++renderVersion;
  rendering?.cancel();
  try {
    const page = await editor.pdf.getPage(editor.current + 1);
    if (version !== renderVersion) return;
    const meta = editor.pages[editor.current],
      stage = $("stage");
    const { width, fit } = fitScales(meta);
    const mode = $("zoom").value;
    const displayScale = Math.max(
      isWeb ? 1 / Math.max(meta.width, meta.height) : 0.05,
      mode === "width" ? width : fit * (Number(mode) || 1)
    );
    const paper = $("paper");
    paper.dataset.page = editor.current;
    paper.hidden = false;
    $("empty").hidden = true;
    paper.style.width = meta.width * displayScale + "px";
    paper.style.height = meta.height * displayScale + "px";
    if (Array.isArray(center)) {
      const r = paper.getBoundingClientRect(),
        s = stage.getBoundingClientRect();
      stage.scrollBy(
        r.left + r.width * center[0] - s.left - s.width / 2,
        r.top + r.height * center[1] - s.top - s.height / 2
      );
    }
    // A separate canvas also isolates cancelled renders while rapidly paging.
    const canvas = document.createElement("canvas");
    canvas.id = "canvas";
    // Limit the preview bitmap on mobile without changing paper or stamp coordinates.
    const ratio = Math.min(window.devicePixelRatio || 1, isWeb ? 3 : 2);
    let bitmapScale = displayScale * ratio;
    if (isWeb) {
      bitmapScale = Math.min(
        bitmapScale,
        4096 / Math.max(meta.width, meta.height),
        Math.sqrt(8_000_000 / (meta.width * meta.height))
      );
    }
    const viewport = page.getViewport({ scale: bitmapScale });
    canvas.width = Math.max(1, Math.ceil(viewport.width));
    canvas.height = Math.max(1, Math.ceil(viewport.height));
    $("canvas").replaceWith(canvas);
    drawOverlays();
    const task = page.render({ canvasContext: canvas.getContext("2d"), viewport });
    rendering = task;
    await task.promise;
  } catch (e) {
    if (version === renderVersion && e.name !== "RenderingCancelledException")
      status("预览失败：" + e.message, true);
  }
}

function navigate(n) {
  if (!editor.pdf || editor.busy) return;
  editor.current = Math.max(0, Math.min(editor.pages.length - 1, n));
  $("stage").scrollTo(0, 0);
  if (!editor.placements.some((p) => p.mark === editor.selected && p.page === editor.current))
    editor.selected = -1;
  controls();
  render();
}

export function bindPreview() {
  $("zoom").onchange = () => render(viewportCenter());
  $("first").onclick = () => navigate(0);
  $("prev").onclick = () => navigate(editor.current - 1);
  $("next").onclick = () => navigate(editor.current + 1);
  $("last").onclick = () => navigate(editor.pages.length - 1);
  $("page").onchange = (e) => navigate((parseInt(e.target.value, 10) || 1) - 1);
  let resizeTimer;
  new ResizeObserver(() => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(render, 90);
  }).observe($("stage"));
}
