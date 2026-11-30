import init, { plan } from "./wasm/paperseal_web.js";
export const isWeb = true;

// Release the worker's document buffers and WASM heap after every export.
function exportInWorker(args) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./core-worker.js", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }) => {
      worker.terminate();
      if (data.error) reject(new Error(data.error));
      else resolve(data.result);
    };
    worker.onerror = () => {
      worker.terminate();
      reject(new Error("无法运行盖章模块，请检查浏览器和静态资源"));
    };
    worker.postMessage(args);
  });
}

export async function invoke(command, args) {
  switch (command) {
    case "open_pdf": {
      const file = args.droppedPath;
      return { id: file, name: file.name, path: file.name, bytes: new Uint8Array(await file.arrayBuffer()) };
    }
    case "close_pdf":
      // The shared editor releases its File reference when it replaces the document.
      return;
    case "plan":
      await init();
      return JSON.parse(plan(JSON.stringify(args)));
    case "save_copy": {
      const output = await exportInWorker(args);
      const link = document.createElement("a");
      link.download = args.id.name.replace(/\.pdf$/i, "") + "-已盖章.pdf";
      const url = URL.createObjectURL(new Blob([output], { type: "application/pdf" }));
      link.href = url;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      return link.download;
    }
    default:
      throw new Error("浏览器不支持此文件操作");
  }
}

export async function listenForFiles({ onDrop, isDirty, ready }) {
  // An older cached index.html may not contain the early script tag yet.
  if (!window.papersealFileDrop) await import("./file-drop.js");
  await ready;
  window.papersealFileDrop.listen(onDrop);
  window.addEventListener("beforeunload", (event) => {
    if (isDirty()) {
      event.preventDefault();
      event.returnValue = "";
    }
  });
}
