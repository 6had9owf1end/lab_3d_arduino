/**
 * Native Blockly JSON workspace presets mirroring ArduinoRunner SKETCH_TEMPLATES.
 * Pure data — zero DOM / Three.js dependencies.
 */

type BlockNode = {
  type: string;
  fields?: Record<string, unknown>;
  inputs?: Record<string, { block?: BlockNode; shadow?: BlockNode }>;
  extraState?: Record<string, unknown>;
  next?: { block: BlockNode };
};

function chain(blocks: BlockNode[]): BlockNode | undefined {
  if (blocks.length === 0) return undefined;
  for (let i = 0; i < blocks.length - 1; i++) {
    blocks[i].next = { block: blocks[i + 1] };
  }
  return blocks[0];
}

function num(n: number): { shadow: BlockNode } {
  return { shadow: { type: 'math_number', fields: { NUM: n } } };
}

function txt(s: string): { shadow: BlockNode } {
  return { shadow: { type: 'text', fields: { TEXT: s } } };
}

function dWrite(pin: string, state: 'HIGH' | 'LOW'): BlockNode {
  return { type: 'arduino_digital_write', fields: { PIN: pin, STATE: state } };
}

function waitMs(ms: number): BlockNode {
  return { type: 'arduino_delay', fields: { UNIT: 'ms' }, inputs: { TIME: num(ms) } };
}

function makeWorkspace(
  setupBlocks: BlockNode[],
  loopBlocks: BlockNode[],
  variables: Array<{ id: string; name: string }> = [],
): Record<string, unknown> {
  const inputs: Record<string, { block: BlockNode }> = {};
  const s = chain(setupBlocks);
  const l = chain(loopBlocks);
  if (s) inputs.SETUP = { block: s };
  if (l) inputs.LOOP = { block: l };

  return {
    blocks: {
      languageVersion: 0,
      blocks: [
        {
          type: 'arduino_setup_loop',
          x: 24,
          y: 24,
          inputs,
        },
      ],
    },
    ...(variables.length > 0 ? { variables } : {}),
  };
}

