import type { ResolvedSkin } from './catSkins';
import { getCatProfile } from './catProfiles';

interface Point { x: number; y: number }
interface Matrix { a: number; b: number; c: number; d: number; e: number; f: number }
type Side = -1 | 1;
const SIDES = [-1, 1] as const;

export interface StyledCatPose {
  base: Point;
  chest: Point;
  scaleY: number;
  turn: number;
  tilt: number;
  ears: readonly [number, number];
  gazeX: number;
  gazeY: number;
  close: number;
  curious: number;
  pupilDilation?: number;
  happy: number;
  angry: number;
  yawn: number;
  yawnPitch: number;
  lick: number;
  stretch: number;
  sleep: number;
  sleepAnchor: Point;
  breath: number;
  sprawl?: number;
  wink?: number;
  rest?: number;
}

export function projectPoint(matrix: Matrix, x: number, y: number): Point {
  return { x: matrix.a * x + matrix.c * y + matrix.e, y: matrix.b * x + matrix.d * y + matrix.f };
}

export function bodyMatrix(pose: StyledCatPose, sleep = pose.sleep): Matrix {
  const { base, chest, turn, stretch } = pose;
  const neck = { x: chest.x + turn * 10, y: chest.y + 30 * stretch - 6 * pose.yawnPitch };
  const a = 1.4 * (1 - Math.abs(turn) * 0.16 + stretch * 0.10);
  const c = (base.x - neck.x) / 91;
  const d = (base.y - neck.y) / 91;
  const seated = { a, b: turn * 0.09, c, d, e: base.x - c * 181, f: base.y - d * 181 };
  const { x, y } = pose.sleepAnchor;
  const crouched = { a: 1.03, b: -0.12, c: 0.38, d: 0.60, e: x - 21, f: y - 129 };
  return mixMatrix(seated, crouched, sleep);
}

function mixMatrix(from: Matrix, to: Matrix, t: number): Matrix {
  return {
    a: from.a + (to.a - from.a) * t,
    b: from.b + (to.b - from.b) * t,
    c: from.c + (to.c - from.c) * t,
    d: from.d + (to.d - from.d) * t,
    e: from.e + (to.e - from.e) * t,
    f: from.f + (to.f - from.f) * t,
  };
}

export function headMatrix(pose: StyledCatPose): Matrix {
  const neck = projectPoint(bodyMatrix(pose, 0), 0, 90);
  const matrix = (angle: number, sx: number, sy: number, anchor: Point, chinY: number): Matrix => {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const c = -sin * sy;
    const d = cos * sy;
    return { a: cos * sx, b: sin * sx, c, d, e: anchor.x - c * chinY, f: anchor.y - d * chinY };
  };
  const pitch = pose.yawnPitch;
  const angle = (pose.tilt + pose.turn * 0.10) * (1 - pitch * 0.40) - pose.stretch * 0.08;
  const neckAnchor = { x: neck.x, y: neck.y - pitch * 12 };
  const seated = matrix(angle, 1.4 * (1 - Math.abs(pose.turn) * 0.17 + pitch * 0.05),
    pose.scaleY * (1 - pitch * 0.16), neckAnchor, 87);
  const alert = pose.sprawl ?? 0;
  const resting = pose.rest ?? 0;
  const down = matrix(-0.09 - alert * 0.04 + pose.breath * 0.003, 1.25,
    pose.scaleY * (0.81 - resting * 0.035), pose.sleepAnchor, 97);
  // The paws land first. The head follows a few frames later so the chin
  // settles onto the keyboard instead of snapping down with the shoulders.
  const headSettle = smoothstep(0.10, 0.86, pose.sleep);
  return mixMatrix(seated, down, headSettle * (0.84 + 0.16 * headSettle));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(0.0001, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function transform(ctx: CanvasRenderingContext2D, { a, b, c, d, e, f }: Matrix): void {
  ctx.transform(a, b, c, d, e, f);
}

function oval(ctx: CanvasRenderingContext2D, color: string, x: number, y: number, rx: number, ry: number, angle = 0): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, angle, 0, Math.PI * 2);
  ctx.fill();
}

function spots(ctx: CanvasRenderingContext2D, skin: ResolvedSkin, part: 'head' | 'body'): void {
  ctx.save();
  const alpha = ctx.globalAlpha;
  for (const spot of skin.spots) {
    if (spot.part !== part) continue;
    ctx.globalAlpha *= spot.opacity ?? 0.85;
    oval(ctx, spot.color, spot.x * (part === 'head' ? 28 : 45),
      part === 'head' ? 49 + spot.y * 22 : 130 + spot.y * 45,
      Math.max(1, spot.rx * 0.78), Math.max(1, spot.ry * 0.78), spot.rotation);
    ctx.globalAlpha = alpha;
  }
  ctx.restore();
}

