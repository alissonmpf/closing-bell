export type Rect = { x: number; y: number; w: number; h: number };

/**
 * Squarified treemap (Bruls, Huizing and van Wijk, 2000): one rectangle per value, in the same order,
 * with areas proportional to the values. Rows grow while that keeps their rectangles closer to square.
 * Values should be positive and sorted from largest to smallest.
 */
export function squarify(values: number[], into: Rect): Rect[] {
  const total = values.reduce((sum, v) => sum + v, 0);
  if (!total || into.w <= 0 || into.h <= 0) return values.map(() => ({ x: into.x, y: into.y, w: 0, h: 0 }));
  const areas = values.map((v) => (v * into.w * into.h) / total);
  const out: Rect[] = [];
  let { x, y, w, h } = into;

  // The worst width-to-height ratio in a row of `areas` laid along a side of length `side`.
  const worst = (row: number[], side: number) => {
    const sum = row.reduce((a, b) => a + b, 0);
    return Math.max((side * side * Math.max(...row)) / (sum * sum), (sum * sum) / (side * side * Math.min(...row)));
  };
  const place = (row: number[]) => {
    const sum = row.reduce((a, b) => a + b, 0);
    if (w >= h) {
      const width = sum / h;
      let top = y;
      for (const a of row) out.push({ x, y: top, w: width, h: a / width }), (top += a / width);
      x += width;
      w -= width;
    } else {
      const height = sum / w;
      let left = x;
      for (const a of row) out.push({ x: left, y, w: a / height, h: height }), (left += a / height);
      y += height;
      h -= height;
    }
  };

  let row: number[] = [];
  for (const area of areas) {
    const side = Math.min(w, h);
    if (row.length && worst([...row, area], side) > worst(row, side)) {
      place(row);
      row = [];
    }
    row.push(area);
  }
  if (row.length) place(row);
  return out;
}
