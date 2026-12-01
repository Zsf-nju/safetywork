// The folio sculpture is a stack of moving, screen-printed contour sheets.
// It illustrates the workspace rather than representing entered research data.
let release = () => {};
let paused = false;
try { paused = localStorage.getItem('safetywork-desk-motion') === 'paused'; } catch {}

function drawContours(canvas, time) {
  const context = canvas.getContext('2d');
  if (!context) return;
  const width = canvas.width, height = canvas.height;
  const scale = Math.min(width / 390, height / 225);
  const phase = time * 0.65;
  const tilt = -0.49 + Math.sin(phase * .47) * .12;
  const cosine = Math.cos(tilt), sine = Math.sin(tilt);
  context.clearRect(0, 0, width, height);
  context.save();
  context.translate(width * .50, height * .59);
  context.scale(scale, scale);
  context.lineJoin = 'round';
  for (let layer = 0; layer < 32; layer++) {
    const depth = layer / 31;
    context.beginPath();
    for (let step = 0; step <= 100; step++) {
      const angle = step / 100 * Math.PI * 2;
      const lobes = Math.sin(3 * angle - phase + depth * 1.2);
      const swell = 1 + lobes * .19 + .085 * Math.cos(2 * angle + depth * 3.4);
      const taper = .98 - .58 * depth + .13 * Math.sin(depth * 3.9);
      const x = 153 * swell * taper * Math.cos(angle) + 23 * Math.sin(depth * 3 + phase * .8);
      const y = 115 * swell * taper * Math.sin(angle);
      const px = x * cosine - y * sine;
      const py = (x * sine + y * cosine) * .47 - 69 * depth;
      if (step === 0) context.moveTo(px, py);
      else context.lineTo(px, py);
    }
    context.closePath();
    context.fillStyle = layer === 31 ? '#c8d38e' : depth < .3 ? '#174c46' : depth < .68 ? '#417465' : '#819878';
    context.fill();
    context.strokeStyle = layer % 7 === 1 ? '#edaf66' : depth > .66 ? '#f1e7af' : '#abd4b2';
    context.lineWidth = layer % 7 === 1 ? 1.75 : 1;
    context.stroke();
  }
  context.restore();
}

export function bindDeskMotion() {
  release();
  const scene = document.querySelector('[data-desk-scene]');
  if (!scene) return;
  const canvas = scene.querySelector('canvas');
  const toggle = scene.querySelector('[data-motion-toggle]');
  const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
  let frame = 0, lastFrame = 0, elapsed = 0, inView = true;
  function tick(now) {
    if (now - lastFrame >= 1000 / 24) {
      elapsed += lastFrame ? Math.min(100, now-lastFrame) / 1000 : 0;
      lastFrame = now;
      drawContours(canvas, elapsed);
    }
    frame = requestAnimationFrame(tick);
  }
  function refresh() {
    cancelAnimationFrame(frame);
    const still = paused || preference.matches;
    const live = !still && !document.hidden && inView;
    scene.dataset.motion = live ? 'running' : 'paused';
    toggle.hidden = preference.matches;
    toggle.setAttribute('aria-pressed', String(still));
    const name = still ? toggle.dataset.play : toggle.dataset.pause;
    toggle.setAttribute('aria-label', name);
    toggle.title = name;
    lastFrame = 0;
    if (live) frame = requestAnimationFrame(tick);
  }
  const resize = new ResizeObserver(() => {
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(rect.width * ratio));
    canvas.height = Math.max(1, Math.round(rect.height * ratio));
    drawContours(canvas, elapsed);
  });
  resize.observe(canvas);
  const visibility = new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; refresh(); });
  visibility.observe(scene);
  toggle.onclick = () => {
    paused = !paused;
    try { localStorage.setItem('safetywork-desk-motion', paused ? 'paused' : 'playing'); } catch {}
    refresh();
  };
  preference.addEventListener('change', refresh);
  document.addEventListener('visibilitychange', refresh);
  refresh();
  release = () => {
    cancelAnimationFrame(frame);
    resize.disconnect();
    visibility.disconnect();
    preference.removeEventListener('change', refresh);
    document.removeEventListener('visibilitychange', refresh);
    release = () => {};
  };
}
