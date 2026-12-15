import { state } from '../shared/state.js';
import { showToast } from '../shared/ui.js';
import { apiFetch } from '../shared/api.js';

const SHARE_THEMES = {
  forest: ['#052a28', '#107560', '#d6fd93'],
  lavender: ['#201730', '#6544b0', '#ffd4ec'],
  sunset: ['#401a30', '#bb4433', '#ffce74'],
  espresso: ['#3b2418', '#8a4a2d', '#d39a5d'],
  citrus: ['#2d130d', '#f97316', '#fde68a'],
  berry: ['#24051f', '#be185d', '#f0abfc'],
  ocean: ['#061826', '#2563eb', '#67e8f9'],
};

const SHARE_KIND_THEME = {
  coffee: 'espresso',
  recipe: 'citrus',
  beverage: 'berry',
  extraction: 'ocean',
};

let pendingShare = null;

let sharePhotoDataUrl = null;

let sharePreviewRaf = null;

function sanitizeShareText(value) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildShareText(kind, item) {
  if (kind === 'coffee') {
    return `Coffee Lab | ${item.name}\nTorrefação: ${item.roastery || '-'}\nOrigem: ${item.origin || '-'}\nNotas: ${item.sensory_notes || 'Sem notas cadastradas.'}`;
  }
  if (kind === 'recipe') {
    const ratio = item.coffee_weight ? (item.water_weight / item.coffee_weight).toFixed(1) : '-';
    return `Coffee Lab | Receita: ${item.name}\nMétodo: ${item.method}\nProporção: 1:${ratio}\nCafé: ${item.coffee_weight}g | Água: ${item.water_weight}g`;
  }
  if (kind === 'beverage') {
    return `Coffee Lab | Bebida: ${item.name}\n${item.is_cold ? 'Gelada' : 'Quente'}\nIngredientes: ${item.ingredients || '-'}\n${item.description || ''}`;
  }
  if (kind === 'extraction') {
    const mins = String(Math.floor((item.total_time || 0) / 60)).padStart(2, '0');
    const secs = String((item.total_time || 0) % 60).padStart(2, '0');
    const recipeName = item.recipe?.name || item.recipe_name || 'Preparo Manual';
    const coffeeName = item.coffee?.name || item.coffee_name || 'Café livre';
    return `Coffee Lab | Extração\n${recipeName}\nGrão: ${coffeeName}\nTempo: ${mins}:${secs}\n${item.notes || ''}`;
  }
  return `Coffee Lab | ${item.name || item.title || 'Compartilhamento'}`;
}

function drawShareRoundRect(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, width, height, radius);
    return;
  }
  const r = Math.min(radius, width / 2, height / 2);
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
}

function loadShareAsset(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = src;
  });
}

function drawShareCoverImage(ctx, image, x, y, width, height) {
  const scale = Math.max(width / image.width, height / image.height);
  const sw = width / scale;
  const sh = height / scale;
  const sx = (image.width - sw) / 2;
  const sy = (image.height - sh) / 2;
  ctx.drawImage(image, sx, sy, sw, sh, x, y, width, height);
}

function storyFacts(kind, item) {
  const grams = n => n ? n + ' g' : '';
  const ratio = item.water_weight && item.coffee_weight
    ? '1:' + (item.water_weight / item.coffee_weight).toFixed(1).replace('.', ',') : '';
  const time = Number(item.total_time);
  const duration = time > 0 ? Math.floor(time / 60) + ':' + String(time % 60).padStart(2, '0') : '';
  const facts = {
    coffee: [['Torrefação', item.roastery], ['Origem', item.region || item.origin],
      ['Notas', item.sensory_notes], ['Processo', item.process], ['Variedade', item.variety]],
    recipe: [['Método', item.method], ['Proporção', ratio],
      ['Na balança', [grams(item.coffee_weight), grams(item.water_weight)].filter(Boolean).join(' café  /  ') + (item.water_weight ? ' água' : '')]],
    extraction: [['Tempo', duration], ['Método', item.recipe?.method || item.method],
      ['Café', item.coffee?.name || item.coffee_name], ['Receita', item.recipe?.name || item.recipe_name]],
    beverage: [['Servir', item.is_cold ? 'Gelada' : 'Quente'], ['Ingredientes', item.ingredients],
      ['Sobre', item.description]],
  };
  return facts[kind].filter(([, value]) => sanitizeShareText(value)).slice(0, 3);
}

