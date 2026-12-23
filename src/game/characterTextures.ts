import * as THREE from 'three';
import type { CharacterAppearance } from '../types/game';

let sharedToonGradient: THREE.DataTexture | null = null;
let sharedShadowTexture: THREE.CanvasTexture | null = null;
let sharedFabricBump: THREE.CanvasTexture | null = null;
let sharedLeatherBump: THREE.CanvasTexture | null = null;
let sharedHairBump: THREE.CanvasTexture | null = null;
let sharedMetalBump: THREE.CanvasTexture | null = null;

export function getToonGradientMap(): THREE.DataTexture {
  if (sharedToonGradient) return sharedToonGradient;
  const data = new Uint8Array([82, 148, 212, 255]);
  const tex = new THREE.DataTexture(data, 4, 1, THREE.RedFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  sharedToonGradient = tex;
  return tex;
}

export function getContactShadowTexture(): THREE.CanvasTexture {
  if (sharedShadowTexture) return sharedShadowTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  grad.addColorStop(0, 'rgba(8, 13, 24, 0.56)');
  grad.addColorStop(0.55, 'rgba(8, 13, 24, 0.24)');
  grad.addColorStop(1, 'rgba(8, 13, 24, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  sharedShadowTexture = tex;
  return tex;
}

/** Fine diagonal twill cloth weave bump map for tactical Resonator coats & fabrics */
export function getFabricBumpTexture(): THREE.CanvasTexture {
  if (sharedFabricBump) return sharedFabricBump;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 128, 128);

  for (let y = 0; y < 128; y += 2) {
    for (let x = 0; x < 128; x += 2) {
      const twill = ((x + y) % 8) < 4 ? 148 : 112;
      const micro = ((x * 17 + y * 31) % 19) - 9;
      const v = Math.max(0, Math.min(255, twill + micro));
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(x, y, 2, 2);
    }
  }
  // Subtle panel seam stitch lines
  ctx.strokeStyle = 'rgba(40,40,40,0.45)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0, 64);
  ctx.lineTo(128, 64);
  ctx.moveTo(64, 0);
  ctx.lineTo(64, 128);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  sharedFabricBump = tex;
  return tex;
}

/** Fine pebbled leather grain bump map for boots, gloves, belts, and straps */
export function getLeatherBumpTexture(): THREE.CanvasTexture {
  if (sharedLeatherBump) return sharedLeatherBump;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#7e7e7e';
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 650; i++) {
    const x = (i * 53) % 128;
    const y = (i * 97 + Math.floor(i / 17) * 11) % 128;
    const r = 1.2 + (i % 3) * 0.7;
    const shade = 104 + (i % 5) * 12;
    ctx.fillStyle = `rgba(${shade},${shade},${shade},0.6)`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  sharedLeatherBump = tex;
  return tex;
}

/** Silky vertical hair strand fiber bump map */
export function getHairStrandBumpTexture(): THREE.CanvasTexture {
  if (sharedHairBump) return sharedHairBump;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 128, 256);

  for (let x = 0; x < 128; x++) {
    const wave = Math.sin(x * 0.65) * 28 + Math.sin(x * 1.9 + 1.2) * 18;
    const v = Math.max(40, Math.min(220, Math.round(128 + wave)));
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x, 0, 1, 256);
  }
  // Soft horizontal specular band hint
  const sheen = ctx.createLinearGradient(0, 0, 0, 256);
  sheen.addColorStop(0, 'rgba(20,20,20,0.22)');
  sheen.addColorStop(0.35, 'rgba(255,255,255,0.28)');
  sheen.addColorStop(0.52, 'rgba(255,255,255,0.06)');
  sheen.addColorStop(1, 'rgba(30,30,30,0.18)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, 128, 256);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  sharedHairBump = tex;
  return tex;
}

/** Brushed titanium/gold micro-grain bump map for armor plates & weapons */
export function getBrushedMetalBumpTexture(): THREE.CanvasTexture {
  if (sharedMetalBump) return sharedMetalBump;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y++) {
    const v = 114 + ((y * 29) % 28);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(0, y, 128, 1);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  sharedMetalBump = tex;
  return tex;
}

