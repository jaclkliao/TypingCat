import {
  KEYBOARD_KEYS_65,
  KEYBOARD_KEYS_108,
  getKeyboardLayout,
  type KeySpec,
  type KeyboardLayoutId,
  formatBubbleForVk,
  resolveKeyByVk,
} from './keyboardLayout';
import { catAudio } from './audio';
import { resolveCustomSkin, type ResolvedSkin } from './catSkins';
import { drawCoffeeMug, isCoffeeMugHit, sampleCoffeePush, type CoffeePose } from './coffeeMug';
import { bodyMatrix, drawStyledCat, headMatrix, projectPoint, type CatArm, type CatTailCurve, type StyledCatPose } from './styledCat';
import { gifCat, type GifCatId } from './shared/gifCats';
import { getCatProfile } from './catProfiles';

export const LOGICAL_W = 420;
export const LOGICAL_H = 440;
export type KeyboardOrientation = 'cat' | 'viewer';
export type TailKeyMode = 'smart' | 'custom' | 'edge' | 'off';

export const DEFAULT_TAIL_KEY_IDS: readonly string[] = ['enter', 'space', 'bs', 'esc'];

export const TAIL_KEY_PRESETS = {
  office: {
    label: '回车空格',
    ids: ['enter', 'space', 'bs', 'esc'] as readonly string[],
  },
  rightFn: {
    label: '方向/小键盘',
    ids: [
      'up', 'down', 'left', 'right', 'enter', 'bs', 'rshift',
      'ins', 'home', 'pgup', 'del', 'end', 'pgdn',
      'numlk', 'np_div', 'np_mul', 'np_sub', 'np_add', 'np_ent', 'np_dot',
      'np_0', 'np_1', 'np_2', 'np_3', 'np_4', 'np_5', 'np_6', 'np_7', 'np_8', 'np_9',
    ] as readonly string[],
  },
  edgeMods: {
    label: '外侧功能键',
    ids: ['esc', 'tab', 'caps', 'lshift', 'lctrl', 'rshift', 'enter', 'bs'] as readonly string[],
  },
} as const;

const EDGE_PROTECTED_WASD_IDS = new Set(['q', 'w', 'e', 'a', 's', 'd', 'z', 'x', 'c', 'space']);

interface Vec2 {
  x: number;
  y: number;
}

interface SmearFrame {
  sx: number;
  sy: number;
  px: number;
  py: number;
  alpha: number;
}

type PawMode = 'idle' | 'curled' | 'poke' | 'mouse';

interface PawState {
  side: 'left' | 'right';
  shoulderNormY: number; // vertical fraction along spine (0=ear tips, 1=base)
  shoulderHalfX: number;
  pos: Vec2;
  vel: Vec2;
  target: Vec2;
  mode: PawMode;
  idleWeight: number;
  curlWeight: number;
  pokeTime: number;
  impactSquash: number;
  lastActiveAt: number;
  smears: SmearFrame[];
}

interface KeyBubble {
  id: number;
  label: string;
  isSpace: boolean;
  x: number;
  targetX: number;
  y: number;
  targetY: number;
  rot: number;
  createdAt: number;
  lifetime: number;
  besideKeyboard: boolean;
}

interface KeyAnim {
  pressed: boolean;
  pressAmount: number;
  lastHitAt: number;
}

/**
 * 240Hz sub-stepped second-order damped harmonic spring.
 * Damping < 1 creates subtle organic weight & follow-through overshoot at any frame rate.
 */
class Spring {
  public x: number;
  public v = 0;
  public hz: number;
  public damping: number;

  constructor(initial = 0, hz = 2.4, damping = 0.72) {
    this.x = initial;
    this.hz = hz;
    this.damping = damping;
  }

  public step(target: number, dt: number): number {
    const w = 2 * Math.PI * this.hz;
    const n = Math.max(1, Math.ceil(dt * 240));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v += (w * w * (target - this.x) - 2 * this.damping * w * this.v) * h;
      this.x += this.v * h;
    }
    return this.x;
  }

  public kick(dv: number): void {
    this.v += dv;
  }

  public set(val: number): void {
    this.x = val;
    this.v = 0;
  }
}

interface CatFxParticle {
  kind: 'bang' | 'dust' | 'z';
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  createdAt: number;
  lifetime: number;
}

interface IdleFidget {
  kind: 'tilt' | 'ear' | 'slowBlink' | 'look' | 'tail' | 'yawn' | 'lick' | 'stretch' | 'selfType' | 'nuzzle';
  t0: number;
  dur: number;
  side: -1 | 1;
}

function smoothstep(start: number, end: number, value: number): number {
  const t = Math.max(0, Math.min(1, (value - start) / (end - start)));
  return t * t * (3 - 2 * t);
}

const IDLE_DURATIONS: Record<IdleFidget['kind'], number> = {
  tilt: 1900, ear: 690, slowBlink: 1450, look: 2100, tail: 1100,
  yawn: 2250, lick: 1830, stretch: 1700, selfType: 2600, nuzzle: 1800,
};

const DEFAULT_IDLE_ACTS = ['look', 'yawn', 'ear', 'lick', 'slowBlink', 'stretch'] as const;
const BREED_IDLE_ACTS: Partial<Record<GifCatId, readonly IdleFidget['kind'][]>> = {
  cow: ['nuzzle', 'ear', 'slowBlink'],
  'blue-gray': ['slowBlink', 'look'],
  siamese: ['slowBlink', 'ear', 'look'],
  ragdoll: ['tilt', 'slowBlink', 'selfType'],
  devon: ['lick', 'ear', 'look'],
  'silver-tabby': ['yawn', 'look', 'ear'],
  'brown-tabby': ['stretch', 'look', 'slowBlink'],
};
const CALICO_BREAK_MS = 5200;
const CALICO_BREAK_TAP_MS = 530;
const CALICO_TYPING_BEFORE_BREAK_S = 60;
const RAGDOLL_TAPS = ['y', 't', 'r', 'e', 'v'] as const;
const FOCUS_MINUTES = 25;
const HOLIDAY_COSTUMES = [null, 'santa', 'scarf', 'witch'] as const;

const IDLE_RENDER_AFTER_MS = 900;
const ACTIVE_FRAME_MS = 1000 / 30;
const IDLE_FRAME_MS = 100;
const SLEEP_FRAME_MS = 200;
const KEY_REPEAT_GRACE_MS = 1500;
const MODIFIER_HOLD_LIMIT_MS = 2300;
const KEYBOARD_HIT_HALF_WIDTH_RATIO = 0.54;
const KEYBOARD_HIT_HALF_HEIGHT_RATIO = 0.56;

