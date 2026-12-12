import { labelTable } from './label-table.js';
import { apiFetch } from '../shared/api.js';
import { parseLabel, labelFields, brandCandidate, confirmBrand } from './label.js';
import { loadVendor } from '../shared/vendor.js';

const el = (id) => document.getElementById(id);
const message = el('scan-message');
const menu = el('scan-menu'),
  video = el('scan-video'),
  details = el('scan-details');
let vision = false,
  controller;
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
  vision = false;
  analyze(region, ++generation);
};
function stopCamera() {
  video.srcObject?.getTracks().forEach((t) => t.stop());
  video.srcObject = null;
  el('scan-live').hidden = true;
  el('scan-options').hidden = false;
}
function cancel() {
  current?.terminate();
  current = null;
  controller?.abort();
  controller = null;
}
function reset() {
  generation++;
  cancel();
  stopCamera();
  menu.close();
  source = selection = start = null;
  preview.width = 1;
  details.hidden = true;
  details.open = false;
  cropButton.disabled = true;
  message.hidden = true;
  message.textContent = '';
  el('scan-file').value = el('scan-shot').value = '';
  el('scan-ai').checked = false;
  for (const input of el('coffee-form').querySelectorAll('[data-scanned]')) delete input.dataset.scanned;
}
el('coffee-form').addEventListener('reset', reset);
el('coffee-form').addEventListener('input', (e) => delete e.target.dataset.scanned);
new MutationObserver(() => {
  if (el('coffee-modal').classList.contains('hidden')) reset();
}).observe(el('coffee-modal'), { attributes: true, attributeFilter: ['class'] });
window.addEventListener('coffee:logout', reset);
window.addEventListener('pagehide', stopCamera);
menu.onclose = stopCamera;
el('scan-open').onclick = () => {
  el('scan-error').textContent = '';
  menu.showModal();
};
el('scan-close').onclick = () => menu.close();
function choose(id) {
  vision = el('scan-ai').checked;
  menu.close();
  el(id).value = '';
  el(id).click();
}
el('scan-upload').onclick = () => choose('scan-file');
el('scan-camera').onclick = async () => {
  if (
    ('capture' in el('scan-shot') && matchMedia('(pointer: coarse)').matches) ||
    !navigator.mediaDevices?.getUserMedia
  )
    return choose('scan-shot');
  const ticket = generation;
  el('scan-camera').disabled = true;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 } },
      audio: false,
    });
    if (!menu.open || ticket !== generation) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    video.srcObject = stream;
    el('scan-live').hidden = false;
    el('scan-options').hidden = true;
  } catch {
    el('scan-error').textContent = 'Câmera indisponível. Verifique a permissão ou escolha uma foto.';
  } finally {
    el('scan-camera').disabled = false;
  }
};
el('scan-capture').onclick = () => {
  if (!video.videoWidth) return;
  vision = el('scan-ai').checked;
  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  canvas.getContext('2d').drawImage(video, 0, 0);
  menu.close();
  stopCamera();
  startPhoto(canvas);
};
for (const id of ['scan-file', 'scan-shot'])
  el(id).onchange = (e) => {
    const file = e.target.files[0];
    if (file) startPhoto(file);
  };
