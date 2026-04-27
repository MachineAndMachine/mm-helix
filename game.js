/* MM-HELIX — Helix-Jump-style. A ball bounces on a vertical tower of disc levels.
   Each disc is split into wedge segments, some safe (green outline), one or more violet (death).
   Drag/swipe to rotate the tower around the ball. Hold pointer to "drop through" — ball pierces
   safe wedges. If ball lands on violet wedge: dead. Score = levels passed.
   Vanilla canvas, no Phaser, runs everywhere.
*/

MMArcade.config({
  game: "mm-helix",
  leaderboardUrl: "https://mm-arcade-leaderboard.machineandmachine.workers.dev",
  secret: "37361f66cfccb080893d5146a0933a59ab1619b2fb5f9f5733a43e18d94b80f7",
  tracks: [
    { title: "Track 1", src: "audio/track1.mp3" },
    { title: "Track 2", src: "audio/track2.mp3" },
  ],
});

const canvas = document.getElementById("canvas");
const ctx = canvas.getContext("2d");
const scoreEl = document.getElementById("score");

let W, H;
function resize() {
  W = Math.min(window.innerWidth, 480);
  H = window.innerHeight;
  canvas.width = W;
  canvas.height = H;
  canvas.style.width = W + "px";
  canvas.style.height = H + "px";
}
resize();
window.addEventListener("resize", resize);

const COLORS = {
  bg: "#000000",
  green: "#14f195",
  violet: "#9945ff",
  fg: "#ffffff",
  greenDim: "rgba(20, 241, 149, 0.25)",
  violetDim: "rgba(153, 69, 255, 0.4)",
};

const BALL_R = 12;
const TOWER_R = 110;          // tower disc radius
const DISC_THICKNESS = 14;    // visible thickness of a disc rim
const DISC_GAP = 110;         // pixels between disc levels
const SEGMENTS = 8;           // wedge segments per disc
const VIOLET_PROB = 0.35;     // chance a wedge is deadly violet

let state = null;

function makeDisc() {
  // Make sure at least one segment is safe.
  const segs = [];
  for (let i = 0; i < SEGMENTS; i++) {
    segs.push(Math.random() < VIOLET_PROB ? "violet" : "safe");
  }
  // Force at least 2 safe (so player has somewhere to land)
  let safeCount = segs.filter((s) => s === "safe").length;
  while (safeCount < 2) {
    const idx = Math.floor(Math.random() * SEGMENTS);
    if (segs[idx] === "violet") { segs[idx] = "safe"; safeCount++; }
  }
  // Some segments are "open" (gap to fall through). Mark safes as gaps with 50% chance.
  for (let i = 0; i < SEGMENTS; i++) {
    if (segs[i] === "safe" && Math.random() < 0.5) segs[i] = "gap";
  }
  // Need at least one gap (to fall through)
  if (!segs.includes("gap")) {
    const safeIdx = segs.findIndex((s) => s === "safe");
    if (safeIdx >= 0) segs[safeIdx] = "gap";
    else segs[Math.floor(Math.random() * SEGMENTS)] = "gap";
  }
  return { segs };
}

function reset() {
  const discs = [];
  for (let i = 0; i < 30; i++) discs.push(makeDisc());
  // First disc is all safe (start)
  discs[0] = { segs: new Array(SEGMENTS).fill("safe") };
  state = {
    discs,
    rotation: 0,           // tower rotation (radians)
    targetRotation: 0,
    scrollY: 0,            // how far down we've scrolled
    ballY: 0,              // ball world-y (positive = down)
    ballVY: 0,
    holding: false,
    pierce: 0,             // pierce timer (when ball passes through safe segment, ignore disc until clear)
    score: 0,
    dead: false,
    bouncedAtY: -1e9,
  };
  scoreEl.textContent = "0";
}
reset();

// Input: drag to rotate, tap-and-hold to pierce/drop fast
let pointer = null;
canvas.addEventListener("pointerdown", (e) => {
  pointer = { x: e.clientX, y: e.clientY, startX: e.clientX, startRot: state.targetRotation, downAt: Date.now() };
  state.holding = true;
});
canvas.addEventListener("pointermove", (e) => {
  if (!pointer) return;
  const dx = e.clientX - pointer.startX;
  state.targetRotation = pointer.startRot + dx * 0.012;
});
canvas.addEventListener("pointerup", () => { pointer = null; state.holding = false; });
canvas.addEventListener("pointercancel", () => { pointer = null; state.holding = false; });

// Ball world position vs disc world position:
// disc i is at world y = i * DISC_GAP
// ball y is in world coords too. Camera scrolls so ball appears around y = H * 0.35
const BALL_SCREEN_Y = () => H * 0.35;

function ballScreenPos() {
  const sy = BALL_SCREEN_Y();
  return { x: W / 2, y: sy };
}

