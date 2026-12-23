'use strict';
// v151: o Top de cada loteria mostra só concursos com faixa que PAGA
// (faixas oficiais, as mesmas do painel de cartões premiados).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadBrowserScript } = require('./helpers/loadBrowserScript');
const admin = loadBrowserScript('admin.js');
const plano = v => JSON.parse(JSON.stringify(v));
const top = (cartoes, resultados, lot) => plano(admin.calcularEstatisticas(cartoes, resultados).top3PorLoteria[lot]);

test('Mega: terno e duque não entram; quadra entra', () => {
  const res = { mega: { 1: { numeros: [1, 2, 3, 4, 5, 6] }, 2: { numeros: [1, 2, 3, 4, 5, 6] } } };
  const t = top([
    { tipo: 'mega', concurso: '1', numeros: [1, 2, 3, 30, 31, 32, 33, 34] },  // só terno
    { tipo: 'mega', concurso: '2', numeros: [1, 2, 3, 4, 30, 31] },           // quadra
  ], res, 'mega');
  assert.deepEqual(t.map(x => [x.concurso, x.maxAcertos, x.quantidade]), [['2', 4, 1]]);
});

test('+Milionária: 2 ou 3 acertos sem trevo não paga; com trevo paga e mostra a faixa', () => {
  const res = { maismilionaria: { 5: { numeros: [1, 2, 3, 4, 5, 6], trevos: [1, 2] }, 6: { numeros: [1, 2, 3, 4, 5, 6], trevos: [1, 2] } } };
  const t = top([
    { tipo: 'maismilionaria', concurso: '5', numeros: [1, 2, 3, 20, 21, 22], trevos: [5, 6] },  // 3 sem trevo
    { tipo: 'maismilionaria', concurso: '6', numeros: [1, 2, 3, 20, 21, 22], trevos: [1, 6] },  // 3 + 1 trevo
  ], res, 'maismilionaria');
  assert.equal(t.length, 1);
  assert.deepEqual([t[0].concurso, t[0].maxAcertos, t[0].quantidade, t[0].rotulo], ['6', 3, 1, '3 acertos + 1 trevo']);
});

test('Dia de Sorte: só o Mês da Sorte também conta, abaixo de 4 pontos', () => {
  const res = { diadesorte: { 7: { numeros: [1, 2, 3, 4, 5, 6, 7], mesSorte: 3 }, 8: { numeros: [1, 2, 3, 4, 5, 6, 7], mesSorte: 3 } } };
  const t = top([
    { tipo: 'diadesorte', concurso: '7', numeros: [10, 11, 12, 13, 14, 15, 16], mesSorte: 3 },
    { tipo: 'diadesorte', concurso: '8', numeros: [1, 2, 3, 4, 14, 15, 16], mesSorte: 9 },
  ], res, 'diadesorte');
  assert.deepEqual(t.map(x => [x.concurso, x.rotulo || x.maxAcertos]), [['8', 4], ['7', 'Mês da Sorte']]);
});

test('v153: Top mostra as demais faixas que pagam, em ordem', () => {
  const res = { lotofacil: { 3805: { numeros: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] } } };
  // 16 dezenas com 14 acertos: 2 de 14 pontos e 14 de 13 pontos
  const t = top([{ tipo: 'lotofacil', concurso: '3805', numeros: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 20, 21] }], res, 'lotofacil');
  assert.equal(t[0].maxAcertos, 14);
  assert.equal(t[0].quantidade, 2);
  assert.deepEqual(t[0].outras.map(o => o.texto), ['+ 14 de 13 pontos']);
  assert.equal(admin._textoOutraFaixaTop('mega', 'a5', 2), '+ 2 quinas');
  assert.equal(admin._textoOutraFaixaTop('mega', 'a4', 1), '+ 1 quadra');
  assert.equal(admin._textoOutraFaixaTop('diadesorte', 'mes', 3), '+ 3 Mês da Sorte');
  assert.equal(admin._textoOutraFaixaTop('maismilionaria', 'f8', 1), '+ 1 de 3 acertos + 1 trevo');
});
