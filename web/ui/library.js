import * as stored from "./stored-images.js";
export { listImages as listSavedImages, clearSavedImages } from "./stored-images.js";

const session = new Map();
let nextId = 0;

export async function listImages() {
  // Sandboxed/private browsers can still use the session library.
  const saved = await stored.listImages().catch(() => []);
  return [...saved, ...session.values()];
}

export async function rememberImage(group, image, persist) {
  const existing = (await listImages()).find(item => item.group === group && item.url === image.url);
  if (persist || (existing && !session.has(existing.id))) {
    await stored.rememberImage(group, image);
    session.delete(existing?.id);
    return;
  }
  const id = existing?.id ?? "session-" + ++nextId;
  session.set(id, { ...image, group, id, used: Date.now() });
}

export async function forgetImage(id) {
  if (!session.delete(id)) await stored.forgetImage(id);
}
