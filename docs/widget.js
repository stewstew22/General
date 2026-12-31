// Juntos: Home Screen and Lock Screen widget for the Scriptable app.
// Copy this from Settings on the web page, which fills in your private code.
// It never shows the words of a love note. Tap the widget to open the note.

/* SETTINGS */
/* CORE */
const access = decodeCode(CODE);

const NIGHT = new Color("#1b2449");
const CREAM = new Color("#fffaf0");
const MOON = new Color("#fff0c9");
const INK = new Color("#2b1b45");
const LOVE = new Color("#d6334e");
const GOLD = new Color("#ffd75e");
const WHITE = new Color("#ffffff");
const DUSK = new Color("#1c1436", 0.78);

// Widgets are a little smaller on smaller iPhones, so everything is scaled.
const K = (() => {
  const { width, height } = Device.screenSize();
  const small = width >= 414 ? 170 : width >= 390 ? 158 : width < 375 ? 141 : height >= 812 ? 155 : 148;
  return small / 170;
})();

async function callApi(name, values = {}) {
  const request = new Request(rpcUrl(access.host, name));
  request.method = "POST";
  request.headers = { apikey: access.key, "Content-Type": "application/json" };
  request.body = JSON.stringify({ p_token: access.token, ...values });
  request.timeoutInterval = 15;
  const answer = await request.loadJSON();
  if (request.response.statusCode >= 400) throw new Error(answer.message || "The database did not answer.");
  return answer;
}

const files = FileManager.local();
const saved = (name) => files.joinPath(files.documentsDirectory(), `juntos-${name}`);

// The last good answer is kept, so the widget still shows something offline.
async function loadState() {
  const path = saved("state.json");
  try {
    const state = await callApi("state");
    files.writeString(path, JSON.stringify(state));
    return state;
  } catch (error) {
    if (files.fileExists(path)) return JSON.parse(files.readString(path));
    throw error;
  }
}

// Pictures are downloaded once. Raise the number when the drawings change.
async function picture(name) {
  const path = saved(`2-${name}`);
  if (files.fileExists(path)) return files.readImage(path);
  try {
    const image = await new Request(`${SITE}art/${name}`).loadImage();
    files.writeImage(path, image);
    return image;
  } catch {
    return null; // The widget still works without it, and tries again next time.
  }
}

// What the widget says, worked out once for every size.
function describe({ me, them, start_date: start, visit_date: visit, visit_note: place, waiting }) {
  const today = dayOf(new Date());
  const distance = distanceBetween(me, them);
  const days = daysBetween(start, today);
  const left = visit ? daysBetween(today, visit) : -1;
  return {
    name: them.name,
    notes: waiting.length,
    distance: !distance ? "" : distance.near ? "Together!" : `${distance.value.toLocaleString()} ${distance.unit}`,
    short: !distance ? "? miles" : distance.near ? "Together!" : `${distance.value.toLocaleString()} ${me.miles ? "mi" : "km"}`,
    days,
    left,
    visit: left < 0 ? "" : left === 0 ? "Today is the day!" : `${plural(left, "day")} until ${place || "we meet"}`,
    heart: them.heart_at && Date.now() - them.heart_at < 3 * 3600000 ? `♥\uFE0E ${THINKING[them.home]}` : "",
  };
}


// Drawing ----------------------------------------------------------------------

function text(parent, words, size, color, weight = "bold") {
  const node = parent.addText(words);
  node.font = Font[`${weight}RoundedSystemFont`](size * K);
  node.textColor = color;
  node.lineLimit = 1;
  node.minimumScaleFactor = 0.6;
  return node;
}

function stack(parent, vertical = false) {
  const node = parent.addStack();
  if (vertical) node.layoutVertically();
  node.centerAlignContent();
  return node;
}

// A row whose content sits in the middle.
function middle(parent, draw) {
  const row = stack(parent);
  row.addSpacer();
  draw(row);
  row.addSpacer();
}

