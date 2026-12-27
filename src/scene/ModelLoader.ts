import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

import arduinoUrl from '../../assets/models/arduino_uno.glb?url';
import breadboardUrl from '../../assets/models/breadboard_400.glb?url';
import ledUrl from '../../assets/models/led_5mm.glb?url';
import resistorUrl from '../../assets/models/resistor.glb?url';

export interface ComponentLegSpec {
  legAName: string;
  legBName: string;
  legALocal: THREE.Vector3;
  legBLocal: THREE.Vector3;
}

export interface LoadedModels {
  breadboard: THREE.Group;
  arduino: THREE.Group;
  ledTemplate: THREE.Group;
  resistorTemplate: THREE.Group;
  ledLegs: ComponentLegSpec;
  resistorLegs: ComponentLegSpec;
}

function configureShadows(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;

    const isTranslucentBulb =
      mesh.name === 'led_bulb' || mesh.parent?.name === 'led_bulb';
    const isHoles =
      mesh.name === 'breadboard_holes' || mesh.parent?.name === 'breadboard_holes';

    mesh.castShadow = !isTranslucentBulb && !isHoles;
    mesh.receiveShadow = !isTranslucentBulb;
  });
}

function optimizeLedMaterials(ledTemplate: THREE.Object3D): void {
  ledTemplate.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;

    const isBulb = mesh.name === 'led_bulb' || mesh.parent?.name === 'led_bulb';

    const toStandard = (mat: THREE.Material): THREE.Material => {
      const phys = mat as THREE.MeshPhysicalMaterial;
      if (!isBulb && !phys.isMeshPhysicalMaterial) {
        return mat;
      }
      const std = new THREE.MeshStandardMaterial({
        name: mat.name,
        color: phys.color ? phys.color.clone() : new THREE.Color('#e62020'),
        emissive: phys.emissive ? phys.emissive.clone() : new THREE.Color('#ff1a1a'),
        emissiveIntensity: phys.emissiveIntensity ?? 0.15,
        roughness: phys.roughness ?? 0.18,
        metalness: phys.metalness ?? 0.0,
        transparent: isBulb ? true : phys.transparent,
        opacity: isBulb ? (phys.opacity ?? 0.78) : phys.opacity,
        depthWrite: isBulb ? false : phys.depthWrite,
        side: isBulb ? THREE.FrontSide : mat.side,
      });
      mat.dispose();
      return std;
    };

    mesh.material = Array.isArray(mesh.material)
      ? mesh.material.map(toStandard)
      : toStandard(mesh.material);
  });
}

function extractLegOffset(
  root: THREE.Object3D,
  name: string,
  fallback: THREE.Vector3,
): THREE.Vector3 {
  root.updateMatrixWorld(true);
  const found = root.getObjectByName(name);
  if (!found) return fallback.clone();
  const pos = new THREE.Vector3();
  found.getWorldPosition(pos);
  return pos;
}

export async function loadAllModels(): Promise<LoadedModels> {
  const loader = new GLTFLoader();

  const [bbGltf, unoGltf, ledGltf, resGltf] = await Promise.all([
    loader.loadAsync(breadboardUrl),
    loader.loadAsync(arduinoUrl),
    loader.loadAsync(ledUrl),
    loader.loadAsync(resistorUrl),
  ]);

  const breadboard = bbGltf.scene;
  const arduino = unoGltf.scene;
  const ledTemplate = ledGltf.scene;
  const resistorTemplate = resGltf.scene;

  breadboard.name = 'breadboard_400';
  arduino.name = 'arduino_uno';
  ledTemplate.name = 'led_5mm_template';
  resistorTemplate.name = 'resistor_template';

  optimizeLedMaterials(ledTemplate);

  configureShadows(breadboard);
  configureShadows(arduino);
  configureShadows(ledTemplate);
  configureShadows(resistorTemplate);

  const ledLegs: ComponentLegSpec = {
    legAName: 'leg_anode',
    legBName: 'leg_cathode',
    legALocal: extractLegOffset(ledTemplate, 'leg_anode', new THREE.Vector3(-0.127, 0, 0)),
    legBLocal: extractLegOffset(ledTemplate, 'leg_cathode', new THREE.Vector3(0.127, 0, 0)),
  };

  const resistorLegs: ComponentLegSpec = {
    legAName: 'leg_1',
    legBName: 'leg_2',
    legALocal: extractLegOffset(resistorTemplate, 'leg_1', new THREE.Vector3(-0.508, 0, 0)),
    legBLocal: extractLegOffset(resistorTemplate, 'leg_2', new THREE.Vector3(0.508, 0, 0)),
  };

  return {
    breadboard,
    arduino,
    ledTemplate,
    resistorTemplate,
    ledLegs,
    resistorLegs,
  };
}
