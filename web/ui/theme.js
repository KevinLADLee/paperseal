// Apply the preference before first paint, independently of the PDF editor.
(() => {
  const key = "paperseal.theme";
  const root = document.documentElement;
  try {
    const saved = localStorage.getItem(key);
    if (saved) root.dataset.theme = saved;
  } catch { /* Browser storage may be disabled. */ }

  document.addEventListener("DOMContentLoaded", () => {
    const options = [...document.querySelectorAll("#themes button[value]")];
    function selectTheme(option) {
      root.dataset.theme = option.value;
      for (const button of options) button.setAttribute("aria-pressed", String(button === option));
    }
    selectTheme(options.find(option => option.value === root.dataset.theme) || options[0]);
    for (const option of options) {
      option.addEventListener("click", () => {
        selectTheme(option);
        try {
          localStorage.setItem(key, option.value);
        } catch { /* Keep the choice for this tab. */ }
      });
    }
  });
})();
