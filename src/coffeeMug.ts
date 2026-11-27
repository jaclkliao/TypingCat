const GIF_SCALE = 1.4;
export const COFFEE_PUSH_DURATION = 6100;

type PushFrame = readonly [
  ms: number,
  cupDx: number, cupDy: number, angle: number,
  pawDx: number, pawDy: number,
];

// Measured from the GIF's cup-pushing sequence (29.88–35.52 s).
// Positions are relative to the original cup centre at (61, 215).
const PUSH_FRAMES: readonly PushFrame[] = [
  [0, 0, 0, 0, 24, -9],
  [360, 0, 0, 0, 23, -7],
  [540, -1, 0, -0.07, 16, 3],
  [660, -2, 0, 0.03, 17, 5],
  [840, -2, 0, 0, 23, -8],
  [1260, -2, 0, 0, 21, -8],
  [1440, -5, 0, -0.07, 13, 4],
  [1620, -10, 0, 0, 19, -8],
  [1980, -10, 0, 0, 12, -8],
  [2160, -12, 0, -0.08, 4, 4],
  [2340, -19, 0, 0, 11, -8],
  [2460, -19, 0, 0, 11, -8],
  [2520, -20, 0, -0.07, -3, 3],
  [2760, -27, 0, 0, -1, -8],
  [3240, -27, 0, 0, -4, -8],
  [3360, -28, 0, -0.07, -11, 3],
  [3540, -31, 0, 0, -8, -8],
  [4740, -31, 0, 0, -11, -5],
  [4860, -31, 0, 0, -5, -20],
  [4920, -49, 0, -0.09, -30, 4],
  [4980, -54, 0, -0.26, -35, 8],
  [5040, -57, 5, -0.54, -38, 11],
  [5160, -70, 27, -1.06, -35, 9],
  [5280, -82, 53, -1.65, -35, 9],
  [5400, -82, 53, -1.65, -1, 19],
  [5520, -82, 53, -1.65, 25, 23],
];

function ease(t: number): number {
  const u = Math.max(0, Math.min(1, t));
  return u * u * (3 - 2 * u);
}

export interface CoffeePose {
  cupX: number;
  cupY: number;
  cupAngle: number;
  cupOpacity: number;
  pawX: number;
  pawY: number;
  reach: number;
  lean: number;
}

export function sampleCoffeePush(age: number): CoffeePose | null {
  if (age < 0 || age >= COFFEE_PUSH_DURATION) return null;
  const nextIndex = PUSH_FRAMES.findIndex(frame => frame[0] > age);
  const to = nextIndex < 0 ? PUSH_FRAMES[PUSH_FRAMES.length - 1] : PUSH_FRAMES[nextIndex];
  const from = nextIndex < 0 ? to : PUSH_FRAMES[nextIndex - 1];
  const t = from === to ? 0 : ease((age - from[0]) / (to[0] - from[0]));
  const mix = (i: 1 | 2 | 3 | 4 | 5) => from[i] + (to[i] - from[i]) * t;

  // The GIF cuts to another skin after the fall. Bring the cup back in place
  // after the paw retracts so that the desktop interaction can be replayed.
  const reset = age >= 5680;
  return {
    cupX: reset ? 0 : mix(1) * GIF_SCALE,
    cupY: reset ? 0 : mix(2) * GIF_SCALE,
    cupAngle: reset ? 0 : mix(3),
    cupOpacity: reset ? ease((age - 5680) / 380) : 1,
    pawX: mix(4) * GIF_SCALE,
    pawY: mix(5) * GIF_SCALE,
    reach: ease(age / 250) * (1 - ease((age - 5280) / 400)),
    lean: 0.48 + 0.47 * ease((age - 1380) / 3600),
  };
}

/** Trace the blue ceramic mug in its original GIF proportions. */
export function drawCoffeeMug(ctx: CanvasRenderingContext2D, steamTime: number): void {
  ctx.save();
  ctx.scale(GIF_SCALE, GIF_SCALE);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Left-facing handle, with a hollow centre and the same white rim as the cup.
  ctx.beginPath();
  ctx.moveTo(-11, -8);
  ctx.bezierCurveTo(-22, -8, -22, 9, -10, 7);
  ctx.lineTo(-10, 3);
  ctx.bezierCurveTo(-17, 4, -17, -4, -10, -4);
  ctx.closePath();
  ctx.fillStyle = '#8abddd';
  ctx.strokeStyle = '#fffdf3';
  ctx.lineWidth = 2.6;
  ctx.stroke();
  ctx.fill();
  ctx.strokeStyle = '#353238';
  ctx.lineWidth = 0.85;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(-12.4, -11.8);
  ctx.quadraticCurveTo(-11.7, -1, -10.7, 10.5);
  ctx.bezierCurveTo(-10.3, 16, 10.2, 17, 11.5, 10.8);
  ctx.quadraticCurveTo(12.8, 3, 13, -11.8);
  ctx.closePath();
  const glaze = ctx.createLinearGradient(-12, 0, 13, 0);
  glaze.addColorStop(0, '#79b7da');
  glaze.addColorStop(0.3, '#99cbe5');
  glaze.addColorStop(0.78, '#99cbe5');
  glaze.addColorStop(1, '#7fb5d5');
  ctx.fillStyle = glaze;
  ctx.strokeStyle = '#fffdf3';
  ctx.lineWidth = 2.6;
  ctx.stroke();
  ctx.fill();
  ctx.strokeStyle = '#353238';
  ctx.lineWidth = 0.85;
  ctx.stroke();

  // The tapered body meets an ivory lip and a visibly recessed oval of coffee.
  ctx.beginPath();
  ctx.ellipse(0.3, -11.7, 12.7, 5.5, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#fffdf3';
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(0.3, -11.8, 10.2, 3.8, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#8a7351';
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(0.4, -11.8, 7.1, 2.3, -0.06, 0, Math.PI * 2);
  ctx.fillStyle = '#65543d';
  ctx.fill();

  ctx.fillStyle = '#fffdf3';
  for (const [x, y, rx, ry, tilt] of [
    [0.2, 6.1, 2.5, 1.7, 0],
    [-2.8, 3.2, 0.9, 1.1, -0.4],
    [-0.2, 2.1, 0.9, 1.05, 0],
    [2.6, 3.2, 0.9, 1.1, 0.4],
  ]) {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, tilt, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.strokeStyle = 'rgba(255, 252, 236, 0.88)';
  ctx.lineWidth = 0.9;
  for (const [x, phase] of [[-3, 0], [3, 1.7]]) {
    const sway = Math.sin(steamTime * 0.004 + phase) * 1.1;
    ctx.beginPath();
    ctx.moveTo(x, -20.1);
    ctx.bezierCurveTo(x - 2.9 + sway, -24, x + 2.8 + sway, -27, x + sway, -31);
    ctx.stroke();
  }
  ctx.restore();
}

export function isCoffeeMugHit(x: number, y: number): boolean {
  const u = x / GIF_SCALE;
  const v = y / GIF_SCALE;
  return (u >= -13 && u <= 14 && v >= -17.5 && v <= 15.5) ||
    (u >= -20 && u < -13 && v >= -8 && v <= 8);
}