function drawBodyMarkings(ctx: CanvasRenderingContext2D, skin: ResolvedSkin, matrix: Matrix, pose: StyledCatPose): void {
  ctx.save();
  transform(ctx, matrix);
  const seated = 1 - pose.sleep;

  ctx.save();
  ctx.globalAlpha *= seated;
  if (skin.flankColor) oval(ctx, skin.flankColor, 49, 144, 28, 49, -0.25);
  if (skin.pattern === 'bicolor' && !skin.bellyBibColor && skin.maskColor) {
    oval(ctx, skin.maskColor, -51, 147, 24, 44, 0.16);
  }
  spots(ctx, skin, 'body');
  if (skin.bellyBibColor) {
    ctx.fillStyle = skin.bellyBibColor;
    ctx.beginPath();
    ctx.moveTo(0, 88);
    ctx.bezierCurveTo(-33, 89, -28, 117, -19, 131);
    ctx.bezierCurveTo(-26, 153, -25, 181, 0, 186);
    ctx.bezierCurveTo(25, 181, 26, 153, 19, 131);
    ctx.bezierCurveTo(28, 117, 33, 89, 0, 88);
    ctx.fill();
  }
  if (skin.pattern === 'tabby' && skin.stripeColor) drawFlankStripes(ctx, skin, 0);
  ctx.restore();

  if (skin.pattern === 'calico') {
    drawCalicoBack(ctx, skin, pose.sleep);
  } else if (skin.pattern === 'tabby' && skin.stripeColor) {
    ctx.globalAlpha *= pose.sleep;
    drawFlankStripes(ctx, skin, 1);
  }
  ctx.restore();
}

function drawCalicoBack(ctx: CanvasRenderingContext2D, skin: ResolvedSkin, sleep: number): void {
  // The patches travel with the shoulders and flank. Their edges roll
  // around the torso as the cat lowers itself onto the keyboard.
  ctx.fillStyle = skin.maskColor ?? '#eb9c4f';
  ctx.beginPath();
  ctx.moveTo(-40 + 49 * sleep, 103 - 52 * sleep);
  ctx.bezierCurveTo(-20 + 50 * sleep, 83 - 51 * sleep, -21 + 59 * sleep, 102 - 47 * sleep, -29 + 53 * sleep, 118 - 32 * sleep);
  ctx.bezierCurveTo(-35 + 53 * sleep, 130 - 20 * sleep, -37 + 56 * sleep, 149 - 33 * sleep, -53 + 58 * sleep, 150 - 29 * sleep);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = skin.calicoPatchColor ?? '#372e29';
  ctx.beginPath();
  ctx.moveTo(25 + sleep, 93 - 17 * sleep);
  ctx.bezierCurveTo(43 + 7 * sleep, 103 - 45 * sleep, 60 + 12 * sleep, 139 - 54 * sleep, 60 + 9 * sleep, 161 - 34 * sleep);
  ctx.bezierCurveTo(59 + 10 * sleep, 176 - 17 * sleep, 40 + 10 * sleep, 175 + 2 * sleep, 38 + 2 * sleep, 158 - sleep);
  ctx.bezierCurveTo(32 - 18 * sleep, 141 + 6 * sleep, 22 - 6 * sleep, 114 - 32 * sleep, 25 + sleep, 93 - 17 * sleep);
  ctx.fill();
}

function drawFlankStripes(ctx: CanvasRenderingContext2D, skin: ResolvedSkin, sleeping: 0 | 1): void {
  const body = getCatProfile(skin.id).body ?? [1, 1];
  const width = body[1];
  if (!skin.stripeColor) return;
  ctx.fillStyle = skin.stripeColor;
  const rows = sleeping ? [50, 74, 99] : [110, 128, 147, 165];
  for (const side of sleeping ? [1] : SIDES) for (const y of rows) {
    const inner = (sleeping ? 24 : 36 * width) * side;
    const outer = (sleeping ? 59 : 62 * width) * side;
    ctx.beginPath();
    ctx.moveTo(outer, y - 9);
    ctx.quadraticCurveTo(outer, y + 1, inner, y + 7);
    ctx.quadraticCurveTo(inner + 5 * side, y - 2, outer, y - 9);
    ctx.fill();
  }
}

function earMatrix(skin: ResolvedSkin, pose: StyledCatPose, side: Side): Matrix {
  const [spread, earWidth, height, flare] = getCatProfile(skin.id).face.ears;
  const devon = skin.id === 'devon';
  const earBaseX = devon ? spread + pose.sleep * 3 : spread - 3;
  const pitch = pose.yawnPitch;
  const angle = pose.ears[side === -1 ? 0 : 1] + pitch * 0.12 + flare + (devon ? pose.sleep * 0.09 : 0);
  const width = earWidth * (1 - Math.max(0, -side * pose.turn) * 0.14 - pitch * 0.10);
  const y = height * (1 - Math.max(0, angle) * 0.14) * (1 - pitch * 0.46 - (devon ? pose.sleep * 0.18 : 0));
  return {
    a: side * width * Math.cos(angle), c: -side * Math.sin(angle) * y, e: side * (earBaseX + pitch * 3),
    b: width * Math.sin(angle), d: Math.cos(angle) * y,
    f: (devon ? 34 - pose.sleep * 3 : 44) - pitch * 7 + (skin.id === 'calico' ? side * 1.2 : 0),
  };
}

