'use strict';
// v161: "Achar uma pessoa" — digita o nome e vê todos os bolões dela.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadBrowserScript } = require('./helpers/loadBrowserScript');
const admin = loadBrowserScript('admin.js');
const plano = (v) => JSON.parse(JSON.stringify(v));

const BOLOES = [
  { id: 'b2', titulo: 'Mega da Virada 2026 Cotas', loteria: 'mega', participantes: [
    { nome: 'João da Silva', telefone: '(71) 99999-1111', quantidadeCotas: 2, situacao: 'quitado' },
    { nome: 'Maria Souza', telefone: '71988887777', quantidadeCotas: 1 } ] },
  { id: 'b1', titulo: 'Lotofácil 24', loteria: 'lotofacil', participantes: [
    { nome: 'JOAO DA SILVA', telefone: '71 99999 1111', quantidadeCotas: 1 },
    { nome: 'João Pedro', quantidadeCotas: 1 } ] },
];

test('sem acento/maiúscula e mesmo telefone: uma pessoa com todos os bolões em ordem', () => {
  const r = plano(admin.buscarPessoasNosBoloes(BOLOES, 'joao silva'));
  assert.equal(r.length, 1);
  assert.deepEqual(r[0].boloes.map(b => b.titulo), ['Lotofácil 24', 'Mega da Virada 2026 Cotas']);
  assert.equal(r[0].boloes[1].cotas, 2);
});

test('nome parcial traz várias pessoas; telefone (4+ dígitos) também acha', () => {
  assert.deepEqual(plano(admin.buscarPessoasNosBoloes(BOLOES, 'joão')).map(p => p.nome), ['João da Silva', 'João Pedro']);
  assert.deepEqual(plano(admin.buscarPessoasNosBoloes(BOLOES, '8887')).map(p => p.nome), ['Maria Souza']);
});

test('termo curto ou vazio não lista ninguém', () => {
  assert.equal(admin.buscarPessoasNosBoloes(BOLOES, 'j').length, 0);
  assert.equal(admin.buscarPessoasNosBoloes(BOLOES, '').length, 0);
});

test('texto para WhatsApp: nome, cada bolão e o link logo abaixo, sem valores', () => {
  const [p] = admin.buscarPessoasNosBoloes(BOLOES, 'maria');
  assert.equal(admin.textoBoloesPessoa(p, id => `https://x/participantes.html?bolao=${id}`),
    'Bolões de Maria Souza:\n\n• Mega da Virada 2026 Cotas\nhttps://x/participantes.html?bolao=b2');
});
