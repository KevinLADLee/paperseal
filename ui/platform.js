export const isWeb = false;
export const invoke = (command, args) => window.__TAURI__.core.invoke(command, args);

export async function listenForFiles({ onDrop, onClose }) {
  const win = window.__TAURI__.window.getCurrentWindow();
  await win.onDragDropEvent(onDrop);
  await win.onCloseRequested(async (event) => {
    event.preventDefault();
    await onClose(() => win.destroy());
  });
}