function drawEar(ctx: CanvasRenderingContext2D, skin: ResolvedSkin, pose: StyledCatPose, side: Side): void {
  ctx.save();
  transform(ctx, earMatrix(skin, pose, side));
  const earColor = skin.pattern === 'calico'
    ? (side === -1 ? skin.maskColor : skin.calicoPatchColor) ?? skin.earOuterColor
    : skin.earOuterColor;
  if (skin.id === 'devon') {
    ctx.fillStyle = skin.earInnerColor ?? '#f2bcc6';
    ctx.beginPath();
    ctx.moveTo(4, -24);
    ctx.quadraticCurveTo(7, -27, 10, -23);
    ctx.quadraticCurveTo(14, -15, 15, -7);
    ctx.quadraticCurveTo(16, -5, 13, -6);
    ctx.lineTo(-2, -13);
    ctx.quadraticCurveTo(-4, -14, -2, -16);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    return;
  }
  if (skin.pattern === 'siamese' || skin.pattern === 'bicolor') {
    ctx.fillStyle = earColor;
    ctx.beginPath();
    ctx.moveTo(-23, -48);
    ctx.lineTo(31, -48);
    ctx.lineTo(25, 1);
    ctx.quadraticCurveTo(4, -11, -15, -14);
    ctx.closePath();
    ctx.fill();
  }

  ctx.translate(-2.5, -1);
  ctx.scale(0.71, 0.88);
  const cavity = ctx.createLinearGradient(1, -18, 6, -3);
  cavity.addColorStop(0, skin.earInnerColor ?? '#986f74');
  cavity.addColorStop(0.88, skin.earInnerColor ?? '#986f74');
  cavity.addColorStop(1, skin.id === 'calico' ? '#df9b93' : earColor);
  ctx.fillStyle = cavity;
  ctx.beginPath();
  ctx.moveTo(0, -24);
  ctx.bezierCurveTo(5, -29, 11, -17, 13, -8);
  ctx.quadraticCurveTo(13, -6, 10, -6);
  ctx.quadraticCurveTo(2, -8, -4, -11);
  ctx.quadraticCurveTo(-6, -12, 0, -24);
  ctx.fill();
  ctx.restore();
}

function drawCoatMask(ctx: CanvasRenderingContext2D, skin: ResolvedSkin, pose: StyledCatPose): void {
  const profile = getCatProfile(skin.id).face;
  const cheek = profile.outline[1];
  const { turn } = pose;
  ctx.save();
  if (skin.pattern !== 'calico') ctx.translate(turn * 8, 0);
  if (skin.pattern === 'calico') {
    drawCalicoFace(ctx, skin, pose);
  } else if (skin.pattern === 'siamese' && skin.maskColor) {
    oval(ctx, skin.maskColor, 0, 73, 27.4, 20.1);
  } else if (skin.pattern === 'bicolor' && skin.maskColor) {
    ctx.fillStyle = skin.maskColor;
    ctx.beginPath();
    ctx.moveTo(0, 66);
    ctx.bezierCurveTo(-8, 52, -18, 47, -22, 63);
    ctx.bezierCurveTo(-39, 89, -18, 96, 0, 97);
    ctx.bezierCurveTo(18, 96, 39, 89, 22, 63);
    ctx.bezierCurveTo(18, 47, 8, 52, 0, 66);
    ctx.fill();
  }
  if (skin.pattern === 'tabby' && skin.stripeColor) {
    ctx.fillStyle = skin.stripeColor;
    for (const x of [-10, 0, 10]) {
      ctx.beginPath();
      ctx.moveTo(x * 1.22, x === 0 ? 23 : 25);
      ctx.quadraticCurveTo(x + 2.7, 33, x * 0.78 + 2.2, 42);
      ctx.quadraticCurveTo(x * 0.72 - 3.1, 45, x * 0.88 - 2.6, 37);
      ctx.closePath();
      ctx.fill();
    }
    const first = (profile.cheekY ?? 62) - 10;
    for (const side of SIDES) for (const y of [first, first + 9, first + 18]) {
      ctx.beginPath();
      ctx.moveTo(side * (cheek + 2), y - 7);
      ctx.quadraticCurveTo(side * (cheek - 4), y - 2, side * (cheek - 12), y + 2);
      ctx.quadraticCurveTo(side * (cheek - 7), y + 4, side * (cheek + 1), y - 2);
      ctx.closePath();
      ctx.fill();
    }
  }
  spots(ctx, skin, 'head');
  if (skin.foreheadBridgeColor && (skin.pattern === 'bicolor' || skin.pattern === 'tuxedo')) {
    const wide = skin.id === 'ragdoll' ? 4.4 : 5.3;
    ctx.fillStyle = skin.foreheadBridgeColor;
    ctx.beginPath();
    ctx.moveTo(0, 50);
    ctx.bezierCurveTo(wide, 50, wide * .63, 67, wide, 75);
    ctx.quadraticCurveTo(0, 82, -wide, 75);
    ctx.bezierCurveTo(-wide * .63, 67, -wide, 50, 0, 50);
    ctx.fill();
  }
  ctx.restore();
}

function drawCalicoFace(ctx: CanvasRenderingContext2D, skin: ResolvedSkin, pose: StyledCatPose): void {
  const offset = pose.turn * 8;
  const sprawl = pose.sprawl ?? 0;
  ctx.fillStyle = skin.maskColor ?? '#eb9c4f';
  ctx.beginPath();
  ctx.moveTo(-62, -33);
  ctx.lineTo(-9, -33);
  ctx.bezierCurveTo(-20, -7, -10 + offset, 17, -8 + offset, 26);
  ctx.bezierCurveTo(-5 + offset, 36, -21 + offset, 48, -31 + offset, 51);
  ctx.bezierCurveTo(-40, 54, -46, 51, -62, 56);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = skin.calicoPatchColor ?? '#372e29';
  ctx.beginPath();
  ctx.moveTo(8, -33);
  ctx.lineTo(62, -33);
  ctx.lineTo(62, 52);
  ctx.bezierCurveTo(43, 54 + 6 * sprawl, 36, 50 + 10 * sprawl, 29 + offset, 46 + 9 * sprawl);
  ctx.bezierCurveTo(19 + offset, 42 + 7 * sprawl, 7 + offset, 28, 10 + offset, 19);
  ctx.bezierCurveTo(11 + offset, 10, 13, 0, 8, -33);
  ctx.closePath();
  ctx.fill();
}