function update(dt) {
  if (state.dead) return;

  // Tower rotation lerp
  state.rotation += (state.targetRotation - state.rotation) * Math.min(1, dt * 12);

  // Ball physics
  const GRAV = 1400;
  state.ballVY += GRAV * dt;
  if (state.holding) state.ballVY = Math.max(state.ballVY, 700); // hold to drop faster
  state.ballY += state.ballVY * dt;

  // Camera follow: scrollY should track ballY
  state.scrollY = state.ballY;

  // Find which disc the ball is currently at (the closest below or at ball's world y)
  for (let i = 0; i < state.discs.length; i++) {
    const discWY = i * DISC_GAP;
    if (Math.abs(state.ballY - discWY) < 4 && state.ballVY > 0) {
      // Ball intersects this disc
      const seg = currentSegmentAtBall(i);
      if (seg === "violet") {
        return die();
      } else if (seg === "gap") {
        // pass through
        continue;
      } else {
        // safe — bounce
        if (state.bouncedAtY !== discWY) {
          state.ballVY = -550;
          state.bouncedAtY = discWY;
          // Score increments based on the deepest disc reached
          if (i > state.score) {
            state.score = i;
            scoreEl.textContent = String(state.score);
          }
        }
      }
    }
  }

  // If ball passes the bottom-most disc, generate more
  const deepestDisc = Math.floor(state.ballY / DISC_GAP) + 5;
  while (state.discs.length < deepestDisc + 25) {
    state.discs.push(makeDisc());
  }
}

function currentSegmentAtBall(discIdx) {
  // Ball is at angle 0 relative to screen (top of tower). Tower rotation rotates discs.
  // Segment angular width = 2π / SEGMENTS
  // Effective segment under ball = floor((-rotation mod 2π) / segWidth)
  const segW = (Math.PI * 2) / SEGMENTS;
  let a = -state.rotation;
  a = ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  // Ball sits at angle = -π/2 (top of disc when viewed from above; but we draw flat so ball is at "front" angle 0)
  // For simplicity: ball angle = 0 in tower frame, segments laid out from 0 to 2π.
  const segIdx = Math.floor(a / segW) % SEGMENTS;
  return state.discs[discIdx].segs[segIdx];
}

function draw() {
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, W, H);

  // Center vertical tower spine
  const cx = W / 2;
  ctx.strokeStyle = "rgba(255,255,255,0.08)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx, 0);
  ctx.lineTo(cx, H);
  ctx.stroke();

  // Draw discs around ball
  const ballSY = BALL_SCREEN_Y();
  const camWorldY = state.ballY - ballSY; // world-y at the top of the screen
  for (let i = 0; i < state.discs.length; i++) {
    const discWY = i * DISC_GAP;
    const sy = discWY - camWorldY;
    if (sy < -50 || sy > H + 50) continue;
    drawDisc(cx, sy, state.discs[i], state.rotation);
  }

  // Draw ball
  const bp = ballScreenPos();
  ctx.fillStyle = COLORS.green;
  ctx.beginPath();
  ctx.arc(bp.x, bp.y, BALL_R, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.5)";
  ctx.lineWidth = 1;
  ctx.stroke();

  // Death-line indicator: deepest unreached violet zone
  // (cosmetic; no extra rendering for now)
}

function drawDisc(cx, cy, disc, rotation) {
  // Draw an ellipse-ish disc with wedge fills.
  // Top-down view: ellipse with segments in arc.
  // We'll draw as a horizontal band: x from cx - TOWER_R to cx + TOWER_R, with vertical thickness.
  // Wedge is determined by angle in tower frame: angle 0 is "front" (toward viewer / ball).
  const segW = (Math.PI * 2) / SEGMENTS;
  const ellipseRX = TOWER_R;
  const ellipseRY = 22;

  // Top face: filled ellipse showing segments via radial bands
  for (let i = 0; i < SEGMENTS; i++) {
    const a0 = i * segW + rotation;
    const a1 = (i + 1) * segW + rotation;
    const seg = disc.segs[i];
    let fill;
    if (seg === "violet") fill = COLORS.violetDim;
    else if (seg === "gap") fill = "rgba(0,0,0,0)";
    else fill = COLORS.greenDim;
    if (fill === "rgba(0,0,0,0)") continue;

    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    // Approximate ellipse arc with several lineTo points
    const steps = 8;
    for (let s = 0; s <= steps; s++) {
      const a = a0 + ((a1 - a0) * s) / steps;
      ctx.lineTo(cx + ellipseRX * Math.cos(a), cy + ellipseRY * Math.sin(a));
    }
    ctx.closePath();
    ctx.fill();
  }

  // Outer rim accent (always visible for safe + violet, dashed for gap)
  for (let i = 0; i < SEGMENTS; i++) {
    const a0 = i * segW + rotation;
    const a1 = (i + 1) * segW + rotation;
    const seg = disc.segs[i];
    if (seg === "gap") continue;
    ctx.strokeStyle = seg === "violet" ? COLORS.violet : COLORS.green;
    ctx.lineWidth = 3;
    ctx.beginPath();
    const steps = 16;
    for (let s = 0; s <= steps; s++) {
      const a = a0 + ((a1 - a0) * s) / steps;
      const x = cx + ellipseRX * Math.cos(a);
      const y = cy + ellipseRY * Math.sin(a);
      if (s === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
}

function die() {
  if (state.dead) return;
  state.dead = true;
  MMArcade.music.pause();
  // Flash violet
  document.body.style.transition = "background 0.1s";
  document.body.style.background = "#9945ff";
  setTimeout(() => { document.body.style.background = "#000000"; }, 120);
  setTimeout(() => {
    MMArcade.showGameOver({
      score: state.score,
      onRestart: () => { reset(); },
    });
  }, 400);
}

let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!state.dead) update(dt);
  draw();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// Start music on first interaction
window.addEventListener("pointerdown", () => MMArcade.music.play(), { once: true });
