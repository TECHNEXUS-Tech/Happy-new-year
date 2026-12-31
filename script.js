import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

/* =========================================================================
   CONFIGURATION (Make sure new-year-music.mp3 is inside the New_year folder)
   ========================================================================= */
// Hidden on live GitHub Pages launch. Append ?preview=1 to test on mobile,
// or press Shift + P (3s countdown) / Shift + O (open now) on desktop.
const SHOW_PREVIEW_CONTROLS = new URLSearchParams(window.location.search).get('preview') === '1';

// Relative path so it works on Live Server AND live on GitHub Pages:
const BACKGROUND_MUSIC_PATH = './new-year-music.mp3';
const BACKGROUND_MUSIC_VOLUME = 0.45;                 // Target music volume (0.0 to 1.0)
const BACKGROUND_MUSIC_MAX_SECONDS = 35;              // Play for 35 seconds, then smoothly fade out

// Strict IST Midnight: January 1, 2027 at 00:00:00 IST (UTC+05:30)
const IST_MIDNIGHT_TARGET_MS = Date.UTC(2026, 11, 31, 18, 30, 0);

// Exact 5.0-second choreographed opening & unfolding duration
const UNFOLD_DURATION_MS = 5000;

// Mobile performance detection (locks smooth 60fps on iOS Safari & Android Chrome)
const IS_MOBILE = /Android|iPhone|iPad|iPod|Mobi/i.test(navigator.userAgent) || window.innerWidth < 768;

/* =========================================================================
   POINTED-ARCH ENVELOPE PROPORTIONS
   ========================================================================= */
const ENV_W = 3.16;
const POCKET_H = 1.96;
const ARCH_H = 1.24;
const HALF_W = ENV_W / 2;
const POCKET_BOTTOM = -1.36;
const POCKET_TOP = POCKET_BOTTOM + POCKET_H; // +0.60
const BOW_Y = POCKET_BOTTOM + POCKET_H * 0.56;

/* =========================================================================
   APPLICATION STATE
   ========================================================================= */
let activeTargetMs = IST_MIDNIGHT_TARGET_MS;
let isUnlocked = false;
let isUnfolding = false;
let hasOpened = false;
let unfoldStartTime = 0;

let shakeTime = 0;
let toastTimer = null;
let lineRevealTimers = [];

// Audio state
let bgMusic = null;
let musicFadeRaf = null;
let isMusicMuted = false;
let isMusicFadingOut = false;
let btnSoundToggle = null;

// Three.js scene objects
let scene, camera, renderer, raycaster, clock;
let envelopeRoot, leftWingPivot, rightWingPivot, bottomFoldPivot, letterGroup;
let ribbonGroup, vertStripLeft, vertStripRight, bowLoopLeftPivot, bowLoopRightPivot;
let bowTailLeftPivot, bowTailRightPivot, bowKnotMesh;
let satinRibbonMat, satinVertMat;
let waxSealGroup, sealMedallionMat, sealRimMat, sealLight, sealHaloMesh;
let letterCardMat, sealDustSystem, unlockBurstSystem;
let interactiveMeshes = [];

// DOM elements
const container = document.getElementById('scene-container');
const nameModal = document.getElementById('name-modal');
const nameForm = document.getElementById('name-form');
const nameInput = document.getElementById('visitor-name-input');
const nameError = document.getElementById('name-error');
const visitorNameDisplay = document.getElementById('visitor-name-display');

const topLeftBar = document.getElementById('top-left-bar');
const hud = document.getElementById('hud');
const countdownDisplay = document.getElementById('countdown-display');
const hudCaption = document.getElementById('hud-caption');
const unlockCue = document.getElementById('unlock-cue');
const lockedToast = document.getElementById('locked-toast');
const letterStage = document.getElementById('letter-stage');
const letterLines = Array.from(document.querySelectorAll('.letter-line'));

const btnPreviewMidnight = document.getElementById('btn-preview-midnight');
const btnOpenNow = document.getElementById('btn-open-now');
const btnReplay = document.getElementById('btn-replay');
const btnCloseReseal = document.getElementById('btn-close-reseal');

/* =========================================================================
   SILKY EASING UTILITIES
   ========================================================================= */
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeInOutQuart = (t) => (t < 0.5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2);
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const easeInOutSine = (t) => -(Math.cos(Math.PI * t) - 1) / 2;

/* =========================================================================
   BACKGROUND MUSIC CONTROLLER (35-Second Auto-Stop + Smooth Fade-In/Out)
   ========================================================================= */
function initBackgroundMusic() {
  if (!BACKGROUND_MUSIC_PATH) return;

  bgMusic = new Audio(BACKGROUND_MUSIC_PATH);
  bgMusic.loop = false;
  bgMusic.preload = 'auto';
  bgMusic.volume = 0;

  // Smoothly fade out from 33.5s to 35.0s and stop cleanly at 35s
  bgMusic.addEventListener('timeupdate', () => {
    if (!bgMusic || bgMusic.paused) return;
    if (bgMusic.currentTime >= BACKGROUND_MUSIC_MAX_SECONDS) {
      if (musicFadeRaf) cancelAnimationFrame(musicFadeRaf);
      bgMusic.pause();
      bgMusic.currentTime = 0;
      bgMusic.volume = 0;
      isMusicFadingOut = false;
      if (btnSoundToggle) btnSoundToggle.textContent = 'Sound: Off';
    } else if (!isMusicFadingOut && bgMusic.currentTime >= BACKGROUND_MUSIC_MAX_SECONDS - 1.5) {
      fadeOutBackgroundMusic(1500);
    }
  });

  // Create clean Sound On/Off pill button inside existing #top-left-bar
  btnSoundToggle = document.createElement('button');
  btnSoundToggle.id = 'btn-sound-toggle';
  btnSoundToggle.type = 'button';
  btnSoundToggle.className = 'glass-pill-btn hidden';
  btnSoundToggle.textContent = 'Sound: On';
  btnSoundToggle.addEventListener('click', () => {
    if (!bgMusic) return;
    if (bgMusic.paused) {
      isMusicMuted = false;
      btnSoundToggle.textContent = 'Sound: On';
      playBackgroundMusicWithFade();
      return;
    }
    isMusicMuted = !isMusicMuted;
    bgMusic.muted = isMusicMuted;
    btnSoundToggle.textContent = isMusicMuted ? 'Sound: Off' : 'Sound: On';
  });
  topLeftBar.appendChild(btnSoundToggle);
}

function playBackgroundMusicWithFade() {
  if (!bgMusic || !BACKGROUND_MUSIC_PATH) return;

  if (musicFadeRaf) cancelAnimationFrame(musicFadeRaf);
  isMusicFadingOut = false;
  bgMusic.currentTime = 0;
  bgMusic.muted = isMusicMuted;

  const startFade = () => {
    if (btnSoundToggle) {
      btnSoundToggle.classList.remove('hidden');
      btnSoundToggle.textContent = isMusicMuted ? 'Sound: Off' : 'Sound: On';
    }
    const startTime = performance.now();
    const fadeMs = 1800;

    const step = (now) => {
      if (isMusicFadingOut) return;
      const t = clamp01((now - startTime) / fadeMs);
      bgMusic.volume = BACKGROUND_MUSIC_VOLUME * easeInOutSine(t);
      if (t < 1) {
        musicFadeRaf = requestAnimationFrame(step);
      }
    };
    bgMusic.volume = 0;
    musicFadeRaf = requestAnimationFrame(step);
  };

  bgMusic.volume = 0;
  const playPromise = bgMusic.play();
  if (playPromise && typeof playPromise.then === 'function') {
    playPromise.then(startFade).catch(() => {
      // Silently ignore if audio file is missing or blocked
    });
  } else {
    startFade();
  }
}

function fadeOutBackgroundMusic(fadeMs = 600) {
  if (!bgMusic || bgMusic.paused) return;
  if (musicFadeRaf) cancelAnimationFrame(musicFadeRaf);
  isMusicFadingOut = true;

  const startVol = bgMusic.volume;
  const startTime = performance.now();

  const step = (now) => {
    const t = clamp01((now - startTime) / fadeMs);
    bgMusic.volume = Math.max(0, startVol * (1 - t));
    if (t < 1) {
      musicFadeRaf = requestAnimationFrame(step);
    } else {
      bgMusic.pause();
      bgMusic.currentTime = 0;
      bgMusic.volume = 0;
      isMusicFadingOut = false;
      if (btnSoundToggle) btnSoundToggle.textContent = 'Sound: Off';
    }
  };
  musicFadeRaf = requestAnimationFrame(step);
}

/* =========================================================================
   VISITOR NAME HANDLER
   ========================================================================= */
function initVisitorNameFlow() {
  const params = new URLSearchParams(window.location.search);
  const urlName = (params.get('name') || '').trim();
  if (urlName) {
    visitorNameDisplay.textContent = urlName;
    nameModal.classList.add('hidden');
    return;
  }

  nameForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const cleaned = nameInput.value.trim();

    if (!cleaned) {
      nameError.textContent = 'Please enter your name to continue.';
      nameInput.classList.remove('shake');
      void nameInput.offsetWidth;
      nameInput.classList.add('shake');
      nameInput.focus();
      return;
    }

    nameError.textContent = '';
    visitorNameDisplay.textContent = cleaned;
    nameModal.classList.add('hidden');
    nameInput.blur();
  });

  nameInput.addEventListener('input', () => {
    if (nameError.textContent) nameError.textContent = '';
  });
}

/* =========================================================================
   PROCEDURAL HDRI ENVIRONMENT MAP VIA PMREMGenerator
   ========================================================================= */
