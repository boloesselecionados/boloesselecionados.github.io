'use strict';
// v144: alterar o bolão de cartões já cadastrados (planejarTrocaBolao)
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadBrowserScript } = require('./helpers/loadBrowserScript');
const sb = loadBrowserScript('admin.js');

const c = (id, bolao, numeros, concurso = '3100', tipo = 'mega') => ({ id, bolao, numeros, concurso, tipo });
const todos = [
  c('a', 'Mega da Virada Cotas', [1, 2, 3, 4, 5, 6]),
  c('b', 'Mega da Virada Cotas', [7, 8, 9, 10, 11, 12]),
  c('d', 'Mega da Virada 2026 Cotas', [7, 8, 9, 10, 11, 12]),   // igual ao b
  c('e', 'Mega da Virada 2026 Cotas', [1, 2, 3, 4, 5, 6], '3099'), // mesmo jogo, outro concurso
  c('f', 'Mega da Virada 2026 Cotas', [20, 21, 22, 23, 24, 25]),
];

test('move os cartões e acusa o que ficaria repetido no destino', () => {
  const p = sb.planejarTrocaBolao(todos, [todos[0], todos[1]], '  Mega da Virada 2026   Cotas ');
  assert.equal(p.destino, 'Mega da Virada 2026 Cotas');
  assert.deepEqual([...p.mover], ['a']);
  assert.equal(JSON.stringify(p.repetidos.map(r => [r.id, r.igualA])), JSON.stringify([["b", "d"]]));
});

test('cartão que já está no destino fica como está', () => {
  const p = sb.planejarTrocaBolao(todos, [todos[4]], 'Mega da Virada 2026 Cotas');
  assert.deepEqual([...p.jaNoDestino], ['f']);
  assert.equal(p.mover.length, 0);
});

test('dois cartões iguais movidos juntos não viram duplicados silenciosos', () => {
  const x = [c('g', 'X', [1, 2, 3, 4, 5, 6]), c('h', 'Y', [1, 2, 3, 4, 5, 6])];
  const p = sb.planejarTrocaBolao(x, x, 'Z');
  assert.deepEqual([...p.mover], ['g']);
  assert.equal(JSON.stringify(p.repetidos.map(r => r.id)), JSON.stringify(["h"]));
});

test('sem conflito move tudo', () => {
  const p = sb.planejarTrocaBolao(todos, [todos[0]], 'Outro');
  assert.deepEqual([...p.mover], ['a']);
  assert.equal(p.repetidos.length, 0);
});
