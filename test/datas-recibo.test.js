'use strict';

// v145: data/hora da aposta e da compra do recibo da Caixa, gravadas no
// cartão, e a lista de cartões premiados (pra resgatar sem misturar bolões).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadBrowserScript } = require('./helpers/loadBrowserScript');

const admin = loadBrowserScript('admin.js');
const plano = (v) => JSON.parse(JSON.stringify(v));

const RECIBO = `Dados da Aposta
ESTE RECIBO PARTICIPA COM 01 COTA DO TOTAL DE 90 COTAS
Validade do prêmio: 90 dias
Loterias
Comprovante de Aposta Bolão Mega-Sena
Data da aposta: 08/09/2026 Subcanal da compra: IOS
Hora da aposta: 21:46:47 Data da compra: 10/09/2026
Valor total da
aposta: R$ 37,80 Hora da compra: 19:43:32
Modalidade: Mega-Sena Terminal aposta: 23812
Código E. Lotérico: 21.019334-4
Cota: 54/90 Concurso: 3056
Seus Números:
Jogo 1
01 | 02 | 03 | 04 | 05 | 06 | 07 | 08 | 09 | 10
Jogo 2
11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20`;

test('parser lê data/hora da aposta e da compra', () => {
  const r = admin.parsearComprovanteCaixa(RECIBO, { loteriaEsperada: 'mega', concursoEsperado: '3056' });
  assert.equal(r.dataAposta, '08/09/2026');
  assert.equal(r.horaAposta, '21:46:47');
  assert.equal(r.dataCompra, '10/09/2026');
  assert.equal(r.horaCompra, '19:43:32');
  assert.deepEqual(plano(admin.dadosReciboCartao(r)), {
    dataAposta: '08/09/2026', horaAposta: '21:46:47', dataCompra: '10/09/2026', horaCompra: '19:43:32',
    loterica: '21.019334-4', cota: '54/90'
  });
});

test('recibo sem datas não grava nada', () => {
  assert.equal(admin.dadosReciboCartao({ loterica: '1' }), null);
});

test('chave de data ordena por compra (e cai na aposta)', () => {
  const k = admin._chaveDataRecibo;
  assert.equal(k({ dataCompra: '10/09/2026', horaCompra: '19:43:32' }), '20260910 194332');
  assert.equal(k({ dataAposta: '08/09/2026', horaAposta: '21:46' }), '20260908 214600');
  assert.ok(k({ dataCompra: '01/12/2026' }) > k({ dataCompra: '30/11/2026', horaCompra: '23:59:59' }));
  assert.equal(k(null), '');
});

test('data à mão: aceita dd/mm/aaaa [hh:mm[:ss]] e recusa data inválida', () => {
  const n = admin.normalizarDataHoraRecibo;
  assert.deepEqual(plano(n('5/1/2027 9:07')), { data: '05/01/2027', hora: '09:07:00' });
  assert.deepEqual(plano(n('31/12/2026')), { data: '31/12/2026', hora: null });
  assert.equal(n('31/02/2026'), null);
  assert.equal(n('10/10/2026 25:00'), null);
  assert.equal(n('ontem'), null);
});

test('consolidado lista só cartões premiados, por bolão e data da compra', () => {
  const res = { numeros: [2, 14, 18, 31, 35, 40] };
  const rec = (d, h) => ({ dataCompra: d, horaCompra: h, dataAposta: d, horaAposta: h, loterica: '21.0001-1' });
  const cartoes = [
    { id: 'a', tipo: 'mega', concurso: '3077', bolao: 'B1', tipoParticipacao: 'cota', numeros: [2, 14, 18, 31, 50, 51, 52, 53], recibo: rec('12/12/2026', '10:00:00') },
    { id: 'b', tipo: 'mega', concurso: '3077', bolao: 'B1', tipoParticipacao: 'cota', numeros: [2, 14, 18, 31, 50, 51], recibo: rec('11/12/2026', '09:00:00') },
    { id: 'c', tipo: 'mega', concurso: '3077', bolao: 'B1', tipoParticipacao: 'cota', numeros: [2, 14, 50, 51, 52, 53] },
    { id: 'd', tipo: 'mega', concurso: '3077', bolao: 'B2', tipoParticipacao: 'cota', numeros: [2, 14, 18, 31, 35, 60] },
    { id: 'e', tipo: 'mega', concurso: '3077', bolao: 'B1', tipoParticipacao: 'cota', numeros: [2, 14, 18, 50, 52, 53] },
  ];
  const r = plano(admin.consolidarConcurso('mega', cartoes, res, null, [], '3077'));
  // c tem 2 acertos (não paga); B2 tem quina → vem primeiro; sem data (e) vai pro fim do bolão
  assert.deepEqual(r.premiados.map(p => p.cartao.id), ['d', 'b', 'a']);
  const cartoes2 = cartoes.concat([{ id: 'f', tipo: 'mega', concurso: '3077', bolao: 'B1', tipoParticipacao: 'cota', numeros: [2, 14, 18, 31, 52, 53] }]);
  const r2 = plano(admin.consolidarConcurso('mega', cartoes2, res, null, [], '3077'));
  assert.deepEqual(r2.premiados.map(p => p.cartao.id), ['d', 'b', 'a', 'f']);
  assert.equal(r.premiados[0].premios[0].rotulo, 'Quina');
  const a = r.premiados.find(p => p.cartao.id === 'a');
  assert.deepEqual(a.premios.map(x => [x.rotulo, x.qtd]), [['Quadra', 6]]);  // C(4,4)·C(4,2)
  assert.equal(a.loterica, '21.0001-1');
});

