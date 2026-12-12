const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

test('coffee label formats, free text, dates, decimals and missing values', async () => {
  const mod = new vm.SourceTextModule(fs.readFileSync('static/js/features/label.js', 'utf8'));
  await mod.link(() => {});
  await mod.evaluate();
  const { parseLabel } = mod.namespace;
  const result = parseLabel(
    'CAFÉ Arará\nTorrefação\nVale do Rio\nOrigem BRASIL\nProcesso Natural - 72 h\nTORRA MEDIA\nAltitude 1.200 m\nData da torra 2/3/26\nNotas sensoriais: mel, maçã\nSCA 86,5',
  );
  assert.deepEqual(
    { ...result },
    {
      name: 'Arará',
      roastery: 'Vale do Rio',
      origin: 'BRASIL',
      process: 'Natural - 72 h',
      roast: 'Média',
      altitude: '1200',
      roastdate: '2026-03-02',
      sensory: 'mel, maçã',
      sca: '86.5',
    },
  );
  assert.deepEqual({ ...parseLabel('%%%%\nCafé especial\nTorra:\nOrigem: Brasil') }, { origin: 'Brasil' });
});

test('table with label above each value, no inferred roast date or weight as altitude', async () => {
  const mod = new vm.SourceTextModule(fs.readFileSync('static/js/features/label.js', 'utf8'));
  await mod.link(() => {});
  await mod.evaluate();
  const { parseLabel, labelFields } = mod.namespace;
  const result = labelFields(
    parseLabel(
      'Produtora\nAna\nOrigem\nSítio Alto, MG\nVariedade\nBourbon\nProcesso\nLavado fermentado\nSensorial\nCacau, mel\nAltitude\n165m\nPeso\n200g\nTorra __/__/__',
    ),
  );
  assert.deepEqual(
    { ...result },
    {
      name: 'Sítio Alto',
      suggested: true,
      region: 'Ana',
      origin: 'Sítio Alto, MG',
      variety: 'Bourbon',
      process: 'Lavado fermentado',
      sensory: 'Cacau, mel',
      altitude: '165',
    },
  );
});

test('Brazilian locality, producer and corroboration of the vertical brand', async () => {
  const mod = new vm.SourceTextModule(fs.readFileSync('static/js/features/label.js', 'utf8'));
  await mod.link(() => {});
  await mod.evaluate();
  const { labelFields, brandCandidate, confirmBrand } = mod.namespace;
  const fields = labelFields({
    origin: 'Fazenda Ipê, Lavras-MG',
    region: 'Ana',
    altitude: '1.050m',
    unknown: 'test',
  });
  assert.equal(fields.origin, 'Brasil');
  assert.equal(fields.name, 'Fazenda Ipê');
  assert.equal(fields.region, 'Ana · Lavras-MG');
  assert.equal(fields.altitude, '1050');
  assert.equal(fields.unknown, undefined);
  const brand = brandCandidate('18:00\nventotorras\n');
  assert.equal(confirmBrand(brand, 'VEN TO'), 'VENTO');
  assert.equal(confirmBrand(brand, 'OUTRA'), '');
  assert.equal(brandCandidate('meuperfil'), '');
});

test('multicolumn labels, low contrast and incomplete dates', async () => {
  const mod = new vm.SourceTextModule(fs.readFileSync('static/js/features/label.js', 'utf8'));
  await mod.link(() => {});
  await mod.evaluate();
  const { readBlocks, labelFields } = mod.namespace;
  const scan = (text) => labelFields(readBlocks(text));
  const prism = scan(
    'coffee &joy\nFazenda AtoS"\nvariedade\nLL. =\nMatas de Minas\nprisma\nexótico com notas de frutas\ncristalizadas, laranja, tâmara\nmelado, avelã e lima',
  );
  assert.equal(prism.name, 'Prisma');
  assert.equal(prism.sensory, 'frutas cristalizadas, laranja, tâmara, melado, avelã e lima');
  assert.equal(prism.variety, undefined);
  assert.equal(prism.region, 'Matas de Minas');
  const gesha = scan(
    'GESHA\nCAFÉ ESPECIAL\nVariedade: Bourbon.\nTorrefação: Gesha Cafés de Origem.\nProcesso: 72h de fermentação.\nSCA: 87 pts\nData da torra\n09/03',
  );
  assert.equal(gesha.variety, 'Bourbon');
  assert.equal(gesha.sca, '87');
  assert.equal(gesha.roastdate, undefined);
  const blue = scan('CAFÉ DO IRMÃO\nORIGEM\niR\nCERRADO MINEIRO\nTORRA MÉDIA\nSCA +85');
  assert.equal(blue.origin, 'Brasil');
  assert.equal(blue.region, 'Cerrado Mineiro');
  assert.equal(blue.sca, undefined);
  const sticker = scan('bela época\norgânico\nOBATÃ VERMELHO\nAVELA, TOFFEE\nE BAUNILHA\n250g');
  assert.equal(sticker.variety, 'Obatã Vermelho');
  assert.equal(sticker.sensory, 'AVELÃ, TOFFEE E BAUNILHA');
  assert.equal(sticker.altitude, undefined);
  const other = scan(
    'Café do Vale\nOrigem\nSul de Minas\nNotas de\nbanana,\nmel e cacau\nData da torra\nVAL 10/11/26',
  );
  assert.equal(other.name, 'Café do Vale');
  assert.equal(other.sensory, 'banana, mel e cacau');
  assert.equal(other.roastdate, undefined);
});
