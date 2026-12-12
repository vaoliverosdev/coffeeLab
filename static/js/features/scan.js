import { parseLabel } from './label.js';
import { loadVendor } from '../shared/vendor.js';
import { showToast } from '../shared/ui.js';

const el = (id) => document.getElementById(id);
const message = el('scan-message');
const text = el('scan-text');
let generation = 0;
let current, source, selection, start;
const preview = el('scan-crop');
const cropButton = el('scan-again');
function point(e) {
  const rect = preview.getBoundingClientRect();
  return [
    Math.round(Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) * preview.width),
    Math.round(Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)) * preview.height),
  ];
}
preview.onpointerdown = (e) => {
  if (!source || !e.isPrimary) return;
  preview.setPointerCapture(e.pointerId);
  start = point(e);
  selection = null;
  cropButton.disabled = true;
  preview.getContext('2d').drawImage(source, 0, 0);
};
preview.onpointermove = (e) => {
  if (!source || !start || !e.isPrimary) return;
  const [x, y] = point(e);
  const area = [
    Math.min(x, start[0]),
    Math.min(y, start[1]),
    Math.abs(x - start[0]),
    Math.abs(y - start[1]),
  ];
  const ctx = preview.getContext('2d');
  ctx.drawImage(source, 0, 0);
  ctx.fillStyle = 'rgba(0,0,0,.6)';
  ctx.fillRect(0, 0, preview.width, preview.height);
  ctx.drawImage(source, ...area, ...area);
  selection = area[2] > 30 && area[3] > 30 ? area : null;
  cropButton.disabled = !selection;
};
preview.onpointercancel = preview.onpointerup = () => {
  start = null;
};
cropButton.onclick = () => {
  if (!source || !selection) return;
  const [, , w, h] = selection;
  const region = document.createElement('canvas');
  region.width = w;
  region.height = h;
  region.getContext('2d').drawImage(source, ...selection, 0, 0, w, h);
  current?.terminate();
  current = null;
  recognize(region, ++generation);
};
el('modal-coffee-close').addEventListener('click', reset);

function reset() {
  generation++;
  source = selection = start = null;
  preview.width = 1;
  el('scan-preview').hidden = true;
  cropButton.disabled = true;
  current?.terminate();
  current = null;
  text.value = message.textContent = '';
  el('scan-file').value = el('scan-shot').value = '';
}
el('coffee-form').addEventListener('reset', reset);
window.addEventListener('coffee:logout', reset);
el('scan-camera').onclick = () => el('scan-shot').click();
for (const id of ['scan-file', 'scan-shot'])
  el(id).onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    reset();
    const ticket = generation;
    try {
      const image = await createImageBitmap(file);
      if (ticket !== generation) {
        image.close();
        return;
      }
      const ratio = Math.min(1, 3000 / Math.max(image.width, image.height));
      source = document.createElement('canvas');
      preview.width = source.width = image.width * ratio;
      preview.height = source.height = image.height * ratio;
      source.getContext('2d').drawImage(image, 0, 0, source.width, source.height);
      image.close();
      preview.getContext('2d').drawImage(source, 0, 0);
      el('scan-preview').hidden = false;
      await recognize(source, ticket);
    } catch {
      if (ticket === generation) message.textContent = 'Não consegui abrir a foto. Tente JPEG ou PNG.';
    }
  };
async function recognize(img, ticket) {
  text.value = '';
  message.textContent = 'Carregando leitor local…';
  let worker;
  try {
    await loadVendor('tesseract.min.js');
    if (ticket !== generation) return;
    const path = location.origin + '/static/vendor';
    worker = await window.Tesseract.createWorker('por', 1, {
      workerPath: path + '/worker.min.js',
      corePath: path + '/tesseract-core-lstm.wasm.js',
      langPath: path,
      workerBlobURL: false,
    });
    if (ticket !== generation) return;
    current = worker;

    const canvas = document.createElement('canvas');
    const factor = Math.min(2.5, 2400 / Math.max(img.width, img.height));
    canvas.width = img.width * factor;
    canvas.height = img.height * factor;
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);

    if (ticket !== generation) return;
    message.textContent = 'Lendo embalagem…';
    const ctx = canvas.getContext('2d');
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const a = pixels.data,
      hist = new Uint32Array(256);
    let sum = 0;
    for (let i = 0; i < a.length; i += 4) {
      const y = Math.round(0.299 * a[i] + 0.587 * a[i + 1] + 0.114 * a[i + 2]);
      a[i] = y;
      hist[y]++;
      sum += y;
    }
    const cutoff = (a.length / 4) * 0.025;
    let lo = 0,
      hi = 255,
      n = 0;
    while (lo < 254 && (n += hist[lo]) < cutoff) lo++;
    n = 0;
    while (hi > lo && (n += hist[hi]) < cutoff) hi--;
    const invert = sum / (a.length / 4) < 115;
    for (let i = 0; i < a.length; i += 4) {
      const v = ((a[i] - lo) * 255) / Math.max(1, hi - lo);
      a[i] = a[i + 1] = a[i + 2] = invert ? 255 - v : v;
    }
    ctx.putImageData(pixels, 0, 0);
    const read = async (mode) => {
      await worker.setParameters({ tessedit_pageseg_mode: mode });
      const { data } = await worker.recognize(canvas);
      const value = data.text.trim();
      const fields = Object.keys(parseLabel(value)).length;
      return { text: value, score: fields * 100 + data.confidence, fields, confidence: data.confidence };
    };
    let data = await read('6');
    if (ticket !== generation) return;
    if (data.fields < 4 || data.confidence < 70) {
      message.textContent = 'Conferindo blocos e colunas do rótulo…';
      const alternative = await read('11');
      if (alternative.confidence >= 35 && (data.confidence < 35 || alternative.score > data.score))
        data = alternative;
    }
    if (ticket !== generation) return;
    text.value = data.text.trim();
    if (!text.value || data.confidence < 35) {
      text.value = '';
      throw new Error();
    }
    fill();
  } catch {
    if (ticket === generation)
      message.textContent =
        'Não consegui ler. Selecione só o texto do rótulo na foto acima ou tente outra foto com mais luz.';
  } finally {
    worker?.terminate();
    if (current === worker) current = null;
  }
}

function fill() {
  let count = 0;
  for (const [key, value] of Object.entries(parseLabel(text.value))) {
    const input = el('coffee-' + key + '-input');
    if (!input || input.value.trim()) continue;
    input.value = value;
    if (input.value) count++;
  }
  message.textContent = count
    ? `${count} campos preenchidos. Confira antes de salvar.`
    : 'Sem novos campos confiáveis. Recorte a foto ao redor do rótulo ou corrija o texto abaixo e tente preencher novamente.';
  if (count) showToast('Revise as informações antes de salvar.');
}
el('scan-fill').onclick = fill;