export const BLOCKLY_PRESETS: Record<string, Record<string, unknown>> = {
  blink: makeWorkspace(
    [],
    [dWrite('13', 'HIGH'), waitMs(800), dWrite('13', 'LOW'), waitMs(800)],
  ),

  traffic: makeWorkspace(
    [],
    [
      // Красный
      dWrite('13', 'HIGH'),
      dWrite('12', 'LOW'),
      dWrite('11', 'LOW'),
      waitMs(2000),
      // Красный + жёлтый
      dWrite('12', 'HIGH'),
      waitMs(800),
      // Зелёный
      dWrite('13', 'LOW'),
      dWrite('12', 'LOW'),
      dWrite('11', 'HIGH'),
      waitMs(2000),
      // Мигающий зелёный (3 раза)
      {
        type: 'controls_repeat_ext',
        inputs: {
          TIMES: num(3),
          DO: {
            block: chain([
              dWrite('11', 'LOW'),
              waitMs(300),
              dWrite('11', 'HIGH'),
              waitMs(300),
            ])!,
          },
        },
      },
      // Жёлтый
      dWrite('11', 'LOW'),
      dWrite('12', 'HIGH'),
      waitMs(1000),
    ],
  ),

  nightlight: makeWorkspace(
    [],
    [
      {
        type: 'variables_set',
        fields: { VAR: { id: 'var_svet' } },
        inputs: {
          VALUE: { block: { type: 'arduino_analog_read', fields: { PIN: 'A0' } } },
        },
      },
      {
        type: 'arduino_serial_println',
        inputs: {
          VALUE: { block: { type: 'variables_get', fields: { VAR: { id: 'var_svet' } } } },
        },
      },
      {
        type: 'controls_if',
        extraState: { hasElse: true },
        inputs: {
          IF0: {
            block: {
              type: 'logic_compare',
              fields: { OP: 'LT' },
              inputs: {
                A: { block: { type: 'variables_get', fields: { VAR: { id: 'var_svet' } } } },
                B: num(400),
              },
            },
          },
          DO0: { block: dWrite('13', 'HIGH') },
          ELSE: { block: dWrite('13', 'LOW') },
        },
      },
      waitMs(500),
    ],
    [{ id: 'var_svet', name: 'svet' }],
  ),

  dimmer: makeWorkspace(
    [],
    [
      {
        type: 'variables_set',
        fields: { VAR: { id: 'var_raw' } },
        inputs: {
          VALUE: { block: { type: 'arduino_analog_read', fields: { PIN: 'A0' } } },
        },
      },
      {
        type: 'variables_set',
        fields: { VAR: { id: 'var_bright' } },
        inputs: {
          VALUE: {
            block: {
              type: 'arduino_map',
              inputs: {
                VALUE: { block: { type: 'variables_get', fields: { VAR: { id: 'var_raw' } } } },
                IN_MIN: num(0),
                IN_MAX: num(1023),
                OUT_MIN: num(0),
                OUT_MAX: num(255),
              },
            },
          },
        },
      },
      {
        type: 'arduino_analog_write',
        fields: { PIN: '9' },
        inputs: {
          VALUE: { block: { type: 'variables_get', fields: { VAR: { id: 'var_bright' } } } },
        },
      },
      {
        type: 'arduino_serial_println',
        inputs: {
          VALUE: { block: { type: 'variables_get', fields: { VAR: { id: 'var_bright' } } } },
        },
      },
      waitMs(250),
    ],
    [
      { id: 'var_raw', name: 'raw' },
      { id: 'var_bright', name: 'brightness' },
    ],
  ),

  barrier: makeWorkspace(
    [
      {
        type: 'arduino_servo_write',
        fields: { PIN: '9' },
        inputs: { ANGLE: num(0) },
      },
    ],
    [
      {
        type: 'variables_set',
        fields: { VAR: { id: 'var_dist' } },
        inputs: {
          VALUE: {
            block: { type: 'arduino_hcsr04_distance', fields: { TRIG: '7', ECHO: '6' } },
          },
        },
      },
      {
        type: 'arduino_serial_println',
        inputs: {
          VALUE: { block: { type: 'variables_get', fields: { VAR: { id: 'var_dist' } } } },
        },
      },
      {
        type: 'controls_if',
        extraState: { hasElse: true },
        inputs: {
          IF0: {
            block: {
              type: 'logic_operation',
              fields: { OP: 'AND' },
              inputs: {
                A: {
                  block: {
                    type: 'logic_compare',
                    fields: { OP: 'GT' },
                    inputs: {
                      A: { block: { type: 'variables_get', fields: { VAR: { id: 'var_dist' } } } },
                      B: num(0),
                    },
                  },
                },
                B: {
                  block: {
                    type: 'logic_compare',
                    fields: { OP: 'LT' },
                    inputs: {
                      A: { block: { type: 'variables_get', fields: { VAR: { id: 'var_dist' } } } },
                      B: num(30),
                    },
                  },
                },
              },
            },
          },
          DO0: {
            block: {
              type: 'arduino_servo_write',
              fields: { PIN: '9' },
              inputs: { ANGLE: num(90) },
            },
          },
          ELSE: {
            block: {
              type: 'arduino_servo_write',
              fields: { PIN: '9' },
              inputs: { ANGLE: num(0) },
            },
          },
        },
      },
      waitMs(350),
    ],
    [{ id: 'var_dist', name: 'distance' }],
  ),

  lcd_smart: makeWorkspace(
    [
      {
        type: 'arduino_lcd_print',
        fields: { ROW: '0' },
        inputs: { COL: num(0), TEXT: txt('Arduino 3D Lab') },
      },
    ],
    [
      {
        type: 'arduino_lcd_print',
        fields: { ROW: '1' },
        inputs: {
          COL: num(0),
          TEXT: { block: { type: 'variables_get', fields: { VAR: { id: 'var_cnt' } } } },
        },
      },
      {
        type: 'math_change',
        fields: { VAR: { id: 'var_cnt' } },
        inputs: { DELTA: num(1) },
      },
      waitMs(600),
    ],
    [{ id: 'var_cnt', name: 'counter' }],
  ),

  empty: makeWorkspace([], []),
};
