import { $, clamp, editor, rememberSetup, usingOtherSeal } from "./editor-state.js";
import { controls, status, work } from "./controls.js";
import { drawOverlays, render } from "./preview.js";
import { applySetup, change, modify, setRepeat } from "./mark-editor.js";
import { scopePages, makeStamp } from "./classic.js";
import { horizontalEdge } from "./stamp-options.js";
import { populateSealList } from "./image-library-ui.js";

let drag = null,
  placingClicks = false;
const pendingClicks = [];

const layer = $("overlays");

function removeSelected() {
  if (!editor.marks[editor.selected] || drag) return;
  if (editor.marks[editor.selected].classic) {
    if (editor.marks[editor.selected].seam) {
      work(() => applySetup({ ...editor.classic, cfg: { ...editor.classic.cfg, seamMode: "none" } }));
      return;
    }
    const points = { ...editor.classic.points };
    delete points[editor.current];
    work(() =>
      applySetup({
        ...editor.classic,
        points,
        excluded: [...editor.classic.excluded.filter((n) => n !== editor.current), editor.current],
      })
    );
    return;
  }
  work(() =>
    change(
      editor.marks.filter((_, i) => i !== editor.selected),
      -1
    )
  );
}

function pointer(e) {
  const rect = $("overlays").getBoundingClientRect(),
    p = editor.pages[editor.current];
  return [
    ((e.clientX - rect.left) * p.width) / rect.width,
    ((e.clientY - rect.top) * p.height) / rect.height,
  ];
}

function enqueueStamp(e) {
  const [cx, cy] = pointer(e),
    page = editor.pages[editor.current];
  const width = ((editor.brush.mm * 72) / 25.4) * (editor.brush.scale || 1),
    height = width / editor.brush.aspect;
  pendingClicks.push({
    ...editor.brush,
    classic: false,
    targets: [editor.current],
    scope: "current",
    positions: {},
    page: editor.current,
    x: clamp((cx - width / 2) / (page.width - width || 1)),
    y: clamp((cy - height / 2) / (page.height - height || 1)),
  });
  if (placingClicks) return;
  placingClicks = true;
  work(async () => {
    try {
      while (pendingClicks.length)
        await change([...editor.marks, pendingClicks.shift()], editor.marks.length);
    } finally {
      placingClicks = false;
      pendingClicks.length = 0;
    }
  });
}
function pinPosition(x, y) {
  const point = [x, y];
  const seamPages =
    editor.classic.cfg.seamMode === "custom" && !editor.classic.seamPages.includes(editor.current)
      ? [...editor.classic.seamPages, editor.current]
      : editor.classic.seamPages;
  return applySetup(
    {
      ...editor.classic,
      points: { ...editor.classic.points, [editor.current]: point },
      fallback: point,
      seamPages,
      excluded: editor.classic.excluded.filter((n) => n !== editor.current),
    },
    "stamp"
  );
}
async function clickPreview(cx, cy) {
  if (editor.nextClickAdds || usingOtherSeal()) {
    const stamp = await makeStamp(editor.classic, editor.assets),
      p = editor.pages[editor.current];
    const width = ((stamp.mm * 72) / 25.4) * stamp.scale,
      height = width / stamp.aspect;
    const x = clamp((cx - width / 2) / (p.width - width || 1)),
      y = clamp((cy - height / 2) / (p.height - height || 1));
    await change(
      [...editor.marks, { ...stamp, classic: false, page: editor.current, x, y }],
      editor.marks.length
    );
    editor.nextClickAdds = false;
    return;
  }
  const { normalMode, seamMode } = editor.classic.cfg;
  if (
    normalMode === "none" ||
    (normalMode !== "custom" &&
      !scopePages(normalMode, editor.pages.length, []).includes(editor.current))
  ) {
    if (seamMode === "custom" && !editor.classic.seamPages.includes(editor.current))
      await applySetup(
        { ...editor.classic, seamPages: [...editor.classic.seamPages, editor.current] },
        "seam"
      );
    return;
  }
  const m = await makeStamp(editor.classic, editor.assets),
    page = editor.pages[editor.current];
  const width = ((m.mm * 72) / 25.4) * m.scale,
    height = width / m.aspect;
  await pinPosition(
    clamp((cx - width / 2) / (page.width - width || 1)),
    clamp((cy - height / 2) / (page.height - height || 1))
  );
}

