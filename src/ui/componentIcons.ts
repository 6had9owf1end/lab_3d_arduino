import type { ComponentKind } from '../core/types';

export type ComponentCategory = 'all' | 'basic' | 'io' | 'sensors' | 'actuators';

export interface ComponentCategorySpec {
  id: ComponentCategory;
  label: string;
}

export const COMPONENT_CATEGORIES: readonly ComponentCategorySpec[] = [
  { id: 'all', label: 'Все' },
  { id: 'basic', label: 'Базовые' },
  { id: 'io', label: 'Свет и звук' },
  { id: 'sensors', label: 'Датчики' },
  { id: 'actuators', label: 'Моторы' },
];

export const COMPONENT_CATEGORY_MAP: Record<ComponentKind, Exclude<ComponentCategory, 'all'>> = {
  led: 'basic',
  resistor: 'basic',
  button: 'basic',
  slide_switch: 'basic',
  battery_9v: 'basic',
  transistor_npn: 'basic',
  rgb_led: 'io',
  neopixel_8: 'io',
  buzzer: 'io',
  lcd1602: 'io',
  potentiometer: 'sensors',
  ldr: 'sensors',
  hcsr04: 'sensors',
  ir_receiver: 'sensors',
  ir_obstacle: 'sensors',
  servo: 'actuators',
  dc_motor: 'actuators',
};

/**
 * Technical / CAD SVG thumbnails (viewBox 0 0 40 32) for all 17 components.
 * LED uses --led-icon-color; Resistor uses --r-b1..--r-b4.
 */
