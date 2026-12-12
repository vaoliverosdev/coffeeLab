const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');

test('coffee label formats, free text, dates, decimals and missing values',async()=>{
 const mod=new vm.SourceTextModule(fs.readFileSync('static/js/features/label.js','utf8'));
 await mod.link(()=>{});
 await mod.evaluate();
 const {parseLabel}=mod.namespace;
 const result=parseLabel("CAFÉ Arará\nTorrefação\nVale do Rio\nOrigem BRASIL\nProcesso Natural - 72 h\nTORRA MEDIA\nAltitude 1.200 m\nData da torra 2/3/26\nNotas sensoriais: mel, maçã\nSCA 86,5");
 assert.deepEqual({...result},{name:'Arará',roastery:'Vale do Rio',origin:'BRASIL',process:'Natural - 72 h',roast:'Média',altitude:'1200',roastdate:'2026-03-02',sensory:'mel, maçã',sca:'86.5'});
 assert.deepEqual({...parseLabel('%%%%\nCafé especial\nTorra:\nOrigem: Brasil')},{origin:'Brasil'});
});