function drawEyes(ctx: CanvasRenderingContext2D, skin: ResolvedSkin, pose: StyledCatPose, head: Matrix): void {
  const face = getCatProfile(skin.id).face;
  const [spacing, height, size, aspect = 1] = face.eyes;
  const pupil = face.pupil ?? [.32, .76] as const;
  const center = projectPoint(head, pose.turn * 9, height - pose.yawnPitch * 6);
  const roll = Math.atan2(head.b, head.a);
  const turn = pose.turn * pose.turn;
  const scale = Math.hypot(head.c, head.d) * (1 + (pose.sprawl ?? 0) * 0.075);
  // The eyes share the head's position. A lighter roll and uniform scale keep
  // the irises round when the head turns or the body leans toward a key.
  ctx.save();
  ctx.translate(center.x, center.y);
  ctx.rotate(roll * (0.64 - 0.36 * turn));
  ctx.scale(scale, scale);
  for (const side of SIDES) drawEye(ctx, skin, pose, side, spacing, size, aspect, pupil);
  ctx.restore();
}

function drawEye(
  ctx: CanvasRenderingContext2D, skin: ResolvedSkin, pose: StyledCatPose, side: Side, spacing: number, size: number,
  aspect: number, pupil: readonly [number, number],
): void {
  const far = Math.max(0, -side * pose.turn);
  const foreshortening = far * far;
  const wink = side === 1 ? pose.wink ?? 0 : 0;
  const close = Math.min(1, Math.max(pose.close, pose.yawn * 1.30, wink));
  const calico = skin.id === 'calico';
  const angry = Math.max(0, Math.min(1, pose.angry));
  const flatLid = skin.id === 'black' ? angry : 0;
  const radius = size + pose.curious * 1.35;
  const rx = radius * (0.94 + 0.06 * pose.turn * pose.turn - 0.12 * foreshortening);
  const openHeight = radius * aspect * (1 - 0.025 * foreshortening) * (1 - close);
  const ry = openHeight * (1 - (angry - flatLid) * 0.50);
  ctx.save();
  ctx.translate(side * (spacing - foreshortening * 2.7), side * pose.turn * 0.75);
  ctx.rotate(-side * (angry - flatLid) * 0.055);
  if (openHeight * (1 - angry * 0.50) < 2.1) {
    ctx.strokeStyle = skin.id === 'siamese' && pose.happy > 0.18 ? skin.eyeColorBottom : skin.squintColor;
    ctx.lineWidth = 2 + pose.yawnPitch * 0.8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-rx + 1, 0);
    ctx.quadraticCurveTo(0, 6 - 14 * Math.min(1, Math.max(pose.yawn * 1.45, wink)), rx - 1, 0);
    ctx.stroke();
  } else {
    const iris = ctx.createLinearGradient(0, -ry, 0, ry);
    iris.addColorStop(0, skin.eyeColorTop);
    iris.addColorStop(1, skin.eyeColorBottom);
    ctx.beginPath();
    if (flatLid > 0) {
      // Lower the lid across the upper iris while preserving the round lower edge.
      const corner = (1 - flatLid) * Math.PI / 2;
      ctx.ellipse(0, 0, rx, ry, 0, -corner, Math.PI + corner);
      ctx.closePath();
    } else {
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    }
    ctx.fillStyle = iris;
    ctx.fill();
    if (skin.eyeRimColor) {
      ctx.strokeStyle = skin.eyeRimColor;
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
    ctx.clip();
    const angryGaze = 1 - angry * 0.86;
    let pupilWidth = Math.min(.84, pupil[0] + pose.curious * (calico ? .13 : .10));
    if (skin.id === 'black') {
      const dilation = Math.max(pose.curious, pose.pupilDilation ?? 0) * (1 - angry);
      pupilWidth += (.82 - pupilWidth) * dilation;
    }
    const pupilX = rx * pupilWidth;
    const pupilY = ry * Math.min(.89, pupil[1] + pose.curious * .05) * (1 - flatLid * 0.32);
    const gazeX = pose.gazeX * angryGaze;
    const gazeY = pose.gazeY * angryGaze + angry * 0.08;
    const gazeLength = Math.max(1, Math.hypot(gazeX, gazeY));
    const px = (gazeX / gazeLength) * (rx - pupilX) * (angry ? 0.34 : 0.86);
    const py = (gazeY / gazeLength) * (ry - pupilY) * (angry ? 0.42 : 0.9) + ry * flatLid * 0.16;
    oval(ctx, skin.pupilColor, px, py, pupilX, pupilY);
    if (skin.eyeCatchlight) {
      oval(ctx, '#fffdf3', px - pupilX * .33, py - pupilY * .47, calico ? 2.6 : 1.65, calico ? 2.7 : 2.05);
      oval(ctx, '#fff7dd', px + pupilX * .29, py + pupilY * .44, calico ? 1.35 : .8, calico ? 1.35 : 1.05);
    }
  }
  ctx.restore();
}

