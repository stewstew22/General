// Invisible ink: shimmering dust over a note that scatters where you swipe.
const COLOURS = ["#e4475f", "#ff9fae", "#ffc53d", "#2aa6a0", "#24358f", "#8a4596"];
const PAPER = "#fffaf0";
const BRUSH = 30;       // How wide one swipe clears, in points
const CELL = 10;
const ENOUGH = 0.55;    // Share that must be swiped before the rest lets go

export function coverWithInk(canvas, onReveal) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const sharpness = Math.min(devicePixelRatio || 1, 2);
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const context = canvas.getContext("2d");
  const cover = document.createElement("canvas");
  for (const c of [canvas, cover]) { c.width = width * sharpness; c.height = height * sharpness; }
  const mask = cover.getContext("2d");
  mask.scale(sharpness, sharpness);
  mask.fillStyle = PAPER;
  mask.fillRect(0, 0, width, height);
  mask.globalCompositeOperation = "destination-out";

  const columns = Math.ceil(width / CELL);
  const rows = Math.ceil(height / CELL);
  const cleared = new Uint8Array(columns * rows);
  let count = 0;
  let last = null;
  let done = false;
  let frame = 0;

  const dust = Array.from({ length: Math.round((width * height) / 26) }, () => ({
    x: Math.random() * width, y: Math.random() * height,
    phase: Math.random() * 7, speed: 1.5 + Math.random() * 3, size: 0.9 + Math.random() * 1.5,
    colour: COLOURS[Math.floor(Math.random() * COLOURS.length)],
    vx: 0, vy: 0, life: 1, loose: false,
  }));

  function clearAt(x, y) {
    const soft = mask.createRadialGradient(x, y, BRUSH * 0.45, x, y, BRUSH);
    soft.addColorStop(0, "#000");
    soft.addColorStop(1, "#0000");
    mask.fillStyle = soft;
    mask.fillRect(x - BRUSH, y - BRUSH, BRUSH * 2, BRUSH * 2);
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const near = Math.hypot((column + 0.5) * CELL - x, (row + 0.5) * CELL - y) < BRUSH * 0.85;
        if (near && !cleared[row * columns + column]) { cleared[row * columns + column] = 1; count += 1; }
      }
    }
    for (const speck of dust) {
      const dx = speck.x - x;
      const dy = speck.y - y;
      const distance = Math.hypot(dx, dy);
      if (speck.loose || distance > BRUSH) continue;
      speck.loose = true;
      speck.vx = (dx / (distance || 1)) * (0.6 + Math.random() * 2);
      speck.vy = (dy / (distance || 1)) * (0.6 + Math.random() * 2) - 0.5;
    }
  }

  function swipe(event) {
    if (done || !last) return;
    const box = canvas.getBoundingClientRect();
    for (const point of event.getCoalescedEvents?.() || [event]) {
      const x = ((point.clientX - box.left) / box.width) * width;
      const y = ((point.clientY - box.top) / box.height) * height;
      const steps = Math.max(1, Math.ceil(Math.hypot(x - last.x, y - last.y) / 9));
      for (let i = 1; i <= steps; i += 1) clearAt(last.x + ((x - last.x) * i) / steps, last.y + ((y - last.y) * i) / steps);
      last = { x, y };
    }
    if (count / cleared.length > ENOUGH) reveal();
  }

  function press(event) {
    const box = canvas.getBoundingClientRect();
    last = { x: ((event.clientX - box.left) / box.width) * width, y: ((event.clientY - box.top) / box.height) * height };
    canvas.setPointerCapture(event.pointerId);
    swipe(event);
  }
  const lift = () => { last = null; };

  let fade = 1;
  function reveal() {
    if (done) return;
    done = true;
    for (const speck of dust) {
      if (speck.loose) continue;
      speck.loose = true;
      speck.vx = (Math.random() - 0.5) * 3;
      speck.vy = -Math.random() * 2.4;
    }
    onReveal();
  }

  function draw(now) {
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    if (done) fade = Math.max(0, fade - 0.05);
    context.globalAlpha = fade;
    context.drawImage(cover, 0, 0);
    context.scale(sharpness, sharpness);
    let alive = 0;
    for (const speck of dust) {
      if (speck.life <= 0) continue;
      alive += 1;
      if (speck.loose) { speck.x += speck.vx; speck.y += speck.vy; speck.life -= 0.03; }
      const drift = still ? 0 : now / 1000;
      context.globalAlpha = Math.max(0, speck.life) * (0.45 + 0.55 * Math.abs(Math.sin(speck.phase + drift * speck.speed)));
      context.fillStyle = speck.colour;
      context.beginPath();
      context.arc(speck.x + Math.sin(speck.phase + drift) * 2.5, speck.y + Math.cos(speck.phase * 2 + drift) * 2.5, speck.size, 0, 7);
      context.fill();
    }
    if (done && !alive && !fade) return stop();
    frame = requestAnimationFrame(draw);
  }

  function stop() {
    cancelAnimationFrame(frame);
    canvas.removeEventListener("pointerdown", press);
    canvas.removeEventListener("pointermove", swipe);
    for (const type of ["pointerup", "pointercancel"]) canvas.removeEventListener(type, lift);
  }

  canvas.addEventListener("pointerdown", press);
  canvas.addEventListener("pointermove", swipe);
  for (const type of ["pointerup", "pointercancel"]) canvas.addEventListener(type, lift);
  frame = requestAnimationFrame(draw);
  return { reveal, stop };
}