/**
 * High-resolution 1024x512 (exact 2:1 equirectangular aspect ratio) seamless spherical head skin
 * + semi-realistic anime face texture.
 * Exact 2:1 aspect guarantees ZERO horizontal stretching on SphereGeometry UVs!
 * With phiStart = -Math.PI/2, +Z front sits cleanly at u = 0.5 (x = 512).
 */
export function createRealisticHeadSkinTexture(
  skinTone: string,
  eyeColor: string,
  eyeStyle: CharacterAppearance['eyeStyle'],
  hairColor: string,
  eyeColorSecondary?: string,
): THREE.CanvasTexture {
  const W = 1024;
  const H = 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;

  const baseCol = new THREE.Color(skinTone);
  // Slightly richer warm undertone so skin never washes out under ACES filmic lighting
  baseCol.multiply(new THREE.Color(0.96, 0.92, 0.90));
  const warmShadow = baseCol.clone().multiply(new THREE.Color(0.82, 0.70, 0.66));
  const deepShadow = baseCol.clone().multiply(new THREE.Color(0.68, 0.54, 0.50));
  const softBlush = baseCol.clone().lerp(new THREE.Color('#e06875'), 0.48);
  const browCol = new THREE.Color(hairColor).multiplyScalar(0.65);
  const irisColPrimary = new THREE.Color(eyeColor);
  const irisColSecondary = new THREE.Color(eyeColorSecondary || eyeColor);

  const rgba = (col: THREE.Color, a: number) =>
    `rgba(${Math.round(col.r * 255)},${Math.round(col.g * 255)},${Math.round(col.b * 255)},${a})`;

  // Fill natural warm skin base
  ctx.fillStyle = `#${baseCol.getHexString()}`;
  ctx.fillRect(0, 0, W, H);

  // Sculpted ambient skin lighting gradient (subtle forehead highlight, warm underside chin/neck AO)
  const skinShade = ctx.createLinearGradient(0, 0, 0, H);
  skinShade.addColorStop(0, rgba(warmShadow, 0.16));
  skinShade.addColorStop(0.45, 'rgba(255,244,234,0.06)');
  skinShade.addColorStop(0.68, rgba(warmShadow, 0.12));
  skinShade.addColorStop(0.82, rgba(warmShadow, 0.36));
  skinShade.addColorStop(1, rgba(deepShadow, 0.55));
  ctx.fillStyle = skinShade;
  ctx.fillRect(0, 0, W, H);

  const cx = 512;
  const eyeY = 268;
  const eyeSep = 56; // Harmonious semi-realistic anime eye spacing (Wuthering Waves / FF7R ratio)

  // Soft facial contouring: subtle temple & jaw perimeter shading for 3D sculptural roundness
  const jawShadeL = ctx.createRadialGradient(cx - 110, eyeY + 50, 10, cx - 110, eyeY + 50, 88);
  jawShadeL.addColorStop(0, rgba(warmShadow, 0.28));
  jawShadeL.addColorStop(1, rgba(warmShadow, 0));
  ctx.fillStyle = jawShadeL;
  ctx.fillRect(cx - 210, eyeY - 40, 190, 190);

  const jawShadeR = ctx.createRadialGradient(cx + 110, eyeY + 50, 10, cx + 110, eyeY + 50, 88);
  jawShadeR.addColorStop(0, rgba(warmShadow, 0.28));
  jawShadeR.addColorStop(1, rgba(warmShadow, 0));
  ctx.fillStyle = jawShadeR;
  ctx.fillRect(cx + 20, eyeY - 40, 190, 190);

  // Soft subsurface cheek & nose-bridge peach warmth
  const drawWarmBlush = (x: number, y: number, rx: number, ry: number, alpha: number) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, 2, 0, 0, rx);
    g.addColorStop(0, rgba(softBlush, alpha));
    g.addColorStop(1, rgba(softBlush, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  drawWarmBlush(cx - 66, eyeY + 34, 38, 22, 0.38);
  drawWarmBlush(cx + 66, eyeY + 34, 38, 22, 0.38);
  drawWarmBlush(cx, eyeY + 26, 18, 11, 0.14);

  // Soft upper-orbit eye-socket shadow
  const drawSocketShadow = (ex: number) => {
    const g = ctx.createRadialGradient(ex, eyeY - 12, 4, ex, eyeY - 8, 40);
    g.addColorStop(0, rgba(warmShadow, 0.42));
    g.addColorStop(1, rgba(warmShadow, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(ex, eyeY - 8, 40, 0, Math.PI * 2);
    ctx.fill();
  };
  drawSocketShadow(cx - eyeSep);
  drawSocketShadow(cx + eyeSep);

  // Expressive Wuthering Waves–proportioned semi-realistic anime eyes (1:1 true sphere aspect!)
  const eyeW = eyeStyle === 'sharp' ? 35 : 33;
  const eyeH = eyeStyle === 'bright' ? 28 : eyeStyle === 'calm' ? 22 : 26;

  const drawDetailedEye = (ex: number, side: -1 | 1) => {
    ctx.save();
    ctx.translate(ex, eyeY);

    // Expressive almond eye shape (slightly angled upward at outer corner for heroic WuWa gaze)
    const buildEyePath = () => {
      ctx.beginPath();
      ctx.moveTo(-side * eyeW * 0.96, 3.2);
      ctx.bezierCurveTo(
        -side * eyeW * 0.48,
        -eyeH * 1.06,
        side * eyeW * 0.56,
        -eyeH * 1.1,
        side * eyeW * 1.0,
        eyeStyle === 'sharp' ? -3.6 : -0.6,
      );
      ctx.bezierCurveTo(
        side * eyeW * 0.54,
        eyeH * 0.88,
        -side * eyeW * 0.52,
        eyeH * 0.86,
        -side * eyeW * 0.96,
        3.2,
      );
      ctx.closePath();
    };

    ctx.save();
    buildEyePath();
    ctx.clip();

    // Realistic softly-shaded sclera
    const scleraGrad = ctx.createLinearGradient(0, -eyeH, 0, eyeH);
    scleraGrad.addColorStop(0, '#b5bfd6');
    scleraGrad.addColorStop(0.28, '#f0f3fa');
    scleraGrad.addColorStop(0.84, '#ffffff');
    scleraGrad.addColorStop(1, '#e8d4d8');
    ctx.fillStyle = scleraGrad;
    ctx.fillRect(-eyeW - 4, -eyeH - 4, (eyeW + 4) * 2, (eyeH + 4) * 2);

    // Subtle warm pink inner corner (caruncle)
    ctx.fillStyle = 'rgba(225, 128, 138, 0.48)';
    ctx.beginPath();
    ctx.arc(-side * (eyeW * 0.92), 2.5, 5.8, 0, Math.PI * 2);
    ctx.fill();

    // Multi-layered jewel-like semi-realistic iris (supports heterochromia per eye!)
    const irisCol = side === 1 ? irisColSecondary : irisColPrimary;
    const irisDark = irisCol.clone().multiplyScalar(0.26);
    const irisBright = irisCol.clone().lerp(new THREE.Color('#ffffff'), 0.56);
    const irisRx = eyeW * 0.58;
    const irisRy = eyeH * 0.88;
    const irisY = 0.8;

    // Rich dark limbal ring
    ctx.fillStyle = `#${irisDark.getHexString()}`;
    ctx.beginPath();
    ctx.ellipse(0, irisY, irisRx, irisRy, 0, 0, Math.PI * 2);
    ctx.fill();

    // Deep-top to luminous-bottom iris gradient (signature anime depth!)
    const irisGrad = ctx.createLinearGradient(0, irisY - irisRy, 0, irisY + irisRy);
    irisGrad.addColorStop(0, `#${irisDark.getHexString()}`);
    irisGrad.addColorStop(0.38, `#${irisCol.getHexString()}`);
    irisGrad.addColorStop(0.76, `#${irisBright.getHexString()}`);
    irisGrad.addColorStop(1, `#${irisCol.getHexString()}`);
    ctx.fillStyle = irisGrad;
    ctx.beginPath();
    ctx.ellipse(0, irisY, irisRx * 0.86, irisRy * 0.86, 0, 0, Math.PI * 2);
    ctx.fill();

    // Fine radial iris stroma fibers
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 1.1;
    for (let a = 0; a < 20; a++) {
      const ang = (a / 20) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * irisRx * 0.34, irisY + Math.sin(ang) * irisRy * 0.34);
      ctx.lineTo(Math.cos(ang) * irisRx * 0.82, irisY + Math.sin(ang) * irisRy * 0.82);
      ctx.stroke();
    }

    // Luminous lower crescent bounce caustic
    ctx.fillStyle = 'rgba(255,255,255,0.62)';
    ctx.beginPath();
    ctx.ellipse(0, irisY + irisRy * 0.44, irisRx * 0.56, irisRy * 0.27, 0, 0, Math.PI * 2);
    ctx.fill();

    // Deep glossy pupil
    ctx.fillStyle = '#060a14';
    ctx.beginPath();
    ctx.ellipse(0, irisY + 0.5, irisRx * 0.4, irisRy * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();

    if (eyeStyle === 'mystic') {
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(0, irisY + 0.5, irisRx * 0.58, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Upper eyelid cast shadow over top of iris
    const lidShadow = ctx.createLinearGradient(0, -eyeH, 0, -eyeH * 0.02);
    lidShadow.addColorStop(0, 'rgba(8, 12, 28, 0.72)');
    lidShadow.addColorStop(1, 'rgba(8, 12, 28, 0)');
    ctx.fillStyle = lidShadow;
    ctx.fillRect(-eyeW - 2, -eyeH - 2, (eyeW + 2) * 2, eyeH * 1.1);

    // Crisp dual wet specular catchlights
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(-side * 6.5, -5.8, 4.8, 3.8, -0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(side * 6.4, 6.0, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Sculpted jet-black upper lash line with elegant tapered outer wing
    ctx.strokeStyle = '#0e121c';
    ctx.lineWidth = eyeStyle === 'sharp' ? 6.2 : 5.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-side * eyeW * 0.96, 2.8);
    ctx.bezierCurveTo(
      -side * eyeW * 0.46,
      -eyeH * 1.1,
      side * eyeW * 0.56,
      -eyeH * 1.12,
      side * eyeW * 1.08,
      eyeStyle === 'sharp' ? -4.2 : -1.0,
    );
    ctx.stroke();

    // Dual outer lash wing accents
    ctx.lineWidth = 3.0;
    ctx.beginPath();
    ctx.moveTo(side * eyeW * 0.88, -eyeH * 0.2);
    ctx.lineTo(side * (eyeW + 8.0), -eyeH * 0.46);
    ctx.stroke();
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(side * eyeW * 0.78, -eyeH * 0.48);
    ctx.lineTo(side * (eyeW + 5.2), -eyeH * 0.76);
    ctx.stroke();

    // Delicate lower lash shadow line
    ctx.strokeStyle = 'rgba(38, 24, 28, 0.56)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-side * eyeW * 0.65, eyeH * 0.62);
    ctx.quadraticCurveTo(0, eyeH * 0.9, side * eyeW * 0.72, eyeH * 0.58);
    ctx.stroke();

    // Crisp double-eyelid crease
    ctx.strokeStyle = rgba(deepShadow, 0.74);
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(-side * eyeW * 0.74, -eyeH * 0.68);
    ctx.quadraticCurveTo(0, -eyeH * 1.42, side * eyeW * 0.84, -eyeH * 0.78);
    ctx.stroke();

    // Natural tapered eyebrow matching hair color
    ctx.strokeStyle = `#${browCol.getHexString()}`;
    ctx.lineWidth = 3.8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-side * eyeW * 0.94, -eyeH * 1.44);
    ctx.quadraticCurveTo(side * 3, -eyeH * 1.78, side * eyeW * 1.06, -eyeH * (eyeStyle === 'sharp' ? 1.24 : 1.42));
    ctx.stroke();

    ctx.restore();
  };

  drawDetailedEye(cx - eyeSep, -1);
  drawDetailedEye(cx + eyeSep, 1);

  // Subtle nose bridge highlight & soft side shadow for 3D nose definition
  ctx.fillStyle = 'rgba(255,250,245,0.34)';
  ctx.beginPath();
  ctx.ellipse(cx, eyeY + 25, 3.6, 14, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = rgba(deepShadow, 0.48);
  ctx.beginPath();
  ctx.ellipse(cx + 4.2, eyeY + 39, 4.8, 2.8, 0.28, 0, Math.PI * 2);
  ctx.fill();

  // Natural semi-realistic anime lips (soft cupid's bow + warm coral-rose lower lip gloss)
  const mouthY = eyeY + 64;
  const lipTint = baseCol.clone().lerp(new THREE.Color('#cc5c68'), 0.56);
  ctx.fillStyle = rgba(lipTint, 0.72);
  ctx.beginPath();
  ctx.moveTo(cx - 21, mouthY);
  ctx.quadraticCurveTo(cx - 7, mouthY - 5.2, cx, mouthY - 2.2);
  ctx.quadraticCurveTo(cx + 7, mouthY - 5.2, cx + 21, mouthY);
  ctx.quadraticCurveTo(cx, mouthY + 11.8, cx - 21, mouthY);
  ctx.fill();

  // Mouth parting crease
  ctx.strokeStyle = 'rgba(105, 44, 52, 0.82)';
  ctx.lineWidth = 2.0;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - 20, mouthY);
  ctx.quadraticCurveTo(cx, mouthY + 3.0, cx + 20, mouthY);
  ctx.stroke();

  // Soft lower lip gloss highlight & subtle under-lip chin shadow
  ctx.fillStyle = 'rgba(255,244,242,0.58)';
  ctx.beginPath();
  ctx.ellipse(cx, mouthY + 5.4, 8.6, 2.5, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = rgba(deepShadow, 0.36);
  ctx.beginPath();
  ctx.ellipse(cx, mouthY + 13.5, 10.5, 2.6, 0, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * High-detail procedural torso tunic/armor albedo texture (seams, lapel piping, gold trim, subtle AO).
 */
export function createOutfitFabricTexture(
  primaryHex: string,
  secondaryHex: string,
  auraHex: string,
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  const base = new THREE.Color(primaryHex);
  const dark = base.clone().multiplyScalar(0.62);
  const light = base.clone().lerp(new THREE.Color('#ffffff'), 0.14);

  // Subtle vertical tailoring gradient
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, `#${light.getHexString()}`);
  grad.addColorStop(0.55, `#${base.getHexString()}`);
  grad.addColorStop(1, `#${dark.getHexString()}`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Fine woven texture overlay
  ctx.fillStyle = 'rgba(255,255,255,0.035)';
  for (let y = 0; y < 256; y += 4) {
    ctx.fillRect(0, y, 256, 1);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.05)';
  for (let x = 0; x < 256; x += 6) {
    ctx.fillRect(x, 0, 1, 256);
  }

  // Tailored V-panel chest seams & metallic gold piping
  ctx.strokeStyle = secondaryHex;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(128, 12);
  ctx.lineTo(128, 244);
  ctx.moveTo(86, 0);
  ctx.lineTo(116, 256);
  ctx.moveTo(170, 0);
  ctx.lineTo(140, 256);
  ctx.stroke();

  // Glowing micro-circuit Resonance piping line
  ctx.strokeStyle = auraHex;
  ctx.globalAlpha = 0.65;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(92, 24);
  ctx.lineTo(118, 232);
  ctx.moveTo(164, 24);
  ctx.lineTo(138, 232);
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Hem embroidery trim
  ctx.fillStyle = secondaryHex;
  ctx.fillRect(0, 238, 256, 6);
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.fillRect(0, 234, 256, 4);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}
