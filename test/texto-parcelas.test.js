'use strict';

// v133: "Todos em dia (10 parcela(s) vencida(s))" parecia 10 parcelas
// atrasadas num bolão já quitado (Mega da Virada 2026: 10 de 10 pagas).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadBrowserScript } = require('./helpers/loadBrowserScript');

const admin = loadBrowserScript('admin.js');

test('todas as parcelas já venceram e ninguém deve: quitado', () => {
  assert.equal(admin.textoBolaoEmDia(10, 10), '✅ Quitado: todos pagaram as 10 parcelas');
  assert.doesNotMatch(admin.textoBolaoEmDia(10, 10), /vencida/);
});

test('bolão no meio do caminho: diz quantas já venceram e foram pagas', () => {
  assert.equal(admin.textoBolaoEmDia(4, 10), '✅ Todos em dia: 4 de 10 parcela(s) já venceram e foram pagas');
});

test('detalhes do bolão: não fala em "mês atual em aberto" quando já acabou', () => {
  assert.equal(admin.textoParcelasJaVenceram(10, 10), 'Todas as 10 parcelas já venceram (não há mais parcelas por vencer)');
  assert.match(admin.textoParcelasJaVenceram(4, 10), /^4 de 10 parcela\(s\) já venceram/);
});
