import assert from 'node:assert/strict';
import type { ComponentKind } from '../src/core/types';
import {
  COMPONENT_CATEGORIES,
  COMPONENT_CATEGORY_MAP,
  COMPONENT_ICONS,
  TOOLBAR_ICONS,
} from '../src/ui/componentIcons';

const ALL_KINDS: readonly ComponentKind[] = [
  'led',
  'resistor',
  'button',
  'buzzer',
  'potentiometer',
  'ldr',
  'rgb_led',
  'servo',
  'hcsr04',
  'ir_receiver',
  'ir_obstacle',
  'lcd1602',
  'battery_9v',
  'slide_switch',
  'dc_motor',
  'transistor_npn',
  'neopixel_8',
];

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed++;
  console.log(`[PASS] ${name}`);
}

test('all 17 ComponentKind entries have valid SVG icons and categories', () => {
  const validCategories = new Set(COMPONENT_CATEGORIES.map((c) => c.id));
  for (const kind of ALL_KINDS) {
    const svg = COMPONENT_ICONS[kind];
    assert.ok(svg, `missing icon for ${kind}`);
    assert.ok(svg.includes('<svg') && svg.includes('</svg>'), `invalid SVG for ${kind}`);
    const cat = COMPONENT_CATEGORY_MAP[kind];
    assert.ok(cat && cat !== 'all' && validCategories.has(cat), `invalid category for ${kind}: ${cat}`);
  }
  assert.equal(Object.keys(COMPONENT_ICONS).length, ALL_KINDS.length);
  assert.equal(Object.keys(COMPONENT_CATEGORY_MAP).length, ALL_KINDS.length);
});

test('all dynamic SVG tokens exist for LED and Resistor icons', () => {
  assert.ok(COMPONENT_ICONS.led.includes('--led-icon-color'));
  for (const v of ['--r-b1', '--r-b2', '--r-b3', '--r-b4']) {
    assert.ok(COMPONENT_ICONS.resistor.includes(v), `resistor icon missing ${v}`);
  }
});

test('all TOOLBAR_ICONS entries are valid non-empty SVGs', () => {
  const entries = Object.entries(TOOLBAR_ICONS);
  assert.ok(entries.length >= 20);
  for (const [key, svg] of entries) {
    assert.ok(svg.includes('<svg') && svg.includes('</svg>'), `invalid toolbar SVG for ${key}`);
  }
});

console.log(`componentIcons tests: ${passed} passed`);
