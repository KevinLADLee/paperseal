import { $, editor, invoke, labels, rememberSetup } from "./editor-state.js";
import { controls, status, syncSetup, work } from "./controls.js";
import { drawOverlays, render } from "./preview.js";
import { defaults, documentStamps, makeStamp } from "./classic.js";
import { targetPages, horizontalEdge, defaultStyle, styledImage } from "./stamp-options.js";

export function snapshot() {
  const { marks, selected, current, classic } = editor;
  return { marks, selected, current, classic };
}

export async function change(next, focus, record = true, nextSetup = editor.classic) {
  const plan = await invoke("plan", { pages: editor.pages, marks: next });
  if (record) {
    editor.history.push(snapshot());
    editor.redo.length = 0;
    if (editor.history.length > 100) editor.history.shift();
  }
  editor.marks = next;
  editor.placements = plan;
  editor.selected = focus;
  editor.classic = nextSetup;
  drawOverlays();
  controls();
}

export async function applySetup(next, focusKind, record = true) {
  if (editor.pdf) {
    const automatic = await documentStamps(next, editor.pages.length, editor.assets);
    if (automatic.length && !next.primary) next = { ...next, primary: next.image };
    if (!automatic.length) next = { ...next, primary: null };
    const focus = automatic.findIndex((m) => m.kind === focusKind);
    await change([...automatic, ...editor.marks.filter((m) => !m.classic)], focus, record, next);
  } else {
    editor.classic = next;
    controls();
  }
  if (editor.repeat && (!editor.brush || editor.brush.classic))
    editor.brush = next.image ? await makeStamp(next, editor.assets) : null;
  rememberSetup();
}

export function setRepeat(on) {
  editor.repeat = on;
  const mark = editor.marks[editor.selected];
  editor.brush = on && mark && !mark.seam ? mark : null;
  controls();
}

export function modify(patch) {
  return change(
    editor.marks.map((m, i) => (i === editor.selected ? { ...m, ...patch } : m)),
    editor.selected
  );
}

export function bindMarkEditor() {
  for (const key of Object.keys(defaults))
    $(key).onchange = (e) => {
      const el = e.target;
      if (!el.reportValidity()) {
        syncSetup();
        return;
      }
      const value =
        el.type === "checkbox" ? el.checked : el.type === "number" ? el.valueAsNumber : el.value;
      work(() => applySetup({ ...editor.classic, cfg: { ...editor.classic.cfg, [key]: value } }));
    };
  $("seamPick").onchange = (e) => {
    const seamPages = editor.classic.seamPages.filter((n) => n !== editor.current);
    if (e.target.checked) seamPages.push(editor.current);
    work(() => applySetup({ ...editor.classic, seamPages }, "seam"));
  };
  $("repeat").onclick = () =>
    work(async () => {
      setRepeat(!editor.repeat);
      if (editor.repeat && !editor.brush && editor.classic.image)
        editor.brush = await makeStamp(editor.classic, editor.assets);
    });
  $("settings").onclick = () => {
    const m = editor.marks[editor.selected],
      style = m.style || defaultStyle;
    $("settingsTitle").textContent = labels[m.kind] + " · 页码与外观";
    $("scope").options[0].disabled = m.seam;
    $("scope").value = m.scope || (m.seam ? "all" : "current");
    $("range").value = m.range || "";
    $("rangeRow").hidden = $("scope").value !== "custom";
    $("seamSettings").hidden = !m.seam;
    $("seamSettings").disabled = !m.seam;
    $("edge").value = m.edge || "right";
    $("limit").value = m.limit ?? defaults.seamLimit;
    $("along").value = Number((100 * (horizontalEdge(m.edge) ? m.x : m.y)).toFixed(3));
    for (const key of ["angle", "crop", "opacity", "tolerance"]) $(key).value = style[key];
    $("white").checked = style.white;
    $("toleranceRow").hidden = !style.white;
    $("settingsError").textContent = "";
    $("markSettings").showModal();
  };
  $("scope").onchange = () => {
    $("rangeRow").hidden = $("scope").value !== "custom";
  };
  $("white").onchange = () => {
    $("toleranceRow").hidden = !$("white").checked;
  };
  $("cancelSettings").onclick = () => $("markSettings").close();
  $("markForm").onsubmit = (e) => {
    e.preventDefault();
    work(async () => {
      try {
        const m = editor.marks[editor.selected],
          scope = $("scope").value,
          range = $("range").value;
        const targets = targetPages(scope, range, editor.current, editor.pages.length);
        if (!targets.length) throw Error("当前文档中没有符合条件的页面");
        if (m.seam && targets.length < 2) throw Error("骑缝章至少需要两个目标页");
        const style = {
          angle: $("angle").valueAsNumber,
          crop: $("crop").value,
          opacity: $("opacity").valueAsNumber,
          white: $("white").checked,
          tolerance: Number($("tolerance").value),
        };
        const edge = $("edge").value,
          limit = Number($("limit").value);
        const original = m.original ?? m.asset;
        const turns = m.seam && horizontalEdge(edge);
        const key = JSON.stringify([original, style, turns]);
        let asset = editor.assets.findIndex((item) => item.key === key);
        if (asset < 0) {
          const result = await styledImage(editor.assets[original].url, style, turns);
          asset = editor.assets.length;
          editor.assets.push({ ...result, key });
        }
        const { aspect, scale } = editor.assets[asset];
        const patch = {
          original,
          asset,
          style,
          aspect,
          scale,
          targets,
          scope,
          range,
          edge,
          limit,
          page: targets[0],
        };
        if (m.seam) {
          const fraction = Number($("along").value) / 100;
          if (turns) patch.x = fraction;
          else patch.y = fraction;
        }
        await modify(patch);
        if (editor.repeat && !m.seam) editor.brush = editor.marks[editor.selected];
        $("markSettings").close();
        if (!targets.includes(editor.current)) {
          editor.current = targets[0];
          await render();
        }
        status("已应用到 " + targets.length + " 页，可翻页检查");
      } catch (err) {
        $("settingsError").textContent = String(err.message || err);
      }
    });
  };
  $("mm").onchange = (e) => {
    if (editor.marks[editor.selected]?.kind !== "signature") return;
    const mm = Number(e.target.value);
    work(async () => {
      await modify({ mm });
      if (editor.repeat && !editor.marks[editor.selected].seam)
        editor.brush = editor.marks[editor.selected];
    });
  };
}