function drawMuzzle(ctx: CanvasRenderingContext2D, skin: ResolvedSkin, pose: StyledCatPose): void {
  const profile = getCatProfile(skin.id).face;
  const calico = skin.id === 'calico';
  const devon = skin.id === 'devon';
  const x = pose.turn * 10.8;
  const y = profile.eyes[1] + 13.5;
  const muzzle = skin.foreheadBridgeColor ?? skin.bellyBibColor;
  if (muzzle) {
    const width = 21 * profile.muzzle;
    const depth = 8.3 * (profile.muzzleDepth ?? 1) + pose.yawn * 10;
    const center = y + 4 + pose.yawn * 7;
    oval(ctx, muzzle, x, center + depth * .27, width * .69, depth * .78);
    for (const side of SIDES) oval(ctx, muzzle, x + side * width * .36, center - depth * .15, width * .64, depth * .75);
  }
  if (skin.blushColor) {
    ctx.save();
    ctx.globalAlpha *= (calico || skin.id === 'white' ? 0.74 : devon ? 0.60 : 0.24) + 0.24 * pose.happy;
    for (const side of SIDES) oval(ctx, skin.blushColor, x + side * (calico || devon ? 24 : 26),
      y - 5, calico ? 5 : devon ? 6.1 : 5.5, calico || devon ? 3.45 : 2.7, side * 0.16);
    ctx.restore();
  }
  ctx.strokeStyle = skin.whiskerColor;
  ctx.lineWidth = 0.75;
  for (const side of SIDES) for (const i of [-1, 0, 1]) {
    const length = (calico ? 28 : 31) * (1 + side * pose.turn * 0.24);
    ctx.beginPath();
    ctx.moveTo(x + side * 23, y + 3 + i * 3);
    ctx.quadraticCurveTo(x + side * (25 + length * 0.48), y + 2 + i * 5, x + side * (25 + length), y + i * 8);
    ctx.stroke();
  }
  if (skin.id === 'black' && pose.yawn < 0.025 && pose.lick < 0.05) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = skin.noseColor ?? '#d9a09a';
  const noseWidth = calico ? 3.85 : 4.1;
  const mouthWidth = calico ? 5.4 : devon ? 5.8 : 6.7;
  ctx.beginPath();
  ctx.moveTo(-noseWidth, -1);
  ctx.quadraticCurveTo(0, -3.3, noseWidth, -1);
  ctx.quadraticCurveTo(3.8, 0.6, 0, 2.5);
  ctx.quadraticCurveTo(-3.8, 0.6, -noseWidth, -1);
  ctx.fill();
  const openOpacity = Math.min(1, pose.yawn / 0.18);
  if (openOpacity < 1 && skin.id !== 'black') {
    ctx.save();
    ctx.globalAlpha *= 1 - openOpacity;
    ctx.strokeStyle = skin.mouthColor ?? '#8c6e62';
    ctx.lineWidth = 1.03;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 2);
    ctx.lineTo(0, 4);
    const corner = 4 - pose.happy * 3 + pose.angry * 1.7;
    for (const side of SIDES) {
      ctx.moveTo(0, 4);
      const width = pose.angry > 0.08 ? mouthWidth * (0.76 - pose.angry * 0.10) : mouthWidth;
      ctx.quadraticCurveTo(side * width * .53, 6.2 + pose.happy * .7 + pose.angry * .45, side * width, corner);
    }
    ctx.stroke();
    ctx.restore();
  }
  if (pose.lick > 0.05) oval(ctx, '#eda0a9', 2, 6 + pose.lick * 3, 3.2, 1.2 + pose.lick * 2);
  if (openOpacity > 0) {
    const open = pose.yawn;
    const ry = 1.1 + 12.4 * open;
    const cy = 3.5 + 8.2 * open;
    ctx.globalAlpha *= openOpacity;
    ctx.beginPath();
    ctx.ellipse(0, cy, 3 + 9.5 * open, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#50232c';
    ctx.fill();
    ctx.clip();
    oval(ctx, '#ef939d', 0, cy + ry * 0.48, 2 + 5.6 * open, 1.2 + 3.4 * open);
    if (open > 0.35) {
      ctx.globalAlpha *= Math.min(1, (open - 0.35) / 0.25);
      ctx.fillStyle = '#fff3e2';
      for (const side of SIDES) {
        ctx.beginPath();
        ctx.moveTo(side * 8 * open, cy - ry);
        ctx.lineTo(side * 3 * open, cy - ry);
        ctx.quadraticCurveTo(side * 5 * open, cy - ry + 5 * open, side * 8 * open, cy - ry);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

export interface CatArm {
  shoulder: Point;
  paw: Point;
  side: Side;
  press: number;
  pads?: number;
  rest?: number;
}

export interface CatTailCurve {
  root: Point;
  bend: Point;
  hook: Point;
  tip: Point;
  frontFrom?: number;
}

function traceCat(skin: ResolvedSkin, pose: StyledCatPose, body: Matrix, head: Matrix) {
  const path = new Path2D();
  const [left, right] = SIDES.map(side => earMatrix(skin, pose, side));
  const h = (x: number, y: number) => projectPoint(head, x, y);
  const b = (x: number, y: number) => projectPoint(body, x, y);
  const e = (ear: Matrix, x: number, y: number) => {
    const p = projectPoint(ear, x, y);
    return h(p.x, p.y);
  };
  const curve = (a: Point, b: Point, c: Point) => path.bezierCurveTo(a.x, a.y, b.x, b.y, c.x, c.y);
  const { x, y } = pose.sleepAnchor;
  const down = (seated: Point, dx: number, dy: number, breath = 0): Point => ({
    x: seated.x + (x + dx - seated.x) * pose.sleep,
    y: seated.y + (y + dy + breath * pose.breath - seated.y) * pose.sleep,
  });
  const profile = getCatProfile(skin.id);
  const { face: { outline, earTip = [3, -32], cheekY = 57 }, body: [torsoWidth, rumpWidth] = [1, 1] } = profile;
  const [temple, cheekWidth, jawWidth, chin, crown] = outline;
  // The reference has a shallow bridge between the ears. Older profiles used
  // a much smaller crown value for pointed breeds, which pulled the middle of
  // the cubic above both ear roots and created a visible forehead bump.
  const devon = skin.id === 'devon';
  const crownY = devon ? crown : Math.max(crown, 29);
  const rump = pose.sprawl ?? 0;
  const resting = pose.rest ?? 0;
  const cheekHeight = cheekY + pose.yawn * 2;
  const capDeltaX = earTip[0] - 3;
  const capDeltaY = earTip[1] + 32;
  const earSide = (side: Side, ear: Matrix) => {
    if (devon) {
      return {
        cap: e(ear, 17, -43), aboveRoot: e(ear, 25, -16), root: e(ear, 15, 7),
        belowRoot: h(side * (temple + 4), 49), aboveCheek: h(side * (cheekWidth + 1), 58),
        belowCheek: h(side * (cheekWidth + 3), 80),
      };
    }
    // One cubic from the moving ear tip to the cheek. Split it at the ear
    // base so the sleeping back can branch there without moving the ear.
    const tip = e(ear, ...earTip);
    const cap = projectPoint(ear, 14 + capDeltaX, -41 + capDeltaY);
    const cheekX = side * cheekWidth;
    const inset = (cheekX - cap.x) * 0.32;
    const capHandle = h(cap.x, cap.y);
    const cheekHandle = h(cheekX - inset, cheekHeight - 18);
    const cheek = h(cheekX, cheekHeight);
    const split = (a: Point, b: Point) => ({ x: a.x + (b.x - a.x) * 0.74, y: a.y + (b.y - a.y) * 0.74 });
    const first = split(tip, capHandle);
    const middle = split(capHandle, cheekHandle);
    const last = split(cheekHandle, cheek);
    const aboveRoot = split(first, middle);
    const belowRoot = split(middle, last);
    return { cap: first, aboveRoot, root: split(aboveRoot, belowRoot), belowRoot,
      aboveCheek: last, belowCheek: h(cheekX + inset, cheekHeight + 10) };
  };
  const leftSide = earSide(-1, left);
  const rightSide = earSide(1, right);
  const jaw = chin + pose.yawn * 8;
  const start = h(-jawWidth, jaw);
  path.moveTo(start.x, start.y);
  curve(h(-cheekWidth + 2, jaw - 4), leftSide.belowCheek, h(-cheekWidth, cheekHeight));
  curve(leftSide.aboveCheek, leftSide.belowRoot, leftSide.root);
  curve(leftSide.aboveRoot, leftSide.cap, e(left, ...earTip));
  curve(e(left, -4 + capDeltaX, -27 + capDeltaY), e(left, -11, -21), e(left, -17, -15));
  curve(h(-7, crownY), h(7, crownY), e(right, -17, -15));
  curve(e(right, -11, -21), e(right, -4 + capDeltaX, -27 + capDeltaY), e(right, ...earTip));
  curve(rightSide.cap, rightSide.aboveRoot, rightSide.root);
  const face = new Path2D(path);
  const cheek = new Path2D();
  const cheekStart = rightSide.root;
  cheek.moveTo(cheekStart.x, cheekStart.y);
  for (const next of [face, cheek]) {
    const add = (a: Point, b: Point, c: Point) => next.bezierCurveTo(a.x, a.y, b.x, b.y, c.x, c.y);
    add(rightSide.belowRoot, rightSide.aboveCheek, h(cheekWidth, cheekHeight));
    add(rightSide.belowCheek, h(cheekWidth - 2, jaw - 4), h(jawWidth, jaw));
    add(h(jawWidth * 0.49, jaw + 9), h(-jawWidth * 0.49, jaw + 9), start);
  }
  face.closePath();
  // The right contour becomes the rounded back and tucked rump as the head
  // comes forward. Interpolating the same segments keeps the outline connected.
  curve(down(rightSide.belowRoot, 66, -98 - rump * 9 + resting * 12, -0.7),
    down(rightSide.aboveCheek, 111 - resting * 12, -108 - rump * 9 + resting * 13, -0.85),
    down(h(cheekWidth, cheekHeight), 115 - resting * 12, -57 - rump * 10 + resting * 5, -0.4));
  curve(down(rightSide.belowCheek, 125 - resting * 14, -35 - rump * 6 + resting * 3),
    down(h(cheekWidth - 2, jaw - 4), 113 - resting * 9, -21), down(h(jawWidth, jaw), 88 - resting * 5, -21));
  curve(down(b(37 * torsoWidth, 112), 88, -10), down(b(59 * rumpWidth, 140), 69, -3), down(b(53 * rumpWidth, 164), 50, -5));
  curve(down(b(50 * rumpWidth, 182), 40, 3), down(b(31 * rumpWidth, 182), 25, 7), down(b(0, 182), 9, 6));
  curve(down(b(-31 * rumpWidth, 182), -5, 6), down(b(-50 * rumpWidth, 182), -24, 5), down(b(-53 * rumpWidth, 164), -32, 2));
  curve(down(b(-59 * rumpWidth, 140), -38, 0), down(b(-37 * torsoWidth, 112), -40, -3), start);
  path.closePath();
  return { core: path, face, cheek };
}

function traceArm({ shoulder, paw, side, press, pads = 0 }: CatArm, profile: ReturnType<typeof getCatProfile>['paw']) {
  const dx = paw.x - shoulder.x;
  const dy = paw.y - shoulder.y;
  const length = Math.hypot(dx, dy);
  if (length < 1) return null;
  const ux = dx / length;
  const uy = dy / length;
  const matrix: Matrix = { a: ux, b: uy, c: -uy, d: ux, e: shoulder.x - ux * 13, f: shoulder.y - uy * 13 };
  const end = length + 13;
  const wrist = end - profile.length;
  const bow = side * Math.min(8, length * 0.13);
  const pad = profile.width + press * 1.1;
  const tip = end + profile.length * .48;
  const forearm = pad * .94;
  const shape = new Path2D();
  shape.moveTo(0, -13);
  shape.quadraticCurveTo(end * 0.48, bow - forearm, wrist, -pad * .81);
  shape.bezierCurveTo(tip - profile.length * .18, -pad * 1.18, tip + profile.length * .37, -pad * .75, tip + profile.length * .37, 0);
  shape.bezierCurveTo(tip + profile.length * .37, pad * .75, tip - profile.length * .18, pad * 1.18, wrist, pad * .81);
  shape.quadraticCurveTo(end * 0.48, bow + forearm, 0, 13);
  shape.quadraticCurveTo(-9, 0, 0, -13);
  shape.closePath();
  const world = new Path2D();
  world.addPath(shape, matrix);
  return { world, shape, matrix, end, wrist, bow, pad, pads, tip, markings: profile.markings };
}

function paintPaw(ctx: CanvasRenderingContext2D, skin: ResolvedSkin, arm: NonNullable<ReturnType<typeof traceArm>>): void {
  const { shape, matrix, end, wrist, bow, pad, pads, tip, markings } = arm;
  ctx.save();
  transform(ctx, matrix);
  ctx.clip(shape);
  if (skin.armColor !== skin.furColor) {
    const sleeve = ctx.createLinearGradient(0, 0, end, 0);
    sleeve.addColorStop(.44, 'transparent');
    sleeve.addColorStop(.70, skin.armColor);
    ctx.fillStyle = sleeve;
    ctx.fill(shape);
  }
  if (markings || skin.pawColor !== skin.furColor) {
    const sock = markings === 'socks' || markings === 'sock-mittens';
    const cap = (x: number, color: string) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(x - 2, -20);
      ctx.quadraticCurveTo(x + 4, 0, x - 1, 20);
      ctx.lineTo(tip + 12, 20);
      ctx.lineTo(tip + 12, -20);
      ctx.fill();
    };
    cap(sock ? end - Math.min(31, end * .43) : wrist + 1, sock ? skin.maskColor ?? skin.pawColor : skin.pawColor);
    if (markings === 'sock-mittens') cap(end - 1, skin.pawColor);
  }
  const crease = ctx.createLinearGradient(end * 0.48, 0, end, 0);
  crease.addColorStop(0, 'transparent');
  crease.addColorStop(0.74, skin.legLineColor);
  crease.addColorStop(1, 'transparent');
  ctx.strokeStyle = crease;
  ctx.globalAlpha *= 0.64;
  ctx.lineWidth = 1.1;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(end * 0.49, bow * 0.45 + pad * .74);
  ctx.quadraticCurveTo(end * 0.70, bow * 0.35 + pad * .91, wrist + 1, pad * .73);
  ctx.quadraticCurveTo(end + 3, pad - 1, tip, pad * .38);
  ctx.stroke();
  ctx.restore();
  if (pads > 0) {
    ctx.save();
    transform(ctx, matrix);
    ctx.clip(shape);
    ctx.globalAlpha *= pads;
    oval(ctx, '#eb9d98', end - 1, 0, 4.0, pad * .37);
    for (const toe of [-1, 0, 1]) {
      oval(ctx, '#efaaa2', tip + .4 - Math.abs(toe) * 1.8, toe * pad * .52, 2.1, 1.65, toe * .25);
    }
    ctx.restore();
  }
}

function tailPoint(tail: CatTailCurve, t: number) {
  const { root, bend, hook, tip } = tail;
  const u = 1 - t;
  const x = u ** 3 * root.x + 3 * u * u * t * bend.x + 3 * u * t * t * hook.x + t ** 3 * tip.x;
  const y = u ** 3 * root.y + 3 * u * u * t * bend.y + 3 * u * t * t * hook.y + t ** 3 * tip.y;
  const dx = u * u * (bend.x - root.x) + 2 * u * t * (hook.x - bend.x) + t * t * (tip.x - hook.x);
  const dy = u * u * (bend.y - root.y) + 2 * u * t * (hook.y - bend.y) + t * t * (tip.y - hook.y);
  const length = Math.hypot(dx, dy) || 1;
  return { x, y, tx: dx / length, ty: dy / length };
}

function traceTail(
  tail: CatTailCurve, profile: ReturnType<typeof getCatProfile>['tail'],
  from = 0, to = 1, closeRoot = true,
): Path2D {
  const steps = Math.max(3, Math.ceil((to - from) * 26));
  const path = new Path2D();
  const edge = (i: number, side: Side) => {
    const t = from + (to - from) * i / steps;
    const p = tailPoint(tail, t);
    const radius = (profile.width + (profile.tipWidth - profile.width) * t) / 2;
    return { x: p.x - p.ty * radius * side, y: p.y + p.tx * radius * side };
  };
  const start = edge(0, 1);
  path.moveTo(start.x, start.y);
  for (let i = 1; i <= steps; i++) {
    const p = edge(i, 1);
    path.lineTo(p.x, p.y);
  }
  if (to === 1) {
    const { x, y, tx, ty } = tailPoint(tail, to);
    const angle = Math.atan2(ty, tx);
    path.arc(x, y, profile.tipWidth / 2, angle + Math.PI / 2, angle - Math.PI / 2, true);
  }
  for (let i = steps; i >= 0; i--) {
    const p = edge(i, -1);
    path.lineTo(p.x, p.y);
  }
  if (closeRoot) path.closePath();
  return path;
}

function paintTail(
  ctx: CanvasRenderingContext2D, skin: ResolvedSkin, tail: CatTailCurve, path: Path2D,
  profile: ReturnType<typeof getCatProfile>['tail'], start = 0,
): void {
  ctx.fillStyle = skin.tailColor;
  ctx.fill(path);
  for (const [from, to, color] of profile.bands ?? []) {
    if (to <= start) continue;
    ctx.fillStyle = color === 'tip' ? skin.tailTipColor : color === 'stripe'
      ? skin.stripeColor ?? skin.tailTipColor : skin.furColor;
    ctx.fill(traceTail(tail, profile, Math.max(from, start), to));
  }
}

export function drawStyledCat(
  ctx: CanvasRenderingContext2D, skin: ResolvedSkin, pose: StyledCatPose,
  arms: readonly CatArm[], tail: CatTailCurve,
): void {
  const body = bodyMatrix(pose);
  const head = headMatrix(pose);
  const { core, face, cheek } = traceCat(skin, pose, body, head);
  const profile = getCatProfile(skin.id);
  const limbs = arms.map(arm => traceArm(arm, profile.paw)).filter(arm => arm !== null);
  const tailShape = traceTail(tail, profile.tail);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = skin.outlineColor ?? '#fbf4e5';

  // All base fills cover the outlines at overlapping joints.
  ctx.lineWidth = 2.8;
  ctx.stroke(tailShape);
  paintTail(ctx, skin, tail, tailShape, profile.tail);
  ctx.stroke(core);
  for (const arm of limbs) ctx.stroke(arm.world);

  ctx.fillStyle = skin.furColor;
  ctx.fill(core);
  for (const arm of limbs) ctx.fill(arm.world);

  ctx.save();
  ctx.clip(core);
  drawBodyMarkings(ctx, skin, body, pose);
  ctx.restore();
  for (const arm of limbs) paintPaw(ctx, skin, arm);

  // The head occludes the back and any parts of the paws tucked beneath it.
  // Its markings use the same local coordinates whether sitting or lying.
  ctx.save();
  ctx.clip(core);
  ctx.fillStyle = skin.furColor;
  ctx.fill(face);
  if (pose.sleep > 0) {
    ctx.save();
    ctx.globalAlpha *= pose.sleep * pose.sleep * 0.64;
    ctx.strokeStyle = skin.legLineColor;
    ctx.lineWidth = 1.25;
    ctx.stroke(cheek);
    ctx.restore();
  }
  ctx.save();
  ctx.clip(face);
  transform(ctx, head);
  drawCoatMask(ctx, skin, pose);
  for (const side of SIDES) drawEar(ctx, skin, pose, side);
  ctx.restore();
  ctx.restore();

  drawEyes(ctx, skin, pose, head);
  transform(ctx, head);
  drawMuzzle(ctx, skin, pose);
  ctx.restore();
  if (tail.frontFrom !== undefined) {
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2.8;
    ctx.strokeStyle = skin.outlineColor ?? '#fbf4e5';
    // The root stays behind the rump. Only the turn around the flank and
    // the tip pass in front, with no outline across the layer transition.
    const front = traceTail(tail, profile.tail, tail.frontFrom, 1, false);
    ctx.stroke(front);
    paintTail(ctx, skin, tail, front, profile.tail, tail.frontFrom);
    ctx.restore();
  }
  for (const arm of limbs) {
    if (arm.pads <= 0 && !(pose.lick > 0.05 && arm === limbs[1])) continue;
    ctx.strokeStyle = skin.outlineColor ?? '#fbf4e5';
    ctx.fillStyle = skin.furColor;
    ctx.lineWidth = 2.8;
    ctx.stroke(arm.world);
    ctx.fill(arm.world);
    paintPaw(ctx, skin, arm);
  }
}