function pill(parent, words, size, color, background) {
  const node = stack(parent);
  node.backgroundColor = background;
  node.cornerRadius = size * K;
  node.setPadding(size * 0.3 * K, size * 0.8 * K, size * 0.3 * K, size * 0.8 * K);
  text(node, words, size, color);
  return node;
}

// The moon counts the days. A pale ring around it makes it glow.
function moon(parent, view, size) {
  const ring = size * 0.07;
  const glow = stack(parent);
  glow.backgroundColor = new Color("#fff0c9", 0.22);
  glow.cornerRadius = (size / 2 + ring) * K;
  glow.setPadding(ring * K, ring * K, ring * K, ring * K);
  const disc = stack(glow, true);
  disc.size = new Size(size * K, size * K);
  disc.backgroundColor = MOON;
  disc.cornerRadius = (size / 2) * K;
  const big = size > 90;
  disc.addSpacer();
  middle(disc, (row) => text(row, Math.abs(view.days).toLocaleString(), size * 0.31, INK, "heavy"));
  middle(disc, (row) => text(row, view.days < 0 ? "days to go" : big ? "days together" : "days", size * (big ? 0.115 : 0.17), INK, "semibold"));
  disc.addSpacer();
}

const noteWords = (view) => (view.notes > 1 ? `${view.notes} love notes` : "Love note!");

function envelope(parent, view, width, image, label = true) {
  const holder = stack(parent, true);
  if (image) middle(holder, (row) => { row.addImage(image).imageSize = new Size(width * K, width * 0.733 * K); });
  if (label) middle(holder, (row) => text(row, noteWords(view), width * 0.15, WHITE));
}

// A fresh heart comes first, then the countdown.
function news(parent, view, size) {
  const words = view.heart || view.visit;
  if (words) pill(parent, words, size, view.heart ? WHITE : GOLD, DUSK);
}

function heartButton(parent, size) {
  const run = URLScheme.forRunningScript();
  const button = pill(parent, "♥\uFE0E Send", size, WHITE, LOVE);
  button.url = `${run}${run.includes("?") ? "&" : "?"}action=heart`;
}

// Both small sizes: what hangs in the sky, and what hangs on the string.
function sky(widget, view, mail, moonSize, envelopeWidth) {
  middle(widget, (row) => (view.notes ? envelope(row, view, envelopeWidth, mail, false) : moon(row, view, moonSize)));
  widget.addSpacer();
}

function onString(widget, view, words, size) {
  middle(widget, (row) => (view.notes ? pill(row, noteWords(view), size, WHITE, LOVE) : pill(row, words, size, INK, CREAM)));
}

function smallWidget(widget, view, mail) {
  widget.setPadding(7 * K, 6 * K, 5 * K, 6 * K);
  sky(widget, view, mail, 62, 76);
  onString(widget, view, view.short, 11);
  widget.addSpacer(12 * K);
  middle(widget, (row) => news(row, view, 11));
}

function mediumWidget(widget, view, mail) {
  widget.setPadding(7 * K, 10 * K, 8 * K, 10 * K);
  sky(widget, view, mail, 58, 74);
  onString(widget, view, view.distance || "? miles", 12);
  widget.addSpacer(9 * K);
  const row = stack(widget);
  news(row, view, 12);
  row.addSpacer();
  heartButton(row, 12);
}

function largeWidget(widget, view, mail) {
  widget.setPadding(16 * K, 12 * K, 9 * K, 12 * K);
  middle(widget, (row) => {
    moon(row, view, view.notes ? 122 : 146);
    if (!view.notes) return;
    row.addSpacer(20 * K);
    envelope(row, view, 126, mail);
  });
  widget.addSpacer(10 * K);
  middle(widget, (row) => news(row, view, 16));
  widget.addSpacer();
  middle(widget, (row) => pill(row, view.distance || "Add both cities", 15, INK, CREAM));
  widget.addSpacer(6 * K);
  const row = stack(widget);
  row.addSpacer();
  heartButton(row, 15);
}

