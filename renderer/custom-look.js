// The person's own theme ("Özel", made in the theme editor) on a bar, menu or Start page: its
// colours over the page's own, its font, and how round the corners are. null puts the page back on
// the built-in theme its CSS already has.
(() => {
  const NAMES = ["surface", "stroke", "fg", "soft", "over", "mark"];
  // sharp and round corners for the big surfaces; "normal" keeps each page's own
  const RADIUS = { sharp: "4px", round: "24px" };
  // a constructed sheet: the pages' security policy lets in no <style> element written here
  const sheet = new CSSStyleSheet();
  // Albüm: the colours change with every song and fade from one to the next, which CSS does only
  // for custom properties registered as colours (they always hold colours here)
  let registered = false;
  function fadeable() {
    if (registered || !window.CSS?.registerProperty) return;
    registered = true;
    for (const name of NAMES) {
      try { CSS.registerProperty({ name: `--${name}`, syntax: "<color>", inherits: true, initialValue: "transparent" }); } catch {}
    }
  }
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  window.applyCustomLook = custom => {
    const root = document.documentElement;
    for (const name of NAMES) {
      if (custom?.vars?.[name]) root.style.setProperty(`--${name}`, custom.vars[name]);
      else root.style.removeProperty(`--${name}`);
    }
    root.dataset.custom = custom ? "1" : "";
    const rules = [];
    if (custom?.fade) {
      fadeable();
      rules.push(`:root:not([data-motion="off"]) { transition: ${NAMES.map(name => `--${name} 1.1s ease`).join(", ")}; }`);
    }
    // the font through everything with text; SVG icons keep their shapes
    if (custom?.font) rules.push(`body, body *:not(svg):not(svg *) { font-family: ${custom.font} !important; }`);
    const radius = custom && RADIUS[custom.corners];
    if (radius) {
      rules.push(`.bar, .popover, .start, .float { border-radius: ${radius} !important; }`);
      rules.push(`.search, .bubbles button { border-radius: ${custom.corners === "sharp" ? "4px" : "999px"} !important; }`);
    }
    sheet.replaceSync(rules.join("\n"));
  };
})();
