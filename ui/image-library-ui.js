import { $, editor, labels, preferences, previousWidth, rememberSetup } from "./editor-state.js";
import { controls, status, syncSetup, work } from "./controls.js";
import { drawOverlays } from "./preview.js";
import { applySetup, change, setRepeat } from "./mark-editor.js";
import { defaults, makeStamp } from "./classic.js";
import { listImages, listSavedImages, clearSavedImages, rememberImage, forgetImage } from "./library.js";
import { isWeb } from "./platform.js";

let tool = "stamp",
  libraryImages = [];

const imageGroup = (kind) => (kind === "signature" ? "signature" : "stamp");

export function prepareDocumentSeal(exampleSeal) {
  if (exampleSeal) {
    // Keep trial settings and the demonstration seal out of real documents.
    const { cfg, image } = editor.classic;
    editor.beforeExample = { cfg, id: image?.id, output: $("outputMode").value };
    editor.classic.cfg = { ...defaults };
    editor.classic.image = exampleSeal;
    $("outputMode").value = "overlay";
  } else if (editor.beforeExample) {
    const { cfg, id, output } = editor.beforeExample;
    editor.beforeExample = null;
    editor.classic.cfg = cfg;
    editor.classic.image = libraryImages.find(item => item.id === id) || null;
    $("outputMode").value = output;
  }
  populateSealList();
}
async function refreshLibrary() {
  libraryImages = (await listImages()).sort((a, b) => b.used - a.used);
  populateSealList();
}

function sealLabel(item) {
  return item.name + " · " + (item.mm ? item.mm + " mm" : "待登记尺寸");
}

export function populateSealList() {
  const options = libraryImages.filter((i) => i.group === "stamp");
  if (editor.classic.image && !options.some((i) => i.id === editor.classic.image.id))
    options.unshift(editor.classic.image);
  $("activeSeal").replaceChildren(
    new Option("请选择印章", ""),
    ...options.map((i) => new Option(sealLabel(i), String(i.id)))
  );
  syncSetup();
}

export async function restoreLibrarySelection() {
  await refreshLibrary();
  editor.classic = {
    ...editor.classic,
    image: libraryImages.find((i) => i.group === "stamp" && i.mm && i.id === preferences.image) || null,
  };
}

async function chooseSeal(image) {
  const switched =
    image && (editor.classic.image?.url !== image.url || editor.classic.image?.mm !== image.mm);
  if (isWeb && image && editor.classic.primary &&
      (editor.classic.primary.example || editor.classic.primary.url === image.url)) {
    await applySetup({ ...editor.classic, image, primary: image });
    editor.nextClickAdds = false;
  } else if (editor.classic.primary || !editor.pdf) {
    editor.classic = { ...editor.classic, image };
    editor.selected = -1;
    editor.nextClickAdds = Boolean(switched && editor.marks.length);
    drawOverlays();
    rememberSetup();
  } else {
    await applySetup({ ...editor.classic, image });
  }
  if (editor.repeat) editor.brush = image ? await makeStamp(editor.classic, editor.assets) : null;
  populateSealList();
}
async function registerSeal(image) {
  const card = $("sealCard");
  $("sealCardTitle").textContent = image.mm ? "管理当前印章" : "登记印章";
  $("cardPreview").src = image.url;
  $("sealName").value = image.name;
  $("sealSize").value = image.mm || previousWidth;
  if (isWeb) {
    // IndexedDB uses numeric keys. Session-only images have temporary string IDs.
    $("rememberSealRow").hidden = typeof image.id === "number";
    $("rememberSeal").checked = $("rememberImages").checked;
  }
  card.returnValue = "";
  const answer = new Promise((resolve) =>
    card.addEventListener("close", () => resolve(card.returnValue), { once: true })
  );
  card.showModal();
  if ((await answer) !== "ok") return null;
  const updated = {
    name: $("sealName").value.trim() || image.name,
    mm: $("sealSize").valueAsNumber,
    url: image.url,
    aspect: image.aspect,
  };
  try {
    await rememberImage("stamp", updated, isWeb && $("rememberSeal").checked);
    await refreshLibrary();
    return libraryImages.find((i) => i.group === "stamp" && i.url === image.url);
  } catch {
    status("本机缓存写入失败，当前会话仍可使用这枚章。", true);
    return { ...updated, id: image.id || "temporary", group: "stamp" };
  }
}

function browseImage() {
  if ($("library").open) $("library").close();
  $("imageFile").value = "";
  $("imageFile").click();
}
async function afterRemoval(removedIds) {
  if (removedIds.includes(editor.classic.image?.id)) {
    const image = tool === "manage" ? null : { ...editor.classic.image, id: "session" };
    editor.classic = { ...editor.classic, image };
    rememberSetup();
  }
  await refreshLibrary();
  await drawLibrary();
}

