import * as THREE from 'three';

let sharedGlowTexture: THREE.CanvasTexture | null = null;

/**
 * Lazily creates and caches a single 128×128 radial white-to-transparent texture
 * reused by every LED, RGB LED, and onboard Arduino LED glow sprite.
 */
export function getSharedGlowTexture(): THREE.CanvasTexture {
  if (sharedGlowTexture) return sharedGlowTexture;

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size * 0.5;

  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.22, 'rgba(255, 255, 255, 0.72)');
  grad.addColorStop(0.55, 'rgba(255, 255, 255, 0.22)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  sharedGlowTexture = tex;
  return tex;
}

export function disposeSharedGlowTexture(): void {
  if (sharedGlowTexture) {
    sharedGlowTexture.dispose();
    sharedGlowTexture = null;
  }
}

export function createGlowSprite(
  colorHex: string,
  renderOrder = 10,
): { sprite: THREE.Sprite; material: THREE.SpriteMaterial } {
  const material = new THREE.SpriteMaterial({
    map: getSharedGlowTexture(),
    color: new THREE.Color(colorHex),
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: true,
    toneMapped: false,
  });

  const sprite = new THREE.Sprite(material);
  sprite.visible = false;
  sprite.renderOrder = renderOrder;
  // Never intercept pointer raycasting for pins or components
  sprite.raycast = () => {};
  sprite.name = 'led_glow_sprite';
  return { sprite, material };
}

export function attachGlowToMesh(
  mesh: THREE.Mesh,
  colorHex: string,
  yOffset = 0,
): { sprite: THREE.Sprite; material: THREE.SpriteMaterial } {
  const { sprite, material } = createGlowSprite(colorHex);
  const geo = mesh.geometry;
  if (geo) {
    geo.computeBoundingBox();
    if (geo.boundingBox) {
      const center = new THREE.Vector3();
      geo.boundingBox.getCenter(center);
      sprite.position.set(center.x, center.y + yOffset, center.z);
    }
  }
  mesh.add(sprite);
  return { sprite, material };
}
