import {
  ago, calendarSpan, dayOf, daysBetween, decodeCode,
  encodeCode, hasPlace, plural, rpcUrl, spanText, THINKING,
} from "./core.js";
import { buildWidget } from "./build-widget.js";
import { coverWithInk } from "./ink.js";
import { burst, catAt, drawScene, flyHeart } from "./scene.js";

const $ = (id) => document.getElementById(id);
const SITE = location.origin + location.pathname;
const REFRESH_MS = 20000;

let access = null;       // { host, key, token }
let state = null;        // The last answer from together_state
let note = null;         // The love note on the card: { id, ink }
let widgetSources = null;
const read = new Set();  // Notes read here whose erasing is not confirmed yet

// Storage can be missing or full. The app still works from the link alone.
const saved = {
  get(key) { try { return localStorage.getItem(`together.${key}`); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(`together.${key}`, value); } catch { /* Not kept. */ } },
};


// Talking to the database ------------------------------------------------------

async function callApi({ host, key, token }, name, args = {}) {
  let response;
  try {
    response = await fetch(rpcUrl(host, name), {
      method: "POST",
      headers: { apikey: key, "Content-Type": "application/json" },
      body: JSON.stringify(token ? { p_token: token, ...args } : args),
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new Error("Could not connect. Check your internet and try again.");
  }
  const answer = await response.json().catch(() => ({}));
  if (response.ok) return answer;
  const error = new Error(answer.message || `The database answered with error ${response.status}.`);
  error.code = answer.code;
  throw error;
}

const EXPLAIN = {
  PT401: "This link no longer works. Ask for a new one.",
  PT409: "This project is already set up. Open your own link instead.",
  23514: "That is empty or too long.",
  PGRST202: "The database script has not been run in this project yet.",
};

function explain(error) {
  if (error.message === "Invalid API key") return "Supabase did not accept that key. Copy the publishable key again.";
  return EXPLAIN[error.code] || error.message;
}

// Runs one action for a button or form: no double taps, errors shown beside it.
async function attempt(button, errorLine, action) {
  button.disabled = true;
  errorLine.textContent = "";
  try {
    await action();
  } catch (error) {
    errorLine.textContent = explain(error);
  } finally {
    button.disabled = false;
  }
}

function onSubmit(form, action) {
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    attempt(form.querySelector("button:not([type])"), form.querySelector(".error"), action);
  });
}

async function change(name, args) {
  accept(await callApi(access, name, args));
}

async function refresh() {
  try {
    // A note read while offline is erased as soon as there is a connection.
    for (const id of read) await erase(id);
    accept(await callApi(access, "state"));
    showBanner("");
  } catch (error) {
    showBanner(state ? `Showing what was saved earlier. ${explain(error)}` : explain(error));
    if (error.code === "PT401") $("start").hidden = false; // Room to paste a new link.
  }
}


// Drawing -----------------------------------------------------------------------

function showBanner(text) {
  $("banner").hidden = !text;
  $("banner").textContent = text;
}

function accept(answer) {
  state = answer;
  saved.set("state", JSON.stringify(answer));
  draw();
  const heart = answer.them.heart_at;
  if (heart && heart > Number(saved.get("heart") || 0)) {
    saved.set("heart", heart);
    flyHeart(answer.them.home);
  }
}

function draw() {
  const { me, them } = state;
  $("start").hidden = $("switch").hidden = true;
  $("home").hidden = $("actions").hidden = $("open-settings").hidden = false;
  document.querySelector("main").dataset.view = "home";
  $("names").textContent = `${me.name} & ${them.name}`;
  $("heart-label").textContent = THINKING[me.home];
  $("draft-label").textContent = `For ${them.name}`;
  $("from").textContent = `From ${them.name}`;
  drawDays();
  drawVisit();
  drawStatus();
  drawScene(state);
  showNextNote();
}

function drawDays() {
  const today = dayOf(new Date());
  const days = daysBetween(state.start_date, today);
  const word = Math.abs(days) === 1 ? "day" : "days";
  $("days").textContent = Math.abs(days).toLocaleString();
  $("days-label").textContent = days < 0 ? `${word} to go` : `${word} together`;
  const { years, months } = calendarSpan(state.start_date, today);
  $("days-more").textContent = days >= 31 ? spanText({ years, months, days: 0 }) : "";
}

function drawVisit() {
  const { visit_date: date, visit_note: place } = state;
  const left = date ? daysBetween(dayOf(new Date()), date) : -1;
  $("visit-text").textContent = left < 0 ? "When do we meet next?"
    : left === 0 ? "Today is the day!"
      : `${plural(left, "day")} until ${place || "we meet"}`;
}

