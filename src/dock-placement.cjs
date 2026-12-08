const { readFile, rename, unlink, writeFile } = require('node:fs/promises');
const { randomUUID } = require('node:crypto');

const compactWidth = 80;
const compactHeight = 48;
const clamp = (value, min, max) => Math.round(Math.max(min, Math.min(value, max)));
const fraction = value => Number.isFinite(value) && value >= 0 && value <= 1;

function savedDockPlacement(value) {
  if (typeof value?.display !== 'string' || !fraction(value.x) || !fraction(value.y)) return null;
  return { display: value.display.slice(0, 100), x: value.x, y: value.y };
}

function measureDockPlacement(display, bounds, stripCenter) {
  const area = display.workArea;
  return {
    display: String(display.id),
    x: Math.max(0, Math.min(1, (bounds.x + stripCenter - area.x) / area.width)),
    y: Math.max(0, Math.min(1, (bounds.y + bounds.height - area.y) / area.height)),
  };
}

function compactDockBounds(display, position) {
  const area = display.workArea;
  const width = Math.min(compactWidth, area.width);
  const height = Math.min(compactHeight, area.height);
  const saved = position?.display === String(display.id) ? position : null;
  const x = clamp(area.x + (saved?.x ?? .5) * area.width - width / 2, area.x, area.x + area.width - width);
  const bottom = saved ? area.y + saved.y * area.height : area.y + area.height - 8;
  const y = clamp(bottom - height, area.y, area.y + area.height - height);
  return { x, y, width, height };
}

async function loadDockPlacement(file) {
  try { return savedDockPlacement(JSON.parse(await readFile(file, 'utf8'))); }
  catch { return null; }
}

async function writeDockPlacement(file, placement) {
  const temporary = file + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(temporary, JSON.stringify(placement), { mode: 0o600 });
    await rename(temporary, file);
  } catch (error) {
    await unlink(temporary).catch(() => {});
    throw error;
  }
}

module.exports = { compactWidth, compactHeight, clamp, savedDockPlacement, measureDockPlacement,
  compactDockBounds, loadDockPlacement, writeDockPlacement };
