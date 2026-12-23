import { $, editor, invoke, preferences, rememberSetup } from "./editor-state.js";
import { controls, status, work } from "./controls.js";
import { cancelRender, render } from "./preview.js";
import { applySetup } from "./mark-editor.js";
import { emptyPageSettings } from "./classic.js";
import { rasterPages } from "./stamp-options.js";
import { isWeb, listenForFiles } from "./platform.js";
import { prepareDocumentSeal } from "./image-library-ui.js";

let sourceId = null,
  savedState = "[]",
  inputPassword = "",
  signedFields = false;

async function chooseFolder() {
  const picked = await invoke("choose_output_dir");
  if (picked) {
    editor.folderPath = picked;
    editor.destination = "folder";
  }
}

export async function openPdf(droppedPath = null, exampleSeal = null) {
  if (!droppedPath && !(await mayLeave())) return;
  const opened = await invoke("open_pdf", { droppedPath });
  if (!opened) return;
  let nextPdf,
    accepted = false;
  try {
    if (droppedPath && !(await mayLeave())) return;
    status("正在读取 " + opened.name);
    const { getDocument, GlobalWorkerOptions } = await import("./vendor/pdf.min.mjs");
    GlobalWorkerOptions.workerSrc = new URL("./vendor/pdf.worker.min.mjs", import.meta.url).href;
    const bytes = opened.bytes ?? Uint8Array.from(atob(opened.data), (c) => c.charCodeAt(0));
    const base = new URL("./vendor/", import.meta.url).href;
    const task = getDocument({
      data: bytes,
      cMapUrl: base + "cmaps/",
      cMapPacked: true,
      standardFontDataUrl: base + "standard_fonts/",
      isEvalSupported: false,
    });
    let password = "";
    const cancelled = new Promise((_, reject) => {
      task.onPassword = (retry, reason) => {
        const dialog = $("passwordDialog");
        $("passTitle").textContent = reason === 2 ? "密码不正确，请重试" : "请输入 PDF 打开密码";
        $("sourcePass").value = "";
        dialog.returnValue = "";
        dialog.onclose = () => {
          if (dialog.returnValue === "ok") {
            password = $("sourcePass").value;
            $("sourcePass").value = "";
            retry(password);
          } else {
            $("sourcePass").value = "";
            reject(Error("已取消打开 PDF"));
            task.destroy().catch(() => {});
          }
        };
        dialog.showModal();
        $("sourcePass").focus();
      };
    });
    nextPdf = await Promise.race([task.promise, cancelled]);
    const nextPages = [];
    for (let n = 1; n <= nextPdf.numPages; n++) {
      const page = await nextPdf.getPage(n),
        v = page.getViewport({ scale: 1 });
      nextPages.push({ width: v.width, height: v.height, transform: v.transform });
    }
    if (!nextPages.length) throw Error("PDF 没有可显示的页面");
    const fields = await nextPdf.getFieldObjects();
    signedFields = Object.values(fields || {})
      .flat()
      .some((f) => f.type === "signature");
    const old = editor.pdf,
      oldId = sourceId;
    cancelRender();
    editor.pdf = nextPdf;
    sourceId = opened.id;
    editor.pages = nextPages;
    accepted = true;
    inputPassword = password;
    $("outputPass").value = "";
    $("protection").value = "keep";
    $("outputPassRow").hidden = true;
    editor.current = 0;
    editor.selected = -1;
    editor.history = [];
    if (isWeb) editor.redo = [];
    editor.marks = [];
    editor.placements = [];
    editor.assets = [];
    savedState = "[]";
    editor.repeat = false;
    editor.brush = null;
    editor.nextClickAdds = false;
    $("zoom").value = "fit";
    $("stage").scrollTo(0, 0);
    editor.classic = { ...editor.classic, ...emptyPageSettings() };
    if (isWeb) {
      prepareDocumentSeal(exampleSeal);
      syncOutput();
    }
    else $("sourcePath").textContent = $("sourcePath").title = opened.path;
    $("name").textContent = opened.name;
    $("name").title = opened.name;
    if (old) {
      await old.destroy();
      await invoke("close_pdf", { id: oldId });
    }
    controls();
    await render();
    await applySetup(editor.classic, null, false);
    savedState = JSON.stringify(editor.marks);
    status(
      signedFields ? "检测到签名字段，保存盖章副本可能影响已有数字签名。" : "已打开 " + opened.name
    );
  } catch (e) {
    if (e.name === "PasswordException") throw Error("无法使用提供的密码打开 PDF");
    throw e;
  } finally {
    if (!accepted) {
      if (nextPdf) await nextPdf.destroy();
      await invoke("close_pdf", { id: opened.id });
    }
  }
}

