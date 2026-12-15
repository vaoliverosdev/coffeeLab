import { previewCard } from './discover.js';
import { apiFetch } from '../shared/api.js';
import { state } from '../shared/state.js';
import { escapeHTML as esc, showToast, withSubmission } from '../shared/ui.js';

const el = (id) => document.getElementById(id);
const view = el('view-community');
const feed = el('social-feed');
const status = el('social-status');
const more = el('social-more');
const dialog = el('social-dialog');
const api = (path, options = {}) => apiFetch('/api/community/' + path, { ...options, cache: 'no-store' });
const put = (path) => api(path, { method: 'PUT' });
const btn = (act, title, attrs = '') =>
  `<button type="button" data-act="${act}" ${attrs}>${title}</button>`;
const stamp = (value) =>
  new Date(value + 'Z').toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });
let mode = 'all';
let handle = null;
let revision = 0;
let last;
let rows = [];

function modal(title, content) {
  dialog.innerHTML = `<header><h2 id="social-title">${esc(title)}</h2>${btn('close', 'Fechar')}</header>
    ${content}<p role="status" id="social-feedback"></p>`;
  if (!dialog.open) dialog.showModal();
}
function error(err) {
  const msg =
    !navigator.onLine || err.message === 'OFFLINE_NO_CACHE'
      ? 'Conecte-se à internet para acessar a comunidade.'
      : err.message;
  if (dialog.open) el('social-feedback').textContent = msg;
  else status.textContent = msg;
}
function card(data) {
  if (!data) return '';
  if (data.name) return previewCard(data);
  if (data.kind === 'brew')
    return `<div class="social-brew"><small>PREPARO</small>
    <strong>${esc(data.method)} · ${Math.floor(data.time / 60)}min ${String(data.time % 60).padStart(2, '0')}s</strong></div>`;
  return `<div class="social-brew"><small>DEGUSTAÇÃO · NOTAS DE 1 A 10</small>
    <div class="social-scores">${['Aroma', 'Acidez', 'Corpo', 'Doçura', 'Finalização']
      .map((label, i) => `<span>${label} <b>${Number(data.scores[i])}</b></span>`)
      .join('')}</div></div>`;
}
function content(r) {
  return `<p class="social-body">${esc(r.body)}</p>
    ${r.photo ? `<img loading="lazy" class="social-photo" alt="Foto publicada por @${esc(r.handle)}" src="data:image/webp;base64,${r.photo}">` : ''}
    ${card(r.card)}`;
}
function author(r, post = false) {
  return `<header>
    <span class="social-initial" aria-hidden="true">${esc(r.handle[0].toUpperCase())}</span>
    <div><a href="/?barista=${encodeURIComponent(r.handle)}" target="_blank" rel="noopener noreferrer">@${esc(r.handle)}</a><small>${stamp(r.created)}</small></div>
    ${post && !r.mine ? btn(r.following ? 'unfollow' : 'follow', r.following ? 'Seguindo' : 'Seguir', `aria-pressed="${r.following}"`) : ''}
  </header>`;
}
function controls(r, ownThread = false) {
  return `<details><summary>Opções</summary><div class="social-tools">
    ${r.mine || ownThread ? btn('remove', 'Excluir') : ''}
    ${r.mine ? '' : btn('report', 'Denunciar') + btn('block', 'Bloquear')}
    </div></details>`;
}
function postHTML(r) {
  if (r.comment)
    return `<article class="social-post" data-entry="${r.id}">
      <small>Meu comentário · ${esc(stamp(r.created))}</small>
      ${content(r)}${btn('remove', 'Excluir comentário')}</article>`;
  if (!handle && r.mine)
    return `<article class="social-post" data-entry="${r.id}">
    <small>Oculta · seu perfil está privado</small>${content(r)}${btn('remove', 'Excluir')}</article>`;
  return `<article class="social-post" data-entry="${r.id}" data-person="${esc(r.handle)}">
    ${author(r, true)}${content(r)}
    <footer>${btn('like', '<svg class="inline-icon" aria-hidden="true"><use href="#lab-like"></use></svg>' + ' ' + r.likes, `aria-label="Curtir · ${r.likes}" aria-pressed="${r.liked}"`)}
      ${btn('comments', '<svg class="inline-icon" aria-hidden="true"><use href="#lab-comment"></use></svg>' + ' ' + r.comments, `aria-label="Comentários · ${r.comments}"`)}
      ${btn('save', '<svg class="inline-icon" aria-hidden="true"><use href="#lab-save"></use></svg>' + (r.saved ? ' Salva' : ' Salvar'), `aria-pressed="${r.saved}"`)}
      ${controls(r)}
    </footer></article>`;
}
function tabs() {
  view
    .querySelectorAll('[data-stream]')
    .forEach((b) => b.setAttribute('aria-pressed', String(mode === b.dataset.stream)));
}