function drawStatus() {
  const { me, them, sent, opened_at: opened } = state;
  const needsCity = !hasPlace(me);
  let words = `No new note right now. Leave one for ${them.name}?`;
  if (needsCity) words = "Add your city to see the miles between us.";
  else if (sent.length === 1) words = `Your note is waiting for ${them.name}.`;
  else if (sent.length) words = `${sent.length} notes are waiting for ${them.name}.`;
  else if (opened) words = `${them.name} read your note ${ago(opened, Date.now())}.`;
  if ($("status").textContent !== words) $("status").textContent = words;
  $("add-place").hidden = !needsCity;
  $("take-back").hidden = needsCity || !sent.length;
  if (!$("take-back").dataset.armed) $("take-back").textContent = "Take it back";
}


// Love notes ------------------------------------------------------------------------

const view = () => $("card").dataset.view;
function setView(name) {
  $("card").dataset.view = $("actions").dataset.view = name;
  $("card-error").textContent = "";
}

// Hangs the oldest unread note on the line, still covered in ink.
async function showNextNote() {
  if (view() === "ink" && !state.waiting.some(({ id }) => id === note.id)) clearCard(); // It was taken back.
  const next = state.waiting.find(({ id }) => !read.has(id));
  if (view() !== "idle" || !next || note) return;
  note = { id: next.id };
  try {
    const { body } = await callApi(access, "read", { p_id: next.id });
    if (!body || view() !== "idle") { note = null; return; }
    $("words").textContent = body;
    $("words").dataset.size = body.length <= 28 ? "xl" : body.length <= 64 ? "l" : body.length <= 130 ? "m" : "s";
    $("words").setAttribute("aria-hidden", "true");
    setView("ink");
    await document.fonts.load("600 28px Caveat"); // The ink must fit the finished words.
    if (view() === "ink") note.ink = coverWithInk($("ink"), revealed);
  } catch {
    note = null; // Tried again at the next refresh.
  }
}

function revealed() {
  $("words").removeAttribute("aria-hidden");
  setView("read");
  read.add(note.id);
  erase(note.id).then(accept).catch(() => { /* Tried again at the next refresh. */ });
}

async function erase(id) {
  const answer = await callApi(access, "fade", { p_id: id });
  read.delete(id);
  return answer;
}

function clearCard() {
  note?.ink?.stop();
  note = null;
  $("words").textContent = "";
  setView("idle");
}

// Shrinks the card away to a point on the screen.
async function flyCard(x, y) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const box = $("card").getBoundingClientRect();
  const move = `translate(${x - box.x - box.width / 2}px, ${y - box.y - box.height / 2}px)`;
  await $("card").animate(
    [{ transform: "none" }, { transform: "translateY(-14px) scale(.9)", offset: 0.25 }, { transform: `${move} rotate(14deg) scale(.05)`, opacity: 0.6 }],
    { duration: 850, easing: "ease-in" },
  ).finished;
}

async function letGo() {
  const moon = $("moon").getBoundingClientRect();
  const [x, y] = [moon.x + moon.width / 2, moon.y + moon.height / 2];
  await flyCard(x, y);
  burst(x, y);
  clearCard();
}

$("reveal").addEventListener("click", () => note?.ink?.reveal());

$("let-go").addEventListener("click", async (event) => {
  event.currentTarget.disabled = true;
  await letGo();
  event.target.disabled = false;
  showNextNote();
});

$("write-back").addEventListener("click", async () => {
  await letGo();
  openWriting();
});

function openWriting() {
  if (view() === "ink") clearCard(); // Still unread, so it comes back afterwards.
  setView("write");
  $("draft").value = saved.get("draft") || "";
  countRoom();
  $("draft").focus();
}

function countRoom() {
  const left = 240 - $("draft").value.length;
  $("room").textContent = left < 60 ? `${plural(left, "letter")} left` : "";
}

$("open-write").addEventListener("click", openWriting);
$("cancel-write").addEventListener("click", () => { setView("idle"); showNextNote(); });
$("draft").addEventListener("input", () => { saved.set("draft", $("draft").value); countRoom(); });

$("write").addEventListener("submit", (event) => {
  event.preventDefault();
  const body = $("draft").value.trim();
  if (!body) return;
  attempt($("send"), $("card-error"), async () => {
    const answer = await callApi(access, "send", { p_body: body });
    $("draft").blur();
    saved.set("draft", "");
    const cat = catAt(state.them.home);
    await flyCard(cat.x, cat.y);
    burst(cat.x, cat.y);
    $("draft").value = "";
    setView("idle");
    accept(answer);
  });
});

// The second tap takes the note back, so a stray tap never does.
$("take-back").addEventListener("click", (event) => {
  const button = event.currentTarget;
  if (!button.dataset.armed) {
    button.dataset.armed = "yes";
    button.textContent = "Tap again to take it back";
    setTimeout(() => { button.dataset.armed = ""; drawStatus(); }, 4000);
    return;
  }
  button.dataset.armed = "";
  attempt(button, $("card-error"), () => change("take_back", { p_id: state.sent.at(-1).id }));
});