async function startPhoto(file) {
  const ticket = ++generation;
  cancel();
  message.hidden = false;
  message.textContent = 'Abrindo foto…';
  details.hidden = true;
  details.open = false;
  cropButton.disabled = true;
  selection = start = null;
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
    details.hidden = false;
    await analyze(source, ticket);
  } catch {
    if (ticket === generation) message.textContent = 'Não consegui abrir a foto. Tente JPEG ou PNG.';
  }
}
async function analyze(img, ticket) {
  cancel();
  let remote = {},
    local = {},
    fallback = false;
  if (vision && navigator.onLine) {
    message.textContent = 'Identificando os dados da embalagem com IA…';
    controller = new AbortController();
    try {
      const blob = await new Promise((resolve) => img.toBlob(resolve, 'image/jpeg', 0.92));
      if (ticket !== generation) return;
      const body = new FormData();
      body.append('file', blob, 'rotulo.jpg');
      remote = labelFields(
        await apiFetch('/api/ai/coffee-label', {
          method: 'POST',
          cache: 'no-store',
          signal: controller.signal,
          body,
        }),
      );
      fallback = !Object.keys(remote).length;
    } catch {
      fallback = true;
    }
  }
  if (ticket !== generation) return;
  if (!remote.name || !remote.roastery || !remote.origin || Object.keys(remote).length < 6) {
    try {
      local = (await recognize(img, ticket)) || {};
    } catch {}
  }
  if (ticket !== generation) return;
  const fields = labelFields({ ...local, ...remote });
  if (img === source && Object.keys(fields).length) {
    for (const input of el('coffee-form').querySelectorAll('[data-scanned]')) {
      if (input.dataset.scanned === input.value) input.value = '';
      delete input.dataset.scanned;
    }
  }
  let count = 0;
  for (const [key, value] of Object.entries(fields)) {
    const input = el('coffee-' + key + '-input');
    if (!input || (input.value.trim() && input.dataset.scanned !== input.value)) continue;
    input.value = value;
    if (input.value) {
      input.dataset.scanned = input.value;
      count++;
    }
  }
  const missing = ['name', 'roastery', 'origin']
    .filter((k) => !el('coffee-' + k + '-input').value.trim())
    .map((k) => ({ name: 'nome', roastery: 'torrefação', origin: 'origem' })[k]);
  message.textContent =
    (fallback || (vision && !navigator.onLine) ? 'IA indisponível ou sem resultado. Leitura local. ' : '') +
    (count
      ? count +
        (count === 1 ? ' campo preenchido. ' : ' campos preenchidos. ') +
        'Confira antes de salvar. '
      : 'Nenhum campo novo. Tente recortar o rótulo ou escolher outra foto. ') +
    ((fields.suggested || remote.suggested) && el('coffee-name-input').dataset.scanned
      ? 'Nome sugerido pela origem. '
      : '') +
    ((fields.countrySuggested || remote.countrySuggested) && el('coffee-origin-input').dataset.scanned
      ? 'País sugerido pela UF. '
      : '') +
    (local.brandSuggested && !remote.roastery && el('coffee-roastery-input').dataset.scanned
      ? 'Confirme a marca sugerida. '
      : '') +
    (missing.length ? 'Falta preencher: ' + missing.join(', ') + '.' : '');
  if (count) {
    details.open = false;
  }
}
async function recognize(img, ticket) {
  message.textContent = 'Lendo o rótulo no aparelho…';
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
    const table = labelTable(img);
    if (table) {
      await worker.setParameters({ tessedit_pageseg_mode: '6' });
      const { data } = await worker.recognize(table);
      if (ticket !== generation) return;
      const cells = parseLabel(data.text);
      if (data.confidence >= 40 && Object.keys(cells).length >= 2) {
        if (!cells.roastery && img.height > img.width && !el('coffee-roastery-input').value) {
          try {
            message.textContent = 'Conferindo a marca da embalagem…';
            await worker.setParameters({ tessedit_pageseg_mode: '11' });
            const front = await worker.recognize(img);
            const candidate = brandCandidate(front.data.text);
            if (candidate && ticket === generation) {
              const rotated = document.createElement('canvas');
              const scale = Math.min(2, 2800 / img.height);
              rotated.width = img.height * scale;
              rotated.height = img.width * scale;
              const context = rotated.getContext('2d');
              context.translate(0, rotated.height);
              context.rotate(-Math.PI / 2);
              context.drawImage(img, 0, 0, rotated.height, rotated.width);
              const side = await worker.recognize(rotated);
              const brand = confirmBrand(candidate, side.data.text);
              if (brand) {
                cells.roastery = brand;
                cells.brandSuggested = true;
              }
            }
          } catch {}
        }
        return cells;
      }
    }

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
    return data.confidence >= 35 ? parseLabel(data.text) : {};
  } finally {
    worker?.terminate();
    if (current === worker) current = null;
  }
}