function lockScreenWidget(widget, view, family) {
  if (family === "accessoryInline") {
    widget.addText(view.notes ? `💌 Love note from ${view.name}` : [`♥\uFE0E ${plural(view.days, "day")}`, view.distance].filter(Boolean).join(" · "));
    return;
  }
  if (family === "accessoryCircular") {
    widget.addAccessoryWidgetBackground = true;
    const counting = view.left > 0;
    const lines = view.notes ? ["💌", "note"] : counting ? [String(view.left), "to go"] : [view.days.toLocaleString(), "days"];
    text(widget, lines[0], 20, WHITE, "heavy").centerAlignText();
    text(widget, lines[1], 11, WHITE, "medium").centerAlignText();
    return;
  }
  text(widget, view.notes ? `💌 Love note from ${view.name}` : view.heart || `${view.name} ♥\uFE0E`, 15, WHITE);
  text(widget, [plural(view.days, "day"), view.distance].filter(Boolean).join(" · "), 14, WHITE, "medium");
  if (view.visit) text(widget, view.visit, 14, WHITE, "medium");
}

async function makeWidget(state, family) {
  const widget = new ListWidget();
  widget.url = `${SITE}#${CODE}`;
  widget.refreshAfterDate = new Date(Date.now() + 15 * 60000);
  const view = describe(state);
  if (family.startsWith("accessory")) {
    lockScreenWidget(widget, view, family);
    return widget;
  }
  const size = family === "small" || family === "medium" ? family : "large";
  widget.backgroundColor = NIGHT;
  const scene = await picture(`widget-${size}.jpg`);
  if (scene) widget.backgroundImage = scene;
  const mail = view.notes ? await picture("envelope.png") : null;
  ({ small: smallWidget, medium: mediumWidget, large: largeWidget })[size](widget, view, mail);
  return widget;
}

function errorWidget(message) {
  const widget = new ListWidget();
  widget.backgroundColor = NIGHT;
  widget.refreshAfterDate = new Date(Date.now() + 5 * 60000);
  text(widget, "Juntos", 16, WHITE);
  text(widget, message, 13, GOLD, "medium").lineLimit = 5;
  return widget;
}


// When you open the script yourself ------------------------------------------------

async function say(title, message = "") {
  const alert = new Alert();
  alert.title = title;
  alert.message = message;
  alert.addAction("OK");
  await alert.presentAlert();
}

async function writeNote(name) {
  const alert = new Alert();
  alert.title = `A love note for ${name}`;
  alert.addTextField("It disappears after it is read");
  alert.addAction("Send");
  alert.addCancelAction("Cancel");
  if ((await alert.presentAlert()) === -1) return;
  const body = alert.textFieldValue(0).trim();
  if (!body) return;
  if (body.length > 240) throw new Error(`That note is ${body.length} letters long. The most is 240.`);
  await callApi("send", { p_body: body });
  await say(`On its way to ${name}`);
}

async function sendHeart(name) {
  await callApi("heart");
  await say("♥", `${name} will see your heart.`);
}

async function showMenu(state) {
  const name = state.them.name;
  const menu = new Alert();
  menu.title = "Juntos";
  for (const action of ["Send a heart", "Write a love note", "Open our page", "Preview the widget"]) menu.addAction(action);
  menu.addCancelAction("Cancel");
  const choice = await menu.presentSheet();
  if (choice === 0) await sendHeart(name);
  if (choice === 1) await writeNote(name);
  if (choice === 2) Safari.open(`${SITE}#${CODE}`);
  if (choice === 3) await (await makeWidget(state, "medium")).presentMedium();
}

async function main() {
  const inWidget = config.runsInWidget || config.runsInAccessoryWidget;
  try {
    const state = await loadState();
    if (inWidget) Script.setWidget(await makeWidget(state, config.widgetFamily || "medium"));
    else if (args.queryParameters.action === "heart") await sendHeart(state.them.name);
    else await showMenu(state);
  } catch (error) {
    if (inWidget) Script.setWidget(errorWidget(error.message));
    else await say("That did not work", error.message);
  }
  Script.complete();
}

await main();
