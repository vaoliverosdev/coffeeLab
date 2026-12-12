const fold = (s) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
const labels = {
  roastdate: 'data (?:da |de )?torra|torrado em|torra em',
  roastery: 'torrefacao|torrefadora|torrado (?:e embalado )?por|roastery|roaster|marca',
  roast: '(?:nivel de |grau de |ponto de |perfil de )?torra|roast',
  sensory:
    'notas(?: sensoriais| de sabor| de degustacao| de prova)?|perfil sensorial|sensorial|aromas?|sabor',
  process: 'processamento|processo(?: de pos[ -]colheita)?|pos[ -]colheita|metodo de processamento|process',
  variety: 'variedades?|cultivares|cultivar|varietal',
  region: 'regiao(?: produtora)?|fazenda|produtor[a]?|municipio|cidade',
  origin: 'pais(?: de origem)?|origem|country',
  altitude: 'altitude(?: *\\(m\\))?|elevacao',
  sca: 'pontuacao(?: sca)?|pontos sca|sca(?: score)?',
  name: 'nome(?: do cafe)?|produto|lote|cafe',
};
const rules = Object.entries(labels).map(([key, pattern]) => [
  key,
  new RegExp('^(?:' + pattern + ')(?![a-z])', 'i'),
]);
function clean(key, v) {
  v = v.replace(/^[\s:=•|._–—-]+|[\s|•]+$/g, '').trim();
  if (!v || v.length > (key === 'process' ? 80 : key === 'sensory' ? 1000 : 120) || /[<>{}~]/.test(v)) return '';
  const s = fold(v);
  if (key === 'altitude') return s.replace(/(\d)[.,](\d{3})/g, '$1$2').match(/\b\d{2,4}\b/)?.[0] || '';
  if (key === 'roastdate') {
    const m = s.match(/\b(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})\b/);
    return m
      ? [m[3].padStart(4, '20'), m[2].padStart(2, '0'), m[1].padStart(2, '0')].join('-')
      : s.match(/\d{4}-\d\d-\d\d/)?.[0] || '';
  }
  if (key === 'sca') {
    const n = Number(s.replace(',', '.').match(/\d+(?:\.\d+)?/)?.[0]);
    return n > 0 && n <= 100 && Number.isInteger(n * 4) ? String(n) : '';
  }
  if (key === 'roast') return ['Clara', 'Média', 'Escura'].find((t) => s.includes(fold(t))) || '';
  if (key === 'name' && /^(especial|100|arabica|torrado|em graos|gourmet)/.test(s)) return '';
  if (!/\p{L}{2}/u.test(v)) return '';
  return v;
}
export function parseLabel(text) {
  const out = {};
  let pending;
  const put = (k, v) => {
    const value = clean(k, v);
    if (value && !out[k]) out[k] = value;
  };
  for (const raw of text.split(/[\n;]+|\s+\|\s+(?=[\p{L} ]+[:=])/u)) {
    const line = raw
      .trim()
      .replace(/^[^\p{L}\d]+/u, '')
      .replace(/\s+/g, ' ');
    if (!line) continue;
    const s = fold(line);
    const found = rules.find(([, re]) => re.test(s));
    if (found) {
      const [key, re] = found;
      const v = line.slice(s.match(re)[0].length).replace(/^[\s:|=–—-]+/, '');
      pending = v ? null : key;
      if (v) put(key, v);
    } else if (pending) {
      put(pending, line);
      pending = null;
    } else if (/^\d[\d.,]*\s*m(?:etros|snm|asl)?\b/.test(s)) put('altitude', line);
    else if (/^(natural|cereja descascado|lavado|honey|anaerobico)$/.test(s)) put('process', line);
    else if (/^(brasil|colombia|etiopia|peru|quenia|guatemala)$/.test(s)) put('origin', line);
    else if (/^(catua[iy]|bourbon|geisha|gesha|mundo novo|arara|catu[cç]ai)\b/.test(s))
      put('variety', line);
  }
  return out;
}
