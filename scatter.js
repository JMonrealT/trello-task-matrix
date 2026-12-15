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

  function project(cards, width, height, fit) {
    const points = cards.map(card => ({
      card, x: Number(card.coordinates.x), y: Number(card.coordinates.y),
    }));
    const xRange = range(points, 'x', 999, fit);
    const yRange = range(points, 'y', 9, fit);
    const fraction = (value, [low, high]) => (value - low) / (high - low);
    // Keep every singleton at its real position and combine only marks that overlap.
    const spacing = 26;
    const buckets = new Map(), marks = [];
    for (const point of points) {
      const x = fraction(point.x, xRange) * width;
      const y = fraction(point.y, yRange) * height;
      const col = Math.floor(x / spacing), row = Math.floor(y / spacing);
      let nearest, distance = spacing;
      for (let i = col - 1; i <= col + 1; i++) {
        for (let j = row - 1; j <= row + 1; j++) {
          for (const mark of buckets.get(i + '|' + j) ?? []) {
            const gap = Math.hypot(mark.x - x, mark.y - y);
            if (gap < distance) {
              nearest = mark;
              distance = gap;
            }
          }
        }
      }
      if (nearest) {
        nearest.cards.push(point.card);
      } else {
        const mark = {x, y, cards: [point.card]};
        const key = col + '|' + row;
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push(mark);
        marks.push(mark);
      }
    }
    return {
      marks: marks.map(({x, y, cards}) => ({x: x / width, y: y / height, cards})),
      xTicks: ticks(xRange, Math.max(2, Math.floor(width / 105)))
        .map(value => ({value, position: fraction(value, xRange)})),
      yTicks: ticks(yRange, Math.max(2, Math.floor(height / 56)))
        .map(value => ({value, position: fraction(value, yRange)})),
    };
  }
  return {project};
})();

if (typeof module !== 'undefined') module.exports = MatrixScatter;
