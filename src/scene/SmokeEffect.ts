import * as THREE from 'three';

interface SmokePuff {
  sprite: THREE.Sprite;
  material: THREE.SpriteMaterial;
  velocity: THREE.Vector3;
  age: number;
  delay: number;
  lifetime: number;
  startScale: number;
  endScale: number;
}

function createSmokeTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(
    size * 0.5,
    size * 0.5,
    size * 0.08,
    size * 0.5,
    size * 0.5,
    size * 0.48,
  );
  grad.addColorStop(0.0, 'rgba(65, 70, 80, 0.72)');
  grad.addColorStop(0.45, 'rgba(100, 106, 118, 0.42)');
  grad.addColorStop(1.0, 'rgba(130, 136, 148, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * Lightweight sprite-based smoke puff burst (~2s duration) for burned LEDs.
 * Automatically stops requesting frames once all puffs fade out, preserving
 * on-demand 0 FPS idle rendering.
 */
export class SmokeEffect {
  private readonly group = new THREE.Group();
  private readonly texture: THREE.CanvasTexture;
  private readonly puffs: SmokePuff[] = [];

  constructor(scene: THREE.Scene) {
    this.group.name = 'smoke_effects';
    scene.add(this.group);
    this.texture = createSmokeTexture();
  }

  hasActivePuffs(): boolean {
    return this.puffs.length > 0;
  }

  spawn(worldPos: THREE.Vector3): void {
    const count = 12;
    for (let i = 0; i < count; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.texture,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.5;
      const spread = 0.06 + Math.random() * 0.14;

      sprite.position.set(
        worldPos.x + Math.cos(angle) * spread * 0.4,
        worldPos.y + 1.32,
        worldPos.z + Math.sin(angle) * spread * 0.4,
      );
      sprite.scale.set(0.22, 0.22, 1);
      sprite.renderOrder = 16;
      this.group.add(sprite);

      this.puffs.push({
        sprite,
        material: mat,
        velocity: new THREE.Vector3(
          Math.cos(angle) * (0.18 + Math.random() * 0.2),
          0.95 + Math.random() * 0.65,
          Math.sin(angle) * (0.18 + Math.random() * 0.2),
        ),
        age: 0,
        delay: i * 0.055,
        lifetime: 1.25 + Math.random() * 0.25, // total burst finishes <= ~2.0s
        startScale: 0.24 + Math.random() * 0.08,
        endScale: 1.05 + Math.random() * 0.35,
      });
    }
  }

  update(dt: number): boolean {
    if (this.puffs.length === 0) return false;

    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i];
      if (p.delay > 0) {
        p.delay -= dt;
        continue;
      }

      p.age += dt;
      const t = p.age / p.lifetime;
      if (t >= 1) {
        this.group.remove(p.sprite);
        p.material.dispose();
        this.puffs.splice(i, 1);
        continue;
      }

      p.sprite.position.addScaledVector(p.velocity, dt);
      p.velocity.x *= 0.97;
      p.velocity.z *= 0.97;

      const scale = p.startScale + (p.endScale - p.startScale) * Math.sqrt(t);
      p.sprite.scale.set(scale, scale, 1);

      // Smooth fade-in then slow fade-out
      const fadeIn = Math.min(t / 0.18, 1);
      const fadeOut = 1 - Math.pow(t, 1.35);
      p.material.opacity = fadeIn * fadeOut * 0.72;
    }

    return this.puffs.length > 0;
  }

  clear(): void {
    for (const p of this.puffs) {
      this.group.remove(p.sprite);
      p.material.dispose();
    }
    this.puffs.length = 0;
  }

  dispose(): void {
    this.clear();
    this.texture.dispose();
  }
}
