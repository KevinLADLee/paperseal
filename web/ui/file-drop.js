// Loaded before the page body so Chrome cannot navigate away with an early PDF drop.
(() => {
  let receiver;
  let pending;

  function isFileDrag(transfer) {
    return transfer && (transfer.files.length || Array.from(transfer.types).includes("Files") ||
      Array.from(transfer.items || []).some(item => item.kind === "file"));
  }

  function highlight(active) {
    if (receiver) receiver({ payload: { type: active ? "enter" : "leave", filesPending: active } });
    else document.getElementById("stage")?.classList.toggle("drop-ready", active);
  }

  function accept(event) {
    if (!isFileDrag(event.dataTransfer)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    highlight(true);
  }
  window.addEventListener("dragenter", accept, true);
  window.addEventListener("dragover", accept, true);
  window.addEventListener("dragleave", event => {
    if (!event.relatedTarget) highlight(false);
  }, true);
  window.addEventListener("drop", event => {
    const transfer = event.dataTransfer;
    if (!isFileDrag(transfer)) return;
    event.preventDefault();
    highlight(false);
    // Snapshot the file list before the browser protects the drag data store again.
    const files = transfer.files.length ? Array.from(transfer.files)
      : Array.from(transfer.items || [], item => item.getAsFile()).filter(Boolean);
    const drop = { payload: { type: "drop", paths: files } };
    if (receiver) receiver(drop);
    else {
      pending = drop;
      const status = document.getElementById("status");
      if (status) status.textContent = "已接收拖入的文件，正在加载编辑器…";
    }
  }, true);

  window.papersealFileDrop = {
    listen(onDrop) {
      receiver = onDrop;
      if (pending) {
        const drop = pending;
        pending = null;
        receiver(drop);
      }
    },
  };
})();
