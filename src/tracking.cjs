const samples = [];
for (let y = -14; y <= 14; y += 4) {
  for (let x = -17; x <= 17; x += 4) samples.push([x, y]);
}
const sparse = samples.filter((_, index) => index % 4 === 0);

function imageFrame(image) {
  const size = image.getSize();
  const scale = Math.min(1, 440 / Math.max(size.width, size.height));
  const reduced = image.resize({ width: Math.round(size.width * scale), height: Math.round(size.height * scale), quality: 'good' });
  const { width, height } = reduced.getSize();
  const bitmap = reduced.toBitmap();
  const pixels = new Uint8Array(width * height);
  for (let i = 0; i < pixels.length; i++) {
    const byte = i * 4;
    pixels[i] = (bitmap[byte] * 29 + bitmap[byte + 1] * 150 + bitmap[byte + 2] * 77) >> 8;
  }
  return { width, height, pixels };
}

function makeAnchor(frame, point) {
  const { width, height, pixels } = frame;
  const x = Math.min(width - 18, Math.max(17, Math.round(point.x * (width - 1))));
  const y = Math.min(height - 15, Math.max(14, Math.round(point.y * (height - 1))));
  if (width < 36 || height < 31) return null;
  const template = samples.map(([dx, dy]) => pixels[(y + dy) * width + x + dx]);
  const average = template.reduce((sum, value) => sum + value, 0) / template.length;
  const texture = template.reduce((sum, value) => sum + Math.abs(value - average), 0) / template.length;
  if (texture < 13) return null;
  return { width, height, x, y, template, point, texture };
}

function findAnchor(anchor, frame, previous = anchor) {
  const { width, height, pixels } = frame;
  if (width !== anchor.width || height !== anchor.height) return null;
  const limit = Math.min(25, Math.max(11, anchor.texture * .45));
  const sparseOffsets = sparse.map(([x, y]) => y * width + x);
  const offsets = samples.map(([x, y]) => y * width + x);
  const coarse = [];
  function score(x, y, candidates, stride) {
    const center = y * width + x;
    let distance = 0;
    for (let i = 0; i < candidates.length; i++) {
      distance += Math.abs(pixels[center + candidates[i]] - anchor.template[i * stride]);
    }
    return distance / candidates.length;
  }
  const current = score(previous.x, previous.y, offsets, 1);
  if (current <= 2.5) return previous;
  for (let y = 14; y < height - 14; y++) {
    for (let x = 17; x < width - 17; x++) {
      if (score(x, y, sparseOffsets, 4) > limit * 1.4) continue;
      const error = score(x, y, offsets, 1);
      if (error <= limit) coarse.push({ x, y, error });
    }
  }
  coarse.sort((a, b) => a.error - b.error);
  const best = coarse[0];
  if (!best) return null;
  const runnerUp = coarse.find(item => Math.hypot(item.x - best.x, item.y - best.y) > 8);
  if (runnerUp && runnerUp.error - best.error < 4) return null;
  return best;
}

function shiftedPoint(anchor, match) {
  const dx = (match.x - anchor.x) / (anchor.width - 1);
  const dy = (match.y - anchor.y) / (anchor.height - 1);
  const point = { ...anchor.point, x: anchor.point.x + dx, y: anchor.point.y + dy };
  if (point.x < 0 || point.y < 0 || point.x > 1 || point.y > 1) return null;
  if (Number.isFinite(point.fromX)) {
    point.fromX += dx;
    point.fromY += dy;
  }
  if (point.box) {
    point.box = { ...point.box, x: point.box.x + dx, y: point.box.y + dy };
  }
  if (point.labelBox) {
    point.labelBox = { ...point.labelBox, x: point.labelBox.x + dx, y: point.labelBox.y + dy };
  }
  return point;
}

module.exports = { imageFrame, makeAnchor, findAnchor, shiftedPoint };
