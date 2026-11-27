import type { Cat } from './types.js';

export const GIF_CATS = [
  {
    id: 'black', name: '黑猫', emoji: '🐈‍⬛',
    furColor: '#141414', eyeColorTop: '#dfb94b', eyeColorBottom: '#d9b449',
    earInnerColor: '#211b1a', outlineColor: '#fcfbf6', legLineColor: '#655f57',
    pupilColor: '#070808', eyeCatchlight: true, accentColor: '#efc766',
  },
  {
    id: 'cow', name: '奶牛猫', emoji: '🐈‍⬛', pattern: 'tuxedo',
    furColor: '#181818', bellyBibColor: '#f6f5f0', foreheadBridgeColor: '#f6f5f0', pawColor: '#f6f5f0',
    earInnerColor: '#392d2d', noseColor: '#deb678', mouthColor: '#8d806c', outlineColor: '#fdfcf7',
    eyeColorTop: '#97c857', eyeColorBottom: '#91c054', pupilColor: '#0c0c0d', eyeCatchlight: true,
    accentColor: '#bbd878',
  },
  {
    id: 'orange', name: '橘猫', emoji: '🐈', pattern: 'tabby',
    furColor: '#f1a45b', stripeColor: '#cf732d', bellyBibColor: '#fff1dc',
    foreheadBridgeColor: '#fff1dc', pawColor: '#fff1dc', earInnerColor: '#f7b9a8',
    tailTipColor: '#cf732d', outlineColor: '#fcf3e3', legLineColor: '#bf783b',
    noseColor: '#f19e6b', mouthColor: '#94806b', blushColor: 'transparent', whiskerColor: '#fff0d8',
    eyeColorTop: '#94c255', eyeColorBottom: '#8fc355', pupilColor: '#121313', accentColor: '#f1af57',
  },
  {
    id: 'blue-gray', name: '蓝灰猫', emoji: '🐱',
    furColor: '#99a6b8', furSecondaryColor: '#8894a3', bellyBibColor: '#b5c0ce', pawColor: '#c9d1dc',
    foreheadBridgeColor: '#c9d1dc', earInnerColor: '#d9b8bf', noseColor: '#7c8793',
    mouthColor: '#676f78', blushColor: 'transparent', whiskerColor: '#e2e8eb', outlineColor: '#fafaf7',
    legLineColor: '#7c8793', eyeColorTop: '#db7a2d', eyeColorBottom: '#d6772d', pupilColor: '#121313',
    accentColor: '#a1c4e0',
  },
  {
    id: 'white', name: '白猫', emoji: '🐱',
    furColor: '#f8f8f0', outlineColor: '#857667', legLineColor: '#b8ac9e', earInnerColor: '#f7bec2',
    noseColor: '#e3ba9f', mouthColor: '#9e8f7b', blushColor: '#f7bec2',
    eyeColorTop: '#71b4e7', eyeColorBottom: '#65ace1', pupilColor: '#121312', accentColor: '#9ed4ee',
  },
  {
    id: 'calico', name: '三花猫', emoji: '🐈', pattern: 'calico',
    furColor: '#f8f8f0', maskColor: '#eb9c4f', calicoPatchColor: '#372e29',
    earInnerColor: '#f4bbb5', tailColor: '#372e29', tailTipColor: '#eb9c4f', tailStripes: true,
    stripeColor: '#372e29', outlineColor: '#8b7c6d', legLineColor: '#b5a693',
    noseColor: '#efaf97', mouthColor: '#987763', blushColor: '#f4bbb5', whiskerColor: '#b7ac94',
    eyeColorTop: '#d8b246', eyeColorBottom: '#dbb347', pupilColor: '#141414',
    eyeRimColor: 'transparent', squintColor: '#756658', accentColor: '#eb9c4f',
  },
  {
    id: 'siamese', name: '暹罗猫', emoji: '🐱', pattern: 'siamese',
    furColor: '#f1e6d4', maskColor: '#583d2f', earOuterColor: '#583d2f', earTipColor: '#553829',
    earInnerColor: '#7a5c4c', tailColor: '#583d2f', tailTipColor: '#583d2f', pawColor: '#583d2f',
    noseColor: '#35251d', mouthColor: '#211f1c', outlineColor: '#8f7a67', legLineColor: '#9c856e',
    blushColor: '#af6b63', whiskerColor: '#f9eedb', squintColor: '#82c5e9',
    eyeColorTop: '#73b5e7', eyeColorBottom: '#6bafe3', accentColor: '#a4d1e8',
  },
  {
    id: 'ragdoll', name: '布偶猫', emoji: '🐱', pattern: 'bicolor',
    furColor: '#f5eee4', bellyBibColor: '#fcf9f4', maskColor: '#795947', foreheadBridgeColor: '#fcf9f4',
    earOuterColor: '#795947', earTipColor: '#785846', earInnerColor: '#a8806f',
    tailColor: '#795947', tailTipColor: '#795947', tailFluffy: true, pawColor: '#fcf9f4',
    noseColor: '#cdb998', mouthColor: '#88735b', outlineColor: '#8e7e6d', legLineColor: '#a5907b',
    blushColor: 'transparent', eyeColorTop: '#71b5e8', eyeColorBottom: '#6bafe3', pupilColor: '#161717',
    accentColor: '#8ac6eb',
  },
  {
    id: 'devon', name: '德文卷毛猫', emoji: '🐱',
    furColor: '#c5b7c1', furSecondaryColor: '#c2b4c0', foreheadBridgeColor: '#e5dce2',
    earInnerColor: '#f2bcc6', noseColor: '#d5a8b0', mouthColor: '#85827d', pawColor: '#e5dce2',
    outlineColor: '#fdfdfd', legLineColor: '#a59ca1', blushColor: '#d09ba5', whiskerColor: '#f9f4f0',
    eyeColorTop: '#e1b94d', eyeColorBottom: '#deb54d', eyeRimColor: 'transparent',
    pupilColor: '#111111', accentColor: '#dbc4dc',
  },
  {
    id: 'silver-tabby', name: '美短银虎斑', emoji: '🐱', pattern: 'tabby',
    furColor: '#cdd3d8', bellyBibColor: '#eaeded', foreheadBridgeColor: '#f2f4f4',
    stripeColor: '#50555c', tailTipColor: '#50555c', earInnerColor: '#eebcc0',
    pawColor: '#eaeded', outlineColor: '#fbfcfc', legLineColor: '#91989e',
    noseColor: '#eeb593', mouthColor: '#7c7e7f', blushColor: 'transparent', whiskerColor: '#fbfcfc',
    eyeColorTop: '#94c356', eyeColorBottom: '#90c151', pupilColor: '#131414', accentColor: '#b9cf98',
  },
  {
    id: 'brown-tabby', name: '狸花猫', emoji: '🐱', pattern: 'tabby',
    furColor: '#c19b6c', bellyBibColor: '#e2ceb1', foreheadBridgeColor: '#f0e5d0',
    stripeColor: '#694e37', tailTipColor: '#694e37', earInnerColor: '#e2ad98',
    pawColor: '#f0e5d0', outlineColor: '#fefdf9', legLineColor: '#917150',
    noseColor: '#ae895e', mouthColor: '#7e6a55', blushColor: 'transparent', whiskerColor: '#fefdf9',
    eyeColorTop: '#91c454', eyeColorBottom: '#92c054', pupilColor: '#0f0f10', accentColor: '#d5b180',
  },
] as const satisfies readonly Cat[];

export type GifCatId = typeof GIF_CATS[number]['id'];

export function gifCat(id: string): Cat {
  const mappedId = id === 'ink-cow' ? 'cow' : id;
  return GIF_CATS.find(cat => cat.id === mappedId) ?? GIF_CATS[0];
}
