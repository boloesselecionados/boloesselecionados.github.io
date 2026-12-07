'use strict';

// v137: botão "Copiar link dos cartões" do admin. O link tem de abrir o site
// já no concurso e no bolão certos (index.html lê ?loteria=&concurso=&bolao=).
// Caso real conferido no site publicado em 07/12/2026:
// ?loteria=mega&concurso=3100&bolao=Mega%20da%20Virada%202026%20Amigos

const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { loadBrowserScript } = require('./helpers/loadBrowserScript');

function carregar(cartoes) {
  const admin = loadBrowserScript('admin.js');
  admin.URL = URL;
  admin.window.location = { href: 'https://boloesselecionados.github.io/admin.html' };
  admin.__cartoes = cartoes;
  vm.runInContext('cartoes = __cartoes;', admin);
  return admin;
}

const VIRADA = 'Mega da Virada 2026 Amigos';

test('leva ao concurso mais recente do bolão, com o nome exato', () => {
  const admin = carregar([
    { tipo: 'mega', concurso: '3095', bolao: VIRADA },
    { tipo: 'mega', concurso: '3100', bolao: VIRADA },
    { tipo: 'mega', concurso: '3100', bolao: 'Outro bolão' },
    { tipo: 'mega', concurso: '3101', bolao: 'Outro bolão' },
  ]);
  const link = admin.linkCartoesDoBolao({ titulo: VIRADA, loteria: 'mega' });
  assert.equal(link.url, 'https://boloesselecionados.github.io/?loteria=mega&concurso=3100&bolao=Mega%20da%20Virada%202026%20Amigos');
  assert.equal(link.concurso, '3100');
});

test('compara concurso como número (3100 > 999), não como texto', () => {
  const admin = carregar([
    { tipo: 'mega', concurso: '999', bolao: VIRADA },
    { tipo: 'mega', concurso: 3100, bolao: VIRADA },
  ]);
  assert.equal(admin.linkCartoesDoBolao({ titulo: VIRADA, loteria: 'mega' }).concurso, '3100');
});

test('fica na loteria do bolão mesmo se houver cartão de outra loteria com o mesmo nome', () => {
  const admin = carregar([
    { tipo: 'mega', concurso: '3100', bolao: VIRADA },
    { tipo: 'quina', concurso: '7200', bolao: VIRADA },
  ]);
  const link = admin.linkCartoesDoBolao({ titulo: VIRADA, loteria: 'mega' });
  assert.match(link.url, /loteria=mega&concurso=3100/);
});

test('nome com acento e símbolos vai codificado e volta igual', () => {
  const nome = 'Quina São João & Cia';
  const admin = carregar([{ tipo: 'quina', concurso: '7200', bolao: nome }]);
  const link = admin.linkCartoesDoBolao({ titulo: nome, loteria: 'quina' });
  assert.equal(new URL(link.url).searchParams.get('bolao'), nome);
});

test('bolão sem cartões: sem link', () => {
  const admin = carregar([{ tipo: 'mega', concurso: '3100', bolao: 'Outro' }]);
  assert.equal(admin.linkCartoesDoBolao({ titulo: VIRADA, loteria: 'mega' }), null);
  assert.equal(admin.linkCartoesDoBolao(null), null);
});
