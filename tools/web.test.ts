// Tests for the screens' pure logic.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { squarify, type Rect } from '../web/src/treemap.ts';

const area = (r: Rect) => r.w * r.h;
const overlap = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

describe('squarify', () => {
  it('splits four equal values in a square into four squares', () => {
    const rects = squarify([1, 1, 1, 1], { x: 0, y: 0, w: 2, h: 2 });
    assert.deepEqual(rects.map((r) => [r.w, r.h]), [[1, 1], [1, 1], [1, 1], [1, 1]]);
  });

  it('keeps areas proportional, inside the container and apart, for skewed market volumes', () => {
    const values = [2493, 1038, 818, 400, 250, 120, 80, 40, 20, 9, 5, 2, 1, 1, 0.5];
    const box = { x: 10, y: 20, w: 900, h: 500 };
    const rects = squarify(values, box);
    const total = values.reduce((a, b) => a + b, 0);
    rects.forEach((r, i) => {
      assert.ok(Math.abs(area(r) - (values[i] / total) * area(box)) < 1e-6, `area of ${i}`);
      assert.ok(r.x >= box.x - 1e-9 && r.y >= box.y - 1e-9 && r.x + r.w <= box.x + box.w + 1e-6 && r.y + r.h <= box.y + box.h + 1e-6, `${i} inside`);
      for (const other of rects.slice(i + 1)) assert.ok(overlap(r, other) < 1e-6, `${i} overlaps`);
    });
  });

  it('keeps the largest rectangles close to square', () => {
    const rects = squarify([6, 6, 4, 3, 2, 2, 1], { x: 0, y: 0, w: 6, h: 4 });
    for (const r of rects.slice(0, 3)) assert.ok(Math.max(r.w / r.h, r.h / r.w) < 2, `ratio ${r.w}x${r.h}`);
  });

  it('gives empty rectangles for nothing to lay out', () => {
    assert.deepEqual(squarify([], { x: 0, y: 0, w: 10, h: 10 }), []);
    assert.deepEqual(squarify([0, 0], { x: 1, y: 2, w: 10, h: 10 }), [{ x: 1, y: 2, w: 0, h: 0 }, { x: 1, y: 2, w: 0, h: 0 }]);
  });
});

describe('translations', () => {
  it('has Portuguese for every string the screens and the API show', async () => {
    const { readFileSync, readdirSync } = await import('node:fs');
    const pt = JSON.parse(readFileSync('i18n/pt-BR.json', 'utf8'));
    const files = [...readdirSync('web/src').map((f) => `web/src/${f}`), 'worker/index.ts'];
    const strings = files.flatMap((file) => {
      const code = readFileSync(file, 'utf8');
      return [...code.matchAll(/\bt\((?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")/g), ...code.matchAll(/error: '([^']+)'/g)].map((m) => m[1] ?? m[2]);
    });
    assert.ok(strings.length > 30, `found only ${strings.length} strings`);
    assert.deepEqual(strings.filter((s) => !(s in pt)), []);
    assert.deepEqual(Object.keys(pt).filter((k) => !strings.includes(k)), [], 'unused translations');
  });
});
