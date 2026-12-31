// What moves on top of the painting: names, distance, and hearts on the string.
import { ago, distanceBetween, THINKING } from "./core.js";

const SVG = "http://www.w3.org/2000/svg";
const HEART = "M0 9C-9 2.5-11-1.5-11-5A5.6 5.6 0 0 1 0-6.5 5.6 5.6 0 0 1 11-5C11-1.5 9 2.5 0 9Z";
const BUBBLE_HOURS = 12;
const calm = matchMedia("(prefers-reduced-motion: reduce)");

// Where each name and speech bubble go. The painting is 854 units wide.
const SPOTS = { US: { x: 460, tag: 214, bubble: -14 }, PE: { x: 690, tag: 232, bubble: 14 } };
const MIDDLE = { x: 577, y: 184 };

const svg = document.querySelector("#land svg");
const signs = document.getElementById("signs");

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
    const size = kind === "small" ? 16.5 : className === "miles" ? 22 : 19;
    bottom += size * 1.18;
    const line = add(group, "text", { class: kind, y: bottom, "font-size": size }, words);
    widest = Math.max(widest, line.getComputedTextLength());
  }
  const width = widest + 26;
  for (const [name, value] of Object.entries({ x: -width / 2, y: -3, width, height: bottom + 13, rx: 15 })) plate.setAttribute(name, value);
  return group;
}

export async function drawScene(state) {
  await document.fonts.load("600 16px Fredoka"); // Signs are as wide as their words.
  signs.replaceChildren();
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
    add(group, "path", { d: "M-9 50 0 63 9 50Z" });
  }
}

// Where a cat is on the screen right now.
export function catAt(home) {
  const { x, y } = new DOMPoint(SPOTS[home].x, 120).matrixTransform(svg.getScreenCTM());
  return { x, y };
}

// Sends a heart along the string from one country to the other.
export function flyHeart(from) {
  if (calm.matches) return;
  const line = document.getElementById("string");
  const length = line.getTotalLength();
  const heart = add(svg, "path", { class: "flying", d: HEART });
  const started = performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - started) / 1700);
    const eased = t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2;
    const { x, y } = line.getPointAtLength(length * (from === "US" ? eased : 1 - eased));
    heart.setAttribute("transform", `translate(${x} ${y - 6 - Math.sin(Math.PI * t) * 26}) rotate(${Math.sin(t * 14) * 14}) scale(${0.8 + Math.sin(Math.PI * t) * 1.1})`);
    if (t < 1) return requestAnimationFrame(step);
    heart.remove();
    const there = catAt(from === "US" ? "PE" : "US");
    burst(there.x, there.y);
  };
  requestAnimationFrame(step);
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