export const COMPONENT_ICONS: Record<ComponentKind, string> = {
  led: `<svg viewBox="0 0 40 32" width="36" height="28" fill="none" aria-hidden="true">
    <path d="M16.5 19V30" stroke="#94a3b8" stroke-width="2" stroke-linecap="round"/>
    <path d="M23.5 19V27" stroke="#94a3b8" stroke-width="2" stroke-linecap="round"/>
    <path d="M13 18.5C13 11 15.6 5.5 20 5.5C24.4 5.5 27 11 27 18.5H13Z" fill="var(--led-icon-color, #ef4444)" stroke="rgba(15,23,42,0.28)" stroke-width="1"/>
    <path d="M11.5 18.5H27.2V20.5H11.5V18.5Z" fill="var(--led-icon-color, #ef4444)" opacity="0.88" stroke="rgba(15,23,42,0.22)" stroke-width="0.8"/>
    <path d="M16.5 12.8C16.7 10.2 17.8 8.3 19.3 7.6" stroke="#ffffff" stroke-width="1.6" stroke-linecap="round" opacity="0.72"/>
    <path d="M16.5 23.2H18.5M17.5 22.2V24.2" stroke="var(--text-muted, #64748b)" stroke-width="0.9" stroke-linecap="round" opacity="0.75"/>
  </svg>`,

  resistor: `<svg viewBox="0 0 40 32" width="36" height="28" fill="none" aria-hidden="true">
    <path d="M3 25V16H9M31 16H37V25" stroke="#94a3b8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M9.5 12C9.5 10.9 10.4 10 11.5 10H13.2L15 11.2H25L26.8 10H28.5C29.6 10 30.5 10.9 30.5 12V20C30.5 21.1 29.6 22 28.5 22H26.8L25 20.8H15L13.2 22H11.5C10.4 22 9.5 21.1 9.5 20V12Z" fill="#e2c396" stroke="#8b693c" stroke-width="1"/>
    <rect x="12.2" y="10.4" width="2.4" height="11.2" rx="0.4" fill="var(--r-b1, #dc2626)"/>
    <rect x="16.2" y="11.4" width="2.3" height="9.2" rx="0.4" fill="var(--r-b2, #dc2626)"/>
    <rect x="20.1" y="11.4" width="2.3" height="9.2" rx="0.4" fill="var(--r-b3, #78350f)"/>
    <rect x="25.4" y="10.4" width="2.2" height="11.2" rx="0.4" fill="var(--r-b4, #d4af37)"/>
    <line x1="11.2" y1="12.6" x2="28.8" y2="12.6" stroke="#ffffff" stroke-width="1" opacity="0.38" stroke-linecap="round"/>
  </svg>`,

  button: `<svg viewBox="0 0 40 32" width="36" height="28" fill="none" aria-hidden="true">
    <path d="M9 11H5M9 21H5M31 11H35M31 21H35" stroke="#94a3b8" stroke-width="2.2" stroke-linecap="round"/>
    <rect x="9" y="5" width="22" height="22" rx="3" fill="#475569" stroke="#1e293b" stroke-width="1.2"/>
    <rect x="11.5" y="7.5" width="17" height="17" rx="1.8" fill="#cbd5e1" opacity="0.9"/>
    <circle cx="20" cy="16" r="5.6" fill="#1e293b" stroke="#0f172a" stroke-width="1"/>
    <circle cx="18.6" cy="14.5" r="1.4" fill="#64748b" opacity="0.7"/>
    <circle cx="12.2" cy="8.2" r="1.1" fill="#475569"/>
    <circle cx="27.8" cy="8.2" r="1.1" fill="#475569"/>
    <circle cx="12.2" cy="23.8" r="1.1" fill="#475569"/>
    <circle cx="27.8" cy="23.8" r="1.1" fill="#475569"/>
  </svg>`,

  buzzer: `<svg viewBox="0 0 40 32" width="36" height="28" fill="none" aria-hidden="true">
    <path d="M15 24V30M25 24V28.5" stroke="#94a3b8" stroke-width="2" stroke-linecap="round"/>
    <circle cx="20" cy="14.5" r="11" fill="#1e293b" stroke="#0f172a" stroke-width="1.2"/>
    <circle cx="20" cy="14.5" r="8.2" fill="#273449" stroke="#475569" stroke-width="0.9"/>
    <circle cx="20" cy="14.5" r="3" fill="#cbd5e1"/>
    <circle cx="20" cy="14.5" r="1.3" fill="#0f172a"/>
    <path d="M25.2 8.8H28M26.6 7.4V10.2" stroke="#f8fafc" stroke-width="1.3" stroke-linecap="round"/>
  </svg>`,

  potentiometer: `<svg viewBox="0 0 40 32" width="36" height="28" fill="none" aria-hidden="true">
    <path d="M13 24V30M20 24V30M27 24V30" stroke="#94a3b8" stroke-width="2" stroke-linecap="round"/>
    <rect x="9" y="5" width="22" height="19.5" rx="3" fill="#2563eb" stroke="#1d4ed8" stroke-width="1.1"/>
    <circle cx="20" cy="14.5" r="7.5" fill="#e2e8f0" stroke="#475569" stroke-width="1"/>
    <circle cx="20" cy="14.5" r="5" fill="#f8fafc" stroke="#94a3b8" stroke-width="0.8"/>
    <path d="M20 14.5L23.8 10.6" stroke="#1e293b" stroke-width="2" stroke-linecap="round"/>
    <circle cx="20" cy="14.5" r="1.4" fill="#1e293b"/>
  </svg>`,

  ldr: `<svg viewBox="0 0 40 32" width="36" height="28" fill="none" aria-hidden="true">
    <path d="M14.5 22.5V30M25.5 22.5V30" stroke="#94a3b8" stroke-width="2" stroke-linecap="round"/>
    <ellipse cx="20" cy="13.5" rx="11.5" ry="9.5" fill="#f5e6c8" stroke="#b45309" stroke-width="1.1"/>
    <ellipse cx="20" cy="13.5" rx="9" ry="7" fill="#fff7ed" opacity="0.65"/>
    <path d="M12.5 11H24.5C26 11 26 13.5 24.5 13.5H15.5C14 13.5 14 16 15.5 16H27.5" stroke="#c2410c" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M15 8.6H25" stroke="#c2410c" stroke-width="1.4" stroke-linecap="round" opacity="0.85"/>
    <path d="M15 18.4H25" stroke="#c2410c" stroke-width="1.4" stroke-linecap="round" opacity="0.85"/>
  </svg>`,

  rgb_led: `<svg viewBox="0 0 40 32" width="36" height="28" fill="none" aria-hidden="true">
    <path d="M12.5 19V28M17.5 19V30.5M22.5 19V28M27.5 19V27" stroke="#94a3b8" stroke-width="1.7" stroke-linecap="round"/>
    <path d="M12 18.5C12 10.5 15.2 4.8 20 4.8C24.8 4.8 28 10.5 28 18.5H12Z" fill="#f1f5f9" fill-opacity="0.72" stroke="#64748b" stroke-width="1"/>
    <circle cx="16.5" cy="14" r="3.1" fill="#ef4444" opacity="0.85"/>
    <circle cx="20" cy="10.8" r="3.1" fill="#22c55e" opacity="0.85"/>
    <circle cx="23.5" cy="14" r="3.1" fill="#3b82f6" opacity="0.85"/>
    <rect x="10.5" y="18.2" width="19" height="2.4" rx="0.8" fill="#cbd5e1" stroke="#64748b" stroke-width="0.9"/>
    <path d="M16 10.5C16.6 8.6 17.8 7.2 19.3 6.6" stroke="#ffffff" stroke-width="1.4" stroke-linecap="round"/>
  </svg>`,

  servo: `<svg viewBox="0 0 40 32" width="36" height="28" fill="none" aria-hidden="true">
    <path d="M15 26V30" stroke="#78350f" stroke-width="1.8" stroke-linecap="round"/>
    <path d="M19 26V30" stroke="#dc2626" stroke-width="1.8" stroke-linecap="round"/>
    <path d="M23 26V30" stroke="#f97316" stroke-width="1.8" stroke-linecap="round"/>
    <rect x="4" y="14" width="32" height="3.2" rx="1" fill="#2563eb"/>
    <rect x="8.5" y="10.5" width="23" height="15.5" rx="2.2" fill="#3b82f6" stroke="#1d4ed8" stroke-width="1.1"/>
    <rect x="13" y="6.8" width="10" height="4.2" rx="1.4" fill="#1d4ed8"/>
    <path d="M18 6.5L32.5 5.2C34 5.1 34.4 7.7 32.8 7.9L18.2 9.4Z" fill="#f8fafc" stroke="#94a3b8" stroke-width="0.9"/>
    <circle cx="18" cy="7.9" r="2.6" fill="#e2e8f0" stroke="#64748b" stroke-width="0.9"/>
    <circle cx="18" cy="7.9" r="1" fill="#475569"/>
  </svg>`,

  hcsr04: `<svg viewBox="0 0 40 32" width="36" height="28" fill="none" aria-hidden="true">
    <path d="M14 23V30M18 23V30M22 23V30M26 23V30" stroke="#94a3b8" stroke-width="1.7" stroke-linecap="round"/>
    <rect x="3" y="6.5" width="34" height="16.5" rx="2.2" fill="#2563eb" stroke="#1e40af" stroke-width="1.1"/>
    <circle cx="11.5" cy="14.7" r="6.2" fill="#e2e8f0" stroke="#64748b" stroke-width="1.1"/>
    <circle cx="11.5" cy="14.7" r="4" fill="#475569"/>
    <circle cx="11.5" cy="14.7" r="1.4" fill="#94a3b8"/>
    <circle cx="28.5" cy="14.7" r="6.2" fill="#e2e8f0" stroke="#64748b" stroke-width="1.1"/>
    <circle cx="28.5" cy="14.7" r="4" fill="#475569"/>
    <circle cx="28.5" cy="14.7" r="1.4" fill="#94a3b8"/>
    <rect x="18.2" y="9" width="3.6" height="7" rx="1" fill="#cbd5e1" opacity="0.85"/>
  </svg>`,

  ir_receiver: `<svg viewBox="0 0 40 32" width="36" height="28" fill="none" aria-hidden="true">
    <path d="M14 24V30M20 24V30M26 24V30" stroke="#94a3b8" stroke-width="1.9" stroke-linecap="round"/>
    <rect x="11.5" y="6.5" width="17" height="17.5" rx="2.6" fill="#18181b" stroke="#52525b" stroke-width="1.1"/>
    <path d="M11.5 11.5H28.5M14.5 6.5V24M25.5 6.5V24" stroke="#94a3b8" stroke-width="0.9" opacity="0.6"/>
    <circle cx="20" cy="15.2" r="5.6" fill="#27272a" stroke="#a1a1aa" stroke-width="1"/>
    <circle cx="20" cy="15.2" r="3.4" fill="#09090b"/>
    <circle cx="18.6" cy="13.8" r="1.2" fill="#71717a" opacity="0.7"/>
  </svg>`,

  ir_obstacle: `<svg viewBox="0 0 40 32" width="36" height="28" fill="none" aria-hidden="true">
    <path d="M29.5 10H36M29.5 16H36M29.5 22H36" stroke="#94a3b8" stroke-width="1.8" stroke-linecap="round"/>
    <rect x="9.5" y="6.5" width="20.5" height="19" rx="2" fill="#1d4ed8" stroke="#1e3a8a" stroke-width="1.1"/>
    <rect x="3" y="8.5" width="7.2" height="5.2" rx="2.6" fill="#e2e8f0" stroke="#64748b" stroke-width="0.9"/>
    <rect x="3" y="18" width="7.2" height="5.2" rx="2.6" fill="#18181b" stroke="#52525b" stroke-width="0.9"/>
    <rect x="14.5" y="11" width="9" height="9" rx="1.4" fill="#38bdf8" stroke="#0369a1" stroke-width="0.9"/>
    <circle cx="19" cy="15.5" r="2.7" fill="#e0f2fe" stroke="#0284c7" stroke-width="0.8"/>
    <path d="M17.6 15.5H20.4M19 14.1V16.9" stroke="#0369a1" stroke-width="0.9"/>
    <circle cx="25.8" cy="10.2" r="1.6" fill="#22c55e"/>
    <circle cx="25.8" cy="21.5" r="1.6" fill="#ef4444"/>
  </svg>`,

  lcd1602: `<svg viewBox="0 0 40 32" width="36" height="28" fill="none" aria-hidden="true">
    <path d="M11 25V30M17 25V30M23 25V30M29 25V30" stroke="#94a3b8" stroke-width="1.7" stroke-linecap="round"/>
    <rect x="2.5" y="5.5" width="35" height="19.5" rx="2" fill="#166534" stroke="#14532d" stroke-width="1.1"/>
    <rect x="5" y="8" width="30" height="14.5" rx="1.4" fill="#0f172a"/>
    <rect x="7" y="10" width="26" height="10.5" rx="0.8" fill="#4ade80"/>
    <line x1="8.8" y1="13" x2="29" y2="13" stroke="#14532d" stroke-width="1.4" stroke-dasharray="2.1 1.3"/>
    <line x1="8.8" y1="17.2" x2="24" y2="17.2" stroke="#14532d" stroke-width="1.4" stroke-dasharray="2.1 1.3"/>
  </svg>`,

  battery_9v: `<svg viewBox="0 0 40 32" width="36" height="28" fill="none" aria-hidden="true">
    <path d="M16 7.5V3.5" stroke="#dc2626" stroke-width="2" stroke-linecap="round"/>
    <path d="M24 7.5V3.5" stroke="#1f2937" stroke-width="2" stroke-linecap="round"/>
    <rect x="13.5" y="7" width="5" height="3.2" rx="1" fill="#cbd5e1" stroke="#64748b" stroke-width="0.8"/>
    <rect x="21.5" y="7" width="5" height="3.2" rx="1" fill="#cbd5e1" stroke="#64748b" stroke-width="0.8"/>
    <rect x="10.5" y="9.8" width="19" height="19.5" rx="2.4" fill="#18181b" stroke="#3f3f46" stroke-width="1.1"/>
    <rect x="10.5" y="9.8" width="19" height="6.8" rx="1.8" fill="#eab308"/>
    <text x="20" y="23.5" text-anchor="middle" fill="#fde047" font-size="8.2" font-weight="800" font-family="ui-sans-serif, system-ui, sans-serif">9V</text>
    <path d="M14.5 13.2H17.5M16 11.7V14.7" stroke="#1f1800" stroke-width="1.2" stroke-linecap="round"/>
    <path d="M22.5 13.2H25.5" stroke="#1f1800" stroke-width="1.2" stroke-linecap="round"/>
  </svg>`,

  slide_switch: `<svg viewBox="0 0 40 32" width="36" height="28" fill="none" aria-hidden="true">
    <path d="M12 22V29.5M20 22V29.5M28 22V29.5" stroke="#94a3b8" stroke-width="2" stroke-linecap="round"/>
    <rect x="6" y="12.5" width="28" height="9.5" rx="2" fill="#64748b" stroke="#334155" stroke-width="1.1"/>
    <rect x="9" y="14.6" width="22" height="5.2" rx="1.2" fill="#1e293b"/>
    <rect x="11" y="6.8" width="9.5" height="12.5" rx="1.6" fill="#0f172a" stroke="#475569" stroke-width="1"/>
    <line x1="13.8" y1="9" x2="13.8" y2="14.5" stroke="#94a3b8" stroke-width="1"/>
    <line x1="17.6" y1="9" x2="17.6" y2="14.5" stroke="#94a3b8" stroke-width="1"/>
  </svg>`,

  dc_motor: `<svg viewBox="0 0 40 32" width="36" height="28" fill="none" aria-hidden="true">
    <path d="M7.5 12H3.5M7.5 20H3.5" stroke="#94a3b8" stroke-width="2" stroke-linecap="round"/>
    <rect x="28" y="14.2" width="8.5" height="3.6" rx="1" fill="#cbd5e1" stroke="#64748b" stroke-width="0.9"/>
    <ellipse cx="32.5" cy="16" rx="2.6" ry="7.2" fill="#ef4444" fill-opacity="0.82" stroke="#991b1b" stroke-width="0.9"/>
    <rect x="7" y="8" width="21.5" height="16" rx="3" fill="#facc15" stroke="#a16207" stroke-width="1.1"/>
    <rect x="21" y="8" width="7.5" height="16" rx="2" fill="#cbd5e1" stroke="#64748b" stroke-width="1"/>
    <text x="14.2" y="19" text-anchor="middle" fill="#713f12" font-size="8.5" font-weight="800" font-family="ui-sans-serif, system-ui, sans-serif">M</text>
  </svg>`,

  transistor_npn: `<svg viewBox="0 0 40 32" width="36" height="28" fill="none" aria-hidden="true">
    <path d="M13 19.5V29.5M20 19.5V29.5M27 19.5V29.5" stroke="#94a3b8" stroke-width="2" stroke-linecap="round"/>
    <path d="M10.5 14C10.5 8.5 14.7 5.5 20 5.5C25.3 5.5 29.5 8.5 29.5 14V19.5H10.5V14Z" fill="#18181b" stroke="#52525b" stroke-width="1.1"/>
    <path d="M12.5 17.5H27.5" stroke="#71717a" stroke-width="1" opacity="0.65"/>
    <path d="M14.5 11.2C15.6 9.4 17.4 8.5 19.4 8.4" stroke="#a1a1aa" stroke-width="1.3" stroke-linecap="round" opacity="0.7"/>
    <text x="20" y="15.8" text-anchor="middle" fill="#d4d4d8" font-size="5.6" font-weight="700" font-family="ui-monospace, monospace">NPN</text>
  </svg>`,

  neopixel_8: `<svg viewBox="0 0 40 32" width="36" height="28" fill="none" aria-hidden="true">
    <path d="M14 20.5V28M20 20.5V28M26 20.5V28" stroke="#94a3b8" stroke-width="1.7" stroke-linecap="round"/>
    <rect x="2.5" y="10.5" width="35" height="10" rx="2" fill="#1e293b" stroke="#475569" stroke-width="1.1"/>
    <rect x="4.5" y="13" width="3.1" height="5" rx="0.5" fill="#ef4444"/>
    <rect x="8.5" y="13" width="3.1" height="5" rx="0.5" fill="#f97316"/>
    <rect x="12.5" y="13" width="3.1" height="5" rx="0.5" fill="#facc15"/>
    <rect x="16.5" y="13" width="3.1" height="5" rx="0.5" fill="#22c55e"/>
    <rect x="20.5" y="13" width="3.1" height="5" rx="0.5" fill="#06b6d4"/>
    <rect x="24.5" y="13" width="3.1" height="5" rx="0.5" fill="#3b82f6"/>
    <rect x="28.5" y="13" width="3.1" height="5" rx="0.5" fill="#8b5cf6"/>
    <rect x="32.5" y="13" width="3.1" height="5" rx="0.5" fill="#ec4899"/>
  </svg>`,
};

