import { html } from "../shared/html.js";

export function createSteadyView(el, { later = fn => setTimeout(fn, 0) } = {}) {
  const page = el.ownerDocument;
  let shown = null;
  let wanted = null;
  let pressed = false;

  function flush() {
    if (pressed || String(wanted) === shown) return;
    shown = String(wanted);
    el.innerHTML = html`${wanted}`;
  }

  function release() {
    if (!pressed) return;
    pressed = false;
    later(flush);
  }

  el.addEventListener("pointerdown", ({ button }) => { if (button === 0) pressed = true; });
  page.addEventListener("pointerup", release);
  page.addEventListener("pointercancel", release);

  return {
    render(markup) {
      wanted = markup;
      flush();
    },
  };
}
