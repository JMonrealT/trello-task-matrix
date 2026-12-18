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

  function placeInOrder(points, spacing, height, choosePosition) {
    const lastByRow = new Map();
    let previous = -0.02;
    return points.map(({y}, index) => {
      // Adjacent vertical bins can contain points less than one diameter apart.
      const row = Math.floor(y * height / spacing);
      const nearby = Math.max(lastByRow.get(row - 1) ?? -Infinity,
        lastByRow.get(row) ?? -Infinity, lastByRow.get(row + 1) ?? -Infinity);
      const position = choosePosition(Math.max(previous + 0.02, nearby + 1), index);
      lastByRow.set(row, position);
      previous = position;
      return position;
    });
  }

  function projectUrgency(cards, categories, width, height, fit, maxHit) {
    const points = cards.map(card => ({card, priority: Number(card.coordinates.y)}));
    const yRange = range(points, 'priority', 9, fit);
    const columns = categories.map(category => points
      .filter(({card}) => card.urgency === category)
      .map(({card, priority}) => ({
        card, y: fraction(priority, yRange), deadline: Date.parse(card.due) || 0,
      }))
      .sort((a, b) => a.deadline - b.deadline || Number(a.card.coordinates.x) - Number(b.card.coordinates.x)));
    const bandWidth = width / categories.length;
    const minPositions = (column, spacing) => placeInOrder(column, spacing, height, limit => limit);
    const fits = spacing => columns.every(column => !column.length
      || (minPositions(column, spacing).at(-1) + 1) * spacing <= bandWidth);

    const upperSpacing = maxHit + 4;
    let spacing = upperSpacing;
    if (!fits(spacing)) {
      let low = 0, high = upperSpacing;
      for (let i = 0; i < 12; i++) {
        const middle = (low + high) / 2;
        if (fits(middle)) low = middle;
        else high = middle;
      }
      spacing = low || Math.min(1, bandWidth / Math.max(1, cards.length));
    }

    return {
      xTicks: [],
      yTicks: ticks(yRange, Math.max(2, Math.floor(height / 56)))
        .map(value => ({value, position: fraction(value, yRange)})),
      marks: columns.flatMap((column, band) => {
        if (!column.length) return [];
        const first = column[0].deadline, span = column.at(-1).deadline - first;
        const farLimits = minPositions([...column].reverse(), spacing).reverse();
        const available = bandWidth / spacing - 1;
        const positions = placeInOrder(column, spacing, height, (minimum, index) => {
          const time = span ? (column[index].deadline - first) / span : (index + 0.5) / column.length;
          return Math.max(minimum, Math.min(time * available, available - farLimits[index]));
        });
        return column.map(({card, y}, index) => ({
          x: (band + (positions[index] + 0.5) * spacing / bandWidth) / categories.length,
          y, cards: [card], scale: spacing / upperSpacing,
        }));
      }),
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
  function placeLabels(anchors, width, height, legend) {
    const blocked = anchors.map(({x, y, radius}) => ({
      x: x - radius, y: y - radius, w: radius * 2, h: radius * 2,
    }));
    if (legend) blocked.push(legend);

    const overlap = (a, b) => Math.max(0, Math.min(a.x + a.w + 3, b.x + b.w) - Math.max(a.x - 3, b.x))
      * Math.max(0, Math.min(a.y + a.h + 3, b.y + b.h) - Math.max(a.y - 3, b.y));

    return anchors.map(({x, y, radius, labelWidth: w, labelHeight: h}) => {
      let best, bestCost = Infinity, bestCollision;
      const consider = (left, top) => {
        const label = {
          x: Math.max(2, Math.min(width - w - 2, left)),
          y: Math.max(2, Math.min(height - h - 2, top)),
          w, h,
        };
        const distance = Math.hypot(
          Math.max(label.x - x, x - label.x - w, 0),
          Math.max(label.y - y, y - label.y - h, 0),
        );
        const displacement = Math.abs(distance - radius - 7);
        if (displacement >= bestCost) return;
        const collision = blocked.reduce((sum, obstacle) =>
          sum + overlap(label, obstacle) * (obstacle === legend ? 10 : 2), 0);
        const cost = displacement + (collision ? 2 * Math.hypot(width, height) + collision : 0);
        if (cost < bestCost) {
          best = label;
          bestCost = cost;
          bestCollision = collision;
        }
      };
      // Keep labels near their markers, using more of the plot when a row is crowded.
      for (const extra of [0, 15, 32, 54, 80, 110, 150, 200, 260]) {
        const offset = radius + 7 + extra;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, -1], [0, 1], [1, -1], [-1, -1], [1, 1], [-1, 1]]) {
          consider(x + dx * (offset + w / 2) - w / 2, y + dy * (offset + h / 2) - h / 2);
        }
        if (bestCost < 1) break;
      }
      if (bestCollision || bestCost > 40) {
        for (let top = 2; top < height; top += Math.max(14, h / 2)) {
          for (let left = 2; left < width; left += Math.max(30, w / 3)) consider(left, top);
        }
      }
      blocked.push(best);
      return best;
    });
  }

  return {project, projectUrgency, orbit, placeLabels};
})();

if (typeof module !== 'undefined') module.exports = MatrixScatter;