async function createShareStoryImage(kind, item, options = {}) {
  const canvas = document.createElement('canvas');
  const tall = options.format !== 'feed';
  canvas.width = 1080;
  canvas.height = tall ? 1920 : 1350;
  const ctx = canvas.getContext('2d');
  const [ink, mid, pop] = SHARE_THEMES[options.theme || SHARE_KIND_THEME[kind]] || SHARE_THEMES.espresso;
  const cream = '#fff6e7';
  const title = sanitizeShareText(options.title || item.name || item.recipe?.name || item.recipe_name || 'Meu preparo');
  const label = {coffee:'MEUS GRÃOS', recipe:'MINHA RECEITA', beverage:'MINHA BEBIDA', extraction:'NA XÍCARA'}[kind];
  const facts = storyFacts(kind, item);
  const top = tall ? 226 : 84;
  const center = tall ? 655 : 429;
  const size = tall ? 570 : 434;
  const bg = ctx.createLinearGradient(0, 0, 760, canvas.height);
  bg.addColorStop(0, ink);
  bg.addColorStop(.4, mid);
  bg.addColorStop(.79, ink);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1080, canvas.height);

  function line(value, x, y, px, width, color = cream, family = 'Inter') {
    let str = sanitizeShareText(value);
    ctx.fillStyle = color;
    const floor = Math.ceil(px * .67);
    do {
      ctx.font = '900 ' + px + 'px "' + family + '", system-ui, sans-serif';
    } while (ctx.measureText(str).width > width && px-- > floor);
    if (ctx.measureText(str).width > width) {
      const chars = Array.from(str);
      while (chars.length && ctx.measureText(chars.join('') + '…').width > width) chars.pop();
      str = chars.join('') + '…';
    }
    ctx.fillText(str, x, y);
  }
  function disc(r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
  }
  line('Coffee Lab', 76, top + 40, 52, 455);
  ctx.textAlign = 'right';
  line(label, 1004, top + 35, 32, 435, pop);
  ctx.save();
  ctx.translate(540, center);
  ctx.rotate(tall ? -.23 : -.1);
  // Offset grooves echo a record and the ripples in a pour-over.
  for (let i = 0; i < 12; i++) {
    ctx.strokeStyle = i % 4 === 0 ? cream : pop;
    ctx.lineWidth = i % 4 === 0 ? 6 : 14;
    ctx.beginPath();
    ctx.ellipse(0, 0, size * .6 + 39*i, size * .38 + (tall ? 9 : 5)*i, 0, 0, 2*Math.PI);
    ctx.stroke();
  }
  ctx.rotate(tall ? .23 : .1);
  let photo;
  if (options.photoDataUrl) photo = await loadShareAsset(options.photoDataUrl);
  if (photo) {
    ctx.rotate(-.075);
    const half = size / 2;
    ctx.fillStyle = cream;
    drawShareRoundRect(ctx, -half-15, -half-15, size+30, size+30, 44);
    ctx.fill();
    drawShareRoundRect(ctx, -half, -half, size, size, 32);
    ctx.clip();
    drawShareCoverImage(ctx, photo, -half, -half, size, size);
  } else {
    ctx.scale(size / 480, size / 480);
    disc(238, ink);
    disc(222, pop);
    ctx.rotate(-.5);
    ctx.strokeStyle = cream;
    ctx.lineWidth = 28;
    ctx.beginPath();
    ctx.arc(169, 0, 49, -Math.PI / 2, Math.PI / 2);
    ctx.stroke();
    disc(174, cream);
    disc(153, '#481e15');
    disc(143, '#cc7038');
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = cream;
      ctx.beginPath();
      ctx.moveTo(0, 108 - i * 34);
      ctx.bezierCurveTo(-140, 27-i*27, -82, -28-i*21, 0, 21-i*26);
      ctx.bezierCurveTo(82, -28-i*21, 140, 27-i*27, 0, 108-i*34);
      ctx.fill();
    }
    ctx.strokeStyle = cream;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(0, -75);
    ctx.lineTo(0, 128);
    ctx.stroke();
  }
  ctx.restore();
  ctx.textAlign = 'center';
  const titleY = tall ? 1112 : 784;
  const family = options.font || 'Inter';
  const words = title.split(' ');
  let split = 0;
  if (title.length > 16 && words.length > 1) {
    for (let i = 1; i < words.length; i++) {
      if (Math.abs(words.slice(0,i).join(' ').length - title.length/2) <
          Math.abs(words.slice(0,split).join(' ').length - title.length/2)) split = i;
    }
  }
  if (split) {
    line(words.slice(0,split).join(' '),540,titleY-35,97,930,cream,family);
    line(words.slice(split).join(' '),540,titleY+65,97,930,pop,family);
  } else line(title,540,titleY+14,125,945,cream,family);

  const base = tall ? 1268 : 898;
  const count = Math.min(2, facts.length);
  facts.forEach(([key,value],i) => {
    const wide = count === 1 || i === 2;
    const x = wide ? 72 : 72 + i * 478;
    const y = base + (i === 2 ? 182 : 0);
    const width = wide ? 936 : 458;
    ctx.fillStyle = i === 0 ? pop : cream;
    drawShareRoundRect(ctx,x,y,width,162,38);
    ctx.fill();
    line(key.toUpperCase(),x+width/2,y+49,25,width-48,ink);
    line(value,x+width/2,y+119,wide ? 49 : 60,width-48,ink);
  });
  if (!facts.length) line('FEITO NO COFFEE LAB',540,base+94,34,910,pop);
  return new Promise((resolve,reject) => canvas.toBlob(blob => blob ? resolve(blob) :
    reject(new Error('Falha ao gerar PNG')), 'image/png'));
}

