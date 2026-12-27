import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { CameraPresetId } from '../core/types';

interface CameraPreset {
  position: THREE.Vector3;
  target: THREE.Vector3;
}

const CAMERA_PRESETS: Record<CameraPresetId, CameraPreset> = {
  // ~75 deg top-down assembly view
  assembly: {
    position: new THREE.Vector3(0, 16.0, 4.3),
    target: new THREE.Vector3(0, 0.4, 0),
  },
  // ~45 deg isometric-like view
  isometric: {
    position: new THREE.Vector3(4.5, 11.8, 11.8),
    target: new THREE.Vector3(0, 0.4, 0),
  },
  // Reset centered view
  reset: {
    position: new THREE.Vector3(0, 13.5, 11.5),
    target: new THREE.Vector3(0, 0.4, 0),
  },
};

function createLabBenchTexture(dark: boolean): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = dark ? '#101216' : '#e7edf3';
  ctx.fillRect(0, 0, size, size);

  // Subtle matte noise speckles
  ctx.fillStyle = dark ? 'rgba(255, 255, 255, 0.015)' : 'rgba(100, 116, 139, 0.025)';
  for (let i = 0; i < 1600; i++) {
    const x = (i * 73) % size;
    const y = (i * 197 + Math.floor(i / 7) * 31) % size;
    ctx.fillRect(x, y, 2, 2);
  }

  // Minor 1 cm grid (4 subdivisions per tile -> 4x4 cm tile repeated 20 times on 80x80 plane)
  const step = size / 4;
  ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(148, 163, 184, 0.24)';
  ctx.lineWidth = 1.25;
  for (let i = 0; i <= 4; i++) {
    const p = i * step;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // Major 4 cm border accent
  ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(100, 116, 139, 0.30)';
  ctx.lineWidth = 2;
  ctx.strokeRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(20, 20);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export class SimulatorScene {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  readonly controls: OrbitControls;

  private lerpActive = false;
  private lerpElapsed = 0;
  private readonly lerpDuration = 0.35;
  private readonly lerpFromPos = new THREE.Vector3();
  private readonly lerpFromTarget = new THREE.Vector3();
  private readonly lerpToPos = new THREE.Vector3();
  private readonly lerpToTarget = new THREE.Vector3();

  private rafId: number | null = null;
  private lastFrameTime = 0;
  private lastRenderTime = 0;
  private isUpdatingControls = false;
  private animationCallback: ((dt: number, nowSec: number) => boolean) | null = null;
  private hemiLight!: THREE.HemisphereLight;
  private keyLight!: THREE.DirectionalLight;
  private fillLight!: THREE.DirectionalLight;
  private benchMat!: THREE.MeshStandardMaterial;
  private lightBenchTex!: THREE.CanvasTexture;
  private darkBenchTex: THREE.CanvasTexture | null = null;
  private darkTheme = false;

  private ecoMode = false;
  private wasMovingPrevFrame = false;
  private readonly movingFrameTimes: number[] = [];
  private ecoSuggested = false;
  private slowFrameCallback: ((avgFrameMs: number) => void) | null = null;

  private readonly prevCamPos = new THREE.Vector3();
  private readonly prevTarget = new THREE.Vector3();

  private readonly onResizeBound: () => void;

  constructor(private readonly container: HTMLElement) {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#eaf0f6');
    this.scene.fog = new THREE.Fog('#eaf0f6', 28, 62);

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);

    this.camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 120);
    this.camera.position.copy(CAMERA_PRESETS.reset.position);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'default',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.target.copy(CAMERA_PRESETS.reset.target);
    this.controls.minPolarAngle = 0.08;
    this.controls.maxPolarAngle = 1.45;
    this.controls.minDistance = 4.5;
    this.controls.maxDistance = 32.0;
    this.controls.panSpeed = 0.85;
    this.controls.addEventListener('start', () => {
      this.lerpActive = false;
      this.requestRender();
    });
    this.controls.addEventListener('change', () => {
      if (!this.isUpdatingControls) {
        this.requestRender();
      }
    });
    this.controls.addEventListener('end', () => {
      this.requestRender();
    });
    this.controls.update();

    this.setupLights();
    this.setupBench();

    this.onResizeBound = () => this.handleResize();
    window.addEventListener('resize', this.onResizeBound);
  }

  private setupLights(): void {
    const hemi = new THREE.HemisphereLight(0xffffff, 0xcbd5e1, 1.15);
    hemi.position.set(0, 20, 0);
    this.hemiLight = hemi;
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfffdf8, 1.65);
    keyLight.position.set(10, 18, 12);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 45;
    keyLight.shadow.camera.left = -14;
    keyLight.shadow.camera.right = 14;
    keyLight.shadow.camera.top = 14;
    keyLight.shadow.camera.bottom = -14;
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.02;
    keyLight.shadow.radius = 3;
    this.keyLight = keyLight;
    this.scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xdbeafe, 0.45);
    fillLight.position.set(-10, 8, -10);
    this.fillLight = fillLight;
    this.scene.add(fillLight);
  }

  private setupBench(): void {
    this.lightBenchTex = createLabBenchTexture(false);
    const tableGeo = new THREE.PlaneGeometry(80, 80);
    tableGeo.rotateX(-Math.PI / 2);
    this.benchMat = new THREE.MeshStandardMaterial({
      map: this.lightBenchTex,
      roughness: 0.92,
      metalness: 0.02,
    });
    const table = new THREE.Mesh(tableGeo, this.benchMat);
    table.receiveShadow = true;
    table.position.y = 0;
    table.name = 'lab_bench';
    this.scene.add(table);
  }

  isDarkTheme(): boolean {
    return this.darkTheme;
  }

  setDarkTheme(enabled: boolean): void {
    if (this.darkTheme === enabled) return;
    this.darkTheme = enabled;

    const bgHex = enabled ? '#101216' : '#eaf0f6';
    (this.scene.background as THREE.Color).set(bgHex);
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.color.set(bgHex);
    }

    if (enabled) {
      if (!this.darkBenchTex) {
        this.darkBenchTex = createLabBenchTexture(true);
      }
      this.benchMat.map = this.darkBenchTex;
      this.hemiLight.color.setHex(0xc7d2fe);
      this.hemiLight.groundColor.setHex(0x1e293b);
      this.hemiLight.intensity = 0.5;
      this.keyLight.color.setHex(0xdbeafe);
      this.keyLight.intensity = 0.68;
      this.fillLight.color.setHex(0x93c5fd);
      this.fillLight.intensity = 0.22;
      this.renderer.toneMappingExposure = 1.1;
    } else {
      this.benchMat.map = this.lightBenchTex;
      this.hemiLight.color.setHex(0xffffff);
      this.hemiLight.groundColor.setHex(0xcbd5e1);
      this.hemiLight.intensity = 1.15;
      this.keyLight.color.setHex(0xfffdf8);
      this.keyLight.intensity = 1.65;
      this.fillLight.color.setHex(0xdbeafe);
      this.fillLight.intensity = 0.45;
      this.renderer.toneMappingExposure = 1.05;
    }
    this.benchMat.needsUpdate = true;

    this.invalidateShadows();
  }

  placeBoards(arduino: THREE.Group, breadboard: THREE.Group): void {
    arduino.position.set(-4.8, 0, 0);
    breadboard.position.set(4.3, 0, 0);
    this.scene.add(arduino);
    this.scene.add(breadboard);
    arduino.updateMatrixWorld(true);
    breadboard.updateMatrixWorld(true);
    this.invalidateShadows();
  }

  setCameraPreset(presetId: CameraPresetId): void {
    const preset = CAMERA_PRESETS[presetId];
    this.lerpFromPos.copy(this.camera.position);
    this.lerpFromTarget.copy(this.controls.target);
    this.lerpToPos.copy(preset.position);
    this.lerpToTarget.copy(preset.target);
    this.lerpElapsed = 0;
    this.lerpActive = true;
    this.requestRender();
  }

  requestRender(): void {
    if (this.rafId !== null) return;
    this.lastFrameTime = performance.now();
    this.rafId = requestAnimationFrame(this.onFrame);
  }

  setAnimationCallback(cb: ((dt: number, nowSec: number) => boolean) | null): void {
    this.animationCallback = cb;
  }

  setSlowFrameCallback(cb: ((avgFrameMs: number) => void) | null): void {
    this.slowFrameCallback = cb;
  }

  isEcoMode(): boolean {
    return this.ecoMode;
  }

  setEcoMode(enabled: boolean): void {
    if (this.ecoMode === enabled) return;
    this.ecoMode = enabled;

    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    this.renderer.setPixelRatio(
      enabled ? 1 : Math.min(window.devicePixelRatio || 1, 1.25),
    );
    this.renderer.setSize(width, height);

    this.renderer.shadowMap.enabled = !enabled;
    this.keyLight.castShadow = !enabled;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = !enabled;

    this.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        mat.needsUpdate = true;
      }
    });

    this.movingFrameTimes.length = 0;
    this.wasMovingPrevFrame = false;
    this.requestRender();
  }

  invalidateShadows(): void {
    if (!this.ecoMode) {
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.requestRender();
  }

  private readonly onFrame = (now: number): void => {
    this.rafId = null;

    // Limit continuous redraws to ~30 FPS in Eco Mode
    if (this.ecoMode && this.lastRenderTime > 0 && now - this.lastRenderTime < 33.0) {
      this.rafId = requestAnimationFrame(this.onFrame);
      return;
    }

    const frameDeltaMs = this.lastRenderTime > 0 ? now - this.lastRenderTime : 0;
    this.lastRenderTime = now;

    const dt = Math.min(Math.max((now - this.lastFrameTime) / 1000, 0.001), 0.05);
    this.lastFrameTime = now;

    this.prevCamPos.copy(this.camera.position);
    this.prevTarget.copy(this.controls.target);

    if (this.lerpActive) {
      this.lerpElapsed += dt;
      const t = Math.min(this.lerpElapsed / this.lerpDuration, 1);
      // Cubic ease-in-out
      const ease = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

      this.camera.position.lerpVectors(this.lerpFromPos, this.lerpToPos, ease);
      this.controls.target.lerpVectors(this.lerpFromTarget, this.lerpToTarget, ease);

      if (t >= 1) {
        this.lerpActive = false;
      }
    }

    if (this.controls.target.y < 0) {
      this.controls.target.y = 0;
    }
    this.isUpdatingControls = true;
    this.controls.update();
    this.isUpdatingControls = false;
    if (this.camera.position.y < 0.35) {
      this.camera.position.y = 0.35;
    }

    const keepAnimating = this.animationCallback
      ? this.animationCallback(dt, now * 0.001)
      : false;

    this.renderer.render(this.scene, this.camera);

    const moved =
      this.prevCamPos.distanceToSquared(this.camera.position) > 1e-7 ||
      this.prevTarget.distanceToSquared(this.controls.target) > 1e-7;

    // Auto-suggest Eco Mode once if average moving frame time > 40 ms
    if (!this.ecoMode && !this.ecoSuggested && this.wasMovingPrevFrame) {
      if (frameDeltaMs > 0 && frameDeltaMs < 250) {
        this.movingFrameTimes.push(frameDeltaMs);
        if (this.movingFrameTimes.length > 12) {
          this.movingFrameTimes.shift();
        }
        if (this.movingFrameTimes.length >= 12) {
          const avg =
            this.movingFrameTimes.reduce((acc, v) => acc + v, 0) /
            this.movingFrameTimes.length;
          if (avg > 40) {
            this.ecoSuggested = true;
            this.movingFrameTimes.length = 0;
            this.slowFrameCallback?.(avg);
          }
        }
      }
    }

    const keepRunning = this.lerpActive || moved || keepAnimating;
    this.wasMovingPrevFrame = keepRunning;
    if (!keepRunning) {
      this.movingFrameTimes.length = 0;
    }

    if (keepRunning) {
      this.requestRender();
    }
  };

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  get domElement(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  private handleResize(): void {
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(
      this.ecoMode ? 1 : Math.min(window.devicePixelRatio || 1, 1.25),
    );
    this.renderer.setSize(width, height);
    this.requestRender();
  }

  dispose(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener('resize', this.onResizeBound);
    this.lightBenchTex?.dispose();
    this.darkBenchTex?.dispose();
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
