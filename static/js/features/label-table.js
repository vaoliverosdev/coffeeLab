// Locate ruled cells before OCR so neighboring columns never become a single value.
export function labelTable(img) {
  const w = img.width,
    h = img.height;
  const pixels = img.getContext('2d').getImageData(0, 0, w, h).data;
  const dark = (x, y) => {
    const i = (w * y + x) * 4;
    return pixels[i] + pixels[i + 1] + pixels[i + 2] < 630;
  };
  const lines = [];
  for (let y = 0; y < h; y++) {
    let span = 0,
      longest = 0;
    for (let x = 0; x < w; x++) {
      if (dark(x, y)) {
        span++;
        longest = Math.max(longest, span);
      } else span = 0;
    }
    if (longest < w * 0.4) continue;
    const prev = lines.at(-1);
    if (prev && y === prev.bottom + 1) {
      prev.bottom = y;
      continue;
    }
    lines.push({ top: y, bottom: y });
  }
  const cells = [];
  for (let i = 1; i < lines.length; i++) {
    const top = lines[i - 1].bottom,
      bottom = lines[i].top,
      height = bottom - top;
    if (height < 20 || height > w * 0.25) continue;
    const dividers = [];
    for (let x = 0; x < w; x++) {
      let hits = 0;
      for (let y = top + 1; y < bottom; y++) if (dark(x, y)) hits++;
      if (hits < height * 0.77) continue;
      if (dividers.length && x - dividers.at(-1).end < 3) dividers.at(-1).end = x;
      else dividers.push({ x, end: x });
    }
    for (let j = 1; j < dividers.length; j++) {
      const left = dividers[j - 1].end + 2,
        right = dividers[j].x - 2;
      if (
        dividers[j - 1].end - dividers[j - 1].x > height * 0.25 ||
        dividers[j].end - dividers[j].x > height * 0.25 ||
        right - left < height ||
        right - left > height * 12
      )
        continue;
      cells.push([left, top + 2, right - left, height - 4]);
    }
  }
  if (cells.length < 3 || cells.length > 20) return null;
  const canvas = document.createElement('canvas');
  canvas.width = 1460;
  canvas.height = 160 * cells.length;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  cells.forEach(([x, y, width, height], i) =>
    ctx.drawImage(img, x, y, width, height, 20, 160 * i + 6, Math.min(1410, (width * 148) / height), 148),
  );
  return canvas;
}