export class DesktopPetsEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private rafId: number | null = null;
  private idleFrameTimer: number | null = null;
  private isIdlePacing = false;
  private gameActive = false;
  private kbCacheCanvas: HTMLCanvasElement | null = null;
  private kbCacheKey = '';
  private lastActivityAt = 0;
  private lastTime = 0;
  private elapsed = 0;

  public showKeyBubbles = true;
  public privacyMode = false;
  public onAfterRender: (() => void) | null = null;
  private customSkin: ResolvedSkin = resolveCustomSkin(gifCat('black'));
  public keyboardLayout: KeyboardLayoutId = '65';
  public keyboardOrientation: KeyboardOrientation = 'cat';
  public tailKeyMode: TailKeyMode = 'smart';
  private tailKeyIdSet = new Set<string>(DEFAULT_TAIL_KEY_IDS);
  private tailPickerActive = false;
  private tailPickerSelection: ReadonlySet<string> | null = null;
  private tailPickerHoverId: string | null = null;
  private renderScale = 1.0;
  private embedded = false;
  private catTail = {
    heldVks: new Set<number>(),
    targetX: 320,
    targetY: 345,
    tipX: 320,
    tipY: 250,
    reach: 0,
    hover: 0,
    tapAt: -10000,
    releaseAt: -10000,
    impactSquash: 0,
    active: false,
  };
  private privacyClose = 0;
  private privacyTypingAt = -10000;
  private lastMouseNX = 0.5;

  public setPrivacyMode(active: boolean): void {
    this.wakeRendering();
    this.privacyMode = active;
    if (active) {
      this.coffeePushStartedAt = null;
      this.dialogue = null;
      this.yawnStartedAt = -Infinity;
      this.idleAct = null;
      this.calicoBreakStartedAt = this.calicoBlockTapAt = -Infinity;
      this.calicoWorkSeconds = 0;
      this.sweatAt = this.saveNodAt = -Infinity;
      this.shortcutCue = null;
      this.saveNod = 0;
      this.backspaceTimes.length = 0;
      this.releaseKeys();
    }
  }

  public onPrivacyTyping(): void {
    this.privacyTypingAt = performance.now();
    this.wakeRendering(this.privacyTypingAt);

  }

  public setRenderScale(scale: number): void {
    this.renderScale = Math.max(0.2, Math.min(1.5, scale));
    this.wakeRendering();
  }

  public getLogicalSize(): { w: number; h: number } {
    return { w: this.logicalW, h: this.logicalH };
  }

  /** Client-space anchor for the compact meter beside the cat's face. */
  public getMemoryMeterAnchor(): { left: number; top: number; height: number } {
    const rect = this.canvas.getBoundingClientRect();
    const { offsetX, offsetY, uniformScale } = this.getViewportTransform();
    const scaleX = rect.width / Math.max(1, this.canvas.width);
    const scaleY = rect.height / Math.max(1, this.canvas.height);
    const logicalX = this.catCenterX + 118;
    const logicalY = this.catTopY + 28;
    return {
      left: rect.left + (offsetX + logicalX * uniformScale) * scaleX,
      top: rect.top + (offsetY + logicalY * uniformScale) * scaleY,
      height: this.catHeight * 0.38 * uniformScale * scaleY,
    };
  }

  public setTailKeyConfig(mode: TailKeyMode, keyIds: readonly string[]): void {
    const valid: TailKeyMode =
      mode === 'custom' || mode === 'edge' || mode === 'off' ? mode : 'smart';
    this.tailKeyMode = valid;
    this.tailKeyIdSet = new Set(
      (Array.isArray(keyIds) ? keyIds : []).map((id) => String(id).trim().toLowerCase()).filter(Boolean),
    );
    if (this.tailKeyMode === 'off') {
      this.catTail.active = false;
      this.catTail.heldVks.clear();
    }
    this.wakeRendering();
  }

  public setTailPickerActive(active: boolean, selection?: ReadonlySet<string>): void {
    this.tailPickerActive = Boolean(active);
    this.tailPickerSelection = this.tailPickerActive ? selection ?? null : null;
    if (!this.tailPickerActive) {
      this.tailPickerHoverId = null;
    }
    this.wakeRendering();
  }

  public setTailPickerHover(specId: string | null): void {
    if (this.tailPickerHoverId !== specId) {
      this.tailPickerHoverId = specId;
      this.wakeRendering();
    }
  }

  private getTailTargetPoint(spec: KeySpec): Vec2 {
    if (spec.id === 'space') {
      const isCatFacing = this.keyboardOrientation === 'cat';
      const spaceU = isCatFacing
        ? spec.uStart + spec.uWidth * 0.24
        : spec.uStart + spec.uWidth * 0.76;
      const rY = spec.rowY ?? spec.row;
      return this.clampToKeyboardSurface(this.projectKeyboardPoint(spaceU, rY + 0.50));
    }
    return this.clampToKeyboardSurface(this.getKeyWorldCenter(spec));
  }

  public previewTailTap(specId: string): void {
    const layout = getKeyboardLayout(this.keyboardLayout);
    const spec = layout.keys.find((k) => k.id === specId);
    if (!spec) return;
    const now = performance.now();
    this.wakeCat(now);
    const anim = this.keyAnims.get(spec.id);
    if (anim) {
      anim.pressAmount = 1;
      anim.lastHitAt = now;
    }
    const targetPt = this.getTailTargetPoint(spec);

    if (!this.catTail.active && this.catTail.reach < 0.08) {
      const hipRight = this.spinePoint(0.84, 0);
      this.catTail.tipX = hipRight.x + 126;
      this.catTail.tipY = hipRight.y - 37;
    }
    this.catTail.active = true;
    this.catTail.targetX = targetPt.x;
    this.catTail.targetY = targetPt.y;
    this.catTail.tapAt = now;
    this.catTail.releaseAt = now + 220;
    this.catTail.impactSquash = 1.0;
    this.kbBounce = Math.min(1, this.kbBounce + 0.35);
    this.squashSpring.kick(0.9);
  }

  private getViewportTransform(): { offsetX: number; offsetY: number; uniformScale: number } {
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    if (this.embedded) {
      const baseFit = Math.min((cw * 0.86) / this.logicalW, (ch * 0.86) / this.logicalH);
      const effectiveMul =
        this.renderScale <= 1.0 ? this.renderScale : 1.0 + (this.renderScale - 1.0) * 0.30;
      const uniformScale = baseFit * effectiveMul;
      const drawW = this.logicalW * uniformScale;
      const drawH = this.logicalH * uniformScale;
      return {
        offsetX: (cw - drawW) * 0.5,
        offsetY: (ch - drawH) * 0.52,
        uniformScale,
      };
    }
    const cssW = Math.max(1, window.innerWidth);
    const dpr = cw / cssW;
    const fitScale = Math.min(cw / this.logicalW, ch / this.logicalH);
    const uniformScale = Math.min(fitScale, this.renderScale * dpr);
    const drawW = this.logicalW * uniformScale;
    const drawH = this.logicalH * uniformScale;
    return {
      offsetX: cw - drawW,
      offsetY: ch - drawH,
      uniformScale,
    };
  }

  public getKeyboardClientBounds(): DOMRect {
    const rect = this.canvas.getBoundingClientRect();
    const { offsetX, offsetY, uniformScale } = this.getViewportTransform();
    const scaleX = rect.width / this.canvas.width;
    const scaleY = rect.height / this.canvas.height;
    const sin = Math.abs(Math.sin(this.kbTiltRad));
    const cos = Math.abs(Math.cos(this.kbTiltRad));
    const halfWidth = this.kbWidth * KEYBOARD_HIT_HALF_WIDTH_RATIO;
    const halfHeight = this.kbHeight * KEYBOARD_HIT_HALF_HEIGHT_RATIO;
    const boundX = (halfWidth * cos + halfHeight * sin) * uniformScale;
    const boundY = (halfWidth * sin + halfHeight * cos) * uniformScale;
    const centerX = offsetX + this.kbCenterX * uniformScale;
    const centerY = offsetY + this.kbCenterY * uniformScale;
    return new DOMRect(
      rect.left + (centerX - boundX) * scaleX,
      rect.top + (centerY - boundY) * scaleY,
      2 * boundX * scaleX,
      2 * boundY * scaleY,
    );
  }

  public hitTestKeyAtClientPoint(clientX: number, clientY: number): KeySpec | null {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return null;
    const scaleX = this.canvas.width / rect.width;
    const scaleY = this.canvas.height / rect.height;
    const canvasX = (clientX - rect.left) * scaleX;
    const canvasY = (clientY - rect.top) * scaleY;
    const { offsetX, offsetY, uniformScale } = this.getViewportTransform();
    if (uniformScale <= 0.001) return null;

    const lx = (canvasX - offsetX) / uniformScale;
    const ly = (canvasY - offsetY) / uniformScale;

    const dx = lx - this.kbCenterX;
    const dy = ly - (this.kbCenterY + this.kbBounce * 1.1 + this.deskHopY);
    const cos = Math.cos(-this.kbTiltRad);
    const sin = Math.sin(-this.kbTiltRad);
    const kx = dx * cos - dy * sin;
    const ky = dx * sin + dy * cos;

    const padX = 7;
    const padY = 6;
    const innerW = this.kbWidth - padX * 2;
    const innerH = this.kbHeight - padY * 2;
    if (
      Math.abs(kx) > this.kbWidth * KEYBOARD_HIT_HALF_WIDTH_RATIO ||
      Math.abs(ky) > this.kbHeight * KEYBOARD_HIT_HALF_HEIGHT_RATIO
    ) {
      return null;
    }

    const layout = getKeyboardLayout(this.keyboardLayout);
    const isCatFacing = this.keyboardOrientation === 'cat';
    const is108 = this.keyboardLayout === '108';
    const rowH = innerH / layout.totalRows;
    const unitW = innerW / layout.totalUnits;
    const gap = is108 ? 0.85 : 0.9;
    const hitPad = 0.75;

    for (const key of layout.keys) {
      const rY = key.rowY ?? key.row;
      const rSpan = key.rowSpan ?? 1;
      const screenRowTop = isCatFacing ? layout.totalRows - (rY + rSpan) : rY;
      const screenUStart = isCatFacing
        ? layout.totalUnits - (key.uStart + key.uWidth)
        : key.uStart;
      const rowCenterFrac = (screenRowTop + rSpan * 0.5) / layout.totalRows;
      const depthScale = 0.94 + rowCenterFrac * 0.09;

      const rawX = -innerW / 2 + screenUStart * unitW + gap * 0.5;
      const rawW = key.uWidth * unitW - gap;
      const x = rawX * depthScale;
      const w = rawW * depthScale;
      const y = -innerH / 2 + screenRowTop * rowH + gap * 0.5;
      const h = rSpan * rowH - gap - 0.8;

      if (
        kx >= x - hitPad &&
        kx <= x + w + hitPad &&
        ky >= y - hitPad &&
        ky <= y + h + hitPad
      ) {
        return key;
      }
    }
    return null;
  }

  private shouldUseTailForKey(
    spec: KeySpec,
    targetPoint: Vec2,
    activelyMousing: boolean,
    prevAnyKeyAt: number,
    now: number,
  ): boolean {
    if (this.tailKeyMode === 'off') return false;
    if (this.tailKeyMode === 'custom') {
      return this.tailKeyIdSet.has(spec.id);
    }
    if (this.tailKeyMode === 'edge') {
      if (EDGE_PROTECTED_WASD_IDS.has(spec.id)) return false;
      const edgeThresholdX =
        this.keyboardLayout === '108'
          ? this.kbCenterX + this.kbWidth * 0.22
          : this.kbCenterX + this.kbWidth * 0.34;
      return targetPoint.x >= edgeThresholdX;
    }

    // 'smart' (第三只手 · 智能忙碌时出尾):
    // 1) Both hands occupied -> tail leaps in as a real third hand for any extra key!
    let leftHeld = 0;
    let rightHeld = 0;
    let rightBusy = false;
    for (const h of this.heldKeys.values()) {
      if (h.side === 'left') leftHeld += 1;
      else rightHeld += 1;
    }
    rightBusy =
      rightHeld > 0 || (this.rightPaw.mode === 'poke' && now - this.rightPaw.lastActiveAt < 135);

    const thirdHandBusy =
      (activelyMousing && rightBusy) ||
      (leftHeld > 0 && rightHeld > 0) ||
      leftHeld + rightHeld >= 2;
    if (thirdHandBusy) return true;

    // 2) Satisfying punctuation flourish: tail slaps Enter / Numpad Enter right after typing a burst!
    if (
      (spec.id === 'enter' || spec.id === 'np_ent') &&
      (this.typingEnergy > 0.24 || (now - prevAnyKeyAt < 450 && this.recentKeyTimes.length >= 2))
    ) {
      return true;
    }
    return false;
  }

  private syncLayoutPositions(): void {
    if (this.keyboardLayout === '108') {
      this.logicalW = 540;
      this.logicalH = 456;
      this.catCenterX = 278;
      this.catTopY = 66;
      this.catHeight = 242;
      this.catBaseY = 308;
      this.kbCenterX = 290;
      this.kbCenterY = 356;
      this.kbWidth = 398;
      this.kbHeight = 96;
      this.kbTiltRad = (2.4 * Math.PI) / 180;
      this.mouseBaseX = 48;
      this.mouseBaseY = 340;
    } else {
      this.logicalW = 420;
      this.logicalH = 440;
      this.catHeight = 254;
      this.catCenterX = 207;
      this.catTopY = 90;
      this.catBaseY = 344;
      this.kbCenterX = 232;
      this.kbCenterY = 378;
      this.kbWidth = 300;
      this.kbHeight = 74;
      this.kbTiltRad = (3.4 * Math.PI) / 180;
      this.mouseBaseX = 54;
      this.mouseBaseY = 386;
    }
  }

  public setCatAppearance(breedId: string): void {
    const skin = gifCat(breedId);
    if (this.customSkin.id === skin.id) return;
    this.customSkin = resolveCustomSkin(skin);
    this.idleAct = null;
    this.styledIdleIndex = 0;
    this.restReminderShown = false;
    this.calicoBreakStartedAt = this.calicoBlockTapAt = -Infinity;
    this.calicoBlockPaw = this.calicoWink = this.calicoWorkSeconds = this.calicoSprawl = 0;
    this.proneAmount = this.sleepRest = 0;
    this.sweatAt = this.saveNodAt = -Infinity;
    this.shortcutCue = null;
    this.saveNod = 0;
    this.backspaceTimes.length = 0;
    this.yawnStartedAt = -Infinity;
    this.dialogue = null;
    this.styledYawn = this.yawnPitch = this.styledLick = this.styledStretch = this.styledBlink = 0;
    this.styledTurn = 0;
    this.turnSpring.set(0);
    this.tailLag.set(0);
    for (const ear of this.earSprings) ear.set(0);
    this.syncLayoutPositions();
    this.wakeRendering();
  }

  public setHeadphones(active: boolean): void {
    const next = Boolean(active);
    if (next !== this.headphonesOn) {
      this.headphonesOn = next;
      if (next) {
        this.headsetSpring.v += 2.2;
      }
      this.wakeRendering();
    }
  }

  public setKeyboardConfig(layout: KeyboardLayoutId, orientation: KeyboardOrientation): void {
    const nextLayout: KeyboardLayoutId = layout === '108' ? '108' : '65';
    const nextOrientation: KeyboardOrientation = orientation === 'viewer' ? 'viewer' : 'cat';
    const layoutChanged = this.keyboardLayout !== nextLayout;
    const orientationChanged = this.keyboardOrientation !== nextOrientation;
    this.keyboardLayout = nextLayout;
    this.keyboardOrientation = nextOrientation;

    this.syncLayoutPositions();

    if (layoutChanged) {
      this.releaseKeys();
      this.leftPaw.pos = { x: this.catCenterX - 18, y: this.catBaseY };
      this.leftPaw.target = { x: this.catCenterX - 18, y: this.catBaseY };
      this.rightPaw.pos = { x: this.catCenterX + 18, y: this.catBaseY };
      this.rightPaw.target = { x: this.catCenterX + 18, y: this.catBaseY };
    } else if (orientationChanged) this.releaseKeys();
    this.wakeRendering();
  }

  // Dynamic logical proportions (65% compact = 420x440; 108-key full-size = 540x456)
  private logicalW = 420;
  private logicalH = 440;
  private catCenterX = 196;
  private catTopY = 82;
  private catBaseY = 308;
  private catHeight = 226;

  // Mechanical keyboard deck below the sitting cat
  private kbCenterX = 214;
  private kbCenterY = 353;
  private kbWidth = 266;
  private kbHeight = 74;
  private kbTiltRad = (3.4 * Math.PI) / 180;

  // True-scale white oval mouse to the left of keyboard
  private mouseBaseX = 54;
  private mouseBaseY = 332;
  private coffeePushStartedAt: number | null = null;
  private mouseClickTimes: number[] = [];
  private mouseOffsetX = 0;
  private mouseOffsetY = 0;
  private mouseTargetOffsetX = 0;
  private mouseTargetOffsetY = 0;
  private mouseLeftDown = false;
  private mouseRightDown = false;
  private mouseMiddleDown = false;
  private mouseDownAt: Record<'left' | 'right' | 'middle', number> = {
    left: 0,
    right: 0,
    middle: 0,
  };
  private mouseLeftPress = 0;
  private mouseRightPress = 0;
  private mouseMiddlePress = 0;
  private lastMouseClickAt = -10000;
  private mouseScrollFlash = 0;
  private lastMouseMoveAt = -10000;
  private lastMouseNY = 0.5;
  private lastCursorEyeAt = -10000;
  private mouseBadges: Array<{
    id: number;
    label: string;
    color: string;
    x: number;
    y: number;
    createdAt: number;
    lifetime: number;
  }> = [];

  // Cursor & 100% live eye tracking + 2.5D head turn
  private cursorRelX = 0.5;
  private cursorRelY = 0.5;
  private cursorOverCat = false;
  private eyeLookX = 0;
  private eyeLookY = 0;
  private faceTurnX = 0;

  // Staggered 240Hz spring hierarchy: eyes fastest (9.5Hz near-critically damped -> liquid silky!) -> ears (5.2Hz) -> head (2.6Hz) -> spine (1.9Hz)
  private eyeXSpring = new Spring(0, 9.5, 0.96);
  private eyeYSpring = new Spring(0, 9.5, 0.96);
  private earPerkSpring = new Spring(0, 5.2, 0.36);
  private headTiltSpring = new Spring(0, 2.6, 0.62);
  private faceTurnSpring = new Spring(0, 2.9, 0.74);
  private spineLeanSpring = new Spring(0, 1.9, 0.72);
  private hunchSpring = new Spring(0, 2.0, 0.68);
  private squashSpring = new Spring(0, 2.6, 0.54);
  private curiousSpring = new Spring(0, 3.8, 0.72);
  private crossSpring = new Spring(0, 1.9, 0.86);
  private deskHopSpring = new Spring(0, 9.2, 0.34);
  private headsetSpring = new Spring(0, 5.4, 0.70);
  private headphonesOn = false;

  // Alive cat emotional state machine: curious (laser-pointer eyes), sleepy loaf (Zzz), idle fidgets, cross (airplane ears + tail desk-thump!)
  private lastInputAt = performance.now();
  private asleep = false;
  private sleepAmount = 0;
  private sleepBlink = 0;
  private sleepRest = 0;
  private proneAmount = 0;
  private sleepPoseSpring = new Spring(0, 0.85, 1);
  private breathPhase = 0;
  private restReminderShown = false;
  private calicoBreakStartedAt = -Infinity;
  private calicoBlockTapAt = -Infinity;
  private calicoBlockPaw = 0;
  private calicoWink = 0;
  private calicoWorkSeconds = 0;
  private calicoSprawl = 0;
  private backspaceTimes: number[] = [];
  private sweatAt = -Infinity;
  private saveNodAt = -Infinity;
  private saveNod = 0;
  private shortcutCue: { kind: 'save' | 'copy' | 'paste'; at: number } | null = null;
  private ragdollLastTap = -1;
  private focusEndsAt: number | null = null;
  private focusComplete = false;
  private costumeIndex = 0;
  private wakeAt = -10000;
  private nextZAt = 0;
  private pointerSamples: Array<{ t: number; dist: number }> = [];
  private lastPointerSampleX: number | null = null;
  private lastPointerSampleY: number | null = null;
  private lastPointerSampleAt = -10000;
  private curiousUntil = -10000;
  private curiousAmount = 0;
  private annoy = 0;
  private lastPokeAt = -10000;
  private isCross = false;
  private crossSince = -10000;
  private crossAmount = 0;
  private crossHuffDir: -1 | 1 = -1;
  private thumpPhase = 0;
  private thumpLift = 0;
  private thumpLash = 0;
  private lastSlamAt = -10000;
  private deskHopY = 0;
  private idleAct: IdleFidget | null = null;
  private nextIdleActAt = performance.now() + 4500;
  private styledIdleIndex = 0;
  private yawnStartedAt = -Infinity;
  private turnSpring = new Spring(0, 2.25, 0.82);
  private tailLag = new Spring(0, 1.68, 0.76);
  private earSprings = [new Spring(0, 5, 0.52), new Spring(0, 4.5, 0.55)] as const;
  private styledTurn = 0;
  private styledLick = 0;
  private styledStretch = 0;
  private styledYawn = 0;
  private yawnPitch = 0;
  private styledBlink = 0;
  private wasCurious = false;
  private dialogue: { text: string; start: number; duration: number; playMeow?: boolean } | null = null;
  private nextAttentionAt = 0;
  private fxParticles: CatFxParticle[] = [];

  // Spine-shear deformation state (exact measured flexible cat spine + playful typing body/head sway!)
  private spineLean = 0;    // -1 (mouse lean: head shifts -46px left while hips stay anchored!) .. +1
  private headTilt = 0;
  private typingHunch = 0;  // 0..1 lowers head & rounds posture slightly when typing
  private typingSway = 0;   // -1..+1 lively left-right torso & head sway while typing!
  private typingSwayVel = 0;
  private typingGroovePhase = 0;
  private lastKeyBias = 0;
  private strikeRock = 0;
  private strikeRockVel = 0;
  private bodyBob = 0;
  private kbBounce = 0;

  // Blinking, petting, ear micro-twitch, typing rhythm
  private nextBlinkAt = 2.8;
  private blinkProgress = 0;
  private isBlinking = false;

  private lastPetCursorX: number | null = null;
  private lastPetCursorY: number | null = null;
  private petAnchorX: number | null = null;
  private petAnchorY: number | null = null;
  private petStrokeDirX = 0;
  private petStrokeDirY = 0;
  private petStrokeTravel = 0;
  private petReverseTravel = 0;
  private petStrokeCount = 0;
  private lastPetMoveAt = -10000;
  private petEnergy = 0;
  private squintAmount = 0;
  private earTwitchLeft = 0;
  private earTwitchRight = 0;
  private recentKeyTimes: number[] = [];
  private typingEnergy = 0;
  private lastAnyKeyAt = -10000;

  // Paws & continuous held-key tracking (Fixes #3)
  private leftPaw: PawState;
  private rightPaw: PawState;
  private lastSpacePaw: 'left' | 'right' = 'left';
  private heldKeys = new Map<
    number,
    { side: 'left' | 'right'; x: number; y: number; at: number }
  >();
  private pressedInputs = new Map<number, { specId: string; expiresAt: number }>();

  // Keys & bubbles
  private keyAnims = new Map<string, KeyAnim>();
  private bubbles: KeyBubble[] = [];
  private nextBubbleId = 1;

  constructor(canvas: HTMLCanvasElement, options?: { embedded?: boolean }) {
    this.canvas = canvas;
    this.embedded = Boolean(options?.embedded);
    const ctx = canvas.getContext('2d', { alpha: true, desynchronized: true });
    if (!ctx) throw new Error('Could not initialize 2D canvas context');
    this.ctx = ctx;
    this.syncLayoutPositions();

    for (const k of KEYBOARD_KEYS_65) {
      this.keyAnims.set(k.id, { pressed: false, pressAmount: 0, lastHitAt: -10000 });
    }
    for (const k of KEYBOARD_KEYS_108) {
      if (!this.keyAnims.has(k.id)) {
        this.keyAnims.set(k.id, { pressed: false, pressAmount: 0, lastHitAt: -10000 });
      }
    }

    this.leftPaw = {
      side: 'left',
      shoulderNormY: 0.65,
      shoulderHalfX: -43,
      pos: { x: this.catCenterX - 18, y: this.catBaseY },
      vel: { x: 0, y: 0 },
      target: { x: this.catCenterX - 18, y: this.catBaseY },
      mode: 'idle',
      idleWeight: 1,
      curlWeight: 0,
      pokeTime: 1,
      impactSquash: 0,
      lastActiveAt: -10000,
      smears: [],
    };

    this.rightPaw = {
      side: 'right',
      shoulderNormY: 0.65,
      shoulderHalfX: 43,
      pos: { x: this.catCenterX + 18, y: this.catBaseY },
      vel: { x: 0, y: 0 },
      target: { x: this.catCenterX + 18, y: this.catBaseY },
      mode: 'idle',
      idleWeight: 1,
      curlWeight: 0,
      pokeTime: 1,
      impactSquash: 0,
      lastActiveAt: -10000,
      smears: [],
    };

    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  public resize(): void {
    const dpr = Math.min(1.5, Math.max(window.devicePixelRatio || 1, 1));
    const cssW = Math.max(1, this.embedded ? (this.canvas.clientWidth || 420) : window.innerWidth);
    const cssH = Math.max(1, this.embedded ? (this.canvas.clientHeight || 440) : window.innerHeight);
    const width = Math.round(cssW * dpr);
    const height = Math.round(cssH * dpr);
    if (this.canvas.width === width && this.canvas.height === height) return;
    this.canvas.width = width;
    this.canvas.height = height;
    this.wakeRendering();
  }

  public start(): void {
    if (this.rafId !== null || this.idleFrameTimer !== null) return;
    this.lastTime = this.lastActivityAt = performance.now();
    this.isIdlePacing = false;
    this.rafId = requestAnimationFrame(this.renderFrame);
  }

  public stop(): void {
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    if (this.idleFrameTimer !== null) window.clearTimeout(this.idleFrameTimer);
    this.rafId = null;
    this.idleFrameTimer = null;
    this.isIdlePacing = false;
    this.coffeePushStartedAt = null;
    this.releaseKeys();
  }

  public setGameActive(active: boolean): void {
    this.gameActive = Boolean(active);
  }

  private readonly renderFrame = (now: number): void => {
    const frameId = this.rafId;
    const workStart = performance.now();

    const elapsed = Math.max(0.001, (now - this.lastTime) / 1000);
    const dt = Math.min(0.05, elapsed);
    this.elapsed += Math.min(0.25, elapsed);
    this.lastTime = now;
    const coffee = this.getCoffeePose(now);
    this.update(dt, now, coffee);
    this.render(now, coffee);
    this.onAfterRender?.();

    if (this.rafId !== frameId) return;
    const active = now - this.lastActivityAt < IDLE_RENDER_AFTER_MS;

    const targetMs = active ? (this.gameActive ? 50 : ACTIVE_FRAME_MS)
      : this.sleepAmount > 0.95 ? SLEEP_FRAME_MS : IDLE_FRAME_MS;
    const sleepMs = Math.max(1, targetMs - (performance.now() - workStart) - 8);

    // Sleep between frames instead of requesting rAF callbacks on every refresh.
    this.rafId = null;
    this.isIdlePacing = !active;
    this.idleFrameTimer = window.setTimeout(() => {
      this.idleFrameTimer = null;
      this.isIdlePacing = false;
      this.rafId = requestAnimationFrame(this.renderFrame);
    }, sleepMs);
  };

  private wakeRendering(now = performance.now()): void {
    this.lastActivityAt = now;
    if (this.idleFrameTimer === null || !this.isIdlePacing) return;
    window.clearTimeout(this.idleFrameTimer);
    this.idleFrameTimer = null;
    this.isIdlePacing = false;
    this.rafId = requestAnimationFrame(this.renderFrame);
  }

  private pokeAnnoy(amount: number, now: number): void {
    if (this.privacyMode) return;
    this.annoy = Math.max(0, Math.min(1, this.annoy + amount));
    this.lastPokeAt = now;
  }

  private isCalicoBreak(now: number): boolean {
    return now >= this.calicoBreakStartedAt && now - this.calicoBreakStartedAt < CALICO_BREAK_MS;
  }

  private startCalicoBreak(now: number): void {
    this.calicoBreakStartedAt = now;
    this.calicoWorkSeconds = 0;
    this.restReminderShown = true;
    this.idleAct = null;
    this.isCross = false;
    this.annoy = 0;
    this.curiousUntil = -Infinity;
    this.yawnStartedAt = -Infinity;
    this.dialogue = { text: '该休息一下啦', start: now, duration: 3200 };
    this.bubbles.length = 0;
    this.wakeRendering(now);
  }

  private wakeCat(now = performance.now()): void {
    this.wakeRendering(now);
    if (this.asleep) {
      this.wakeAt = now;
      this.dialogue = null;
      if (!this.privacyMode) this.yawnStartedAt = now + 260;
    }
    if (this.dialogue?.text === '休息一下啦' && !this.isCalicoBreak(now)) this.dialogue = null;
    this.asleep = false;
    if (!this.isCalicoBreak(now)) this.restReminderShown = false;
    this.lastInputAt = now;
    this.idleAct = null;
    this.nextIdleActAt = now + 4200 + Math.random() * 4200;
  }

  private recordPointerSpeed(nx: number, ny: number, now: number): void {
    if (this.privacyMode) return;
    const gapMs = now - this.lastPointerSampleAt;
    if (
      this.lastPointerSampleX !== null &&
      this.lastPointerSampleY !== null &&
      gapMs > 0 &&
      gapMs <= 140
    ) {
      const dist = Math.hypot(nx - this.lastPointerSampleX, ny - this.lastPointerSampleY);
      if (dist > 0.0015 && dist < 0.45) {
        this.pointerSamples.push({ t: now, dist });
      }
    }
    this.lastPointerSampleX = nx;
    this.lastPointerSampleY = ny;
    this.lastPointerSampleAt = now;
  }

  /** Dedicated pointer-speed feed (e.g., full-window CSS-pixel/1440 space on web preview) for laser-pointer Curious mode. */
  public onPointerSpeedSample(sx: number, sy: number): void {
    const now = performance.now();
    this.recordPointerSpeed(sx, sy, now);
  }

  /** Interactive demo trigger: immediately shows laser-pointer curious big round pupils & perked ears! */
  public triggerCuriousDemo(durationMs = 3500): void {
    const now = performance.now();
    this.wakeCat(now);
    this.isCross = false;
    this.annoy = 0;
    this.curiousUntil = now + durationMs;
    this.curiousSpring.kick(2.4);
    this.earPerkSpring.kick(2.2);
  }

  /** Interactive demo trigger: immediately shows airplane ears + 3-beat grumpy tail desk-thump! */
  public triggerCrossDemo(): void {
    const now = performance.now();
    this.wakeCat(now);
    this.curiousUntil = -10000;
    this.annoy = 0.95;
    this.lastPokeAt = now;
    this.isCross = true;
    this.crossSince = now;
    this.crossHuffDir = this.cursorRelX >= 0.5 ? -1 : 1;
    this.thumpPhase = 0;
  }

  /** Interactive demo trigger: immediately curls into sleepy loaf with floating Zzz! */
  public triggerSleepDemo(): void {
    const now = performance.now();
    this.wakeRendering(now);
    this.isCross = false;
    this.annoy = 0;
    this.curiousUntil = -10000;
    this.idleAct = null;
    this.asleep = true;
    this.lastInputAt = now - 90_000;
    this.nextZAt = now + 400;
  }

  /** TypingCat-style interaction: double-clicking the pet triggers a slow blink. */
  public triggerSlowBlinkDemo(): void {
    const now = performance.now();
    this.wakeCat(now);
    this.isCross = false;
    this.annoy = 0;
    this.curiousUntil = -10000;
    this.idleAct = { kind: 'slowBlink', t0: now, dur: 1450, side: 1 };
    if (this.customSkin.id === 'brown-tabby' && !this.privacyMode) {
      this.costumeIndex = (this.costumeIndex + 1) % HOLIDAY_COSTUMES.length;
    }
    this.nextIdleActAt = now + 3000;
    this.wakeRendering(now);
  }

  // ---- Flexible spine coordinate system (exact match to measured 0.3s -> 2.2s shear!) ----

  private spinePoint(t: number, breath: number): Vec2 {
    // t in [0..1]: 0 = ear tips, 1 = seated base on desk
    const u = Math.max(0, Math.min(1, 1 - t)); // 0 at hips, 1 at head
    const shearCurve = u * u * (3 - 2 * u); // smoothstep from hips up to head!
    // Measured mouse-lean shift (-46px at head) + lively typing left-right body/head sway (+-25px)!
    const leanAmp = this.keyboardLayout === '108' ? 76 : 46;
    const leanX = (this.spineLean * leanAmp + this.typingSway * 25 + this.strikeRock * 10) * shearCurve;
    const swayDipY = Math.abs(this.typingSway) * 4.0 * shearCurve;
    const sleepSinkY = this.sleepAmount * 16.5 * shearCurve;
    const squashDipY = this.squashSpring.x * 6.5 * shearCurve;
    const hunchY = (this.typingHunch * 13 + this.bodyBob * 3.2 + breath) * shearCurve + swayDipY + sleepSinkY + squashDipY;
    // Slight forward drop when leaning deeply to the mouse
    const leanDropY = Math.abs(this.spineLean) * 6 * shearCurve;
    return {
      x: this.catCenterX + leanX,
      y: this.catTopY + t * this.catHeight + hunchY + leanDropY,
    };
  }

  private getLiveShoulder(paw: PawState, breath: number): Vec2 {
    const side = paw.side === 'left' ? -1 : 1;
    return projectPoint(bodyMatrix(this.getStyledPose(breath)), side * 23, 119);
  }

  private getStyledPose(breath: number): StyledCatPose {
    const autoBlink = this.isBlinking ? Math.sin(this.blinkProgress * Math.PI * 0.5) : 0;
    const chest = this.spinePoint(0.50, breath);
    chest.y += this.saveNod * 13;
    const seatedSleep = this.customSkin.id === 'blue-gray';
    const rest = seatedSleep ? 0 : this.sleepRest;
    return {
      base: this.spinePoint(1, breath),
      chest,
      scaleY: this.catHeight / 181 * (1 - this.saveNod * 0.045),
      turn: this.styledTurn,
      tilt: this.headTilt * 0.80,
      ears: [this.earSprings[0].x, this.earSprings[1].x],
      gazeX: this.eyeLookX,
      gazeY: this.eyeLookY,
      close: Math.max(autoBlink, this.styledBlink, this.privacyClose, this.sleepBlink,
        this.squintAmount * 0.96, this.styledLick * 0.86),
      curious: Math.min(1, this.curiousAmount),
      pupilDilation: 0.5 * (1 - smoothstep(0.04, 0.45, this.typingEnergy)),
      happy: Math.max(this.squintAmount, this.styledLick * 0.6, this.calicoWink * 0.64,
        this.idleAct?.kind === 'selfType' ? this.styledBlink : 0),
      angry: this.crossAmount,
      yawn: this.styledYawn,
      yawnPitch: this.yawnPitch,
      lick: this.styledLick * (0.45 + 0.55 * Math.sin(this.elapsed * 20) ** 2),
      stretch: this.styledStretch,
      sleep: seatedSleep ? 0 : this.sleepAmount,
      rest,
      sprawl: Math.max(this.calicoSprawl, this.proneAmount),
      wink: this.calicoWink,
      sleepAnchor: this.getSleepContact(-5 * rest, 4 * rest),
      breath,
    };
  }

  private getSleepContact(dx = 0, dy = 0): Vec2 {
    const x = -this.kbWidth * 0.12 + dx;
    const y = -this.kbHeight * 0.19 + dy;
    const cos = Math.cos(this.kbTiltRad);
    const sin = Math.sin(this.kbTiltRad);
    return {
      x: this.kbCenterX + x * cos - y * sin,
      y: this.kbCenterY + this.kbBounce * 1.1 + this.deskHopY + x * sin + y * cos,
    };
  }

  private getLiveCurledPawPos(paw: PawState, breath: number): Vec2 {
    // Bent forearm elbow -> cute curled paw sitting near lower belly (matches 8.3s / 10.6s!)
    const sp = this.spinePoint(0.84, breath);
    const bob = Math.sin(this.elapsed * 12 + (paw.side === 'left' ? 0 : Math.PI)) * (1.5 + this.typingEnergy * 2.0);
    const xOff = paw.side === 'left' ? -24 : 24;
    return {
      x: sp.x + xOff,
      y: sp.y + bob,
    };
  }

  private getRagdollTap(now: number) {
    const act = this.idleAct;
    if (act?.kind !== 'selfType') return null;
    const elapsed = now - act.t0 - 450;
    const index = Math.floor(elapsed / 350);
    const id = RAGDOLL_TAPS[index];
    const key = id && getKeyboardLayout(this.keyboardLayout).keys.find(key => key.id === id);
    if (!key) return null;
    const age = elapsed - index * 350;
    const lift = smoothstep(0, 64, age) * (1 - smoothstep(100, 265, age));
    return { index, age, key, lift, point: this.getKeyWorldCenter(key) };
  }

  // ---- Input event handlers ----

  public onKeyDown(vk: number, repeat: boolean, scan = vk): void {
    if (this.privacyMode) {
      if (!repeat) this.onPrivacyTyping();
      return;
    }
    const now = performance.now();
    const spec = resolveKeyByVk(vk, this.keyboardLayout);
    if (!spec) return;
    this.wakeCat(now);

    const prior = this.pressedInputs.get(scan);
    const samePress = prior?.specId === spec.id && now < prior.expiresAt;
    if (prior && !(repeat && samePress)) this.releaseKey(scan, now);
    const modifier = (vk >= 0xa0 && vk <= 0xa5) || [0x10, 0x11, 0x12, 0x5b, 0x5c].includes(vk);
    this.pressedInputs.set(scan, { specId: spec.id, expiresAt: now + (modifier ? MODIFIER_HOLD_LIMIT_MS : KEY_REPEAT_GRACE_MS) });

    const anim = this.keyAnims.get(spec.id);
    if (anim) {
      anim.pressed = true;
      anim.pressAmount = 1;
      anim.lastHitAt = now;
    }

    if (repeat && samePress) {
      this.lastAnyKeyAt = now;
      const held = this.heldKeys.get(scan);
      if (held) held.at = now;
      return;
    }

    const prevAnyKeyAt = this.lastAnyKeyAt;
    this.lastAnyKeyAt = now;
    if (this.isCalicoBreak(now)) {
      if (now - this.calicoBreakStartedAt > 350 && now - this.calicoBlockTapAt > 220) {
        this.calicoBlockTapAt = now;
      }
      const keyPoint = this.getKeyWorldCenter(spec);
      if (this.showKeyBubbles) {
        const label = formatBubbleForVk(vk, spec);
        if (label) this.spawnBubble(label, spec.id === 'space', keyPoint.x, now, true);
      }
      return;
    }
    const breed = this.customSkin.id;
    const heavyEnter = breed === 'cow' && (spec.id === 'enter' || spec.id === 'np_ent');
    if (breed === 'orange' && spec.id === 'bs') {
      this.backspaceTimes = this.backspaceTimes.filter(at => now - at < 850);
      this.backspaceTimes.push(now);
      if (this.backspaceTimes.length >= 3) this.sweatAt = now;
    }
    if (breed === 'blue-gray' && (spec.id === 's' || spec.id === 'c' || spec.id === 'v') &&
      [...this.pressedInputs.values()].some(press => /^(l|r)(ctrl|win)$/.test(press.specId))) {
      const kind = spec.id === 's' ? 'save' : spec.id === 'c' ? 'copy' : 'paste';
      this.shortcutCue = { kind, at: now };
      if (kind === 'save') this.saveNodAt = now;
    }
    this.recentKeyTimes.push(now);
    if (this.recentKeyTimes.length > 26) this.recentKeyTimes.shift();

    // Key mashing (4+ keys within 180ms) irritates the cat slightly!
    let burstCount = 0;
    for (let i = this.recentKeyTimes.length - 1; i >= 0; i--) {
      if (now - this.recentKeyTimes[i] <= 180) burstCount++;
      else break;
    }
    if (burstCount >= 4) {
      this.pokeAnnoy(0.32, now);
    }

    this.bodyBob = Math.min(1.15, this.bodyBob + 0.65);
    this.kbBounce = Math.min(1, this.kbBounce + 0.45);
    this.squashSpring.kick(1.85);
    if (heavyEnter) {
      this.deskHopSpring.kick(-44);
      this.squashSpring.kick(2.2);
      this.spawnDeskImpact(this.getKeyWorldCenter(spec), now, 14);
    }

    const activelyMousing =
      this.mouseLeftDown || this.mouseRightDown || now - this.lastMouseMoveAt < 320;
    const rawKeyPt = this.getKeyWorldCenter(spec);
    const useTail = !heavyEnter && this.shouldUseTailForKey(spec, rawKeyPt, activelyMousing, prevAnyKeyAt, now);

    if (Math.random() < 0.16) {
      if (Math.random() < 0.5) this.earTwitchLeft = 1;
      else this.earTwitchRight = 1;
    }

    const layout = getKeyboardLayout(this.keyboardLayout);
    const isCatFacing = this.keyboardOrientation === 'cat';
    const keyColCenter = spec.uStart + spec.uWidth * 0.5;
    const screenKeyCol = isCatFacing ? layout.totalUnits - keyColCenter : keyColCenter;
    const midCol = layout.totalUnits * 0.5;
    const keyBias = Math.max(-1, Math.min(1, (screenKeyCol - midCol) / (layout.totalUnits * 0.34)));
    this.lastKeyBias = keyBias;
    this.typingGroovePhase += 1.22;

    let targetPoint = rawKeyPt;
    let chosen: PawState;

    if (useTail) {
      const clampedTailPt = this.getTailTargetPoint(spec);
      if (!this.catTail.active && this.catTail.reach < 0.08) {
        const hipRight = this.spinePoint(0.84, 0);
        this.catTail.tipX = hipRight.x + 126;
        this.catTail.tipY = hipRight.y - 37;
      }
      this.catTail.active = true;
      this.catTail.heldVks.add(scan);
      this.catTail.targetX = clampedTailPt.x;
      this.catTail.targetY = clampedTailPt.y;
      this.catTail.tapAt = now;
      this.catTail.impactSquash = 1.0;

      // Subtle playful hip shift & rock as the tail pats the chosen key!
      const tailSideSign = clampedTailPt.x >= this.catCenterX ? 1 : -1;
      this.strikeRockVel += tailSideSign * (0.95 + this.typingEnergy * 0.65);
      this.squashSpring.kick(0.95);
      this.headTiltSpring.kick(tailSideSign * 0.32);
      if (!activelyMousing) {
        this.typingSwayVel +=
          (keyBias * 1.15 + Math.cos(this.typingGroovePhase) * 0.75) *
          (0.85 + this.typingEnergy * 0.35);
      }

      if (this.showKeyBubbles) {
        const label = formatBubbleForVk(vk, spec);
        if (label) {
          this.spawnBubble(label, spec.id === 'space', clampedTailPt.x, now);
        }
      }
      return;
    }

    const splitCol =
      this.keyboardLayout === '108'
        ? isCatFacing
          ? 12.2
          : 8.4
        : 7.5;

    if (spec.id === 'space') {
      if (activelyMousing) {
        chosen = this.rightPaw;
      } else {
        this.lastSpacePaw = this.lastSpacePaw === 'left' ? 'right' : 'left';
        chosen = this.lastSpacePaw === 'left' ? this.leftPaw : this.rightPaw;
      }
      const spaceU = isCatFacing
        ? chosen.side === 'left'
          ? spec.uStart + spec.uWidth * 0.68
          : spec.uStart + spec.uWidth * 0.32
        : chosen.side === 'left'
          ? spec.uStart + spec.uWidth * 0.32
          : spec.uStart + spec.uWidth * 0.68;
      const rY = spec.rowY ?? spec.row;
      targetPoint = this.projectKeyboardPoint(spaceU, rY + 0.50);
    } else if (activelyMousing) {
      chosen = this.rightPaw;
    } else if (screenKeyCol < splitCol) {
      chosen = this.leftPaw;
    } else {
      chosen = this.rightPaw;
    }

    const sideSign = chosen.side === 'left' ? -1 : 1;
    this.strikeRockVel += sideSign * (1.75 + this.typingEnergy * 1.25);
    this.headTiltSpring.kick(sideSign * 0.42);
    if (!activelyMousing) {
      // Lively groove impulse: rocks head & upper body back and forth as the cat types!
      this.typingSwayVel += (keyBias * 2.1 + Math.cos(this.typingGroovePhase) * 1.65) * (0.9 + this.typingEnergy * 0.45);
    }

    const prevShoulder = this.getLiveShoulder(chosen, 0);
    if (chosen.mode === 'poke' && Math.hypot(targetPoint.x - chosen.pos.x, targetPoint.y - chosen.pos.y) > 22) {
      chosen.smears.push({
        sx: prevShoulder.x,
        sy: prevShoulder.y,
        px: chosen.pos.x,
        py: chosen.pos.y,
        alpha: 0.28,
      });
      if (chosen.smears.length > 3) chosen.smears.shift();
    }

    if (chosen.mode === 'curled' || chosen.mode === 'idle') {
      const startPt = this.getLiveCurledPawPos(chosen, 0);
      chosen.pos = { x: startPt.x, y: startPt.y };
      chosen.vel = { x: 0, y: 0 };
    }
    const clampedTarget = this.clampToKeyboardSurface(targetPoint);
    chosen.mode = 'poke';
    chosen.target = clampedTarget;
    chosen.pokeTime = 0;
    chosen.impactSquash = heavyEnter ? 1.4 : 0.85;
    chosen.lastActiveAt = now;
    this.heldKeys.set(scan, {
      side: chosen.side,
      x: clampedTarget.x,
      y: clampedTarget.y,
      at: now,
    });

    const other = chosen.side === 'left' ? this.rightPaw : this.leftPaw;
    if (other.mode === 'idle' && !activelyMousing) {
      other.mode = 'curled';
      other.lastActiveAt = now;
    }

    if (this.showKeyBubbles) {
      const label = formatBubbleForVk(vk, spec);
      if (label) {
        this.spawnBubble(label, spec.id === 'space', targetPoint.x, now);
      }
    }
  }

  public onKeyUp(vk: number, scan = vk): void {
    const now = performance.now();
    this.releaseKey(scan, now);
    this.wakeRendering(now);
  }

  private releaseKey(scan: number, now: number): void {
    const press = this.pressedInputs.get(scan);
    if (!press) return;
    this.pressedInputs.delete(scan);
    this.heldKeys.delete(scan);
    if (this.catTail.heldVks.delete(scan)) {
      const remaining = [...this.catTail.heldVks].at(-1);
      if (remaining === undefined) {
        this.catTail.releaseAt = now;
      } else {
        const specId = this.pressedInputs.get(remaining)?.specId;
        const spec = getKeyboardLayout(this.keyboardLayout).keys.find(key => key.id === specId);
        if (spec) {
          const target = this.getTailTargetPoint(spec);
          this.catTail.targetX = target.x;
          this.catTail.targetY = target.y;
        }
      }
    }
    if ([...this.pressedInputs.values()].some(held => held.specId === press.specId)) return;
    const animated = this.keyAnims.get(press.specId);
    if (animated) animated.pressed = false;
  }

  public releaseKeys(): void {
    this.pressedInputs.clear();
    this.heldKeys.clear();
    this.catTail.heldVks.clear();
    this.catTail.active = false;
    this.catTail.releaseAt = performance.now();
    this.bubbles.length = 0;
    this.recentKeyTimes.length = 0;
    this.lastAnyKeyAt = -Infinity;
    for (const animated of this.keyAnims.values()) {
      animated.pressed = false;
      animated.pressAmount = 0;
    }
    this.wakeRendering();
  }

  public onGlobalMouseMove(nx: number, ny: number): void {
    const now = performance.now();
    const moveDelta = Math.hypot(nx - this.lastMouseNX, ny - this.lastMouseNY);

    // Ignore 0px synthetic repeats & tiny optical-sensor micro-jitter (~3-4px; ~7-8px when napping)
    // so the sleep countdown is never silently reset and a desk bump never wakes a sleeping cat!
    const jitterThreshold = this.asleep || this.sleepAmount > 0.35 ? 0.006 : 0.0028;
    if (moveDelta < jitterThreshold) {
      return;
    }

    this.lastMouseNX = nx;
    this.lastMouseNY = ny;

    // Ignore micro-jitter while actively typing so a tiny desk bump never hijacks the typing paw
    const typingNow = now - this.lastAnyKeyAt < 500 || this.heldKeys.size > 0;
    if (typingNow && moveDelta < 0.015) {
      return;
    }

    this.wakeCat(now);
    // On desktop, onGlobalMouseMove carries true full-screen 0..1 coords; on embedded web, window pointermove feeds onPointerSpeedSample directly
    if (!this.embedded) {
      this.recordPointerSpeed(nx, ny, now);
    }
    this.mouseTargetOffsetX = (nx - 0.5) * 20;
    this.mouseTargetOffsetY = (ny - 0.5) * 18;
    this.lastMouseMoveAt = now;

    if (!this.isCalicoBreak(now)) {
      this.leftPaw.mode = 'mouse';
      this.leftPaw.lastActiveAt = now;
    }
  }

  private getMouseButtonColors(): { left: string; right: string; middle: string } {
    const primary = this.customSkin.accentColor;
    const scroll = this.customSkin.accentSideColor;

    // Pick a high-contrast complementary color for 右键 so Left vs Right click are unmistakable on every skin
    const isWarmAccent = /^#(f[a-f0-9][89a-c]|ff[789a-c]|e[89a-f][789a])/i.test(primary);
    const rightColor = isWarmAccent ? '#58c7ff' : '#ff7b3b';
    return { left: primary, right: rightColor, middle: scroll };
  }

  private spawnMouseBadge(button: 'left' | 'right' | 'middle', now: number): void {
    if (!this.showKeyBubbles) return;
    const colors = this.getMouseButtonColors();
    const label = button === 'left' ? '左键' : button === 'right' ? '右键' : '滑轮';
    const color = button === 'left' ? colors.left : button === 'right' ? colors.right : colors.middle;
    const mx = this.mouseBaseX + this.mouseOffsetX;
    const my = this.mouseBaseY + this.mouseOffsetY;
    const isCatFacing = this.keyboardOrientation === 'cat';
    const sideShift =
      button === 'left'
        ? isCatFacing
          ? 10
          : -10
        : button === 'right'
          ? isCatFacing
            ? -10
            : 10
          : 0;

    if (this.mouseBadges.length >= 2) {
      this.mouseBadges.shift();
    }
    this.mouseBadges.push({
      id: this.nextBubbleId++,
      label,
      color,
      x: Math.max(24, mx + sideShift),
      y: my - 30,
      createdAt: now,
      lifetime: 560,
    });
  }

  public onMouseDown(button: string): void {
    const now = performance.now();
    this.wakeCat(now);
    this.squashSpring.kick(1.2);
    if (button === 'left') {
      this.mouseLeftDown = true;
      this.mouseDownAt.left = now;
      this.mouseLeftPress = 1;
      this.spawnMouseBadge('left', now);
    } else if (button === 'right') {
      this.mouseRightDown = true;
      this.mouseDownAt.right = now;
      this.mouseRightPress = 1;
      this.spawnMouseBadge('right', now);
    } else if (button === 'middle') {
      this.mouseMiddleDown = true;
      this.mouseDownAt.middle = now;
      this.mouseMiddlePress = 1;
      this.spawnMouseBadge('middle', now);
    }

    this.lastMouseMoveAt = now;
    this.lastMouseClickAt = now;
    this.mouseClickTimes.push(now);
    this.mouseClickTimes = this.mouseClickTimes.filter((at) => now - at < 650);
    // Fast repeated clicking earns the same very visible grumpy response as
    // frantic typing, rather than being treated as ordinary mouse movement.
    if (this.mouseClickTimes.length >= 5) this.pokeAnnoy(0.28, now);
    this.leftPaw.mode = 'mouse';
    this.leftPaw.impactSquash = 0.72;
    this.leftPaw.lastActiveAt = now;
  }

  public onMouseUp(button: string): void {
    this.wakeRendering();
    if (button === 'left') {
      this.mouseLeftDown = false;
      this.mouseDownAt.left = 0;
    } else if (button === 'right') {
      this.mouseRightDown = false;
      this.mouseDownAt.right = 0;
    } else if (button === 'middle') {
      this.mouseMiddleDown = false;
      this.mouseDownAt.middle = 0;
    }
  }

  public onMouseWheel(): void {
    const now = performance.now();
    this.wakeCat(now);
    this.mouseScrollFlash = 1;
    this.lastMouseMoveAt = now;
    this.lastMouseClickAt = now;
    this.leftPaw.mode = 'mouse';
    this.leftPaw.lastActiveAt = now;
  }

  /** Pointer coordinates are CSS pixels in the pet window. */
  public onSceneClick(clientX: number, clientY: number): boolean {
    if (this.privacyMode) return false;
    const now = performance.now();

    const rect = this.canvas.getBoundingClientRect();
    const { offsetX, offsetY, uniformScale } = this.getViewportTransform();
    if (!rect.width || !rect.height || !uniformScale) return false;
    const px = (clientX - rect.left) * this.canvas.width / rect.width;
    const py = (clientY - rect.top) * this.canvas.height / rect.height;
    const x = (px - offsetX) / uniformScale;
    const y = (py - offsetY) / uniformScale;
    if (this.customSkin.id === 'silver-tabby') {
      const badge = this.getFocusBadge();
      if (Math.abs(x - badge.x) <= 30 && Math.abs(y - badge.y) <= 12) {
        this.wakeCat(now);
        if (this.focusEndsAt !== null && now < this.focusEndsAt) {
          this.focusEndsAt = null;
          this.dialogue = { text: '计时已取消', start: now, duration: 1500 };
        } else {
          this.focusEndsAt = now + FOCUS_MINUTES * 60_000;
          this.dialogue = { text: '开始专注', start: now, duration: 1500 };
        }
        this.focusComplete = false;
        return true;
      }
    }
    if (this.getCoffeePose(now)) return false;
    const mug = this.getCoffeeMugPosition();
    if (!isCoffeeMugHit(x - mug.x, y - mug.y)) return false;
    this.coffeePushStartedAt = now;
    this.calicoBreakStartedAt = -Infinity;
    this.wakeCat(now);
    return true;
  }

  private getCoffeePose(now: number): CoffeePose | null {
    if (this.coffeePushStartedAt === null || now < this.coffeePushStartedAt) return null;
    const pose = sampleCoffeePush(now - this.coffeePushStartedAt);
    if (pose === null) this.coffeePushStartedAt = null;
    return pose;
  }

  private resetPetStrokes(): void {
    this.lastPetCursorX = null;
    this.lastPetCursorY = null;
    this.petAnchorX = null;
    this.petAnchorY = null;
    this.petStrokeDirX = 0;
    this.petStrokeDirY = 0;
    this.petStrokeTravel = 0;
    this.petReverseTravel = 0;
    this.petStrokeCount = 0;
  }

  public onWindowCursor(relX: number, relY: number, canPet: boolean): boolean {
    const { offsetX, offsetY, uniformScale } = this.getViewportTransform();
    if (uniformScale > 0) {
      relX = (relX * this.canvas.width - offsetX) / (uniformScale * this.logicalW);
      relY = (relY * this.canvas.height - offsetY) / (uniformScale * this.logicalH);
    }
    const x = relX * this.logicalW - this.catCenterX;
    const y = (relY * this.logicalH - this.catTopY) / this.catHeight;
    const overHead = (x / 70) ** 2 + ((y - 0.31) / 0.33) ** 2 < 1;
    const overBody = (x / 58) ** 2 + ((y - 0.73) / 0.27) ** 2 < 1;
    const overCat = canPet && (overHead || overBody);
    const now = performance.now();
    const cursorDelta = Math.hypot(relX - this.cursorRelX, relY - this.cursorRelY);
    if (relX !== this.cursorRelX || relY !== this.cursorRelY || overCat !== this.cursorOverCat) {
      this.wakeRendering(now);
      if (cursorDelta > 0.0015) {
        this.lastCursorEyeAt = now;
      }
    }
    this.cursorRelX = relX;
    this.cursorRelY = relY;
    this.cursorOverCat = overCat;

    if (overCat && !this.privacyMode && !this.mouseLeftDown && !this.mouseRightDown) {
      const now = performance.now();
      const px = relX * this.logicalW;
      const py = relY * this.logicalH;
      if (this.lastPetCursorX !== null && this.lastPetCursorY !== null) {
        const dx = px - this.lastPetCursorX;
        const dy = py - this.lastPetCursorY;
        const dist = Math.hypot(dx, dy);
        if (dist > 1.5 && dist < 80) {
          this.lastPetMoveAt = now;
          const MIN_STROKE_PX = 14;
          const REQUIRED_STROKES = 2;

          if (this.petAnchorX === null || this.petAnchorY === null) {
            this.petAnchorX = this.lastPetCursorX;
            this.petAnchorY = this.lastPetCursorY;
          }

          if (this.petStrokeDirX === 0 && this.petStrokeDirY === 0) {
            const vx = px - this.petAnchorX;
            const vy = py - this.petAnchorY;
            const segLen = Math.hypot(vx, vy);
            if (segLen >= MIN_STROKE_PX) {
              this.petStrokeDirX = vx / segLen;
              this.petStrokeDirY = vy / segLen;
              this.petStrokeTravel = segLen;
              this.petReverseTravel = 0;
            }
          } else {
            const ux = dx / dist;
            const uy = dy / dist;
            const dot = ux * this.petStrokeDirX + uy * this.petStrokeDirY;
            if (dot >= 0.35) {
              // Continuing along the same straight pass across the cat
              this.petStrokeTravel += dist;
              this.petReverseTravel = Math.max(0, this.petReverseTravel - dist * 0.5);
            } else {
              // Reversing or curving (back-and-forth petting / circular rub)
              this.petReverseTravel += dist;
              if (this.petStrokeTravel >= MIN_STROKE_PX && this.petReverseTravel >= MIN_STROKE_PX) {
                this.petStrokeCount += 1;
                this.petStrokeDirX = ux;
                this.petStrokeDirY = uy;
                this.petStrokeTravel = this.petReverseTravel;
                this.petReverseTravel = 0;
                this.petAnchorX = this.lastPetCursorX;
                this.petAnchorY = this.lastPetCursorY;
              }
            }
          }

          // Only unlock petting energy & purring after intentional back-and-forth / circular strokes (Fixes #13)
          if (this.petStrokeCount >= REQUIRED_STROKES) {
            const wasPetting = this.petEnergy >= 0.3;
            this.petEnergy = Math.min(1, this.petEnergy + dist * 0.015);
            if (!wasPetting && this.petEnergy >= 0.3 && !this.isCross && !this.dialogue && now >= this.nextAttentionAt) {
              this.dialogue = { text: '喵～', start: now, duration: 1450, playMeow: true };
              this.nextAttentionAt = now + 6000;
            }
          }
        }
      } else {
        this.petAnchorX = px;
        this.petAnchorY = py;
      }
      this.lastPetCursorX = px;
      this.lastPetCursorY = py;
    } else {
      this.resetPetStrokes();
    }
    return overCat;
  }

  public onClientCursor(clientX: number, clientY: number): boolean {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    const x = (clientX - rect.left) / rect.width;
    const y = (clientY - rect.top) / rect.height;
    return this.onWindowCursor(x, y, x >= 0 && x <= 1 && y >= 0 && y <= 1);
  }

  // ---- Keyboard projection ----

  private projectKeyboardPoint(uCol: number, rowPos: number): Vec2 {
    const layout = getKeyboardLayout(this.keyboardLayout);
    const isCatFacing = this.keyboardOrientation === 'cat';
    const screenU = isCatFacing ? layout.totalUnits - uCol : uCol;
    const screenRow = isCatFacing ? layout.totalRows - rowPos : rowPos;

    const padX = 7;
    const padY = 6;
    const innerW = this.kbWidth - padX * 2;
    const innerH = this.kbHeight - padY * 2;
    const localX = -innerW / 2 + (screenU / layout.totalUnits) * innerW;
    const localY = -innerH / 2 + (screenRow / layout.totalRows) * innerH;

    const depthFactor = 0.94 + (screenRow / layout.totalRows) * 0.09;
    const px = localX * depthFactor;
    const py = localY;

    const cos = Math.cos(this.kbTiltRad);
    const sin = Math.sin(this.kbTiltRad);
    return {
      x: this.kbCenterX + px * cos - py * sin,
      y: this.kbCenterY + px * sin + py * cos,
    };
  }

  private getKeyWorldCenter(spec: KeySpec): Vec2 {
    const layout = getKeyboardLayout(this.keyboardLayout);
    const isCatFacing = this.keyboardOrientation === 'cat';
    const uClamped = Math.max(0.65, Math.min(layout.totalUnits - 0.65, spec.uStart + spec.uWidth * 0.5));
    const rY = spec.rowY ?? spec.row;
    const rSpan = spec.rowSpan ?? 1;
    let rowPos = rY + rSpan * 0.5;
    if (isCatFacing && rY <= 0.1) {
      rowPos = rY + 0.68;
    } else if (!isCatFacing && rY + rSpan >= layout.totalRows - 0.1) {
      rowPos = rY + rSpan - 0.68;
    }
    return this.projectKeyboardPoint(uClamped, rowPos);
  }

  private clampToKeyboardSurface(pt: Vec2): Vec2 {
    // Transform into keyboard-local space and clamp so the plump paw pad NEVER extends past the keyboard bezel!
    const dx = pt.x - this.kbCenterX;
    const dy = pt.y - this.kbCenterY;
    const cos = Math.cos(-this.kbTiltRad);
    const sin = Math.sin(-this.kbTiltRad);
    const lx = dx * cos - dy * sin;
    const ly = dx * sin + dy * cos;

    const maxX = this.kbWidth * 0.5 - 15;
    const minY = -this.kbHeight * 0.5 + 8;
    const maxY = this.kbHeight * 0.5 - 14;
    const cx = Math.max(-maxX, Math.min(maxX, lx));
    const cy = Math.max(minY, Math.min(maxY, ly));

    const rcos = Math.cos(this.kbTiltRad);
    const rsin = Math.sin(this.kbTiltRad);
    return {
      x: this.kbCenterX + cx * rcos - cy * rsin,
      y: this.kbCenterY + cx * rsin + cy * rcos,
    };
  }

  private spawnBubble(label: string, isSpace: boolean, keyX: number, now: number, besideKeyboard = false): void {
    if (this.bubbles.length >= 6) {
      this.bubbles.shift();
    }
    const minX = this.keyboardLayout === '108' ? 145 : 125;
    const maxX = this.logicalW - 105;
    const beside = this.getSleepContact(124, -38);
    const baseX = besideKeyboard ? beside.x : Math.max(minX, Math.min(maxX, keyX * 0.45 + this.kbCenterX * 0.55));
    const staggerY = 258 + ((this.nextBubbleId % 3) - 1) * 10 + (Math.random() - 0.5) * 6;
    this.bubbles.push({
      id: this.nextBubbleId++,
      label,
      isSpace,
      x: baseX,
      targetX: baseX,
      y: besideKeyboard ? beside.y + 13 : 292,
      targetY: besideKeyboard ? beside.y : staggerY,
      rot: ((Math.random() - 0.5) * 4.5 * Math.PI) / 180,
      createdAt: now,
      lifetime: 940,
      besideKeyboard,
    });
    this.layoutBubbles();
  }

  private layoutBubbles(): void {
    const count = this.bubbles.length;
    if (count === 0) return;

    const widths = this.bubbles.map((b) => (b.isSpace ? 40 : Math.max(25, b.label.length * 7.5 + 14)));
    const gap = 3.5;
    const totalW = widths.reduce((a, b) => a + b, 0) + gap * (count - 1);
    const besideKeyboard = this.bubbles.some(bubble => bubble.besideKeyboard);
    const anchor = besideKeyboard ? this.getSleepContact(124, -38).x : this.kbCenterX + 12;
    const leftBound = this.keyboardLayout === '108' ? 140 : 126;
    const rightBound = this.logicalW - (besideKeyboard ? 14 : 82);
    let cursor = Math.max(leftBound, Math.min(rightBound - totalW, anchor - totalW * 0.5));

    for (let i = 0; i < count; i++) {
      const w = widths[i];
      this.bubbles[i].targetX = cursor + w * 0.5;
      cursor += w + gap;
    }
  }

  // ---- Simulation update ----

  private update(dt: number, now: number, coffee: CoffeePose | null): void {
    if (this.focusEndsAt !== null && now >= this.focusEndsAt) {
      this.focusEndsAt = null;
      this.focusComplete = true;
      if (this.customSkin.id === 'silver-tabby' && !this.privacyMode) {
        this.dialogue = { text: '专注时间到啦', start: now, duration: 2500 };
        this.wakeRendering(now);
      }
    }

    // Cross-platform lost-MouseUp safety fallback (Fixes #4 on macOS/Linux/web; Windows also reconciles via GetAsyncKeyState)
    const MOUSE_STUCK_FALLBACK_MS = 10_000;
    const lastMouseActivity = Math.max(this.lastMouseMoveAt, this.lastMouseClickAt);
    if (this.shortcutCue && now - this.shortcutCue.at >= 850) this.shortcutCue = null;
    if (
      this.mouseLeftDown &&
      now - Math.max(lastMouseActivity, this.mouseDownAt.left) > MOUSE_STUCK_FALLBACK_MS
    ) {
      this.mouseLeftDown = false;
      this.mouseDownAt.left = 0;
    }
    if (
      this.mouseRightDown &&
      now - Math.max(lastMouseActivity, this.mouseDownAt.right) > MOUSE_STUCK_FALLBACK_MS
    ) {
      this.mouseRightDown = false;
      this.mouseDownAt.right = 0;
    }
    if (
      this.mouseMiddleDown &&
      now - Math.max(lastMouseActivity, this.mouseDownAt.middle) > MOUSE_STUCK_FALLBACK_MS
    ) {
      this.mouseMiddleDown = false;
      this.mouseDownAt.middle = 0;
    }

    // Repeated key events extend the hold even if a platform drops key-up.
    for (const [scan, press] of this.pressedInputs) {
      if (now >= press.expiresAt) this.releaseKey(scan, now);
    }

    if (this.petStrokeCount > 0 && now - this.lastPetMoveAt > 2200) {
      this.resetPetStrokes();
    }

    const mLerp = 1 - Math.exp(-28 * dt);
    this.mouseOffsetX += (this.mouseTargetOffsetX - this.mouseOffsetX) * mLerp;
    this.mouseOffsetY += (this.mouseTargetOffsetY - this.mouseOffsetY) * mLerp;
    if (!this.mouseLeftDown && this.mouseLeftPress > 0) {
      this.mouseLeftPress = Math.max(0, this.mouseLeftPress - dt * 5.8);
    }
    if (!this.mouseRightDown && this.mouseRightPress > 0) {
      this.mouseRightPress = Math.max(0, this.mouseRightPress - dt * 5.8);
    }
    if (!this.mouseMiddleDown && this.mouseMiddlePress > 0) {
      this.mouseMiddlePress = Math.max(0, this.mouseMiddlePress - dt * 5.8);
    }
    this.mouseScrollFlash = Math.max(0, this.mouseScrollFlash - dt * 4.5);
    if (this.mouseBadges.length) this.mouseBadges = this.mouseBadges.filter((b) => now - b.createdAt < b.lifetime);

    while (this.recentKeyTimes.length > 0 && now - this.recentKeyTimes[0] > 950) {
      this.recentKeyTimes.shift();
    }
    const targetTypingEnergy = Math.min(1, this.recentKeyTimes.length / 7);
    this.typingEnergy += (targetTypingEnergy - this.typingEnergy) * (1 - Math.exp(-9 * dt));

    const isTypingRecently =
      now - this.lastAnyKeyAt < 650 ||
      this.pressedInputs.size > 0;

    // 1) Alive cat emotional states: sleep (loaf + Zzz), curious (laser-pointer eyes), annoy -> cross (airplane ears + tail desk-thump), idle fidgets!
    const sleepAfterMs = this.embedded ? 18_000 : 28_000;
    if (Number.isFinite(this.calicoBreakStartedAt) && !this.isCalicoBreak(now)) {
      this.calicoBreakStartedAt = -Infinity;
      this.lastInputAt = Math.max(this.lastInputAt, now - (sleepAfterMs - 8500));
    }
    const idleMs = now - this.lastInputAt;
    const canRest = !this.privacyMode && !this.asleep && this.petEnergy < 0.15 &&
      !isTypingRecently && !this.mouseLeftDown && !this.mouseRightDown && !this.mouseMiddleDown && !coffee;
    const breed = this.customSkin.id as GifCatId;
    const calico = breed === 'calico';
    if (calico && !this.privacyMode && !this.asleep && !coffee && !this.isCalicoBreak(now)) {
      if (isTypingRecently) this.calicoWorkSeconds += dt;
      const dueToIdle = canRest && !this.isCross && !this.restReminderShown && idleMs >= sleepAfterMs - 2800;
      if (dueToIdle || this.calicoWorkSeconds >= CALICO_TYPING_BEFORE_BREAK_S) {
        this.startCalicoBreak(now);
      }
    }
    const keyboardBreak = this.isCalicoBreak(now);
    if (canRest && !keyboardBreak && idleMs >= sleepAfterMs) {
      this.asleep = true;
      this.isCross = false;
      this.idleAct = null;
      this.bubbles.length = 0;
      this.nextZAt = now + 900;
    } else if (!calico && canRest && !this.isCross && !this.restReminderShown && idleMs >= sleepAfterMs - 2800) {
      this.restReminderShown = true;
      this.dialogue = { text: '休息一下啦', start: now, duration: 2450 };
      this.idleAct = { kind: 'stretch', t0: now, dur: IDLE_DURATIONS.stretch, side: 1 };
    }
    const wantSleep = this.asleep && !this.privacyMode ? 1 : 0;
    const proneTyping = this.idleAct?.kind === 'selfType';
    const proneAnger = breed === 'devon' && this.isCross && now - this.crossSince > 350;
    const calicoLowering = keyboardBreak && now - this.calicoBreakStartedAt >= 115;
    const wantsProne = !this.privacyMode && (calicoLowering || proneTyping || proneAnger);
    this.sleepPoseSpring.hz = wantsProne ? 2.25 : wantSleep ? 1.03 : 1.36;
    this.sleepAmount = Math.max(0, Math.min(1, this.sleepPoseSpring.step(wantSleep || wantsProne ? 1 : 0, dt)));
    const proneTarget = wantsProne ? this.sleepAmount : 0;
    this.proneAmount += (proneTarget - this.proneAmount) * (1 - Math.exp(-14 * dt));
    const napEyes = wantSleep ? smoothstep(0.17, 0.86, this.sleepAmount) : 0;
    this.sleepBlink += (napEyes - this.sleepBlink) * (1 - Math.exp(-22 * dt));
    const restWeight = wantSleep ? smoothstep(0.29, 0.95, this.sleepAmount) : 0;
    this.sleepRest += (restWeight - this.sleepRest) * (1 - Math.exp(-(wantSleep ? 9 : 15) * dt));
    const sprawlRate = 1 - Math.exp(-15 * dt);
    this.calicoSprawl += ((keyboardBreak ? this.sleepAmount : 0) - this.calicoSprawl) * sprawlRate;
    const blockTapAge = (now - this.calicoBlockTapAt) / CALICO_BREAK_TAP_MS;
    this.calicoBlockPaw = smoothstep(0, 0.21, blockTapAge) * (1 - smoothstep(0.45, 1, blockTapAge)) * this.calicoSprawl;
    this.calicoWink = smoothstep(0.03, 0.22, blockTapAge) * (1 - smoothstep(0.65, 0.94, blockTapAge)) * this.calicoSprawl;
    this.breathPhase = (this.breathPhase + dt * (2.1 - this.sleepAmount * 0.95)) % (Math.PI * 2);

    // Fast pointer speed over last 220ms triggers Curious (laser-pointer big round eyes!)
    // Never false-trigger Curious while grumpy (isCross) or actively typing, so moving the mouse never snaps back typing/grumpy mood!
    while (this.pointerSamples.length > 0 && now - this.pointerSamples[0].t > 220) {
      this.pointerSamples.shift();
    }
    const pointerSpeed =
      this.pointerSamples.reduce((acc, s) => acc + s.dist, 0) / 0.22;
    const canTriggerCurious =
      !this.asleep &&
      !keyboardBreak &&
      !this.privacyMode &&
      !this.isCross &&
      now - this.lastAnyKeyAt > 900;
    if (canTriggerCurious && this.pointerSamples.length >= (calico ? 3 : 4) && pointerSpeed > (calico ? 0.64 : 0.92)) {
      this.curiousUntil = Math.max(this.curiousUntil, now + (calico ? 1470 : 2200));
    }
    const curiousNow = !this.asleep && !keyboardBreak && !this.privacyMode && !this.isCross && now < this.curiousUntil;
    this.curiousAmount = Math.max(0, Math.min(1.2, this.curiousSpring.step(curiousNow ? 1 : 0, dt)));
    const curiousClamped = Math.min(1, this.curiousAmount);
    if (curiousNow && !calico && !this.wasCurious && now >= this.nextAttentionAt && !coffee) {
      this.dialogue = { text: '喵？', start: now, duration: 1750, playMeow: true };
      this.nextAttentionAt = now + 6000;
    }
    this.wasCurious = curiousNow;

    // Annoyance accumulates from sustained furious typing (>8.5 CPS) or key mashing (in onKeyDown), cools down after 2.2s quiet
    if (!this.privacyMode && !this.asleep && !keyboardBreak) {
      const cps = this.recentKeyTimes.length / 0.95;
      if (cps > 8.5) {
        this.pokeAnnoy((cps - 8.5) * 0.055 * dt, now);
      } else if (this.isCross && now - this.lastAnyKeyAt < 900 && this.recentKeyTimes.length >= 4) {
        // Keep grumpy mood alive while user continues typing continuously
        this.lastPokeAt = now;
      }
      if (now - this.lastPokeAt > 2200) {
        this.annoy = Math.max(0, this.annoy - 0.15 * dt);
      }
      if (!this.isCross && this.annoy >= 0.62) {
        this.isCross = true;
        this.crossSince = now;
        this.crossHuffDir = this.cursorRelX >= 0.5 ? -1 : 1;
        this.thumpPhase = 0;
        this.curiousUntil = -10000;
        this.idleAct = null;
      } else if (this.isCross && this.annoy < 0.26 && now - this.crossSince > 3200) {
        this.isCross = false;
      }
    } else {
      this.isCross = false;
      this.annoy = Math.max(0, this.annoy - 0.35 * dt);
    }
    // Moving the mouse never cancels grumpy mode; only cooling down naturally (or demo button) clears it
    const crossTarget = this.isCross ? 1 : 0;
    this.crossAmount = Math.max(0, Math.min(1, this.crossSpring.step(crossTarget, dt)));

    // Idle fidgets when calmly awake and idle > 2.6s (tilt, single-ear flick, affectionate slowBlink, look around, tail flick)
    if (this.idleAct && now > this.idleAct.t0 + this.idleAct.dur) {
      this.idleAct = null;
    }
    if (
      !this.idleAct &&
      now >= this.nextIdleActAt &&
      idleMs > 2600 &&
      !this.asleep &&
      !keyboardBreak &&
      !this.privacyMode &&
      this.petEnergy < 0.15 &&
      !this.isCross &&
      !curiousNow &&
      !coffee &&
      now >= this.yawnStartedAt + IDLE_DURATIONS.yawn
    ) {
      const styledKinds = BREED_IDLE_ACTS[breed] ?? DEFAULT_IDLE_ACTS;
      const kind = styledKinds[this.styledIdleIndex++ % styledKinds.length];
      this.ragdollLastTap = -1;
      this.idleAct = {
        kind,
        t0: now,
        dur: IDLE_DURATIONS[kind],
        side: Math.random() < 0.5 ? -1 : 1,
      };
      if (kind === 'nuzzle') this.dialogue = { text: '喵？', start: now + 340, duration: 1450, playMeow: true };
      this.nextIdleActAt = now + 3800 + Math.random() * 4800;
      this.wakeRendering(now);
    }
    const act = this.idleAct;
    const actU = act ? Math.max(0, Math.min(1, (now - act.t0) / act.dur)) : 0;
    const actEnv = act ? smoothstep(0, 0.25, actU) * (1 - smoothstep(0.7, 1, actU)) : 0;
    const ragdollTap = this.getRagdollTap(now);
    if (ragdollTap && this.ragdollLastTap !== ragdollTap.index) {
      const { index, age, key, point } = ragdollTap;
      if (age >= 105) {
        this.ragdollLastTap = index;
        const cap = this.keyAnims.get(key.id);
        if (cap) cap.pressAmount = 1;
        this.kbBounce = Math.max(this.kbBounce, 0.24);
        if (this.showKeyBubbles) this.spawnBubble(key.bubble, false, point.x, now, true);
      }
    }

    // 2) Staggered 240Hz spring posture (body & hunch follow a beat behind head & eyes!)
    const targetHunch = isTypingRecently
      ? 0.45 + this.typingEnergy * 0.55
      : curiousClamped * 0.28;
    this.typingHunch = Math.max(0, Math.min(1.2, this.hunchSpring.step(targetHunch, dt)));
    this.squashSpring.step(this.sleepAmount * 0.35 - curiousClamped * 0.25, dt);

    const rockAcc = -this.strikeRock * 140 - this.strikeRockVel * 14;
    this.strikeRockVel += rockAcc * dt;
    this.strikeRock = Math.max(-1, Math.min(1, this.strikeRock + this.strikeRockVel * dt));

    this.bodyBob = Math.max(0, this.bodyBob - dt * 11.5);
    this.kbBounce = Math.max(0, this.kbBounce - dt * 15);

    // Playful left-right body & head groove sway during pure typing
    const pureTypingActive = isTypingRecently && this.leftPaw.mode !== 'mouse';
    if (pureTypingActive) {
      this.typingGroovePhase += dt * (4.8 + this.typingEnergy * 5.2);
    }
    const grooveWave = Math.sin(this.typingGroovePhase) * (0.58 + this.typingEnergy * 0.44);
    const targetTypingSway = pureTypingActive
      ? Math.max(-1.1, Math.min(1.1, grooveWave * 0.72 + this.lastKeyBias * 0.55))
      : this.leftPaw.mode === 'mouse' && isTypingRecently
        ? Math.sin(this.typingGroovePhase) * 0.16
        : 0;
    const swayAcc = (targetTypingSway - this.typingSway) * 118 - this.typingSwayVel * 12.5;
    this.typingSwayVel += swayAcc * dt;
    this.typingSway = Math.max(-1.2, Math.min(1.2, this.typingSway + this.typingSwayVel * dt));

    // Measured spine-shear lean via 240Hz spring (1.9 Hz -> organic weighty follow-through!)
    let targetLean = 0;
    if (this.leftPaw.mode === 'mouse') {
      const mouseSweepBias = (this.mouseOffsetX / 18) * 0.22;
      targetLean = this.rightPaw.mode === 'poke'
        ? -0.52 + mouseSweepBias
        : -0.96 + mouseSweepBias;
    } else if (this.catTail.reach > 0.05) {
      const tailDir = Math.max(-1, Math.min(1, (this.catTail.tipX - this.catCenterX) / (this.kbWidth * 0.5)));
      targetLean = tailDir * 0.14 * this.catTail.reach;
    }
    if (calico && curiousClamped > 0) {
      const sweep = Math.tanh((this.cursorRelX - this.catCenterX / this.logicalW) * 2.65);
      const curiousLean = targetLean < -0.5 ? -0.91 + sweep * 0.24 : sweep * 0.83;
      targetLean += (curiousLean - targetLean) * curiousClamped;
    }
    if (act?.kind === 'nuzzle') targetLean -= actEnv * 0.29;
    if (coffee) targetLean += (-coffee.lean - targetLean) * coffee.reach;
    this.spineLean = this.spineLeanSpring.step(targetLean, dt);

    // Stable neutral eye reference (no feedback wobble when spine leans toward the mouse!)
    const eyeRefRelX = this.catCenterX / this.logicalW;
    const eyeRefRelY = (this.catTopY + 0.30 * this.catHeight) / this.logicalH;
    const rawDx = this.cursorRelX - eyeRefRelX;
    const rawDy = this.cursorRelY - eyeRefRelY;
    // Smooth asymptotic curve (-1..+1): responsive near the face, buttery easing across the whole screen (zero hard kink!)
    const gx = Math.tanh(rawDx * 2.15);
    const gy = Math.tanh(rawDy * 2.05);
    if (this.customSkin) {
      const wakeYawn = (now - this.yawnStartedAt) / IDLE_DURATIONS.yawn;
      const yawn = act?.kind === 'yawn' ? actU : wakeYawn;
      const yawning = this.privacyMode || this.isCross || coffee ? 0 : 1 - this.sleepAmount;
      // The jaw opens first; the head tips back and the ears foreshorten
      // a beat later, then come forward as the mouth closes.
      const openJaw = smoothstep(0.04, 0.33, yawn) * (1 - smoothstep(0.68, 0.98, yawn));
      const liftHead = smoothstep(0.13, 0.40, yawn) * (1 - smoothstep(0.67, 0.99, yawn));
      const lick = act?.kind === 'lick' ? actEnv : 0;
      const stretch = act?.kind === 'stretch' ? actEnv : 0;
      const blend = 1 - Math.exp(-16 * dt);
      this.styledYawn += (openJaw * yawning - this.styledYawn) * blend;
      this.yawnPitch += (liftHead * yawning - this.yawnPitch) * (1 - Math.exp(-13 * dt));
      this.styledLick += (lick - this.styledLick) * blend;
      this.styledStretch += (stretch - this.styledStretch) * blend;
      this.styledBlink = act?.kind === 'slowBlink' ? Math.sin(Math.PI * actU) :
        act?.kind === 'selfType' ? actEnv * 0.96 : 0;
      const trackingTurn = gx * (0.60 + curiousClamped * (calico ? 0.32 : 0.49));
      const idleTurn = act?.kind === 'look' ? act.side * 0.82 * actEnv : 0;
      let turn = trackingTurn * (1 - actEnv * 0.4) + idleTurn;
      if (coffee) turn += (-0.80 - turn) * coffee.reach;
      if (this.isCross) {
        // The reference cat keeps its face almost square to the viewer while
        // angry. Keep only a small huff direction so cursor tracking cannot
        // twist the narrowed eyes into an unnatural sideways expression.
        turn = turn * 0.10 + this.crossHuffDir * this.crossAmount * 0.20;
      }
      this.styledTurn = this.turnSpring.step(
        Math.max(-1, Math.min(1, turn)) * (1 - this.yawnPitch * 0.55) * (1 - this.sleepAmount) * (1 - this.privacyClose), dt);
      this.tailLag.step(this.styledTurn, dt);
    }

    const wakeElapsed = (now - this.wakeAt) / 1000;
    const wakeShake =
      wakeElapsed >= 0 && wakeElapsed < 0.55
        ? Math.sin(wakeElapsed * 36) * 0.18 * (1 - wakeElapsed / 0.55)
        : 0;
    const fidgetTilt = act && (act.kind === 'tilt' || act.kind === 'nuzzle') ? act.side * 0.19 * actEnv : 0;
    // Continuous smooth head cock when curious (never snaps left/right across dx=0!)
    const curiousCock = curiousClamped * (calico ? 0.34 : 0.16) * gx;
    const sleepTilt = this.sleepAmount * (breed === 'blue-gray' ? -0.39 : 0.08);
    const saveNodU = (now - this.saveNodAt) / 600;
    this.saveNod = smoothstep(0, 0.34, saveNodU) * (1 - smoothstep(0.40, 1, saveNodU));
    const desiredHeadTilt =
      this.typingSway * 0.18 +
      this.typingHunch * (this.strikeRock * 0.065 - 0.02) +
      this.spineLean * 0.085 +
      fidgetTilt +
      curiousCock +
      (this.isCross ? this.crossHuffDir * this.crossAmount * 0.045 : 0) +
      sleepTilt;
    this.headTilt = this.headTiltSpring.step(desiredHeadTilt, dt) + wakeShake;

    this.petEnergy = Math.max(0, this.petEnergy - dt * (this.cursorOverCat ? 0.22 : 1.15));
    const wantSquint = this.petEnergy > 0.3 && !this.isCross ? 1 : 0;
    this.squintAmount += (wantSquint - this.squintAmount) * (1 - Math.exp(-12 * dt));
    const wantPrivacy = this.privacyMode ? 1 : 0;
    this.privacyClose += (wantPrivacy - this.privacyClose) * (1 - Math.exp(-14 * dt));
    catAudio.setPurrIntensity(
      !this.privacyMode && this.squintAmount > 0.25 ? this.squintAmount : 0,
    );

    // Dynamic ear spring (5.2Hz, damping 0.36): perks up when curious/excited, flattens into airplane ears when cross!
    const earTarget = 0.12 * this.typingEnergy * (1 - this.crossAmount) +
      0.16 * curiousClamped -
      0.18 * this.squintAmount -
      0.32 * this.crossAmount -
      0.12 * this.sleepAmount;
    this.earPerkSpring.step(earTarget, dt);
    if (this.customSkin) {
      for (const [index, side] of [-1, 1].entries()) {
        const twitch = index === 0 ? this.earTwitchLeft : this.earTwitchRight;
        const flick = act?.kind === 'ear' && act.side === side
          ? Math.sin(actU * Math.PI * 3) * 0.32 * Math.sin(actU * Math.PI) : 0;
        const listen = gx * side * 0.10;
        const target = -this.earPerkSpring.x * 0.63 + listen + flick +
          Math.sin(twitch * Math.PI) * 0.20 + Math.sin(this.elapsed * 3 + index * 1.8) * 0.025;
        this.earSprings[index].step(target, dt);
      }
    }

    // Update plush cat tail key-patting physics for keys near the tail
    if (this.privacyMode || this.asleep || keyboardBreak || proneTyping) {
      this.catTail.active = false;
      this.catTail.heldVks.clear();
    }
    const tailAge = Math.max(0, now - this.catTail.tapAt);
    const tailPressing = this.catTail.active && (this.catTail.heldVks.size > 0 || tailAge < 155);
    const sinceTailRelease =
      this.catTail.heldVks.size > 0
        ? 0
        : Math.max(0, now - Math.max(this.catTail.tapAt + 155, this.catTail.releaseAt));
    if (this.catTail.active && !tailPressing && sinceTailRelease > 460) {
      this.catTail.active = false;
    }

    const targetReach = this.catTail.active ? 1 : 0;
    const reachRate = this.catTail.active ? 28 : 9.5;
    this.catTail.reach += (targetReach - this.catTail.reach) * (1 - Math.exp(-reachRate * dt));
    if (this.catTail.reach < 0.002 && !this.catTail.active) this.catTail.reach = 0;

    let targetHover = 0;
    if (this.catTail.active) {
      if (tailAge < 75) {
        targetHover = Math.sin((tailAge / 75) * Math.PI) * 24;
      } else if (tailPressing) {
        targetHover = 0;
      } else {
        targetHover = 13 + Math.sin(now * 0.012) * 2.2;
      }
    }
    const hoverRate = tailAge < 75 ? 45 : tailPressing ? 52 : 16;
    this.catTail.hover += (targetHover - this.catTail.hover) * (1 - Math.exp(-hoverRate * dt));

    const tipFollow = 1 - Math.exp(-34 * dt);
    this.catTail.tipX += (this.catTail.targetX - this.catTail.tipX) * tipFollow;
    this.catTail.tipY += (this.catTail.targetY - this.catTail.tipY) * tipFollow;
    this.catTail.impactSquash = Math.max(0, this.catTail.impactSquash - dt * 6.5);

    // Rhythmic 3-beat grumpy tail desk-thump when cross (lift slowly -> slam hard -> bounce keyboard & dust puffs!)
    let targetThumpLift = 0;
    let targetThumpLash = 0;
    if (this.crossAmount > 0.08 && this.catTail.reach < 0.25) {
      const prevPhase = this.thumpPhase;
      this.thumpPhase += dt * 2.55;
      const beat = Math.floor(this.thumpPhase);
      const u = this.thumpPhase - beat;
      const restingBeat = beat % 4 === 3;
      if (!restingBeat) {
        targetThumpLift =
          u < 0.58
            ? smoothstep(0, 0.58, u)
            : u < 0.72
              ? 1 - ((u - 0.58) / 0.14) ** 2
              : 0;
      }
      targetThumpLash = Math.sin(this.thumpPhase * Math.PI * 0.5);
      const slamAt = beat + 0.72;
      if (!restingBeat && this.isCross && prevPhase < slamAt && this.thumpPhase >= slamAt) {
        this.onTailDeskSlam(now);
      }
    }
    this.thumpLift += (targetThumpLift - this.thumpLift) * (1 - Math.exp(-38 * dt));
    this.thumpLash += (targetThumpLash - this.thumpLash) * (1 - Math.exp(-18 * dt));

    this.deskHopY = this.deskHopSpring.step(0, dt);
    this.headsetSpring.step(this.headphonesOn ? 1 : 0, dt);

    // Floating sleepy comic "Z" particles when asleep
    if (wantSleep && this.sleepAmount > 0.85 && now >= this.nextZAt) {
      this.nextZAt = now + 1350;
      const headPt = projectPoint(headMatrix(this.getStyledPose(0)), 41, 6);
      this.fxParticles.push({
        kind: 'z',
        x: headPt.x + 15,
        y: headPt.y - 10,
        vx: 9,
        vy: -24,
        size: 13,
        createdAt: now,
        lifetime: 2400,
      });
    }

    // Update FX particles (impact starburst, dust puffs, sleep Zzz)
    for (let i = this.fxParticles.length - 1; i >= 0; i--) {
      const fx = this.fxParticles[i];
      if (now - fx.createdAt >= fx.lifetime) {
        this.fxParticles.splice(i, 1);
        continue;
      }
      fx.x += fx.vx * dt;
      fx.y += fx.vy * dt;
      if (fx.kind === 'dust') {
        fx.vx *= Math.exp(-2.2 * dt);
        fx.vy *= Math.exp(-1.5 * dt);
      }
    }

    // Keep active animations smooth. Sleep particles continue drawing at the idle rate.
    if (
      (coffee !== null ||
        this.styledYawn > 0.01 ||
        this.yawnPitch > 0.01 ||
        keyboardBreak ||
        this.saveNod > 0 ||
        this.shortcutCue !== null ||
        now - this.sweatAt < 850 ||
        curiousNow ||
        this.crossAmount > 0.03 ||
        this.idleAct !== null ||
        this.fxParticles.some((fx) => fx.kind !== 'z') ||
        (this.sleepAmount > 0.02 && this.sleepAmount < 0.98) ||
        (wakeElapsed >= 0 && wakeElapsed < 0.65) ||
        Math.abs(this.deskHopY) > 0.15 ||
        Math.abs(this.eyeXSpring.v) > 0.02 ||
        Math.abs(this.eyeYSpring.v) > 0.02 ||
        Math.abs(this.faceTurnSpring.v) > 0.05)
    ) {
      this.lastActivityAt = Math.max(this.lastActivityAt, now);
    }

    this.earTwitchLeft = Math.max(0, this.earTwitchLeft - dt * 8);
    this.earTwitchRight = Math.max(0, this.earTwitchRight - dt * 8);

    // Pause blinking while staring curiously at fast cursor!
    if (curiousNow && this.elapsed >= this.nextBlinkAt - 0.2) {
      this.nextBlinkAt = this.elapsed + 0.6;
    }
    if (!this.isBlinking && this.elapsed >= this.nextBlinkAt) {
      this.isBlinking = true;
      this.blinkProgress = 0;
    }
    if (this.isBlinking) {
      this.blinkProgress += dt * 12;
      if (this.blinkProgress >= 2) {
        this.isBlinking = false;
        this.blinkProgress = 0;
        this.nextBlinkAt = this.elapsed + 2.8 + Math.random() * 3.6;
      }
    }

    // 3) Silky normalized eye tracking (9.5Hz critically-damped -> liquid follow!) & 2.5D face turn (2.9Hz -> follows a beat behind!)
    const pointerIdleMs = now - Math.max(this.lastCursorEyeAt, this.lastMouseMoveAt);
    const pureTypingGlance = this.typingHunch * smoothstep(2050, 2700, pointerIdleMs) * (1 - curiousClamped);
    let targetGazeX =
      gx * (1 - pureTypingGlance * 0.45) +
      pureTypingGlance * Math.max(-1, Math.min(1, this.typingSway * 0.55 + this.lastKeyBias * 0.32));
    let targetGazeY =
      gy * (1 - pureTypingGlance * 0.45) + pureTypingGlance * 0.72 + this.saveNod * 0.26;

    if (act && act.kind === 'look') {
      targetGazeX = targetGazeX * (1 - actEnv) + act.side * 0.85 * actEnv;
      targetGazeY = targetGazeY * (1 - actEnv) - 0.22 * actEnv;
    }
    if (this.crossAmount > 0.05) {
      // Stable huffy side-glance (locked direction -> zero sudden left/right snap when cursor crosses center!)
      const huffX = this.crossHuffDir * 0.72 * this.crossAmount;
      targetGazeX = targetGazeX * (1 - this.crossAmount * 0.62) + huffX * 0.62;
    }
    if (coffee) {
      targetGazeX += (-0.92 - targetGazeX) * coffee.reach;
      targetGazeY += (0.63 - targetGazeY) * coffee.reach;
    }
    this.eyeLookX = Math.max(-1.05, Math.min(1.05, this.eyeXSpring.step(targetGazeX, dt)));
    this.eyeLookY = Math.max(-1.05, Math.min(1.05, this.eyeYSpring.step(targetGazeY, dt)));

    const huffFace = this.crossAmount * this.crossHuffDir * 7.5;
    const lookFace = act && act.kind === 'look' ? act.side * 5.5 * actEnv : 0;
    const targetFaceTurn =
      gx * (5.2 + curiousClamped * 3.8) * (1 - this.crossAmount * 0.75) +
      huffFace +
      lookFace +
      this.spineLean * 8.0 +
      this.typingSway * 8.5 +
      pureTypingGlance * 1.5;
    this.faceTurnX = this.faceTurnSpring.step(targetFaceTurn, dt);

    for (const anim of this.keyAnims.values()) {
      if (!anim.pressed && anim.pressAmount > 0) {
        anim.pressAmount = Math.max(0, anim.pressAmount - dt * 5.0);
      }
    }

    this.updatePaw(this.leftPaw, dt, now);
    this.updatePaw(this.rightPaw, dt, now);

    const beforeLen = this.bubbles.length;
    this.bubbles = this.bubbles.filter((b) => now - b.createdAt < b.lifetime);
    if (this.bubbles.length !== beforeLen) {
      this.layoutBubbles();
    }
    for (const b of this.bubbles) {
      const age = (now - b.createdAt) / b.lifetime;
      b.x += (b.targetX - b.x) * (1 - Math.exp(-18 * dt));
      const desiredY = b.targetY - age * 10;
      b.y += (desiredY - b.y) * (1 - Math.exp(-16 * dt));
    }
  }

  private latestHeldKeyFor(
    side: 'left' | 'right',
  ): { x: number; y: number } | null {
    let best: { x: number; y: number; at: number } | null =
      null;
    for (const entry of this.heldKeys.values()) {
      if (entry.side === side && (!best || entry.at >= best.at)) {
        best = entry;
      }
    }
    return best;
  }

  private updatePaw(paw: PawState, dt: number, now: number): void {
    const liveMouseX = this.mouseBaseX + this.mouseOffsetX;
    const liveMouseY = this.mouseBaseY + this.mouseOffsetY;
    const heldKey = this.latestHeldKeyFor(paw.side);

    if (paw.mode === 'mouse') {
      const isCatFacing = this.keyboardOrientation === 'cat';
      const lrBias = this.mouseLeftPress - this.mouseRightPress;
      const anyClickPress = Math.max(this.mouseLeftPress, this.mouseRightPress, this.mouseMiddlePress);
      if (isCatFacing) {
        // 180° cat-facing: palm heel at TOP, 左键 = inner/+X, 右键 = outer/-X
        paw.target = {
          x: liveMouseX + 1.2 + lrBias * 6.4,
          y: liveMouseY - 11.5 + anyClickPress * 3.6,
        };
      } else {
        // 0° viewer-facing: palm heel at BOTTOM, 左键 = left/-X, 右键 = right/+X
        paw.target = {
          x: liveMouseX + 0.5 - lrBias * 6.4,
          y: liveMouseY + 10.0 - anyClickPress * 3.4,
        };
      }
      const stillHolding =
        this.mouseLeftDown ||
        this.mouseRightDown ||
        this.mouseMiddleDown ||
        now - this.lastMouseMoveAt < 2200;
      if (!stillHolding) {
        paw.mode = heldKey ? 'poke' : 'idle';
      }
    } else if (heldKey) {
      // Keep paw pressed down onto the held keycap until keyUp (Fixes #3)
      paw.mode = 'poke';
      paw.target = { x: heldKey.x, y: heldKey.y };
      paw.pokeTime = Math.min(paw.pokeTime + dt, 0.10);
      paw.lastActiveAt = now;
    } else if (paw.mode === 'poke') {
      paw.pokeTime += dt;
      if (paw.pokeTime > 0.13) {
        if (paw.side === 'left' && (this.mouseLeftDown || this.mouseRightDown || now - this.lastMouseMoveAt < 450)) {
          paw.mode = 'mouse';
        } else if (now - this.lastAnyKeyAt < 650 || this.heldKeys.size > 0) {
          paw.mode = 'curled';
        } else {
          paw.mode = 'idle';
        }
      }
    } else if (paw.mode === 'curled') {
      if (now - this.lastAnyKeyAt > 680 && this.heldKeys.size === 0) {
        paw.mode = 'idle';
      }
    }

    if (paw.mode === 'curled') {
      paw.target = this.getLiveCurledPawPos(paw, 0);
    } else if (paw.mode === 'idle') {
      const baseSp = this.spinePoint(1.0, 0);
      paw.target = { x: baseSp.x + (paw.side === 'left' ? -19 : 19), y: baseSp.y };
    }

    const wantIdle = paw.mode === 'idle' ? 1 : 0;
    const wantCurl = paw.mode === 'curled' ? 1 : 0;
    const blendRate = 1 - Math.exp(-20 * dt);
    paw.idleWeight += (wantIdle - paw.idleWeight) * blendRate;
    paw.curlWeight += (wantCurl - paw.curlWeight) * blendRate;

    // Unconditionally stable, framerate-independent tracking (ZERO Euler spring overshoot at any FPS!)
    const followRate = paw.mode === 'poke' ? 42 : paw.mode === 'mouse' ? 32 : 22;
    const follow = 1 - Math.exp(-followRate * dt);
    paw.pos.x += (paw.target.x - paw.pos.x) * follow;
    paw.pos.y += (paw.target.y - paw.pos.y) * follow;
    paw.vel.x = 0;
    paw.vel.y = 0;

    // Hard guarantee: while poking a key, paw tip stays strictly on top of the keyboard surface
    if (paw.mode === 'poke') {
      const clamped = this.clampToKeyboardSurface(paw.pos);
      if (clamped.y < paw.pos.y || Math.abs(clamped.x - paw.pos.x) > 0.01) {
        paw.pos.x = clamped.x;
        paw.pos.y = Math.min(paw.pos.y, clamped.y);
      }
    }

    paw.impactSquash = Math.max(0, paw.impactSquash - dt * 7.5);

    for (const s of paw.smears) {
      s.alpha -= dt * 3.8;
    }
    paw.smears = paw.smears.filter((s) => s.alpha > 0.02);
  }

  // ---- High-fidelity true-scale rendering ----

  private render(now: number, coffee: CoffeePose | null): void {
    const ctx = this.ctx;
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    ctx.clearRect(0, 0, cw, ch);

    ctx.save();
    const { offsetX, offsetY, uniformScale } = this.getViewportTransform();
    ctx.translate(offsetX, offsetY);
    ctx.scale(uniformScale, uniformScale);

    const breath = Math.sin(this.breathPhase) * (1.0 + this.sleepAmount * 0.65);

    this.drawDeskCoffee(ctx, now, coffee);
    this.drawMiniMouse(ctx);
    this.drawKeyboard(ctx);

    const pose = this.getStyledPose(breath);
    const arms = this.getCatArms(pose, coffee, now);
    if (pose.sleep > 0.2) {
      ctx.save();
      const contact = smoothstep(0.2, 1, pose.sleep);
      this.drawKeyboardContactShadow(ctx, pose.sleepAnchor, 40, 7, contact * 0.19);
      for (const arm of arms) {
        const weight = arm.rest ?? 0;
        if (weight > 0.01 && !arm.pads) this.drawKeyboardContactShadow(ctx, arm.paw, 13, 4, weight * 0.21);
      }
      ctx.restore();
    }
    drawStyledCat(ctx, this.customSkin, pose, arms, this.getTailCurve(pose, now));
    this.drawHolidayCostume(ctx, pose);
    this.drawFocusBadge(ctx, now);
    this.drawDialogue(ctx, now, pose);

    // Layer 4.5: Alive cat comic FX (anger 💢 mark, tail-slam starburst & dust puffs, sleepy Zzz bubbles)
    this.drawCatAliveFx(ctx, now, breath);

    // Layer 5: Organic bouncing 3D keycap bubbles & crisp mouse click badges
    if (this.showKeyBubbles && !this.privacyMode) {
      this.drawKeyBubbles(ctx);
      this.drawMouseBadges(ctx);
    }

    ctx.restore();
  }

  private getFocusBadge(): Vec2 {
    return { x: this.catCenterX - 141, y: this.catTopY + this.catHeight * 0.33 };
  }

  private drawFocusBadge(ctx: CanvasRenderingContext2D, now: number): void {
    if (this.customSkin.id !== 'silver-tabby') return;
    const { x, y } = this.getFocusBadge();
    const endsAt = this.focusEndsAt;
    const text = endsAt !== null
      ? String(Math.max(1, Math.ceil((endsAt - now) / 60_000)))
      : this.focusComplete ? '✓' : String(FOCUS_MINUTES);
    ctx.save();
    ctx.fillStyle = '#fcf6e7';
    ctx.strokeStyle = endsAt !== null ? '#a64a3b' : '#382d25';
    ctx.lineWidth = 1.65;
    this.roundRect(ctx, x - 30, y - 11, 60, 22, 11);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#c7513f';
    ctx.beginPath();
    ctx.ellipse(x - 16, y + 1, 6, 5.6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x - 21, y - 5);
    ctx.quadraticCurveTo(x - 16, y - 4, x - 15, y - 8);
    ctx.lineTo(x - 14, y - 5);
    ctx.lineTo(x - 11, y - 4);
    ctx.lineTo(x - 17, y - 2);
    ctx.closePath();
    ctx.fillStyle = '#5a7144';
    ctx.fill();
    ctx.fillStyle = '#302622';
    ctx.font = '700 12px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + 9, y);
    ctx.restore();
  }

  private drawHolidayCostume(ctx: CanvasRenderingContext2D, pose: StyledCatPose): void {
    const costume = HOLIDAY_COSTUMES[this.costumeIndex];
    if (this.customSkin.id !== 'brown-tabby' || !costume) return;
    const { a, b, c, d, e, f } = headMatrix(pose);
    ctx.save();
    ctx.transform(a, b, c, d, e, f);
    ctx.strokeStyle = '#4d3a33';
    ctx.lineWidth = 1.25;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (costume === 'scarf') {
      const neck = 94 + pose.yawn * 8;
      ctx.fillStyle = '#c72f30';
      ctx.beginPath();
      ctx.moveTo(7, neck + 1);
      ctx.bezierCurveTo(14, neck + 3, 18, neck + 16, 17, neck + 28);
      ctx.quadraticCurveTo(16, neck + 33, 11, neck + 30);
      ctx.quadraticCurveTo(9, neck + 18, 4, neck + 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-25, neck - 8);
      ctx.bezierCurveTo(-13, neck + 1, 14, neck + 1, 23, neck - 8);
      ctx.quadraticCurveTo(28, neck - 6, 24, neck + 1);
      ctx.bezierCurveTo(16, neck + 9, -14, neck + 12, -25, neck + 3);
      ctx.quadraticCurveTo(-29, neck, -25, neck - 8);
      ctx.fill();
      ctx.stroke();
    } else if (costume === 'santa') {
      ctx.rotate(0.18);
      ctx.translate(0, pose.yawnPitch * 6);
      ctx.fillStyle = '#d33b2d';
      ctx.beginPath();
      ctx.moveTo(-18, 16);
      ctx.quadraticCurveTo(-2, -6, 4, -24);
      ctx.quadraticCurveTo(10, -26, 14, 0);
      ctx.lineTo(19, 16);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#faf3e5';
      this.roundRect(ctx, -21, 11, 43, 8, 4);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(5, -25, 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.rotate(0.12);
      ctx.translate(0, pose.yawnPitch * 6);
      ctx.fillStyle = '#28243e';
      ctx.beginPath();
      ctx.moveTo(-15, 13);
      ctx.lineTo(3, -28);
      ctx.quadraticCurveTo(7, -32, 8, -25);
      ctx.lineTo(16, 13);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#433b55';
      this.roundRect(ctx, -26, 11, 52, 4.2, 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawKeyboardContactShadow(ctx: CanvasRenderingContext2D, point: Vec2, rx: number, ry: number, alpha: number): void {
    ctx.save();
    ctx.translate(point.x, point.y + ry * 0.6);
    ctx.rotate(this.kbTiltRad);
    ctx.scale(rx, ry);
    const shade = ctx.createRadialGradient(0, 0, 0.24, 0, 0, 1);
    shade.addColorStop(0, '#29232a');
    shade.addColorStop(1, 'transparent');
    ctx.fillStyle = shade;
    ctx.globalAlpha *= alpha;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private getCatArms(pose: StyledCatPose, coffee: CoffeePose | null, now: number): CatArm[] {
    const body = bodyMatrix(pose);
    const head = headMatrix(pose);
    const mouth = projectPoint(head, pose.turn * 14 + 8, 87);
    const shoulderTuck = smoothstep(0.19, 0.92, pose.sleep);
    const settle = smoothstep(0.50, 0.96, pose.sleep);
    const restWeight = pose.rest ?? 0;
    const mug = this.getCoffeeMugPosition();
    const selfTap = this.getRagdollTap(now);
    const knees = this.customSkin.id === 'siamese' && !this.privacyMode && !this.isCross
      ? smoothstep(0.58, 0.92, this.petEnergy) : 0;
    return [this.leftPaw, this.rightPaw].map(paw => {
      const side = paw.side === 'left' ? -1 : 1;
      const shoulder = projectPoint(body, side * 23, 119);
      const restPaw = projectPoint(body, side * (25 + pose.stretch * 9), 180);
      const curled = projectPoint(body, side * 31, 151);
      const lift = paw.mode === 'poke' ? Math.sin(Math.PI * Math.min(1, paw.pokeTime / 0.085)) * 7 : 0;
      const contact = {
        x: paw.pos.x,
        y: paw.pos.y - lift + (paw.mode === 'mouse' ? this.mouseLeftPress * 1.8 : 0),
      };
      const active = Math.max(0, 1 - paw.idleWeight - paw.curlWeight);
      const tip = {
        x: restPaw.x * paw.idleWeight + curled.x * paw.curlWeight + contact.x * active,
        y: restPaw.y * paw.idleWeight + curled.y * paw.curlWeight + contact.y * active,
      };
      let pads = 0;
      let press = paw.impactSquash;
      if (knees > 0 && paw.mode === 'idle') {
        const knead = (0.5 + 0.5 * Math.sin(this.elapsed * 9.4 + (side === 1 ? Math.PI : 0))) * knees;
        tip.x += side * (1.7 * knead);
        tip.y -= 9.5 * knead;
        press = Math.max(press, Math.max(0, knees - knead) * 0.65);
      }
      if (side === -1 && coffee) {
        tip.x += (mug.x + coffee.pawX - tip.x) * coffee.reach;
        tip.y += (mug.y + coffee.pawY - tip.y) * coffee.reach;
      } else if (side === 1) {
        const lick = this.styledLick * paw.idleWeight;
        tip.x += (mouth.x - tip.x) * lick;
        tip.y += (mouth.y - tip.y) * lick;
      }
      const planted = smoothstep(side === -1 ? 0.025 : 0.08, side === -1 ? 0.52 : 0.59, pose.sleep);
      if (planted > 0) {
        const tuckedShoulder = projectPoint(head, side * (18 - 2 * restWeight), 77 + restWeight * 4);
        const brace = side * (48 - settle * (6 + restWeight * 7));
        const down = this.getSleepContact(brace - 5 * restWeight, (side === -1 ? -2 : 2) + settle * (4 + 3 * restWeight));
        shoulder.x += (tuckedShoulder.x - shoulder.x) * shoulderTuck;
        shoulder.y += (tuckedShoulder.y - shoulder.y) * shoulderTuck;
        tip.x += (down.x - tip.x) * planted;
        // Each paw clears the back row before bearing weight on the keys.
        tip.y += (down.y - tip.y) * planted - Math.sin(Math.PI * planted) * 8;
      }
      if (side === -1 && this.calicoBlockPaw > 0.01) {
        const raised = projectPoint(head, -47, 37);
        tip.x += (raised.x - tip.x) * this.calicoBlockPaw;
        tip.y += (raised.y - tip.y) * this.calicoBlockPaw;
        pads = this.calicoBlockPaw;
      }
      const tapping = selfTap && (selfTap.point.x < pose.sleepAnchor.x ? -1 : 1) === side ? selfTap : null;
      if (tapping) {
        tip.x += (tapping.point.x - tip.x) * tapping.lift;
        const liftY = 10 * (1 - smoothstep(38, 108, tapping.age));
        tip.y += (tapping.point.y - liftY - tip.y) * tapping.lift;
        press = Math.max(press, smoothstep(76, 110, tapping.age) * (1 - smoothstep(133, 206, tapping.age)));
      }
      const settled = settle * (1 - Math.max(pads, tapping?.lift ?? 0));
      return { shoulder, paw: tip, side, press, pads, rest: settled };
    });
  }

  private drawDialogue(ctx: CanvasRenderingContext2D, now: number, pose: StyledCatPose): void {
    if (!this.dialogue || this.privacyMode) return;
    const { text, start, duration } = this.dialogue;
    const age = now - start;
    if (age < 0) return;
    if (age >= duration) {
      this.dialogue = null;
      return;
    }
    if (this.dialogue.playMeow) {
      this.dialogue.playMeow = false;
      catAudio.playMeow();
    }
    const anchor = projectPoint(headMatrix(pose), 37, 30);
    ctx.save();
    ctx.globalAlpha = smoothstep(0, 125, age) * (1 - smoothstep(duration - 250, duration, age));
    ctx.font = '700 13px "Microsoft YaHei UI", "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const w = ctx.measureText(text).width + 20;
    const x = Math.min(this.logicalW - w - 9, Math.max(8, anchor.x + 9));
    const y = Math.max(12, anchor.y - 39 + (1 - smoothstep(0, 150, age)) * 5);
    ctx.fillStyle = '#fffaf0';
    ctx.strokeStyle = '#37312d';
    ctx.lineWidth = 1.25;
    this.roundRect(ctx, x, y, w, 25, 11);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x + 8, y + 23);
    ctx.lineTo(x + 3, y + 33);
    ctx.lineTo(x + 19, y + 24);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#37312d';
    ctx.fillText(text, x + w / 2, y + 12.5);
    ctx.restore();
  }

  private spawnDeskImpact(point: Vec2, now: number, size: number): void {
    this.fxParticles.push({
      kind: 'bang',
      x: point.x,
      y: point.y - 4,
      vx: 0,
      vy: -8,
      size,
      createdAt: now,
      lifetime: 240,
    });
    for (const s of [-1, 0, 1]) {
      this.fxParticles.push({
        kind: 'dust',
        x: point.x + s * 6,
        y: point.y,
        vx: s * 36 + (Math.random() - 0.5) * 14,
        vy: -24 - Math.random() * 18,
        size: 6.5 + Math.random() * 2.5,
        createdAt: now,
        lifetime: 460,
      });
    }
  }

  private onTailDeskSlam(now: number): void {
    this.lastSlamAt = now;
    const hipRight = this.spinePoint(0.84, 0);
    this.spawnDeskImpact({
      x: Math.min(this.logicalW - 22, hipRight.x + 132),
      y: hipRight.y + 30,
    }, now, 16);
    this.deskHopSpring.kick(-38);
    this.squashSpring.kick(2.4);
  }

  private drawCatAliveFx(ctx: CanvasRenderingContext2D, now: number, breath: number): void {
    const cue = this.shortcutCue;
    if (cue && !this.privacyMode) {
      const age = now - cue.at;
      const pose = this.getStyledPose(breath);
      const at = cue.kind === 'paste'
        ? projectPoint(bodyMatrix(pose), 53, 143)
        : projectPoint(headMatrix(pose), cue.kind === 'save' ? -38 : 38, 7);
      ctx.save();
      ctx.translate(at.x, at.y - smoothstep(0, 500, age) * 4);
      ctx.globalAlpha *= smoothstep(0, 90, age) * (1 - smoothstep(630, 850, age));
      ctx.lineWidth = 1.3;
      if (cue.kind === 'copy') {
        ctx.fillStyle = '#fcf7e9';
        ctx.strokeStyle = '#8b8578';
        for (const [x, y] of [[-3, -7], [-7, -4]]) {
          this.roundRect(ctx, x, y, 12, 14, 2);
          ctx.fill();
          ctx.stroke();
        }
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, 7.7, 0, Math.PI * 2);
        ctx.fillStyle = '#e6edcf';
        ctx.strokeStyle = '#839662';
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(-3.2, 0);
        ctx.lineTo(-.8, 2.2);
        ctx.lineTo(3.8, -2.5);
        ctx.lineCap = 'round';
        ctx.stroke();
      }
      ctx.restore();
    }
    const raiseCue = (now - this.calicoBlockTapAt) / 290;
    if (raiseCue >= 0 && raiseCue < 1 && this.calicoBlockPaw > 0.1) {
      const signal = projectPoint(headMatrix(this.getStyledPose(breath)), -44, 18);
      ctx.save();
      ctx.globalAlpha *= this.calicoBlockPaw * (1 - smoothstep(0.5, 1, raiseCue));
      ctx.strokeStyle = '#8d6748';
      ctx.lineWidth = 1.65;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(signal.x - 11, signal.y + 3);
      ctx.lineTo(signal.x - 5, signal.y + 6);
      ctx.moveTo(signal.x - 7, signal.y - 4);
      ctx.lineTo(signal.x - 3, signal.y + 2);
      ctx.moveTo(signal.x + 1, signal.y - 6);
      ctx.lineTo(signal.x + 1, signal.y + 1);
      ctx.stroke();
      ctx.restore();
    }
    const sweatAge = (now - this.sweatAt) / 850;
    if (sweatAge >= 0 && sweatAge < 1 && !this.privacyMode) {
      const sweat = projectPoint(headMatrix(this.getStyledPose(breath)), 37, 20 + sweatAge * 18);
      const reveal = smoothstep(0, 0.12, sweatAge) * (1 - smoothstep(0.67, 1, sweatAge));
      ctx.save();
      ctx.globalAlpha *= reveal;
      ctx.fillStyle = '#94def4';
      ctx.strokeStyle = '#fffaf0';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(sweat.x - 1, sweat.y - 7);
      ctx.bezierCurveTo(sweat.x + 1, sweat.y - 5, sweat.x + 6, sweat.y + 0.5, sweat.x + 4, sweat.y + 4);
      ctx.bezierCurveTo(sweat.x + 2, sweat.y + 8, sweat.x - 5, sweat.y + 6, sweat.x - 5, sweat.y + 2);
      ctx.quadraticCurveTo(sweat.x - 5, sweat.y - 1, sweat.x - 1, sweat.y - 7);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    // 1) The compact four-way anger mark from the GIF. It sits above the
    // screen-left brow and pulses with the desk-thump instead of becoming a
    // large flower-like badge beside the cheek.
    if (this.crossAmount > 0.12 && !this.privacyMode) {
      const head = headMatrix(this.getStyledPose(breath));
      const headPt = projectPoint(head, -34, 6);
      const slamPulse = 1 + 0.24 * Math.max(0, 1 - (now - this.lastSlamAt) / 250);
      const sc = (0.78 + this.crossAmount * 0.22) * slamPulse;
      ctx.save();
      ctx.translate(headPt.x, headPt.y);
      ctx.rotate(-0.10 + this.crossHuffDir * 0.035);
      ctx.scale(sc, sc);
      ctx.globalAlpha = Math.min(1, this.crossAmount * 1.1);
      ctx.lineCap = 'round';
      const drawAngerMark = (color: string, width: number) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(-1.6, -2.6);
        ctx.lineTo(-2.0, -9.6);
        ctx.quadraticCurveTo(-2.1, -11.8, -0.5, -10.6);
        ctx.lineTo(2.1, -4.1);
        ctx.lineTo(7.5, -8.0);
        ctx.quadraticCurveTo(9.2, -9.2, 8.3, -7.1);
        ctx.lineTo(4.2, -1.7);
        ctx.lineTo(10.6, 0.7);
        ctx.quadraticCurveTo(12.0, 1.4, 10.0, 2.0);
        ctx.lineTo(3.6, 2.4);
        ctx.lineTo(7.0, 8.2);
        ctx.quadraticCurveTo(7.9, 10.0, 6.0, 9.0);
        ctx.lineTo(1.2, 4.0);
        ctx.lineTo(-1.8, 10.4);
        ctx.quadraticCurveTo(-2.6, 12.0, -2.8, 9.8);
        ctx.lineTo(-2.6, 4.1);
        ctx.lineTo(-8.4, 7.5);
        ctx.quadraticCurveTo(-10.1, 8.3, -9.1, 6.2);
        ctx.lineTo(-4.2, 1.9);
        ctx.lineTo(-10.3, -0.8);
        ctx.quadraticCurveTo(-11.8, -1.7, -9.7, -2.1);
        ctx.lineTo(-3.8, -1.8);
        ctx.closePath();
        ctx.stroke();
      };
      drawAngerMark('#fbfaf3', 5.2);
      drawAngerMark('#e2483d', 2.7);
      ctx.restore();
    }

    // 2) Impact starburst ('bang'), dust puffs ('dust'), and sleepy 'Z' bubbles ('z')
    for (const fx of this.fxParticles) {
      const age = now - fx.createdAt;
      const u = Math.max(0, Math.min(1, age / fx.lifetime));
      ctx.save();
      if (fx.kind === 'bang') {
        const s = fx.size * (0.55 + 0.65 * Math.min(1, u / 0.35));
        const alpha = u < 0.45 ? 1 : Math.max(0, 1 - (u - 0.45) / 0.55);
        ctx.globalAlpha = alpha;
        ctx.translate(fx.x, fx.y);
        ctx.beginPath();
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * Math.PI * 2;
          const rad = i % 2 === 0 ? s : s * 0.46;
          if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
          else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
        }
        ctx.closePath();
        ctx.fillStyle = '#fbfaf3';
        ctx.strokeStyle = '#1d1d1b';
        ctx.lineWidth = 2.0;
        ctx.fill();
        ctx.stroke();
      } else if (fx.kind === 'dust') {
        const r = fx.size * (0.65 + 0.85 * u);
        ctx.globalAlpha = 0.85 * (1 - u);
        ctx.fillStyle = '#f4f1e6';
        ctx.strokeStyle = '#b9b4a4';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (fx.kind === 'z') {
        const swayX = Math.sin(age * 0.0028) * 6.5;
        const sc = 0.72 + u * 0.55;
        const alpha = Math.min(1, u / 0.16) * Math.max(0, Math.min(1, (1 - u) / 0.25));
        ctx.globalAlpha = alpha * this.sleepAmount;
        ctx.translate(fx.x + swayX, fx.y);
        ctx.scale(sc, sc);
        ctx.font = '800 18px "Comic Sans MS", "Segoe UI", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 4.2;
        ctx.strokeStyle = '#1d1d1b';
        ctx.strokeText('Z', 0, 0);
        ctx.fillStyle = '#fbfaf3';
        ctx.fillText('Z', 0, 0);
      }
      ctx.restore();
    }
  }

  private getTailCurve(pose: StyledCatPose, now: number): CatTailCurve {
    const act = this.idleAct;
    const actU = act ? Math.max(0, Math.min(1, (now - act.t0) / act.dur)) : 0;
    const tailFlick = act && act.kind === 'tail' ? Math.sin(actU * Math.PI * 2) * 7.5 : 0;
    const curiousTwitch =
      this.curiousAmount > 0.05
        ? Math.sin(this.elapsed * 14.5) * 4.2 * Math.min(1, this.curiousAmount)
        : 0;
    const swayAmp = (1.4 + this.typingEnergy * 2.2) * (1 - this.sleepAmount * 0.85);
    const gentleDrift = Math.sin(this.elapsed * (0.9 + this.typingEnergy * 1.4)) * swayAmp;
    const tailProfile = getCatProfile(this.customSkin.id).tail;
    const seatedHip = projectPoint(bodyMatrix(pose, 0), 30, 149);
    const prone = smoothstep(0.08, 0.92, pose.sleep);
    const tucked = pose.rest ?? 0;
    const { x: anchorX, y: anchorY } = pose.sleepAnchor;
    const blend = (from: number, to: number, amount: number) => from + (to - from) * amount;
    const hip = {
      x: blend(seatedHip.x, anchorX + blend(93, 79, tucked), prone),
      y: blend(seatedHip.y, anchorY + blend(-39, -32, tucked) + pose.breath * 0.42, prone),
    };
    const startX = hip.x;
    const startY = hip.y;
    const delayedTurn = this.tailLag.x;
    let restCp1X = startX + 53 * tailProfile.reach;
    let restCp1Y = startY + 26 + delayedTurn * 7;
    let restCp2X = startX + (81 + 27 * tailProfile.hook) * tailProfile.reach - delayedTurn * 11;
    let restCp2Y = startY - 25 * tailProfile.rise + gentleDrift * 0.5;
    let restEndX = startX + 81 * tailProfile.reach - delayedTurn * 13;
    let restEndY = startY - 54 * tailProfile.rise + gentleDrift + tailFlick + curiousTwitch - pose.stretch * 14;

    // Blue-gray dozes sitting up, with its tail resting on the desk.
    if (this.customSkin.id === 'blue-gray') {
      const sl = this.sleepAmount;
      restCp1X = blend(restCp1X, startX + 40, sl);
      restCp1Y = blend(restCp1Y, startY + 7, sl);
      restCp2X = blend(restCp2X, startX + 66, sl);
      restCp2Y = blend(restCp2Y, startY + 29, sl);
      restEndX = blend(restEndX, startX + 36, sl);
      restEndY = blend(restEndY, startY + 28, sl);
    }

    // Grumpy 3-beat desk-thump pose when cross (lifts up smoothly, slams down onto desk!)
    const r = Math.max(0, Math.min(1, this.catTail.reach));
    const smoothR = r * r * (3 - 2 * r) * (1 - prone);
    const thumpBlend = this.crossAmount * (1 - smoothR);
    if (thumpBlend > 0.01) {
      const lift = this.thumpLift;
      const lash = this.thumpLash;
      const maxEdge = this.logicalW - 18;
      const thCp1X = Math.min(maxEdge, startX + 36);
      const thCp1Y = startY + 14 - lift * 16;
      const thCp2X = Math.min(maxEdge, startX + 64 - lift * 10);
      const thCp2Y = startY + 24 - lift * 52;
      const thEndX = Math.min(maxEdge, startX + 78 - lift * 16 + lash * 6);
      const thEndY = startY + 30 - lift * 76;
      restCp1X += (thCp1X - restCp1X) * thumpBlend;
      restCp1Y += (thCp1Y - restCp1Y) * thumpBlend;
      restCp2X += (thCp2X - restCp2X) * thumpBlend;
      restCp2Y += (thCp2Y - restCp2Y) * thumpBlend;
      restEndX += (thEndX - restEndX) * thumpBlend;
      restEndY += (thEndY - restEndY) * thumpBlend;
    }

    const patEndX = this.catTail.tipX;
    const patEndY = this.catTail.tipY - this.catTail.hover - 2;
    const maxEdgeX = this.logicalW - 14;
    // Near-right keys keep the iconic high swan-neck arch; far-left keys sweep smoothly around the
    // right hip and glide across the front keyboard deck below the cat's belly (zero body clipping!).
    const crossLeft = Math.max(0, Math.min(1, (startX - 10 - patEndX) / (this.kbWidth * 0.65)));
    const nearCp1X = Math.min(maxEdgeX, Math.max(startX + 44, patEndX + 32));
    const nearCp1Y = startY - 12 - this.catTail.hover * 0.35;
    const nearCp2X = Math.min(maxEdgeX, Math.max(startX + 54, patEndX + 40));
    const nearCp2Y = Math.min(startY + 24, (startY + patEndY) * 0.5 - 30 - this.catTail.hover * 0.55);

    const farCp1X = Math.min(maxEdgeX, startX + 56);
    const farCp1Y = startY + 36 - this.catTail.hover * 0.25;
    const farCp2X = (startX + patEndX) * 0.5 + 24;
    const farCp2Y = Math.max(this.kbCenterY - this.kbHeight * 0.34, patEndY - 22 - this.catTail.hover * 0.45);

    const patCp1X = nearCp1X + (farCp1X - nearCp1X) * crossLeft;
    const patCp1Y = nearCp1Y + (farCp1Y - nearCp1Y) * crossLeft;
    const patCp2X = nearCp2X + (farCp2X - nearCp2X) * crossLeft;
    const patCp2Y = nearCp2Y + (farCp2Y - nearCp2Y) * crossLeft;

    // The tail follows the body down the right flank and curls across the keys.
    // On a thump, let it briefly uncoil and then return to the same landing spot.
    const beat = this.thumpPhase % 4;
    const thump = this.crossAmount * (1 - smoothstep(2.78, 3.05, beat)) *
      Math.max(smoothstep(0.12, 0.65, this.thumpLift), 1 - smoothstep(0, 140, now - this.lastSlamAt));
    const coil = smoothstep(0.19, 0.92, pose.sleep) * (1 - thump * 0.94);
    const nearSide = Math.min(this.logicalW - 25, anchorX + 143 - tucked * 12);
    const bend = { x: nearSide, y: anchorY + 16 - tucked * 3 };
    const hook = { x: anchorX + 16, y: anchorY + 48 - tucked * 7 };
    const tip = { x: anchorX + 28 - tucked * 5, y: anchorY + 13 - tucked * 2 + pose.breath * 0.45 };
    const cp1X = restCp1X + (patCp1X - restCp1X) * smoothR;
    const cp1Y = restCp1Y + (patCp1Y - restCp1Y) * smoothR;
    const cp2X = restCp2X + (patCp2X - restCp2X) * smoothR;
    const cp2Y = restCp2Y + (patCp2Y - restCp2Y) * smoothR;
    const endX = restEndX + (patEndX - restEndX) * smoothR;
    const endY = restEndY + (patEndY - restEndY) * smoothR;
    return {
      root: hip,
      bend: { x: blend(cp1X, bend.x, coil), y: blend(cp1Y, bend.y, coil) },
      hook: { x: blend(cp2X, hook.x, coil), y: blend(cp2Y, hook.y, coil) },
      tip: { x: blend(endX, tip.x, coil), y: blend(endY, tip.y, coil) },
      frontFrom: coil > 0.74 ? blend(1, 0.30, smoothstep(0.74, 0.98, coil)) : undefined,
    };
  }

  private getCoffeeMugPosition(): Vec2 {
    return this.keyboardLayout === '108'
      ? { x: 85, y: 280 + this.deskHopY }
      : { x: 85, y: 301 + this.deskHopY };
  }

  private drawDeskCoffee(ctx: CanvasRenderingContext2D, now: number, coffee: CoffeePose | null): void {
    const mug = this.getCoffeeMugPosition();
    ctx.save();
    if (coffee) {
      // Clip to the logical stage even if the OBS or browser viewport is wider.
      ctx.beginPath();
      ctx.rect(0, 0, this.logicalW, this.logicalH);
      ctx.clip();
      ctx.translate(mug.x + coffee.cupX, mug.y + coffee.cupY);
      ctx.rotate(coffee.cupAngle);
      ctx.globalAlpha = coffee.cupOpacity;
    } else {
      ctx.translate(mug.x, mug.y);
    }
    drawCoffeeMug(ctx, now);
    ctx.restore();
  }

  private drawMiniMouse(ctx: CanvasRenderingContext2D): void {
    const mx = this.mouseBaseX + this.mouseOffsetX;
    const my = this.mouseBaseY + this.mouseOffsetY + this.deskHopY * 1.35;
    const rx = 18.5;
    const ry = 23.0;
    const lPress = this.mouseLeftPress;
    const rPress = this.mouseRightPress;
    const mPress = Math.max(this.mouseMiddlePress, this.mouseScrollFlash);
    const colors = this.getMouseButtonColors();

    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(0.34);

    // Soft 3D base rim / drop shadow
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
    ctx.shadowBlur = 7;
    ctx.shadowOffsetY = 3.5;
    ctx.fillStyle = '#c8cac4';
    ctx.beginPath();
    ctx.ellipse(0, 1.8, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Main mouse palm shell (rear/palm at TOP closest to cat; split L/R buttons at BOTTOM pointing away from cat)
    const palmGrad = ctx.createLinearGradient(0, -ry, 0, 2);
    palmGrad.addColorStop(0.0, '#ecece7');
    palmGrad.addColorStop(1.0, '#f4f4f0');
    ctx.fillStyle = palmGrad;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();

    // Clip inside mouse silhouette to render strictly separated Left / Right front button plates!
    const isCatFacing = this.keyboardOrientation === 'cat';
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(0, 0, rx - 0.5, ry - 0.5, 0, 0, Math.PI * 2);
    ctx.clip();

    // Orientation-aware button/wheel geometry:
    // - 'cat' (180°): palm at TOP, buttons at BOTTOM, L = +X (inner), R = -X (outer)
    // - 'viewer' (0°): buttons at TOP, palm at BOTTOM, L = -X (left), R = +X (right)
    ctx.save();
    if (!isCatFacing) {
      ctx.scale(-1, -1);
    }

    const traceSeam = () => {
      ctx.moveTo(-rx - 2, -0.8);
      ctx.quadraticCurveTo(0, 1.8, rx + 2, -0.8);
    };

    // 1) Left Mouse Button plate (+X half in local coords -> inner-bottom in cat mode, top-left in viewer mode)
    ctx.beginPath();
    ctx.moveTo(0, 0.5);
    ctx.quadraticCurveTo(rx * 0.52, 0.4, rx + 2, -0.8);
    ctx.lineTo(rx + 2, ry + 2);
    ctx.lineTo(0, ry + 2);
    ctx.closePath();
    ctx.fillStyle = lPress > 0.08 ? colors.left : '#fafaf7';
    ctx.fill();
    if (lPress > 0.08) {
      ctx.fillStyle = `rgba(18, 22, 28, ${(0.18 * lPress).toFixed(3)})`;
      ctx.fillRect(0, -1, rx + 2, 3.8);
      ctx.fillRect(0, -1, 2.2, ry + 2);
    }

    // 2) Right Mouse Button plate (-X half in local coords -> outer-bottom in cat mode, top-right in viewer mode)
    ctx.beginPath();
    ctx.moveTo(-rx - 2, -0.8);
    ctx.quadraticCurveTo(-rx * 0.52, 0.4, 0, 0.5);
    ctx.lineTo(0, ry + 2);
    ctx.lineTo(-rx - 2, ry + 2);
    ctx.closePath();
    ctx.fillStyle = rPress > 0.08 ? colors.right : '#fafaf7';
    ctx.fill();
    if (rPress > 0.08) {
      ctx.fillStyle = `rgba(18, 22, 28, ${(0.18 * rPress).toFixed(3)})`;
      ctx.fillRect(-rx - 2, -1, rx + 2, 3.8);
      ctx.fillRect(-2.2, -1, 2.2, ry + 2);
    }

    // Crisp horizontal palm-to-button seam & vertical center L/R split line
    ctx.strokeStyle = 'rgba(42, 45, 52, 0.56)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    traceSeam();
    ctx.stroke();

    ctx.strokeStyle = 'rgba(42, 45, 52, 0.66)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(0, 0.6);
    ctx.lineTo(0, ry + 1);
    ctx.stroke();

    // Recessed scroll wheel housing + interactive wheel (middle click & scroll glow)
    ctx.fillStyle = '#2d2f36';
    this.roundRect(ctx, -2.5, 4.2, 5.0, 9.4, 2.5);
    ctx.fill();

    ctx.fillStyle = mPress > 0.12 ? colors.middle : '#6b6f78';
    this.roundRect(ctx, -1.7, 5.0 + this.mouseMiddlePress * 0.8, 3.4, 7.6, 1.7);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(-1.0, 8.8 + this.mouseMiddlePress * 0.8);
    ctx.lineTo(1.0, 8.8 + this.mouseMiddlePress * 0.8);
    ctx.stroke();

    ctx.restore(); // end local orientation transform

    // Always draw upright crisp L / R button legends in unobstructed front tips!
    ctx.font = '800 7.6px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const lx = isCatFacing ? 7.4 : -7.4;
    const rxLbl = isCatFacing ? -7.4 : 7.4;
    const lyBase = isCatFacing ? 14.0 : -14.0;
    const pressDir = isCatFacing ? 0.9 : -0.9;
    ctx.fillStyle = lPress > 0.12 ? '#14161a' : 'rgba(72, 76, 86, 0.56)';
    ctx.fillText('L', lx, lyBase + lPress * pressDir);
    ctx.fillStyle = rPress > 0.12 ? '#ffffff' : 'rgba(72, 76, 86, 0.56)';
    ctx.fillText('R', rxLbl, lyBase + rPress * pressDir);

    ctx.restore(); // end mouse clip

    // Crisp outer silhouette stroke
    ctx.strokeStyle = '#2b2d34';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();
  }

  private drawKeyboard(ctx: CanvasRenderingContext2D): void {
    const layout = getKeyboardLayout(this.keyboardLayout);
    const isCatFacing = this.keyboardOrientation === 'cat';
    const is108 = this.keyboardLayout === '108';
    const padX = 7;
    const padY = 6;
    const innerW = this.kbWidth - padX * 2;
    const innerH = this.kbHeight - padY * 2;

    ctx.save();
    ctx.translate(this.kbCenterX, this.kbCenterY + this.kbBounce * 1.1 + this.deskHopY);
    ctx.rotate(this.kbTiltRad);

    // True 3D desk trapezoid perspective: far edge (top) is narrower, near edge (bottom) is wider,
    // cleanly re-projected for BOTH cat-facing (Spacebar at narrow top) and viewer-facing (Esc/F-row at narrow top)!
    const topHalfW = (this.kbWidth * 0.955) / 2;
    const botHalfW = (this.kbWidth * 1.035) / 2;
    const halfH = this.kbHeight / 2;
    const rowH = innerH / layout.totalRows;
    const unitW = innerW / layout.totalUnits;
    const gap = is108 ? 0.85 : 0.9;

    const drawSingleKey = (
      targetCtx: CanvasRenderingContext2D,
      key: KeySpec,
      press: number,
      isTailSelected: boolean,
      isTailHovered: boolean,
      pickerAccentTop: string,
      pickerAccentSide: string,
    ) => {
      const rY = key.rowY ?? key.row;
      const rSpan = key.rowSpan ?? 1;
      const screenRowTop = isCatFacing ? layout.totalRows - (rY + rSpan) : rY;
      const screenUStart = isCatFacing
        ? layout.totalUnits - (key.uStart + key.uWidth)
        : key.uStart;

      const rowCenterFrac = (screenRowTop + rSpan * 0.5) / layout.totalRows;
      const depthScale = 0.94 + rowCenterFrac * 0.09;

      const rawX = -innerW / 2 + screenUStart * unitW + gap * 0.5;
      const rawW = key.uWidth * unitW - gap;
      const x = rawX * depthScale;
      const w = rawW * depthScale;
      const y = -innerH / 2 + screenRowTop * rowH + gap * 0.5 + press * 2.0;
      const h = rSpan * rowH - gap - 0.8;

      let topColor = '#f8f8f5';
      let sideColor = '#d0d2cc';
      if (press > 0.14) {
        topColor = this.customSkin.accentColor;
        sideColor = this.customSkin.accentSideColor;
      } else if (isTailSelected) {
        topColor = pickerAccentTop;
        sideColor = pickerAccentSide;
      } else if (key.accent === 'orange') {
        topColor = '#f4a524';
        sideColor = '#c27a10';
      } else if (key.accent === 'mod') {
        topColor = '#efefeb';
        sideColor = '#c7c9c3';
      }

      // When overdrawing an animated key onto the cached base, paint the inner keybed strip behind it
      if (press > 0.01) {
        targetCtx.fillStyle = '#d4d6d1';
        targetCtx.fillRect(x - 0.4, -innerH / 2 + screenRowTop * rowH + gap * 0.5 - 0.4, w + 0.8, h + 3.8);
      }

      targetCtx.fillStyle = sideColor;
      this.roundRect(targetCtx, x, y + 1.4, w, h, 1.8);
      targetCtx.fill();

      targetCtx.fillStyle = topColor;
      this.roundRect(targetCtx, x, y, w, h - 0.9, 1.8);
      targetCtx.fill();

      if (isTailHovered) {
        targetCtx.save();
        targetCtx.strokeStyle = isTailSelected ? '#111214' : pickerAccentTop;
        targetCtx.lineWidth = 1.65;
        this.roundRect(targetCtx, x - 0.3, y - 0.3, w + 0.6, h - 0.3, 2.0);
        targetCtx.stroke();
        targetCtx.restore();
      } else if (isTailSelected) {
        targetCtx.save();
        targetCtx.strokeStyle = 'rgba(17, 18, 20, 0.55)';
        targetCtx.lineWidth = 0.85;
        this.roundRect(targetCtx, x + 0.25, y + 0.25, w - 0.5, h - 1.4, 1.6);
        targetCtx.stroke();
        targetCtx.restore();
      }

      const legend = key.id === 'space' ? (isTailSelected ? '␣' : '') : key.id === 'esc' ? 'Esc' : key.label;
      if (legend) {
        const isWideWord = legend.length >= 3;
        const fontSize = is108
          ? isWideWord
            ? 5.0
            : legend.length === 2
              ? 5.8
              : 7.2
          : isWideWord
            ? 5.6
            : legend.length === 2
              ? 6.4
              : 7.8;
        targetCtx.save();
        targetCtx.translate(x + w * 0.5, y + (h - 0.9) * 0.50);
        if (isCatFacing) {
          targetCtx.rotate(Math.PI);
        }
        targetCtx.font = `700 ${fontSize}px "Segoe UI", system-ui, sans-serif`;
        targetCtx.fillStyle = press > 0.14 || isTailSelected
          ? '#111214'
          : key.accent === 'orange'
            ? '#ffffff'
            : '#2c2f36';
        targetCtx.textAlign = 'center';
        targetCtx.textBaseline = 'middle';
        targetCtx.fillText(legend, 0, 0);
        targetCtx.restore();
      }
    };

    const pickerAccentTop = this.customSkin.accentColor;
    const pickerAccentSide = this.customSkin.accentSideColor;

    if (!this.tailPickerActive) {
      // Cache the entire static keyboard (chassis + Gaussian shadowBlur + all 65/108 unpressed keycaps & legends)
      // on an offscreen canvas so each active frame is just 1 drawImage() + 0-3 pressed keys!
      const { uniformScale } = this.getViewportTransform();
      const cacheScale = Math.min(2.5, Math.max(0.5, Math.ceil(uniformScale * 2) / 2));
      const padMargin = 20;
      const cacheLogW = Math.ceil(botHalfW * 2 + padMargin * 2);
      const cacheLogH = Math.ceil(this.kbHeight + padMargin * 2);
      const nextKey = `${this.keyboardLayout}|${this.keyboardOrientation}|${this.kbWidth}|${this.kbHeight}|${cacheScale}`;

      if (!this.kbCacheCanvas || this.kbCacheKey !== nextKey) {
        if (!this.kbCacheCanvas) this.kbCacheCanvas = document.createElement('canvas');
        this.kbCacheCanvas.width = Math.round(cacheLogW * cacheScale);
        this.kbCacheCanvas.height = Math.round(cacheLogH * cacheScale);
        const cg = this.kbCacheCanvas.getContext('2d');
        if (cg) {
          cg.clearRect(0, 0, this.kbCacheCanvas.width, this.kbCacheCanvas.height);
          cg.save();
          cg.scale(cacheScale, cacheScale);
          cg.translate(cacheLogW * 0.5, cacheLogH * 0.5);

          cg.save();
          cg.shadowColor = 'rgba(0, 0, 0, 0.34)';
          cg.shadowBlur = 11;
          cg.shadowOffsetY = 5;
          cg.fillStyle = '#191a1e';
          this.trapezoidPath(cg, topHalfW, botHalfW, -halfH + 3.5, halfH + 5.5, 6.5);
          cg.fill();
          cg.restore();

          cg.fillStyle = '#24262c';
          cg.strokeStyle = '#363840';
          cg.lineWidth = 1.1;
          this.trapezoidPath(cg, topHalfW, botHalfW, -halfH, halfH, 6.5);
          cg.fill();
          cg.stroke();

          cg.fillStyle = '#d4d6d1';
          this.trapezoidPath(cg, topHalfW - 5, botHalfW - 5, -halfH + 4, halfH - 4, 3.5);
          cg.fill();

          for (const key of layout.keys) {
            drawSingleKey(cg, key, 0, false, false, pickerAccentTop, pickerAccentSide);
          }
          cg.restore();
          this.kbCacheKey = nextKey;
        }
      }

      if (this.kbCacheCanvas) {
        ctx.drawImage(this.kbCacheCanvas, -cacheLogW * 0.5, -cacheLogH * 0.5, cacheLogW, cacheLogH);
        for (const key of layout.keys) {
          const anim = this.keyAnims.get(key.id);
          const press = anim ? anim.pressAmount : 0;
          if (press > 0.01) {
            drawSingleKey(ctx, key, press, false, false, pickerAccentTop, pickerAccentSide);
          }
        }
      }
    } else {
      // Interactive tail-picker mode: draw live highlights & hover outlines
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.34)';
      ctx.shadowBlur = 11;
      ctx.shadowOffsetY = 5;
      ctx.fillStyle = '#191a1e';
      this.trapezoidPath(ctx, topHalfW, botHalfW, -halfH + 3.5, halfH + 5.5, 6.5);
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = '#24262c';
      ctx.strokeStyle = pickerAccentTop;
      ctx.lineWidth = 2.0;
      this.trapezoidPath(ctx, topHalfW, botHalfW, -halfH, halfH, 6.5);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#d4d6d1';
      this.trapezoidPath(ctx, topHalfW - 5, botHalfW - 5, -halfH + 4, halfH - 4, 3.5);
      ctx.fill();

      const selectedTailKeys = this.tailPickerSelection ?? this.tailKeyIdSet;
      for (const key of layout.keys) {
        const anim = this.keyAnims.get(key.id);
        const press = anim ? anim.pressAmount : 0;
        const isTailSelected = selectedTailKeys.has(key.id);
        const isTailHovered = this.tailPickerHoverId === key.id;
        drawSingleKey(ctx, key, press, isTailSelected, isTailHovered, pickerAccentTop, pickerAccentSide);
      }
    }

    if (this.privacyClose > 0.08) {
      ctx.save();
      ctx.globalAlpha = this.privacyClose;
      ctx.fillStyle = 'rgba(15, 20, 32, 0.74)';
      this.trapezoidPath(ctx, topHalfW - 2, botHalfW - 2, -halfH + 1.5, halfH - 1.5, 5.5);
      ctx.fill();
      ctx.strokeStyle = 'rgba(244, 114, 182, 0.45)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.font = '700 11.5px "Segoe UI", "PingFang SC", sans-serif';
      ctx.fillStyle = '#fbcfe8';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const dots = performance.now() - this.privacyTypingAt < 350 ? ' • • •' : '';
      const label = '🔒 密码输入中 · 已隐藏按键';
      ctx.fillText(label + dots, 0, 0);
      ctx.restore();
    }

    ctx.restore();
  }

  private drawKeyBubbles(ctx: CanvasRenderingContext2D): void {
    const now = performance.now();

    for (const b of this.bubbles) {
      const age = now - b.createdAt;
      const t = Math.min(1, age / b.lifetime);

      let scale = 1;
      if (t < 0.11) {
        const p = t / 0.11;
        scale = 0.62 + Math.sin(p * Math.PI * 0.65) * 0.44;
      } else if (t > 0.76) {
        scale = 1 - ((t - 0.76) / 0.24) * 0.1;
      }
      const alpha = t < 0.72 ? 1 : Math.max(0, 1 - (t - 0.72) / 0.28);

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(b.x, b.y);
      ctx.rotate(b.rot);
      ctx.scale(scale, scale);

      ctx.font = '700 12px "Segoe UI", system-ui, sans-serif';
      const textW = ctx.measureText(b.label).width;
      const boxW = b.isSpace ? 40 : Math.max(24, textW + 13);
      const boxH = 24;
      const bx = -boxW / 2;
      const by = -boxH / 2;

      ctx.shadowColor = 'rgba(0, 0, 0, 0.22)';
      ctx.shadowBlur = 5;
      ctx.shadowOffsetY = 2;

      ctx.fillStyle = '#c8cac6';
      this.roundRect(ctx, bx, by + 2.2, boxW, boxH, 5.5);
      ctx.fill();

      ctx.shadowBlur = 0;
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = 'rgba(38, 40, 46, 0.42)';
      ctx.lineWidth = 1.05;
      this.roundRect(ctx, bx, by, boxW, boxH - 1.3, 5.5);
      ctx.fill();
      ctx.stroke();

      if (b.isSpace) {
        ctx.strokeStyle = '#222429';
        ctx.lineWidth = 1.55;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(-9, -1);
        ctx.lineTo(-9, 2.0);
        ctx.lineTo(9, 2.0);
        ctx.lineTo(9, -1);
        ctx.stroke();
      } else {
        ctx.fillStyle = '#1e2025';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(b.label, 0, -0.5);
      }

      ctx.restore();
    }
  }

  private drawMouseBadges(ctx: CanvasRenderingContext2D): void {
    const now = performance.now();
    for (let i = 0; i < this.mouseBadges.length; i++) {
      const b = this.mouseBadges[i];
      const t = Math.min(1, (now - b.createdAt) / b.lifetime);
      let scale = 1;
      if (t < 0.14) {
        scale = 0.65 + Math.sin((t / 0.14) * Math.PI * 0.65) * 0.42;
      } else if (t > 0.72) {
        scale = 1 - ((t - 0.72) / 0.28) * 0.12;
      }
      const alpha = t < 0.68 ? 1 : Math.max(0, 1 - (t - 0.68) / 0.32);
      const liftY = t * 14 + (this.mouseBadges.length - 1 - i) * 18;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(b.x, b.y - liftY);
      ctx.scale(scale, scale);

      const boxW = 34;
      const boxH = 19;
      const bx = -boxW / 2;
      const by = -boxH / 2;

      ctx.shadowColor = 'rgba(0, 0, 0, 0.24)';
      ctx.shadowBlur = 4;
      ctx.shadowOffsetY = 1.5;

      ctx.fillStyle = '#22242a';
      this.roundRect(ctx, bx, by + 1.6, boxW, boxH, 5);
      ctx.fill();

      ctx.shadowBlur = 0;
      ctx.fillStyle = b.color;
      ctx.strokeStyle = 'rgba(20, 22, 28, 0.45)';
      ctx.lineWidth = 1.0;
      this.roundRect(ctx, bx, by, boxW, boxH - 1.0, 5);
      ctx.fill();
      ctx.stroke();

      ctx.font = '800 9.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = b.label === '右键' && b.color === '#ff7b3b' ? '#ffffff' : '#14161a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.label, 0, -0.3);

      ctx.restore();
    }
  }

  private roundRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
  ): void {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  private trapezoidPath(
    ctx: CanvasRenderingContext2D,
    topHalfW: number,
    botHalfW: number,
    topY: number,
    botY: number,
    r: number,
  ): void {
    ctx.beginPath();
    ctx.moveTo(-topHalfW + r, topY);
    ctx.lineTo(topHalfW - r, topY);
    ctx.quadraticCurveTo(topHalfW, topY, topHalfW + 1, topY + r);
    ctx.lineTo(botHalfW, botY - r);
    ctx.quadraticCurveTo(botHalfW, botY, botHalfW - r, botY);
    ctx.lineTo(-botHalfW + r, botY);
    ctx.quadraticCurveTo(-botHalfW, botY, -botHalfW, botY - r);
    ctx.lineTo(-topHalfW - 1, topY + r);
    ctx.quadraticCurveTo(-topHalfW, topY, -topHalfW + r, topY);
    ctx.closePath();
  }
}
