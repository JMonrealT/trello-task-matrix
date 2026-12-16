'use strict';

const MatrixScatter = (() => {
  function range(points, axis, maximum, fit) {
    if (!fit || !points.length) return [0, maximum];
    let low = maximum;
    let high = 0;
    for (const point of points) {
      low = Math.min(low, point[axis]);
      high = Math.max(high, point[axis]);
    }
    const pad = Math.max((high - low) * 0.08, maximum * 0.004);
    return [Math.max(0, low - pad), Math.min(maximum, high + pad)];
  }

  function ticks([low, high], limit) {
    const raw = (high - low) / limit;
    const power = 10 ** Math.floor(Math.log10(raw));
    const step = ([1, 2, 2.5, 5, 10].find(unit => unit * power >= raw) ?? 10) * power;
    const interior = [];
    for (let i = Math.ceil(low / step); i * step <= high; i++) {
      const value = i * step;
      if (value - low > step * 0.35 && high - value > step * 0.35) {
        interior.push(value);
      }
    }
    return [low, ...interior, high];
  }

  const xScale = value => Math.log10(1 + value);
  const xValue = position => Math.expm1(position * Math.LN10);
  const fraction = (value, [low, high]) => (value - low) / (high - low);

  function logarithmicTicks(xRange, width) {
    const [low, high] = xRange;
    const candidates = [0, 1, 2, 5, 10, 20, 50, 100, 200, 500, 999];
    const visible = candidates.filter(value => xScale(value) > low && xScale(value) < high);
    const values = visible.length >= 2 ? visible : ticks([xValue(low), xValue(high)], 5).slice(1, -1);

    const marks = [{value: low === 0 ? 0 : xValue(low), position: 0}];
    const spacing = 44 / width;
    for (const value of values) {
      const position = fraction(xScale(value), xRange);
      if (position - marks.at(-1).position >= spacing && 1 - position >= spacing) {
        marks.push({value, position});
      }
    }
    marks.push({value: high === 3 ? 999 : xValue(high), position: 1});
    return marks;
  }

  function project(cards, width, height, fit) {
    const points = cards.map(card => ({
      card, x: xScale(Number(card.coordinates.x)), y: Number(card.coordinates.y),
    }));
    const xRange = range(points, 'x', 3, fit);
    const yRange = range(points, 'y', 9, fit);
    const marks = new Map();
    for (const point of points) {
      const {x, y} = point.card.coordinates;
      const key = x + '|' + y;
      if (!marks.has(key)) {
        marks.set(key, {x: fraction(point.x, xRange), y: fraction(point.y, yRange), cards: []});
      }
      marks.get(key).cards.push(point.card);
    }
    return {
      marks: [...marks.values()],
      xTicks: logarithmicTicks(xRange, width),
      yTicks: ticks(yRange, Math.max(2, Math.floor(height / 56)))
        .map(value => ({value, position: fraction(value, yRange)})),
    };
  }

  function orbit(count, width, height, anchorX, anchorY, diameter = 24) {
    // Pack each ring with enough room for separate card buttons.
    const spacing = diameter + 3;
    const rings = [];
    let remaining = count;
    for (let radius = spacing * 0.7; remaining > 0; radius += spacing) {
      const capacity = Math.floor(Math.PI / Math.asin(spacing / (2 * radius)));
      const size = Math.min(remaining, capacity);
      rings.push({radius, size});
      remaining -= size;
    }
    const largest = rings.at(-1).radius;
    const availableRadius = Math.min(width, height) / 2 - 1;
    const footprint = largest + diameter / 2;
    const scale = Math.max(0, Math.min(1, availableRadius / footprint));
    const padding = footprint * scale + 1;
    const x = Math.max(padding, Math.min(width - padding, anchorX));
    const y = Math.max(padding, Math.min(height - padding, anchorY));
    const radii = rings.map(ring => ring.radius * scale);
    const offsets = rings.flatMap(({size}, i) => Array.from({length: size}, (_, slot) => {
      const angle = -Math.PI / 2 + slot * 2 * Math.PI / size;
      return {x: radii[i] * Math.cos(angle), y: radii[i] * Math.sin(angle)};
    }));
    return {x, y, radii, offsets, scale};
  }
  return {project, orbit};
})();

if (typeof module !== 'undefined') module.exports = MatrixScatter;
