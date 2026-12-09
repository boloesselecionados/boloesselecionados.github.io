'use strict';

// v140: vitrine do site público (proteção contra cópia em massa) e
// contador de acessos.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { loadBrowserScript } = require('./helpers/loadBrowserScript');
const Codec = require('../vitrine-codec.js');

const plano = (v) => JSON.parse(JSON.stringify(v));
const CODIGO_CODEC = fs.readFileSync(path.join(__dirname, '..', 'vitrine-codec.js'), 'utf8');

const CARTOES = [
  { id: 'zz9', tipo: 'maismilionaria', concurso: '300', numeros: [1, 2, 3, 4, 5, 6], trevos: [1, 2], bolao: 'Amigos', tipoParticipacao: 'cota' },
  { id: 'aa1', tipo: 'maismilionaria', concurso: '300', numeros: [7, 8, 9, 10, 11, 12], trevos: [], bolao: 'Família Ação' },
  { id: 'mm5', tipo: 'maismilionaria', concurso: '300', numeros: [13, 14, 15, 16, 17, 18] },
];

test('pacote: ida e volta guarda os campos, a ordem por id e o que é ausente', () => {
  const p = Codec.codificar('maismilionaria', '300', CARTOES);
  assert.equal(p.n, 3);
  const volta = plano(Codec.decodificar('maismilionaria', '300', p.d));
  assert.deepEqual(volta.map(c => c.numeros[0]), [7, 13, 1]);
  assert.deepEqual(volta[0], { id: 'maismilionaria_300_0', tipo: 'maismilionaria', concurso: '300',
    numeros: [7, 8, 9, 10, 11, 12], bolao: 'Família Ação', trevos: [] });
  assert.deepEqual(volta[1], { id: 'maismilionaria_300_1', tipo: 'maismilionaria', concurso: '300', numeros: [13, 14, 15, 16, 17, 18] });
  assert.equal(volta[2].tipoParticipacao, 'cota');
  assert.deepEqual(volta[2].trevos, [1, 2]);
});

