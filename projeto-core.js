// ============================================================
// Projetos de Lotofácil (v160): núcleo de cálculo, sem tela.
// Usado por projetos-admin.js (administração), projeto.js (site
// público) e pelos testes (test/projeto-core.test.js).
//
// Regras do pedido do usuário (26/12/2026):
// - cartões de 15 dezenas distintas, de 01 a 25; 25 por concurso;
//   sem cartão repetido no mesmo concurso;
// - prêmios de 11 a 15 pontos SEMPRE pelo rateio oficial de cada
//   concurso (listaRateioPremio da Caixa) ou pelo valor digitado pelo
//   administrador; nenhum valor de prêmio fixo neste arquivo;
// - recalcular nunca duplica: a apuração de um concurso é sempre
//   refeita do zero a partir dos cartões e do resultado guardado;
// - nada de arrecadação, custo, sobra ou taxa aqui nem no que vai
//   para o site público.
// ============================================================

const PROJ_FAIXAS = [15, 14, 13, 12, 11];
const PROJ_DEZENAS = 15;
const PROJ_UNIVERSO = 25;
const PROJ_HORA_SORTEIO = '20:00';   // sorteios da Lotofácil: 20h, horário de Brasília

function projPad(n) { return String(n).padStart(2, '0'); }

// "01-02-...-25" <-> [1, 2, ..., 25]. O Firestore não guarda lista dentro
// de lista; por isso cada cartão é gravado como texto.
function projCartaoTexto(nums) { return [...nums].sort((a, b) => a - b).map(projPad).join('-'); }
function projCartaoNumeros(txt) { return String(txt || '').split(/\D+/).filter(Boolean).map(Number); }

// Valida um cartão já convertido em números. Devolve '' se está certo
// ou a explicação do problema.
function projProblemaCartao(nums) {
    if (nums.length !== PROJ_DEZENAS) return `tem ${nums.length} ${nums.length === 1 ? 'dezena' : 'dezenas'}; precisa ter ${PROJ_DEZENAS}`;
    const fora = nums.filter(n => !Number.isInteger(n) || n < 1 || n > PROJ_UNIVERSO);
    if (fora.length) return `dezena fora de 01 a 25: ${fora.join(', ')}`;
    const rep = nums.filter((n, i) => nums.indexOf(n) !== i);
    if (rep.length) return `dezena repetida: ${[...new Set(rep)].map(projPad).join(', ')}`;
    return '';
}

// Lê cartões de um texto colado: um cartão por linha, dezenas separadas
// por espaço, vírgula, ponto e vírgula ou hífen. Linhas vazias são
// ignoradas. Valida tudo e devolve { cartoes: ['01-02-...'], erros: [] }.
function projLerCartoes(texto, qtdEsperada = 25) {
    const erros = [];
    const cartoes = [];
    const vistos = new Map();
    String(texto || '').split(/\r?\n/).forEach((linha, i) => {
        const limpa = linha.trim();
        if (!limpa) return;
        const nums = limpa.split(/[^0-9]+/).filter(Boolean).map(Number);
        const prob = projProblemaCartao(nums);
        if (prob) { erros.push(`Linha ${i + 1}: ${prob}.`); return; }
        const txt = projCartaoTexto(nums);
        if (vistos.has(txt)) { erros.push(`Linha ${i + 1}: cartão repetido (igual ao da linha ${vistos.get(txt)}).`); return; }
        vistos.set(txt, i + 1);
        cartoes.push(txt);
    });
    if (qtdEsperada && cartoes.length !== qtdEsperada && !erros.length) {
        erros.push(`Foram lidos ${cartoes.length} ${cartoes.length === 1 ? 'cartão' : 'cartões'}; o projeto pede ${qtdEsperada}.`);
    }
    return { cartoes, erros };
}

