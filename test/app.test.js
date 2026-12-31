// Two phones, one space: the real app in a browser against a real database.
// Needs Docker and Playwright (npm i --no-save playwright). Set SHOTS=folder to keep pictures.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { extname } from "node:path";
import test, { after, before } from "node:test";
import { hasDocker, startBackend } from "./backend.js";

let playwright;
try { playwright = createRequire(import.meta.url)("playwright"); } catch { /* Not installed. */ }
const skip = !hasDocker() ? "Docker is not running" : !playwright ? "Playwright is not installed" : false;

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".woff2": "font/woff2", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml" };
const CITIES = {
  Austin: [{ name: "Austin", admin1: "Texas", country: "United States", country_code: "US", latitude: 30.26715, longitude: -97.74306 }],
  Lisbon: [{ name: "Lisbon", admin1: "Lisbon", country: "Portugal", country_code: "PT", latitude: 38.71667, longitude: -9.13333 }],
};
const shots = process.env.SHOTS;
let backend, server, browser, site;

before(async () => {
  if (skip) return;
  backend = await startBackend(54420);
  server = createServer(async (request, response) => {
    const path = new URL(request.url, "http://x").pathname.replace(/\/$/, "/index.html");
    try {
      const body = await readFile(new URL(`../docs${path}`, import.meta.url));
      response.writeHead(200, { "Content-Type": TYPES[extname(path)] || "text/plain" }).end(body);
    } catch { response.writeHead(404).end(); }
  }).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  site = `http://127.0.0.1:${server.address().port}/`;
  browser = await playwright.chromium.launch();
});
after(async () => { await browser?.close(); server?.close(); backend?.stop(); });

async function phone(options = {}) {
  const context = await browser.newContext({ ...playwright.devices["iPhone 15"], locale: "en-US", permissions: ["clipboard-read", "clipboard-write", "geolocation"], ...options });
  context.setDefaultTimeout(6000);
  const page = await context.newPage();
  page.problems = [];
  page.on("pageerror", (error) => page.problems.push(error.message));
  page.on("console", (message) => { if (/Content Security Policy|attribute|404/.test(message.text())) page.problems.push(message.text()); });
  await context.route("https://demo.supabase.co/**", async (route) => {
    const path = new URL(route.request().url()).pathname.replace("/rest/v1", "");
    if (context.offline) return route.abort();
    const response = await route.fetch({ url: backend.url + path });
    return route.fulfill({ response, headers: { ...response.headers(), "access-control-allow-origin": "*" } });
  });
  await context.route("https://geocoding-api.open-meteo.com/**", (route) => {
    const name = new URL(route.request().url()).searchParams.get("name");
    const body = CITIES[name] ? { results: CITIES[name] } : {};
    return route.fulfill({ json: body, headers: { "access-control-allow-origin": "*" } });
  });
  return page;
}