function getShareStoryOptions() {
  return {
    title: document.getElementById('share-title-input')?.value?.trim(),
    theme: document.getElementById('share-colors').dataset.value || 'espresso',
    font: document.getElementById('share-fonts').dataset.value || 'Inter',
    format: document.getElementById('share-format').value,
    photoDataUrl: sharePhotoDataUrl,
  };
}

let previewVersion = 0;
async function renderShareStoryPreview() {
  const version = ++previewVersion;
  if (!pendingShare) return;
  const preview = document.getElementById('share-preview-canvas');
  if (!preview) return;
  const blob = await createShareStoryImage(pendingShare.kind, pendingShare.item, getShareStoryOptions());
  const url = URL.createObjectURL(blob);
  try {
    const image = await loadShareAsset(url);
    if (version !== previewVersion || !pendingShare) return;
    preview.height = Math.round(preview.width * image.height / image.width);
    const ctx = preview.getContext('2d');
    ctx.clearRect(0, 0, preview.width, preview.height);
    ctx.drawImage(image, 0, 0, preview.width, preview.height);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function scheduleShareStoryPreview() {
  if (sharePreviewRaf) cancelAnimationFrame(sharePreviewRaf);
  sharePreviewRaf = requestAnimationFrame(() => {
    sharePreviewRaf = null;
    renderShareStoryPreview().catch((error) => {
      console.error('[Share] Erro ao renderizar preview:', error);
      showToast('Nao foi possivel atualizar a previa.', 'error');
    });
  });
}

function closeShareStoryEditor() {
  const modal = document.getElementById('share-editor-modal');
  modal?.classList.add('hidden');
  if (modal) modal.style.display = 'none';
  pendingShare = null;
  sharePhotoDataUrl = null;
}

async function exportShareStory() {
  if (!pendingShare) return;
  const { kind, item } = pendingShare;
  const title = `Coffee Lab - ${item.name || item.recipe?.name || 'Compartilhamento'}`;
  const text = buildShareText(kind, item);
  const options = getShareStoryOptions();
  const blob = await createShareStoryImage(kind, item, options);
  const file = new File([blob], `${kind}-${item.id || 'coffee-lab'}-${options.format}.png`, { type: 'image/png' });

  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ title, text, files: [file] });
      closeShareStoryEditor();
      return;
    }

  } catch (error) {
    if (error.name === 'AbortError') return;
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${kind}-${item.id || 'coffee-lab'}-${options.format}.png`;
  link.click();
  URL.revokeObjectURL(url);
  closeShareStoryEditor();
  showToast('Imagem PNG exportada.');
}

const colorNames = {
  espresso: 'Espresso Glow', citrus: 'Citrus Pop', forest: 'Mata Atlântica',
  lavender: 'Lavanda', sunset: 'Pôr do sol', berry: 'Berry Neon', ocean: 'Cold Brew Azul',
};
const fontNames = {
  Inter: 'Clássica', Georgia: 'Editorial', 'Trebuchet MS': 'Redonda',
  'Courier New': 'Mono', 'Arial Black': 'Impacto', 'Times New Roman': 'Romana',
};
function selectStyle(id, value) {
  const strip = document.getElementById(id);
  strip.dataset.value = value;
  for (const button of strip.children) {
    const selected = button.value === value;
    button.setAttribute('aria-pressed', String(selected));
    if (selected) {
      document.getElementById(id === 'share-colors' ? 'share-theme-name' : 'share-font-name').textContent = button.title;
    }
  }
}

function fillStrip(id, names) {
  const strip = document.getElementById(id);
  for (const [value, label] of Object.entries(names)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.title = label;
    button.value = value;
    button.setAttribute('aria-label', label);
    if (id === 'share-colors') {
      button.style.backgroundImage = 'linear-gradient(135deg,' + SHARE_THEMES[value].join(',') + ')';
    } else {
      button.style.fontFamily = '"' + value + '", ' + (/Georgia|Times/.test(value) ? 'serif' : 'sans-serif');
      button.textContent = 'Aa';
    }
    button.onclick = () => {
      selectStyle(id, value);
      button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      scheduleShareStoryPreview();
    };
    strip.append(button);
  }
}

function showTool(tool) {
  const editor = document.getElementById('share-editor-modal');
  for (const pane of editor.querySelectorAll('[data-pane]')) pane.hidden = pane.dataset.pane !== tool;
  for (const tab of editor.querySelectorAll('[data-tool]'))
    tab.setAttribute('aria-pressed', String(tab.dataset.tool === tool));
  const selected = editor.querySelector('[data-pane]:not([hidden]) [aria-pressed="true"]');
  if (selected) {
    const strip = selected.parentElement;
    strip.scrollLeft = selected.offsetLeft - (strip.clientWidth - selected.offsetWidth) / 2;
  }
}

function initShareStoryEditor() {
  const modal = document.getElementById('share-editor-modal');
  if (!modal) return;
  const closeButton = document.getElementById('share-editor-close');
  const cancelButton = document.getElementById('share-editor-cancel');
  const exportButton = document.getElementById('share-editor-export');
  const titleInput = document.getElementById('share-title-input');
  const photoInput = document.getElementById('share-photo-input');

  closeButton?.addEventListener('click', closeShareStoryEditor);
  cancelButton?.addEventListener('click', closeShareStoryEditor);
  modal.addEventListener('click', (event) => {
    if (event.target === modal) closeShareStoryEditor();
  });
  exportButton?.addEventListener('click', () => {
    exportShareStory().catch((error) => {
      console.error('[Share] Erro ao exportar:', error);
      showToast('Nao foi possivel exportar o card.', 'error');
    });
  });
  for (const tab of modal.querySelectorAll('[data-tool]'))
    tab.onclick = () => showTool(tab.dataset.tool);
  fillStrip('share-colors', colorNames);
  fillStrip('share-fonts', fontNames);
  document.getElementById('share-camera').onclick = () => photoInput.click();
  const remove = document.getElementById('share-remove');
  remove.onclick = () => {
    photoInput.value = '';
    sharePhotoDataUrl = null;
    remove.hidden = true;
    scheduleShareStoryPreview();
  };
  [titleInput, document.getElementById('share-format')].forEach((control) => {
    control?.addEventListener('input', scheduleShareStoryPreview);
    control?.addEventListener('change', scheduleShareStoryPreview);
  });
  photoInput?.addEventListener('change', (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast('Escolha um arquivo de imagem.', 'error');
      photoInput.value = '';
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      showToast('Use uma imagem de ate 5 MB para compartilhar.', 'error');
      photoInput.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (!pendingShare || photoInput.files[0] !== file) return;
      remove.hidden = false;
      sharePhotoDataUrl = String(reader.result || '');
      scheduleShareStoryPreview();
    };
    reader.onerror = () => showToast('Nao foi possivel carregar a imagem.', 'error');
    reader.readAsDataURL(file);
  });
}

async function shareCoffeeLabStoryItem(kind, id) {
  const collections = {
    coffee: state.coffees,
    recipe: state.recipes,
    extraction: state.extractions,
  };
  let item = collections[kind]?.find((entry) => entry.id === id);
  if (kind === 'beverage') {
    const beverages = await apiFetch('/api/beverages');
    item = Array.isArray(beverages) ? beverages.find((entry) => entry.id === id) : null;
  }
  if (!item) {
    showToast('Item nao encontrado para compartilhar.', 'error');
    return;
  }

  pendingShare = { kind, item };
  sharePhotoDataUrl = null;
  const modal = document.getElementById('share-editor-modal');
  const titleInput = document.getElementById('share-title-input');
  const photoInput = document.getElementById('share-photo-input');
  if (titleInput) titleInput.value = item.name || item.recipe?.name || item.recipe_name || 'Meu Coffee Lab';
  selectStyle('share-colors', SHARE_KIND_THEME[kind] || 'espresso');
  selectStyle('share-fonts', 'Inter');
  document.getElementById('share-remove').hidden = true;
  for (const id of ['share-colors', 'share-fonts']) document.getElementById(id).scrollLeft = 0;
  if (photoInput) photoInput.value = '';
  modal?.classList.remove('hidden');
  if (modal) modal.style.display = 'flex';
  showTool('color');
  scheduleShareStoryPreview();
}

initShareStoryEditor();
window.addEventListener('coffee:logout', closeShareStoryEditor);
export { shareCoffeeLabStoryItem };
