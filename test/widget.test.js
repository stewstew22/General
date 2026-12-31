import assert from "node:assert/strict";
import test from "node:test";
import { dayOf } from "../docs/core.js";
import { runWidget } from "./scriptable.js";

const code = `abcdefgh.supabase.co~sb_publishable_test~${"a1".repeat(32)}`;
const site = "https://example.github.io/General/";
const FAMILIES = ["small", "medium", "large", "accessoryInline", "accessoryCircular", "accessoryRectangular"];
const inDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return dayOf(d); };
const hoursAgo = (n) => Date.now() - n * 3600000;

const full = {
  me: { slot: 1, name: "Sam", home: "US", miles: true, place: "Austin, Texas", lat: 30.27, lon: -97.74 },
  them: { slot: 2, name: "Alex", home: "PE", miles: true, place: "Lisbon, Portugal", lat: 38.72, lon: -9.14 },
  start_date: inDays(-1204), visit_date: inDays(42), visit_note: "Lisbon",
  waiting: [], sent: [], opened_at: null,
};
const waiting = { ...full, waiting: [{ id: 5, at: hoursAgo(2) }] };
const empty = {
  ...full, start_date: inDays(0), visit_date: null,
  me: { ...full.me, lat: null, lon: null }, them: { ...full.them, lat: null, lon: null },
};
const answering = (state, calls = []) => async (url, request) => {
  calls.push({ url, headers: request.headers, body: JSON.parse(request.body) });
  return { status: 200, body: state };
};
const show = async (family, state, extra = {}) => (await runWidget({ family, api: answering(state), code, site, ...extra })).widget;

test("home screen sizes show days, distance and countdown", async () => {
  for (const family of ["small", "medium", "large"]) {
    const widget = await show(family, full);
    assert.ok(widget.texts.includes("1,204"), family);
    assert.ok(widget.texts.some((t) => /^[45],\d{3} mi(les)?$/.test(t)), family);
    assert.ok(widget.texts.includes("42 days until Lisbon"), family);
    assert.equal(widget.backgroundImage, `${site}art/widget-${family}.png`);
    assert.equal(widget.url, `${site}#${code}`);
  }
});

test("a waiting note shows a sealed envelope", async () => {
  for (const family of ["small", "medium", "large"]) {
    const widget = await show(family, waiting);
    assert.ok(widget.texts.includes("Love note!"), family);
    assert.deepEqual(widget.images, [`${site}art/envelope.png`]);
    assert.deepEqual((await show(family, full)).images, []);
  }
  const two = { ...waiting, waiting: [...waiting.waiting, { id: 6, at: hoursAgo(1) }] };
  assert.ok((await show("medium", two)).texts.includes("2 love notes"));
  for (const family of ["accessoryInline", "accessoryRectangular"]) {
    assert.ok((await show(family, waiting)).texts.includes("💌 Love note from Alex"), family);
  }
});

test("medium and large have a heart button", async () => {
  for (const family of ["medium", "large"]) {
    assert.ok((await show(family, full)).urls.includes("scriptable:///run/Juntos?action=heart"));
  }
});

test("a fresh heart is announced for a few hours", async () => {
  const them = { ...full.them, heart_at: hoursAgo(1) };
  for (const family of ["small", "medium", "large"]) {
    assert.ok((await show(family, { ...full, them })).texts.includes("♥\uFE0E Pensando en ti"), family);
    const later = { ...full, them: { ...them, heart_at: hoursAgo(4) } };
    assert.ok(!(await show(family, later)).texts.includes("♥\uFE0E Pensando en ti"), family);
  }
});

test("a brand new space draws in every size", async () => {
  for (const family of FAMILIES) {
    const { texts } = await show(family, empty, { pictures: false, screen: { width: 320, height: 568 } });
    assert.ok(texts.length > 0, family);
    assert.doesNotMatch(texts.join(" "), /undefined|null|NaN/, family);
  }
});

test("offline shows the last answer, then an explanation if there is none", async () => {
  const files = new Map();
  await runWidget({ family: "small", api: answering(full), code, site, files });
  const offline = async () => { throw new Error("The Internet connection appears to be offline."); };
  const later = await runWidget({ family: "small", api: offline, code, site, files });
  assert.ok(later.widget.texts.includes("1,204"));
  const first = await runWidget({ family: "small", api: offline, code, site });
  assert.match(first.widget.texts.join(" "), /offline/);
  assert.ok(first.done);
});

test("tapping the heart sends one heart", async () => {
  const calls = [];
  const { alerts } = await runWidget({ query: { action: "heart" }, api: answering(full, calls), code, site });
  assert.deepEqual(calls.map((c) => c.url.split("/").pop()), ["together_state", "together_heart"]);
  assert.equal(calls[1].headers.apikey, "sb_publishable_test");
  assert.equal(alerts[0].message, "Alex will see your heart.");
});

test("the menu can send a love note, but not one that is too long", async () => {
  const calls = [];
  await runWidget({ choice: 1, typed: " Good night ", api: answering(full, calls), code, site });
  assert.deepEqual([calls[1].url.split("/").pop(), calls[1].body.p_body], ["together_send", "Good night"]);
  const { alerts } = await runWidget({ choice: 1, typed: "x".repeat(241), api: answering(full, calls), code, site });
  assert.equal(calls.length, 3);
  assert.match(alerts.at(-1).message, /The most is 240/);
});