async function shot(page, name, options = {}) {
  if (!shots) return;
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${shots}/${name}.png`, ...options });
}

async function pickCity(page, name) {
  await page.fill("#city", name);
  await page.click("#cities button");
  await page.waitForFunction((n) => document.getElementById("place-now").textContent.includes(n), name);
}

const LOVE = "The jacaranda on our corner finally opened.\n<img src=x onerror=alert(1)>";
const SWAYING = { force: true }; // The card never hangs still, and a finger does not mind.
const notesWithWords = () => backend.sql("select count(*) from together.note where body is not null");

async function until(check) {
  for (let i = 0; i < 50; i += 1) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.fail("That did not happen in time");
}

async function write(page, words) {
  await page.click("#open-write");
  await page.fill("#draft", words);
  await page.click("#send");
  await page.waitForSelector("#card[data-view=idle]");
}

// Rubs back and forth over the ink, like a finger.
async function swipe(page, rows) {
  const box = await page.locator("#ink").boundingBox();
  await page.mouse.move(box.x + 4, box.y + 12);
  await page.mouse.down();
  for (let row = 0; row < rows; row += 1) {
    const y = box.y + 12 + (row * box.height) / rows;
    await page.mouse.move(row % 2 ? box.x + box.width - 4 : box.x + 4, y, { steps: 3 });
    await page.mouse.move(row % 2 ? box.x + 4 : box.x + box.width - 4, y, { steps: 12 });
  }
  await page.mouse.up();
}

test("two people set up, write, and see each other", { skip }, async (t) => {
  const sam = await phone();
  const alex = await phone({ reducedMotion: "reduce" });
  let invite;

  await t.test("first run refuses the secret key, then makes the space", async () => {
    await sam.goto(site);
    await sam.click("summary");
    await shot(sam, "1-start", { fullPage: true });
    await sam.fill("#setup-url", "https://supabase.com/dashboard/project/demo");
    await sam.fill("#setup-key", "sb_secret_abc");
    await sam.fill("#setup-name", "Sam");
    await sam.fill("#setup-their-name", "Alex");
    await sam.selectOption("#setup-home", "US");
    await sam.fill("#setup-start", "2023-09-14");
    await sam.click("#setup button");
    await sam.waitForFunction(() => /secret key/.test(document.querySelector("#setup .error").textContent));
    await sam.fill("#setup-key", "sb_publishable_test");
    await sam.click("#setup button");
    await sam.waitForSelector("#invite[open]");
    invite = await sam.inputValue("#invite-link");
    await shot(sam, "2-invite");
    await sam.click("#invite-done");
    assert.equal(await sam.textContent("#names"), "Sam & Alex");
  });

  await t.test("the invite link opens the other side", async () => {
    await alex.goto(invite);
    await alex.waitForSelector("#home:not([hidden])");
    assert.equal(await alex.textContent("#names"), "Alex & Sam");
    await shot(alex, "3-empty", { fullPage: true });
  });

  await t.test("cities give the distance", async () => {
    await sam.click("#add-place", SWAYING);
    await sam.fill("#city", "Nowhereville");
    await sam.waitForFunction(() => /No city found/.test(document.getElementById("place-error").textContent));
    await pickCity(sam, "Austin");
    await sam.fill("#set-visit", "2099-02-14");
    await sam.fill("#set-visit-note", "Lisbon");
    await shot(sam, "4-settings", { fullPage: true });
    await sam.click("#details button");
    await sam.waitForSelector("#settings", { state: "hidden" });
    await alex.click("#open-settings");
    await pickCity(alex, "Lisbon");
    await alex.click("#close-settings");
    await alex.waitForFunction(() => /^[45],\d{3} miles$/.test(document.querySelector(".miles")?.textContent));
    assert.match(await alex.textContent("#visit-text"), /^[\d,]+ days until Lisbon$/);
    assert.match(await alex.textContent("#days"), /^\d,\d{3}$/);
  });

  await t.test("a note arrives covered, and swiping reveals and erases it", async () => {
    await write(alex, LOVE);
    await alex.waitForFunction(() => /Your note is waiting for Sam/.test(document.getElementById("status").textContent));
    await shot(alex, "5-sent");
    await sam.reload();
    await sam.waitForSelector("#card[data-view=ink]");
    assert.equal(await sam.getAttribute("#words", "aria-hidden"), "true");
    await shot(sam, "6-covered");

    await swipe(sam, 1);
    assert.equal(await sam.getAttribute("#card", "data-view"), "ink", "one stroke is not enough");
    assert.equal(notesWithWords(), "1", "still safe in the database");
    await swipe(sam, 6);
    await sam.waitForSelector("#card[data-view=read]");
    assert.equal(await sam.textContent("#words"), LOVE);
    assert.equal(await sam.locator("#words img").count(), 0);
    await shot(sam, "7-read");
    await until(() => notesWithWords() === "0");
  });

  await t.test("a read note is gone after letting go, and the sender knows", async () => {
    await sam.click("#let-go");
    await sam.waitForSelector("#card[data-view=idle]");
    await sam.reload();
    await sam.waitForSelector("#card[data-view=idle]");
    assert.ok(!(await sam.content()).includes("jacaranda"));
    assert.ok(!(await sam.evaluate(() => JSON.stringify({ ...localStorage }))).includes("jacaranda"));
    await alex.reload();
    await alex.waitForFunction(() => /Sam read your note just now/.test(document.getElementById("status").textContent));
  });

  await t.test("several notes come one at a time, also with the keyboard", async () => {
    await write(alex, "First");
    await write(alex, "Second");
    await sam.reload();
    for (const words of ["First", "Second"]) {
      await sam.waitForFunction((w) => document.querySelector("#card[data-view=ink]") && document.getElementById("words").textContent === w, words);
      await sam.focus("#reveal");
      await sam.keyboard.press("Enter");
      await sam.waitForSelector("#card[data-view=read]");
      await sam.click("#let-go");
    }
    await sam.waitForSelector("#card[data-view=idle]");
    await until(() => notesWithWords() === "0");
  });

  await t.test("a heart flies over", async () => {
    await sam.click("#send-heart");
    await sam.waitForFunction(() => !document.getElementById("send-heart").disabled);
    await alex.reload();
    await alex.waitForFunction(() => /Thinking of you/.test(document.querySelector(".bubble")?.textContent));
    await shot(alex, "8-heart");
  });

  await t.test("taking a note back needs two taps, and works while it is on their card", async () => {
    await write(sam, "Typo");
    await alex.reload();
    await alex.waitForSelector("#card[data-view=ink]");
    await sam.click("#take-back", SWAYING);
    assert.equal(notesWithWords(), "1");
    await sam.click("#take-back", SWAYING);
    await until(() => notesWithWords() === "0");
    await alex.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await alex.waitForSelector("#card[data-view=idle]");
    assert.equal(await alex.textContent("#words"), "");
  });

  await t.test("a note read while the connection drops is erased later", async () => {
    await write(alex, "Tunnel");
    await sam.reload();
    await sam.waitForSelector("#card[data-view=ink]");
    sam.context().offline = true;
    await swipe(sam, 6);
    await sam.waitForSelector("#card[data-view=read]");
    assert.equal(notesWithWords(), "1");
    sam.context().offline = false;
    await sam.click("#let-go");
    await sam.waitForSelector("#card[data-view=idle]");
    await sam.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await until(() => notesWithWords() === "0");
    assert.equal(await sam.getAttribute("#card", "data-view"), "idle");
  });

  await t.test("the copied widget script carries this person's code", async () => {
    await sam.click("#open-settings");
    await sam.click("#copy-widget:not([disabled])");
    const script = await sam.evaluate(() => navigator.clipboard.readText());
    const code = new URL(sam.url()).hash.slice(1);
    assert.ok(script.includes(`const CODE = "${code}";`));
    assert.ok(!/^export |SETTINGS \*\/|CORE \*\//m.test(script));
    await sam.click("#close-settings");
  });

  await t.test("offline keeps the draft and says what happened", async () => {
    sam.context().offline = true;
    await sam.click("#open-write");
    await sam.fill("#draft", "Written on a plane");
    await shot(sam, "9-writing");
    await sam.click("#send");
    await sam.waitForFunction(() => /Could not connect/.test(document.getElementById("card-error").textContent));
    await sam.reload();
    await sam.waitForSelector("#banner:not([hidden])");
    await sam.click("#open-write");
    assert.equal(await sam.inputValue("#draft"), "Written on a plane");
    assert.equal(await sam.textContent("#names"), "Sam & Alex");
    sam.context().offline = false;
  });

  await t.test("sharing a location rounds it", async () => {
    await alex.context().setGeolocation({ latitude: 38.712345, longitude: -9.145678 });
    await alex.click("#open-settings");
    await alex.click("#share-place");
    await alex.waitForFunction(() => /Current location, shared just now/.test(document.getElementById("place-now").textContent));
    assert.equal(backend.sql("select lat, lon from together.person where slot = 2"), "38.71|-9.15");
    await alex.click("#close-settings");
  });

  await t.test("a replaced link stops working and the new one takes over", async () => {
    await sam.reload();
    await sam.click("#open-settings");
    await sam.click("#new-link");
    await sam.click("#new-link");
    await sam.waitForSelector("#invite[open]");
    const fresh = await sam.inputValue("#invite-link");
    await alex.reload();
    await alex.waitForSelector("#start:not([hidden])");
    assert.match(await alex.textContent("#banner"), /no longer works/);
    await alex.fill("#join-code", fresh);
    await alex.click("#join button");
    await alex.waitForSelector("#start", { state: "hidden" });
    await alex.waitForSelector("#banner", { state: "hidden" });
  });

  await t.test("nothing broke and nothing scrolls sideways", async () => {
    for (const page of [sam, alex]) {
      assert.deepEqual(page.problems, []);
      for (const width of [320, 375, 393, 430]) {
        await page.setViewportSize({ width, height: 800 });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}`);
      }
    }
  });
});