async function drawLibrary() {
  const managing = tool === "manage";
  const items = managing
    ? (await listSavedImages()).sort((a, b) => b.used - a.used)
    : libraryImages.filter(i => i.group === imageGroup(tool));
  const list = $("savedImages");
  list.replaceChildren();
  $("libraryTitle").textContent = managing ? "管理本地印章" : tool === "signature" ? "常用签字图片" : "常用印章";
  $("emptyLocalImages").hidden = !managing || items.length > 0;
  $("browseImage").hidden = managing;
  const clear = $("clearLocalImages");
  clear.hidden = !managing;
  clear.disabled = !items.length;
  clear.onclick = managing ? () => work(async () => {
    if (!confirm("清空此浏览器保存的全部印章和签字图片？此操作无法撤销。")) return;
    await clearSavedImages();
    await afterRemoval(items.map(item => item.id));
  }) : null;
  for (const item of items) {
    const row = document.createElement("div");
    row.className = "saved-row";
    const pick = document.createElement(managing ? "div" : "button");
    pick.className = "saved-pick";
    pick.title = item.name;
    const img = document.createElement("img");
    img.src = item.url;
    img.alt = "";
    const name = document.createElement("span");
    const label = item.group === "stamp" ? sealLabel(item) : item.name;
    name.textContent = managing ? labels[item.group] + " · " + label : label;
    pick.append(img, name);
    if (!managing) pick.onclick = () => {
      $("library").close();
      work(async () => {
        const registered = item.group === "stamp" && !item.mm ? await registerSeal(item) : item;
        if (registered) await useImage(registered);
      });
    };
    const forget = document.createElement("button");
    forget.className = "forget";
    forget.textContent = "移除";
    forget.title = "从常用图片移除 " + item.name;
    forget.setAttribute("aria-label", "移除" + labels[item.group] + " " + item.name);
    forget.onclick = () =>
      work(async () => {
        await forgetImage(item.id);
        await afterRemoval([item.id]);
      });
    row.append(pick, forget);
    list.append(row);
  }
}

async function useImage({ url, aspect, mm: registeredWidth }) {
  const available = tool === "seam" ? editor.pages : [editor.pages[editor.current]];
  const fit =
    (available.reduce((v, p) => Math.min(v, p.width, p.height * aspect), Infinity) * 25.4) / 72;
  const mm = tool === "signature" ? Math.min(48, Math.floor(fit)) : registeredWidth;
  let asset = editor.assets.findIndex((item) => item.url === url);
  if (asset < 0) {
    asset = editor.assets.length;
    editor.assets.push({ url });
  }
  const mark = {
    asset,
    original: asset,
    page: editor.current,
    seam: tool === "seam",
    kind: tool,
    x: 0.5,
    y: 0.5,
    mm,
    aspect,
  };
  if (editor.repeat && !mark.seam) {
    editor.brush = mark;
    editor.selected = -1;
    drawOverlays();
    controls();
    status("点击页面放置" + labels[tool]);
    return;
  }
  await change([...editor.marks, mark], editor.marks.length);
  if (mark.seam) setRepeat(false);
  status(
    tool === "seam"
      ? "已添加骑缝章，点「页码与外观」可更换页边和分组"
      : "已添加" + labels[tool] + "，可拖到需要的位置"
  );
}

export function bindImageLibrary() {
  if (isWeb) {
    $("manageLocalImages").hidden = false;
    $("manageLocalImages").onclick = () => work(async () => {
      tool = "manage";
      await drawLibrary();
      $("library").showModal();
    });
  }
  $("importSeal").onclick = () => {
    tool = "classic";
    browseImage();
  };
  $("activeSeal").onchange = (e) => {
    const image =
      libraryImages.find((i) => String(i.id) === e.target.value) ||
      (e.target.value ? editor.classic.image : null);
    work(async () => {
      const item = image && !image.mm ? await registerSeal(image) : image;
      if (image && !item) return;
      await chooseSeal(item);
    });
  };
  $("cancelCard").onclick = () => $("sealCard").close("cancel");
  $("calibrate").onclick = () =>
    work(async () => {
      const item = await registerSeal(editor.classic.image);
      if (item) await chooseSeal(item);
    });
  $("replacePrimary").onclick = () =>
    work(async () => {
      await applySetup({ ...editor.classic, primary: editor.classic.image });
      editor.nextClickAdds = false;
    });
  for (const kind of Object.keys(labels))
    $(kind).onclick = () => {
      tool = kind;
      if (libraryImages.some((i) => i.group === imageGroup(kind))) {
        work(async () => {
          await drawLibrary();
          $("library").showModal();
        });
      } else browseImage();
    };
  $("browseImage").onclick = browseImage;
  $("closeLibrary").onclick = () => $("library").close();
  $("imageFile").onchange = (e) =>
    work(async () => {
      const file = e.target.files[0];
      if (!file) return;
      const raw = URL.createObjectURL(file);
      let url, aspect;
      try {
        const img = new Image();
        img.src = raw;
        await img.decode();
        const canvas = document.createElement("canvas");
        // Keep large phone photos within mobile canvas and WASM memory limits.
        const scale = isWeb ? Math.min(1, 2048 / Math.max(img.naturalWidth, img.naturalHeight)) : 1;
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        url = canvas.toDataURL("image/png");
        if (!url.startsWith("data:image/png")) throw Error("图片过大，请裁剪后重试");
        aspect = canvas.width / canvas.height;
      } finally {
        URL.revokeObjectURL(raw);
        e.target.value = "";
      }
      const image = { name: file.name, url, aspect };
      if (tool !== "signature") {
        const existing = libraryImages.find((i) => i.group === "stamp" && i.url === url);
        const promote = isWeb && existing && typeof existing.id !== "number" && $("rememberImages").checked;
        const item = existing?.mm && !promote ? existing : await registerSeal(existing || image);
        if (!item) return;
        if (tool === "classic") await chooseSeal(item);
        else await useImage(item);
        return;
      }
      await useImage(image);
      try {
        await rememberImage(imageGroup(tool), image, isWeb && $("rememberImages").checked);
        await refreshLibrary();
      } catch {
        status("图片已载入，本机常用图片库保存失败。", true);
      }
    });
}
