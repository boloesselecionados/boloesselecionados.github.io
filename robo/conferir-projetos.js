// ============================================================
// Robô dos Projetos de Lotofácil (roda no GitHub Actions, sozinho,
// toda noite depois do sorteio; ver .github/workflows/conferir-projetos.yml).
//
// Para cada projeto em andamento: busca na Caixa os concursos que já
// foram sorteados e ainda não estão apurados (ou cuja faixa premiada
// ainda estava sem valor), acerta as datas dos próximos, encerra o
// projeto depois do último concurso e regrava a página pública.
// Tudo é recalculado do zero (projeto-core.js): rodar duas vezes não
// duplica nada.
//
// Credencial: FIREBASE_REFRESH_TOKEN (segredo do repositório, nunca no
// código). Sem dependências externas: Node 20 (fetch nativo).
// ============================================================

const core = require('../projeto-core.js');

const API_KEY = 'AIzaSyC5qrS22TILW6GYcg-HAgQa44J-QEgNG3Q';   // chave pública do site (firebase-config.js)
const BASE = 'https://firestore.googleapis.com/v1/projects/mega-sena-sistema/databases/(default)/documents';
const CABECALHOS_CAIXA = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
    'Accept': 'application/json, text/plain, */*',
    'Referer': 'https://loterias.caixa.gov.br/',
    'Origin': 'https://loterias.caixa.gov.br'
};

// ---------------- conversão Firestore <-> JS ----------------
function paraFs(v) {
    if (v === null || v === undefined) return { nullValue: null };
    if (v instanceof Date) return { timestampValue: v.toISOString() };
    if (typeof v === 'boolean') return { booleanValue: v };
    if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
    if (typeof v === 'string') return { stringValue: v };
    if (Array.isArray(v)) return { arrayValue: { values: v.map(paraFs) } };
    const fields = {};
    for (const [k, x] of Object.entries(v)) if (x !== undefined) fields[k] = paraFs(x);
    return { mapValue: { fields } };
}
function deFs(v) {
    if (!v) return null;
    if ('nullValue' in v) return null;
    if ('booleanValue' in v) return v.booleanValue;
    if ('integerValue' in v) return Number(v.integerValue);
    if ('doubleValue' in v) return Number(v.doubleValue);
    if ('stringValue' in v) return v.stringValue;
    if ('timestampValue' in v) return v.timestampValue;
    if ('arrayValue' in v) return (v.arrayValue.values || []).map(deFs);
    if ('mapValue' in v) return camposDe(v.mapValue.fields);
    return null;
}
function camposDe(fields) {
    const o = {};
    for (const [k, x] of Object.entries(fields || {})) o[k] = deFs(x);
    return o;
}

// ---------------- resultado da Caixa (ou fonte alternativa) ----------------
// Formato único: { numero, data (AAAA-MM-DD), numeros, rateio, proximoNumero, proximaData, fonte }
function normalizarCaixa(d) {
    if (!d || !Array.isArray(d.listaDezenas) || d.listaDezenas.length !== 15) return null;
    return {
        numero: Number(d.numero), data: core.projDataISO(d.dataApuracao),
        numeros: d.listaDezenas.map(Number).sort((a, b) => a - b),
        rateio: core.projRateioDaCaixa(d.listaRateioPremio),
        proximoNumero: Number(d.numeroConcursoProximo) || Number(d.numero) + 1,
        proximaData: core.projDataISO(d.dataProximoConcurso), fonte: 'caixa'
    };
}
function normalizarAlternativa(d) {
    if (!d || !Array.isArray(d.dezenas) || d.dezenas.length !== 15) return null;
    const lista = (d.premiacoes || []).map(p => ({ descricaoFaixa: p.descricao, faixa: p.faixa,
        numeroDeGanhadores: p.ganhadores, valorPremio: p.valorPremio }));
    return {
        numero: Number(d.concurso), data: core.projDataISO(d.data),
        numeros: d.dezenas.map(Number).sort((a, b) => a - b),
        rateio: core.projRateioDaCaixa(lista),
        proximoNumero: Number(d.proximoConcurso) || Number(d.concurso) + 1,
        proximaData: core.projDataISO(d.dataProximoConcurso), fonte: 'caixa (espelho)'
    };
}
async function buscarJson(url, cabecalhos) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 20000);
    try {
        const r = await fetch(url, { headers: cabecalhos || {}, signal: ctrl.signal });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return await r.json();
    } finally { clearTimeout(t); }
}
// numero = null -> último concurso
async function resultado(numero) {
    const erros = [];
    try {
        const d = normalizarCaixa(await buscarJson(`https://servicebus2.caixa.gov.br/portaldeloterias/api/lotofacil${numero ? '/' + numero : ''}`, CABECALHOS_CAIXA));
        if (d && (!numero || d.numero === numero)) return d;
        erros.push('Caixa: resposta sem o concurso');
    } catch (e) { erros.push('Caixa: ' + e.message); }
    try {
        const d = normalizarAlternativa(await buscarJson(`https://loteriascaixa-api.herokuapp.com/api/lotofacil/${numero || 'latest'}`));
        if (d && (!numero || d.numero === numero)) return d;
        erros.push('espelho: resposta sem o concurso');
    } catch (e) { erros.push('espelho: ' + e.message); }
    const err = new Error(erros.join(' | '));
    err.semResultado = true;
    throw err;
}

