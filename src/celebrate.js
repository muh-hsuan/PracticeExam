// 交卷慶祝效果：煙火（及格）、彩花（90 分以上）、掌聲（滿分），逐級疊加。
// 只畫在一張不攔截點擊的全螢幕 canvas 上，播完即移除。

const COLORS = ['#ff595e', '#ffca3a', '#8ac926', '#1982c4', '#6a4c93', '#ff924c', '#f15bb5'];
const LAUNCH_MS = 3000;
const HARD_STOP_MS = 7000;
const GRAVITY = 0.06;

let current = null;

/** level：'pass' | 'great' | 'perfect'；其他值不做事。須在使用者點擊的同一個事件裡呼叫，iOS 才允許播放音效。 */
export function celebrate(level) {
  stopCelebration();
  if (!['pass', 'great', 'perfect'].includes(level)) return;
  const perfect = level === 'perfect';
  const parts = [];
  if (perfect) parts.push(playApplause());
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    parts.push(showOverlay('celebrate-banner', perfect ? '🎆🎊👏🏼 滿分！' : level === 'great' ? '🎆🎊 太棒了！' : '🎆 恭喜及格！'));
  } else {
    if (perfect) parts.push(showOverlay('applause', '👏🏼'));
    parts.push(runCanvas({ confetti: level !== 'pass' }));
  }
  current = { stop: () => parts.forEach((p) => p.stop()) };
}

const NOOP = { stop() {} };

export function stopCelebration() {
  current?.stop();
  current = null;
}

function showOverlay(className, text) {
  const el = document.createElement('div');
  el.className = className;
  el.setAttribute('aria-hidden', 'true');
  el.textContent = text;
  document.body.append(el);
  const timer = setTimeout(() => el.remove(), 3200);
  return { stop: () => { clearTimeout(timer); el.remove(); } };
}

function runCanvas({ confetti }) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return NOOP; // 記憶體吃緊時瀏覽器可能拿不到 2D context
  canvas.className = 'celebrate-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.append(canvas);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  ctx.scale(dpr, dpr);

  // 手機螢幕窄，粒子數依寬度縮放，避免低階機卡頓
  const density = Math.min(1, w / 800) * 0.6 + 0.4;
  const rockets = [];
  const sparks = [];
  const papers = confetti ? makeConfetti(Math.round(160 * density), w) : [];
  const start = performance.now();
  let nextLaunch = 0;
  let raf = 0;

  const frame = (now) => {
    const t = now - start;
    if (t < LAUNCH_MS && t >= nextLaunch) {
      rockets.push(makeRocket(w, h));
      nextLaunch = t + 280 + Math.random() * 220;
    }
    ctx.clearRect(0, 0, w, h);
    stepRockets(ctx, rockets, sparks, density);
    stepSparks(ctx, sparks);
    stepConfetti(ctx, papers, h);
    const alive = rockets.length || sparks.length || papers.length;
    if ((t < LAUNCH_MS || alive) && t < HARD_STOP_MS) raf = requestAnimationFrame(frame);
    else stop();
  };
  const stop = () => { cancelAnimationFrame(raf); canvas.remove(); };
  raf = requestAnimationFrame(frame);
  return { stop };
}

function makeRocket(w, h) {
  return {
    x: w * (0.15 + Math.random() * 0.7),
    y: h,
    vy: -(h / 70 + Math.random() * h / 160),
    color: pick(COLORS),
  };
}

function stepRockets(ctx, rockets, sparks, density) {
  for (let i = rockets.length - 1; i >= 0; i--) {
    const r = rockets[i];
    r.y += r.vy;
    r.vy += GRAVITY * 2;
    dot(ctx, r.x, r.y, 2.5, r.color, 1);
    if (r.vy < 0) continue;
    rockets.splice(i, 1);
    const n = Math.round(70 * density);
    for (let k = 0; k < n; k++) {
      const angle = (Math.PI * 2 * k) / n + Math.random() * 0.2;
      const speed = 1.5 + Math.random() * 3.5;
      sparks.push({ x: r.x, y: r.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: 1, color: Math.random() < 0.8 ? r.color : '#fff' });
    }
  }
}

function stepSparks(ctx, sparks) {
  for (let i = sparks.length - 1; i >= 0; i--) {
    const s = sparks[i];
    s.vx *= 0.97;
    s.vy = s.vy * 0.97 + GRAVITY;
    s.x += s.vx;
    s.y += s.vy;
    s.life -= 0.014;
    if (s.life <= 0) sparks.splice(i, 1);
    else dot(ctx, s.x, s.y, 2, s.color, s.life);
  }
}

function makeConfetti(n, w) {
  return Array.from({ length: n }, () => ({
    x: Math.random() * w,
    y: -20 - Math.random() * 400,
    vy: 2 + Math.random() * 3,
    sway: Math.random() * Math.PI * 2,
    rot: Math.random() * Math.PI,
    spin: (Math.random() - 0.5) * 0.3,
    size: 6 + Math.random() * 6,
    color: pick(COLORS),
  }));
}

function stepConfetti(ctx, papers, h) {
  for (let i = papers.length - 1; i >= 0; i--) {
    const p = papers[i];
    p.y += p.vy;
    p.sway += 0.05;
    p.x += Math.sin(p.sway) * 1.2;
    p.rot += p.spin;
    if (p.y > h + 20) { papers.splice(i, 1); continue; }
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    ctx.fillStyle = p.color;
    // 以 cos 壓扁寬度做出紙片翻面的效果
    ctx.fillRect(-p.size / 2, -p.size / 4, p.size * Math.abs(Math.cos(p.sway)), p.size / 2);
    ctx.restore();
  }
}

function dot(ctx, x, y, r, color, alpha) {
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
}

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

/** 以 Web Audio 合成掌聲：許多段帶通濾波的短促白噪音，不需要音檔。不支援或被瀏覽器擋下時靜默略過。 */
function playApplause() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return NOOP;
    const ac = new Ctx();
    // 時間到自動交卷不是使用者手勢，iOS 會拒絕 resume；那次就沒有聲音
    ac.resume?.()?.catch?.(() => {});
    const noise = ac.createBuffer(1, Math.round(ac.sampleRate * 0.05), ac.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3;

    const master = ac.createGain();
    master.gain.value = 0.5;
    master.connect(ac.destination);
    const duration = 2.6;
    for (let k = 0; k < 140; k++) {
      const at = ac.currentTime + Math.random() * duration;
      const src = ac.createBufferSource();
      src.buffer = noise;
      const filter = ac.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 900 + Math.random() * 1600;
      filter.Q.value = 1.2;
      const gain = ac.createGain();
      // 尾段漸弱，聽起來像掌聲慢慢停下來
      const fade = 1 - (at - ac.currentTime) / duration;
      gain.gain.value = (0.3 + Math.random() * 0.7) * (0.3 + 0.7 * fade);
      // 舊版 Safari 的 connect() 不回傳目標節點，不能串接
      src.connect(filter);
      filter.connect(gain);
      gain.connect(master);
      src.start(at);
    }
    const close = () => { clearTimeout(timer); ac.close?.()?.catch?.(() => {}); };
    const timer = setTimeout(close, (duration + 1) * 1000);
    return { stop: close };
  } catch {
    return NOOP; // 音效只是加分，失敗不影響畫面
  }
}
