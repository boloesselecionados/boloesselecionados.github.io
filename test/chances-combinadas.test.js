'use strict';

// v142: chances combinadas no admin (vários bolões no mesmo sorteio).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { loadBrowserScript } = require('./helpers/loadBrowserScript');

const RAIZ = path.join(__dirname, '..');
const admin = loadBrowserScript('admin.js');
vm.runInContext(fs.readFileSync(path.join(RAIZ, 'chance-exata.js'), 'utf8'), admin);
const site = loadBrowserScript('script.js');

test('a conta do admin é literalmente a mesma do site', () => {
  assert.equal(admin.chanceExataUmSorteio.toString(), site.chanceExataUmSorteio.toString());
  assert.equal(admin._pc32.toString(), site._pc32.toString());
});

test('agrupa só concursos não conferidos com 2+ bolões', () => {
  const c = (tipo, concurso, bolao, numeros = [1, 2, 3, 4, 5, 6]) => ({ tipo, concurso, bolao, numeros });
  const g = JSON.parse(JSON.stringify(admin.gruposChanceCombinada([
    c('mega', '3100', 'B'), c('mega', '3100', 'A'), c('mega', '3100', 'A', [7, 8, 9, 10, 11, 12]),
    c('mega', '3099', 'A'), c('mega', '3099', 'B'),       // já conferido
    c('quina', '7000', 'A'),                               // 1 bolão só
  ], { mega_3099: 123 })));
  assert.equal(g.length, 1);
  assert.deepEqual(g[0].boloes.map(b => [b[0], b[1].length]), [['A', 2], ['B', 1]]);
});

// Caminho independente: na Sena, ganhar = o sorteio ser uma das combinações
// de 6 contidas em algum cartão. Conta as combinações DISTINTAS à mão.
function senasDistintas(jogos) {
  const s = new Set();
  for (const j of jogos) {
    const ns = [...new Set(j)].sort((a, b) => a - b);
    (function rec(ini, esc) {
      if (esc.length === 6) { s.add(esc.join(',')); return; }
      for (let i = ini; i < ns.length; i++) { esc.push(ns[i]); rec(i + 1, esc); esc.pop(); }
    })(0, []);
  }
  return s.size;
}

test('Sena combinada = combinações distintas cobertas / C(60,6), menor que a soma', () => {
  let seed = 7;
  const r = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const bolao = (qtd) => Array.from({ length: qtd }, () => {
    const s = new Set(); const tam = 6 + Math.floor(r() * 4);
    while (s.size < tam) s.add(1 + Math.floor(r() * 60));
    return [...s];
  });
  const a = bolao(40), b = bolao(30);
  b.push(a[0], a[1]); // cartões iguais nos dois bolões
  const todos = a.concat(b);
  const C606 = 50063860;
  const pA = admin.chanceExataUmSorteio(a, 60, 6, 6), pB = admin.chanceExataUmSorteio(b, 60, 6, 6);
  const pJuntos = admin.chanceExataUmSorteio(todos, 60, 6, 6);
  assert.ok(Math.abs(pJuntos - senasDistintas(todos) / C606) < 1e-15);
  assert.ok(Math.abs(pA - senasDistintas(a) / C606) < 1e-15);
  assert.ok(pJuntos < pA + pB);
  assert.ok(pJuntos >= Math.max(pA, pB));
});

test('formatação: porcentagem com vírgula e "1 em X"', () => {
  assert.equal(admin.formatarChanceAdmin(0.00060283), '0,06%<small>1 em 1.659</small>');
  assert.equal(admin.formatarChanceAdmin(0.659), '65,9%<small>&nbsp;</small>');
  assert.match(admin.formatarChanceAdmin(null), /calculando/);
});
