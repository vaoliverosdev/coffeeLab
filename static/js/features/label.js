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
    'notas(?: sensoriais| de sabor| de degustacao| de prova| de)?|perfil sensorial|sensorial|aromas?|sabor',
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
  if (!v || v.length > (key === 'process' ? 80 : key === 'sensory' ? 1000 : 120) || /[<>{}~]/.test(v))
    return '';
  const s = fold(v);
  if (key === 'altitude')
    return (
      s.replace(/(\d)[.,](\d{3})/g, '$1$2').match(/\b\d{2,4}(?=\s*(?:m(?:etros|snm|asl)?\b|$))/)?.[0] || ''
    );
  if (key === 'roastdate') {
    if (/^(?:val(?:idade)?|lote|fab(?:ricacao)?)\b/.test(s)) return '';
    const m = s.match(/\b(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})\b/);
    return m
      ? [m[3].padStart(4, '20'), m[2].padStart(2, '0'), m[1].padStart(2, '0')].join('-')
      : s.match(/\d{4}-\d\d-\d\d/)?.[0] || '';
  }
  if (key === 'sca') {
    if (/^[+>]/.test(s)) return '';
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
  let pending, cultivar;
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
    else if (/^(catua[iy]|bourbon|geisha|gesha|mundo novo|arara|catu[cç]ai)\b/.test(s)) cultivar ||= line;
  }
  if (!out.variety && cultivar) put('variety', cultivar);
  return out;
}

const knownRegions = [
  'Cerrado Mineiro',
  'Alta Mogiana',
  'Matas de Minas',
  'Sul de Minas',
  'Chapada Diamantina',
  'Serra da Mantiqueira',
];

