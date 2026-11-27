import type { GifCatId } from '../electron/gifCats';

interface FaceProfile {
  // Horizontal landmarks and the lower contour in head coordinates.
  outline: readonly [temple: number, cheek: number, jaw: number, chin: number, crown: number];
  ears: readonly [spread: number, width: number, height: number, flare: number];
  eyes: readonly [spacing: number, height: number, size: number, aspect?: number];
  pupil?: readonly [widthRatio: number, heightRatio: number];
  muzzle: number;
  muzzleDepth?: number;
  cheekY?: number;
  earTip?: readonly [x: number, y: number];
}

interface CatProfile {
  face: FaceProfile;
  body?: readonly [torsoWidth: number, rumpWidth: number];
  paw: { width: number; length: number; markings?: 'mittens' | 'socks' | 'sock-mittens' };
  tail: {
    width: number;
    tipWidth: number;
    reach: number;
    rise: number;
    hook: number;
    bands?: readonly (readonly [start: number, end: number, color: 'stripe' | 'tip' | 'base'])[];
  };
}

// Neutral silhouettes taken from the reference's seated frames; movement is
// still shared, so each breed keeps its proportions through every pose.
const CAT_PROFILES: Record<GifCatId, CatProfile> = {
  black: {
    face: {
      outline: [36, 42.2, 24.5, 91, 27], ears: [25, .94, 1.05, .025], earTip: [2, -33],
      eyes: [17.8, 63, 10.8, .98], pupil: [.29, .76], cheekY: 69, muzzle: .8,
    },
    body: [.92, .91],
    paw: { width: 10.4, length: 8.6 },
    tail: { width: 16, tipWidth: 14, reach: 1, rise: 1.09, hook: 1.06 },
  },
  cow: {
    face: {
      outline: [36, 42.6, 24.4, 92, 30], ears: [24.5, .95, 1.0, .018], earTip: [1.2, -32],
      eyes: [17.8, 64, 10.8, 1.0], pupil: [.31, .78], cheekY: 70, muzzle: .88, muzzleDepth: .9,
    },
    body: [.91, .91],
    paw: { width: 11.2, length: 8.3, markings: 'mittens' },
    tail: { width: 16.4, tipWidth: 14.4, reach: 1.02, rise: 1.04, hook: .99 },
  },
  orange: {
    face: {
      outline: [36, 42.7, 23.4, 91, 25], ears: [24.5, 1.0, 1.06, .005], earTip: [.8, -32],
      eyes: [18.1, 61, 11, .97], pupil: [.32, .76], cheekY: 66, muzzle: .86, muzzleDepth: 1.04,
    },
    body: [.96, .94],
    paw: { width: 10.5, length: 8.5, markings: 'mittens' },
    tail: { width: 17.4, tipWidth: 15, reach: 1.02, rise: 1.08, hook: 1.04,
      bands: [[.31, .41, 'stripe'], [.53, .62, 'stripe'], [.72, .82, 'stripe'], [.89, 1, 'tip']] },
  },
  'blue-gray': {
    face: {
      outline: [37, 43, 24.6, 91, 25], ears: [25.3, 1.0, 1.09, .02], earTip: [1, -32],
      eyes: [18, 62, 10.7, .99], pupil: [.32, .77], cheekY: 69, muzzle: .88, muzzleDepth: 1.06,
    },
    body: [.94, .93],
    paw: { width: 10.8, length: 8.6, markings: 'mittens' },
    tail: { width: 16.6, tipWidth: 14.8, reach: .99, rise: 1.04, hook: 1.03 },
  },
  white: {
    face: {
      outline: [35, 40.8, 22.5, 91, 28], ears: [24.3, .92, 1.05, .018], earTip: [1, -32],
      eyes: [17.6, 63.5, 10.8, .99], pupil: [.30, .76], cheekY: 70, muzzle: .7,
    },
    body: [.89, .92],
    paw: { width: 10, length: 9.1 },
    tail: { width: 15, tipWidth: 13.5, reach: 1.01, rise: 1.12, hook: .96 },
  },
  calico: {
    face: {
      outline: [35, 40, 23, 89, 28], ears: [25.5, .95, 1.05, .035],
      eyes: [16.5, 61, 11.2, 1.02], pupil: [.66, .78], muzzle: .68,
      cheekY: 66, earTip: [1, -30],
    },
    body: [.77, .78],
    paw: { width: 10.2, length: 7.8 },
    tail: { width: 16.5, tipWidth: 15.3, reach: 1.11, rise: 1.08, hook: 1.13,
      bands: [[.39, .75, 'stripe'], [.75, 1, 'tip']] },
  },
  siamese: {
    face: {
      outline: [37, 42.3, 23, 91, 22], ears: [27.6, 1.17, .85, .065], earTip: [1.8, -35],
      eyes: [17.7, 62.5, 10.6, .98], pupil: [.31, .77], cheekY: 68, muzzle: .70,
    },
    body: [.94, .93],
    paw: { width: 10, length: 8.5, markings: 'socks' },
    tail: { width: 16.6, tipWidth: 15.5, reach: .97, rise: 1.05, hook: .97 },
  },
  ragdoll: {
    face: {
      outline: [37, 42.5, 24, 91, 24], ears: [27.3, 1.12, .94, .056], earTip: [1.6, -34],
      eyes: [17.8, 61.5, 11, .98], pupil: [.30, .76], cheekY: 67, muzzle: .83, muzzleDepth: 1.04,
    },
    body: [.93, .94],
    paw: { width: 10.7, length: 8.9, markings: 'sock-mittens' },
    tail: { width: 17.2, tipWidth: 16.2, reach: .97, rise: 1.10, hook: .98 },
  },
  devon: {
    face: {
      outline: [34.5, 40.5, 22, 90, 23], ears: [27, 1.18, 1.10, .18], earTip: [5, -32],
      eyes: [17.3, 61.5, 11.2, 1.02], pupil: [.29, .77], cheekY: 68, muzzle: .88, muzzleDepth: 1,
    },
    body: [.85, .91],
    paw: { width: 9.5, length: 9.2, markings: 'mittens' },
    tail: { width: 15.5, tipWidth: 14.4, reach: 1.0, rise: .98, hook: 1.05 },
  },
  'silver-tabby': {
    face: {
      outline: [36, 43, 24, 91, 25], ears: [25.2, 1.01, 1.07, .032], earTip: [1.1, -33],
      eyes: [18, 62, 10.8, .98], pupil: [.30, .78], cheekY: 70, muzzle: .90, muzzleDepth: 1.02,
    },
    body: [.94, .95],
    paw: { width: 10.9, length: 8.6, markings: 'mittens' },
    tail: { width: 17.2, tipWidth: 15.3, reach: .99, rise: 1.08, hook: 1.05,
      bands: [[.34, .48, 'stripe'], [.58, .73, 'stripe'], [.84, 1, 'tip']] },
  },
  'brown-tabby': {
    face: {
      outline: [37, 42.8, 23.8, 91, 26], ears: [25.1, 1.01, 1.02, .026], earTip: [1.1, -32],
      eyes: [18, 63, 10.8, .98], pupil: [.28, .79], cheekY: 70, muzzle: .89, muzzleDepth: 1.02,
    },
    body: [.94, .94],
    paw: { width: 10.7, length: 8.7, markings: 'mittens' },
    tail: { width: 17.0, tipWidth: 15.4, reach: 1.0, rise: 1.03, hook: 1.01,
      bands: [[.32, .43, 'stripe'], [.51, .63, 'stripe'], [.70, .80, 'stripe'], [.89, 1, 'tip']] },
  },
};

export function getCatProfile(id: string): CatProfile {
  return Object.hasOwn(CAT_PROFILES, id) ? CAT_PROFILES[id as GifCatId] : CAT_PROFILES.black;
}
