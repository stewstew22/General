import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { hasDocker, startBackend } from "./backend.js";

const skip = hasDocker() ? false : "Docker is not running";
let backend;
let mine;
let theirs;

before(async () => {
  if (skip) return;
  backend = await startBackend(54410);
  const made = await backend.rpc("setup", { p_name: " Sam ", p_their_name: "Alex", p_home: "US", p_start_date: "2023-09-14" });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  ({ mine, theirs } = made.body);
});
after(() => backend?.stop());

test("setup works once only", { skip }, async () => {
  assert.match(mine, /^[0-9a-f]{64}$/);
  assert.notEqual(mine, theirs);
  const again = await backend.rpc("setup", { p_name: "Eve", p_their_name: "X", p_home: "PE", p_start_date: "2020-01-01" });
  assert.equal(again.status, 409);
  assert.equal(again.body.code, "PT409");
});

test("each person sees the space from their own side", { skip }, async () => {
  const a = (await backend.rpc("state", { p_token: mine })).body;
  const b = (await backend.rpc("state", { p_token: theirs })).body;
  assert.deepEqual([a.me.name, a.them.name, b.me.name, b.them.name], ["Sam", "Alex", "Alex", "Sam"]);
  assert.deepEqual([a.me.home, a.them.home, b.me.home], ["US", "PE", "PE"]);
  assert.equal(a.start_date, "2023-09-14");
  assert.deepEqual([a.waiting, a.sent, a.opened_at, a.them.heart_at], [[], [], null, null]);
});

test("a wrong or missing token gets nothing from any function", { skip }, async () => {
  const calls = {
    state: {}, heart: {}, new_link: {}, send: { p_body: "x" }, read: { p_id: 1 }, fade: { p_id: 1 }, take_back: { p_id: 1 },
    settings: { p_name: "Eve", p_home: "PE", p_miles: true, p_start_date: "2020-01-01" },
    place: { p_place: "x", p_lat: 0, p_lon: 0, p_kind: "city" },
  };
  for (const [name, args] of Object.entries(calls)) {
    for (const token of ["f".repeat(64), "", null]) {
      const { status, body } = await backend.rpc(name, { p_token: token, ...args });
      assert.equal(status, 401, name);
      assert.equal(body.code, "PT401", name);
    }
  }
});

test("the web role cannot reach the tables or helpers directly", { skip }, async () => {
  for (const query of ["select * from together.note", "select * from together.person", "select together.new_token()", "select together.who('x')"]) {
    assert.throws(() => backend.sql(`set role anon; ${query}`), /permission denied/, query);
  }
  for (const table of ["note", "person", "couple"]) assert.equal((await fetch(`${backend.url}/${table}`)).status, 404);
  assert.equal(backend.sql(`select count(*) from together.person where token_hash = convert_to('${mine}', 'UTF8')`), "0");
});

const send = async (token, body) => (await backend.rpc("send", { p_token: token, p_body: body })).body.sent.at(-1).id;
const state = async (token) => (await backend.rpc("state", { p_token: token })).body;
const read = async (token, id) => (await backend.rpc("read", { p_token: token, p_id: id })).body.body;

test("a note waits, is read, and is erased for good", { skip }, async () => {
  const text = "Miss you 🌙\n<b>not markup</b> '); drop table x; --";
  const id = await send(mine, `  ${text}  `);
  const waiting = await state(theirs);
  assert.deepEqual(waiting.waiting.map((n) => n.id), [id]);
  assert.ok(Math.abs(Date.now() - waiting.waiting[0].at) < 60000);
  assert.ok(!JSON.stringify(waiting).includes("Miss you"), "words only come from read");

  assert.equal(await read(theirs, id), text);
  assert.equal(await read(theirs, id), text, "reading alone does not lose the note");
  await backend.rpc("fade", { p_token: theirs, p_id: id });
  assert.equal(await read(theirs, id), null);
  assert.equal(backend.sql("select count(*) from together.note where body is not null"), "0");
  const after = await state(mine);
  assert.deepEqual(after.sent, []);
  assert.ok(Math.abs(Date.now() - after.opened_at) < 60000);
});

test("the sender cannot read, fade or be mistaken for the reader", { skip }, async () => {
  const id = await send(mine, "for you only");
  assert.equal(await read(mine, id), null);
  await backend.rpc("fade", { p_token: mine, p_id: id });
  assert.equal(await read(theirs, id), "for you only");
  await backend.rpc("take_back", { p_token: theirs, p_id: id });
  assert.equal(await read(theirs, id), "for you only");
  await backend.rpc("take_back", { p_token: mine, p_id: id });
  assert.equal(await read(theirs, id), null);
  assert.deepEqual((await state(theirs)).waiting, []);
});

test("several notes wait in order, and read ones do not pile up", { skip }, async () => {
  const ids = [await send(mine, "one"), await send(mine, "two"), await send(mine, "three")];
  assert.deepEqual((await state(theirs)).waiting.map((n) => n.id), ids);
  for (const id of ids) await backend.rpc("fade", { p_token: theirs, p_id: id });
  assert.equal(backend.sql("select count(*) from together.note where slot = 1"), "1");
});

test("empty and oversized notes are refused", { skip }, async () => {
  for (const body of ["   ", null, "x".repeat(241)]) {
    assert.equal((await backend.rpc("send", { p_token: mine, p_body: body })).status, 400);
  }
});

test("a heart shows up on the other side", { skip }, async () => {
  await backend.rpc("heart", { p_token: mine });
  assert.ok(Math.abs(Date.now() - (await state(theirs)).them.heart_at) < 60000);
  assert.equal((await state(mine)).them.heart_at, null);
});

test("places are stored no finer than about 1 km", { skip }, async () => {
  const { body } = await backend.rpc("place", { p_token: mine, p_place: "Lisbon, Portugal", p_lat: 38.716912, p_lon: -9.139998, p_kind: "city" });
  assert.deepEqual([body.me.lat, body.me.lon, body.me.place], [38.72, -9.14, "Lisbon, Portugal"]);
  assert.equal((await backend.rpc("place", { p_token: mine, p_place: "x", p_lat: 91, p_lon: 0, p_kind: "city" })).status, 400);
});

test("settings are shared, names and units are personal", { skip }, async () => {
  await backend.rpc("settings", { p_token: mine, p_name: "Sammy", p_home: "PE", p_miles: false, p_start_date: "2023-09-15", p_visit_date: "2027-02-14", p_visit_note: "Lisbon" });
  const { body } = await backend.rpc("state", { p_token: theirs });
  assert.deepEqual([body.start_date, body.visit_date, body.visit_note], ["2023-09-15", "2027-02-14", "Lisbon"]);
  assert.deepEqual([body.them.name, body.them.miles, body.me.miles], ["Sammy", false, true]);
  assert.deepEqual([body.them.home, body.me.home], ["PE", "US"]);
});

test("a new link replaces the old one", { skip }, async () => {
  const fresh = (await backend.rpc("new_link", { p_token: mine })).body.theirs;
  assert.equal((await backend.rpc("state", { p_token: theirs })).status, 401);
  assert.equal((await backend.rpc("state", { p_token: fresh })).body.me.name, "Alex");
  assert.equal((await backend.rpc("state", { p_token: mine })).status, 200);
});

test("running the script again keeps everything", { skip }, async () => {
  const before = await state(mine);
  backend.schema();
  assert.deepEqual(await state(mine), before);
});
