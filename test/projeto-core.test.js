'use strict';

// v160: Projetos de Lotofácil (projeto-core.js).
// Base real: plano "Bolão fixo (C3752-C3775)" do Agentes Evolutivos
// (20 cartelas, o mesmo conjunto o mês todo) e os resultados oficiais
// da Caixa desses 24 concursos (fixture baixada em 26/12/2026).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const core = require('../projeto-core.js');
const fx = require('./fixtures/projeto_lotofacil_agosto2026.json');

const CARTOES_AGO = fx.cartoes.map(c => core.projCartaoTexto(c));
const NUMEROS_AGO = Object.keys(fx.caixa).map(Number).sort((a, b) => a - b);

function apuracoesDaCaixa(numeros) {
  const ap = {};
  for (const n of numeros) {
    const d = fx.caixa[n];
    ap[n] = { numeros: d.listaDezenas.map(Number), rateio: core.projRateioDaCaixa(d.listaRateioPremio), dataSorteio: d.dataApuracao, fonte: 'caixa' };
  }
  return ap;
}
function projetoAgosto(extra = {}) {
  return {
    nome: 'Projeto Lotofácil Agosto', modo: 'fixo', periodoInicio: '2026-08-01', periodoFim: '2026-08-31', cotas: 44,
    selo: 'Jogos montados pelos Agentes Evolutivos',
    concursos: NUMEROS_AGO.map(n => ({ numero: n, data: core.projDataISO(fx.caixa[n].dataApuracao), cancelado: false })),
    ...extra
  };
}
const CARTOES_FIXOS = { fixos: { cartoes: CARTOES_AGO, publicadoEm: '2026-08-02T15:00:00.000Z' } };

test('agosto real: acertos de cada cartela batem com o Agentes Evolutivos em todos os 24 concursos', () => {
  for (const n of NUMEROS_AGO) {
    const r = core.projConferirConcurso(CARTOES_AGO, fx.caixa[n].listaDezenas.map(Number), core.projRateioDaCaixa(fx.caixa[n].listaRateioPremio));
    const ag = fx.agentes.acompanhamentos[n];
    assert.deepEqual(r.acertos, ag.acertos, `concurso ${n}`);
    assert.equal(r.maior, ag.melhor, `melhor do concurso ${n}`);
  }
});

test('agosto real: valor de cada faixa vem do rateio oficial e bate com o que o Agentes Evolutivos guardou', () => {
  for (const n of NUMEROS_AGO) {
    const rateio = core.projRateioDaCaixa(fx.caixa[n].listaRateioPremio);
    for (const f of core.PROJ_FAIXAS) {
      const guardado = Number(fx.agentes.resultados[n].premios[f]);
      if (rateio[f].valor > 0 || guardado > 0) assert.equal(rateio[f].valor, guardado, `concurso ${n}, ${f} pontos`);
    }
  }
});

test('agosto real: totais do projeto conferem com a soma concurso a concurso', () => {
  const ap = core.projApurar(projetoAgosto(), CARTOES_FIXOS, apuracoesDaCaixa(NUMEROS_AGO));
  assert.equal(ap.apurados, 24);
  assert.equal(ap.previstos, 24);
  assert.equal(ap.cartoesConferidos, 24 * 20);
  let soma = 0, premiados = 0;
  for (const n of NUMEROS_AGO) {
    const rateio = core.projRateioDaCaixa(fx.caixa[n].listaRateioPremio);
    for (const a of fx.agentes.acompanhamentos[n].acertos) if (a >= 11) { soma += rateio[a].valor; premiados++; }
  }
  assert.equal(ap.premioTotal, Math.round(soma * 100) / 100);
  assert.equal(ap.premiados, premiados);
  // acumulado do último concurso = total do projeto
  assert.equal(ap.concursos[ap.concursos.length - 1].acumulado, ap.premioTotal);
  console.log(`    agosto/2026: ${premiados} cartões premiados, ${core.PROJ_FAIXAS.map(f => `${ap.faixas[f]}×${f}`).join(' ')}, total R$ ${ap.premioTotal.toFixed(2)}, maior ${ap.maior}`);
});

test('recalcular não duplica: apurar de novo dá o mesmo total; trocar um resultado substitui, não soma', () => {
  const p = projetoAgosto(), aps = apuracoesDaCaixa(NUMEROS_AGO);
  const a1 = core.projApurar(p, CARTOES_FIXOS, aps);
  const a2 = core.projApurar(p, CARTOES_FIXOS, aps);
  assert.deepEqual(a2, a1);
  // corrigindo o rateio de um concurso (ex.: digitação errada depois acertada)
  const n = NUMEROS_AGO[0];
  const errado = { ...aps, [n]: { ...aps[n], rateio: { 15: { valor: 0 }, 14: { valor: 0 }, 13: { valor: 0 }, 12: { valor: 0 }, 11: { valor: 0 } } } };
  const a3 = core.projApurar(p, CARTOES_FIXOS, errado);
  const a4 = core.projApurar(p, CARTOES_FIXOS, aps);
  assert.ok(a3.premioTotal <= a1.premioTotal);
  assert.equal(a4.premioTotal, a1.premioTotal);
});

