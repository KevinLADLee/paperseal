import { status, work } from "./controls.js";
import { bindPreview } from "./preview.js";
import { bindMarkEditor } from "./mark-editor.js";
import { bindImageLibrary, restoreLibrarySelection } from "./image-library-ui.js";
import { bindPlacement } from "./placement.js";
import { bindDocumentActions, listenForDocumentEvents } from "./document-actions.js";

bindPreview();
bindMarkEditor();
bindImageLibrary();
bindPlacement();
bindDocumentActions();

work(async () => {
  await listenForDocumentEvents();
  await restoreLibrarySelection();
  status("就绪");
});