test('v148: sem recibo, vale a data da importação; sem nenhuma, nada', () => {
  const imp = admin.dataImportacaoCartao({ dataCadastro: new Date(2026, 10, 7, 14, 5).toISOString() });
  assert.deepEqual(plano(imp), { data: '07/11/2026', hora: '14:05' });
  assert.equal(admin.dataImportacaoCartao({}), null);
  assert.equal(admin.linhaReciboHtml(null, {}), '');
  assert.match(admin.linhaReciboHtml(null, { dataCadastro: new Date(2026, 10, 7, 14, 5).toISOString() }), /Importado em <strong>07\/11\/2026<\/strong> às <strong>14:05/);
  assert.equal(admin._chaveDataCartao({ dataCadastro: new Date(2026, 10, 7, 14, 5).toISOString() }), '20261107 140500');
  assert.equal(admin._chaveDataCartao({ recibo: { dataCompra: '01/11/2026', horaCompra: '09:00:00' }, dataCadastro: new Date(2026, 10, 7).toISOString() }), '20261101 090000');
});

test('v149: premiado traz a nossa parte (cota = prêmio × nossas ÷ total; exclusivo = tudo)', () => {
  const res = { numeros: [2, 14, 18, 31, 35, 40] };
  const rateio = [{ faixa: 1, descricao: '6 acertos', valor: 0 }, { faixa: 2, descricao: '5 acertos', valor: 0 }, { faixa: 3, descricao: '4 acertos', valor: 1000 }];
  const cartoes = [
    { id: 'x', tipo: 'mega', concurso: '9', bolao: 'B', tipoParticipacao: 'cota', numeros: [2, 14, 18, 31, 50, 51] },
    { id: 'y', tipo: 'mega', concurso: '9', bolao: 'B', tipoParticipacao: 'exclusivo', numeros: [2, 14, 18, 31, 52, 53] },
    { id: 'z', tipo: 'mega', concurso: '9', bolao: 'B', tipoParticipacao: 'cota', numeros: [2, 14, 18, 31, 54, 55] },
  ];
  const chave = admin._chaveCartaoGerencial(cartoes[0]);
  const grupos = [{ loteria: 'mega', concurso: '9', cotasTotal: 10, recibos: { r1: 2, r2: 1 }, chaves: [chave] }];
  const r = plano(admin.consolidarConcurso('mega', cartoes, res, rateio, grupos, '9'));
  const p = id => r.premiados.find(q => q.cartao.id === id);
  assert.equal(p('x').bruto, 1000);
  assert.equal(p('x').nossa, 300);
  assert.deepEqual(p('x').cotas, { nossas: 3, total: 10 });
  assert.equal(p('y').nossa, 1000);
  assert.equal(p('z').nossa, null);  // cota sem recibo registrado: não inventa
  assert.match(admin._nossaParteHtml(p('x')), /NOSSA PARTE · 3 de 10 cotas.*R\$\s?300,00.*prêmio do cartão R\$\s?1\.?000,00/s);
  assert.match(admin._nossaParteHtml(p('z')), /faltam as cotas do recibo/);
});

test('v152: nossa parte do concurso soma só cartões com cotas', () => {
    const ctx = loadBrowserScript('admin.js');
    const r = { premiados: [{ nossa: 10.105 }, { nossa: 5 }, { nossa: null }] };
    const x = ctx.nossaParteConcurso(r);
    assert.strictEqual(x.soma, 15.11);
    assert.strictEqual(x.faltam, 1);
    assert.strictEqual(x.cartoes, 3);
    assert.strictEqual(ctx.nossaParteConcurso({}).soma, 0);
});
