// A small stand-in for the Scriptable app, enough to run the widget script here.
// It records what the widget draws. It does not copy how iOS lays text out.
import { readFileSync } from "node:fs";
import { buildWidget } from "../docs/build-widget.js";

const read = (file) => readFileSync(new URL(`../docs/${file}`, import.meta.url), "utf8");
const AsyncFunction = (async () => {}).constructor;

class Node {
  constructor(type) { this.type = type; this.children = []; }
  add(type, values) { const node = Object.assign(new Node(type), values); this.children.push(node); return node; }
  addText(text) {
    if (typeof text !== "string") throw new TypeError("addText needs a string");
    return this.add("text", { text });
  }
  addSpacer(length) { return this.add("spacer", { length }); }
  addStack() { return this.add("stack", { direction: "row" }); }
  addImage(image) {
    if (!image) throw new TypeError("addImage needs an image");
    return this.add("image", { image });
  }
  layoutVertically() { this.direction = "column"; }
  setPadding(...padding) { this.padding = padding; }
  centerAlignContent() { this.align = "center"; }
  centerAlignText() { this.align = "center"; }
  get texts() { return this.type === "text" ? [this.text] : this.children.flatMap((c) => c.texts); }
  get images() { return this.type === "image" ? [this.image] : this.children.flatMap((c) => c.images); }
  get urls() { return [this.url, ...this.children.flatMap((c) => c.urls)].filter(Boolean); }
}

export async function runWidget({ family = null, query = {}, screen = { width: 430, height: 932 }, api, code, site, files = new Map(), pictures = true, choice = 0, typed = "" }) {
  const result = { widget: null, alerts: [], opened: [], done: false, files };
  class ListWidget extends Node {
    constructor() { super("widget"); this.direction = "column"; }
    async presentMedium() { result.widget = this; }
  }
  class Request {
    constructor(url) { this.url = url; }
    async loadJSON() {
      const { status, body } = await api(this.url, this);
      this.response = { statusCode: status };
      return body;
    }
    async loadImage() {
      if (!pictures) throw new Error("offline");
      return this.url;
    }
  }
  class Alert {
    constructor() { this.actions = []; this.fields = []; result.alerts.push(this); }
    addAction(title) { this.actions.push(title); }
    addCancelAction() {}
    addTextField(placeholder) { this.fields.push(placeholder); }
    textFieldValue() { return typed; }
    async presentAlert() { return 0; }
    async presentSheet() { return choice; }
  }
  const files_ = {
    documentsDirectory: () => "/docs", joinPath: (a, b) => `${a}/${b}`,
    writeString: (path, text) => files.set(path, text), readString: (path) => files.get(path),
    writeImage: (path, image) => files.set(path, image), readImage: (path) => files.get(path), fileExists: (path) => files.has(path),
  };
  const scope = {
    ListWidget, Request, Alert,
    Color: class { constructor(hex, alpha = 1) { Object.assign(this, { hex, alpha }); } },
    Size: class { constructor(w, h) { Object.assign(this, { w, h }); } },
    Device: { screenSize: () => screen },
    Font: new Proxy({}, { get: (_, name) => (size) => ({ name, size }) }),
    FileManager: { local: () => files_ },
    URLScheme: { forRunningScript: () => "scriptable:///run/Juntos" },
    Safari: { open: (url) => result.opened.push(url) },
    Script: { setWidget: (widget) => { result.widget = widget; }, complete: () => { result.done = true; } },
    config: { widgetFamily: family, runsInWidget: Boolean(family) && !family.startsWith("accessory"), runsInAccessoryWidget: Boolean(family?.startsWith("accessory")) },
    args: { queryParameters: query },
  };
  const script = buildWidget(read("core.js"), read("widget.js"), code, site);
  await new AsyncFunction(...Object.keys(scope), script)(...Object.values(scope));
  return result;
}
