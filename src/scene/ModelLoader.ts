import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

import arduinoUrl from '../../assets/models/arduino_uno.glb?url';
import breadboardUrl from '../../assets/models/breadboard_400.glb?url';
import buttonUrl from '../../assets/models/button_4pin.glb?url';
import buzzerUrl from '../../assets/models/buzzer.glb?url';
import ldrUrl from '../../assets/models/ldr.glb?url';
import ledUrl from '../../assets/models/led_5mm.glb?url';
import potentiometerUrl from '../../assets/models/potentiometer.glb?url';
import resistorUrl from '../../assets/models/resistor.glb?url';
import rgbLedUrl from '../../assets/models/rgb_led.glb?url';

export interface LegOffset {
  name: string;
  localPos: THREE.Vector3;
}

export interface ComponentLegSpec {
  legs: readonly LegOffset[];
}

export interface LoadedModels {
  breadboard: THREE.Group;
  arduino: THREE.Group;
  ledTemplate: THREE.Group;
  resistorTemplate: THREE.Group;
  buttonTemplate: THREE.Group;
  buzzerTemplate: THREE.Group;
  potentiometerTemplate: THREE.Group;
  ldrTemplate: THREE.Group;
  rgbLedTemplate: THREE.Group;
  ledLegs: ComponentLegSpec;
  resistorLegs: ComponentLegSpec;
  buttonLegs: ComponentLegSpec;
  buzzerLegs: ComponentLegSpec;
  potentiometerLegs: ComponentLegSpec;
  ldrLegs: ComponentLegSpec;
  rgbLedLegs: ComponentLegSpec;
}

function configureShadows(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;

    const isTranslucentBulb =
      mesh.name === 'led_bulb' ||
      mesh.parent?.name === 'led_bulb' ||
      mesh.name === 'rgb_bulb' ||
      mesh.parent?.name === 'rgb_bulb';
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

  const [
    bbGltf,
    unoGltf,
    ledGltf,
    resGltf,
    btnGltf,
    buzGltf,
    potGltf,
    ldrGltf,
    rgbGltf,
  ] = await Promise.all([
    loader.loadAsync(breadboardUrl),
    loader.loadAsync(arduinoUrl),
    loader.loadAsync(ledUrl),
    loader.loadAsync(resistorUrl),
    loader.loadAsync(buttonUrl),
    loader.loadAsync(buzzerUrl),
    loader.loadAsync(potentiometerUrl),
    loader.loadAsync(ldrUrl),
    loader.loadAsync(rgbLedUrl),
  ]);

  const breadboard = bbGltf.scene;
  const arduino = unoGltf.scene;
  const ledTemplate = ledGltf.scene;
  const resistorTemplate = resGltf.scene;
  const buttonTemplate = btnGltf.scene;
  const buzzerTemplate = buzGltf.scene;
  const potentiometerTemplate = potGltf.scene;
  const ldrTemplate = ldrGltf.scene;
  const rgbLedTemplate = rgbGltf.scene;

  breadboard.name = 'breadboard_400';
  arduino.name = 'arduino_uno';
  ledTemplate.name = 'led_5mm_template';
  resistorTemplate.name = 'resistor_template';
  buttonTemplate.name = 'button_4pin_template';
  buzzerTemplate.name = 'buzzer_template';
  potentiometerTemplate.name = 'potentiometer_template';
  ldrTemplate.name = 'ldr_template';
  rgbLedTemplate.name = 'rgb_led_template';

  optimizeLedMaterials(ledTemplate);

  for (const root of [
    breadboard,
    arduino,
    ledTemplate,
    resistorTemplate,
    buttonTemplate,
    buzzerTemplate,
    potentiometerTemplate,
    ldrTemplate,
    rgbLedTemplate,
  ]) {
    configureShadows(root);
  }

  return {
    breadboard,
    arduino,
    ledTemplate,
    resistorTemplate,
    buttonTemplate,
    buzzerTemplate,
    potentiometerTemplate,
    ldrTemplate,
    rgbLedTemplate,
    ledLegs: {
      legs: [
        { name: 'leg_anode', localPos: extractLegOffset(ledTemplate, 'leg_anode', new THREE.Vector3(-0.127, 0, 0)) },
        { name: 'leg_cathode', localPos: extractLegOffset(ledTemplate, 'leg_cathode', new THREE.Vector3(0.127, 0, 0)) },
      ],
    },
    resistorLegs: {
      legs: [
        { name: 'leg_1', localPos: extractLegOffset(resistorTemplate, 'leg_1', new THREE.Vector3(-0.508, 0, 0)) },
        { name: 'leg_2', localPos: extractLegOffset(resistorTemplate, 'leg_2', new THREE.Vector3(0.508, 0, 0)) },
      ],
    },
    buttonLegs: {
      legs: [
        { name: 'leg_1a', localPos: extractLegOffset(buttonTemplate, 'leg_1a', new THREE.Vector3(-0.254, 0, -0.381)) },
        { name: 'leg_1b', localPos: extractLegOffset(buttonTemplate, 'leg_1b', new THREE.Vector3(-0.254, 0, 0.381)) },
        { name: 'leg_2a', localPos: extractLegOffset(buttonTemplate, 'leg_2a', new THREE.Vector3(0.254, 0, -0.381)) },
        { name: 'leg_2b', localPos: extractLegOffset(buttonTemplate, 'leg_2b', new THREE.Vector3(0.254, 0, 0.381)) },
      ],
    },
    buzzerLegs: {
      legs: [
        { name: 'leg_pos', localPos: extractLegOffset(buzzerTemplate, 'leg_pos', new THREE.Vector3(-0.381, 0, 0)) },
        { name: 'leg_neg', localPos: extractLegOffset(buzzerTemplate, 'leg_neg', new THREE.Vector3(0.381, 0, 0)) },
      ],
    },
    potentiometerLegs: {
      legs: [
        { name: 'leg_left', localPos: extractLegOffset(potentiometerTemplate, 'leg_left', new THREE.Vector3(-0.254, 0, 0)) },
        { name: 'leg_wiper', localPos: extractLegOffset(potentiometerTemplate, 'leg_wiper', new THREE.Vector3(0, 0, 0)) },
        { name: 'leg_right', localPos: extractLegOffset(potentiometerTemplate, 'leg_right', new THREE.Vector3(0.254, 0, 0)) },
      ],
    },
    ldrLegs: {
      legs: [
        { name: 'leg_1', localPos: extractLegOffset(ldrTemplate, 'leg_1', new THREE.Vector3(-0.254, 0, 0)) },
        { name: 'leg_2', localPos: extractLegOffset(ldrTemplate, 'leg_2', new THREE.Vector3(0.254, 0, 0)) },
      ],
    },
    rgbLedLegs: {
      legs: [
        { name: 'leg_r', localPos: extractLegOffset(rgbLedTemplate, 'leg_r', new THREE.Vector3(-0.381, 0, 0)) },
        { name: 'leg_cathode', localPos: extractLegOffset(rgbLedTemplate, 'leg_cathode', new THREE.Vector3(-0.127, 0, 0)) },
        { name: 'leg_g', localPos: extractLegOffset(rgbLedTemplate, 'leg_g', new THREE.Vector3(0.127, 0, 0)) },
        { name: 'leg_b', localPos: extractLegOffset(rgbLedTemplate, 'leg_b', new THREE.Vector3(0.381, 0, 0)) },
      ],
    },
  };
}
