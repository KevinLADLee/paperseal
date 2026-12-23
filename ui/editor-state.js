import { defaults, emptyPageSettings } from "./classic.js";

export { invoke } from "./platform.js";
export const $ = (id) => document.getElementById(id);
export const labels = { stamp: "印章", signature: "签字图片", seam: "骑缝章" };
export const clamp = (n) => Math.max(0, Math.min(1, n));

export let preferences = {};
try {
  preferences = JSON.parse(localStorage.getItem("paperseal.setup")) || {};
} catch {}
// Older releases saved their 20-page default along with every image choice.
if (!preferences.seamGrouping && preferences.cfg?.seamLimit === 20)
  preferences.cfg.seamLimit = defaults.seamLimit;
export const previousWidth = preferences.registrationWidth || preferences.cfg?.stampWidth || 45;
if (preferences.cfg) delete preferences.cfg.stampWidth;

export const editor = {
  pdf: null,
  beforeExample: null,
  pages: [],
  current: 0,
  assets: [],
  marks: [],
  placements: [],
  selected: -1,
  history: [],
  redo: [],
  busy: false,
  repeat: false,
  brush: null,
  nextClickAdds: false,
  hasSavedCopy: false,
  destination: "source",
  folderPath: "",
  classic: { cfg: { ...defaults, ...preferences.cfg }, image: null, ...emptyPageSettings() },
};

export function rememberSetup() {
  if (editor.beforeExample) return;
  try {
    localStorage.setItem(
      "paperseal.setup",
      JSON.stringify({
        seamGrouping: 1,
        registrationWidth: previousWidth,
        cfg: editor.classic.cfg,
        image: editor.classic.image?.id,
        output: $("outputMode").value,
      })
    );
  } catch {}
}

export function usingOtherSeal() {
  return (
    editor.classic.primary &&
    editor.classic.image &&
    (editor.classic.primary.url !== editor.classic.image.url ||
      editor.classic.primary.mm !== editor.classic.image.mm)
  );
}
