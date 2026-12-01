// A quantitative relief map of the tasks in unarchived projects.
let release = () => {};
let paused = false;
try { paused = localStorage.getItem('safetywork-desk-motion') === 'paused'; } catch {}

const layersPerPeak = 12;
const maxPeaks = 24;

export function measureTasks(projects) {
  let stages = 0, checks = 0, done = 0;
  for (const project of projects) {
    if (project.archived) continue;
    for (const stage of project.stages) {
      stages++;
      if (stage.status === 'done') done++;
      for (const item of stage.checks || []) {
        checks++;
        if (item.done) done++;
      }
    }
  }
  const total = stages + checks;
  return {stages, checks, total, done, compressed:total > layersPerPeak * maxPeaks};
}

function tasksInPeak(count, index) {
  const base = Math.max(0, Math.min(layersPerPeak, count - index * layersPerPeak));
  const surplus = Math.max(0, count - maxPeaks * layersPerPeak);
  return base + Math.floor(surplus / maxPeaks) + Number(index < surplus % maxPeaks);
}

function peakHeight(count) {
  if (count <= layersPerPeak) return count;
  const crown = Math.log1p(count-layersPerPeak);
  return layersPerPeak + 4.5 * crown / (1.7 + crown);
}

// Canvas coordinates describe one fixed twelve-layer mountain. The last
// mountain and the last layer are left partially built when appropriate.
function contourPath(center, height, extent, variant) {
  const path = new Path2D();
  const fraction = height / layersPerPeak;
  const radius = (78 + 30 * extent) * (1 - 0.68 * fraction);
  const bend = height * .7;
  for (let step = 0; step <= 64; step++) {
    const angle = step * Math.PI / 32;
    const shape = 1 + .105 * Math.sin(3 * angle + variant) + .075 * Math.cos(2 * angle + fraction);
    const x = center.x + radius * shape * Math.cos(angle) + bend;
    const y = center.y + radius * .315 * shape * Math.sin(angle) - 7.8 * height;
    if (step === 0) path.moveTo(x, y);
    else path.lineTo(x, y);
  }
  path.closePath();
  return path;
}

function drawPeak(ctx, center, tasks, done, variant) {
  const layers = peakHeight(tasks), extent = Math.min(1, tasks / layersPerPeak);
  const drawSurface = (height, finished) => {
    const path = contourPath(center, height, extent, variant);
    const top = height === layers;
    const proportion = height / layersPerPeak;
    const color = ctx.createLinearGradient(center.x-100,center.y-130,center.x+90,center.y+26);
    if (finished) {
      color.addColorStop(0,top ? '#ffdd8d' : '#d6ac64');
      color.addColorStop(1,top ? '#c99545' : '#926e43');
    } else {
      color.addColorStop(0,top ? '#ceebb7' : '#86b995');
      color.addColorStop(1,top ? '#87bc98' : '#366e61');
    }
    ctx.fillStyle = color;
    ctx.fill(path);
    ctx.lineWidth = top ? 1.4 : 1;
    ctx.strokeStyle = finished ? '#f1c780' : `rgba(216,242,204,${.56 + proportion * .3})`;
    ctx.stroke(path);
  };
  drawSurface(0, done > 0);
  for (let level = 1; level <= Math.min(tasks, layersPerPeak); level++) {
    drawSurface(level, level <= done);
  }
  if (tasks > layersPerPeak) {
    if (done > layersPerPeak && done < tasks) drawSurface(peakHeight(done),true);
    drawSurface(layers, done === tasks);
  }
  return {x:center.x + layers*.7, y:center.y - 7.8*layers};
}