test('resultado ainda indisponível: concurso fica "aguardando" e vira o próximo', () => {
  const aps = apuracoesDaCaixa(NUMEROS_AGO.slice(0, 5));
  const ap = core.projApurar(projetoAgosto(), CARTOES_FIXOS, aps);
  assert.equal(ap.apurados, 5);
  assert.equal(ap.concursos[5].status, 'aguardando');
  assert.equal(ap.proximo, NUMEROS_AGO[5]);
  // resultado incompleto (menos de 15 dezenas) também não conta
  const meio = { ...aps, [NUMEROS_AGO[5]]: { numeros: [1, 2, 3], rateio: {} } };
  assert.equal(core.projApurar(projetoAgosto(), CARTOES_FIXOS, meio).apurados, 5);
});

test('concurso cancelado: sai da conta "X de Y" e não soma prêmio, mesmo com resultado guardado', () => {
  const p = projetoAgosto();
  p.concursos[0].cancelado = true;
  const ap = core.projApurar(p, CARTOES_FIXOS, apuracoesDaCaixa(NUMEROS_AGO));
  assert.equal(ap.previstos, 23);
  assert.equal(ap.apurados, 23);
  assert.equal(ap.concursos[0].status, 'cancelado');
});

test('concurso sem prêmio: zero, sem faixa, sem valor inventado', () => {
  const sorteio = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
  const cartoes = [core.projCartaoTexto([11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25])];
  const r = core.projConferirConcurso(cartoes, sorteio, core.projRateioDaCaixa(fx.caixa[3752].listaRateioPremio));
  assert.deepEqual(r.acertos, [5]);
  assert.equal(r.premiados, 0);
  assert.equal(r.premio, 0);
});

test('faixa premiada sem valor no rateio: não soma e avisa (nunca usa valor fixo)', () => {
  const sorteio = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
  const cartoes = [core.projCartaoTexto([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 21, 22, 23, 24])];
  const r = core.projConferirConcurso(cartoes, sorteio, {});
  assert.deepEqual(r.faixas, { 15: 0, 14: 0, 13: 0, 12: 0, 11: 1 });
  assert.equal(r.premio, 0);
  assert.deepEqual(r.semValor, [11]);
});

test('validação dos cartões colados', () => {
  const bom = CARTOES_AGO.slice(0, 3).join('\n');
  assert.deepEqual(core.projLerCartoes(bom, 3).erros, []);
  const r = core.projLerCartoes([
    '01 02 03 04 05 06 07 08 09 10 11 12 13 14 15',
    '01,02,03,04,05,06,07,08,09,10,11,12,13,14,15',        // repetido
    '01 02 03 04 05 06 07 08 09 10 11 12 13 14',           // 14 dezenas
    '01 02 03 04 05 06 07 08 09 10 11 12 13 14 26',        // fora de 01 a 25
    '01 01 03 04 05 06 07 08 09 10 11 12 13 14 15',        // dezena repetida
    '', '   '
  ].join('\n'), 25);
  assert.equal(r.cartoes.length, 1);
  assert.equal(r.erros.length, 4);
  assert.match(r.erros[0], /Linha 2: cartão repetido/);
  assert.match(r.erros[1], /Linha 3: tem 14 dezenas/);
  assert.match(r.erros[2], /fora de 01 a 25: 26/);
  assert.match(r.erros[3], /dezena repetida: 01/);
  // quantidade diferente de 25 sem outros erros
  assert.match(core.projLerCartoes(bom, 25).erros[0], /Foram lidos 3 cartões; o projeto pede 25/);
});

