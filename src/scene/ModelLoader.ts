import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

import arduinoUrl from '../../assets/models/arduino_uno.glb?url';
import battery9vUrl from '../../assets/models/battery_9v.glb?url';
import breadboardUrl from '../../assets/models/breadboard_400.glb?url';
import buttonUrl from '../../assets/models/button_4pin.glb?url';
import buzzerUrl from '../../assets/models/buzzer.glb?url';
import dcMotorUrl from '../../assets/models/dc_motor.glb?url';
import hcsr04Url from '../../assets/models/hcsr04.glb?url';
import irObstacleUrl from '../../assets/models/ir_obstacle.glb?url';
import irReceiverUrl from '../../assets/models/ir_receiver.glb?url';
import lcd1602Url from '../../assets/models/lcd_1602.glb?url';
import ldrUrl from '../../assets/models/ldr.glb?url';
import ledUrl from '../../assets/models/led_5mm.glb?url';
import neoPixelUrl from '../../assets/models/neopixel_8.glb?url';
import potentiometerUrl from '../../assets/models/potentiometer.glb?url';
import resistorUrl from '../../assets/models/resistor.glb?url';
import rgbLedUrl from '../../assets/models/rgb_led.glb?url';
import servoUrl from '../../assets/models/servo_sg90.glb?url';
import slideSwitchUrl from '../../assets/models/slide_switch.glb?url';
import transistorNpnUrl from '../../assets/models/transistor_npn.glb?url';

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
  servoTemplate: THREE.Group;
  hcsr04Template: THREE.Group;
  irReceiverTemplate: THREE.Group;
  irObstacleTemplate: THREE.Group;
  lcd1602Template: THREE.Group;
  battery9vTemplate: THREE.Group;
  slideSwitchTemplate: THREE.Group;
  dcMotorTemplate: THREE.Group;
  transistorNpnTemplate: THREE.Group;
  neoPixelTemplate: THREE.Group;
  ledLegs: ComponentLegSpec;
  resistorLegs: ComponentLegSpec;
  buttonLegs: ComponentLegSpec;
  buzzerLegs: ComponentLegSpec;
  potentiometerLegs: ComponentLegSpec;
  ldrLegs: ComponentLegSpec;
  rgbLedLegs: ComponentLegSpec;
  servoLegs: ComponentLegSpec;
  hcsr04Legs: ComponentLegSpec;
  irReceiverLegs: ComponentLegSpec;
  irObstacleLegs: ComponentLegSpec;
  lcd1602Legs: ComponentLegSpec;
  battery9vLegs: ComponentLegSpec;
  slideSwitchLegs: ComponentLegSpec;
  dcMotorLegs: ComponentLegSpec;
  transistorNpnLegs: ComponentLegSpec;
  neoPixelLegs: ComponentLegSpec;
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
    servoGltf,
    hcsr04Gltf,
    irRxGltf,
    irObsGltf,
    lcdGltf,
    bat9vGltf,
    switchGltf,
    motorGltf,
    npnGltf,
    neoGltf,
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
    loader.loadAsync(servoUrl),
    loader.loadAsync(hcsr04Url),
    loader.loadAsync(irReceiverUrl),
    loader.loadAsync(irObstacleUrl),
    loader.loadAsync(lcd1602Url),
    loader.loadAsync(battery9vUrl),
    loader.loadAsync(slideSwitchUrl),
    loader.loadAsync(dcMotorUrl),
    loader.loadAsync(transistorNpnUrl),
    loader.loadAsync(neoPixelUrl),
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
  const servoTemplate = servoGltf.scene;
  const hcsr04Template = hcsr04Gltf.scene;
  const irReceiverTemplate = irRxGltf.scene;
  const irObstacleTemplate = irObsGltf.scene;
  const lcd1602Template = lcdGltf.scene;
  const battery9vTemplate = bat9vGltf.scene;
  const slideSwitchTemplate = switchGltf.scene;
  const dcMotorTemplate = motorGltf.scene;
  const transistorNpnTemplate = npnGltf.scene;
  const neoPixelTemplate = neoGltf.scene;

  breadboard.name = 'breadboard_400';
  arduino.name = 'arduino_uno';
  ledTemplate.name = 'led_5mm_template';
  resistorTemplate.name = 'resistor_template';
  buttonTemplate.name = 'button_4pin_template';
  buzzerTemplate.name = 'buzzer_template';
  potentiometerTemplate.name = 'potentiometer_template';
  ldrTemplate.name = 'ldr_template';
  rgbLedTemplate.name = 'rgb_led_template';
  servoTemplate.name = 'servo_sg90_template';
  hcsr04Template.name = 'hcsr04_template';
  irReceiverTemplate.name = 'ir_receiver_template';
  irObstacleTemplate.name = 'ir_obstacle_template';
  lcd1602Template.name = 'lcd_1602_template';
  battery9vTemplate.name = 'battery_9v_template';
  slideSwitchTemplate.name = 'slide_switch_template';
  dcMotorTemplate.name = 'dc_motor_template';
  transistorNpnTemplate.name = 'transistor_npn_template';
  neoPixelTemplate.name = 'neopixel_8_template';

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
    servoTemplate,
    hcsr04Template,
    irReceiverTemplate,
    irObstacleTemplate,
    lcd1602Template,
    battery9vTemplate,
    slideSwitchTemplate,
    dcMotorTemplate,
    transistorNpnTemplate,
    neoPixelTemplate,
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
    servoTemplate,
    hcsr04Template,
    irReceiverTemplate,
    irObstacleTemplate,
    lcd1602Template,
    battery9vTemplate,
    slideSwitchTemplate,
    dcMotorTemplate,
    transistorNpnTemplate,
    neoPixelTemplate,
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
    servoLegs: {
      legs: [
        { name: 'leg_gnd', localPos: extractLegOffset(servoTemplate, 'leg_gnd', new THREE.Vector3(-0.254, 0, 0)) },
        { name: 'leg_vcc', localPos: extractLegOffset(servoTemplate, 'leg_vcc', new THREE.Vector3(0, 0, 0)) },
        { name: 'leg_sig', localPos: extractLegOffset(servoTemplate, 'leg_sig', new THREE.Vector3(0.254, 0, 0)) },
      ],
    },
    hcsr04Legs: {
      legs: [
        { name: 'leg_vcc', localPos: extractLegOffset(hcsr04Template, 'leg_vcc', new THREE.Vector3(-0.381, 0, 0)) },
        { name: 'leg_trig', localPos: extractLegOffset(hcsr04Template, 'leg_trig', new THREE.Vector3(-0.127, 0, 0)) },
        { name: 'leg_echo', localPos: extractLegOffset(hcsr04Template, 'leg_echo', new THREE.Vector3(0.127, 0, 0)) },
        { name: 'leg_gnd', localPos: extractLegOffset(hcsr04Template, 'leg_gnd', new THREE.Vector3(0.381, 0, 0)) },
      ],
    },
    irReceiverLegs: {
      legs: [
        { name: 'leg_out', localPos: extractLegOffset(irReceiverTemplate, 'leg_out', new THREE.Vector3(-0.254, 0, 0)) },
        { name: 'leg_gnd', localPos: extractLegOffset(irReceiverTemplate, 'leg_gnd', new THREE.Vector3(0, 0, 0)) },
        { name: 'leg_vcc', localPos: extractLegOffset(irReceiverTemplate, 'leg_vcc', new THREE.Vector3(0.254, 0, 0)) },
      ],
    },
    irObstacleLegs: {
      legs: [
        { name: 'leg_out', localPos: extractLegOffset(irObstacleTemplate, 'leg_out', new THREE.Vector3(-0.254, 0, 0)) },
        { name: 'leg_gnd', localPos: extractLegOffset(irObstacleTemplate, 'leg_gnd', new THREE.Vector3(0, 0, 0)) },
        { name: 'leg_vcc', localPos: extractLegOffset(irObstacleTemplate, 'leg_vcc', new THREE.Vector3(0.254, 0, 0)) },
      ],
    },
    lcd1602Legs: {
      legs: [
        { name: 'leg_gnd', localPos: extractLegOffset(lcd1602Template, 'leg_gnd', new THREE.Vector3(-0.381, 0, 0)) },
        { name: 'leg_vcc', localPos: extractLegOffset(lcd1602Template, 'leg_vcc', new THREE.Vector3(-0.127, 0, 0)) },
        { name: 'leg_sda', localPos: extractLegOffset(lcd1602Template, 'leg_sda', new THREE.Vector3(0.127, 0, 0)) },
        { name: 'leg_scl', localPos: extractLegOffset(lcd1602Template, 'leg_scl', new THREE.Vector3(0.381, 0, 0)) },
      ],
    },
    battery9vLegs: {
      legs: [
        { name: 'leg_pos', localPos: extractLegOffset(battery9vTemplate, 'leg_pos', new THREE.Vector3(-0.254, 0, 0)) },
        { name: 'leg_neg', localPos: extractLegOffset(battery9vTemplate, 'leg_neg', new THREE.Vector3(0.254, 0, 0)) },
      ],
    },
    slideSwitchLegs: {
      legs: [
        { name: 'leg_1', localPos: extractLegOffset(slideSwitchTemplate, 'leg_1', new THREE.Vector3(-0.254, 0, 0)) },
        { name: 'leg_common', localPos: extractLegOffset(slideSwitchTemplate, 'leg_common', new THREE.Vector3(0, 0, 0)) },
        { name: 'leg_2', localPos: extractLegOffset(slideSwitchTemplate, 'leg_2', new THREE.Vector3(0.254, 0, 0)) },
      ],
    },
    dcMotorLegs: {
      legs: [
        { name: 'leg_1', localPos: extractLegOffset(dcMotorTemplate, 'leg_1', new THREE.Vector3(-0.254, 0, 0)) },
        { name: 'leg_2', localPos: extractLegOffset(dcMotorTemplate, 'leg_2', new THREE.Vector3(0.254, 0, 0)) },
      ],
    },
    transistorNpnLegs: {
      legs: [
        { name: 'leg_e', localPos: extractLegOffset(transistorNpnTemplate, 'leg_e', new THREE.Vector3(-0.254, 0, 0)) },
        { name: 'leg_b', localPos: extractLegOffset(transistorNpnTemplate, 'leg_b', new THREE.Vector3(0, 0, 0)) },
        { name: 'leg_c', localPos: extractLegOffset(transistorNpnTemplate, 'leg_c', new THREE.Vector3(0.254, 0, 0)) },
      ],
    },
    neoPixelLegs: {
      legs: [
        { name: 'leg_vcc', localPos: extractLegOffset(neoPixelTemplate, 'leg_vcc', new THREE.Vector3(-0.254, 0, 0)) },
        { name: 'leg_din', localPos: extractLegOffset(neoPixelTemplate, 'leg_din', new THREE.Vector3(0, 0, 0)) },
        { name: 'leg_gnd', localPos: extractLegOffset(neoPixelTemplate, 'leg_gnd', new THREE.Vector3(0.254, 0, 0)) },
      ],
    },
  };
}