function buildLandscape(canvas, model) {
  const {total, done} = model;
  const peaks = Math.min(maxPeaks, Math.ceil(total / layersPerPeak));
  const columns = Math.max(1, Math.min(peaks, Math.ceil(Math.sqrt(peaks * 1.65))));
  const rows = Math.max(1, Math.ceil(peaks / columns));
  const worldWidth = 256 + (columns-1) * 191;
  const worldHeight = 165 + (rows-1) * 78 + (peaks === maxPeaks ? 30 : 0);
  const scale = Math.min(canvas.width/worldWidth, canvas.height/worldHeight);
  const offscreen = document.createElement('canvas');
  offscreen.width = canvas.width;
  offscreen.height = canvas.height;
  const ctx = offscreen.getContext('2d');
  if (!ctx) return null;
  const ox = canvas.width / 2, oy = (canvas.height + scale*worldHeight)/2 - scale*(44 + (rows-1)*78);
  ctx.setTransform(scale,0,0,scale,ox,oy);
  ctx.lineJoin = 'round';
  // Survey grid stays on the ground, including in an empty workspace.
  const halfX = worldWidth*.43, halfY = worldWidth*.11;
  ctx.save();
  ctx.translate(0,(rows-1)*39+6);
  const footprint = new Path2D();
  footprint.moveTo(-halfX,-halfY*.22); footprint.lineTo(-halfX*.23,-halfY);
  footprint.lineTo(halfX,halfY*.22); footprint.lineTo(halfX*.23,halfY); footprint.closePath();
  ctx.fillStyle = '#0d352d60'; ctx.fill(footprint);
  ctx.strokeStyle = '#b4d9b26b'; ctx.lineWidth = 1.2; ctx.stroke(footprint);
  ctx.clip(footprint);
  ctx.beginPath();
  for (let x = -halfX*4; x <= halfX*4; x += 22) {
    ctx.moveTo(x,-halfY*2); ctx.lineTo(x + halfY*9, halfY*2);
    ctx.moveTo(x,halfY*2); ctx.lineTo(x + halfY*9,-halfY*2);
  }
  ctx.strokeStyle = '#abcd9b50'; ctx.lineWidth = .8; ctx.stroke();
  ctx.restore();

  let summit = null;
  for (let index = 0; index < peaks; index++) {
    const row = Math.floor(index/columns);
    const inRow = Math.min(columns,peaks-row*columns);
    const center = {x:(index%columns-(inRow-1)/2)*191, y:row*78};
    summit = drawPeak(ctx,center,tasksInPeak(total,index),tasksInPeak(done,index),index*.74);
  }
  const marker = summit || {x:0,y:5};
  return {surface:offscreen, px:ox+marker.x*scale, py:oy+marker.y*scale, scale};
}

function drawFrame(canvas, landscape, time) {
  const ctx = canvas.getContext('2d');
  if (!ctx || !landscape) return;
  ctx.clearRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(landscape.surface,0,0);
  // A survey point glows at the latest task. Only light changes with time.
  const pulse = (.18 * time) % 1;
  const {px,py,scale} = landscape;
  ctx.beginPath(); ctx.arc(px,py,scale*2.3,0,2*Math.PI);
  ctx.fillStyle = '#fff5c5'; ctx.fill();
  ctx.beginPath(); ctx.ellipse(px,py,scale*(3+14*pulse),scale*(2+8*pulse),0,0,2*Math.PI);
  ctx.strokeStyle = `rgba(255,245,194,${.78*(1-pulse)})`;
  ctx.lineWidth = 1.4 * scale; ctx.stroke();
}

export function bindDeskMotion() {
  release();
  const scene = document.querySelector('[data-desk-scene]');
  if (!scene) return;
  const canvas = scene.querySelector('canvas');
  const figure = scene.querySelector('[data-terrain]');
  const model = {total:Number(figure.dataset.total), done:Number(figure.dataset.done)};
  let landscape;
  const toggle = scene.querySelector('[data-motion-toggle]');
  const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
  let frame = 0, lastFrame = 0, elapsed = 0, inView = true;
  function tick(now) {
    if (now - lastFrame >= 1000 / 24) {
      elapsed += lastFrame ? Math.min(100, now-lastFrame) / 1000 : 0;
      lastFrame = now;
      drawFrame(canvas, landscape, elapsed);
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
    const rect = {width:canvas.clientWidth, height:canvas.clientHeight};
    const ratio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(rect.width * ratio));
    canvas.height = Math.max(1, Math.round(rect.height * ratio));
    landscape = buildLandscape(canvas,model);
    drawFrame(canvas,landscape,elapsed);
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