test('CSV do Agentes Evolutivos: lê o plano e as cartelas em ordem', () => {
  const csv = '\uFEFFplano_id;plano_nome;concurso_inicio;concurso_fim;n_concursos;cartela_numero;numeros;exportado_em;tipo_plano\n'
    + CARTOES_AGO.map((c, i) => `1;Bolão fixo (C3752-C3775);3752;;24;${i + 1};${c};2026-08-01;bolao_fixo`).reverse().join('\n')
    + '\n46;Manual 16dz (C3786);3786;3786;1;1;02-04-07-08-09-10-11-13-16-17-19-20-21-22-23-24;2026-09-22;cadastro_manual';
  const planos = core.projLerCsvAgentes(csv);
  assert.equal(planos.length, 2);
  assert.equal(planos[0].planoId, '1');
  assert.equal(planos[0].qtd, 20);
  assert.equal(planos[0].concursoInicio, 3752);
  assert.equal(planos[0].nConcursos, 24);
  assert.equal(planos[0].tipo, 'bolao_fixo');
  assert.deepEqual(core.projLerCartoes(planos[0].texto, 20).cartoes, CARTOES_AGO);
  // o plano de 16 dezenas é recusado pela validação de 15 dezenas
  assert.match(core.projLerCartoes(planos[1].texto, 1).erros[0], /tem 16 dezenas/);
});

test('proposta de calendário de fevereiro/2027: segunda a sábado, sem segunda e terça de Carnaval = 22', () => {
  const lista = core.projProporConcursos(3894, '2027-02-01', '2027-02-28', [1, 2, 3, 4, 5, 6], ['2027-02-08', '2027-02-09']);
  assert.equal(lista.length, 22);
  assert.equal(lista[0].numero, 3894);
  assert.equal(lista[0].data, '2027-02-01');
  assert.equal(lista[21].numero, 3915);
  assert.ok(!lista.some(c => c.data === '2027-02-08' || c.data === '2027-02-09' || c.data === '2027-02-07'));
});

test('horário do sorteio: 20h de Brasília', () => {
  assert.equal(new Date(core.projMomentoSorteio('2027-02-01')).toISOString(), '2027-02-01T23:00:00.000Z');
  assert.equal(new Date(core.projMomentoSorteio('01/02/2027')).toISOString(), '2027-02-01T23:00:00.000Z');
  assert.ok(Number.isNaN(core.projMomentoSorteio('fev')));
});

test('documento público: sem cotas nem valores antes do encerramento; prêmio por cota só depois', () => {
  const p = projetoAgosto();
  const aps = apuracoesDaCaixa(NUMEROS_AGO);
  const pub = core.projMontarPublico(p, CARTOES_FIXOS, aps, Date.parse('2026-08-31T12:00:00Z'));
  const texto = JSON.stringify(pub).toLowerCase();
  for (const proibido of ['cotas', 'porcota', 'valorcota', 'arrecad', 'custo', 'sobra', 'taxa', 'preco']) {
    assert.ok(!texto.includes(proibido), `não pode ter "${proibido}"`);
  }
  assert.equal(pub.cartoes.length, 20);
  assert.equal(pub.totais.apurados, 24);
  const fim = core.projMontarPublico({ ...p, encerrado: true }, CARTOES_FIXOS, aps);
  assert.equal(fim.cotas, 44);
  assert.equal(fim.premioPorCota, Math.floor(fim.totais.premioTotal / 44 * 100) / 100);
});

test('modo novos por concurso: cada concurso usa os próprios cartões', () => {
  const p = projetoAgosto({ modo: 'concurso' });
  const porConcurso = { [NUMEROS_AGO[0]]: { cartoes: CARTOES_AGO.slice(0, 2) }, [NUMEROS_AGO[1]]: { cartoes: CARTOES_AGO.slice(2, 5) } };
  const ap = core.projApurar(p, porConcurso, apuracoesDaCaixa(NUMEROS_AGO.slice(0, 2)));
  assert.equal(ap.concursos[0].cartoes, 2);
  assert.equal(ap.concursos[1].cartoes, 3);
  assert.equal(ap.cartoesConferidos, 5);
  const pub = core.projMontarPublico(p, porConcurso, {});
  assert.equal(Object.keys(pub.cartoesPorConcurso).length, 2);
});

test('resumo do WhatsApp: sem travessão, com dezenas, faixas e acumulado', () => {
  const p = projetoAgosto();
  const ap = core.projApurar(p, CARTOES_FIXOS, apuracoesDaCaixa(NUMEROS_AGO));
  const txt = core.projResumoWhatsApp(p, ap, 3752, 'https://boloesselecionados.github.io/projeto.html?p=x');
  assert.ok(!/[—–]/.test(txt));
  assert.match(txt, /Concurso 3752 \(03\/08\/2026\)/);
  assert.match(txt, /Dezenas: 02 03 06/);
  assert.match(txt, /20 cartões conferidos/);
  assert.match(txt, /24 de 24 concursos apurados/);
  assert.equal(core.projResumoWhatsApp(p, ap, 9999), '');
});

test('endereço curto do projeto', () => {
  assert.equal(core.projSlug('Projeto Lotofácil Fevereiro'), 'projeto-lotofacil-fevereiro');
  assert.equal(core.projSlug('  !!! '), 'projeto');
});
