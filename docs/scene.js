// The landscape: two cats, a llama, and the line between them.
import { ago, distanceBetween, THINKING } from "./core.js";

const SVG = "http://www.w3.org/2000/svg";
const HEART = "M0 9C-9 2.5-11-1.5-11-5A5.6 5.6 0 0 1 0-6.5 5.6 5.6 0 0 1 11-5C11-1.5 9 2.5 0 9Z";
const BUBBLE_HOURS = 12;
const calm = matchMedia("(prefers-reduced-motion: reduce)");

// Where each cat's name and speech bubble go, in the drawing's own units.
const SPOTS = { US: { x: 464, tag: 208, bubble: 2 }, PE: { x: 686, tag: 226, bubble: 30 } };
const MIDDLE = { x: 575, y: 176 };

const ready = Promise.all([fetch("art/scene.svg").then((r) => r.text()), document.fonts.load("600 16px Fredoka")]).then(([text]) => {
  const svg = document.importNode(new DOMParser().parseFromString(text, "image/svg+xml").documentElement, true);
  svg.removeAttribute("width");
  svg.removeAttribute("height");
  svg.setAttribute("aria-hidden", "true");
  document.getElementById("land").append(svg);
  return svg;
});
let signs = null;

function add(parent, tag, attributes, text) {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  if (text) node.textContent = text;
  parent.append(node);
  return node;
}

// A rounded sign with one or two centred lines, as wide as its words need.
function sign(className, x, y, lines, least = 0) {
  const group = add(signs, "g", { class: `sign ${className}`, transform: `translate(${x} ${y})` });
  const plate = add(group, "rect", {});
  let bottom = 0;
  let widest = least;
  for (const [kind, words] of lines) {
    const size = kind === "small" ? 11.5 : className === "miles" ? 17 : 14;
    bottom += size * 1.18;
    const line = add(group, "text", { class: kind, y: bottom, "font-size": size }, words);
    widest = Math.max(widest, line.getComputedTextLength());
  }
  const width = Math.min(widest + 22, 170);
  for (const [name, value] of Object.entries({ x: -width / 2, y: -3, width, height: bottom + 11, rx: 12 })) plate.setAttribute(name, value);
  return group;
}

export async function drawScene(state) {
  const svg = await ready;
  signs?.remove();
  signs = add(svg, "g", {});
  if (!state) return;
  const { me, them } = state;
  for (const person of [me, them]) {
    const { x, tag } = SPOTS[person.home];
    const city = person.place?.split(",")[0];
    sign("tag", x, tag, [["name", person.name], city && ["small", city]].filter(Boolean));
  }
  const distance = distanceBetween(me, them);
  const words = !distance ? "? miles" : distance.near ? "Together!" : `${distance.value.toLocaleString()} ${distance.unit}`;
  sign("miles", MIDDLE.x, MIDDLE.y, [["name", words]]);
  if (them.heart_at && Date.now() - them.heart_at < BUBBLE_HOURS * 3600000) {
    const { x, bubble } = SPOTS[them.home];
    const group = sign("bubble", x, bubble, [["name", `♥\uFE0E ${THINKING[them.home]}`], ["small", ago(them.heart_at, Date.now())]]);
    add(group, "path", { d: "M-7 40 0 50 7 40Z" });
  }
}

function hop(svg, home) {
  const cat = svg.querySelector(home === "US" ? ".us" : ".pe");
  cat.classList.remove("hop");
  cat.getBoundingClientRect(); // Lets the same animation start again.
  cat.classList.add("hop");
}

// Sends a heart along the line from one country to the other.
export async function flyHeart(from) {
  const svg = await ready;
  const to = from === "US" ? "PE" : "US";
  if (calm.matches) return;
  hop(svg, from);
  const line = svg.getElementById("string");
  const length = line.getTotalLength();
  const heart = add(svg, "path", { class: "flying", d: HEART });
  const started = performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - started) / 1700);
    const eased = t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2;
    const { x, y } = line.getPointAtLength(length * (from === "US" ? eased : 1 - eased));
    heart.setAttribute("transform", `translate(${x} ${y - 6 - Math.sin(Math.PI * t) * 26}) rotate(${Math.sin(t * 14) * 14}) scale(${0.8 + Math.sin(Math.PI * t) * 1.1})`);
    if (t < 1) return requestAnimationFrame(step);
    const box = heart.getBoundingClientRect();
    heart.remove();
    hop(svg, to);
    burst(box.x + box.width / 2, box.y);
  };
  requestAnimationFrame(step);
}

export async function catAt(home) {
  const svg = await ready;
  const box = svg.querySelector(home === "US" ? ".us" : ".pe").getBoundingClientRect();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, arrive: () => { hop(svg, home); burst(box.x + box.width / 2, box.y + 20); } };
}

// A puff of little hearts.
export function burst(x, y) {
  if (calm.matches) return;
  for (let i = 0; i < 12; i += 1) {
    const heart = document.createElement("i");
    heart.className = `puff c${i % 3}`;
    heart.style.left = `${x}px`;
    heart.style.top = `${y}px`;
    document.body.append(heart);
    const angle = (i / 12) * Math.PI * 2;
    const reach = 40 + Math.random() * 50;
    heart.animate([
      { transform: "translate(-50%, -50%) scale(.2)", opacity: 1 },
      { transform: `translate(calc(-50% + ${Math.cos(angle) * reach}px), calc(-50% + ${Math.sin(angle) * reach - 40}px)) scale(1)`, opacity: 0 },
    ], { duration: 900 + Math.random() * 500, easing: "cubic-bezier(.2,.7,.4,1)" }).finished.then(() => heart.remove());
  }
}