$("send-heart").addEventListener("click", (event) => {
  attempt(event.currentTarget, $("card-error"), async () => {
    await change("heart");
    flyHeart(state.me.home);
  });
});


// First run ------------------------------------------------------------------------

function open(code) {
  access = code;
  saved.set("code", encodeCode(code));
  // Keeping the code in the address lets "Add to Home Screen" carry it along.
  history.replaceState(null, "", `#${encodeCode(code)}`);
  $("start").hidden = $("switch").hidden = true;
  return refresh();
}

onSubmit($("join"), async () => {
  const code = decodeCode($("join-code").value);
  if (!code) throw new Error("That does not look like a Juntos link. Copy the whole link and try again.");
  await callApi(code, "state"); // Check it before keeping it.
  await open(code);
});

function projectHost(text) {
  const match = /([a-z0-9]+)\.supabase\.co/.exec(text) || /project\/([a-z0-9]+)/.exec(text) || /^([a-z0-9]{20})$/.exec(text);
  return match && `${match[1]}.supabase.co`;
}

// The secret key opens the whole database, so it must never end up in a link.
function isSecretKey(key) {
  if (key.startsWith("sb_secret_")) return true;
  try {
    return JSON.parse(atob(key.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).role === "service_role";
  } catch {
    return false;
  }
}

onSubmit($("setup"), async () => {
  const host = projectHost($("setup-url").value.trim());
  const key = $("setup-key").value.trim();
  if (!host) throw new Error("That project URL does not look right. It ends in .supabase.co.");
  if (isSecretKey(key)) throw new Error("That is the secret key. Keep it private, and paste the publishable key here.");
  const names = { mine: $("setup-name").value.trim(), theirs: $("setup-their-name").value.trim() };
  if (!names.mine || !names.theirs) throw new Error("Add both names.");
  const tokens = await callApi({ host, key }, "setup", {
    p_name: names.mine,
    p_their_name: names.theirs,
    p_home: $("setup-home").value,
    p_start_date: $("setup-start").value,
    p_miles: usesMiles(),
  });
  // Show the invite first: it exists only here, so nothing may get in its way.
  showInvite(names.theirs, { host, key, token: tokens.theirs });
  await open({ host, key, token: tokens.mine });
});

function usesMiles() {
  return /-(US|GB|LR|MM)$/i.test(navigator.language);
}

function showInvite(name, code) {
  $("invite-title").textContent = `Send this link to ${name}`;
  $("invite-link").value = `${SITE}#${encodeCode(code)}`;
  $("invite-share").hidden = !navigator.share;
  $("invite").showModal();
}

$("invite-share").addEventListener("click", () => {
  navigator.share({ url: $("invite-link").value }).catch(() => { /* Closed without sharing. */ });
});
$("invite-copy").addEventListener("click", (event) => copy(event.currentTarget, $("invite-link").value));
$("invite-done").addEventListener("click", () => $("invite").close());

async function copy(button, text) {
  const label = button.dataset.label ||= button.textContent;
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = "Copied";
  } catch {
    button.textContent = "Copy failed, try again";
  }
  setTimeout(() => { button.textContent = label; }, 2500);
}

const myLink = () => `${SITE}#${encodeCode(access)}`;


// Settings ---------------------------------------------------------------------------

function openSettings() {
  const { me, them } = state;
  drawPlace();
  $("set-name").value = me.name;
  $("set-home").value = me.home;
  $("set-start").value = state.start_date;
  $("set-visit").value = state.visit_date || "";
  $("set-visit-note").value = state.visit_note || "";
  $("set-units").value = me.miles ? "miles" : "km";
  resetNewLink();
  $("new-link-hint").textContent = `Use this if ${them.name} loses the link. The old link and widget stop working.`;
  $("settings").showModal();
  loadWidgetSources();
}

function drawPlace() {
  const { me } = state;
  const shared = me.kind === "shared" ? `, shared ${ago(me.at, Date.now())}` : "";
  $("place-now").textContent = hasPlace(me) ? `${me.place}${shared}` : "Not set yet.";
}

$("open-settings").addEventListener("click", openSettings);
for (const id of ["add-place", "visit"]) $(id).addEventListener("click", openSettings);
$("close-settings").addEventListener("click", () => $("settings").close());

onSubmit($("details"), async () => {
  await change("settings", {
    p_name: $("set-name").value,
    p_home: $("set-home").value,
    p_miles: $("set-units").value === "miles",
    p_start_date: $("set-start").value,
    p_visit_date: $("set-visit").value || null,
    p_visit_note: $("set-visit-note").value,
  });
  $("settings").close();
});