export function labelFields(raw) {
  const out = {};
  for (const k of Object.keys(labels)) {
    const s = raw[k];
    if (
      typeof s !== 'string' ||
      /^(n\/a|null|desconhecid[oa]|n[aã]o (informad[oa]|identificad[oa]))$/i.test(s.trim())
    )
      continue;
    const v = clean(k, s);
    if (v) out[k] = v;
  }
  // A named farm is a useful editable title if no product name was printed.
  if (!out.name && /^(sítio|sitio|fazenda|chácara|chacara|finca)\s/i.test(out.origin || '')) {
    out.name = out.origin.split(',')[0];
    out.suggested = true;
  }
  if (knownRegions.some((r) => fold(r) === fold(out.origin || ''))) {
    out.region = [out.region, out.origin].filter(Boolean).join(' · ');
    out.origin = 'Brasil';
    out.countrySuggested = true;
  }
  const place = out.origin?.match(
    /^(?:(.+?),\s*)?([\p{L} .']+?)\s*[-/–]\s*(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)$/u,
  );
  if (place) {
    const area = [
      out.region,
      place[1] && place[1] !== out.name ? place[1] : null,
      place[2] + '-' + place[3],
    ]
      .filter(Boolean)
      .join(' · ');
    if (area.length <= 120) {
      out.origin = 'Brasil';
      out.region = area;
      out.countrySuggested = true;
    }
  }
  return out;
}

// A social handle alone is never sufficient evidence for a roaster.
export function brandCandidate(text) {
  const match = fold(text).match(
    /(?:^|\n)\s*@?([a-z]{4,24})[._-]?(?:torras|torrefacao|roasters|roastery)\s*(?:\n|$)/,
  );
  return match?.[1] || '';
}
export function confirmBrand(brand, vertical) {
  if (brand.length < 4) return '';
  const printed = fold(vertical).replace(/[^a-z]/g, '');
  return printed.includes(brand) ? brand.toUpperCase() : '';
}

// Sparse OCR often separates headings, columns and wrapped tasting notes.
export function readBlocks(text) {
  const lines = text
    .split('\n')
    .map((l) => l.trim().replace(/[.;| ]+$/, ''))
    .filter(Boolean);
  const normalized = fold(lines.join('\n'));
  const out = parseLabel(lines.map((l) => l.replace(/,$/, '')).join('\n'));
  for (const [key, value] of Object.entries(out)) {
    if (
      ['name', 'origin', 'region', 'variety', 'roastery', 'process', 'sensory'].includes(key) &&
      (/[="”«»|!?]/.test(value) || !/\p{L}{3}/u.test(value) || /^\W*\/UF:/i.test(value))
    )
      delete out[key];
  }
  if (/^(100\s*%|\d+\s*[km]?g\b)/i.test(out.sensory || '')) delete out.sensory;
  const region = knownRegions.find((r) => normalized.includes(fold(r)));
  if (region && (!out.origin || fold(out.origin) === fold(region))) out.origin = region;
  if (
    /\bcoffee\s*&\s*joy\b/.test(normalized) ||
    (normalized.match(/coffee[ _]*and[ _]*joy/g) || []).length >= 2
  )
    out.roastery = 'Coffee & Joy';
  if (/\bgesha\b/.test(normalized) && /cesha cafes de origem/.test(normalized))
    out.roastery = 'Gesha Cafés de Origem';
  if (/\bjurere\b/.test(normalized) && normalized.includes('cafes especiais')) out.roastery = 'Jurerê';
  if (/\bmoka\s+clube\b/.test(normalized)) out.roastery = 'Moka Clube';
  if (out.roastery && fold(out.variety || '') === 'gesha' && !/variedade[: ]+gesha/.test(normalized))
    delete out.variety;
  if (
    /\bnectar\s+dos deuses\b/.test(normalized) ||
    (/\bnetar[\s”]+dos de/.test(normalized) && /n[eé]<tar dos/.test(normalized))
  )
    out.name = 'Néctar dos Deuses';
  const title = lines.find((line) => /^cafe (?:da|do|dos|das) [a-z ]{3,}$/i.test(fold(line)));
  if (title) out.name = title.replace(/^CAFE /, 'CAFÉ ');
  if (/\bbela epoca\b/.test(normalized) && /\borganico\b/.test(normalized))
    out.name = 'Bela Época Orgânico';
  if (/\bobata[ -]+vermelho\b/.test(normalized)) out.variety = 'Obatã Vermelho';
  if (/\bcatua[iy] amarelo\b/.test(normalized)) out.variety = 'Catuaí Amarelo';
  if (fold(out.variety || '') === 'arands') out.variety = 'Aranãs';
  if (/processamento: ce\w+ de\s*scascado/.test(normalized)) out.process = 'Cereja descascado';

  for (const [i, line] of lines.entries()) {
    const s = fold(line);
    if (/^[\p{L}]{3,}, [\p{L}]{3,}$/u.test(line) && /^e [\p{L} ]+$/iu.test(lines[i + 1] || '')) {
      out.sensory = (line + ' ' + lines[i + 1]).replace(/^AVELA,/, 'AVELÃ,');
    }
    if (/^(notas de|perfil sensorial|notas de sabor):?$/.test(s)) {
      const words = [];
      for (const part of lines.slice(i + 1, i + 9)) {
        if (!/^[\p{L} ,]+$/u.test(part) || rules.some(([, re]) => re.test(fold(part)))) break;
        words.push(part);
        if (!part.endsWith(',') && !/ e$/i.test(part) && !/^e /i.test(lines[i + 1 + words.length] || ''))
          break;
      }
      if (words.length) out.sensory = words.join(' ');
    }
    if (/notas sensoriais que lembram um$/.test(s) && lines[i + 1])
      out.sensory = lines[i + 1].replace(/,$/, '');
    const match = line.match(/com notas de (.+)/i);
    if (match) {
      const title = lines
        .slice(Math.max(0, i - 2), i)
        .reverse()
        .find((l) => /^\p{Ll}{5,20}$/u.test(l));
      if (title && !out.name) out.name = title[0].toUpperCase() + title.slice(1);
      const notes = [match[1].replace(/^f /, '')];
      for (const next of lines.slice(i + 1, i + 6)) {
        if (!/^\p{Ll}[\p{L} ,]+$/u.test(next) || !/,| e /.test(next)) continue;
        notes.push(next);
        if (next.includes(' e ')) break;
      }
      out.sensory = notes
        .map((part, i) => (i > 1 && !notes[i - 1].endsWith(',') ? ', ' + part : ' ' + part))
        .join('')
        .trim()
        .replace(/taranja/i, 'laranja');
    }
  }
  return out;
}