// CSV exportado pelo Agentes Evolutivos Lotofácil (csv_backup.py):
// plano_id;plano_nome;concurso_inicio;concurso_fim;n_concursos;cartela_numero;numeros;...
// numeros = "02-04-07-...". Devolve os planos encontrados, cada um com
// suas cartelas em ordem.
function projLerCsvAgentes(texto) {
    const linhas = String(texto || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim());
    if (!linhas.length) return [];
    const cab = linhas[0].split(';').map(s => s.trim().toLowerCase());
    const col = nome => cab.indexOf(nome);
    if (col('numeros') < 0 || col('plano_id') < 0) return [];
    const planos = new Map();
    for (const linha of linhas.slice(1)) {
        const c = linha.split(';');
        const id = (c[col('plano_id')] || '').trim();
        if (!id) continue;
        if (!planos.has(id)) {
            planos.set(id, {
                planoId: id,
                nome: (c[col('plano_nome')] || '').trim(),
                concursoInicio: parseInt(c[col('concurso_inicio')], 10) || null,
                nConcursos: parseInt(c[col('n_concursos')], 10) || null,
                tipo: col('tipo_plano') >= 0 ? (c[col('tipo_plano')] || '').trim() : '',
                linhas: []
            });
        }
        planos.get(id).linhas.push({ ordem: parseInt(c[col('cartela_numero')], 10) || 0, numeros: (c[col('numeros')] || '').trim() });
    }
    return [...planos.values()].map(p => {
        p.linhas.sort((a, b) => a.ordem - b.ordem);
        const texto = p.linhas.map(l => l.numeros).join('\n');
        const { linhas: _l, ...resto } = p;
        return { ...resto, texto, qtd: p.linhas.length };
    });
}

// Data "AAAA-MM-DD" ou "DD/MM/AAAA" -> "AAAA-MM-DD" ('' se inválida).
function projDataISO(s) {
    const t = String(s || '').trim();
    let m = t.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) return t;
    m = t.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
}
function projDataBR(iso) {
    const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}
// Momento do sorteio (20h de Brasília, UTC-3) em milissegundos.
function projMomentoSorteio(dataISO) {
    const d = projDataISO(dataISO);
    return d ? Date.parse(`${d}T${PROJ_HORA_SORTEIO}:00-03:00`) : NaN;
}

// Proposta de calendário: concursos com números seguidos, um por dia,
// nos dias da semana marcados (0 = domingo ... 6 = sábado), pulando as
// datas sem sorteio (ex.: Carnaval). É só uma proposta: o administrador
// edita, e a data oficial da Caixa substitui a proposta ao apurar.
function projProporConcursos(primeiroNumero, inicioISO, fimISO, diasSemana = [1, 2, 3, 4, 5, 6], semSorteio = []) {
    const lista = [];
    const ini = projDataISO(inicioISO), fim = projDataISO(fimISO);
    if (!ini || !fim || !(primeiroNumero > 0)) return lista;
    const pular = new Set(semSorteio.map(projDataISO));
    let n = primeiroNumero;
    for (let t = Date.parse(ini + 'T12:00:00Z'); t <= Date.parse(fim + 'T12:00:00Z'); t += 86400000) {
        const d = new Date(t);
        const iso = d.toISOString().slice(0, 10);
        if (!diasSemana.includes(d.getUTCDay()) || pular.has(iso)) continue;
        lista.push({ numero: n++, data: iso, cancelado: false });
    }
    return lista;
}

// Reacerta as datas dos concursos ainda não sorteados a partir do que a
// Caixa informa (último concurso e data do próximo). O próximo recebe a
// data oficial; os seguintes ganham uma data prevista (segunda a sábado),
// marcada com prevista: true. Concursos já sorteados não mudam aqui: a
// data deles vem da apuração. Devolve uma lista nova.
function projAjustarDatas(concursos, ultimoNumero, proximaDataISO) {
    const prox = projDataISO(proximaDataISO);
    let t = prox ? Date.parse(prox + 'T12:00:00Z') : NaN;
    let esperado = Number(ultimoNumero) + 1;
    return [...(concursos || [])].sort((a, b) => a.numero - b.numero).map(c => {
        if (c.numero <= Number(ultimoNumero) || !Number.isFinite(t)) return { ...c };
        // avança o calendário até o número deste concurso
        while (esperado < c.numero) {
            do { t += 86400000; } while (new Date(t).getUTCDay() === 0);
            esperado++;
        }
        const data = new Date(t).toISOString().slice(0, 10);
        const novo = { ...c, data };
        if (c.numero === Number(ultimoNumero) + 1) delete novo.prevista; else novo.prevista = true;
        return novo;
    });
}

// listaRateioPremio da Caixa -> { 15: {valor, ganhadores}, ..., 11: {...} }.
// Aceita "15 acertos" na descrição ou o número da faixa (1 = 15 pontos).
function projRateioDaCaixa(lista) {
    const out = {};
    for (const f of lista || []) {
        let pts = parseInt(String(f.descricaoFaixa || '').match(/(\d+)\s*acerto/i)?.[1], 10);
        if (!pts && f.faixa) pts = 16 - Number(f.faixa);
        if (!PROJ_FAIXAS.includes(pts)) continue;
        out[pts] = { valor: Number(f.valorPremio) || 0, ganhadores: Number(f.numeroDeGanhadores) || 0 };
    }
    return out;
}