export async function openCommunity(append = false) {
  if (!state.token || location.hash.split('?')[0] !== '#/community') return;
  const ticket = ++revision;
  tabs();
  more.hidden = true;
  status.textContent = 'Carregando publicações…';
  if (!append) {
    rows = [];
    feed.replaceChildren();
    handle = null;
    el('community-mod').hidden = true;
  }
  el('community-new').disabled = true;
  try {
    const post = Number(new URLSearchParams(location.hash.split('?')[1]).get('post'));
    if (post) { mode = 'all'; tabs(); }
    const page = await api(
      'posts?mode=' + (post ? 'all&entry_id=' + post : mode) + (append ? '&before=' + last : ''),
    );
    if (ticket !== revision) return;
    handle = page.handle;
    el('community-mod').hidden = !page.moderator;
    rows.push(...page.items);
    feed.insertAdjacentHTML('beforeend', page.items.map(postHTML).join(''));
    status.textContent = rows.length
      ? ''
      : {
          all: post ? 'Publicação indisponível. Toque em Recentes para voltar.' : 'Ainda não há publicações. Compartilhe sua primeira xícara!',
          mine: 'Suas publicações aparecerão aqui.',
          comments: 'Você ainda não tem comentários na comunidade.',
          following: 'Siga baristas em Recentes para acompanhar suas publicações.',
          saved: 'Use Salvar para guardar as publicações que quiser rever.',
        }[mode];
    last = rows.at(-1)?.id;
    more.hidden = !page.more;
  } catch (err) {
    if (ticket === revision) error(err);
  } finally {
    if (ticket === revision) el('community-new').disabled = false;
  }
}
function reset() {
  revision++;
  rows = [];
  handle = null;
  dialog.close();
  dialog.replaceChildren();
  feed.replaceChildren();
  status.textContent = '';
  el('community-mod').hidden = true;
}
window.addEventListener('coffee:logout', () => {
  mode = 'all';
  reset();
});
window.addEventListener('hashchange', () => {
  if (location.hash.split('?')[0] !== '#/community') reset();
});
window.addEventListener('offline', () => {
  if (location.hash.split('?')[0] === '#/community')
    status.textContent = 'Sem conexão. Reconecte para atualizar.';
});
window.addEventListener('online', () => {
  if (!dialog.open) openCommunity();
});
more.onclick = () => openCommunity(true);

const profileHint =
  '<p>Para publicar e comentar, ative seu <a href="#/profile">perfil público de barista</a>.</p>';
async function resize(file) {
  if (!file) return null;
  if (file.size > 5 * 1024 * 1024) throw new Error('Escolha uma foto de até 5 MB.');
  const image = await createImageBitmap(file);
  const c = document.createElement('canvas');
  const scale = Math.min(1, 768 / Math.max(image.width, image.height));
  c.width = image.width * scale;
  c.height = image.height * scale;
  c.getContext('2d').drawImage(image, 0, 0, c.width, c.height);
  image.close();
  return c.toDataURL('image/jpeg', 0.82).split(',')[1];
}

