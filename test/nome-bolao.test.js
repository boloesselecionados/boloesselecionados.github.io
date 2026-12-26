'use strict';

// v146: nome do bolão conferido contra os bolões de participantes e aviso de
// cartões cujo bolão não existe (caso real: "Mega da Virada Cotas" no lugar
// de "Mega da Virada 2026 Cotas").

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadBrowserScript } = require('./helpers/loadBrowserScript');

const admin = loadBrowserScript('admin.js');
const plano = (v) => JSON.parse(JSON.stringify(v));
const TITULOS = ['Mega da Virada 2026', 'Mega da Virada 2026 Cotas', 'Mega da Virada 2026 Amigos', 'Lotofácil 24 Concursos'];

test('nome igual a um bolão: ok', () => {
  assert.equal(admin.avaliarNomeBolao('Mega da Virada 2026 Cotas', TITULOS).status, 'ok');
  assert.equal(admin.avaliarNomeBolao('  Mega da Virada 2026  ', TITULOS).status, 'ok');
});

test('caso real: "Mega da Virada Cotas" sugere "Mega da Virada 2026 Cotas"', () => {
  assert.deepEqual(plano(admin.avaliarNomeBolao('Mega da Virada Cotas', TITULOS)),
    { status: 'parecido', sugestao: 'Mega da Virada 2026 Cotas' });
});

test('maiúscula/acento diferente também sugere o nome certo', () => {
  assert.deepEqual(plano(admin.avaliarNomeBolao('lotofacil 24 concursos', TITULOS)),
    { status: 'parecido', sugestao: 'Lotofácil 24 Concursos' });
});

test('nome sem nada parecido: novo; vazio: vazio', () => {
  assert.equal(admin.avaliarNomeBolao('Família', TITULOS).status, 'novo');
  assert.equal(admin.avaliarNomeBolao('   ', TITULOS).status, 'vazio');
});

test('cartões órfãos: só da loteria, recentes, fora dos bolões e não ignorados', () => {
  const agora = Date.parse('2026-12-18T12:00:00Z');
  const c = (bolao, dias, tipo = 'mega') => ({ tipo, bolao, dataCadastro: new Date(agora - dias * 86400000).toISOString() });
  const lista = [
    c('Mega da Virada Cotas', 1), c('Mega da Virada Cotas', 2), c('Mega da Virada Cotas', 3),
    c('Mega da Virada 2026', 1),            // bolão existe
    c('Bolão antigo', 90),                  // velho demais
    c('Família', 5, 'quina'),               // outra loteria
    c('', 2),                               // sem bolão
    c('Ignorado', 1)
  ];
  assert.deepEqual(plano(admin.cartoesOrfaos(lista, TITULOS, 'mega', agora, 45, ['Ignorado'])),
    [{ nome: 'Mega da Virada Cotas', qtd: 3 }, { nome: 'Sem Bolão', qtd: 1 }]);
  assert.deepEqual(plano(admin.cartoesOrfaos(lista, [], 'mega', agora)), []);  // bolões não carregados: sem aviso
});

test('v147: lista agrupada por bolão na ordem da lista, vazio vira Sem Bolão', () => {
    const g = admin.agruparCartoesPorBolao([
        { id: 'a', bolao: 'B' }, { id: 'b', bolao: 'A' }, { id: 'c', bolao: 'B ' }, { id: 'd' },
    ]);
    assert.deepEqual(plano(g.map(x => [x.nome, x.cartoes.map(c => c.id)])), [['B', ['a', 'c']], ['A', ['b']], ['Sem Bolão', ['d']]]);
    assert.deepEqual(plano(admin.agruparCartoesPorBolao([])), []);
});

// v155: bolão criado no admin usa o mesmo id que o desktop geraria
// (_bolao_doc_id, fallback por slug) — assim o desktop liga sem duplicar.
test('idBolaoSite segue o slug do desktop', () => {
  assert.equal(admin.idBolaoSite('Time Design'), 'bolao_time_design');
  assert.equal(admin.idBolaoSite('  Lotofácil – 24 Concursos! '), 'bolao_lotofacil_24_concursos');
  assert.equal(admin.idBolaoSite('+++'), 'bolao_novo');
});