function createStudioHDRIEnvironment(webglRenderer) {
  const pmrem = new THREE.PMREMGenerator(webglRenderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();

  const domeMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.55, 0.44, 0.34),
    side: THREE.BackSide
  });
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(28, 28, 18), domeMat));

  // Warm sunlit key window panel (upper-left)
  const keyPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 12),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(4.0, 3.65, 3.1), side: THREE.DoubleSide })
  );
  keyPanel.position.set(-10, 9, 10);
  keyPanel.lookAt(0, 0, 0);
  envScene.add(keyPanel);

  // Warm champagne golden rim reflector (right)
  const fillPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(12, 10),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.92, 1.32), side: THREE.DoubleSide })
  );
  fillPanel.position.set(12, 3, 7);
  fillPanel.lookAt(0, 0, 0);
  envScene.add(fillPanel);

  // Overhead satin silk highlight strip
  const overheadStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(18, 4),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(3.0, 2.85, 2.55), side: THREE.DoubleSide })
  );
  overheadStrip.position.set(0, 14, 4);
  overheadStrip.lookAt(0, 0, 0);
  envScene.add(overheadStrip);

  // Warm mocha bounce floor
  const bounceFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 24),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0.92, 0.70, 0.48), side: THREE.DoubleSide })
  );
  bounceFloor.position.set(0, -11, 2);
  bounceFloor.lookAt(0, 0, 0);
  envScene.add(bounceFloor);

  const envRT = pmrem.fromScene(envScene, 0.045);
  pmrem.dispose();
  return envRT.texture;
}

/* =========================================================================
   PROCEDURAL PBR TEXTURES
   ========================================================================= */
function createPearlPaperTextures() {
  const w = 1024, h = 1024;
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = w; diffCanvas.height = h;
  const ctx = diffCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w; bumpCanvas.height = h;
  const bctx = bumpCanvas.getContext('2d');

  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#FFFFFF');
  bg.addColorStop(0.55, '#FBF8F3');
  bg.addColorStop(1, '#EFE9DF');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, w, h);

  const grainCount = IS_MOBILE ? 6000 : 10000;
  for (let i = 0; i < grainCount; i++) {
    const x = Math.random() * w;
    const y = Math.random() * h;
    const len = 3 + Math.random() * 6;
    const horiz = i % 2 === 0;
    ctx.strokeStyle = i % 3 === 0 ? 'rgba(182, 168, 146, 0.04)' : 'rgba(255, 255, 255, 0.06)';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (horiz ? len : 0), y + (horiz ? 0 : len));
    ctx.stroke();

    bctx.fillStyle = i % 2 === 0 ? 'rgba(148,148,148,0.2)' : 'rgba(108,108,108,0.2)';
    bctx.fillRect(x, y, 2, 2);
  }

  const diffuse = new THREE.CanvasTexture(diffCanvas);
  diffuse.colorSpace = THREE.SRGBColorSpace;
  const bump = new THREE.CanvasTexture(bumpCanvas);
  return { diffuse, bump };
}

function createWhiteGoldArchitecturalTextures() {
  const w = 1024, h = 1024;
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = w; diffCanvas.height = h;
  const ctx = diffCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w; bumpCanvas.height = h;
  const bctx = bumpCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = w; roughCanvas.height = h;
  const rctx = roughCanvas.getContext('2d');

  const metalCanvas = document.createElement('canvas');
  metalCanvas.width = w; metalCanvas.height = h;
  const mctx = metalCanvas.getContext('2d');

  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#FFFFFF');
  bg.addColorStop(0.55, '#FAF8F3');
  bg.addColorStop(1, '#F1ECE2');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  bctx.fillStyle = '#747474';
  bctx.fillRect(0, 0, w, h);
  rctx.fillStyle = '#D4D4D4';
  rctx.fillRect(0, 0, w, h);
  mctx.fillStyle = '#080808';
  mctx.fillRect(0, 0, w, h);

  for (let i = 0; i < (IS_MOBILE ? 5000 : 8000); i++) {
    const x = Math.random() * w;
    const y = Math.random() * h;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(186, 174, 154, 0.045)' : 'rgba(255, 255, 255, 0.06)';
    ctx.fillRect(x, y, 2, 2);
  }

  const goldGrad = ctx.createLinearGradient(0, 0, w, h);
  goldGrad.addColorStop(0, '#B88C38');
  goldGrad.addColorStop(0.28, '#E0BF70');
  goldGrad.addColorStop(0.52, '#BD923E');
  goldGrad.addColorStop(0.78, '#E7C87B');
  goldGrad.addColorStop(1, '#AB8030');

  function drawArchitecturalGoldLines(tCtx, strokeStyle, lineWidth) {
    tCtx.save();
    tCtx.translate(w / 2, h / 2);
    tCtx.rotate(-Math.PI / 4);
    tCtx.strokeStyle = strokeStyle;
    tCtx.lineWidth = lineWidth;
    tCtx.lineCap = 'square';
    tCtx.lineJoin = 'miter';

    const span = 860;
    const mainX = [-720, -540, -350, -170, 20, 210, 390, 570, 740];
    const mainY = [-720, -530, -330, -140, 50, 240, 430, 620, 780];

    mainX.forEach((x, idx) => {
      tCtx.beginPath();
      if (idx % 2 === 0) {
        tCtx.moveTo(x, -span);
        tCtx.lineTo(x, span);
      } else {
        tCtx.moveTo(x, -span);
        tCtx.lineTo(x, -140);
        tCtx.moveTo(x, 50);
        tCtx.lineTo(x, span);
      }
      tCtx.stroke();
    });

    mainY.forEach((y, idx) => {
      tCtx.beginPath();
      if (idx % 2 === 1) {
        tCtx.moveTo(-span, y);
        tCtx.lineTo(span, y);
      } else {
        tCtx.moveTo(-span, y);
        tCtx.lineTo(20, y);
        tCtx.moveTo(210, y);
        tCtx.lineTo(span, y);
      }
      tCtx.stroke();
    });

    const subRects = [
      [-540, -330, 190, 190, 'v', 3],
      [-350, -140, 180, 190, 'h', 3],
      [-170, -330, 190, 190, 'h', 2],
      [20, -140, 190, 190, 'v', 3],
      [210, -330, 180, 190, 'v', 2],
      [-170, 50, 190, 190, 'v', 3],
      [20, 240, 190, 190, 'h', 3],
      [210, 50, 180, 190, 'h', 2],
      [-350, 240, 180, 190, 'v', 2],
      [-540, 50, 190, 190, 'h', 3],
      [390, -140, 180, 190, 'h', 3],
      [390, 240, 180, 190, 'v', 2],
      [-170, -530, 190, 200, 'v', 2],
      [20, -530, 190, 200, 'h', 3],
      [-350, -530, 180, 200, 'h', 2],
      [-540, 430, 190, 190, 'v', 2],
      [-170, 430, 190, 190, 'h', 2],
      [210, 430, 180, 190, 'v', 3]
    ];

    subRects.forEach(([rx, ry, rw, rh, dir, count]) => {
      tCtx.strokeRect(rx, ry, rw, rh);
      if (dir === 'v') {
        const step = rw / (count + 1);
        for (let k = 1; k <= count; k++) {
          tCtx.beginPath();
          tCtx.moveTo(rx + step * k, ry);
          tCtx.lineTo(rx + step * k, ry + rh);
          tCtx.stroke();
        }
        tCtx.beginPath();
        tCtx.moveTo(rx, ry + rh * 0.52);
        tCtx.lineTo(rx + step * Math.min(2, count), ry + rh * 0.52);
        tCtx.stroke();
      } else {
        const step = rh / (count + 1);
        for (let k = 1; k <= count; k++) {
          tCtx.beginPath();
          tCtx.moveTo(rx, ry + step * k);
          tCtx.lineTo(rx + rw, ry + step * k);
          tCtx.stroke();
        }
        tCtx.beginPath();
        tCtx.moveTo(rx + rw * 0.48, ry);
        tCtx.lineTo(rx + rw * 0.48, ry + step * Math.min(2, count));
        tCtx.stroke();
      }
    });

    tCtx.restore();
  }

  drawArchitecturalGoldLines(ctx, 'rgba(130, 94, 34, 0.2)', 8.0);
  drawArchitecturalGoldLines(ctx, goldGrad, 5.6);
  drawArchitecturalGoldLines(ctx, 'rgba(255, 245, 210, 0.56)', 1.4);

  drawArchitecturalGoldLines(bctx, '#EFEFEF', 6.4);
  drawArchitecturalGoldLines(rctx, '#3B3B3B', 6.4);
  drawArchitecturalGoldLines(mctx, '#DCDCDC', 6.4);

  const diffuse = new THREE.CanvasTexture(diffCanvas);
  diffuse.colorSpace = THREE.SRGBColorSpace;
  const bump = new THREE.CanvasTexture(bumpCanvas);
  const roughness = new THREE.CanvasTexture(roughCanvas);
  const metalness = new THREE.CanvasTexture(metalCanvas);
  return { diffuse, bump, roughness, metalness };
}

/**
 * Couture Satin Silk PBR Textures (Deep Champagne-Bronze Silk + Woven Twill Normal Map)
 */