// Confere os cartões de um concurso. rateio: { 15: {valor}, ... }.
// Um cartão de 15 dezenas é 1 aposta: o prêmio é o valor da faixa.
// Faixa premiada sem valor (Caixa ainda não divulgou ou digitação sem
// valor) entra em `semValor` e não soma: nunca se inventa valor.
function projConferirConcurso(cartoes, sorteadas, rateio) {
    const sorteio = new Set((sorteadas || []).map(Number));
    const acertos = (cartoes || []).map(c => projCartaoNumeros(c).filter(n => sorteio.has(n)).length);
    const faixas = { 15: 0, 14: 0, 13: 0, 12: 0, 11: 0 };
    acertos.forEach(a => { if (a >= 11) faixas[a]++; });
    let premio = 0;
    const semValor = [];
    for (const f of PROJ_FAIXAS) {
        if (!faixas[f]) continue;
        const v = rateio && rateio[f] && Number(rateio[f].valor);
        if (v > 0) premio += faixas[f] * v;
        else semValor.push(f);
    }
    return {
        acertos,
        faixas,
        premiados: acertos.filter(a => a >= 11).length,
        maior: acertos.length ? Math.max(...acertos) : 0,
        premio: Math.round(premio * 100) / 100,
        semValor
    };
}

// Cartões válidos para um concurso: modo "fixo" usa o mesmo conjunto o
// mês todo; modo "concurso" usa o conjunto daquele concurso.
function projCartoesDoConcurso(projeto, cartoesPorChave, numero) {
    if (!cartoesPorChave) return [];
    if (projeto.modo === 'concurso') return (cartoesPorChave[String(numero)] || {}).cartoes || [];
    return (cartoesPorChave.fixos || {}).cartoes || [];
}

// Apuração completa do projeto, sempre do zero (recalcular não duplica).
// apuracoes: { "3894": { numeros: [...], rateio: {...}, dataSorteio, fonte } }
function projApurar(projeto, cartoesPorChave, apuracoes) {
    const concursos = [...(projeto.concursos || [])].sort((a, b) => a.numero - b.numero);
    const validos = concursos.filter(c => !c.cancelado);
    const linhas = [];
    let acumulado = 0, cartoesConferidos = 0, premiados = 0, maior = 0;
    const faixas = { 15: 0, 14: 0, 13: 0, 12: 0, 11: 0 };
    const semValor = [];
    for (const c of concursos) {
        const ap = (apuracoes || {})[String(c.numero)];
        const cartoes = projCartoesDoConcurso(projeto, cartoesPorChave, c.numero);
        const base = { numero: c.numero, data: (ap && projDataISO(ap.dataSorteio)) || c.data || '', cartoes: cartoes.length,
            prevista: !ap && !!c.prevista };
        if (c.cancelado) { linhas.push({ ...base, status: 'cancelado' }); continue; }
        if (!ap || !Array.isArray(ap.numeros) || ap.numeros.length !== PROJ_DEZENAS) {
            linhas.push({ ...base, status: 'aguardando' });
            continue;
        }
        const r = projConferirConcurso(cartoes, ap.numeros, ap.rateio);
        acumulado = Math.round((acumulado + r.premio) * 100) / 100;
        cartoesConferidos += cartoes.length;
        premiados += r.premiados;
        maior = Math.max(maior, r.maior);
        PROJ_FAIXAS.forEach(f => { faixas[f] += r.faixas[f]; });
        if (r.semValor.length) semValor.push({ numero: c.numero, faixas: r.semValor });
        linhas.push({ ...base, status: 'apurado', numeros: [...ap.numeros].map(Number).sort((a, b) => a - b),
            fonte: ap.fonte || 'caixa', ...r, acumulado });
    }
    const apurados = linhas.filter(l => l.status === 'apurado');
    const proximo = linhas.find(l => l.status === 'aguardando') || null;
    return {
        previstos: validos.length,
        apurados: apurados.length,
        cartoesConferidos,
        premiados,
        maior,
        faixas,
        premioTotal: acumulado,
        semValor,
        concursos: linhas,
        proximo: proximo ? proximo.numero : null
    };
}