async function savePlace(place, lat, lon, kind) {
  const round = (n) => Math.round(n * 100) / 100;
  await change("place", { p_place: place.slice(0, 80), p_lat: round(lat), p_lon: round(lon), p_kind: kind });
  $("city").value = "";
  $("cities").replaceChildren();
  drawPlace();
}

let searchTimer = 0;
let search = 0;
$("city").addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(findCities, 300);
});

async function findCities() {
  const turn = ++search;
  const text = $("city").value.trim();
  $("place-error").textContent = "";
  if (text.length < 2) return $("cities").replaceChildren();
  let results;
  try {
    const query = new URLSearchParams({ name: text, count: 6, language: "en" });
    const response = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${query}`);
    if (!response.ok) throw new Error();
    results = (await response.json()).results || [];
  } catch {
    if (turn === search) $("place-error").textContent = "City search is not answering. Try again in a moment.";
    return;
  }
  if (turn !== search) return;
  if (!results.length) $("place-error").textContent = `No city found for "${text}".`;
  $("cities").replaceChildren(...results.map(cityRow));
}

function cityRow(city) {
  const row = document.createElement("li");
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = [city.name, city.admin1, city.country].filter(Boolean).join(", ");
  const region = city.country_code === "US" ? city.admin1 : city.country;
  const place = [city.name, region].filter(Boolean).join(", ");
  button.addEventListener("click", () =>
    attempt(button, $("place-error"), () => savePlace(place, city.latitude, city.longitude, "city")));
  row.append(button);
  return row;
}

$("share-place").addEventListener("click", (event) => {
  attempt(event.currentTarget, $("place-error"), async () => {
    const position = await new Promise((resolve, reject) => {
      if (!navigator.geolocation) return reject(new Error("This browser cannot share a location."));
      navigator.geolocation.getCurrentPosition(resolve, (error) => reject(new Error(
        error.code === 1
          ? "Location is turned off for this page. Allow it in your iPhone settings, or pick a city."
          : "Your location could not be found. Try again, or pick a city.",
      )), { timeout: 15000, maximumAge: 600000 });
    });
    await savePlace("Current location", position.coords.latitude, position.coords.longitude, "shared");
  });
});

// Loaded ahead of the tap, because Safari only allows copying right at the tap.
async function loadWidgetSources() {
  if (widgetSources) return;
  try {
    const read = async (file) => {
      const response = await fetch(file);
      if (!response.ok) throw new Error();
      return response.text();
    };
    widgetSources = await Promise.all([read("core.js"), read("widget.js")]);
    $("copy-widget").disabled = false;
  } catch {
    $("copy-widget").textContent = "Could not load the script. Close Settings and try again.";
  }
}

$("copy-widget").addEventListener("click", (event) =>
  copy(event.currentTarget, buildWidget(...widgetSources, encodeCode(access), SITE)));

$("copy-mine").addEventListener("click", (event) => copy(event.currentTarget, myLink()));

function resetNewLink() {
  $("new-link").dataset.armed = "";
  $("new-link").textContent = `Make a new link for ${state.them.name}`;
}

$("new-link").addEventListener("click", (event) => {
  const button = event.currentTarget;
  if (!button.dataset.armed) {
    button.dataset.armed = "yes";
    button.textContent = `Tap again to replace ${state.them.name}'s link`;
    return;
  }
  attempt(button, $("link-error"), async () => {
    const { theirs } = await callApi(access, "new_link");
    $("settings").close();
    showInvite(state.them.name, { ...access, token: theirs });
  });
});


// Start --------------------------------------------------------------------------------

function start() {
  const stored = decodeCode(saved.get("code"));
  const linked = decodeCode(location.hash);
  if (stored && linked && encodeCode(stored) !== encodeCode(linked)) {
    $("switch").hidden = false;
    $("switch-new").onclick = () => {
      saved.set("heart", 0);
      open(linked);
    };
    $("switch-keep").onclick = () => open(stored);
    return;
  }
  const code = linked || stored;
  if (!code) {
    $("start").hidden = false;
    return;
  }
  try {
    // Show the last known picture at once, then fetch the latest.
    if (stored) accept(JSON.parse(saved.get("state")));
  } catch { /* Nothing saved yet. */ }
  open(code);
}

start();
if (!state) drawScene();

const refreshIfOpen = () => { if (access && !document.hidden) refresh(); };
setInterval(refreshIfOpen, REFRESH_MS);
document.addEventListener("visibilitychange", refreshIfOpen);

// A note you have read is gone once you have been away for a minute.
let leftAt = 0;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) leftAt = Date.now();
  else if (view() === "read" && Date.now() - leftAt > 60000) clearCard();
});

setInterval(() => { if (state) draw(); }, 60000); // Keeps "5 min ago" and the day counts right.
