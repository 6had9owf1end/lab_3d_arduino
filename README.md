# Blender-генераторы 3D-моделей для веб-симулятора Arduino (Three.js)

Набор параметрических Python-скриптов (`bpy`), которые создают 4 low-poly модели без Boolean-операций и экспортируют их в `.glb` с `export_extras=True` (в Three.js попадают в `object.userData`).

## Соглашения
- **Масштаб:** `1` единица Blender = `1 см` (`unit_settings.system = 'NONE'`, `scale_length = 1.0`).
- **Шаг сетки пинов:** `PITCH = 0.254` (2.54 мм).
- **Бюджет сцены:** базовый комплект (по 1 модели каждого типа) укладывается примерно в **8–10 тыс. треугольников**, оставляя запас под множество светодиодов, резисторов и проводов в рамках лимита 15–25 тыс. треугольников.
- **Трансформы:** перед экспортом ко всем мешам применяется `Apply Scale & Rotation`, все Empty имеют единичный масштаб и нулевой поворот.
- **Совместимость:** проверено на Blender 5.3.1 (также совместимо с 3.6 LTS – 4.x).

## Структура папок
```text
blender_scripts/
  common.py            # Общие константы, материалы, bmesh-утилиты и экспорт GLB
  gen_breadboard.py    # -> assets/models/breadboard_400.glb
  gen_arduino_uno.py   # -> assets/models/arduino_uno.glb
  gen_led.py           # -> assets/models/led_5mm.glb
  gen_resistor.py      # -> assets/models/resistor.glb
assets/
  models/              # Сюда автоматически экспортируются .glb файлы
```

## Запуск из консоли (headless)

### По отдельности
```bash
blender --background --python blender_scripts/gen_breadboard.py
blender --background --python blender_scripts/gen_arduino_uno.py
blender --background --python blender_scripts/gen_led.py
blender --background --python blender_scripts/gen_resistor.py
```

### Все 4 модели сразу — Windows PowerShell
```powershell
$blender = "blender" # или полный путь, например: "C:\Program Files\Blender Foundation\Blender 4.2\blender.exe"
Get-ChildItem "blender_scripts\gen_*.py" | ForEach-Object {
    & $blender --background --python $_.FullName
}
```

### Все 4 модели сразу — Linux / macOS
```bash
for s in blender_scripts/gen_*.py; do
    blender --background --python "$s"
done
```

### Запуск из интерфейса Blender
1. Откройте вкладку **Scripting**.
2. Откройте нужный скрипт `blender_scripts/gen_*.py`.
3. Нажмите **Run Script** — модель построится в сцене и сохранится в `assets/models/`.

## Описание моделей

| Файл | Ключевые меши | Слоты материалов / особенности | Empty-пустышки |
|---|---|---|---|
| `breadboard_400.glb` | `breadboard_body`, `breadboard_holes`, `breadboard_rails` | Металлические шины внутри для рентген-режима; отверстия без Boolean | 400 шт.: `hole_A1..hole_E30`, `hole_F1..hole_J30`, `rail_TP_1..25`, `rail_TN_1..25`, `rail_BP_1..25`, `rail_BN_1..25` |
| `arduino_uno.glb` | `arduino_pcb`, `arduino_headers`, `arduino_components`, `LED_ON`, `LED_L` | Размер `6.86 × 5.34 см`; отдельные меши и материалы `mat_LED_ON`, `mat_LED_L` | 26 шт.: `pin_D0..pin_D13`, `pin_A0..pin_A5`, `pin_5V`, `pin_3V3`, `pin_GND_1..3`, `pin_VIN` |
| `led_5mm.glb` | `led_bulb`, `led_legs` | Срез юбки на катоде (`+X`), анод длиннее катода, полупрозрачная колба; Origin на уровне входа в макетку | `leg_anode`, `leg_cathode` (расстояние `0.254`) |
| `resistor.glb` | `resistor_body`, `resistor_legs` | На `resistor_body` отдельные слоты: `resistor_ceramic`, `band_1`, `band_2`, `band_3`, `band_4` (по умолчанию 220 Ω ±5%); Origin на уровне входа ножек | `leg_1`, `leg_2` (расстояние `4 * PITCH = 1.016`) |

## Короткая заметка для Three.js
- `export_yup=True`: оси экспортированы в стандартную систему Three.js (`+Y` вверх).
- Позиции пинов, отверстий и ножек удобно получать через `gltf.scene.getObjectByName("hole_E10")`.
- Для перекраски резистора меняйте `material.color` на меше `resistor_body` (или его дочерних примитивах, разделённых glTF-экспортером по материалам `band_1..band_4`).
- Для индикации `LED_ON`, `LED_L` и `led_bulb` меняйте `material.emissive` / `emissiveIntensity` (и цвет/прозрачность для имитации копоти).
