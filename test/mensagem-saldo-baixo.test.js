'use strict';
// v150: aviso de saldo baixo no modelo informal pedido pelo usuário.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadBrowserScript } = require('./helpers/loadBrowserScript');
const admin = loadBrowserScript('admin.js');

test('mensagem igual ao modelo, com primeiro nome e saldo da pessoa', () => {
  assert.equal(admin.mensagemAlertaSaldoBaixo('Wilson Pereira', -3, '61998507770'),
    '👋 Oi, Wilson! Tudo bem?\n\nPassando só para avisar que o seu saldo no bolão ficou em R$ -3,00. Quando der, é só fazer um novo depósito, sem pressa. 🙂\n\n💰 PIX: 61998507770\n\nQualquer coisa, me chama por aqui. Obrigado pela parceria! 🍀');
});

test('saldo positivo com centavos e sem chave PIX', () => {
  const m = admin.mensagemAlertaSaldoBaixo('  Ana ', 12.5, '');
  assert.match(m, /^👋 Oi, Ana! Tudo bem\?/);
  assert.match(m, /ficou em R\$ 12,50\./);
  assert.doesNotMatch(m, /PIX/);
});
