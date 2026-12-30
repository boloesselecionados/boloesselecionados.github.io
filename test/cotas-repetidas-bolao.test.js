'use strict';
// v162: o mesmo jogo de cota em dois bolões nossos (cotas diferentes do mesmo
// bolão da Caixa) — cada bolão usa só as suas cotas (bolaoRecibo).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadBrowserScript } = require('./helpers/loadBrowserScript');
const admin = loadBrowserScript('admin.js');

const RES = { numeros: [1, 2, 3, 4, 50, 60] };
const RATEIO = [{ faixa: 1, descricao: '6 acertos', valor: 0 }, { faixa: 2, descricao: '5 acertos', valor: 0 }, { faixa: 3, descricao: '4 acertos', valor: 1000 }];
const JOGO = [1, 2, 3, 4, 10, 11, 12, 13];  // 4 acertos → 6 quadras = 6000
const OUTRO = [1, 2, 3, 4, 20, 21, 22, 23];
const cartoes = [
  { bolao: 'Amigos', numeros: JOGO, tipoParticipacao: 'cota' },
  { bolao: 'Cotas', numeros: JOGO, tipoParticipacao: 'cota' },
  { bolao: 'Cotas', numeros: OUTRO, tipoParticipacao: 'cota' },
];
const grupo = (extra) => ({ loteria: 'mega', concurso: '1', chaves: [JOGO.join(','), OUTRO.join(',')], cotasTotal: 100, recibos: { cota13: 1, cota14: 1 }, ...extra });
const nossa = (grupos) => Object.fromEntries(admin.consolidarConcurso('mega', cartoes, RES, RATEIO, grupos, '1').boloes.map(b => [b.nome, b.nossa]));

test('com bolaoRecibo: cada bolão usa só as próprias cotas', () => {
  const r = nossa([grupo({ bolaoRecibo: { cota13: 'Amigos', cota14: 'Cotas' } })]);
  assert.equal(r.Amigos, 60);        // 6000 × 1/100
  assert.equal(r.Cotas, 60 + 120);   // jogo repetido 1/100 + jogo só do Cotas com as 2 cotas do grupo
});

test('sem bolaoRecibo: jogo repetido fica sem cotas (não conta em dobro)', () => {
  const b = admin.consolidarConcurso('mega', cartoes, RES, RATEIO, [grupo({})], '1').boloes;
  const am = b.find(x => x.nome === 'Amigos'), co = b.find(x => x.nome === 'Cotas');
  assert.equal(am.nossa, 0); assert.equal(am.semCota.length, 1);
  assert.equal(co.nossa, 120); assert.equal(co.semCota.length, 1);
});

test('jogo que não se repete continua igual ao de antes', () => {
  const r = admin.consolidarConcurso('mega', [cartoes[2]], RES, RATEIO, [grupo({})], '1').boloes[0];
  assert.equal(r.nossa, 120);
});
