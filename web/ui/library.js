import * as stored from "./stored-images.js";
export { listImages as listSavedImages, clearSavedImages } from "./stored-images.js";

const session = new Map();

export async function listImages() {
  // Sandboxed/private browsers can still use the session library.
  const saved = await stored.listImages().catch(() => []);
  return [...saved, ...session.values()];
}

export async function rememberImage(group, image) {
  const existing = (await listImages()).find(item => item.group === group && item.url === image.url);
  if (document.getElementById("rememberImages").checked || (existing && !session.has(existing.id))) {
    await stored.rememberImage(group, image);
    session.delete(existing?.id);
    return;
  }
  const id = existing && session.has(existing.id) ? existing.id : crypto.randomUUID();
  session.set(id, { ...image, group, id, used: Date.now() });
}

export async function forgetImage(id) {
  if (!session.delete(id)) await stored.forgetImage(id);
}