// Documento público (projetos_publico/{slug}): só o que o site mostra.
// NUNCA leva cotas, valor de cota, arrecadação, custo, sobra ou taxa.
// A premiação por cota só aparece depois de o projeto ser encerrado.
function projMontarPublico(projeto, cartoesPorChave, apuracoes, agoraMs = Date.now()) {
    const ap = projApurar(projeto, cartoesPorChave, apuracoes);
    const pub = {
        nome: String(projeto.nome || ''),
        selo: String(projeto.selo || ''),
        loteria: 'lotofacil',
        modo: projeto.modo === 'concurso' ? 'concurso' : 'fixo',
        periodoInicio: projDataISO(projeto.periodoInicio),
        periodoFim: projDataISO(projeto.periodoFim),
        encerrado: !!projeto.encerrado,
        totais: {
            previstos: ap.previstos, apurados: ap.apurados, cartoesConferidos: ap.cartoesConferidos,
            premiados: ap.premiados, maior: ap.maior, premioTotal: ap.premioTotal, faixas: ap.faixas
        },
        proximo: ap.proximo,
        concursos: ap.concursos.map(l => {
            const base = { numero: l.numero, data: l.data, status: l.status };
            if (l.prevista) base.prevista = true;
            if (l.status !== 'apurado') return base;
            return { ...base, numeros: l.numeros, acertos: l.acertos, faixas: l.faixas, premio: l.premio,
                acumulado: l.acumulado, semValor: l.semValor };
        }),
        atualizadoEm: new Date(agoraMs).toISOString()
    };
    // cartões publicados: no modo fixo, um conjunto; no modo por concurso,
    // um conjunto por concurso (só os que já foram cadastrados)
    if (pub.modo === 'fixo') {
        const f = (cartoesPorChave || {}).fixos;
        pub.cartoes = f ? [...f.cartoes] : [];
        pub.publicadoEm = f && f.publicadoEm ? String(f.publicadoEm) : '';
    } else {
        pub.cartoesPorConcurso = {};
        pub.publicadoEmPorConcurso = {};
        Object.entries(cartoesPorChave || {}).forEach(([k, v]) => {
            if (k === 'fixos' || !v) return;
            pub.cartoesPorConcurso[k] = [...v.cartoes];
            if (v.publicadoEm) pub.publicadoEmPorConcurso[k] = String(v.publicadoEm);
        });
    }
    if (pub.encerrado && Number(projeto.cotas) > 0) {
        pub.cotas = Number(projeto.cotas);
        pub.premioPorCota = Math.floor(ap.premioTotal / Number(projeto.cotas) * 100) / 100;
    }
    return pub;
}

function projBRL(v) {
    return (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

// Resumo de um concurso para o WhatsApp (só o administrador gera).
function projResumoWhatsApp(projeto, apuracao, numero, link) {
    const l = (apuracao.concursos || []).find(x => x.numero === Number(numero));
    if (!l || l.status !== 'apurado') return '';
    const faixasTxt = PROJ_FAIXAS.filter(f => l.faixas[f]).map(f => `${l.faixas[f]} × ${f} pontos`).join(', ');
    const linhas = [
        `🎯 *${projeto.nome}*`,
        `Concurso ${l.numero}${l.data ? ` (${projDataBR(l.data)})` : ''}`,
        `Dezenas: ${l.numeros.map(projPad).join(' ')}`,
        '',
        `${l.cartoes} cartões conferidos. Melhor resultado: *${l.maior} pontos*.`,
        faixasTxt ? `Premiados: ${faixasTxt}.` : 'Nenhum cartão premiado neste concurso.',
        l.premio > 0 ? `Prêmio do concurso: *${projBRL(l.premio)}*.` : null,
        l.semValor && l.semValor.length ? 'Algum valor de prêmio ainda não foi divulgado pela Caixa.' : null,
        '',
        `Acumulado do projeto: *${projBRL(apuracao.premioTotal)}* (${apuracao.apurados} de ${apuracao.previstos} concursos apurados).`,
        link ? `Veja todos os cartões: ${link}` : null
    ];
    return linhas.filter(x => x !== null).join('\n').trim();
}

// Nome curto para o endereço público: "Projeto Lotofácil Fevereiro" ->
// "projeto-lotofacil-fevereiro".
function projSlug(nome) {
    return String(nome || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'projeto';
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { projLerCartoes, projLerCsvAgentes, projProporConcursos, projRateioDaCaixa,
        projConferirConcurso, projApurar, projMontarPublico, projResumoWhatsApp, projSlug,
        projMomentoSorteio, projDataISO, projCartaoTexto, projAjustarDatas, projDataBR, projCartaoNumeros, PROJ_FAIXAS };
}
