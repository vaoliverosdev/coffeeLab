import { loadVendor } from '../shared/vendor.js';
import { showToast } from '../shared/ui.js';

const el = id => document.getElementById(id);
const message = el('scan-message');
const text = el('scan-text');
let generation = 0;
let current;
function reset() {
  generation++;
  current?.terminate();
  current = null;
  text.value = message.textContent = '';
  el('scan-file').value = el('scan-shot').value = '';
}
el('coffee-form').addEventListener('reset',reset);
window.addEventListener('coffee:logout',reset);
el('scan-camera').onclick = () => el('scan-shot').click();
for (const id of ['scan-file','scan-shot']) el(id).onchange = async e => {
  const file = e.target.files[0];
  if (!file) return;
  reset();
  const ticket = generation;
  message.textContent = 'Carregando leitor local…';
  let worker;
  try {
    await loadVendor('tesseract.min.js');
    if (ticket !== generation) return;
    const path = location.origin + '/static/vendor';
    worker = await window.Tesseract.createWorker('por',1,{
      workerPath:path+'/worker.min.js',corePath:path+'/tesseract-core-lstm.wasm.js',
      langPath:path,workerBlobURL:false,
    });
    if (ticket !== generation) return;
    current = worker;
    const img = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    const factor = Math.min(1,2000/Math.max(img.width,img.height));
    canvas.width = img.width*factor;
    canvas.height = img.height*factor;
    canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
    img.close();
    if (ticket !== generation) return;
    message.textContent = 'Lendo embalagem…';
    const {data} = await worker.recognize(canvas);
    if (ticket !== generation) return;
    text.value = data.text.trim();
    if (!text.value) throw new Error();
    fill();
  } catch {
    if (ticket === generation) message.textContent = 'Não consegui ler. Confira a conexão, fotografe com mais luz ou digite os dados.';
  } finally {
    worker?.terminate();
    if (current === worker) current = null;
  }
};

function fill() {
  const labels = {
    name:/^(?:nome|caf[eé]|produto|lote)\b/i, roastery:/^torrefa[çc][aã]o|^torrado por/i,
    region:/^regi[aã]o|^produtor|^fazenda/i, origin:/^pa[ií]s|^origem/i,
    variety:/^variedade|^cultivar/i, process:/^processo|^processamento/i,
    roast:/^torra\b|^grau de torra/i, altitude:/^altitude/i,
    sensory:/^notas(?: sensoriais)?|^perfil sensorial/i, roastdate:/^data (?:da |de )?torra/i,
  };
  let filled = 0;
  for (const line of text.value.split(/\n/)) {
    const parts = line.trim().split(/\s*[:|–-]\s*/);
    if (parts.length < 2) continue;
    const label = parts.shift();
    const key = Object.keys(labels).find(k=>labels[k].test(label));
    const input = el('coffee-'+key+'-input');
    if (!input || input.value) continue;
    let value = parts.join('-').trim();
    if (input.options) {
      const fold = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
      value = [...input.options].find(o => o.value && fold(value).includes(fold(o.value)))?.value || '';
    }
    if (key === 'roastdate') value = value.replace(/^(\d\d)[/-](\d\d)[/-](\d{4})$/, '$3-$2-$1');
    if (key === 'altitude') value = value.match(/\d+/)?.[0] || '';
    input.value = value;
    if (input.value) filled++;
  }
  message.textContent = filled ? `${filled} campos preenchidos. Confira antes de salvar.` : 'Sem novos campos. Use uma linha por dado, como Torra: Média.';
  if (filled) showToast('Revise as informações antes de salvar.');
}
el('scan-fill').onclick = fill;