function createSatinSilkTextures() {
  const dw = 512, dh = 256;
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = dw; diffCanvas.height = dh;
  const ctx = diffCanvas.getContext('2d');

  // Rich champagne-bronze silk with subtle natural sheen gradation across ribbon width
  const silkGrad = ctx.createLinearGradient(0, 0, 0, dh);
  silkGrad.addColorStop(0.00, '#593D1A');
  silkGrad.addColorStop(0.07, '#8E6736');
  silkGrad.addColorStop(0.24, '#BC9459');
  silkGrad.addColorStop(0.46, '#D9BA82');
  silkGrad.addColorStop(0.62, '#BA9154');
  silkGrad.addColorStop(0.84, '#926B38');
  silkGrad.addColorStop(0.94, '#AE864C');
  silkGrad.addColorStop(1.00, '#523616');
  ctx.fillStyle = silkGrad;
  ctx.fillRect(0, 0, dw, dh);

  // Subtle lengthwise silk warp sheen filaments
  for (let y = 2; y < dh; y += 3) {
    const a = 0.05 + (y % 9 === 0 ? 0.06 : 0.02);
    ctx.strokeStyle = y % 6 === 0 ? `rgba(255, 244, 214, ${a})` : `rgba(54, 34, 12, ${a * 0.6})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(dw, y);
    ctx.stroke();
  }

  // Fine woven selvedge border stitching
  ctx.strokeStyle = 'rgba(246, 224, 174, 0.36)';
  ctx.lineWidth = 2.5;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(0, 9);
  ctx.lineTo(dw, 9);
  ctx.moveTo(0, dh - 9);
  ctx.lineTo(dw, dh - 9);
  ctx.stroke();
  ctx.setLineDash([]);

  // Fine woven silk twill Normal Map
  const nw = 256, nh = 256;
  const normCanvas = document.createElement('canvas');
  normCanvas.width = nw; normCanvas.height = nh;
  const nctx = normCanvas.getContext('2d');
  const imgData = nctx.createImageData(nw, nh);
  const d = imgData.data;

  for (let y = 0; y < nh; y++) {
    for (let x = 0; x < nw; x++) {
      const warp = Math.sin(y * 1.6) * 0.42;
      const twill = Math.sin((x + y * 2) * 0.85) * 0.32;
      const nx = twill * 0.30;
      const ny = (warp + twill * 0.45) * 0.34;
      const nz = Math.sqrt(Math.max(0.01, 1 - nx * nx - ny * ny));

      const idx = (y * nw + x) * 4;
      d[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  nctx.putImageData(imgData, 0, 0);

  const diffuse = new THREE.CanvasTexture(diffCanvas);
  diffuse.colorSpace = THREE.SRGBColorSpace;
  diffuse.wrapS = THREE.RepeatWrapping;
  diffuse.wrapT = THREE.ClampToEdgeWrapping;

  const normalMap = new THREE.CanvasTexture(normCanvas);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(7, 2.5);

  return { diffuse, normalMap };
}

/**
 * Melted "2027" Wax Seal PBR Textures (Diffuse + Displacement + Roughness + Emissive)
 */
function createWaxSealPBRTextures() {
  const s = 1024;

  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = s; diffCanvas.height = s;
  const ctx = diffCanvas.getContext('2d');

  const dispCanvas = document.createElement('canvas');
  dispCanvas.width = s; dispCanvas.height = s;
  const dctx = dispCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = s; roughCanvas.height = s;
  const rctx = roughCanvas.getContext('2d');

  const emCanvas = document.createElement('canvas');
  emCanvas.width = s; emCanvas.height = s;
  const ectx = emCanvas.getContext('2d');

  const cx = s / 2, cy = s / 2;

  const grad = ctx.createRadialGradient(cx - 75, cy - 75, 25, cx, cy, s * 0.5);
  grad.addColorStop(0, '#B57F2A');
  grad.addColorStop(0.55, '#8A5A17');
  grad.addColorStop(0.86, '#643D0C');
  grad.addColorStop(1, '#442705');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, s, s);

  dctx.fillStyle = '#262626';
  dctx.fillRect(0, 0, s, s);

  rctx.fillStyle = '#525252';
  rctx.fillRect(0, 0, s, s);
  for (let i = 0; i < 500; i++) {
    const rx = Math.random() * s;
    const ry = Math.random() * s;
    const rad = 8 + Math.random() * 44;
    const v = 54 + Math.floor(Math.random() * 58);
    const rg = rctx.createRadialGradient(rx, ry, 0, rx, ry, rad);
    rg.addColorStop(0, `rgba(${v}, ${v}, ${v}, 0.22)`);
    rg.addColorStop(1, `rgba(${v}, ${v}, ${v}, 0)`);
    rctx.fillStyle = rg;
    rctx.fillRect(rx - rad, ry - rad, rad * 2, rad * 2);
  }

  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, s, s);

  ctx.strokeStyle = 'rgba(34, 18, 2, 0.72)';
  ctx.lineWidth = 20;
  ctx.beginPath();
  ctx.arc(cx, cy, s * 0.425, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = '#F7DC94';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(cx, cy, s * 0.41, 0, Math.PI * 2);
  ctx.stroke();

  dctx.save();
  dctx.filter = 'blur(4px)';
  dctx.strokeStyle = '#EAEAEA';
  dctx.lineWidth = 18;
  dctx.beginPath();
  dctx.arc(cx, cy, s * 0.41, 0, Math.PI * 2);
  dctx.stroke();

  rctx.strokeStyle = '#282828';
  rctx.lineWidth = 14;
  rctx.beginPath();
  rctx.arc(cx, cy, s * 0.41, 0, Math.PI * 2);
  rctx.stroke();

  ectx.strokeStyle = '#705626';
  ectx.lineWidth = 6;
  ectx.beginPath();
  ectx.arc(cx, cy, s * 0.41, 0, Math.PI * 2);
  ectx.stroke();

  for (let i = 0; i < 24; i++) {
    const ang = (i / 24) * Math.PI * 2;
    const dx = cx + Math.cos(ang) * 350;
    const dy = cy + Math.sin(ang) * 350;
    ctx.fillStyle = '#F5DA92';
    ctx.beginPath();
    ctx.arc(dx, dy, 6.5, 0, Math.PI * 2);
    ctx.fill();
    dctx.fillStyle = '#DCDCDC';
    dctx.beginPath();
    dctx.arc(dx, dy, 8.5, 0, Math.PI * 2);
    dctx.fill();
  }

  function drawSealBlossom(tCtx, x, y, r, col) {
    tCtx.save();
    tCtx.translate(x, y);
    tCtx.fillStyle = col;
    for (let i = 0; i < 6; i++) {
      tCtx.save();
      tCtx.rotate((i * Math.PI) / 3);
      tCtx.beginPath();
      tCtx.moveTo(0, 0);
      tCtx.lineTo(-r * 0.28, -r * 0.55);
      tCtx.lineTo(0, -r);
      tCtx.lineTo(r * 0.28, -r * 0.55);
      tCtx.closePath();
      tCtx.fill();
      tCtx.restore();
    }
    tCtx.restore();
  }

  drawSealBlossom(ctx, cx, cy - 205, 34, '#F7DF9E');
  drawSealBlossom(ctx, cx, cy + 205, 34, '#F7DF9E');
  drawSealBlossom(dctx, cx, cy - 205, 38, '#E6E6E6');
  drawSealBlossom(dctx, cx, cy + 205, 38, '#E6E6E6');
  drawSealBlossom(ectx, cx, cy - 205, 34, '#685024');
  drawSealBlossom(ectx, cx, cy + 205, 34, '#685024');

  const numeralFont = '600 248px "Cormorant Garamond", Georgia, "Times New Roman", serif';
  ctx.font = numeralFont;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.save();
  ctx.shadowColor = 'rgba(26, 12, 0, 0.92)';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetX = 5;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = '#FFF0BE';
  ctx.fillText('2027', cx, cy + 12);
  ctx.restore();

  ctx.strokeStyle = '#3E2103';
  ctx.lineWidth = 5;
  ctx.strokeText('2027', cx, cy + 12);
  ctx.fillStyle = '#FFF2C4';
  ctx.fillText('2027', cx, cy + 12);

  dctx.font = numeralFont;
  dctx.textAlign = 'center';
  dctx.textBaseline = 'middle';
  dctx.fillStyle = '#FFFFFF';
  dctx.fillText('2027', cx, cy + 12);
  dctx.restore();

  rctx.font = numeralFont;
  rctx.textAlign = 'center';
  rctx.textBaseline = 'middle';
  rctx.fillStyle = '#202020';
  rctx.fillText('2027', cx, cy + 12);

  ectx.font = numeralFont;
  ectx.textAlign = 'center';
  ectx.textBaseline = 'middle';
  ectx.fillStyle = '#D9B662';
  ectx.fillText('2027', cx, cy + 12);

  const edgeFade = dctx.createRadialGradient(cx, cy, s * 0.43, cx, cy, s * 0.5);
  edgeFade.addColorStop(0, 'rgba(38, 38, 38, 0)');
  edgeFade.addColorStop(1, 'rgba(38, 38, 38, 1)');
  dctx.fillStyle = edgeFade;
  dctx.fillRect(0, 0, s, s);

  const diffuse = new THREE.CanvasTexture(diffCanvas);
  diffuse.colorSpace = THREE.SRGBColorSpace;
  const displacementMap = new THREE.CanvasTexture(dispCanvas);
  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  const emissiveMap = new THREE.CanvasTexture(emCanvas);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  return { diffuse, displacementMap, roughnessMap, emissiveMap };
}

function createStationeryCardTexture() {
  const w = 1024, h = 768;
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');

  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#FDFBF6');
  g.addColorStop(1, '#F6EFE2');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(194, 156, 84, 0.55)';
  ctx.lineWidth = 4;
  const pad = 42;
  const r = 46;
  ctx.beginPath();
  ctx.moveTo(pad + r, pad);
  ctx.lineTo(w - pad - r, pad);
  ctx.quadraticCurveTo(w - pad, pad, w - pad, pad + r);
  ctx.lineTo(w - pad, h - pad - r);
  ctx.quadraticCurveTo(w - pad, h - pad, w - pad - r, h - pad);
  ctx.lineTo(pad + r, h - pad);
  ctx.quadraticCurveTo(pad, h - pad, pad, h - pad - r);
  ctx.lineTo(pad, pad + r);
  ctx.quadraticCurveTo(pad, pad, pad + r, pad);
  ctx.closePath();
  ctx.stroke();

  function drawCornerBlossom(cx, cy) {
    ctx.save();
    ctx.translate(cx, cy);
    for (let i = 0; i < 5; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI * 2) / 5);
      ctx.fillStyle = 'rgba(226, 200, 146, 0.72)';
      ctx.strokeStyle = 'rgba(182, 139, 58, 0.72)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, -18, 7, 16, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle = '#B58836';
    ctx.beginPath();
    ctx.arc(0, 0, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawCornerBlossom(84, 84);
  drawCornerBlossom(w - 84, 84);
  drawCornerBlossom(84, h - 84);
  drawCornerBlossom(w - 84, h - 84);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createGlowSpriteTexture() {
  const s = 96;
  const canvas = document.createElement('canvas');
  canvas.width = s; canvas.height = s;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(255, 252, 236, 1)');
  g.addColorStop(0.32, 'rgba(244, 206, 122, 0.78)');
  g.addColorStop(0.72, 'rgba(202, 152, 62, 0.18)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  return new THREE.CanvasTexture(canvas);
}

/* =========================================================================
   CUSTOM 3D GEOMETRY BUILDERS (COUTURE SATIN BOW & FLAT SILK RIBBONS)
   ========================================================================= */
function applyEnvelopeWorldUVs(geometry, offsetX = 0, offsetY = 0) {
  const pos = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  const totalH = POCKET_H + ARCH_H;
  for (let i = 0; i < pos.count; i++) {
    const wx = pos.getX(i) + offsetX;
    const wy = pos.getY(i) + offsetY;
    const u = (wx + HALF_W) / ENV_W;
    const v = (wy - POCKET_BOTTOM) / totalH;
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;
}

function normalizeShapeUVs(geometry) {
  geometry.computeBoundingBox();
  const pos = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  const min = geometry.boundingBox.min;
  const max = geometry.boundingBox.max;
  const dx = Math.max(0.001, max.x - min.x);
  const dy = Math.max(0.001, max.y - min.y);
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, clamp01((pos.getX(i) - min.x) / dx), clamp01((pos.getY(i) - min.y) / dy));
  }
  uv.needsUpdate = true;
}

function createRoundedRectShape(width, height, r) {
  const x = -width / 2;
  const y = -height / 2;
  const shape = new THREE.Shape();
  shape.moveTo(x + r, y);
  shape.lineTo(x + width - r, y);
  shape.quadraticCurveTo(x + width, y, x + width, y + r);
  shape.lineTo(x + width, y + height - r);
  shape.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  shape.lineTo(x + r, y + height);
  shape.quadraticCurveTo(x, y + height, x, y + height - r);
  shape.lineTo(x, y + r);
  shape.quadraticCurveTo(x, y, x + r, y);
  shape.closePath();
  return shape;
}

function createPointedArchEnvelopeShape(width, bottomY, pocketTopY, archHeight, peakRadius) {
  const hw = width / 2;
  const peakY = pocketTopY + archHeight;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, bottomY);
  shape.lineTo(hw, bottomY);
  shape.lineTo(hw, pocketTopY);
  shape.lineTo(peakRadius * 1.32, peakY - peakRadius * 0.92);
  shape.quadraticCurveTo(0, peakY + peakRadius * 0.14, -peakRadius * 1.32, peakY - peakRadius * 0.92);
  shape.lineTo(-hw, pocketTopY);
  shape.closePath();
  return shape;
}

function createSubdividedDiscGeometry(radius, radialSegs, thetaSegs) {
  const geo = new THREE.BufferGeometry();
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  for (let r = 0; r <= radialSegs; r++) {
    const rad = (r / radialSegs) * radius;
    for (let t = 0; t <= thetaSegs; t++) {
      const ang = (t / thetaSegs) * Math.PI * 2;
      const x = Math.cos(ang) * rad;
      const y = Math.sin(ang) * rad;
      positions.push(x, y, 0);
      normals.push(0, 0, 1);
      uvs.push(0.5 + x / (radius * 2), 0.5 + y / (radius * 2));
    }
  }

  const stride = thetaSegs + 1;
  for (let r = 0; r < radialSegs; r++) {
    for (let t = 0; t < thetaSegs; t++) {
      const a = r * stride + t;
      const b = (r + 1) * stride + t;
      const c = (r + 1) * stride + (t + 1);
      const d = r * stride + (t + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * COUTURE PINCHED-PLEAT SATIN BOW LOOP (CatmullRomCurve3-Lofted Silk Cushion)
 */
function createCoutureBowLoopGeometry(sideSign = 1) {
  const spinePoints = [
    new THREE.Vector3(0.00,  0.00, 0.032),
    new THREE.Vector3(0.20,  0.04, 0.118),
    new THREE.Vector3(0.54,  0.07, 0.156),
    new THREE.Vector3(0.76,  0.04, 0.112),
    new THREE.Vector3(0.74, -0.02, 0.040),
    new THREE.Vector3(0.42, -0.03, 0.014),
    new THREE.Vector3(0.00,  0.00, 0.010)
  ];
  const curve = new THREE.CatmullRomCurve3(spinePoints, false, 'centripetal', 0.5);

  const uSegs = IS_MOBILE ? 36 : 48;
  const vSegs = IS_MOBILE ? 18 : 24;
  const positions = [];
  const uvs = [];
  const indices = [];

  const pt = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const outN = new THREE.Vector3();

  for (let i = 0; i <= uSegs; i++) {
    const u = i / uSegs;
    curve.getPointAt(u, pt);
    curve.getTangentAt(u, tan).normalize();

    outN.crossVectors(tan, up);
    if (outN.lengthSq() < 0.0001) outN.set(0, 0, 1);
    else outN.normalize();

    const reach = clamp01(pt.x / 0.77);
    const halfH = 0.095 + 0.215 * Math.pow(reach, 0.65);

    for (let j = 0; j <= vSegs; j++) {
      const vNorm = j / vSegs;
      const v = vNorm * 2 - 1;

      const pleat = Math.cos(v * Math.PI * 2.5) * 0.022 * Math.sin(reach * Math.PI) * (1 - 0.35 * reach);
      const pillow = (1 - v * v) * 0.024 * reach;
      const flareY = v * halfH + 0.055 * reach * (v > 0 ? 1.0 : 0.35);

      const x = (pt.x + outN.x * (pillow + pleat)) * sideSign;
      const y = pt.y + flareY;
      const z = pt.z + outN.z * (pillow + pleat);

      positions.push(x, y, z);
      uvs.push(u * 2.1, vNorm);
    }
  }

  const stride = vSegs + 1;
  for (let i = 0; i < uSegs; i++) {
    for (let j = 0; j < vSegs; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      if (sideSign > 0) {
        indices.push(a, b, d);
        indices.push(b, c, d);
      } else {
        indices.push(a, d, b);
        indices.push(b, d, c);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * SUPPLE FLAT SILK RIBBON STRIP (CatmullRomCurve3-Lofted)
 */
function createFlatSilkRibbonGeometry(controlPoints, widthFn, uSegs, vSegs, biasCutSign = 0) {
  const curve = new THREE.CatmullRomCurve3(controlPoints, false, 'centripetal', 0.5);
  const positions = [];
  const uvs = [];
  const indices = [];

  const pt = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const worldZ = new THREE.Vector3(0, 0, 1);
  const side = new THREE.Vector3();
  const faceN = new THREE.Vector3();

  for (let i = 0; i <= uSegs; i++) {
    const u = i / uSegs;
    curve.getPointAt(u, pt);
    curve.getTangentAt(u, tan).normalize();

    side.crossVectors(worldZ, tan);
    if (side.lengthSq() < 0.0001) side.set(1, 0, 0);
    else side.normalize();
    faceN.crossVectors(tan, side).normalize();
    if (faceN.z < 0) {
      faceN.negate();
      side.negate();
    }

    const halfW = widthFn(u) * 0.5;

    for (let j = 0; j <= vSegs; j++) {
      const vNorm = j / vSegs;
      const v = vNorm * 2 - 1;

      const pinchRipple = Math.cos(v * Math.PI * 2.0) * 0.009 * (1 - u);
      const softCup = (1 - v * v) * 0.012;

      let tipSlide = 0;
      if (biasCutSign !== 0 && u > 0.78) {
        const tipT = (u - 0.78) / 0.22;
        tipSlide = v * biasCutSign * 0.14 * tipT;
      }

      const x = pt.x + side.x * (v * halfW) + faceN.x * (softCup + pinchRipple) + tan.x * tipSlide;
      const y = pt.y + side.y * (v * halfW) + faceN.y * (softCup + pinchRipple) + tan.y * tipSlide;
      const z = pt.z + side.z * (v * halfW) + faceN.z * (softCup + pinchRipple) + tan.z * tipSlide;

      positions.push(x, y, z);
      uvs.push(u * 1.4, vNorm);
    }
  }

  const stride = vSegs + 1;
  for (let i = 0; i < uSegs; i++) {
    for (let j = 0; j < vSegs; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/* =========================================================================
   THREE.JS SCENE — POINTED-ARCH ENVELOPE + COUTURE PBR SATIN BOW & WAX SEAL
   ========================================================================= */
function initThreeScene() {
  scene = new THREE.Scene();
  clock = new THREE.Clock();
  raycaster = new THREE.Raycaster();

  camera = new THREE.PerspectiveCamera(36, window.innerWidth / window.innerHeight, 0.1, 100);

  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, IS_MOBILE ? 1.5 : 1.75));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  // 1. HDRI Studio Environment Map via PMREMGenerator
  scene.environment = createStudioHDRIEnvironment(renderer);

  // 2. Soft Studio Lighting + Directional Shadow Casting
  scene.add(new THREE.AmbientLight(0xfff4e4, 0.44));

  const sunKeyLight = new THREE.DirectionalLight(0xfff1d8, 1.65);
  sunKeyLight.position.set(-2.6, 3.6, 5.8);
  sunKeyLight.castShadow = true;
  const shadowRes = IS_MOBILE ? 512 : 1024;
  sunKeyLight.shadow.mapSize.set(shadowRes, shadowRes);
  sunKeyLight.shadow.camera.near = 1;
  sunKeyLight.shadow.camera.far = 16;
  sunKeyLight.shadow.camera.left = -3.4;
  sunKeyLight.shadow.camera.right = 3.4;
  sunKeyLight.shadow.camera.top = 3.4;
  sunKeyLight.shadow.camera.bottom = -3.4;
  sunKeyLight.shadow.bias = -0.0005;
  sunKeyLight.shadow.normalBias = 0.014;
  sunKeyLight.shadow.radius = 4;
  scene.add(sunKeyLight);

  const warmFillLight = new THREE.DirectionalLight(0xf2c98e, 0.65);
  warmFillLight.position.set(3.4, -1.6, 3.6);
  scene.add(warmFillLight);

  // Procedural PBR Textures
  const pearlTex = createPearlPaperTextures();
  const archTex = createWhiteGoldArchitecturalTextures();
  const silkTex = createSatinSilkTextures();
  const sealTex = createWaxSealPBRTextures();
  const cardTex = createStationeryCardTexture();
  const glowSprite = createGlowSpriteTexture();

  // Envelope Materials
  const whiteRimMat = new THREE.MeshStandardMaterial({
    map: pearlTex.diffuse,
    bumpMap: pearlTex.bump,
    bumpScale: 0.01,
    roughness: 0.82,
    metalness: 0.02,
    envMapIntensity: 0.65
  });

  const archFoilMat = new THREE.MeshStandardMaterial({
    map: archTex.diffuse,
    bumpMap: archTex.bump,
    bumpScale: 0.018,
    roughnessMap: archTex.roughness,
    metalnessMap: archTex.metalness,
    roughness: 1.0,
    metalness: 1.0,
    envMapIntensity: 1.15
  });

  const archWingMat = new THREE.MeshStandardMaterial({
    map: archTex.diffuse,
    bumpMap: archTex.bump,
    bumpScale: 0.018,
    roughnessMap: archTex.roughness,
    metalnessMap: archTex.metalness,
    color: 0xfbf8f2,
    roughness: 1.0,
    metalness: 1.0,
    envMapIntensity: 1.1
  });

  const seamLineMat = new THREE.LineBasicMaterial({
    color: 0xc8b28c,
    transparent: true,
    opacity: 0.72
  });

  // COUTURE SATIN SILK RIBBON — MeshPhysicalMaterial (Anisotropy + Woven Twill NormalMap + Sheen)
  satinRibbonMat = new THREE.MeshPhysicalMaterial({
    map: silkTex.diffuse,
    normalMap: silkTex.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    color: new THREE.Color(0xe6c892),
    roughness: 0.34,
    metalness: 0.24,
    anisotropy: 0.88,
    anisotropyRotation: Math.PI / 2,
    sheen: 1.0,
    sheenRoughness: 0.34,
    sheenColor: new THREE.Color(0xfff1ce),
    envMapIntensity: 1.25,
    transparent: true,
    opacity: 1,
    side: THREE.DoubleSide
  });

  satinVertMat = new THREE.MeshPhysicalMaterial({
    map: silkTex.diffuse,
    normalMap: silkTex.normalMap,
    normalScale: new THREE.Vector2(0.4, 0.4),
    color: new THREE.Color(0xd2af74),
    roughness: 0.38,
    metalness: 0.22,
    anisotropy: 0.84,
    anisotropyRotation: 0,
    sheen: 0.92,
    sheenRoughness: 0.38,
    sheenColor: new THREE.Color(0xffecc2),
    envMapIntensity: 1.15,
    transparent: true,
    opacity: 1,
    side: THREE.DoubleSide
  });

  letterCardMat = new THREE.MeshStandardMaterial({
    map: cardTex,
    roughness: 0.68,
    metalness: 0.02,
    envMapIntensity: 0.55,
    transparent: true,
    opacity: 1,
    side: THREE.DoubleSide
  });

  envelopeRoot = new THREE.Group();
  scene.add(envelopeRoot);

  // 3. Soft Tabletop Shadow Catcher
  const shadowCatcher = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 14),
    new THREE.ShadowMaterial({ opacity: 0.34, color: 0x26170b })
  );
  shadowCatcher.position.z = -0.22;
  shadowCatcher.receiveShadow = true;
  envelopeRoot.add(shadowCatcher);

  // 4. Pointed-Arch Envelope Body
  const archOuterShape = createPointedArchEnvelopeShape(ENV_W, POCKET_BOTTOM, POCKET_TOP, ARCH_H, 0.30);
  const archOuterGeo = new THREE.ExtrudeGeometry(archOuterShape, {
    depth: 0.014,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.004,
    bevelSegments: 2,
    curveSegments: 24
  });

  const archBodyMesh = new THREE.Mesh(archOuterGeo, whiteRimMat);
  archBodyMesh.position.z = -0.058;
  archBodyMesh.castShadow = true;
  archBodyMesh.receiveShadow = true;
  envelopeRoot.add(archBodyMesh);
  interactiveMeshes.push(archBodyMesh);

  const archLinerShape = createPointedArchEnvelopeShape(
    ENV_W - 0.24,
    POCKET_BOTTOM + 0.08,
    POCKET_TOP - 0.02,
    ARCH_H - 0.14,
    0.22
  );
  const archLinerGeo = new THREE.ShapeGeometry(archLinerShape, 24);
  applyEnvelopeWorldUVs(archLinerGeo, 0, 0);
  const archLinerMesh = new THREE.Mesh(archLinerGeo, archFoilMat);
  archLinerMesh.position.z = -0.039;
  archLinerMesh.receiveShadow = true;
  envelopeRoot.add(archLinerMesh);
  interactiveMeshes.push(archLinerMesh);

  // 5. Curved-End Ivory Card Nestled Inside Pocket
  const cardW = ENV_W * 0.90;
  const cardH = POCKET_H * 0.98;
  const cardGeo = new THREE.ShapeGeometry(createRoundedRectShape(cardW, cardH, 0.22), 20);
  normalizeShapeUVs(cardGeo);

  letterGroup = new THREE.Group();
  letterGroup.position.set(0, POCKET_BOTTOM + cardH * 0.5 + 0.12, -0.016);
  const cardMesh = new THREE.Mesh(cardGeo, letterCardMat);
  cardMesh.castShadow = true;
  cardMesh.receiveShadow = true;
  letterGroup.add(cardMesh);
  envelopeRoot.add(letterGroup);

  // 6. Articulated Front Pocket Wings + Bottom Fold
  leftWingPivot = new THREE.Group();
  leftWingPivot.position.set(-HALF_W, 0, 0.008);

  const leftWingShape = new THREE.Shape();
  leftWingShape.moveTo(0, POCKET_BOTTOM);
  leftWingShape.lineTo(0, POCKET_TOP);
  leftWingShape.lineTo(HALF_W + 0.06, BOW_Y);
  leftWingShape.lineTo(HALF_W + 0.06, POCKET_BOTTOM);
  leftWingShape.closePath();

  const leftWingGeo = new THREE.ExtrudeGeometry(leftWingShape, { depth: 0.007, bevelEnabled: false });
  applyEnvelopeWorldUVs(leftWingGeo, -HALF_W, 0);
  const leftWingMesh = new THREE.Mesh(leftWingGeo, archWingMat);
  leftWingMesh.castShadow = true;
  leftWingMesh.receiveShadow = true;
  leftWingPivot.add(leftWingMesh);
  interactiveMeshes.push(leftWingMesh);

  leftWingPivot.add(
    new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, POCKET_TOP, 0.009),
        new THREE.Vector3(HALF_W + 0.06, BOW_Y, 0.009)
      ]),
      seamLineMat
    )
  );
  envelopeRoot.add(leftWingPivot);

  rightWingPivot = new THREE.Group();
  rightWingPivot.position.set(HALF_W, 0, 0.016);

  const rightWingShape = new THREE.Shape();
  rightWingShape.moveTo(0, POCKET_BOTTOM);
  rightWingShape.lineTo(0, POCKET_TOP);
  rightWingShape.lineTo(-(HALF_W + 0.06), BOW_Y);
  rightWingShape.lineTo(-(HALF_W + 0.06), POCKET_BOTTOM);
  rightWingShape.closePath();

  const rightWingGeo = new THREE.ExtrudeGeometry(rightWingShape, { depth: 0.007, bevelEnabled: false });
  applyEnvelopeWorldUVs(rightWingGeo, HALF_W, 0);
  const rightWingMesh = new THREE.Mesh(rightWingGeo, archWingMat);
  rightWingMesh.castShadow = true;
  rightWingMesh.receiveShadow = true;
  rightWingPivot.add(rightWingMesh);
  interactiveMeshes.push(rightWingMesh);

  rightWingPivot.add(
    new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, POCKET_TOP, 0.009),
        new THREE.Vector3(-(HALF_W + 0.06), BOW_Y, 0.009)
      ]),
      seamLineMat
    )
  );
  envelopeRoot.add(rightWingPivot);

  bottomFoldPivot = new THREE.Group();
  bottomFoldPivot.position.set(0, POCKET_BOTTOM, 0.026);

  const foldH = BOW_Y - POCKET_BOTTOM + 0.08;
  const bottomShape = new THREE.Shape();
  bottomShape.moveTo(-HALF_W, 0);
  bottomShape.lineTo(HALF_W, 0);
  bottomShape.lineTo(0.28, foldH - 0.08);
  bottomShape.quadraticCurveTo(0, foldH + 0.06, -0.28, foldH - 0.08);
  bottomShape.closePath();

  const bottomGeo = new THREE.ExtrudeGeometry(bottomShape, { depth: 0.006, bevelEnabled: false, curveSegments: 20 });
  applyEnvelopeWorldUVs(bottomGeo, 0, POCKET_BOTTOM);
  const bottomMesh = new THREE.Mesh(bottomGeo, archFoilMat);
  bottomMesh.castShadow = true;
  bottomMesh.receiveShadow = true;
  bottomFoldPivot.add(bottomMesh);
  interactiveMeshes.push(bottomMesh);

  const bottomContour = bottomShape.getPoints(30).map((p) => new THREE.Vector3(p.x, p.y, 0.008));
  bottomFoldPivot.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(bottomContour), seamLineMat));
  envelopeRoot.add(bottomFoldPivot);

  // 7. UPGRADED COUTURE 3D SATIN SILK RIBBON & BOW (Solid Pinched Pleats + Flat Flowing Tails)
  ribbonGroup = new THREE.Group();
  ribbonGroup.position.set(0, BOW_Y, 0.042);

  const vertDrop = BOW_Y - POCKET_BOTTOM;

  const vLeftGeo = createFlatSilkRibbonGeometry(
    [
      new THREE.Vector3(0, 0.02, 0.014),
      new THREE.Vector3(-0.006, -vertDrop * 0.48, 0.016),
      new THREE.Vector3(-0.014, -vertDrop, 0.006)
    ],
    () => 0.22,
    18,
    8,
    0
  );
  vertStripLeft = new THREE.Group();
  vertStripLeft.position.set(-0.15, 0, 0);
  const vLeftMesh = new THREE.Mesh(vLeftGeo, satinVertMat);
  vLeftMesh.castShadow = true;
  vLeftMesh.receiveShadow = true;
  vertStripLeft.add(vLeftMesh);
  ribbonGroup.add(vertStripLeft);

  const vRightGeo = createFlatSilkRibbonGeometry(
    [
      new THREE.Vector3(0, 0.02, 0.014),
      new THREE.Vector3(0.006, -vertDrop * 0.48, 0.016),
      new THREE.Vector3(0.014, -vertDrop, 0.006)
    ],
    () => 0.22,
    18,
    8,
    0
  );
  vertStripRight = new THREE.Group();
  vertStripRight.position.set(0.15, 0, 0);
  const vRightMesh = new THREE.Mesh(vRightGeo, satinVertMat);
  vRightMesh.castShadow = true;
  vRightMesh.receiveShadow = true;
  vertStripRight.add(vRightMesh);
  ribbonGroup.add(vertStripRight);

  const rightTailGeo = createFlatSilkRibbonGeometry(
    [
      new THREE.Vector3(0.02, -0.02, 0.042),
      new THREE.Vector3(0.28, -0.22, 0.072),
      new THREE.Vector3(0.68, -0.54, 0.048),
      new THREE.Vector3(1.12, -0.96, 0.020)
    ],
    (u) => 0.14 + 0.23 * easeOutCubic(clamp01(u / 0.72)),
    IS_MOBILE ? 24 : 32,
    10,
    -1
  );
  bowTailRightPivot = new THREE.Group();
  const rightTailMesh = new THREE.Mesh(rightTailGeo, satinRibbonMat);
  rightTailMesh.castShadow = true;
  rightTailMesh.receiveShadow = true;
  bowTailRightPivot.add(rightTailMesh);
  ribbonGroup.add(bowTailRightPivot);

  const leftTailGeo = createFlatSilkRibbonGeometry(
    [
      new THREE.Vector3(-0.02, -0.02, 0.044),
      new THREE.Vector3(-0.28, -0.22, 0.074),
      new THREE.Vector3(-0.68, -0.54, 0.049),
      new THREE.Vector3(-1.12, -0.96, 0.020)
    ],
    (u) => 0.14 + 0.23 * easeOutCubic(clamp01(u / 0.72)),
    IS_MOBILE ? 24 : 32,
    10,
    1
  );
  bowTailLeftPivot = new THREE.Group();
  const leftTailMesh = new THREE.Mesh(leftTailGeo, satinRibbonMat);
  leftTailMesh.castShadow = true;
  leftTailMesh.receiveShadow = true;
  bowTailLeftPivot.add(leftTailMesh);
  ribbonGroup.add(bowTailLeftPivot);

  bowLoopRightPivot = new THREE.Group();
  const rightLoopMesh = new THREE.Mesh(createCoutureBowLoopGeometry(1), satinRibbonMat);
  rightLoopMesh.castShadow = true;
  rightLoopMesh.receiveShadow = true;
  bowLoopRightPivot.add(rightLoopMesh);
  interactiveMeshes.push(rightLoopMesh);
  ribbonGroup.add(bowLoopRightPivot);

  bowLoopLeftPivot = new THREE.Group();
  const leftLoopMesh = new THREE.Mesh(createCoutureBowLoopGeometry(-1), satinRibbonMat);
  leftLoopMesh.castShadow = true;
  leftLoopMesh.receiveShadow = true;
  bowLoopLeftPivot.add(leftLoopMesh);
  interactiveMeshes.push(leftLoopMesh);
  ribbonGroup.add(bowLoopLeftPivot);

  const knotGeo = createFlatSilkRibbonGeometry(
    [
      new THREE.Vector3(0,  0.14, 0.030),
      new THREE.Vector3(0,  0.05, 0.088),
      new THREE.Vector3(0, -0.05, 0.088),
      new THREE.Vector3(0, -0.14, 0.030)
    ],
    (u) => 0.21 + 0.03 * Math.sin(u * Math.PI),
    16,
    8,
    0
  );
  bowKnotMesh = new THREE.Mesh(knotGeo, satinRibbonMat);
  bowKnotMesh.castShadow = true;
  bowKnotMesh.receiveShadow = true;
  ribbonGroup.add(bowKnotMesh);

  envelopeRoot.add(ribbonGroup);

  // 8. GLOSSY MELTED "2027" WAX SEAL — MeshPhysicalMaterial (Mobile-Safe 60fps Subsurface Look)
  waxSealGroup = new THREE.Group();
  waxSealGroup.position.set(0, BOW_Y + 0.01, 0.162);

  const waxDepth = 0.034;
  const waxBevel = 0.012;

  const scallopShape = new THREE.Shape();
  const baseR = 0.355;
  const pts = 56;
  for (let i = 0; i <= pts; i++) {
    const a = (i / pts) * Math.PI * 2;
    const r = baseR + Math.sin(a * 9) * 0.015 + Math.cos(a * 5) * 0.010;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) scallopShape.moveTo(x, y);
    else scallopShape.lineTo(x, y);
  }
  scallopShape.closePath();

  const desktopTransmissionRim = IS_MOBILE ? 0 : 0.22;
  const desktopTransmissionFace = IS_MOBILE ? 0 : 0.14;

  sealRimMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0x9b641c),
    roughness: 0.32,
    roughnessMap: sealTex.roughnessMap,
    metalness: 0.14,
    transmission: desktopTransmissionRim,
    thickness: 0.42,
    ior: 1.52,
    attenuationColor: new THREE.Color(0xc97316),
    attenuationDistance: 0.38,
    sheen: 0.55,
    sheenRoughness: 0.32,
    sheenColor: new THREE.Color(0xffb84d),
    clearcoat: 1.0,
    clearcoatRoughness: 0.14,
    emissive: new THREE.Color(0x523108),
    emissiveIntensity: 0.10,
    envMapIntensity: 1.25,
    transparent: false,
    opacity: 1
  });

  const waxBaseMesh = new THREE.Mesh(
    new THREE.ExtrudeGeometry(scallopShape, {
      depth: waxDepth,
      bevelEnabled: true,
      bevelThickness: waxBevel,
      bevelSize: 0.014,
      bevelSegments: 3
    }),
    sealRimMat
  );
  waxBaseMesh.position.z = -waxDepth / 2;
  waxBaseMesh.castShadow = true;
  waxBaseMesh.receiveShadow = true;
  waxSealGroup.add(waxBaseMesh);

  const waxBorderRing = new THREE.Mesh(new THREE.TorusGeometry(0.294, 0.025, 16, 48), sealRimMat);
  waxBorderRing.position.z = 0.032;
  waxBorderRing.castShadow = true;
  waxBorderRing.receiveShadow = true;
  waxSealGroup.add(waxBorderRing);

  sealMedallionMat = new THREE.MeshPhysicalMaterial({
    map: sealTex.diffuse,
    displacementMap: sealTex.displacementMap,
    displacementScale: 0.026,
    displacementBias: -0.004,
    roughness: 0.36,
    roughnessMap: sealTex.roughnessMap,
    metalness: 0.18,
    transmission: desktopTransmissionFace,
    thickness: 0.38,
    ior: 1.52,
    attenuationColor: new THREE.Color(0xd2801e),
    attenuationDistance: 0.42,
    sheen: 0.48,
    sheenRoughness: 0.35,
    sheenColor: new THREE.Color(0xffc360),
    clearcoat: 1.0,
    clearcoatRoughness: 0.16,
    emissive: new THREE.Color(0xffe090),
    emissiveMap: sealTex.emissiveMap,
    emissiveIntensity: 0.36,
    envMapIntensity: 1.25,
    transparent: false,
    opacity: 1
  });

  const medallionGeo = createSubdividedDiscGeometry(0.29, IS_MOBILE ? 30 : 42, IS_MOBILE ? 68 : 92);
  const medallionMesh = new THREE.Mesh(medallionGeo, sealMedallionMat);
  medallionMesh.position.z = 0.036;
  medallionMesh.castShadow = true;
  medallionMesh.receiveShadow = true;
  waxSealGroup.add(medallionMesh);
  interactiveMeshes.push(medallionMesh, waxBaseMesh);

  sealHaloMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1.36, 1.36),
    new THREE.MeshBasicMaterial({
      map: glowSprite,
      color: 0xffe29c,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    })
  );
  sealHaloMesh.position.z = -0.014;
  waxSealGroup.add(sealHaloMesh);

  sealLight = new THREE.PointLight(0xffd482, 0, 2.4, 2.0);
  sealLight.position.set(0, 0, 0.42);
  waxSealGroup.add(sealLight);

  envelopeRoot.add(waxSealGroup);

  // 9. Golden Dust Dissolution Particles
  sealDustSystem = createSealDustSystem(glowSprite, IS_MOBILE ? 180 : 240);
  scene.add(sealDustSystem.points);

  unlockBurstSystem = createSealDustSystem(glowSprite, IS_MOBILE ? 48 : 60);
  scene.add(unlockBurstSystem.points);

  updateResponsiveLayout();
}

/* =========================================================================
   GOLDEN DUST DISSOLUTION PARTICLE SYSTEM
   ========================================================================= */
function createSealDustSystem(spriteTex, count) {
  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const palette = [
    new THREE.Color(0xfff4cc),
    new THREE.Color(0xf0c96e),
    new THREE.Color(0xd4a044),
    new THREE.Color(0xffe7a8)
  ];

  const particles = [];
  for (let i = 0; i < count; i++) {
    positions[i * 3 + 2] = -50;
    const c = palette[i % palette.length];
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
    particles.push({
      origin: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      delay: 0,
      swirl: 0,
      life: 1.8
    });
  }

  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.PointsMaterial({
    map: spriteTex,
    size: 0.145,
    vertexColors: true,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });

  return {
    points: new THREE.Points(geo, mat),
    particles,
    active: false,
    age: 0,
    maxDuration: 2.4
  };
}

function triggerSealDustDissolve(system, centerWorld, radius, duration) {
  const pos = system.points.geometry.attributes.position;
  const count = system.particles.length;

  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const radialFrac = Math.sqrt(Math.random());
    const r = radialFrac * radius;
    const ox = centerWorld.x + Math.cos(angle) * r;
    const oy = centerWorld.y + Math.sin(angle) * r;
    const oz = centerWorld.z + (Math.random() - 0.5) * 0.06;

    const p = system.particles[i];
    p.origin.set(ox, oy, oz);
    p.delay = (1 - radialFrac) * 0.42 + Math.random() * 0.18;
    p.life = duration * (0.72 + Math.random() * 0.28);
    p.swirl = (Math.random() - 0.5) * 1.4;

    const speed = 0.25 + Math.random() * 0.54;
    p.vel.set(
      Math.cos(angle) * speed + (Math.random() - 0.5) * 0.16,
      Math.sin(angle) * speed * 0.55 + 0.36 + Math.random() * 0.34,
      0.16 + Math.random() * 0.26
    );

    pos.setXYZ(i, ox, oy, oz);
  }

  pos.needsUpdate = true;
  system.active = true;
  system.age = 0;
  system.maxDuration = duration + 0.65;
  system.points.material.opacity = 0.96;
}

function updateSealDust(system, dt) {
  if (!system.active) return;
  system.age += dt;

  if (system.age >= system.maxDuration) {
    system.active = false;
    system.points.material.opacity = 0;
    return;
  }

  const pos = system.points.geometry.attributes.position;
  for (let i = 0; i < system.particles.length; i++) {
    const p = system.particles[i];
    const localAge = system.age - p.delay;

    if (localAge <= 0) {
      pos.setXYZ(i, p.origin.x, p.origin.y, p.origin.z);
    } else {
      const t = clamp01(localAge / p.life);
      const drift = easeOutCubic(t);
      const swirlAngle = p.swirl * localAge;
      const dx = (p.vel.x * Math.cos(swirlAngle) - p.vel.y * 0.2 * Math.sin(swirlAngle)) * drift * 1.32;
      const dy = p.vel.y * drift * 1.48 + Math.sin(localAge * 3.0 + i) * 0.03;
      const dz = p.vel.z * drift;
      pos.setXYZ(i, p.origin.x + dx, p.origin.y + dy, p.origin.z + dz);
    }
  }
  pos.needsUpdate = true;

  const norm = system.age / system.maxDuration;
  const fadeIn = clamp01(norm / 0.14);
  const fadeOut = 1 - easeInOutSine(clamp01((norm - 0.32) / 0.68));
  system.points.material.opacity = fadeIn * fadeOut * 0.96;
}

/* =========================================================================
   MOBILE-FIRST RESPONSIVE FRAMING
   ========================================================================= */
function updateResponsiveLayout() {
  if (!camera || !renderer || !envelopeRoot) return;
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);

  const halfTanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const isPortrait = w < 768;
  const targetWidth = isPortrait ? 3.85 : 5.4;
  const targetHeight = isPortrait ? 5.25 : 4.55;

  const distW = (targetWidth / 2) / (halfTanV * camera.aspect);
  const distH = (targetHeight / 2) / halfTanV;
  const baseZ = Math.max(distW, distH, 6.4);

  camera.position.set(0, 0, baseZ);
  envelopeRoot.userData.baseY = isPortrait ? -0.18 : -0.12;
}

/* =========================================================================
   STRICT 12:00 AM IST COUNTDOWN
   ========================================================================= */
function formatHMS(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
}

function updateCountdown() {
  if (isUnlocked || isUnfolding || hasOpened) return;
  const remaining = activeTargetMs - Date.now();

  if (remaining > 0) {
    countdownDisplay.textContent = formatHMS(remaining);
  } else {
    unlockAtMidnight(false);
  }
}

function unlockAtMidnight(skipCue) {
  if (isUnlocked) return;
  isUnlocked = true;
  countdownDisplay.textContent = '00:00:00';
  hudCaption.textContent = '';

  clearTimeout(toastTimer);
  lockedToast.classList.remove('show');

  const sealPos = new THREE.Vector3();
  waxSealGroup.getWorldPosition(sealPos);
  triggerSealDustDissolve(unlockBurstSystem, sealPos, 0.36, 1.5);

  if (!skipCue) {
    setTimeout(() => {
      if (!isUnfolding && !hasOpened) unlockCue.classList.add('visible');
    }, 450);
  }
}

/* =========================================================================
   EXACT 5.0-SECOND OPENING CHOREOGRAPHY + 35s MUSIC START
   ========================================================================= */
function showLockedToast() {
  if (isUnlocked) return;
  lockedToast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => lockedToast.classList.remove('show'), 2600);
}

function handleTap(clientX, clientY) {
  if (isUnfolding || hasOpened || !nameModal.classList.contains('hidden')) return;
  const rect = renderer.domElement.getBoundingClientRect();
  const ndc = new THREE.Vector2(
    ((clientX - rect.left) / rect.width) * 2 - 1,
    -((clientY - rect.top) / rect.height) * 2 + 1
  );
  raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObjects(interactiveMeshes, false);
  if (hits.length === 0) return;

  if (!isUnlocked) {
    shakeTime = 0.5;
    showLockedToast();
  } else {
    startUnfoldingSequence();
  }
}

function startUnfoldingSequence() {
  if (isUnfolding || hasOpened) return;
  isUnfolding = true;
  unfoldStartTime = performance.now();
  hud.classList.add('hud-hidden');
  unlockCue.classList.remove('visible');
  lockedToast.classList.remove('show');

  // Start Happy New Year background music smoothly for 35 seconds inside the tap gesture
  playBackgroundMusicWithFade();

  sealMedallionMat.transparent = true;
  sealRimMat.transparent = true;

  const sealPos = new THREE.Vector3();
  waxSealGroup.getWorldPosition(sealPos);
  triggerSealDustDissolve(sealDustSystem, sealPos, 0.36, 1.85);
}

function updateUnfoldingAnimation(nowMs) {
  const elapsed = nowMs - unfoldStartTime;
  const tTotal = clamp01(elapsed / UNFOLD_DURATION_MS);
  const baseY = envelopeRoot.userData.baseY || -0.14;

  envelopeRoot.rotation.y *= 0.88;
  envelopeRoot.rotation.x *= 0.88;

  // STAGE 1: 0.00s – 1.45s (Seal dissolves smoothly into drifting golden dust)
  const pSeal = clamp01(elapsed / 1450);
  const eSeal = easeInOutSine(pSeal);
  const sealOpacity = 1 - eSeal;

  sealMedallionMat.opacity = sealOpacity;
  sealRimMat.opacity = sealOpacity;
  if (!IS_MOBILE) {
    sealMedallionMat.transmission = 0.14 * sealOpacity;
    sealRimMat.transmission = 0.22 * sealOpacity;
  }
  sealMedallionMat.depthWrite = sealOpacity > 0.85;
  sealRimMat.depthWrite = sealOpacity > 0.85;

  sealMedallionMat.emissiveIntensity = 0.36 + Math.sin(pSeal * Math.PI) * 0.65;
  sealRimMat.emissiveIntensity = 0.10 + Math.sin(pSeal * Math.PI) * 0.45;
  sealLight.intensity = Math.sin(pSeal * Math.PI) * 0.95;
  sealHaloMesh.material.opacity = Math.sin(pSeal * Math.PI) * 0.52;
  sealHaloMesh.scale.setScalar(0.92 + eSeal * 0.55);

  waxSealGroup.position.z = 0.162 + eSeal * 0.16;
  waxSealGroup.scale.setScalar(1 + eSeal * 0.07);
  waxSealGroup.visible = sealOpacity > 0.015;

  // STAGE 2: 1.35s – 2.55s (Couture Satin Bow unfolds gracefully & fades out)
  const pRib = clamp01((elapsed - 1350) / 1200);
  const eRib = easeInOutCubic(pRib);
  const eRibFade = easeInOutSine(clamp01((elapsed - 1650) / 900));

  bowLoopRightPivot.rotation.z = -eRib * 0.42;
  bowLoopRightPivot.rotation.y = eRib * 0.30;
  bowLoopRightPivot.position.x = eRib * 0.22;
  bowLoopRightPivot.scale.set(1 + eRib * 0.16, 1 - eRib * 0.26, 1 - eRib * 0.28);

  bowLoopLeftPivot.rotation.z = eRib * 0.42;
  bowLoopLeftPivot.rotation.y = -eRib * 0.30;
  bowLoopLeftPivot.position.x = -eRib * 0.22;
  bowLoopLeftPivot.scale.set(1 + eRib * 0.16, 1 - eRib * 0.26, 1 - eRib * 0.28);

  bowTailRightPivot.rotation.z = -eRib * 0.28;
  bowTailRightPivot.position.set(eRib * 0.18, -eRib * 0.16, 0);

  bowTailLeftPivot.rotation.z = eRib * 0.28;
  bowTailLeftPivot.position.set(-eRib * 0.18, -eRib * 0.16, 0);

  bowKnotMesh.scale.setScalar(1 - eRib * 0.32);
  vertStripLeft.position.set(-0.15 - eRib * 0.08, -eRib * 0.22, 0);
  vertStripRight.position.set(0.15 + eRib * 0.08, -eRib * 0.22, 0);

  const ribOpacity = 1 - eRibFade;
  satinRibbonMat.opacity = ribOpacity;
  satinVertMat.opacity = ribOpacity;
  ribbonGroup.visible = ribOpacity > 0.015;

  // STAGE 3: 2.40s – 3.75s (Front pocket wings open smoothly)
  const pOpen = clamp01((elapsed - 2400) / 1350);
  const eOpen = easeInOutQuart(pOpen);

  leftWingPivot.rotation.y = -Math.PI * 0.76 * eOpen;
  rightWingPivot.rotation.y = Math.PI * 0.76 * eOpen;
  bottomFoldPivot.rotation.x = Math.PI * 0.28 * eOpen;
  envelopeRoot.position.y = baseY - 0.12 * eOpen;

  // STAGE 4: 3.55s – 5.00s (Curved ivory letter glides out & crossfades right at 5.00s)
  const pPull = clamp01((elapsed - 3550) / 780);
  const ePull = easeInOutCubic(pPull);

  const pPresent = clamp01((elapsed - 4120) / 880);
  const ePresent = easeInOutQuart(pPresent);

  const baseCardY = POCKET_BOTTOM + POCKET_H * 0.98 * 0.5 + 0.12;
  letterGroup.position.y = baseCardY + ePull * 1.15 - ePresent * 0.78;
  letterGroup.position.z = -0.016 + ePull * 0.24 + ePresent * 1.48;
  letterGroup.scale.setScalar(1 + ePresent * 0.16);

  envelopeRoot.position.z = -ePresent * 0.85;

  if (elapsed >= 4250 && !letterStage.classList.contains('visible')) {
    letterStage.classList.add('visible');
    letterStage.setAttribute('aria-hidden', 'false');
  }

  const fade3D = clamp01((elapsed - 4320) / 650);
  letterCardMat.opacity = 1 - easeInOutSine(fade3D);
  letterGroup.visible = letterCardMat.opacity > 0.02;

  if (tTotal >= 1) {
    isUnfolding = false;
    hasOpened = true;
    letterGroup.visible = false;
    updateTopLeftControls();
    revealLetterLinesSequentially();
  }
}

function revealLetterLinesSequentially() {
  clearLineRevealTimers();
  letterLines.forEach((line, idx) => {
    const id = setTimeout(() => line.classList.add('revealed'), 160 + idx * 440);
    lineRevealTimers.push(id);
  });
}

function clearLineRevealTimers() {
  lineRevealTimers.forEach((id) => clearTimeout(id));
  lineRevealTimers = [];
}

function resetEnvelopeGeometry() {
  clearLineRevealTimers();
  hasOpened = false;
  isUnfolding = false;
  letterStage.classList.remove('visible');
  letterStage.setAttribute('aria-hidden', 'true');
  letterLines.forEach((line) => line.classList.remove('revealed'));

  leftWingPivot.rotation.set(0, 0, 0);
  rightWingPivot.rotation.set(0, 0, 0);
  bottomFoldPivot.rotation.set(0, 0, 0);

  ribbonGroup.visible = true;
  satinRibbonMat.opacity = 1;
  satinVertMat.opacity = 1;

  bowLoopRightPivot.rotation.set(0, 0, 0);
  bowLoopRightPivot.position.set(0, 0, 0);
  bowLoopRightPivot.scale.set(1, 1, 1);

  bowLoopLeftPivot.rotation.set(0, 0, 0);
  bowLoopLeftPivot.position.set(0, 0, 0);
  bowLoopLeftPivot.scale.set(1, 1, 1);

  bowTailRightPivot.rotation.set(0, 0, 0);
  bowTailRightPivot.position.set(0, 0, 0);

  bowTailLeftPivot.rotation.set(0, 0, 0);
  bowTailLeftPivot.position.set(0, 0, 0);

  bowKnotMesh.scale.set(1, 1, 1);
  vertStripLeft.position.set(-0.15, 0, 0);
  vertStripRight.position.set(0.15, 0, 0);

  waxSealGroup.visible = true;
  waxSealGroup.scale.setScalar(1);
  waxSealGroup.position.set(0, BOW_Y + 0.01, 0.162);

  sealMedallionMat.transparent = false;
  sealRimMat.transparent = false;
  sealMedallionMat.opacity = 1;
  sealRimMat.opacity = 1;
  sealMedallionMat.transmission = IS_MOBILE ? 0 : 0.14;
  sealRimMat.transmission = IS_MOBILE ? 0 : 0.22;
  sealMedallionMat.depthWrite = true;
  sealRimMat.depthWrite = true;
  sealMedallionMat.emissiveIntensity = 0.36;
  sealRimMat.emissiveIntensity = 0.10;
  sealLight.intensity = 0;
  sealHaloMesh.material.opacity = 0;
  sealHaloMesh.scale.setScalar(1);

  letterGroup.visible = true;
  letterCardMat.opacity = 1;
  letterGroup.position.set(0, POCKET_BOTTOM + POCKET_H * 0.98 * 0.5 + 0.12, -0.016);
  letterGroup.scale.setScalar(1);

  envelopeRoot.position.set(0, envelopeRoot.userData.baseY || -0.14, 0);
  envelopeRoot.rotation.set(0, 0, 0);
  updateResponsiveLayout();
}

function updateTopLeftControls() {
  if (hasOpened) {
    btnPreviewMidnight.classList.add('hidden');
    btnOpenNow.classList.add('hidden');
    btnReplay.classList.remove('hidden');
    btnCloseReseal.classList.remove('hidden');
  } else {
    btnReplay.classList.add('hidden');
    btnCloseReseal.classList.add('hidden');
    if (SHOW_PREVIEW_CONTROLS) {
      btnPreviewMidnight.classList.remove('hidden');
      btnOpenNow.classList.remove('hidden');
    }
  }
}

function triggerMidnightPreview() {
  fadeOutBackgroundMusic();
  resetEnvelopeGeometry();
  isUnlocked = false;
  hud.classList.remove('hud-hidden');
  unlockCue.classList.remove('visible');
  lockedToast.classList.remove('show');
  hudCaption.textContent = 'Unlocks at 12:00 AM IST';
  activeTargetMs = Date.now() + 3200;
  updateTopLeftControls();
}

function triggerOpenNow() {
  resetEnvelopeGeometry();
  unlockAtMidnight(true);
  startUnfoldingSequence();
}

/* =========================================================================
   MAIN ANIMATION LOOP (Mobile-Optimized 60fps)
   ========================================================================= */
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const elapsedSec = clock.getElapsedTime();

  updateCountdown();
  updateSealDust(sealDustSystem, dt);
  updateSealDust(unlockBurstSystem, dt);

  if (isUnfolding) {
    updateUnfoldingAnimation(performance.now());
  } else if (!hasOpened && envelopeRoot) {
    const baseY = envelopeRoot.userData.baseY || -0.14;

    let shakeOffset = 0;
    if (shakeTime > 0) {
      shakeTime = Math.max(0, shakeTime - dt);
      shakeOffset = Math.sin(shakeTime * 42) * 0.075 * (shakeTime / 0.5);
      sealMedallionMat.emissiveIntensity = 0.38 + (shakeTime / 0.5) * 0.36;
    } else if (isUnlocked) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 2.4);
      sealMedallionMat.emissiveIntensity = 0.38 + pulse * 0.28;
      sealLight.intensity = 0.22 + pulse * 0.42;
      sealHaloMesh.material.opacity = 0.08 + pulse * 0.18;
    } else {
      sealMedallionMat.emissiveIntensity = 0.36;
      sealLight.intensity = 0;
      sealHaloMesh.material.opacity = 0;
    }

    envelopeRoot.position.x = shakeOffset;
    envelopeRoot.position.y = baseY + Math.sin(elapsedSec * 1.15) * 0.04;
    envelopeRoot.rotation.y = Math.sin(elapsedSec * 0.55) * 0.055;
    envelopeRoot.rotation.x = Math.cos(elapsedSec * 0.45) * 0.024;
  }

  renderer.render(scene, camera);
}

/* =========================================================================
   EVENT BINDINGS & BOOTSTRAP
   ========================================================================= */
function bindEvents() {
  window.addEventListener('resize', updateResponsiveLayout);
  container.addEventListener('click', (e) => handleTap(e.clientX, e.clientY));

  btnPreviewMidnight.addEventListener('click', triggerMidnightPreview);
  btnOpenNow.addEventListener('click', triggerOpenNow);

  btnReplay.addEventListener('click', () => {
    letterStage.classList.remove('visible');
    letterStage.setAttribute('aria-hidden', 'true');
    setTimeout(() => {
      resetEnvelopeGeometry();
      isUnlocked = true;
      startUnfoldingSequence();
    }, 360);
  });

  btnCloseReseal.addEventListener('click', () => {
    fadeOutBackgroundMusic();
    letterStage.classList.remove('visible');
    letterStage.setAttribute('aria-hidden', 'true');
    setTimeout(() => {
      resetEnvelopeGeometry();
      isUnlocked = true;
      hud.classList.remove('hud-hidden');
      unlockCue.classList.add('visible');
      updateTopLeftControls();
    }, 480);
  });

  window.addEventListener('keydown', (e) => {
    if (document.activeElement === nameInput) return;
    if (e.shiftKey && (e.key === 'P' || e.key === 'p')) {
      triggerMidnightPreview();
    } else if (e.shiftKey && (e.key === 'O' || e.key === 'o')) {
      triggerOpenNow();
    }
  });

  updateTopLeftControls();
}

function boot() {
  const startApp = () => {
    try {
      initBackgroundMusic();
      initVisitorNameFlow();
      initThreeScene();
      bindEvents();
      updateCountdown();
      animate();
    } catch (err) {
      console.error('Initialization error:', err);
    }
  };

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(startApp);
  } else {
    startApp();
  }
}

if (document.readyState === 'complete') {
  boot();
} else {
  window.addEventListener('load', boot);
}