el('community-new').onclick = () => {
  if (!handle) return modal('Publicar na comunidade', profileHint);
  modal(
    'Nova publicação',
    `<form id="new-post">
    <label>Texto<textarea required maxlength="800" rows="4" placeholder="O que você descobriu neste café?"></textarea></label>
    <label>Foto opcional · até 5 MB<input type="file" accept="image/jpeg,image/webp,image/png"></label>
    <label>Compartilhar uma xícara<select id="social-kind">
      <option value="">Sem registro</option><option value="brew">Preparo</option><option value="taste">Degustação</option>
    <option value="coffee">Café avaliado</option><option value="recipe">Ficha de receita</option></select></label>
    <label id="rating-label" hidden>Sua nota pública<select id="social-rating"><option value="">Escolha</option><option>5</option><option>4</option><option>3</option><option>2</option><option>1</option></select></label>
    <select id="social-source" hidden aria-label="Escolher registro"></select>
    ${btn('older', 'Registros anteriores', 'hidden')}
    <div id="social-preview"></div>
    <small>O texto, a foto e o cartão acima ficarão visíveis para outras contas como @${esc(handle)}. As anotações privadas não serão publicadas.</small>
    <button type="submit" class="btn btn-primary">Publicar</button></form>`,
  );
  const form = el('new-post');
  const kind = el('social-kind');
  const source = el('social-source');
  const preview = el('social-preview');
  const older = form.querySelector('[data-act=older]');
  let records = [];
  let ticket = 0;
  source.onchange = () => {
    el('social-rating').value = '';
    preview.innerHTML = card(records[source.selectedIndex]?.card);
  };
  async function load(append) {
    const seq = ++ticket;
    if (!append) {
      records = [];
      source.replaceChildren();
      preview.replaceChildren();
    }
    source.hidden = !kind.value;
    source.required = Boolean(kind.value);
    older.hidden = true;
    if (!kind.value) return;
    try {
      const batch = await api('sources/' + kind.value + (append ? '?before=' + records.at(-1).id : ''));
      if (ticket !== seq || form !== el('new-post')) return;
      for (const rec of batch)
        source.add(new Option(rec.card.name || '#' + rec.id + ' · ' + stamp(rec.date), rec.id));
      records.push(...batch);
      older.hidden = batch.length < 20;
      if (!records.length) preview.textContent = 'Nenhum registro disponível. Escolha outra opção.';
      else source.onchange();
    } catch (err) {
      if (form === el('new-post')) error(err);
    }
  }
  kind.onchange = () => {
    el('rating-label').hidden = kind.value !== 'coffee';
    el('social-rating').required = kind.value === 'coffee';
    load(false);
  };
  older.onclick = () => load(true);
  form.onsubmit = withSubmission(async () => {
    const token = state.token;
    try {
      const data = {
        body: form.querySelector('textarea').value,
        rating: kind.value === 'coffee' ? Number(el('social-rating').value) : null,
        kind: kind.value || null,
        source: Number(source.value) || null,
      };
      data.photo = await resize(form.querySelector('input').files[0]);
      if (!dialog.open || form !== el('new-post') || token !== state.token) return;
      await api('posts', { method: 'POST', body: data });
      dialog.close();
      history.replaceState(null, '', '#/community');
      mode = 'all';
      showToast('Publicado!');
      openCommunity();
    } catch (err) {
      if (token === state.token) error(err);
    }
  });
};