test('pacote: não sai em texto puro e só abre com a chave certa', () => {
  const p = Codec.codificar('mega', '3100', [{ id: 'a', numeros: [11, 22, 33, 44, 55, 60], bolao: 'Virada' }]);
  assert.doesNotMatch(p.d, /Virada|numeros|\[11/);
  assert.doesNotMatch(Buffer.from(p.d, 'base64').toString('latin1'), /Virada|"n":/);
  assert.throws(() => Codec.decodificar('mega', '3101', p.d));
});

test('pacote: hash só muda quando o conteúdo muda', () => {
  const a = Codec.codificar('maismilionaria', '300', CARTOES).h;
  assert.equal(Codec.codificar('maismilionaria', '300', CARTOES.slice().reverse()).h, a);
  const mudado = plano(CARTOES); mudado[0].numeros[5] = 40;
  assert.notEqual(Codec.codificar('maismilionaria', '300', mudado).h, a);
});

test('pacote grande (lotofácil, 3 mil cartões) cabe num documento', () => {
  const lista = Array.from({ length: 3000 }, (_, i) => ({ id: 'c' + String(i).padStart(5, '0'), numeros: Array.from({ length: 15 }, (_, k) => k + 1 + (i % 10)), bolao: 'B' + (i % 7) }));
  const p = Codec.codificar('lotofacil', '3500', lista);
  assert.ok(p.d.length < 900000, p.d.length);
  assert.equal(Codec.decodificar('lotofacil', '3500', p.d).length, 3000);
});

const admin = loadBrowserScript('admin.js');
const DIA = 86400000;
const AGORA = Date.UTC(2026, 11, 9, 15);

test('data do sorteio: formato da Caixa, ISO e reserva pela data da conferência', () => {
  assert.equal(admin.dataDoSorteioConferido({ dataSorteio: '31/12/2025' }), Date.UTC(2025, 11, 31, 12));
  assert.equal(admin.dataDoSorteioConferido({ dataSorteio: '2025-12-31' }), Date.UTC(2025, 11, 31, 12));
  assert.equal(admin.dataDoSorteioConferido({ dataSorteio: null, dataConferencia: '2026-01-02T10:00:00.000Z' }), Date.UTC(2026, 0, 2, 12));
  assert.equal(admin.dataDoSorteioConferido({}), null);
});

test('vitrine: sorteado há mais de 60 dias sai; recente, sem data e por sortear ficam', () => {
  const c = (tipo, concurso) => ({ id: tipo + concurso, tipo, concurso, numeros: [1] });
  const lista = [c('mega', '2900'), c('mega', '2950'), c('mega', '3000'), c('mega', '3050'), c('mega', '3100'), c('quina', '10'), c('quina', '11')];
  const datas = {
    mega_2950: AGORA - 61 * DIA, // conferido e velho: sai
    mega_3000: AGORA - 59 * DIA, // conferido recente: fica
    mega_3050: null,             // conferido sem data legível: fica
    quina_11: AGORA - 5 * DIA,
  };
  const p = admin.planejarVitrine(lista, datas, AGORA);
  // 2900 nunca conferido, mas abaixo de um concurso velho já sorteado: sai
  assert.deepEqual(Object.keys(p).sort(), ['mega_3000', 'mega_3050', 'mega_3100', 'quina_10', 'quina_11']);
  assert.equal(p.mega_3100.cartoes.length, 1);
});

test('acessos: resumo, hora de pico e alerta só com movimento fora do normal', () => {
  const dia = (total, horas = {}) => ({ dia: 'x', total, horas });
  const normal = admin.resumirAcessos([dia(12, { '09': 3, '14': 7 }), dia(10), dia(8), dia(9), dia(11), dia(10), dia(12), dia(9)]);
  assert.equal(normal.hoje, 12);
  assert.equal(normal.ontem, 10);
  assert.equal(normal.semana, 12 + 10 + 8 + 9 + 11 + 10 + 12);
  assert.equal(normal.horaPico, '14');
  assert.equal(normal.pico, false);
  assert.equal(admin.resumirAcessos([dia(80), dia(10), dia(8), dia(9), dia(11), dia(10), dia(12), dia(9)]).pico, true);
  assert.equal(admin.resumirAcessos([dia(20), dia(0)]).pico, false);
});

function site({ vitrine, pacotes = {}, consulta }) {
  const s = loadBrowserScript('script.js');
  vm.runInContext(CODIGO_CODEC, s);
  s.console = { log() {}, warn() {}, error() {} };
  s.leituras = { vitrine: 0, consulta: 0 };
  const q = { where: () => q, get: () => { s.leituras.consulta++; return consulta(); } };
  s.db = {
    collection: (nome) => ({
      where: () => q,
      doc: (id) => ({
        get: async () => {
          assert.equal(nome, 'vitrine_cartoes');
          s.leituras.vitrine++;
          if (pacotes[id] === 'negado') throw Object.assign(new Error('x'), { code: 'permission-denied' });
          return pacotes[id] ? { exists: true, data: () => pacotes[id] } : { exists: false };
        },
      }),
    }),
  };
  if (vitrine !== undefined) vm.runInContext(`_vitrineSite = ${JSON.stringify(vitrine)};`, s);
  return s;
}
const negada = async () => { throw Object.assign(new Error('negado'), { code: 'permission-denied' }); };

test('site: lê o pacote do concurso e não toca na coleção de cartões', async () => {
  const pacote = Codec.codificar('maismilionaria', '300', CARTOES);
  const s = site({ vitrine: { maismilionaria_300: pacote.h }, pacotes: { maismilionaria_300: pacote }, consulta: negada });
  const lista = await s.lerCartoesConcurso('maismilionaria', 300);
  assert.equal(lista.length, 3);
  assert.equal(lista[2].bolao, 'Amigos');
  assert.equal(s.leituras.consulta, 0);
});

test('site: concurso fora da vitrine não lê nada; pacote listado e sumido é erro (não fica guardado)', async () => {
  const s = site({ vitrine: { mega_3100: 'h' }, consulta: negada });
  assert.deepEqual(plano(await s.lerCartoesConcurso('mega', '2900')), []);
  assert.equal(s.leituras.vitrine + s.leituras.consulta, 0);
  await assert.rejects(() => s.lerCartoesConcurso('mega', '3100'));
  await assert.rejects(() => s.lerCartoesConcurso('mega', '3100'));
  assert.equal(s.leituras.vitrine, 2);
});

test('site, transição: sem vitrine no índice usa a consulta antiga; coleção fechada vira lista vazia', async () => {
  const docs = [{ id: 'a', data: () => ({ numeros: [1] }) }];
  const aberta = site({ consulta: async () => ({ empty: false, forEach: f => docs.forEach(f) }) });
  assert.equal((await aberta.lerCartoesConcurso('mega', '1'))[0].id, 'a');
  const fechada = site({ consulta: negada, pacotes: { mega_1: 'negado' } });
  assert.deepEqual(plano(await fechada.lerCartoesConcurso('mega', '1')), []);
});

test('site: lista de concursos e bolões só com o que está na vitrine', () => {
  const s = site({});
  const ultimos = { mega: 3100, quina: 11 };
  const concursos = { mega: [3100, 3000, 2900], quina: [11] };
  const boloes = { mega: { 3100: ['A'], 3000: ['B'], 2900: ['C'] }, quina: { 11: ['D'] } };
  s.filtrarIndicePelaVitrine({ mega_3000: 'h', mega_3100: 'h' }, ultimos, concursos, boloes);
  assert.deepEqual(plano(concursos), { mega: [3100, 3000], quina: [] });
  assert.deepEqual(plano(ultimos), { mega: 3100, quina: null });
  assert.deepEqual(plano(boloes), { mega: { 3100: ['A'], 3000: ['B'] }, quina: {} });
});

test('site: mudança só na vitrine também conta como índice novo', () => {
  const s = site({});
  const a = s.assinaturaIndiceSite({ versao: 1, vitrine: { mega_1: 'x' } });
  assert.equal(s.assinaturaIndiceSite({ versao: 1, vitrine: { mega_1: 'x' } }), a);
  assert.notEqual(s.assinaturaIndiceSite({ versao: 1, vitrine: { mega_1: 'y' } }), a);
  assert.notEqual(s.assinaturaIndiceSite({ versao: 1 }), a);
});

test('site não lê mais a coleção de cartões inteira', () => {
  const codigo = fs.readFileSync(path.join(__dirname, '..', 'script.js'), 'utf8');
  assert.doesNotMatch(codigo, /collection\('cartoes'\)\.get\(\)/);
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(html.indexOf('src="vitrine-codec.js"') > 0 && html.indexOf('src="vitrine-codec.js"') < html.indexOf('src="script.js"'));
});