function move(e) {
  if (!drag || drag.id !== e.pointerId) return;
  const [x, y] = pointer(e),
    { p, dx, dy } = drag,
    page = editor.pages[editor.current];
  drag.x = clamp((x - dx) / (page.width - p.width || 1));
  drag.y = clamp((y - dy) / (page.height - p.height || 1));
  const mark = editor.marks[p.mark];
  if (mark.seam) {
    const horizontal = horizontalEdge(mark.edge);
    const travel = horizontal ? page.width - p.width : page.height - p.height;
    const available = travel - p.lane_step;
    const offset = (p.group % 2) * p.lane_step;
    const initial = horizontal ? mark.x : mark.y;
    drag.along = available > 0 ? clamp(((horizontal ? x - dx : y - dy) - offset) / available) : initial;
    // A junction page shows two slices of the same mark. Move both together.
    for (const el of layer.querySelectorAll(".selected")) {
      const part = el.placement;
      const pos = drag.along * available + (part.group % 2) * part.lane_step;
      if (horizontal) el.style.left = (100 * pos) / page.width + "%";
      else el.style.top = (100 * pos) / page.height + "%";
    }
    return;
  }
  const el = layer.querySelector(".selected");
  el.style.left = (100 * drag.x * (page.width - p.width)) / page.width + "%";
  el.style.top = (100 * drag.y * (page.height - p.height)) / page.height + "%";
}

export function bindPlacement() {
  layer.tabIndex = -1;
  $("remove").onclick = removeSelected;
  document.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.isComposing || document.querySelector("dialog[open]")) return;
    if (e.key === "Escape" && editor.repeat) {
      setRepeat(false);
      e.preventDefault();
      return;
    }
    if (e.key !== "Delete" || e.repeat || editor.busy || !editor.marks[editor.selected]) return;
    if (e.target.isContentEditable || e.target.closest?.("input, textarea, select")) return;
    e.preventDefault();
    removeSelected();
  });
  $("undo").onclick = () =>
    work(async () => {
      const last = editor.history.at(-1);
      if (!last) return;
      editor.current = last.current;
      await change(last.marks, last.selected, false, { ...last.classic, image: editor.classic.image });
      editor.history.pop();
      editor.nextClickAdds = false;
      if (editor.repeat && editor.brush?.classic)
        editor.brush = editor.classic.image ? await makeStamp(editor.classic, editor.assets) : null;
      populateSealList();
      rememberSetup();
      await render();
      status("已撤销上一步");
    });
  layer.onpointerdown = (e) => {
    if (
      (editor.busy && !placingClicks) ||
      drag ||
      e.button !== 0 ||
      !editor.pdf ||
      layer.parentElement.dataset.page !== String(editor.current)
    )
      return;
    layer.focus({ preventScroll: true });
    if (editor.repeat) {
      if (editor.brush) enqueueStamp(e);
      return;
    }
    if (editor.busy) return;
    const hit = e.target.closest(".mark");
    if (hit) editor.selected = Number(hit.dataset.mark);
    const p =
      hit?.placement ??
      editor.placements.find((p) => p.page === editor.current && p.mark === editor.selected);
    if (
      !hit &&
      editor.classic.image &&
      (editor.nextClickAdds || !p || editor.marks[editor.selected].classic)
    ) {
      const point = pointer(e);
      work(() => clickPreview(...point));
      return;
    }
    if (!p) return;
    drawOverlays();
    controls();
    const [x, y] = pointer(e);
    drag = { p, dx: hit ? x - p.x : p.width / 2, dy: hit ? y - p.y : p.height / 2, id: e.pointerId };
    layer.setPointerCapture(e.pointerId);
    move(e);
  };
  layer.onpointermove = move;
  layer.onpointercancel = () => {
    drag = null;
    drawOverlays();
  };
  layer.onpointerup = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    move(e);
    const { x, y, along } = drag;
    drag = null;
    const m = editor.marks[editor.selected];
    if (m.seam) {
      const axis = horizontalEdge(m.edge) ? "x" : "y";
      if (Math.abs(along - m[axis]) > 1e-7) {
        if (m.classic)
          work(() =>
            applySetup(
              {
                ...editor.classic,
                cfg: { ...editor.classic.cfg, seamAlong: Number((along * 100).toFixed(3)) },
              },
              "seam"
            )
          );
        else work(() => modify({ [axis]: along }));
      }
      return;
    }
    if (m.classic) {
      const previous = m.positions[editor.current] || [m.x, m.y];
      if (Math.abs(previous[0] - x) + Math.abs(previous[1] - y) > 1e-7) work(() => pinPosition(x, y));
      return;
    }
    const previous = m.positions?.[editor.current] || [m.x, m.y];
    if (Math.abs(previous[0] - x) + Math.abs(previous[1] - y) > 1e-7) {
      const patch =
        !m.seam && m.targets?.length > 1
          ? { positions: { ...m.positions, [editor.current]: [x, y] } }
          : { x, y, positions: {} };
      work(() => modify(patch));
    }
  };
  layer.ondblclick = (e) => {
    if (
      editor.busy ||
      editor.repeat ||
      !editor.marks[editor.selected]?.classic ||
      editor.marks[editor.selected].seam
    )
      return;
    const [x, y] = pointer(e),
      p = editor.placements.find((p) => p.page === editor.current && p.mark === editor.selected);
    if (p && x >= p.x && x <= p.x + p.width && y >= p.y && y <= p.y + p.height) removeSelected();
  };
}
