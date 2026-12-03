'use strict';

// v130: abertura do site público — leituras únicas e nunca dizer
// "Aguardando o resultado" sem o banco ter respondido.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadBrowserScript } = require('./helpers/loadBrowserScript');

function site({ doc, consulta } = {}) {
  const s = loadBrowserScript('script.js');
  s.console = { log() {}, warn() {}, error() {} };
  s.leituras = { doc: 0, consulta: 0 };
  const q = { where: () => q, get: () => { s.leituras.consulta++; return consulta(); } };
  s.db = { collection: () => ({ where: () => q, doc: () => ({ get: () => { s.leituras.doc++; return doc(); } }) }) };
  return s;
}
const conferido = async () => ({ exists: true, data: () => ({ conferido: true, numeros: [1, 2, 3], numeros2: [4, 5, 6] }) });
const erro = (code) => async () => { throw Object.assign(new Error(code), { code }); };

test('resultado conferido: pedidos juntos e seguidos fazem 1 leitura só', async () => {
  const s = site({ doc: conferido });
  await Promise.all([s.verificarResultadoConferido('duplasena', '1'), s.buscarSegundoSorteioConferido('duplasena', '1')]);
  assert.deepEqual([...(await s.verificarResultadoConferido('duplasena', 1))], [1, 2, 3]);
  assert.equal(s.leituras.doc, 1);
});

test('não publicado (permission-denied) é "aguardando" e não fica guardado', async () => {
  const s = site({ doc: erro('permission-denied') });
  assert.equal((await s.lerResultadoConferido('mega', '1')).estado, 'aguardando');
  await s.lerResultadoConferido('mega', '1');
  assert.equal(s.leituras.doc, 2);
});

test('sem internet é "erro", nunca "aguardando", e a próxima tentativa lê de novo', async () => {
  const s = site({ doc: erro('unavailable') });
  assert.equal((await s.lerResultadoConferido('mega', '1')).estado, 'erro');
  await s.lerResultadoConferido('mega', '1');
  assert.equal(s.leituras.doc, 2);
});

test('cartões: 1 leitura dividida; falha e lista vazia sem conexão não ficam guardadas', async () => {
  const docs = [{ id: 'a', data: () => ({ numeros: [1] }) }];
  const s = site({ consulta: async () => ({ empty: false, forEach: f => docs.forEach(f) }) });
  const [a, b] = await Promise.all([s.lerCartoesConcurso('mega', '1'), s.lerCartoesConcurso('mega', 1)]);
  assert.equal(a, b);
  assert.equal(a[0].id, 'a');
  assert.equal(s.leituras.consulta, 1);
  const off = site({ consulta: async () => ({ empty: true, metadata: { fromCache: true }, forEach() {} }) });
  await assert.rejects(() => off.lerCartoesConcurso('mega', '1'));
  await assert.rejects(() => off.lerCartoesConcurso('mega', '1'));
  assert.equal(off.leituras.consulta, 2);
});

test('a página não abre dizendo "Aguardando o resultado"', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.doesNotMatch(html, /Aguardando o resultado/);
  assert.match(html, /Carregando resultado/);
});
