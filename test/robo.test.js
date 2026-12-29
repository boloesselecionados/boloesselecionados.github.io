// Robô dos projetos (robo/conferir-projetos.js): lógica sem rede, com os
// dados reais de agosto de 2026 (cartões do Agentes Evolutivos e
// resultados oficiais da Caixa, concursos 3752 a 3775).
const test = require('node:test');
const assert = require('node:assert');
const core = require('../projeto-core.js');
const robo = require('../robo/conferir-projetos.js');
const fx = require('./fixtures/projeto_lotofacil_agosto2026.json');

const NUMS = Object.keys(fx.caixa).map(Number).sort((a, b) => a - b);
const cartoes = { fixos: { cartoes: fx.cartoes.map(core.projCartaoTexto), publicadoEm: '2026-08-01T15:00:00.000Z' } };
const res = n => robo.normalizarCaixa(fx.caixa[String(n)]);
function projetoNovo() {
    return { nome: 'Agosto', slug: 'agosto', modo: 'fixo', qtdCartoes: 20, cotas: 10, encerrado: false,
        concursos: NUMS.map(n => ({ numero: n, data: '', cancelado: false, prevista: true })), apuracoes: {} };
}
function rodar(projeto, ate, proximaData = '2026-09-01') {
    const alvo = robo.concursosParaBuscar(projeto, cartoes, ate);
    const obtidos = {};
    alvo.forEach(n => { obtidos[n] = res(n); });
    return { alvo, ...robo.aplicar(projeto, cartoes, obtidos, { numero: ate, proximaData }, '2026-09-01T02:00:00.000Z') };
}

test('robô: primeira rodada apura só o que já foi sorteado e prevê as próximas datas', () => {
    const r = rodar(projetoNovo(), 3760, '2026-08-13');
    assert.deepStrictEqual(r.alvo, NUMS.filter(n => n <= 3760));
    assert.strictEqual(r.apuracao.apurados, 9);
    assert.strictEqual(r.projeto.encerrado, false);
    const c61 = r.projeto.concursos.find(c => c.numero === 3761);
    assert.strictEqual(c61.data, '2026-08-13');
    assert.ok(!c61.prevista, 'o próximo concurso tem a data oficial');
    const c62 = r.projeto.concursos.find(c => c.numero === 3762);
    assert.strictEqual(c62.prevista, true);
    assert.strictEqual(c62.data, '2026-08-14');   // a data real da Caixa também foi 14/08
    const c52 = r.projeto.concursos.find(c => c.numero === 3752);
    assert.strictEqual(c52.data, '2026-08-03');
    assert.ok(!c52.prevista);
});

test('robô: rodada final encerra sozinho e bate com a conferência do Agentes (R$ 448,00)', () => {
    const p1 = rodar(projetoNovo(), 3760).projeto;
    const r = rodar(p1, 3775);
    assert.deepStrictEqual(r.alvo, NUMS.filter(n => n > 3760));
    assert.strictEqual(r.apuracao.apurados, 24);
    assert.strictEqual(r.apuracao.premioTotal, 448);
    assert.strictEqual(r.apuracao.premiados, 52);
    assert.strictEqual(r.projeto.encerrado, true);
    assert.strictEqual(r.publico.encerrado, true);
    assert.strictEqual(r.publico.premioPorCota, 44.8);
});

test('robô: rodar de novo sem resultado novo não muda nada nem duplica prêmio', () => {
    const p = rodar(rodar(projetoNovo(), 3760).projeto, 3775).projeto;
    const r = rodar({ ...p, encerrado: false }, 3775);
    assert.deepStrictEqual(r.alvo, []);
    assert.strictEqual(r.apuracao.premioTotal, 448);
});

test('robô: faixa premiada sem valor é buscada de novo na rodada seguinte', () => {
    const p = projetoNovo();
    const semValor = res(3754);
    semValor.rateio = Object.fromEntries(Object.entries(semValor.rateio).map(([k, v]) => [k, { ...v, valor: 0 }]));
    const r1 = robo.aplicar(p, cartoes, { 3754: semValor }, { numero: 3754, proximaData: '2026-08-06' }, '2026-08-05T23:30:00.000Z');
    assert.strictEqual(r1.apuracao.semValor.length, 1);
    assert.ok(robo.concursosParaBuscar(r1.projeto, cartoes, 3754).includes(3754));
    assert.strictEqual(r1.projeto.encerrado, false);
});

test('robô: concurso ainda não sorteado não é buscado', () => {
    assert.deepStrictEqual(robo.concursosParaBuscar(projetoNovo(), cartoes, 3751), []);
});

test('robô: documento público não leva dado financeiro antes do encerramento', () => {
    const r = rodar(projetoNovo(), 3760);
    const txt = JSON.stringify(r.publico);
    assert.ok(!/cota|arrecad|custo|sobra|taxa/i.test(txt));
});

test('robô: conversão para o formato do Firestore e de volta', () => {
    const o = { a: 1, b: 7.5, c: 'x', d: [1, 2], e: { '15': { valor: 7, ganhadores: 3 } }, f: true, g: null };
    assert.deepStrictEqual(robo.camposDe(robo.paraFs(o).mapValue.fields), o);
});

test('robô: lê a fonte alternativa no mesmo formato da Caixa', () => {
    const d = robo.normalizarAlternativa({ concurso: 3863, data: '24/12/2026', dezenas: ['01', '02', '05', '06', '07', '08', '09', '10', '11', '12', '13', '19', '21', '23', '24'],
        premiacoes: [{ descricao: '15 acertos', faixa: 1, ganhadores: 1, valorPremio: 1283139.21 }, { descricao: '11 acertos', faixa: 5, ganhadores: 397781, valorPremio: 7 }],
        proximoConcurso: 3864, dataProximoConcurso: '27/12/2026' });
    assert.strictEqual(d.numero, 3863);
    assert.strictEqual(d.data, '2026-12-24');
    assert.strictEqual(d.rateio[11].valor, 7);
    assert.strictEqual(d.proximaData, '2026-12-27');
});

test('calendário: projAjustarDatas pula domingo e não mexe nos já sorteados', () => {
    const lista = [3864, 3865, 3866, 3867].map(n => ({ numero: n, data: 'x' }));
    const r = core.projAjustarDatas(lista, 3864, '2026-12-26');   // sábado
    assert.strictEqual(r[0].data, 'x');
    assert.strictEqual(r[1].data, '2026-12-26');
    assert.strictEqual(r[2].data, '2026-12-28');   // pula o domingo 27
    assert.strictEqual(r[2].prevista, true);
});
