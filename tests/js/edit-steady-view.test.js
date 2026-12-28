const test = require("node:test");
const assert = require("node:assert/strict");
const { parseHTML } = require("linkedom");
const { html } = require("../../shared/html.js");
const { completeDom } = require("./editor.js");
const { loadEdit: load } = require("./helpers.js");

async function steady() {
  const { document, Event } = parseHTML("<!doctype html><html><body><div id=\"panel\"></div></body></html>");
  const { createSteadyView } = await load("steady-view.js");
  const el = document.getElementById("panel");
  completeDom(el);
  const waiting = [];
  const view = createSteadyView(el, { later: fn => waiting.push(fn) });
  const fire = (target, type, button = 0) => target.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { button }));
  const show = label => view.render(html`<button>${label}</button>`);
  return { document, el, waiting, fire, show, button: () => el.querySelector("button") };
}

test("the same markup keeps the elements in place", async () => {
  const s = await steady();
  s.show("yes");
  const first = s.button();
  s.show("yes");
  assert.equal(s.button(), first);
  s.show("no");
  assert.equal(s.button().textContent, "no");
});

test("a button stays in place while it is pressed, the last view comes after the click", async () => {
  for (const end of ["pointerup", "pointercancel"]) {
    const s = await steady();
    s.show("3 s");
    const pressed = s.button();
    s.fire(pressed, "pointerdown");
    s.show("2 s");
    s.show("1 s");
    assert.equal(s.button(), pressed);
    s.fire(s.document, end);
    assert.equal(s.button(), pressed);
    s.waiting.forEach(fn => fn());
    assert.equal(s.button().textContent, "1 s");
  }
});

test("a right click holds nothing back", async () => {
  const s = await steady();
  s.show("a");
  s.fire(s.button(), "pointerdown", 2);
  s.show("b");
  assert.equal(s.button().textContent, "b");
});