// ---------------- lógica (sem rede; testada em test/robo.test.js) ----------------
// Quais concursos precisam ser buscados agora.
function concursosParaBuscar(projeto, cartoesPorChave, ultimoNumero) {
    const ap = core.projApurar(projeto, cartoesPorChave, projeto.apuracoes || {});
    const comValorFaltando = new Set(ap.semValor.map(s => s.numero));
    return ap.concursos
        .filter(l => l.status !== 'cancelado' && l.numero <= ultimoNumero && (l.status === 'aguardando' || comValorFaltando.has(l.numero)))
        .map(l => l.numero);
}

// Aplica os resultados obtidos e devolve o projeto atualizado + o
// documento público. resultados: { numero: normalizado }.
function aplicar(projeto, cartoesPorChave, resultados, ultimo, agoraISO) {
    const apuracoes = { ...(projeto.apuracoes || {}) };
    for (const r of Object.values(resultados)) {
        apuracoes[String(r.numero)] = { numeros: r.numeros, rateio: r.rateio, dataSorteio: r.data, fonte: r.fonte, conferidoEm: agoraISO };
    }
    // data oficial nos já sorteados; data do próximo e previsões nos demais
    let concursos = (projeto.concursos || []).map(c => {
        const a = apuracoes[String(c.numero)];
        if (a && a.dataSorteio) { const n = { ...c, data: a.dataSorteio }; delete n.prevista; return n; }
        return { ...c };
    });
    if (ultimo && ultimo.proximaData) concursos = core.projAjustarDatas(concursos, ultimo.numero, ultimo.proximaData);
    const novo = { ...projeto, apuracoes, concursos };
    const ap = core.projApurar(novo, cartoesPorChave, apuracoes);
    const terminou = ap.previstos > 0 && ap.apurados === ap.previstos && !ap.semValor.length;
    if (terminou && !projeto.encerrado) { novo.encerrado = true; novo.encerradoEm = agoraISO; novo.encerradoPor = 'robô'; }
    const publico = core.projMontarPublico(novo, cartoesPorChave, apuracoes, Date.parse(agoraISO));
    return { projeto: novo, publico, apuracao: ap };
}