test('cotasDoCampo (v156): total de cotas do bolão novo', () => {
  assert.equal(admin.cotasDoCampo('9'), 9);
  assert.equal(admin.cotasDoCampo(' 20 '), 20);
  assert.equal(admin.cotasDoCampo(''), null);
  assert.equal(admin.cotasDoCampo('0'), null);
  assert.equal(admin.cotasDoCampo('-3'), null);
  assert.equal(admin.cotasDoCampo('2,5'), null);
  assert.equal(admin.cotasDoCampo('abc'), null);
  assert.equal(admin.cotasDoCampo(undefined), null);
});

test('nomesCartoesDoBolao (v157): título + nomes ligados, sem repetir', () => {
  assert.deepEqual([...admin.nomesCartoesDoBolao({ titulo: 'Mega da Virada 2026', nomesCartoes: ['Mega da Virada 2026 Cotas', ' Bolão 10,00 ', 'Mega da Virada 2026'] })],
    ['Mega da Virada 2026', 'Mega da Virada 2026 Cotas', 'Bolão 10,00']);
  assert.deepEqual([...admin.nomesCartoesDoBolao({ titulo: 'X' })], ['X']);
  assert.deepEqual([...admin.nomesCartoesDoBolao(null)], []);
});

test('cartões com nome ligado deixam de ser órfãos (v157)', () => {
  const agora = Date.parse('2026-12-26T12:00:00Z');
  const cartoes = [
    { tipo: 'mega', bolao: 'Mega da Virada 2026 Cotas', dataCadastro: '2026-12-20T10:00:00Z' },
    { tipo: 'mega', bolao: 'Bolão 10,00', dataCadastro: '2026-12-20T10:00:00Z' },
  ];
  const titulos = admin.nomesCartoesDoBolao({ titulo: 'Mega da Virada 2026', nomesCartoes: ['Mega da Virada 2026 Cotas'] });
  const orf = admin.cartoesOrfaos(cartoes, [...titulos], 'mega', agora);
  assert.deepEqual(Array.from(orf, o => o.nome), ['Bolão 10,00']);
});

test('sugerirBoloesParaNome (v157): o mais parecido vem primeiro', () => {
  const lista = [
    { id: 'a', titulo: 'Mega da Virada Amigos 2026', loteria: 'mega' },
    { id: 'b', titulo: 'Mega da Virada 2026', loteria: 'mega' },
    { id: 'c', titulo: 'Time Design', loteria: 'mega' },
  ];
  assert.equal(admin.sugerirBoloesParaNome('Mega da Virada 2026 Cotas', lista, 'mega')[0].id, 'b');
  assert.equal(admin.sugerirBoloesParaNome('Mega da Virada 2026 Amigos', lista, 'mega')[0].id, 'a');
});

test('dadosExtrasBolaoNovo (v159): grava tudo no formato do desktop', () => {
  const d = admin.dadosExtrasBolaoNovo({ totalCotas: '9', valorCota: '20', valorParcela: '', dataInicio: '2026-12-26',
    descricao: ' Time ', admParticipa: 'paga', admCotas: '2', admPagou: 'tudo' });
  assert.equal(d.cotasTotais, 9); assert.equal(d.cotasOcupadas, 0);
  assert.equal(d.valorParcela, 20); assert.equal(d.parcelasTotal, 1);
  assert.equal(d.dataInicio, '2026-12-26'); assert.equal(d.descricao, 'Time');
  assert.equal(d.admParticipa, 'paga'); assert.equal(d.admCotas, 2); assert.equal(d.admPagou, 'tudo');
  const p = admin.dadosExtrasBolaoNovo({ valorCota: '100', valorParcela: '25', dataInicio: '2026-12-26', admParticipa: 'isento' });
  assert.equal(p.parcelasTotal, 4); assert.equal(p.admCotas, undefined); assert.equal(p.cotasTotais, undefined);
  assert.equal(admin.dadosExtrasBolaoNovo({ admParticipa: 'xx' }).admParticipa, 'nao');
  assert.equal(admin.dadosExtrasBolaoNovo({ dataInicio: '26/12/2026' }).dataInicio, undefined);
});