/** Crisp 16x16 workstation toolbar SVG icons (monochrome stroke/duotone). */
export const TOOLBAR_ICONS = {
  play: `<svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M4 2.75a.75.75 0 0 1 1.13-.65l8.25 4.75a.75.75 0 0 1 0 1.3l-8.25 4.75A.75.75 0 0 1 4 12.25v-9.5Z"/></svg>`,
  stop: `<svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" aria-hidden="true"><rect x="3.5" y="3.5" width="9" height="9" rx="1.5"/></svg>`,
  soundOn: `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 6h2.7L8.5 3v10L5.2 10H2.5V6Z"/><path d="M11 5.5a3.5 3.5 0 0 1 0 5"/><path d="M12.8 3.6a6 6 0 0 1 0 8.8"/></svg>`,
  soundOff: `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 6h2.7L8.5 3v10L5.2 10H2.5V6Z"/><path d="m11 6 3 4m0-4-3 4"/></svg>`,
  sun: `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="2.8"/><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M12.6 3.4l-1.1 1.1M4.5 11.5l-1.1 1.1"/></svg>`,
  moon: `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.2 9.6A5.5 5.5 0 0 1 6.4 2.8a5.5 5.5 0 1 0 6.8 6.8Z"/></svg>`,
  probe: `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m2.5 13.5 2.4-5 6.8-6.8 2.6 2.6-6.8 6.8-5 2.4Z"/><path d="m10.2 3.2 2.6 2.6"/></svg>`,
  code: `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 4.5 2 8l3.5 3.5"/><path d="M10.5 4.5 14 8l-3.5 3.5"/><path d="m9 3-2 10"/></svg>`,
  xray: `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="3" width="12" height="10" rx="1.6"/><path d="M5.5 6.5h5M5.5 9.5h5" stroke-dasharray="1.5 1.5"/></svg>`,
  eco: `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 3C7 3 3 6.2 3 12c5.8 0 10-3.2 10-9Z"/><path d="M3 13c2-2.2 4.5-4 7.5-5.5"/></svg>`,
  presenter: `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="2.5" width="12" height="8" rx="1.2"/><path d="M8 10.5V13.5M5.5 13.5h5"/></svg>`,
  undo: `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.2 4 3 7.2l3.2 3.2"/><path d="M3 7.2h6.8a3.2 3.2 0 1 1 0 6.4H8"/></svg>`,
  redo: `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.8 4 13 7.2 9.8 10.4"/><path d="M13 7.2H6.2a3.2 3.2 0 1 0 0 6.4H8"/></svg>`,
  save: `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 2.5h8l2.5 2.5v8.5H3V2.5Z"/><path d="M5.5 2.5v4h4.5v-4"/><path d="M5.5 13.5V9.5h5v4"/></svg>`,
  open: `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 4.5a1.5 1.5 0 0 1 1.5-1.5h3l1.5 1.6h4.5A1.5 1.5 0 0 1 14 6.1v5.4a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5v-7Z"/></svg>`,
  clear: `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5h10M6 4.5V3h4v1.5M4.5 4.5l.7 8.5h5.6l.7-8.5"/></svg>`,
  repair: `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.4 2.7a3.4 3.4 0 0 0-3.3 4.3L2.8 11.3a1.4 1.4 0 0 0 2 2l4.3-4.3a3.4 3.4 0 0 0 4.2-3.4l-2 2-1.8-.5-.5-1.8 1.4-2.6Z"/></svg>`,
  camTop: `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="2.5" width="11" height="11" rx="1.5"/><circle cx="8" cy="8" r="2"/></svg>`,
  camIso: `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2 13.5 5v6L8 14 2.5 11V5L8 2Z"/><path d="M2.5 5 8 8l5.5-3M8 8v6"/></svg>`,
  camReset: `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8a5 5 0 1 0 1.4-3.5L3 6"/><path d="M3 2.8V6h3.2"/></svg>`,
  move: `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2v12M2 8h12M6 4l2-2 2 2M6 12l2 2 2-2M4 6 2 8l2 2M12 6l2 2-2 2"/></svg>`,
  trash: `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5h10M6 4.5V3h4v1.5M4.5 4.5l.7 8.5h5.6l.7-8.5"/></svg>`,
  chevronDown: `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>`,
  chevronUp: `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 10 4-4 4 4"/></svg>`,
} as const;