// ---------------- Firestore ----------------
async function idToken() {
    const rt = process.env.FIREBASE_REFRESH_TOKEN;
    if (!rt) throw new Error('Falta o segredo FIREBASE_REFRESH_TOKEN.');
    const r = await fetch(`https://securetoken.googleapis.com/v1/token?key=${API_KEY}`, {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: rt })
    });
    const d = await r.json();
    if (!r.ok) throw new Error('Login no Firebase falhou: ' + ((d.error && d.error.message) || r.status));
    return d.id_token;
}
async function fs(token, metodo, caminho, corpo) {
    const r = await fetch(`${BASE}/${caminho}`, {
        method: metodo, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: corpo ? JSON.stringify(corpo) : undefined
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${metodo} ${caminho}: ${(d.error && d.error.message) || r.status}`);
    return d;
}
async function listar(token, caminho) {
    const docs = [];
    let pagina = '';
    do {
        const d = await fs(token, 'GET', `${caminho}?pageSize=100${pagina ? '&pageToken=' + pagina : ''}`);
        (d.documents || []).forEach(x => docs.push({ id: x.name.split('/').pop(), dados: camposDe(x.fields) }));
        pagina = d.nextPageToken || '';
    } while (pagina);
    return docs;
}
async function gravarCampos(token, caminho, dados) {
    const mask = Object.keys(dados).map(k => 'updateMask.fieldPaths=' + encodeURIComponent(k)).join('&');
    const fields = paraFs(dados).mapValue.fields;
    return fs(token, 'PATCH', `${caminho}?${mask}`, { fields });
}
async function gravarDoc(token, caminho, dados) {
    return fs(token, 'PATCH', caminho, { fields: paraFs(dados).mapValue.fields });
}

// ---------------- execução ----------------
async function principal() {
    const agoraISO = new Date().toISOString();
    if (!process.env.FIREBASE_REFRESH_TOKEN) { console.log('Robô ainda sem credencial (segredo FIREBASE_REFRESH_TOKEN): nada a fazer.'); return; }
    const token = await idToken();
    const projetos = (await listar(token, 'projetos')).filter(p => !p.dados.encerrado && p.dados.slug);
    if (!projetos.length) { console.log('Nenhum projeto em andamento.'); return; }
    const ultimo = await resultado(null);
    console.log(`Último concurso na Caixa: ${ultimo.numero} (${ultimo.data}); próximo em ${ultimo.proximaData || '?'}.`);
    const cache = { [ultimo.numero]: ultimo };
    for (const { id, dados } of projetos) {
        try {
            const cartoesPorChave = {};
            (await listar(token, `projetos/${id}/cartoes`)).forEach(c => { cartoesPorChave[c.id] = c.dados; });
            const alvo = concursosParaBuscar(dados, cartoesPorChave, ultimo.numero);
            const obtidos = {}, falhas = [];
            for (const n of alvo) {
                try { obtidos[n] = cache[n] || (cache[n] = await resultado(n)); }
                catch (e) { falhas.push(`${n} (${e.message})`); }
            }
            const { projeto, publico, apuracao } = aplicar(dados, cartoesPorChave, obtidos, ultimo, agoraISO);
            const msg = `${apuracao.apurados} de ${apuracao.previstos} concursos apurados`
                + (Object.keys(obtidos).length ? `; novos: ${Object.keys(obtidos).join(', ')}` : '; nada novo')
                + (falhas.length ? `; sem resposta: ${falhas.join(', ')}` : '')
                + (projeto.encerrado && !dados.encerrado ? '; projeto encerrado' : '');
            const campos = { apuracoes: projeto.apuracoes, concursos: projeto.concursos,
                robo: { ultimaExecucao: agoraISO, mensagem: msg, ok: !falhas.length } };
            if (projeto.encerrado && !dados.encerrado) Object.assign(campos, { encerrado: true, encerradoEm: projeto.encerradoEm, encerradoPor: projeto.encerradoPor });
            await gravarCampos(token, `projetos/${id}`, campos);
            await gravarDoc(token, `projetos_publico/${dados.slug}`, publico);
            console.log(`${dados.nome}: ${msg}.`);
        } catch (e) {
            console.error(`${dados.nome}: falhou: ${e.message}`);
            process.exitCode = 1;
            try { await gravarCampos(token, `projetos/${id}`, { robo: { ultimaExecucao: agoraISO, mensagem: 'Falhou: ' + e.message, ok: false } }); } catch (_) { /* nada */ }
        }
    }
}

if (require.main === module) {
    principal().catch(e => { console.error(e.message); process.exitCode = 1; });
}
module.exports = { paraFs, deFs, camposDe, normalizarCaixa, normalizarAlternativa, concursosParaBuscar, aplicar };