function handlePdfDrop({ payload }) {
  if (payload.type === "over") return;
  const available = !editor.busy && !document.querySelector("dialog[open]");
  const paths = payload.paths || [];
  const isPdf = paths.length === 1 &&
    (paths[0].type === "application/pdf" || /\.pdf$/i.test(paths[0].name ?? paths[0]));
  $("stage").classList.toggle("drop-ready", payload.type === "enter" && available && (isPdf || payload.filesPending));
  if (payload.type !== "drop") return;
  if (!available) {
    status(editor.busy ? "正在处理，请稍后再拖入 PDF" : "请先关闭对话框，再拖入 PDF", true);
    return;
  }
  if (!isPdf) {
    status(paths.length > 1 ? "请一次拖入一份 PDF 文件" : "请拖入 PDF 文件", true);
    return;
  }
  work(() => openPdf(paths[0]));
}

function syncOutput() {
  const flat = $("outputMode").value === "flat";
  $("dpiRow").hidden = $("flatNote").hidden = !flat;
}

function logResult(message) {
  if (isWeb) return;
  const item = document.createElement("li");
  item.textContent = message;
  $("log").prepend(item);
}
async function saveDocument() {
  if (signedFields && !confirm("文档含签名字段。盖章副本可能影响已有数字签名，继续保存？")) return;
  const used = [...new Set(editor.marks.map((m) => m.asset))];
  const compact = editor.marks.map((m) => ({ ...m, asset: used.indexOf(m.asset) }));
  const mode = $("protection").value;
  const password = mode === "keep" ? null : mode === "none" ? "" : $("outputPass").value;
  if (mode === "new" && !password) throw Error("请先输入副本的新密码");
  const raster =
    $("outputMode").value === "flat"
      ? await rasterPages(
          editor.pdf,
          editor.pages,
          editor.placements,
          editor.marks,
          editor.assets,
          Number($("dpi").value),
          status
        )
      : null;
  const path = await invoke("save_copy", {
    id: sourceId,
    pages: editor.pages,
    marks: compact,
    raster,
    destination: editor.destination,
    options: { input_password: inputPassword, new_password: password },
    assets: raster ? [] : used.map((i) => editor.assets[i].url.split(",")[1]),
  });
  if (path) {
    editor.hasSavedCopy = true;
    if (!isWeb) $("openOutput").title = "打开此副本所在的文件夹：" + path;
    savedState = JSON.stringify(editor.marks);
    logResult("已盖章 · " + path);
    status((isWeb ? "已开始下载副本 · " : "副本已保存至 ") + path);
    return true;
  }
  return false;
}

async function mayLeave() {
  if (!editor.pdf || JSON.stringify(editor.marks) === savedState) return true;
  const dialog = $("leaveDialog");
  dialog.returnValue = "";
  $("leaveName").textContent = $("name").textContent;
  $("saveLeave").disabled = !editor.marks.length;
  const answer = new Promise((resolve) =>
    dialog.addEventListener("close", () => resolve(dialog.returnValue), { once: true })
  );
  dialog.showModal();
  const choice = await answer;
  if (choice === "save") return await saveDocument();
  return choice === "discard";
}

export function bindDocumentActions() {
  if (isWeb) {
    const input = $("pdfFile");
    $("open").onclick = $("openEmpty").onclick = () => input.click();
    input.onchange = () => {
      const file = input.files[0];
      input.value = "";
      if (file) work(() => openPdf(file));
    };
  } else {
    $("folder").onclick = () => work(chooseFolder);
    $("destination").onchange = (e) => {
      const value = e.target.value;
      if (value === "folder" && !editor.folderPath) work(chooseFolder);
      else {
        editor.destination = value;
        controls();
      }
    };
    $("openOutput").onclick = () => work(() => invoke("open_output_folder"));
    $("open").onclick = $("openEmpty").onclick = () => work(openPdf);
  }
  $("cancelPass").onclick = () => $("passwordDialog").close("cancel");
  $("outputMode").onchange = () => {
    syncOutput();
    rememberSetup();
  };
  $("protection").onchange = () => {
    $("outputPassRow").hidden = $("protection").value !== "new";
  };
  $("save").onclick = () =>
    work(async () => {
      try {
        await saveDocument();
      } catch (e) {
        logResult("盖章失败 · " + String(e.message || e));
        throw e;
      }
    });
  $("outputMode").value = preferences.output === "flat" ? "flat" : "overlay";
  syncOutput();
}

export async function listenForDocumentEvents(ready) {
  await listenForFiles({
    ready,
    onDrop: handlePdfDrop,
    isDirty: () => editor.pdf && JSON.stringify(editor.marks) !== savedState,
    onClose: (close) => work(async () => {
      if (await mayLeave()) await close();
    }),
  });
}