async function thread(row) {
  modal(
    'Comentários',
    `<div id="social-replies"></div>${btn('earlier', 'Comentários anteriores', 'hidden')}
    ${handle ? '<form id="reply"><label>Seu comentário<textarea maxlength="800" rows="2" required></textarea></label><button class="btn btn-primary" type="submit">Comentar</button></form>' : profileHint}`,
  );
  const list = el('social-replies');
  const older = dialog.querySelector('[data-act=earlier]');
  const path = 'posts/' + row.id + '/comments';
  let before;
  async function read() {
    older.hidden = true;
    const replies = await api(path + (before ? '?before=' + before : ''));
    if (list !== el('social-replies')) return;
    if (!before && !replies.length) list.textContent = 'Seja a primeira pessoa a comentar.';
    list.insertAdjacentHTML(
      'beforeend',
      replies
        .map(
          (r) => `<article data-entry="${r.id}" data-person="${esc(r.handle)}">
      ${author(r)}${content(r)}${controls(r, row.mine)}</article>`,
        )
        .join(''),
    );
    before = replies.at(-1)?.id;
    older.hidden = replies.length < 20;
  }
  older.onclick = () => read().catch(error);
  if (handle)
    el('reply').onsubmit = withSubmission(async (e) => {
      const form = e.currentTarget;
      try {
        await api(path, { method: 'POST', body: { body: form.querySelector('textarea').value } });
        row.comments++;
        update(row);
        if (list === el('social-replies')) await thread(row);
      } catch (err) {
        error(err);
      }
    });
  await read();
}
function update(row) {
  const node = feed.querySelector(`[data-entry="${row.id}"]`);
  if (node) node.outerHTML = postHTML(row);
}
async function action(button) {
  const act = button.dataset.act;
  const parent = button.closest('[data-entry]');
  const id = Number(parent?.dataset.entry);
  const person = button.closest('[data-person]')?.dataset.person;
  const row = rows.find((r) => r.id === id);
  if (button.dataset.stream) {
    history.replaceState(null, '', '#/community');
    mode = button.dataset.stream;
    return openCommunity();
  }
  if (act === 'reload') return openCommunity();
  if (act === 'close') return dialog.close();
  if (act === 'comments') return thread(row);
  if (act === 'like' || act === 'save') {
    const key = act === 'like' ? 'liked' : 'saved';
    const next = !row[key];
    await put(`posts/${id}/marks/${act}?enabled=${next}`);
    row[key] = next;
    if (act === 'like') row.likes += next ? 1 : -1;
    if (mode === 'saved' && !row.saved) return openCommunity();
    return update(row);
  }
  if (act === 'blocked') {
    const people = await api('blocked');
    return modal(
      'Bloqueios',
      people
        .map((h) => `<div data-person="${esc(h)}">@${esc(h)} ${btn('unblock', 'Desbloquear')}</div>`)
        .join('') || 'Nenhuma conta bloqueada.',
    );
  }
  if (['block', 'unblock', 'follow', 'unfollow'].includes(act)) {
    if (
      act === 'block' &&
      !confirm(
        'Bloquear @' +
          person +
          '? Vocês deixarão de se seguir e de ver as publicações e comentários um do outro na comunidade.',
      )
    )
      return;
    await put('people/' + encodeURIComponent(person) + '/' + act);
    if (act.includes('block')) window.dispatchEvent(new Event('coffee:moderated'));
    if (act.includes('follow') && mode !== 'following') {
      rows
        .filter((r) => r.handle === person)
        .forEach((r) => {
          r.following = act === 'follow';
          update(r);
        });
      return;
    }
  } else if (act === 'report') {
    modal(
      'Denunciar conteúdo',
      `<form id="flag"><label>Motivo<select><option>Spam</option><option>Assédio</option><option>Conteúdo impróprio</option><option>Privacidade</option><option>Outro</option></select></label>
      <small>O conteúdo ficará oculto para você e entrará na fila de moderação.</small>
      <button class="btn btn-primary" type="submit">Enviar denúncia</button></form>`,
    );
    el('flag').onsubmit = withSubmission(async (e) => {
      try {
        await api('entries/' + id + '/report', {
          method: 'POST',
          body: { reason: e.currentTarget.querySelector('select').value },
        });
        dialog.close();
        window.dispatchEvent(new Event('coffee:moderated'));
        showToast('Denúncia registrada.');
        openCommunity();
      } catch (err) {
        error(err);
      }
    });
    return;
  } else if (act === 'remove') {
    if (!confirm('Excluir este conteúdo da comunidade? O diário e o histórico serão preservados.')) return;
    await api('entries/' + id, { method: 'DELETE' });
    window.dispatchEvent(new Event('coffee:moderated'));
  } else if (act === 'queue') {
    const items = await api('reports');
    return modal(
      'Moderação',
      items
        .map(
          (r) => `<article data-entry="${r.id}"><b>${esc(r.reason)} · @${esc(r.handle)}</b>
      ${content(r)}${btn('hide', 'Remover')} ${btn('keep', 'Manter')}</article>`,
        )
        .join('') || 'Não há denúncias pendentes.',
    );
  } else if (act === 'hide' || act === 'keep') {
    if (!confirm(act === 'hide' ? 'Remover este conteúdo?' : 'Encerrar a análise sem remover?')) return;
    await put('reports/' + id + '?hide=' + (act === 'hide'));
    window.dispatchEvent(new Event('coffee:moderated'));
  } else return;
  dialog.close();
  openCommunity();
}
for (const root of [view, dialog])
  root.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-act],[data-stream]');
    if (!button || button.disabled || ['earlier', 'older'].includes(button.dataset.act)) return;
    button.disabled = true;
    try {
      await action(button);
    } catch (err) {
      error(err);
    } finally {
      button.disabled = false;
    }
  });
