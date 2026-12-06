import { readFileSync } from 'node:fs';
import {
  buildShapeBaseline,
  compareBaselines,
  differingPaths,
  stripDescriptions,
} from '../scripts/tool-shapes.mjs';

/**
 * Every tool's parameters, held to a committed baseline (T:4227). A trim of
 * tool prose must change prose only; this compares each tool's definition with
 * its descriptions stripped against __tests__/fixtures/tool-shapes.json, on
 * every surface, so a removed or renamed parameter, a type, enum, default,
 * required or annotation change fails CI instead of shipping.
 *
 * Changing a parameter on purpose? Regenerate the baseline and commit it with
 * the change: `node scripts/tool-schema-report.mjs --baseline`.
 */
const BASELINE = JSON.parse(readFileSync(new URL('./fixtures/tool-shapes.json', import.meta.url), 'utf8'));

describe('tool shapes', () => {
  it('match the committed baseline on every surface (descriptions aside)', async () => {
    const problems = compareBaselines(BASELINE, await buildShapeBaseline());
    if (problems.length) {
      throw new Error(
        'Tool parameters differ from __tests__/fixtures/tool-shapes.json:\n  '
        + `${problems.join('\n  ')}\n`
        + 'If the change is intended, run `node scripts/tool-schema-report.mjs --baseline` '
        + 'in mcp-server and commit the fixture with it.',
      );
    }
  });
});

describe('stripDescriptions', () => {
  it('drops description keywords but keeps a parameter named description', () => {
    const schema = {
      description: 'tool prose',
      inputSchema: {
        type: 'object',
        properties: {
          description: { type: 'string', description: 'the task description' },
          status: { type: 'string', enum: ['a', 'b'], description: 'status' },
        },
      },
    };
    expect(stripDescriptions(schema)).toEqual({
      inputSchema: {
        type: 'object',
        properties: {
          description: { type: 'string' },
          status: { type: 'string', enum: ['a', 'b'] },
        },
      },
    });
  });
});

describe('compareBaselines', () => {
  const tool = (props) => ({ name: 't', inputSchema: { type: 'object', properties: props } });
  const baseline = (shape, names = ['t']) => ({
    surfaces: { local: names },
    shapes: { t: shape },
    surfaceShapes: {},
  });

  it('is empty when only prose changed', () => {
    const a = stripDescriptions(tool({ x: { type: 'string', description: 'long' } }));
    const b = stripDescriptions(tool({ x: { type: 'string', description: 'short' } }));
    expect(compareBaselines(baseline(a), baseline(b))).toEqual([]);
  });

  it('names a renamed parameter, an enum change and a removed tool', () => {
    const before = tool({ x: { type: 'string', enum: ['a', 'b'] } });
    const renamed = tool({ y: { type: 'string', enum: ['a', 'b'] } });
    const narrowed = tool({ x: { type: 'string', enum: ['a'] } });
    expect(compareBaselines(baseline(before), baseline(renamed))).toEqual([
      'local: t inputSchema.properties.x: {"type":"string","enum":["a","b"]} -> undefined',
      'local: t inputSchema.properties.y: undefined -> {"type":"string","enum":["a","b"]}',
    ]);
    expect(compareBaselines(baseline(before), baseline(narrowed))).toEqual([
      'local: t inputSchema.properties.x.enum[1]: "b" -> undefined',
    ]);
    expect(compareBaselines(baseline(before), { ...baseline(before, []), shapes: {} })).toEqual([
      'local: t is gone',
    ]);
  });

  it('uses a surface override where one surface serves a different shape', () => {
    const shared = tool({ x: { type: 'string' } });
    const remote = tool({});
    const expected = {
      surfaces: { local: ['t'], remote: ['t'] },
      shapes: { t: shared },
      surfaceShapes: { remote: { t: remote } },
    };
    expect(compareBaselines(expected, expected)).toEqual([]);
    expect(compareBaselines(expected, { ...expected, surfaceShapes: {} })).toEqual([
      'remote: t inputSchema.properties.x: undefined -> {"type":"string"}',
    ]);
  });

  it('caps the paths it reports per tool', () => {
    const many = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`p${i}`, i]));
    expect(differingPaths(many, {})).toHaveLength(20);
  });
});
