// ============================================
// AUTENTICAÇÃO - Firebase Auth (Google)
// ============================================
const ADMIN_EMAIL = 'eltonluisoc@gmail.com';

// ============================================
// VARIÁVEIS GLOBAIS
// ============================================
let cartoes = [];
let resultadosMega = {};
let resultadosLotofacil = {};
let resultadosQuina = {};
let resultadosMaisMilionaria = {};
// Dia de Sorte (v110): cada aposta escolhe 1 "Mês da Sorte" (1-12),
// sorteado à parte das dezenas. Guardado no cartão como `mesSorte`.
const MESES_SORTE = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
    'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
function nomeMesSorte(n) { return MESES_SORTE[(Number(n) || 0) - 1] || ''; }
// "Março", "marco", "MAR", "03", "3" -> 3; qualquer outra coisa -> null.
function parseMesSorte(valor) {
    const t = semAcento(String(valor == null ? '' : valor)).trim().toLowerCase();
    if (!t) return null;
    if (/^\d{1,2}$/.test(t)) { const n = parseInt(t, 10); return n >= 1 && n <= 12 ? n : null; }
    const idx = MESES_SORTE.findIndex(m => semAcento(m).toLowerCase().startsWith(t.slice(0, 3)) && t.length >= 3);
    return idx >= 0 ? idx + 1 : null;
}
function _badgeMesSorte(n, acertou = null) {
    if (!n) return '';
    const bg = acertou === true ? '#10b981' : acertou === false ? '#e2e8f0' : '#fef3c7';
    const fg = acertou === true ? 'white' : acertou === false ? '#334155' : '#704214';
    return `<span class="numero-cartao-badge" style="width:auto;padding:0 10px;border-radius:999px;background:${bg};color:${fg};">📅 ${nomeMesSorte(n)}</span>`;
}
// Lê o <select> de mês (seleção, digitação). Devolve 1-12 ou null.
function _mesSorteDoCampo(id) {
    const el = document.getElementById(id);
    return el ? parseMesSorte(el.value) : null;
}
let loteriaAdmin = 'mega';
let cartoesFiltrados = [];
let boloes = [];
let reservasCarregadas = []; // última lista carregada em carregarReservas() — usada pelo modal de registrar movimento

// Limite (R$) usado tanto pra decidir quem "qualifica" pro alerta de
// saldo baixo (depósito > limite alguma vez) quanto pro próprio
// gatilho (saldo atual < limite) — pedido do usuário (03/11): "quero
// poder ajustar sem mexer em código". Valor padrão até carregar de
// config_geral/alertas (ver verificarAlertasSaldoBaixo).
let limiteAlertaSaldoBaixo = 10;  // v139: padrão 10 (pedido do usuário); o valor salvo em Ajustes manda

// Data de HOJE no fuso local (não UTC), no formato "AAAA-MM-DD" que o
// <input type="date"> espera. Achado real do usuário: perto da meia-noite
// UTC (= ~21h em Brasília, UTC-3), `new Date().toISOString().split('T')[0]`
// já pulava pro dia seguinte em UTC enquanto ainda era "hoje" em Brasília —
// um depósito lançado às 22h58 (01/11, hora local) nascia datado pro dia
// seguinte (02/11) sem o usuário perceber, e o desktop avisava "data no
// futuro" corretamente, mas por uma causa raiz no site, não no lançamento.
function dataLocalISO() {
    const d = new Date();
    const ano = d.getFullYear();
    const mes = String(d.getMonth() + 1).padStart(2, '0');
    const dia = String(d.getDate()).padStart(2, '0');
    return `${ano}-${mes}-${dia}`;
}

// Mesmo slug determinístico que o desktop usa (_make_part_id, em
// bolao_pro_v3.py) pra gerar o ID do documento de uma pessoa em
// reservas_participantes — tem que ficar byte a byte igual aos dois
// lados, senão web e desktop criam IDs diferentes pra "a mesma
// pessoa" e o ledger dela fica dividido em dois sem ninguém perceber.
// NFD + remover marcas diacríticas (acentos) é o equivalente em JS do
// unicodedata.category(c) != "Mn" do Python.
function makePartId(nome, telefone) {
    function norm(s) {
        s = (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '');
        return s.replace(/[^a-zA-Z0-9]/g, '');
    }
    const partes = (nome || '').trim().split(/\s+/).filter(Boolean).map(norm);
    const idNome = partes.length > 1 ? `${partes[0]}_${partes[partes.length - 1]}` : (partes[0] || 'x');
    const tel = (telefone || '').replace(/\D/g, '');
    return tel ? `${idNome}_${tel}` : idNome;
}

// Grava um depósito/saque de reserva de forma atômica e IMEDIATA —
// substitui a fila reservas_movimentos_pendentes. Pedido do usuário:
// "quando eu lançar depósito ou saque pela web, o sistema imediatamente
// atualiza o banco de dados e mostra na web... não quero pendências."
// Uma transação do Firestore garante que o lançamento (ledger), o
// saldo cacheado e o aviso global (meta/reservas_version, que o
// desktop fica de olho em segundo plano) acontecem juntos ou nenhum
// acontece — e serve de idempotência: se a chamada for repetida depois
// de uma falha de rede ambígua, o movId já gravado faz a transação não
// fazer nada de novo (tratado como sucesso, não como erro/duplicata).
// Lança uma exceção se falhar — quem chama só pode dizer "sucesso" depois
// que este await terminar sem erro, nunca antes.
//
// Achado real do usuário (07/11) — 3ª vez que o saldo cacheado divergia
// do ledger de verdade, sempre de um jeito diferente, sem causa 100%
// isolável: `FieldValue.increment(delta)` é frágil por desenho — uma
// vez que algo dá errado (nunca descobrimos exatamente o quê, e talvez
// nunca descubra), o erro fica arrastado pra sempre, porque incrementar
// um valor errado só preserva o erro. Trocado por recálculo absoluto:
// cada lançamento lê o ledger INTEIRO da pessoa (já existia a leitura
// de `pessoaNova`; agora lê sempre) e grava saldoReserva = soma certa,
// não mais um incremento. Isso significa que QUALQUER drift do passado
// se autocorrige sozinho no próximo lançamento dessa pessoa, em vez de
// continuar arrastado — segurança por construção, não por vigilância.
// Transaction.get() do SDK web só aceita DocumentReference: passar uma
// coleção lança "Expected type 'Vd', but it was: a custom Bd object".
// Por isso o ledger é somado ANTES da transação, e o saldo gravado
// continua sendo a soma real, nunca o campo cacheado + delta.
// extraTx (v106): função opcional (tx, movRef) chamada dentro da mesma
// transação, depois das leituras e antes das gravações; pode ler com
// tx.get e devolve uma função que faz as gravações extras. Usada pra
// gravar o saque da reserva e o item da fila de inscrições juntos.
async function registrarMovimentoNoFirestore({ pessoaId, pessoaNova, nome, telefone, chavePix, tipo, valor, data, descricao, loteria, concurso, extraTx }) {
    const personRef = db.collection('reservas_participantes').doc(pessoaId);
    const movRef = personRef.collection('movimentos').doc();
    const valorNum = Number(valor);
    const delta = tipo === 'deposito' ? valorNum : -valorNum;
    const agora = new Date();

    let saldoLedger = 0;
    if (!pessoaNova) {
        const movsSnap = await personRef.collection('movimentos').get({ source: 'server' });
        movsSnap.forEach(d => {
            const m = d.data();
            saldoLedger += m.tipo === 'deposito' ? (m.valor || 0) : -(m.valor || 0);
        });
    }

    // v139: devolve o saldo da pessoa antes e depois deste lançamento (os
    // mesmos valores gravados na transação) para o relatório do lote.
    let resultadoSaldo = null;
    await db.runTransaction(async (tx) => {
        const personSnap = await tx.get(personRef);
        const gravarExtra = extraTx ? await extraTx(tx, movRef) : null;
        let saldoAtual = 0;

        if (pessoaNova) {
            if (personSnap.exists) {
                throw new Error('Já existe uma pessoa com esse nome/telefone — selecione "Pessoa existente" em vez de "Pessoa nova".');
            }
            tx.set(personRef, {
                participanteId: pessoaId, nome, telefone: telefone || '',
                chavePix: chavePix || '', observacoes: '', ativo: true,
                saldoReserva: 0, admin: true,
                dataAtualizacao: agora
            });
        } else {
            saldoAtual = saldoLedger;
        }
        const novoSaldo = saldoAtual + delta;
        resultadoSaldo = { saldoAnterior: saldoAtual, saldoNovo: novoSaldo };

        tx.set(movRef, {
            tipo, valor: valorNum, data, descricao: descricao || '',
            loteria: loteria || '', concurso: concurso || '',
            origem: 'web',
            criadoEm: agora
        });
        tx.update(personRef, {
            saldoReserva: novoSaldo,
            dataAtualizacao: agora,
            // Marca de uma vez pra sempre (nunca desmarca) quem já fez um
            // depósito "relevante" — é o filtro do alerta de saldo baixo
            // (ver verificarAlertasSaldoBaixo): só manda cobrar quem
            // realmente usa o sistema pra valer, não quem só testou com
            // um valor pequeno. Mesmo limite configurável usado no
            // gatilho (config_geral/alertas), pedido do usuário (03/11).
            ...(tipo === 'deposito' && valorNum > limiteAlertaSaldoBaixo ? { qualificaAlertaSaldoBaixo: true } : {})
        });
        if (gravarExtra) gravarExtra();
    });

    // Aviso do contador global fora da transação (08/11) — não precisa
    // ser atômico com o ledger (é só um "algo mudou" pro laço de
    // sincronização do desktop ficar de olho); tirar daqui também
    // elimina FieldValue.increment() de dentro de uma transação.
    try {
        await db.collection('meta').doc('reservas_version').set({
            versao: firebase.firestore.FieldValue.increment(1),
            atualizadoEm: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true });
    } catch (e) {
        console.warn('Lançamento gravado, mas o aviso ao desktop falhou (sem urgência, ele confere sozinho a cada 20s):', e);
    }
    return resultadoSaldo;
}

// Autocorreção do saldo cacheado (saldoReserva) — achado real (02/11):
// esse campo pode divergir do ledger de verdade (3 pessoas reais
// ficaram desatualizadas, resíduo de uma migração que já foi fechada).
// A lista/total confiam nesse campo pra não pagar 1 leitura extra POR
// PESSOA toda vez que a tela abre (isso já bateu num 429 Too Many
// Requests — ver carregarReservas). Em vez de ficar lendo o ledger
// inteiro sempre, a correção acontece de graça aqui: toda vez que
// alguém abre o histórico de uma pessoa (que já lê o ledger completo
// dela mesmo, pra mostrar o extrato), confere se o cache bate com a
// soma de verdade e corrige sozinho se não bater — sem nenhuma leitura
// a mais, só 1 escrita no raríssimo caso de já estar errado.
function autocorrigirSaldoCacheado(doc, saldoReal, qtdMovimentos) {
    const saldoCacheado = doc.data().saldoReserva || 0;
    // Trava de segurança (achado real 03/11): nunca autocorrige pra 0
    // se o histórico lido veio vazio mas o cache já tinha um valor
    // diferente de 0 — isso é mais sinal de leitura incompleta (ver
    // buscarHistoricoDerivado) do que de pessoa realmente zerada, e
    // zerar errado é o pior caso possível aqui. Só corrige quando
    // realmente tem movimentos de verdade sustentando o novo valor.
    if (qtdMovimentos === 0 && Math.abs(saldoCacheado) > 0.01) {
        console.warn('Autocorreção ignorada por segurança:', doc.id,
            '— histórico veio vazio mas cache era', saldoCacheado);
        return;
    }
    if (Math.abs(saldoCacheado - saldoReal) > 0.01) {
        doc.ref.update({ saldoReserva: saldoReal }).catch(err => {
            console.error('Falha ao autocorrigir saldoReserva de', doc.id, err);
        });
    }
}

// Reconstrói o formato "histórico com saldo por item" (igual ao que
// existia antes, gravado por inteiro no documento da pessoa) a partir
// do ledger (reservas_participantes/{id}/movimentos), que agora é a
// única fonte de verdade — nunca mais um array reescrito por inteiro a
// cada sincronização. Soma andando pra frente a partir de zero (o
// primeiro movimento de sempre parte de saldo zero).
async function buscarHistoricoDerivado(pessoaId) {
    // SEM orderBy de propósito — achado real (03/11): o Firestore EXCLUI
    // da resposta, sem erro nenhum, qualquer documento que não tenha o
    // campo usado no orderBy bem definido. Pelo menos 2 pessoas reais
    // (as 2 com mais lançamentos) tiveram o histórico calculado
    // incompleto por causa disso, e a autocorreção (abaixo, chamada por
    // quem usa este histórico) gravou esse total incompleto por cima do
    // certo — um zerou de vez (Cosme). Lendo tudo sem orderBy e
    // ordenando no cliente, COM fallback pra quem não tiver criadoEm,
    // garante que a soma nunca mais fica incompleta, seja qual for a
    // causa de algum documento ficar sem esse campo.
    const snap = await db.collection('reservas_participantes').doc(pessoaId)
        .collection('movimentos').get();
    const docs = snap.docs.slice().sort((a, b) => {
        const ta = a.data().criadoEm && a.data().criadoEm.toMillis ? a.data().criadoEm.toMillis() : 0;
        const tb = b.data().criadoEm && b.data().criadoEm.toMillis ? b.data().criadoEm.toMillis() : 0;
        return ta - tb;
    });
    let saldo = 0;
    const historico = [];
    docs.forEach(doc => {
        const m = doc.data();
        const valor = m.valor || 0;
        const saldoAnterior = saldo;
        saldo = m.tipo === 'deposito' ? saldo + valor : saldo - valor;
        historico.push({
            data: m.criadoEm && m.criadoEm.toDate ? m.criadoEm.toDate() : new Date(),
            tipo: m.tipo, valor, descricao: m.descricao || '',
            saldoAnterior, saldoNovo: saldo
        });
    });
    return historico;
}


// Otimizador de Cotas (app desktop separado) -- gerações sincronizadas
// só pra VISUALIZAÇÃO (ver comentário na seção #section-otimizador do
// admin.html). otimizadorGeracoes guarda a última leitura do Firestore;
// otimizadorFiltroLoteria é só o filtro da TELA (não refaz a leitura).
let otimizadorGeracoes = [];
let otimizadorFiltroLoteria = 'Todas';
// (data) : guarda a função de cancelar o listener ao vivo do Firestore
// (ver carregarOtimizadorCotas) -- evita acumular listeners duplicados se
// a função for chamada mais de uma vez (ex.: botão "Atualizar").
let _otimizadorCotasUnsub = null;

// ============================================
// VARIÁVEIS DO CADASTRO EM LOTE
// ============================================
let cartoesLote = [];
let cartaoAtualIndex = 0;
const MAX_NUMEROS_LOTOFACIL = 15;
const TOTAL_NUMEROS = 25;

// ============================================
// VARIÁVEIS DO MODO SELEÇÃO INDIVIDUAL
// ============================================
let modoSelecaoAtivo = false;
let numerosSelecionados = [];
let cartaoAtualSelecao = 0;
let todosCartoesSelecao = [];
// Só +Milionária usa — trevos marcados no modo seleção (paralelo a
// numerosSelecionados, que já existia só pra números).
let trevosSelecionados = [];

// ============================================
// VARIÁVEIS DUPLICADOS
// ============================================
let cartoesDuplicadosSelecionados = {};

// Escapa texto vindo do Firestore (nome de participante, título de bolão)
// antes de inserir em innerHTML/atributo — sem isso, um nome cadastrado
// com HTML (ex.: "<img src=x onerror=...>") executaria dentro da própria
// sessão autenticada do admin ao abrir a lista.
function escapeHtml(texto) {
    const div = document.createElement('div');
    div.textContent = texto ?? '';
    // textContent->innerHTML já escapa <, > e &, mas não aspas — precisamos
    // delas também porque alguns usos inserem o valor dentro de atributos
    // (data-titulo="...", data-nome="...").
    return div.innerHTML.replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// ============================================
// TOAST
// ============================================
function showToast(message, type = 'info') {
    let container = document.querySelector('.toast-container');
    if (!container) {
        container = document.createElement('div');
        container.className = 'toast-container';
        document.body.appendChild(container);
    }
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    const icon = type === 'success' ? '✅' : type === 'error' ? '❌' : type === 'warning' ? '⚠️' : 'ℹ️';
    toast.innerHTML = `${icon} ${message}`;
    container.appendChild(toast);
    setTimeout(() => {
        toast.style.animation = 'fadeOut 0.3s ease-out';
        setTimeout(() => { if (toast.parentNode) toast.remove(); if (container.children.length === 0 && container.parentNode) container.remove(); }, 300);
    }, 3000);
}

// ============================================
// LOADING
// ============================================
function showLoading(mensagem) {
    let overlay = document.getElementById('globalLoading');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'globalLoading';
        overlay.style.cssText = `
            position: fixed; top: 0; left: 0; width: 100%; height: 100%;
            background: rgba(0,0,0,0.7); z-index: 9999;
            display: flex; justify-content: center; align-items: center;
            flex-direction: column; gap: 15px;
        `;
        document.body.appendChild(overlay);
    }
    overlay.innerHTML = `
        <div style="background: white; border-radius: 20px; padding: 25px; text-align: center; min-width: 200px;">
            <div style="font-size: 40px; animation: spin 1s linear infinite;">🔄</div>
            <div style="margin-top: 10px; font-weight: bold;">${mensagem}</div>
        </div>
    `;
    overlay.style.display = 'flex';
}

function hideLoading() {
    const overlay = document.getElementById('globalLoading');
    if (overlay) {
        overlay.style.display = 'none';
    }
}

// ============================================
// PROGRESSO DO CARREGAMENTO INICIAL (Rodada 95)
// ============================================
// Pedido do usuário: "preciso esperar um pouco pra carregar... poderia
// ter um contador percentual... mas somente se não deixar o site mais
// lento". _bootTrack() só ENVOLVE as chamadas que já disparavam sozinhas
// no carregamento (mesma ordem, mesmos delays de antes — nada adiado nem
// serializado) — ele não espera uma terminar pra começar a próxima, só
// conta quantas das chamadas já voltaram. Nenhuma requisição nova,
// nenhuma espera extra: só visibilidade do que já estava acontecendo.
// v135: TELA DE CARREGAMENTO. Pedido do usuário: "abriu o site, começa na
// tela de carregamento, com a evolução, e quando abrir já mostra tudo
// funcional". Antes o painel aparecia na hora e os dados chegavam depois:
// clicar num menu cedo demais pegava tela vazia ou pela metade. Agora
// #telaCarregando (no HTML, visível desde o 1º instante) cobre tudo,
// lista cada parte com ⏳/✅/❌ e só some quando as 9 voltaram SEM erro.
// Se alguma falhar, diz qual e oferece "Tentar de novo" (só as que
// falharam) ou "Abrir mesmo assim". Nenhuma leitura nova no Firestore:
// são as mesmas chamadas de antes, só que esperadas.
const BOOT_CARREGAMENTOS = [
    ['carregarDadosAdmin', 'Cartões'],
    ['carregarBoloesParaGerenciar', 'Bolões'],
    ['carregarBoloesSelectParticipantes', 'Participantes'],
    ['carregarParticipantesSelectFinanceiro', 'Financeiro'],
    ['carregarReservas', 'Reservas'],
    ['carregarBoloesSelectPremiacoes', 'Premiações'],
    ['carregarPremiacoesPendentes', 'Prêmios pendentes'],
    ['carregarEstatisticasDashboard', 'Painel'],
    ['carregarPixConfig', 'PIX'],
];
const ROTULOS_BOOT = Object.fromEntries(BOOT_CARREGAMENTOS);
const BOOT_TOTAL_CARREGAMENTOS = BOOT_CARREGAMENTOS.length;
const _bootFeitos = new Set();   // rótulos que já voltaram
const _bootFalhas = new Set();   // rótulos que voltaram com erro
let _bootLogado = false;
let _bootIniciado = false;
let _bootEncerrado = false;      // tela de carregamento já liberada
let _bootTimerDemora = null;

function _bootFuncoes() {
    return { carregarDadosAdmin, carregarBoloesParaGerenciar, carregarBoloesSelectParticipantes,
        carregarParticipantesSelectFinanceiro, carregarReservas, carregarBoloesSelectPremiacoes,
        carregarPremiacoesPendentes, carregarEstatisticasDashboard, carregarPixConfig };
}

// Chamado no catch de cada carregamento do boot. Essas funções tratam o
// próprio erro (mostram aviso e terminam normal); sem isto a tela diria
// ✅ para algo que não carregou.
function _bootFalhou(nomeFuncao) {
    if (_bootEncerrado) return;
    const rotulo = ROTULOS_BOOT[nomeFuncao];
    if (rotulo) _bootFalhas.add(rotulo);
}

function _bootTrack(chamada) {
    const rotulo = ROTULOS_BOOT[chamada.name] || chamada.name;
    _bootFeitos.delete(rotulo);
    let resultado;
    try { resultado = chamada(); } catch (e) { resultado = Promise.reject(e); }
    Promise.resolve(resultado)
        .catch(e => { console.error('Falha no carregamento inicial:', rotulo, e); _bootFalhas.add(rotulo); })
        .finally(() => { _bootFeitos.add(rotulo); atualizarBootProgress(); });
    return resultado;
}

function iniciarCarregamentoAdmin() {
    if (_bootIniciado) return;
    _bootIniciado = true;
    _telaCarregando('carregando');
    const f = _bootFuncoes();
    BOOT_CARREGAMENTOS.forEach(([nome]) => _bootTrack(f[nome]));
    _armarAvisoDemora();
    atualizarBootProgress();
}

function _armarAvisoDemora() {
    clearTimeout(_bootTimerDemora);
    _bootTimerDemora = setTimeout(() => {
        if (!_bootEncerrado && _bootFeitos.size < BOOT_TOTAL_CARREGAMENTOS) _telaCarregando('demorando');
    }, 30000);
}

function _bootTentarDeNovo() {
    const f = _bootFuncoes();
    const repetir = BOOT_CARREGAMENTOS.filter(([, r]) => _bootFalhas.has(r));
    repetir.forEach(([, r]) => _bootFalhas.delete(r));
    _telaCarregando('carregando');
    repetir.forEach(([nome]) => _bootTrack(f[nome]));
    _armarAvisoDemora();
    atualizarBootProgress();
}

function _bootLiberar() {
    if (_bootEncerrado) return;
    _bootEncerrado = true;
    clearTimeout(_bootTimerDemora);
    const tela = document.getElementById('telaCarregando');
    if (!tela) return;
    tela.classList.add('tc-saindo');
    setTimeout(() => { tela.style.display = 'none'; }, 380);
    window.scrollTo({ top: 0 });
}

function _telaCarregando(estado) {
    const tela = document.getElementById('telaCarregando');
    if (!tela || _bootEncerrado) return;
    tela.dataset.estado = estado;
    if (estado === 'login') { tela.style.display = 'none'; return; }
    tela.style.display = 'flex';
    tela.classList.remove('tc-saindo');
    const status = document.getElementById('tcStatus');
    const acoes = document.getElementById('tcAcoes');
    const botaoAbrir = '<button type="button" class="tc-sec" onclick="_bootLiberar()">Abrir mesmo assim</button>';
    if (estado === 'carregando') {
        if (status) status.textContent = 'Carregando as informações…';
        if (acoes) acoes.innerHTML = '';
    } else if (estado === 'demorando') {
        if (status) status.textContent = '⏳ Está demorando mais que o normal (internet lenta?). Continuo tentando…';
        if (acoes) acoes.innerHTML = botaoAbrir;
    } else if (estado === 'erro') {
        if (status) status.textContent = '⚠️ Não carregou: ' + [..._bootFalhas].join(', ') + '. Os dados dessas partes podem estar incompletos.';
        if (acoes) acoes.innerHTML = '<button type="button" onclick="_bootTentarDeNovo()">🔄 Tentar de novo</button>' + botaoAbrir;
    }
}

function _telaCarregandoAtualizar(pct) {
    if (!_bootIniciado || _bootEncerrado) return;
    const lista = document.getElementById('tcLista');
    if (lista) lista.innerHTML = BOOT_CARREGAMENTOS.map(([, r]) => {
        const feito = _bootFeitos.has(r);
        const st = feito && _bootFalhas.has(r) ? 'erro' : feito ? 'ok' : 'esp';
        const ic = st === 'ok' ? '✅' : st === 'erro' ? '❌' : '<span class="tc-gira" aria-hidden="true"></span>';
        return `<li class="tc-${st}">${ic}<span>${r}</span></li>`;
    }).join('');
    const pctEl = document.getElementById('tcPct');
    const barra = document.getElementById('tcBarra');
    if (pctEl) pctEl.textContent = pct + '%';
    if (barra) barra.style.width = pct + '%';
    if (_bootFeitos.size >= BOOT_TOTAL_CARREGAMENTOS) {
        clearTimeout(_bootTimerDemora);
        if (_bootFalhas.size) {
            _telaCarregando('erro');
        } else {
            const status = document.getElementById('tcStatus');
            if (status) status.textContent = '✅ Tudo carregado!';
            setTimeout(_bootLiberar, 350);
        }
    }
}

function atualizarBootProgress() {
    const pct = Math.min(100, Math.round((_bootFeitos.size / BOOT_TOTAL_CARREGAMENTOS) * 100));
    _telaCarregandoAtualizar(pct);
    // Faixa fina do topo: só aparece se o admin escolheu "Abrir mesmo assim"
    // com coisa ainda carregando.
    const pill = document.getElementById('bootProgress');
    const barra = document.getElementById('bootProgressBar');
    if (!_bootEncerrado) return;
    if (pill) {
        pill.style.display = pct < 100 ? '' : 'none';
        pill.textContent = `⏳ Carregando… ${pct}%`;
    }
    if (barra) {
        barra.style.width = pct + '%';
        if (pct >= 100) setTimeout(() => { barra.style.opacity = '0'; }, 400);
    }
}

// ============================================
// AUTENTICAÇÃO
// ============================================
function verificarAutenticacao() {
    const modal = document.getElementById('authModal');

    if (!modal) {
        console.error('❌ Modal de autenticação não encontrado!');
        return;
    }

    firebase.auth().onAuthStateChanged(user => {
        if (user && user.email === ADMIN_EMAIL) {
            console.log('✅ Usuário autenticado:', user.email);
            modal.classList.remove('show');
            modal.style.display = 'none';
            // v135: todos os carregamentos do boot começam aqui, depois do
            // login, e a tela de carregamento espera cada um. Se
            // onAuthStateChanged disparar de novo na mesma sessão,
            // iniciarCarregamentoAdmin() não repete nada (_bootIniciado).
            _bootLogado = true;
            iniciarCarregamentoAdmin();
            // v140: este aparelho não conta nos acessos do site público.
            try { localStorage.setItem(CHAVE_NAO_CONTAR_VISITA, '1'); } catch (e) { /* modo privado */ }
            carregarAcessosSite();
            // Contador de lançamentos aguardando o desktop no menu (v107)
            carregarLancamentosPendentes();
        } else {
            if (user) {
                console.warn('⛔ Conta sem permissão de acesso:', user.email);
                showToast('⛔ Esta conta não tem acesso ao painel', 'error');
                firebase.auth().signOut();
            }
            _telaCarregando('login');
            modal.classList.add('show');
            modal.style.display = 'flex';
        }
    });
}

function entrarComSenha() {
    const senhaInput = document.getElementById('senhaAdmin');
    const senha = senhaInput ? senhaInput.value : '';

    if (!senha) {
        showToast('⚠️ Digite a senha', 'warning');
        return;
    }

    firebase.auth().signInWithEmailAndPassword(ADMIN_EMAIL, senha).catch(error => {
        console.error('❌ Erro no login:', error);
        showToast('❌ Senha incorreta ou erro no login', 'error');
        if (senhaInput) {
            senhaInput.value = '';
            senhaInput.focus();
        }
    });
}

function sair() {
    firebase.auth().signOut();
    showToast('🔒 Saiu do sistema', 'info');
}

// ============================================
// ALTERAR / RECUPERAR SENHA
// ============================================
// A mesma conta do Firebase Auth (eltonluisoc@gmail.com) é usada pro
// login aqui e no app desktop — trocar a senha aqui vale pros dois.
function enviarResetSenha() {
    firebase.auth().sendPasswordResetEmail(ADMIN_EMAIL)
        .then(() => showToast('📧 E-mail de redefinição enviado para ' + ADMIN_EMAIL, 'success'))
        .catch(error => {
            console.error('Erro ao enviar reset de senha:', error);
            showToast('❌ Não foi possível enviar o e-mail: ' + (error.message || error.code), 'error');
        });
}

function abrirModalAlterarSenha() {
    const modal = document.getElementById('modalAlterarSenha');
    if (!modal) return;
    ['senhaAtualAlterar', 'novaSenha1', 'novaSenha2'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });
    modal.classList.add('show');
    modal.style.display = 'flex';
}

function fecharModalAlterarSenha() {
    const modal = document.getElementById('modalAlterarSenha');
    if (!modal) return;
    modal.classList.remove('show');
    modal.style.display = 'none';
}

async function confirmarAlterarSenha() {
    const senhaAtual = document.getElementById('senhaAtualAlterar').value;
    const nova1 = document.getElementById('novaSenha1').value;
    const nova2 = document.getElementById('novaSenha2').value;

    if (!senhaAtual) { showToast('⚠️ Informe a senha atual', 'warning'); return; }
    if (!nova1 || nova1.length < 6) { showToast('⚠️ Nova senha precisa ter ao menos 6 caracteres', 'warning'); return; }
    if (nova1 !== nova2) { showToast('⚠️ As senhas novas não coincidem', 'warning'); return; }

    const user = firebase.auth().currentUser;
    if (!user) { showToast('⚠️ Sessão expirada — entre de novo antes de trocar a senha', 'warning'); return; }

    try {
        // Trocar senha é operação sensível — o Firebase exige login
        // "recente" (poucos minutos) pra permitir. Sem reautenticar
        // primeiro, uma sessão já aberta há um tempo cai em
        // auth/requires-recent-login em vez de trocar.
        const credencial = firebase.auth.EmailAuthProvider.credential(ADMIN_EMAIL, senhaAtual);
        await user.reauthenticateWithCredential(credencial);
        await user.updatePassword(nova1);
        showToast('✅ Senha alterada com sucesso!', 'success');
        fecharModalAlterarSenha();
    } catch (error) {
        console.error('Erro ao trocar senha:', error);
        const mensagens = {
            'auth/wrong-password': 'Senha atual incorreta.',
            'auth/weak-password': 'Nova senha muito fraca (mínimo 6 caracteres).',
            'auth/too-many-requests': 'Muitas tentativas — aguarde um pouco e tente de novo.',
            'auth/requires-recent-login': 'Sessão muito antiga — saia e entre de novo antes de trocar a senha.',
        };
        showToast('❌ ' + (mensagens[error.code] || 'Erro ao trocar a senha: ' + (error.message || error.code)), 'error');
    }
}

// ============================================
// FUNÇÕES DO DASHBOARD MELHORADAS
// ============================================
function atualizarDashboardAdmin() {
    // Total de cartões, cartões por loteria, total de bolões e as demais
    // estatísticas avançadas são calculados e exibidos por
    // atualizarDashboardEstatisticas() (via carregarEstatisticasDashboard),
    // que é a versão correta e completa. Essa função cuidava disso também,
    // com uma conta de "total de bolões" desatualizada (boloes.length em
    // vez de contar por concurso) — e como ela roda toda vez que os dados
    // são recarregados, sobrescrevia o número certo pelo errado. Agora só
    // cuida do que mais ninguém calcula: status dos bolões e timestamp.

    // Bolões ativos por status
    db.collection('config_boloes').doc('ativos').get().then(configDoc => {
        if (configDoc.exists) {
            const dados = configDoc.data();
            const statusMap = dados.status || {};
            let abertos = 0, andamento = 0, encerrados = 0;
            for (const id in statusMap) {
                const status = statusMap[id];
                if (status === 'aberto') abertos++;
                else if (status === 'andamento') andamento++;
                else if (status === 'encerrado') encerrados++;
            }
            
            const abertosEl = document.getElementById('dashboardAbertos');
            const andamentoEl = document.getElementById('dashboardAndamento');
            const encerradosEl = document.getElementById('dashboardEncerrados');
            
            if (abertosEl) abertosEl.textContent = abertos;
            if (andamentoEl) andamentoEl.textContent = andamento;
            if (encerradosEl) encerradosEl.textContent = encerrados;
        }
    }).catch(error => {
        console.error('Erro ao carregar status dos bolões:', error);
    });
    
    // Atualizar timestamp
    const ultimaAtualizacao = document.getElementById('ultimaAtualizacao');
    if (ultimaAtualizacao) {
        ultimaAtualizacao.textContent = new Date().toLocaleString('pt-BR');
    }
}

// ============================================
// INICIALIZAR GRADE DE SELEÇÃO INDIVIDUAL
// ============================================
function inicializarGradeSelecaoIndividual() {
    const grade = document.getElementById('gradeSelecaoIndividual');
    if (!grade) return;
    
    let totalNumeros = 60;
    if (loteriaAdmin === 'lotofacil') totalNumeros = 25;
    else if (loteriaAdmin === 'quina') totalNumeros = 80;
    else if (loteriaAdmin === 'maismilionaria') totalNumeros = 50;
    else if (loteriaAdmin === 'diadesorte') totalNumeros = 31;
    else if (loteriaAdmin === 'duplasena') totalNumeros = 50;
    else totalNumeros = 60;

    // Tamanho/colunas ficam 100% no CSS (.grade-numeros/.numero-btn em
    // admin.html) — nada de estilo inline aqui. Botão inline sobrescrevia
    // a classe e, com isso, também sobrescrevia a regra que faz a grade
    // caber na tela do celular sem rolagem horizontal.
    grade.innerHTML = '';
    for (let i = 1; i <= totalNumeros; i++) {
        const btn = document.createElement('button');
        btn.className = 'numero-btn' + (totalNumeros > 60 ? ' compacto' : '');
        btn.dataset.numero = i;
        btn.textContent = i.toString().padStart(2, '0');
        btn.onclick = () => toggleNumeroSelecao(i);
        grade.appendChild(btn);
    }

    if (loteriaAdmin === 'maismilionaria') inicializarGradeTrevos();
}

// Grade de trevos (1-6) — só existe/é usada na +Milionária, paralela à
// grade de números acima mas com universo e estado (trevosSelecionados)
// próprios.
function inicializarGradeTrevos() {
    const grade = document.getElementById('gradeTrevosSelecao');
    if (!grade) return;
    grade.innerHTML = '';
    for (let i = 1; i <= 6; i++) {
        const btn = document.createElement('button');
        btn.className = 'numero-btn';
        btn.dataset.trevo = i;
        btn.textContent = i.toString().padStart(2, '0');
        btn.onclick = () => toggleTrevoSelecao(i);
        grade.appendChild(btn);
    }
}

// ============================================
// PREENCHER POR TEXTO — compartilhado pelos 3 pontos de "digitar/colar em
// vez de clicar" (Modo Seleção, cartão atual do Lote, e lote em massa).
// Pedido do usuário: ele gera os cartões no app da Caixa e fica com a
// IMAGEM — sem IA de visão (custo em volume alto), a forma mais rápida de
// levar isso pro sistema é digitar/colar os números direto, em vez de
// clicar um por um na grade.
// ============================================
// trevos: só a +Milionária tem — regra oficial da Caixa, 2 a 6 trevos
// marcáveis, universo 1-6, sorteio tira 2.
function regrasLoteria(loteria) {
    if (loteria === 'mega')      return { minNumeros: 6,  maxNumeros: 20, maxValor: 60, label: 'MEGA-SENA' };
    if (loteria === 'lotofacil') return { minNumeros: 15, maxNumeros: 20, maxValor: 25, label: 'LOTOFÁCIL' };
    if (loteria === 'quina')     return { minNumeros: 5,  maxNumeros: 15, maxValor: 80, label: 'QUINA' };
    if (loteria === 'maismilionaria') return {
        minNumeros: 6, maxNumeros: 12, maxValor: 50, label: '+MILIONÁRIA',
        trevos: { min: 2, max: 6, maxValor: 6 },
    };
    // Dia de Sorte: 7 a 15 dezenas de 1-31 + 1 Mês da Sorte (oficial Caixa)
    if (loteria === 'diadesorte') return { minNumeros: 7, maxNumeros: 15, maxValor: 31, label: 'DIA DE SORTE', mesSorte: true };
    // Dupla Sena: 6 a 15 dezenas de 1-50; o mesmo cartão concorre nos 2
    // sorteios do concurso (resultado guarda numeros e numeros2).
    if (loteria === 'duplasena') return { minNumeros: 6, maxNumeros: 15, maxValor: 50, label: 'DUPLA SENA' };
    return null;
}

function parseNumerosTexto(texto, { minNumeros, maxNumeros, maxValor, label }) {
    const numeros = (texto.match(/\d+/g) || []).map(Number);
    if (numeros.length === 0) return { erro: 'nenhum número encontrado no texto' };
    if (numeros.length < minNumeros) return { erro: `${label}: mínimo ${minNumeros} números (veio ${numeros.length})` };
    if (numeros.length > maxNumeros) return { erro: `${label}: máximo ${maxNumeros} números (veio ${numeros.length})` };
    const unicos = [...new Set(numeros)];
    if (unicos.length !== numeros.length) return { erro: 'números repetidos no mesmo cartão' };
    if (numeros.some(n => n < 1 || n > maxValor)) return { erro: `números devem estar entre 1 e ${maxValor}` };
    numeros.sort((a, b) => a - b);
    return { numeros, erro: null };
}

// Mesma lógica de parseNumerosTexto, pros trevos da +Milionária (regras
// diferentes: min/max próprios, universo 1-6) — função separada em vez
// de generalizar parseNumerosTexto porque o "label" no erro precisa
// dizer "trevos", não "números".
function parseTrevosTexto(texto, { min, max, maxValor }) {
    const trevos = (texto.match(/\d+/g) || []).map(Number);
    if (trevos.length === 0) return { erro: 'nenhum trevo encontrado no texto' };
    if (trevos.length < min) return { erro: `trevos: mínimo ${min} (veio ${trevos.length})` };
    if (trevos.length > max) return { erro: `trevos: máximo ${max} (veio ${trevos.length})` };
    const unicos = [...new Set(trevos)];
    if (unicos.length !== trevos.length) return { erro: 'trevos repetidos no mesmo cartão' };
    if (trevos.some(t => t < 1 || t > maxValor)) return { erro: `trevos devem estar entre 1 e ${maxValor}` };
    trevos.sort((a, b) => a - b);
    return { trevos, erro: null };
}

// ============================================
// IMPORTAÇÃO DE COMPROVANTE PDF DA CAIXA
// ============================================
// O app da Caixa gera um "Comprovante de Aposta Bolão" em PDF com camada
// de TEXTO real embutida (não é imagem) — dá pra extrair os jogos direto,
// sem OCR. Este módulo: extrai o texto (pdf.js, no navegador), roda um
// parser de regex por cima, e devolve os jogos pra revisão antes de
// gravar na MESMA estrutura do cadastro manual (coleção "cartoes").

function semAcento(s) {
    return (s || '')
        .replace(/[áàâãä]/gi, 'a')
        .replace(/[éèêë]/gi, 'e')
        .replace(/[íìîï]/gi, 'i')
        .replace(/[óòôõö]/gi, 'o')
        .replace(/[úùûü]/gi, 'u')
        .replace(/ç/gi, 'c');
}

// Texto impresso no comprovante → chave interna de loteria do sistema.
const MODALIDADE_IMPORT = {
    'mega-sena': { tipo: 'mega',      label: 'Mega-Sena' },
    'megasena':  { tipo: 'mega',      label: 'Mega-Sena' },
    'mega':      { tipo: 'mega',      label: 'Mega-Sena' },
    'lotofacil': { tipo: 'lotofacil', label: 'Lotofácil' },
    'quina':     { tipo: 'quina',     label: 'Quina' },
    // O "+" do nome oficial não é letra, não casa na regex que extrai a
    // modalidade do comprovante (ver parsearComprovanteCaixa) — por isso
    // as chaves aqui são as formas SEM "+" que sobram depois da extração.
    'milionaria':     { tipo: 'maismilionaria', label: '+Milionária' },
    'maismilionaria': { tipo: 'maismilionaria', label: '+Milionária' },
    'mais milionaria': { tipo: 'maismilionaria', label: '+Milionária' },
    'dia de sorte':   { tipo: 'diadesorte', label: 'Dia de Sorte' },
    'diadesorte':     { tipo: 'diadesorte', label: 'Dia de Sorte' },
    'dupla sena':     { tipo: 'duplasena', label: 'Dupla Sena' },
    'dupla-sena':     { tipo: 'duplasena', label: 'Dupla Sena' },
    'duplasena':      { tipo: 'duplasena', label: 'Dupla Sena' },
    'dupla':          { tipo: 'duplasena', label: 'Dupla Sena' },
};

const ROTULO_LOTERIA = { mega: 'Mega-Sena', lotofacil: 'Lotofácil', quina: 'Quina', maismilionaria: '+Milionária', diadesorte: 'Dia de Sorte', duplasena: 'Dupla Sena' };

// Mês da Sorte impresso no comprovante ("Mês da Sorte: Março", "Mês de
// Sorte: 03"...). Devolve na ORDEM em que aparecem (mesma ideia dos
// trevos: mesesSorte[i] casa com jogos[i]). Formato confirmado só pela
// regra oficial, ainda sem comprovante real — por isso aceita variações.
function extrairMesesSorteDoTexto(texto) {
    const idxSeus = texto.search(/Seus\s+N[uú]meros/i);
    const secao = idxSeus >= 0 ? texto.slice(idxSeus) : texto;
    const re = /M[eê]s\s+d[aoe]\s+Sorte\s*:?\s*([A-Za-zÀ-ÿ]{3,}|\d{1,2})/gi;
    const meses = [];
    let m;
    while ((m = re.exec(secao)) !== null) meses.push(parseMesSorte(m[1]));
    return meses;
}

// Extrai jogos de um texto JÁ ACHATADO (sem posição) — cada jogo é uma
// sequência de dezenas ligadas por " | "; onde uma coluna acaba e outra
// começa há normalmente um ESPAÇO (não "|"), então "... | 60 09 | 13 | ..."
// se separa sozinho em 2 jogos. A linha de telefones ("0800 726 0101")
// não tem "|", nunca casa.
//
// LIMITAÇÃO CONHECIDA: se um jogo quebra em 2 linhas (ex.: Lotofácil com
// mais de ~12 dezenas) E o comprovante é de 2 colunas, a coluna A pode
// terminar a linha com um "|" solto (a quebra caiu bem ali) que "gruda"
// direto no primeiro número da coluna B — texto puro não tem como
// distinguir isso de uma continuação de verdade (é literalmente a mesma
// sequência de caracteres). Por isso extrairJogosDeItensPosicionados
// (abaixo, usa x/y reais do pdf.js) é SEMPRE preferido quando disponível;
// esta função é o fallback pra texto simples (1 coluna, ou 2 colunas sem
// jogo quebrado em 2 linhas) e pro que os testes exercitam direto.
function extrairJogosDoTexto(texto) {
    const idxSeus = texto.search(/Seus\s+N[uú]meros/i);
    const secao = idxSeus >= 0 ? texto.slice(idxSeus) : texto;
    // BUG REAL (achado com 4 comprovantes +Milionária reais do usuário):
    // a suposição de que "Trevos: NN | NN" sempre tem só 2 números e por
    // isso nunca bate no {2,} abaixo só vale pro MÍNIMO de trevos — a
    // +Milionária aceita marcar de 2 a 6. Com 3+ trevos marcados (comum —
    // 3 dos 4 comprovantes reais testados vieram assim), a própria linha
    // "Trevos: 03 | 05 | 06" tem 3 números ligados por "|" e batia nessa
    // mesma regex, virando um "jogo" fantasma de 3 dezenas — dobrava a
    // contagem de jogos E cada fantasma falhava a validação de mínimo de
    // dezenas (nenhuma loteria tem jogo com menos de 5). Corrigido
    // removendo as linhas de trevos ANTES de procurar jogos (a extração
    // de trevos de verdade, extrairTrevosDoTexto, roda sobre o texto
    // original — só esta função precisa da versão sem elas).
    const semTrevos = secao.replace(/Trevos:\s*\d{1,2}(?:\s*\|\s*\d{1,2})*/gi, '');
    // {2,} = 3+ dezenas: nenhum jogo real tem menos de 5 (mínimo da
    // Quina), mas pega jogos curtos/corrompidos pra validação reclamar
    // em vez de eles sumirem sem aviso. O comprovante não tem nenhuma
    // outra sequência "N | N | N" fora do bloco de jogos (e das linhas de
    // trevos, já removidas acima).
    const reRunDezenas = /\d{1,2}(?:\s*\|\s*\d{1,2}){2,}/g;
    const jogos = [];
    let m;
    while ((m = reRunDezenas.exec(semTrevos)) !== null) {
        jogos.push(m[0].split('|').map(x => parseInt(x.trim(), 10)));
    }
    return jogos;
}

// Trevos da +Milionária: cada jogo imprime uma linha própria logo depois
// dos números, no formato "Trevos: 03 | 05" (confirmado contra um
// comprovante real — layout "Jogo N" / dezenas / "Trevos: X | Y" / "Jogo
// N+1" / ...). Devolve os trevos NA ORDEM EM QUE APARECEM no texto —
// quem chama casa trevos[i] com jogos[i] pela posição, não por rótulo
// "Jogo N" (mais simples, e a ordem de impressão já é 1:1 com os jogos).
function extrairTrevosDoTexto(texto) {
    const idxSeus = texto.search(/Seus\s+N[uú]meros/i);
    const secao = idxSeus >= 0 ? texto.slice(idxSeus) : texto;
    const reTrevos = /Trevos:\s*(\d{1,2}(?:\s*\|\s*\d{1,2})*)/gi;
    const trevos = [];
    let m;
    while ((m = reTrevos.exec(secao)) !== null) {
        trevos.push(m[1].split('|').map(x => parseInt(x.trim(), 10)));
    }
    return trevos;
}

// Extrai jogos a partir dos itens de texto POSICIONADOS do pdf.js
// (`{str, x, y, width, fontSize}`, coordenadas reais da página) —
// resolve a limitação de extrairJogosDoTexto acima. Agrupa por LINHA (y)
// e, dentro de cada linha, separa em "colunas" onde o espaço horizontal
// é bem maior que o tamanho da fonte. Depois reagrupa por ÍNDICE de
// coluna (a coluna 0 de todas as linhas forma uma sequência própria, a
// coluna 1 forma outra) — isso mantém uma quebra de linha DENTRO da
// mesma coluna colada certo (o \s* do regex ainda emenda através do \n)
// sem nunca misturar com a coluna vizinha.
//
// O limiar usa o TAMANHO DA FONTE (sempre presente), não uma mediana de
// gaps calculada a partir dos próprios itens da linha — no PDF real,
// cada fileira de dezenas de uma coluna é UM item só (confirmado com o
// log de debug da Rodada 31: 'texto:"01 | 03 | ... | 17 |", x:38,
// width:231' e 'texto:"01 | 02 | ... | 18 |", x:300, width:231'), então
// a linha tem só 2 itens (1 por coluna). Com só 1 gap medido, "mediana
// dos gaps desta linha" nunca dava pra classificar como grande
// comparando com ele mesmo.
//
// Só que o mesmo log mostrou algo inesperado: o gap REAL entre as 2
// colunas de dezenas é só 31 (269→300, fonte 10) — bem menor que
// qualquer limiar "generoso" tentado antes (a coluna de dezenas é
// LARGA, quase encosta na coluna vizinha). Um limiar pequeno é seguro
// aqui porque cada linha do bloco "Seus Números" já É 1 item por
// coluna — não tem separação interna a proteger dentro do próprio
// jogo. E um limiar pequeno "errar pra mais" em outras partes da
// página (rótulo:valor da tabela "Dados da Aposta", por exemplo) é
// inofensivo: só o que tem "|" entra na conta de extrairJogosDoTexto.
// Devolve { jogos, trevos } — trevos[i] é o trevo do jogos[i] (array
// vazio se a loteria não for +Milionária/não tiver "Trevos:" impresso).
// Extraídos COLUNA POR COLUNA, na mesma ordem (ver extrairTrevosDoTexto),
// então a posição em jogos[] e trevos[] sempre casa certo mesmo em
// layout de 2 colunas.
function extrairJogosDeItensPosicionados(itens) {
    if (!itens || itens.length === 0) return { jogos: [], trevos: [], mesesSorte: [] };
    const validos = itens.filter(it => it && it.str && it.str.trim());
    if (validos.length === 0) return { jogos: [], trevos: [], mesesSorte: [] };

    const largura = (it) => (typeof it.width === 'number' && it.width > 0) ? it.width : 0;
    const fontesValidas = validos.map(it => it.fontSize).filter(f => typeof f === 'number' && f > 0).sort((a, b) => a - b);
    const fontTipica = fontesValidas.length > 0
        ? fontesValidas[Math.floor(fontesValidas.length / 2)]
        : 10;
    const limiarColuna = Math.max(fontTipica * 2.5, 15);

    const linhas = [];
    for (const it of validos) {
        let linha = linhas.find(l => Math.abs(l.y - it.y) <= 3);
        if (!linha) { linha = { y: it.y, itens: [] }; linhas.push(linha); }
        linha.itens.push(it);
    }
    linhas.sort((a, b) => b.y - a.y); // topo → base
    linhas.forEach(l => l.itens.sort((a, b) => a.x - b.x));

    const linhasComSegmentos = linhas.map(l => {
        const its = l.itens;
        if (its.length <= 1) return [its];
        const segmentos = [[its[0]]];
        for (let i = 1; i < its.length; i++) {
            const fimAnterior = its[i - 1].x + largura(its[i - 1]);
            const gap = its[i].x - fimAnterior;
            if (gap > limiarColuna) segmentos.push([]);
            segmentos[segmentos.length - 1].push(its[i]);
        }
        return segmentos;
    });

    const maxColunas = Math.max(...linhasComSegmentos.map(s => s.length));
    const textoPorColuna = Array.from({ length: maxColunas }, () => []);
    for (const segmentos of linhasComSegmentos) {
        for (let c = 0; c < maxColunas; c++) {
            if (segmentos[c]) textoPorColuna[c].push(segmentos[c].map(it => it.str).join(' '));
        }
    }

    const jogos = [];
    const trevos = [];
    const mesesSorte = [];
    for (const linhasColuna of textoPorColuna) {
        const textoColuna = linhasColuna.join('\n');
        jogos.push(...extrairJogosDoTexto(textoColuna));
        trevos.push(...extrairTrevosDoTexto(textoColuna));
        mesesSorte.push(...extrairMesesSorteDoTexto(textoColuna));
    }
    return { jogos, trevos, mesesSorte };
}

// PURA (sem DOM / sem pdf.js) — recebe o texto já extraído do PDF e os
// valores que o usuário informou na tela (loteria/concurso), devolve os
// jogos + validação + divergências. Testável direto no node --test.
function parsearComprovanteCaixa(texto, opts = {}) {
    const { loteriaEsperada = null, concursoEsperado = null } = opts;
    const resultado = {
        status: 'erro',
        erro: null,
        modalidade: null,
        modalidadeLabel: null,
        concurso: null,
        jogos: [],
        trevos: [],  // só +Milionária preenche — trevos[i] casa com jogos[i]
        mesesSorte: [],  // só Dia de Sorte preenche — mesesSorte[i] casa com jogos[i]
        cotasRecibo: null,  // v122: { nossas, total, numero } — "PARTICIPA COM 01 COTA DO TOTAL DE 35 COTAS" / "Cota: 3/35"
        loterica: null,  // v123: "Código E. Lotérico: 21.019334-4" (o recibo não traz o nome)
        dataAposta: null, horaAposta: null,  // v145: "Data da aposta: 08/09/2026" / "Hora da aposta: 21:46:47"
        dataCompra: null, horaCompra: null,  // v145: "Data da compra: 10/09/2026" / "Hora da compra: 19:43:32"
        validacao: [],
        divergencias: []
    };

    const t = String(texto || '').replace(/\r\n?/g, '\n');

    // PDF sem camada de texto (ou layout totalmente fora do esperado):
    // rejeita com mensagem clara, NÃO tenta OCR.
    const temMarcadores = /Seus\s+N[uú]meros/i.test(t) || /Concurso:/i.test(t);
    if (t.trim().length < 150 || !temMarcadores) {
        resultado.erro = 'PDF sem texto extraível ou fora do layout de comprovante da Caixa — cadastre manualmente.';
        return resultado;
    }

    // Modalidade: campo "Modalidade: X" (ou cabeçalho "Comprovante de
    // Aposta Bolão X"). "Mega-Sena" tem hífen; "Lotofácil"/"Quina" são uma
    // palavra só (com acento). O grupo é propositalmente só 1 palavra
    // (+ hífen opcional) — achado real ao testar: um comprovante de
    // verdade tem "Modalidade: Lotofácil da Independência" (nome do
    // BOLÃO colado depois do nome da loteria, sem separador); estender o
    // grupo pra aceitar uma 2ª palavra (achando que pegaria "Mais
    // Milionária") capturava "Lotofácil da" por engano e quebrava esse
    // caso real. "+Milionária" (só "+" na frente, sem espaço) ainda
    // funciona com \+? aqui; se a Caixa imprimir "Mais Milionária" (2
    // palavras) isso não vai casar — não arrisquei de novo sem um
    // comprovante real pra testar.
    // "Dia de Sorte" tem 3 palavras e não cabe no grupo de 1 palavra abaixo.
    const rawModalidade =
        (t.match(/(?:Modalidade:|Comprovante de Aposta Bol[aã]o)\s*(Dia\s+de\s+Sorte|Dupla[\s-]*Sena)/i) || [])[1] ||
        (t.match(/Modalidade:\s*(\+?[A-Za-zÀ-ÿ]+(?:-[A-Za-zÀ-ÿ]+)?)/i) || [])[1] ||
        (t.match(/Comprovante de Aposta Bol[aã]o\s+(\+?[A-Za-zÀ-ÿ]+(?:-[A-Za-zÀ-ÿ]+)?)/i) || [])[1] ||
        null;

    if (!rawModalidade) {
        resultado.erro = 'Não foi possível identificar a modalidade no comprovante.';
        return resultado;
    }
    // Remove um "+" inicial antes de bater contra MODALIDADE_IMPORT — as
    // chaves lá são só as formas sem "+" (ver comentário em MODALIDADE_IMPORT).
    const chaveModalidade = semAcento(rawModalidade).toLowerCase().trim().replace(/^\+/, '').replace(/\s+/g, ' ');
    const mapaModalidade = MODALIDADE_IMPORT[chaveModalidade];
    if (!mapaModalidade) {
        resultado.erro = `Modalidade "${rawModalidade}" ainda não suportada na importação.`;
        return resultado;
    }
    resultado.modalidade = mapaModalidade.tipo;
    resultado.modalidadeLabel = mapaModalidade.label;

    // Concurso: "Concurso: 3056" (a linha também tem "Cota: 54/90" — o
    // rótulo "Concurso:" desambigua).
    const mConc = t.match(/Concurso:\s*(\d{1,7})/i);
    if (mConc) resultado.concurso = mConc[1];

    // v122: cotas do recibo (só pra conta GERENCIAL da nossa parte no
    // prêmio — fica em gerencial_cotas, que só o admin lê). "Cota: 3/35"
    // identifica o recibo dentro do bolão da Caixa (2 recibos do mesmo
    // bolão têm números de cota diferentes).
    const mPart = t.match(/PARTICIPA\s+COM\s+(\d+)\s+COTAS?\s+DO\s+TOTAL\s+DE\s+(\d+)\s+COTAS/i);
    const mCota = t.match(/Cota:\s*(\d+)\s*\/\s*(\d+)/i);
    if (mPart || mCota) {
        resultado.cotasRecibo = {
            nossas: mPart ? parseInt(mPart[1], 10) : 1,
            total: parseInt(mPart ? mPart[2] : mCota[2], 10),
            numero: mCota ? mCota[1] : null
        };
    }
    // v123: lotérica onde o bolão foi comprado — o recibo só traz o
    // código; o nome o admin informa 1 vez (gerencial_lotericas).
    const mLot = t.match(/C[oó]d(?:igo)?\.?\s*E\.?\s*Lot[eé]rico\s*:?\s*(\d[\d.\-\/]*\d)/i);
    if (mLot) resultado.loterica = mLot[1];
    // v145: data/hora da aposta e da compra — pra achar o cartão premiado
    // no site da Caixa (filtro por data/hora) sem misturar os bolões.
    const pegar = re => (t.match(re) || [])[1] || null;
    resultado.dataAposta = pegar(/Data\s+da\s+aposta\s*:\s*(\d{2}\/\d{2}\/\d{4})/i);
    resultado.horaAposta = pegar(/Hora\s+da\s+aposta\s*:\s*(\d{2}:\d{2}(?::\d{2})?)/i);
    resultado.dataCompra = pegar(/Data\s+da\s+compra\s*:\s*(\d{2}\/\d{2}\/\d{4})/i);
    resultado.horaCompra = pegar(/Hora\s+da\s+compra\s*:\s*(\d{2}:\d{2}(?::\d{2})?)/i);

    // Jogos: de preferência os já extraídos por posição (jogosPreExtraidos,
    // ver extrairJogosDeItensPosicionados) — o único jeito confiável de
    // separar colunas quando um jogo quebra em 2 linhas (ver comentário
    // lá). Sem posição disponível, cai pro extrator em texto puro (serve
    // pra layout de 1 coluna sem quebra, e é o que os testes exercitam
    // direto com uma string).
    resultado.jogos = (opts.jogosPreExtraidos && opts.jogosPreExtraidos.length > 0)
        ? opts.jogosPreExtraidos
        : extrairJogosDoTexto(t);

    // Trevos (só +Milionária imprime "Trevos: NN | NN" depois de cada
    // jogo — confirmado contra um comprovante real do usuário). Mesma
    // preferência de fonte que os jogos: pré-extraído por posição
    // quando disponível, senão extrai do texto puro aqui mesmo.
    if (resultado.modalidade === 'maismilionaria') {
        resultado.trevos = (opts.trevosPreExtraidos && opts.trevosPreExtraidos.length > 0)
            ? opts.trevosPreExtraidos
            : extrairTrevosDoTexto(t);
    }

    // Dia de Sorte: 1 mês por jogo; se o comprovante imprimir 1 mês só
    // (mesmo mês pra todos os jogos), vale pra todos.
    if (resultado.modalidade === 'diadesorte') {
        const meses = (opts.mesesSortePreExtraidos && opts.mesesSortePreExtraidos.length > 0)
            ? opts.mesesSortePreExtraidos
            : extrairMesesSorteDoTexto(t);
        resultado.mesesSorte = (meses.length === 1 && resultado.jogos.length > 1)
            ? resultado.jogos.map(() => meses[0]) : meses;
    }

    if (resultado.jogos.length === 0) {
        resultado.erro = 'Nenhum jogo (sequência de dezenas com " | ") reconhecido no bloco "Seus Números".';
        return resultado;
    }

    // Validação por jogo — mesmas regras do cadastro manual (regrasLoteria)
    const regras = regrasLoteria(resultado.modalidade);
    resultado.jogos.forEach((jogo, i) => {
        const ordenado = [...jogo].sort((a, b) => a - b);
        const unicos = new Set(jogo);
        let erroJogo = null;
        if (jogo.some(n => !Number.isInteger(n))) erroJogo = 'dezena ilegível';
        else if (jogo.length < regras.minNumeros) erroJogo = `mínimo ${regras.minNumeros} dezenas (veio ${jogo.length})`;
        else if (jogo.length > regras.maxNumeros) erroJogo = `máximo ${regras.maxNumeros} dezenas (veio ${jogo.length})`;
        else if (unicos.size !== jogo.length) erroJogo = 'dezena repetida no mesmo jogo';
        else if (jogo.some(n => n < 1 || n > regras.maxValor)) erroJogo = `dezena fora do intervalo 1–${regras.maxValor}`;

        // +Milionária: valida também os trevos desse jogo (posição i em
        // resultado.trevos, casada com resultado.jogos — ver comentário
        // em extrairJogosDeItensPosicionados).
        let trevoOrdenado = null;
        if (erroJogo === null && regras.trevos) {
            const trevo = resultado.trevos[i];
            if (!trevo || trevo.length === 0) {
                erroJogo = 'trevos não encontrados pra esse jogo (confira o PDF ou edite depois de importar)';
            } else {
                const trevoUnicos = new Set(trevo);
                if (trevo.some(t => !Number.isInteger(t))) erroJogo = 'trevo ilegível';
                else if (trevo.length < regras.trevos.min) erroJogo = `mínimo ${regras.trevos.min} trevos (veio ${trevo.length})`;
                else if (trevo.length > regras.trevos.max) erroJogo = `máximo ${regras.trevos.max} trevos (veio ${trevo.length})`;
                else if (trevoUnicos.size !== trevo.length) erroJogo = 'trevo repetido no mesmo jogo';
                else if (trevo.some(t => t < 1 || t > regras.trevos.maxValor)) erroJogo = `trevo fora do intervalo 1–${regras.trevos.maxValor}`;
                else trevoOrdenado = [...trevo].sort((a, b) => a - b);
            }
        }
        let mesSorte = null;
        if (erroJogo === null && regras.mesSorte) {
            mesSorte = resultado.mesesSorte[i] || null;
            if (!mesSorte) erroJogo = 'Mês da Sorte não encontrado pra esse jogo (confira o PDF ou cadastre manualmente)';
        }
        resultado.validacao.push({ jogo: ordenado, trevo: trevoOrdenado, mesSorte, ok: erroJogo === null, erro: erroJogo });
    });

    // Divergências vs. o que o usuário informou na tela (não bloqueiam a
    // extração — a tela avisa e deixa ele decidir "cadastrar assim mesmo").
    if (loteriaEsperada && resultado.modalidade !== loteriaEsperada) {
        resultado.divergencias.push(
            `PDF é ${resultado.modalidadeLabel}, mas a loteria selecionada é ${ROTULO_LOTERIA[loteriaEsperada] || loteriaEsperada}`);
    }
    if (concursoEsperado && resultado.concurso && String(concursoEsperado) !== String(resultado.concurso)) {
        resultado.divergencias.push(
            `PDF é do concurso ${resultado.concurso}, mas você selecionou ${concursoEsperado}`);
    }

    resultado.status = 'ok';
    return resultado;
}

// ---- Camada browser (pdf.js) — não testada em node, só I/O ----------

// pdf.js carregado sob demanda (só quando a tela de importação é usada),
// do mesmo CDN dos outros scripts do admin. Não entra no cache do
// Service Worker (é cross-origin, igual o sheetjs).
const PDFJS_VER = '3.11.174';
let _pdfJsPromise = null;
function carregarPdfJs() {
    if (typeof window !== 'undefined' && window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (_pdfJsPromise) return _pdfJsPromise;
    _pdfJsPromise = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${PDFJS_VER}/pdf.min.js`;
        s.onload = () => {
            if (!window.pdfjsLib) { reject(new Error('pdf.js não inicializou')); return; }
            window.pdfjsLib.GlobalWorkerOptions.workerSrc =
                `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${PDFJS_VER}/pdf.worker.min.js`;
            resolve(window.pdfjsLib);
        };
        s.onerror = () => reject(new Error('Não foi possível baixar o pdf.js (sem internet?)'));
        document.head.appendChild(s);
    });
    return _pdfJsPromise;
}

// Devolve { texto, itens } — texto achatado (serve pra Modalidade/
// Concurso, que são "rótulo: valor" na mesma linha, então sobrevivem ao
// achatamento) + itens posicionados de TODA a página (str/x/y reais do
// pdf.js), que extrairJogosDeItensPosicionados usa pra separar colunas
// certo (ver comentário lá — texto achatado sozinho não dá conta de
// jogo quebrado em 2 linhas dentro de um comprovante de 2 colunas).
async function extrairDadosPdf(file) {
    const pdfjsLib = await carregarPdfJs();
    const buf = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
    let texto = '';
    const itens = [];
    for (let p = 1; p <= pdf.numPages; p++) {
        const page = await pdf.getPage(p);
        const content = await page.getTextContent();
        for (const item of content.items) {
            if (!item.str || !item.str.trim()) continue;
            // transform[2]/[3] dão a escala vertical do texto — aproxima o
            // tamanho da fonte independente de rotação, usado como escala
            // do limiar de "gap de coluna" em extrairJogosDeItensPosicionados.
            const fontSize = Math.hypot(item.transform[2], item.transform[3]) || 10;
            itens.push({ str: item.str, x: item.transform[4], y: item.transform[5], width: item.width, fontSize });
        }
        // Reagrupa os fragmentos por posição vertical pra reconstruir
        // linhas (o comprovante é 2 colunas; a ordem crua do pdf.js nem
        // sempre é topo→base). Cada linha vira uma linha de texto.
        const linhas = new Map();
        for (const item of content.items) {
            if (!item.str || !item.str.trim()) continue;
            const y = Math.round(item.transform[5]);
            let chave = y;
            for (const k of linhas.keys()) { if (Math.abs(k - y) <= 3) { chave = k; break; } }
            if (!linhas.has(chave)) linhas.set(chave, []);
            linhas.get(chave).push({ x: item.transform[4], s: item.str });
        }
        [...linhas.keys()].sort((a, b) => b - a).forEach(y => {
            const linha = linhas.get(y).sort((a, b) => a.x - b.x).map(o => o.s).join(' ');
            texto += linha.replace(/[ \t]+/g, ' ').trim() + '\n';
        });
        texto += '\n';
    }
    return { texto, itens };
}

// ---- Tela de importação -------------------------------------------------

let pdfImportEstado = []; // [{ arquivo, resultado, override }]

function _importConfigAtual() {
    return {
        loteria: (document.getElementById('pdfImportLoteria') || {}).value || 'mega',
        concurso: ((document.getElementById('pdfImportConcurso') || {}).value || '').trim(),
        bolao: ((document.getElementById('pdfImportBolao') || {}).value || '').trim(),
        tipoParticipacao: (document.getElementById('pdfImportTipo') || {}).value || 'exclusivo'
    };
}

// DIAGNÓSTICO TEMPORÁRIO — 2 tentativas de corrigir a separação de
// colunas (Rodadas 29 e 30) não resolveram o bug de verdade porque
// nenhuma delas foi testada contra a forma REAL como o pdf.js quebra o
// texto em itens (não dá pra rodar pdf.js fora do navegador). Em vez de
// arriscar uma 3ª tentativa às cegas, isso imprime no console (F12 →
// Console) uma tabela com cada item extraído (linha, texto, x, largura,
// fonte, y) — print/screenshot dessa tabela e manda de volta, daí a
// próxima correção é calibrada nos dados reais em vez de suposição.
// Remover depois que o bug for resolvido de vez.
function _debugItensImportacaoPdf(nomeArquivo, itens) {
    try {
        const linhas = [];
        for (const it of itens) {
            let linha = linhas.find(l => Math.abs(l.y - it.y) <= 3);
            if (!linha) { linha = { y: it.y, itens: [] }; linhas.push(linha); }
            linha.itens.push(it);
        }
        linhas.sort((a, b) => b.y - a.y);
        linhas.forEach(l => l.itens.sort((a, b) => a.x - b.x));

        const tabela = [];
        linhas.forEach((l, li) => {
            l.itens.forEach((it, ii) => {
                tabela.push({
                    linha: li,
                    item: ii,
                    texto: it.str,
                    x: Math.round(it.x),
                    width: it.width != null ? Math.round(it.width) : null,
                    fontSize: it.fontSize != null ? Math.round(it.fontSize * 10) / 10 : null,
                    y: Math.round(it.y)
                });
            });
        });
        console.log(`%c[debug importação PDF] ${nomeArquivo} — itens extraídos do pdf.js:`, 'font-weight:bold;color:#0071e3;');
        console.table(tabela);
    } catch (e) {
        console.error('Erro ao logar debug de importação:', e);
    }
}

async function processarPdfsImportacao(fileList) {
    const cfg = _importConfigAtual();
    if (!cfg.concurso || !cfg.bolao) {
        showToast('⚠️ Informe concurso e bolão antes de importar os PDFs.', 'warning');
        return;
    }
    const arquivos = Array.from(fileList || []).filter(f => /\.pdf$/i.test(f.name) || f.type === 'application/pdf');
    if (arquivos.length === 0) { showToast('⚠️ Selecione ao menos um PDF.', 'warning'); return; }

    showLoading(`Lendo ${arquivos.length} PDF(s)...`);
    pdfImportEstado = [];
    for (const file of arquivos) {
        let resultado;
        try {
            const { texto, itens } = await extrairDadosPdf(file);
            _debugItensImportacaoPdf(file.name, itens);
            const extraido = extrairJogosDeItensPosicionados(itens);
            resultado = parsearComprovanteCaixa(texto, {
                loteriaEsperada: cfg.loteria,
                concursoEsperado: cfg.concurso,
                jogosPreExtraidos: extraido.jogos,
                trevosPreExtraidos: extraido.trevos,
                mesesSortePreExtraidos: extraido.mesesSorte
            });
        } catch (e) {
            resultado = { status: 'erro', erro: 'Falha ao ler o PDF: ' + (e.message || e), jogos: [], validacao: [], divergencias: [] };
        }
        pdfImportEstado.push({ arquivo: file.name, resultado, override: false });
    }
    await carregarContextoImportacao(cfg.loteria, cfg.concurso);
    hideLoading();
    renderImportacaoPdf();
}

function _chipsDezenas(dezenas, ok) {
    const bg = ok ? '#dcfce7' : '#fee2e2';
    const fg = ok ? '#166534' : '#991b1b';
    return dezenas.map(n => `<span style="display:inline-block;min-width:22px;text-align:center;background:${bg};color:${fg};border-radius:6px;padding:2px 6px;margin:2px;font-family:monospace;font-size:12px;font-weight:700;">${String(n).padStart(2, '0')}</span>`).join('');
}

// Achado real do usuário: os trevos extraídos do PDF (+Milionária)
// apareciam com o MESMO verde/formato das dezenas na tela de revisão —
// deu a impressão de "faltou extrair", quando na verdade já estavam lá,
// só indistinguíveis dos números. Cor âmbar + redondo + rótulo "🍀"
// deixa claro que é outra coisa.
function _chipsTrevos(trevos, ok) {
    const bg = ok ? '#fef3c7' : '#fee2e2';
    const fg = ok ? '#92400e' : '#991b1b';
    const chips = trevos.map(t => `<span style="display:inline-block;min-width:22px;text-align:center;background:${bg};color:${fg};border-radius:50%;padding:2px 7px;margin:2px;font-family:monospace;font-size:12px;font-weight:700;">${String(t).padStart(2, '0')}</span>`).join('');
    return `<span style="font-size:11px;color:#92400e;font-weight:600;margin-left:8px;">🍀</span>${chips}`;
}

function renderImportacaoPdf() {
    atualizarPassosImport();  // v147
    const cont = document.getElementById('pdfImportResultados');
    const rodape = document.getElementById('pdfImportRodape');
    if (!cont) return;

    if (pdfImportEstado.length === 0) { cont.innerHTML = ''; if (rodape) rodape.innerHTML = ''; return; }

    let totalValidos = 0, totalErros = 0, divergenciasPendentes = 0;
    const cfgPrev = _importConfigAtual();
    const avisosCompra = avisosCompraRepetida(pdfImportEstado, cartoes, pdfImportContexto, cfgPrev.loteria, cfgPrev.concurso);

    cont.innerHTML = resumoLotericasConcursoHtml(pdfImportContexto) + pdfImportEstado.map((item, idx) => {
        const r = item.resultado;
        if (r.status === 'erro') {
            totalErros++;
            return `<div class="card" style="border-left:4px solid #ef4444;">
                <div style="font-weight:700;color:#991b1b;">❌ ${item.arquivo}</div>
                <div style="font-size:13px;color:#64748b;margin-top:4px;">${r.erro || 'não reconhecido'}</div>
            </div>`;
        }
        const jogosValidos = r.validacao.filter(v => v.ok).length;
        const temDiverg = r.divergencias.length > 0;
        const contam = !temDiverg || item.override;
        if (contam) totalValidos += jogosValidos;
        if (temDiverg && !item.override) divergenciasPendentes++;

        const linhasJogos = r.validacao.map((v, j) => `
            <div style="margin:4px 0;">
                <span style="font-size:12px;color:#475569;font-weight:600;margin-right:6px;">Jogo ${j + 1}${v.ok ? '' : ' ⚠️'}</span>
                ${_chipsDezenas(v.jogo, v.ok)}
                ${v.trevo ? _chipsTrevos(v.trevo, v.ok) : ''}
                ${v.mesSorte ? _badgeMesSorte(v.mesSorte) : ''}
                ${v.ok ? '' : `<span style="font-size:11px;color:#991b1b;margin-left:6px;">${v.erro}</span>`}
            </div>`).join('');

        const divergHtml = temDiverg ? `
            <div style="background:#fef9c3;border-radius:8px;padding:8px 10px;margin:8px 0;font-size:12px;color:#854d0e;">
                ⚠️ ${r.divergencias.join(' · ')}
                <label style="display:block;margin-top:6px;font-weight:600;cursor:pointer;">
                    <input type="checkbox" ${item.override ? 'checked' : ''} onchange="setOverrideImportPdf(${idx}, this.checked)"> Cadastrar assim mesmo
                </label>
            </div>` : '';

        return `<div class="card" style="border-left:4px solid ${contam && jogosValidos > 0 ? '#22c55e' : '#f59e0b'};">
            <div style="font-weight:700;color:#166534;">✅ ${item.arquivo}</div>
            <div style="font-size:13px;color:#64748b;margin:4px 0;">${r.modalidadeLabel} · concurso ${r.concurso || '?'} · ${r.jogos.length} jogo(s) · ${jogosValidos} válido(s)${r.cotasRecibo ? ` · 🎟 ${r.cotasRecibo.nossas} de ${r.cotasRecibo.total} cotas` : ''}</div>
            ${lotericaReciboHtml(r.loterica, idx, pdfImportContexto)}
            ${(avisosCompra[idx] || []).map(av => `<div class="imp-aviso imp-aviso-${av.tipo}">${av.texto}</div>`).join('')}
            ${divergHtml}
            ${linhasJogos}
        </div>`;
    }).join('');

    if (rodape) {
        const podeConfirmar = totalValidos > 0 && divergenciasPendentes === 0;
        rodape.innerHTML = `
            <div style="font-size:13px;color:#475569;margin-bottom:8px;">
                ${totalValidos} jogo(s) válido(s) para cadastrar · ${totalErros} PDF(s) com erro
                ${divergenciasPendentes > 0 ? ` · <strong style="color:#854d0e;">${divergenciasPendentes} divergência(s) pendente(s)</strong>` : ''}
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
                <button id="btnConfirmarImportPdf" class="btn btn-success" style="flex:1;min-width:200px;" ${podeConfirmar ? '' : 'disabled'}>
                    ✅ Confirmar e cadastrar ${totalValidos} cartão(ões)
                </button>
                <button id="btnLimparImportPdf" class="btn btn-secondary" style="min-width:120px;">🗑️ Limpar</button>
            </div>`;
        const btn = document.getElementById('btnConfirmarImportPdf');
        if (btn) btn.onclick = confirmarImportacaoPdf;
        const btnLimpar = document.getElementById('btnLimparImportPdf');
        if (btnLimpar) btnLimpar.onclick = limparImportacaoPdf;
    }
}

// v147: passo atual do importar (1 Bolão · 2 PDFs · 3 Revisar · 4 Pronto)
function atualizarPassosImport(pronto = false) {
    const ol = document.getElementById('passosImport');
    if (!ol) return;
    const cfg = _importConfigAtual();
    const atual = pronto ? 4 : pdfImportEstado.length ? 3 : (cfg.concurso && cfg.bolao) ? 2 : 1;
    ol.querySelectorAll('li').forEach(li => {
        const n = Number(li.dataset.passo);
        li.classList.toggle('feito', n < atual || (pronto && n === 4));
        li.classList.toggle('atual', n === atual && !pronto);
        if (n === atual) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
    });
}

function mostrarImportPronto(info) {
    const cont = document.getElementById('pdfImportResultados');
    const rodape = document.getElementById('pdfImportRodape');
    if (rodape) rodape.innerHTML = '';
    if (!cont) return;
    const extras = [
        info.dup ? `${info.dup} já existia(m)` : '',
        info.datados ? `data/hora completada em ${info.datados}` : '',
        info.erro ? `${info.erro} com erro` : '',
    ].filter(Boolean).join(' · ');
    cont.innerHTML = `<div class="card import-pronto">
        <div class="ip-icone">${info.erro ? '⚠️' : '✅'}</div>
        <h3>${info.ok} ${info.ok === 1 ? 'cartão cadastrado' : 'cartões cadastrados'}</h3>
        <p>Bolão <b>${escapeHtml(info.bolao)}</b> · concurso ${escapeHtml(String(info.concurso))}${extras ? `<br>${escapeHtml(extras)}` : ''}</p>
        <div class="ip-acoes">
            <button type="button" class="btn btn-primary" id="ipVerLista">📋 Ver na lista</button>
            <button type="button" class="btn btn-secondary" id="ipMais">📄 Importar mais PDFs</button>
        </div>
    </div>`;
    atualizarPassosImport(true);
    document.getElementById('ipMais').onclick = () => { cont.innerHTML = ''; atualizarPassosImport(); document.getElementById('pdfImportInput')?.focus(); };
    document.getElementById('ipVerLista').onclick = () => {
        cont.innerHTML = '';
        atualizarPassosImport();
        irPara('cartoes', 'lista');
        if (loteriaAdmin !== info.loteria) setLoteriaAdmin(info.loteria);
        const fc = document.getElementById('filtroConcursoLista');
        carregarConcursosAdmin();
        if (fc) fc.value = String(info.concurso);
        carregarBoloesFiltro();
        const fb = document.getElementById('filtroBolaoLista'); if (fb) fb.value = info.bolao;
        const bu = document.getElementById('buscaCartoesLista'); if (bu) bu.value = '';
        exibirCartoesAdmin();
    };
}

function limparImportacaoPdf() {
    pdfImportEstado = [];
    const inp = document.getElementById('pdfImportInput');
    if (inp) inp.value = '';
    renderImportacaoPdf();
}

function setOverrideImportPdf(idx, valor) {
    if (pdfImportEstado[idx]) pdfImportEstado[idx].override = !!valor;
    renderImportacaoPdf();
}

// v145: dados do recibo gravados em cada cartão (campo "recibo", só admin
// lê a coleção cartoes). null se o recibo não trouxe nenhuma data.
function dadosReciboCartao(r) {
    if (!r || !(r.dataAposta || r.dataCompra)) return null;
    const rec = {};
    ['dataAposta', 'horaAposta', 'dataCompra', 'horaCompra', 'loterica'].forEach(k => { if (r[k]) rec[k] = r[k]; });
    if (r.cotasRecibo && r.cotasRecibo.numero) rec.cota = `${r.cotasRecibo.numero}/${r.cotasRecibo.total}`;
    else if (r.cotasRecibo && r.cotasRecibo.total) rec.cota = `${r.cotasRecibo.nossas} de ${r.cotasRecibo.total}`;
    return rec;
}

// v148: cartão sem data do recibo (importado antes da v145) usa o dia em
// que foi cadastrado no sistema (dataCadastro). Sem isso também: null.
function dataImportacaoCartao(c) {
    if (!c || !c.dataCadastro) return null;
    const d = new Date(c.dataCadastro);
    if (isNaN(d)) return null;
    const p = n => String(n).padStart(2, '0');
    return { data: `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`, hora: `${p(d.getHours())}:${p(d.getMinutes())}` };
}
// Chave de ordem de um cartão: recibo; sem recibo, a data da importação.
function _chaveDataCartao(c) {
    const k = _chaveDataRecibo(c && c.recibo);
    if (k) return k;
    const imp = dataImportacaoCartao(c);
    return imp ? _chaveDataRecibo({ dataCompra: imp.data, horaCompra: imp.hora }) : '';
}

// Chave ordenável "aaaammdd hhmmss" (compra; sem compra, a aposta).
function _chaveDataRecibo(rec, campo = null) {
    if (!rec) return '';
    const d = campo ? rec['data' + campo] : (rec.dataCompra || rec.dataAposta);
    const h = campo ? rec['hora' + campo] : (rec.dataCompra ? rec.horaCompra : rec.horaAposta);
    const m = String(d || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (!m) return '';
    return `${m[3]}${m[2]}${m[1]} ${String(h || '').replace(/:/g, '').padEnd(6, '0')}`;
}

async function confirmarImportacaoPdf() {
    const cfg = _importConfigAtual();
    if (!cfg.concurso || !cfg.bolao) { showToast('⚠️ Informe concurso e bolão.', 'warning'); return; }
    const _nomeOk = await confirmarNomeBolao(cfg.bolao, cfg.loteria);  // v155
    if (!_nomeOk) return;
    cfg.bolao = _nomeOk;

    // Monta a fila de jogos a gravar (só PDFs ok, sem divergência
    // pendente, e só os jogos que passaram na validação).
    const aGravar = [];
    const recibos = [];  // v122: 1 por PDF com cotas — vira um grupo em gerencial_cotas
    for (const item of pdfImportEstado) {
        const r = item.resultado;
        if (r.status !== 'ok') continue;
        if (r.divergencias.length > 0 && !item.override) continue;
        const chavesRecibo = [];
        const recibo = dadosReciboCartao(r);  // v145
        r.validacao.forEach(v => {
            if (!v.ok) return;
            aGravar.push({ numeros: v.jogo, trevos: v.trevo, mesSorte: v.mesSorte, recibo });
            chavesRecibo.push(_chaveCartaoGerencial({ numeros: v.jogo, trevos: v.trevo, mesSorte: v.mesSorte }));
        });
        if (r.cotasRecibo && chavesRecibo.length) recibos.push({ chaves: chavesRecibo, cotas: r.cotasRecibo, loterica: r.loterica });
    }
    if (aGravar.length === 0) { showToast('⚠️ Nenhum jogo válido para cadastrar.', 'warning'); return; }

    showLoading(`Cadastrando ${aGravar.length} cartão(ões)...`);

    // Busca os cartões já existentes desse loteria+concurso+bolão UMA VEZ
    // só, em vez de existeCartaoDuplicado() (que faz uma consulta ao
    // Firestore) dentro do loop pra cada cartão do lote — como a coleção
    // consultada cresce a cada cartão gravado, isso virava uma leitura
    // O(n²): ~400 cartões num concurso grande chegavam a somar dezenas de
    // milhares de leituras sozinho, o bastante pra estourar a cota diária
    // gratuita do Firestore num único lote (achado real, ver Rodada 58).
    // Checagem de duplicado agora é só contra um Set local. +Milionária
    // inclui trevos na chave — mesmos números com trevos diferentes é
    // aposta diferente, não duplicado (mesma lógica de existeCartaoDuplicado).
    const chavesExistentes = new Set();
    const semRecibo = new Map();  // v145: chave → id do cartão já existente SEM data do recibo
    try {
        const snapshotExistentes = await db.collection('cartoes')
            .where('tipo', '==', cfg.loteria)
            .where('concurso', '==', cfg.concurso)
            .where('bolao', '==', cfg.bolao)
            .get();
        snapshotExistentes.forEach(doc => {
            const d = doc.data();
            if (d.numeros) {
                const chaveT = d.trevos ? '|' + d.trevos.slice().sort((a, b) => a - b).join(',') : '';
                const chaveM = d.mesSorte ? '|m' + d.mesSorte : '';
                const ch = d.numeros.slice().sort((a, b) => a - b).join(',') + chaveT + chaveM;
                chavesExistentes.add(ch);
                if (!d.recibo) semRecibo.set(ch, doc.id);
            }
        });
    } catch (e) {
        console.error('Erro ao checar cartões existentes:', e);
    }

    let ok = 0, dup = 0, erro = 0, datados = 0;
    for (const { numeros: numerosBrutos, trevos: trevosBrutos, mesSorte, recibo } of aGravar) {
        const numeros = [...numerosBrutos].sort((a, b) => a - b);
        const trevos = trevosBrutos ? [...trevosBrutos].sort((a, b) => a - b) : null;
        const chave = numeros.join(',') + (trevos ? '|' + trevos.join(',') : '') + (mesSorte ? '|m' + mesSorte : '');
        try {
            if (chavesExistentes.has(chave)) {
                dup++;
                // v145: reimportar o PDF completa a data/hora de cartões antigos
                const idAntigo = semRecibo.get(chave);
                if (recibo && idAntigo) {
                    await db.collection('cartoes').doc(idAntigo).update({ recibo });
                    const local = cartoes.find(c => c.id === idAntigo);
                    if (local) local.recibo = recibo;
                    semRecibo.delete(chave);
                    datados++;
                }
                continue;
            }
            const novoCartao = {
                concurso: cfg.concurso,
                bolao: cfg.bolao,
                numeros: numeros,
                tipo: cfg.loteria,
                tipoParticipacao: cfg.tipoParticipacao,
                admin: true,
                dataCadastro: new Date().toISOString(),
                totalNumeros: numeros.length,
                origem: 'importacao-pdf'
            };
            if (trevos) novoCartao.trevos = trevos;
            if (mesSorte) novoCartao.mesSorte = mesSorte;
            if (recibo) novoCartao.recibo = recibo;  // v145
            const docRef = await db.collection('cartoes').add(novoCartao);
            cartoes.push({ id: docRef.id, ...novoCartao });
            chavesExistentes.add(chave);
            ok++;
        } catch (e) {
            console.error('Erro ao gravar cartão importado:', e);
            erro++;
        }
    }
    // v122: cotas de cada recibo (inclusive de jogos que já existiam —
    // reimportar um PDF antigo só completa as cotas, não duplica cartão).
    let gruposOk = 0;
    for (const rec of recibos) {
        try { await gerencialRegistrarGrupo(cfg.loteria, cfg.concurso, rec.chaves, rec.cotas, null, rec.loterica, cfg.bolao); gruposOk++; }
        catch (e) { console.error('Cotas do recibo não gravadas:', e); }
    }
    hideLoading();
    if (ok > 0) cartoesMudaram();
    showToast(`✅ ${ok} cadastrado(s)` + (dup ? ` · ${dup} já existia(m)` : '') + (datados ? ` · data/hora completada em ${datados}` : '') + (gruposOk ? ` · cotas de ${gruposOk} recibo(s) registradas` : '') + (erro ? ` · ${erro} com erro` : ''), erro ? 'warning' : 'success');

    pdfImportEstado = [];
    const inp = document.getElementById('pdfImportInput');
    if (inp) inp.value = '';
    renderImportacaoPdf();
    atualizarUIComCartoesLocais();
    mostrarImportPronto({ ok, dup, datados, erro, bolao: cfg.bolao, concurso: cfg.concurso, loteria: cfg.loteria });  // v147
}

// ============================================
// TOGGLE NÚMERO NA SELEÇÃO INDIVIDUAL
// ============================================
function toggleNumeroSelecao(numero) {
    let minNumeros, maxNumeros;
    if (loteriaAdmin === 'mega') {
        minNumeros = 6;
        maxNumeros = 20;
    } else if (loteriaAdmin === 'lotofacil') {
        minNumeros = 15;
        maxNumeros = 20;
    } else if (loteriaAdmin === 'quina') {
        minNumeros = 5;
        maxNumeros = 15;
    } else if (loteriaAdmin === 'maismilionaria') {
        minNumeros = 6;
        maxNumeros = 12;
    } else if (loteriaAdmin === 'diadesorte') {
        minNumeros = 7;
        maxNumeros = 15;
    } else if (loteriaAdmin === 'duplasena') {
        minNumeros = 6;
        maxNumeros = 15;
    } else {
        return;
    }

    const index = numerosSelecionados.indexOf(numero);
    if (index > -1) {
        numerosSelecionados.splice(index, 1);
    } else {
        if (numerosSelecionados.length >= maxNumeros) {
            showToast(`⚠️ Máximo de ${maxNumeros} números!`, 'warning');
            return;
        }
        numerosSelecionados.push(numero);
        numerosSelecionados.sort((a, b) => a - b);
    }

    atualizarGradeSelecaoVisual();
    atualizarContadorSelecao();
    atualizarPreviaSelecao();
}

// Paralelo a toggleNumeroSelecao, pra trevos (só +Milionária).
function toggleTrevoSelecao(trevo) {
    const min = 2, max = 6;
    const index = trevosSelecionados.indexOf(trevo);
    if (index > -1) {
        trevosSelecionados.splice(index, 1);
    } else {
        if (trevosSelecionados.length >= max) {
            showToast(`⚠️ Máximo de ${max} trevos!`, 'warning');
            return;
        }
        trevosSelecionados.push(trevo);
        trevosSelecionados.sort((a, b) => a - b);
    }
    atualizarGradeTrevosVisual();
    atualizarContadorTrevosSelecao();
    atualizarPreviaTrevosSelecao();
}

function atualizarGradeTrevosVisual() {
    const botoes = document.querySelectorAll('#gradeTrevosSelecao .numero-btn');
    botoes.forEach(btn => {
        const t = parseInt(btn.dataset.trevo);
        if (trevosSelecionados.includes(t)) {
            btn.classList.add('selecionado');
            btn.style.background = '#16a34a';
            btn.style.color = 'white';
            btn.style.borderColor = '#16a34a';
            btn.style.transform = 'scale(1.05)';
        } else {
            btn.classList.remove('selecionado');
            btn.style.background = 'white';
            btn.style.color = '#1e293b';
            btn.style.borderColor = '#e2e8f0';
            btn.style.transform = 'scale(1)';
        }
    });
}

function atualizarContadorTrevosSelecao() {
    const contador = document.getElementById('contadorTrevosSelecao');
    if (!contador) return;
    const n = trevosSelecionados.length;
    const faltam = n < 2 ? ` (mínimo 2)` : '';
    contador.textContent = `${n} trevo${n === 1 ? '' : 's'} selecionado${n === 1 ? '' : 's'}${faltam}`;
    contador.style.color = n >= 2 ? '#16a34a' : '#ef4444';
}

function atualizarPreviaTrevosSelecao() {
    const previa = document.getElementById('previaTrevosSelecionados');
    if (!previa) return;
    if (trevosSelecionados.length === 0) {
        previa.innerHTML = '<span style="color: #94a3b8; font-size: 12px;">Nenhum trevo selecionado</span>';
        return;
    }
    previa.innerHTML = trevosSelecionados.map(t =>
        `<span style="display:inline-block;background:#dcfce7;color:#166534;border-radius:50%;padding:4px 9px;font-size:12px;font-weight:700;">🍀${t.toString().padStart(2,'0')}</span>`
    ).join('');
}

// ============================================
// ATUALIZAR GRADE VISUAL DA SELEÇÃO
// ============================================
function atualizarGradeSelecaoVisual() {
    const botoes = document.querySelectorAll('#gradeSelecaoIndividual .numero-btn');
    botoes.forEach(btn => {
        const num = parseInt(btn.dataset.numero);
        if (numerosSelecionados.includes(num)) {
            btn.classList.add('selecionado');
            btn.style.background = '#0071e3';
            btn.style.color = 'white';
            btn.style.borderColor = '#0071e3';
            btn.style.transform = 'scale(1.05)';
        } else {
            btn.classList.remove('selecionado');
            btn.style.background = 'white';
            btn.style.color = '#1e293b';
            btn.style.borderColor = '#e2e8f0';
            btn.style.transform = 'scale(1)';
        }
    });
}

// ============================================
// ATUALIZAR CONTADOR DA SELEÇÃO
// ============================================
function atualizarContadorSelecao() {
    const contador = document.getElementById('contadorSelecao');
    if (contador) {
        let minNumeros, maxNumeros;
        if (loteriaAdmin === 'mega') {
            minNumeros = 6;
            maxNumeros = 20;
        } else if (loteriaAdmin === 'lotofacil') {
            minNumeros = 15;
            maxNumeros = 20;
        } else if (loteriaAdmin === 'quina') {
            minNumeros = 5;
            maxNumeros = 15;
        } else if (loteriaAdmin === 'maismilionaria') {
            minNumeros = 6;
            maxNumeros = 12;
        } else if (loteriaAdmin === 'diadesorte') {
            minNumeros = 7;
            maxNumeros = 15;
        } else if (loteriaAdmin === 'duplasena') {
            minNumeros = 6;
            maxNumeros = 15;
        } else {
            return;
        }
        const cor = numerosSelecionados.length >= minNumeros ? '#10b981' : '#0071e3';
        contador.textContent = `${numerosSelecionados.length} números selecionados (mínimo ${minNumeros})`;
        contador.style.color = cor;
    }
}

// ============================================
// ATUALIZAR PRÉVIA DA SELEÇÃO
// ============================================
function atualizarPreviaSelecao() {
    const previa = document.getElementById('previaNumerosSelecionados');
    if (!previa) return;
    
    if (numerosSelecionados.length === 0) {
        previa.innerHTML = '<span style="color: #94a3b8; font-size: 12px;">Nenhum número selecionado</span>';
        return;
    }
    
    let html = '';
    for (const n of numerosSelecionados) {
        html += `<span class="numero-cartao-badge numero-cartao-badge-sm numero-cartao-badge-accent">${n.toString().padStart(2, '0')}</span>`;
    }
    previa.innerHTML = html;
}

// ============================================
// PREENCHER A SELEÇÃO POR TEXTO — alternativa a clicar número por número
// ============================================
function preencherSelecaoPorTexto() {
    const input = document.getElementById('numerosTextoSelecao');
    if (!input) return;
    const regras = regrasLoteria(loteriaAdmin);
    if (!regras) { showToast('⚠️ Loteria não reconhecida!', 'error'); return; }

    const { numeros, erro } = parseNumerosTexto(input.value, regras);
    if (erro) { showToast('❌ ' + erro, 'error'); return; }

    numerosSelecionados = numeros;
    atualizarGradeSelecaoVisual();
    atualizarContadorSelecao();
    atualizarPreviaSelecao();
    input.value = '';
    showToast(`✅ ${numeros.length} números preenchidos — confira a grade e clique em Adicionar`, 'success');
}

// Paralelo a preencherSelecaoPorTexto, pros trevos (só +Milionária).
function preencherTrevosPorTexto() {
    const input = document.getElementById('trevosTextoSelecao');
    if (!input) return;
    const regras = regrasLoteria(loteriaAdmin);
    if (!regras || !regras.trevos) { showToast('⚠️ Essa loteria não usa trevos!', 'error'); return; }

    const { trevos, erro } = parseTrevosTexto(input.value, regras.trevos);
    if (erro) { showToast('❌ ' + erro, 'error'); return; }

    trevosSelecionados = trevos;
    atualizarGradeTrevosVisual();
    atualizarContadorTrevosSelecao();
    atualizarPreviaTrevosSelecao();
    input.value = '';
    showToast(`✅ ${trevos.length} trevos preenchidos`, 'success');
}

// ============================================
// ATUALIZAR TOTAL DE CARTÕES DA SELEÇÃO
// ============================================
function atualizarTotalCartoesSelecao() {
    const el = document.getElementById('totalCartoesSelecao');
    if (el) el.textContent = todosCartoesSelecao.length || 1;
}

// ============================================
// NAVEGAÇÃO ENTRE CARTÕES DA SELEÇÃO
// ============================================
function navegarSelecao(direcao) {
    const total = todosCartoesSelecao.length || 1;
    cartaoAtualSelecao += direcao;
    if (cartaoAtualSelecao < 0) cartaoAtualSelecao = total - 1;
    if (cartaoAtualSelecao >= total) cartaoAtualSelecao = 0;
    
    const elAtual = document.getElementById('cartaoSelecaoAtual');
    const elTotal = document.getElementById('totalCartoesSelecao');
    if (elAtual) elAtual.textContent = cartaoAtualSelecao + 1;
    if (elTotal) elTotal.textContent = total;
    
    if (todosCartoesSelecao.length > 0 && cartaoAtualSelecao < todosCartoesSelecao.length) {
        const cartao = todosCartoesSelecao[cartaoAtualSelecao];
        numerosSelecionados = [...cartao.numeros];
        atualizarGradeSelecaoVisual();
        atualizarContadorSelecao();
        atualizarPreviaSelecao();
        if (loteriaAdmin === 'maismilionaria') {
            trevosSelecionados = [...(cartao.trevos || [])];
            atualizarGradeTrevosVisual();
            atualizarContadorTrevosSelecao();
            atualizarPreviaTrevosSelecao();
        }
        const selMes = document.getElementById('mesSorteSelecao');
        if (selMes && loteriaAdmin === 'diadesorte') selMes.value = cartao.mesSorte ? String(cartao.mesSorte) : '';
    } else {
        numerosSelecionados = [];
        atualizarGradeSelecaoVisual();
        atualizarContadorSelecao();
        atualizarPreviaSelecao();
        if (loteriaAdmin === 'maismilionaria') {
            trevosSelecionados = [];
            atualizarGradeTrevosVisual();
            atualizarContadorTrevosSelecao();
            atualizarPreviaTrevosSelecao();
        }
    }
}

// ============================================
// VERIFICAÇÃO DE DUPLICADO EM TEMPO REAL
// ============================================
// Antes só existia "🔁 Verificar Duplicados" (manual, depois do fato) —
// achado real: um lote de cartões da Mega no concurso 3054 foi salvo
// duas vezes sem o usuário perceber (5 cartões idênticos entraram 2x
// cada), e só apareceu horas depois ao conferir o "Potencial do Bolão".
// Agora todo cadastro individual (grade ou texto) checa ANTES de salvar
// e bloqueia de vez — não é aviso pra ignorar, é bloqueio mesmo, a
// pedido do usuário ("não deveria deixar em hipótese alguma").
// Escopo: mesma loteria + mesmo concurso + mesmo bolão — dois bolões
// diferentes baterem nos mesmos números por acaso não é erro; dentro do
// mesmo bolão, é.
// trevosOrdenados opcional — só a +Milionária passa. Na +Milionária, os
// MESMOS números com trevos DIFERENTES são apostas diferentes de
// verdade (não duplicado) — por isso a chave inclui trevos quando vêm.
async function existeCartaoDuplicado(tipo, concurso, bolao, numerosOrdenados, trevosOrdenados = null, mesSorte = null) {
    try {
        const snapshot = await db.collection('cartoes')
            .where('tipo', '==', tipo)
            .where('concurso', '==', concurso)
            .where('bolao', '==', bolao)
            .get();
        // Dia de Sorte: mesmas dezenas com outro Mês da Sorte é outra aposta.
        const chave = numerosOrdenados.join(',') + (trevosOrdenados ? '|' + trevosOrdenados.join(',') : '')
            + (mesSorte ? '|m' + mesSorte : '');
        for (const doc of snapshot.docs) {
            const d = doc.data();
            if (!d.numeros) continue;
            const chaveExistente = d.numeros.slice().sort((a, b) => a - b).join(',')
                + (trevosOrdenados ? '|' + (d.trevos || []).slice().sort((a, b) => a - b).join(',') : '')
                + (mesSorte ? '|m' + (d.mesSorte || '') : '');
            if (chaveExistente === chave) return true;
        }
        return false;
    } catch (error) {
        console.error('Erro ao verificar duplicado:', error);
        return false; // falha na checagem não deve travar o cadastro
    }
}

// ============================================
// ADICIONAR CARTÃO ATUAL DA SELEÇÃO
// ============================================
async function adicionarCartaoSelecaoAtual() {
    if (!(await confirmarNomeBolao(document.getElementById('bolaoIndividualSelecao').value))) return;  // v155
    const concurso = document.getElementById('concursoIndividualSelecao').value;
    const bolao = document.getElementById('bolaoIndividualSelecao').value || 'Bolão Seleção';
    const tipoParticipacao = document.getElementById('tipoCartaoIndividualSelecao').value;
    
    if (!concurso) {
        showToast('⚠️ Informe o concurso!', 'warning');
        return;
    }
    
    if (numerosSelecionados.length === 0) {
        showToast('⚠️ Selecione pelo menos um número!', 'warning');
        return;
    }
    
    let minNumeros, maxNumeros, maxValor, label;
    if (loteriaAdmin === 'mega') {
        minNumeros = 6;
        maxNumeros = 20;
        maxValor = 60;
        label = 'MEGA-SENA';
    } else if (loteriaAdmin === 'lotofacil') {
        minNumeros = 15;
        maxNumeros = 20;
        maxValor = 25;
        label = 'LOTOFÁCIL';
    } else if (loteriaAdmin === 'quina') {
        minNumeros = 5;
        maxNumeros = 15;
        maxValor = 80;
        label = 'QUINA';
    } else if (loteriaAdmin === 'maismilionaria') {
        minNumeros = 6;
        maxNumeros = 12;
        maxValor = 50;
        label = '+MILIONÁRIA';
    } else if (loteriaAdmin === 'diadesorte') {
        minNumeros = 7;
        maxNumeros = 15;
        maxValor = 31;
        label = 'DIA DE SORTE';
    } else if (loteriaAdmin === 'duplasena') {
        minNumeros = 6;
        maxNumeros = 15;
        maxValor = 50;
        label = 'DUPLA SENA';
    } else {
        showToast('⚠️ Loteria não reconhecida!', 'error');
        return;
    }

    if (numerosSelecionados.length < minNumeros) {
        showToast(`❌ ${label}: mínimo ${minNumeros} números!`, 'error');
        return;
    }

    if (numerosSelecionados.length > maxNumeros) {
        showToast(`❌ ${label}: máximo ${maxNumeros} números!`, 'error');
        return;
    }

    // +Milionária exige trevos também (2 a 6) — sem isso o cartão fica
    // incompleto, impossível de conferir prêmio de verdade depois.
    let trevos = null;
    if (loteriaAdmin === 'maismilionaria') {
        if (trevosSelecionados.length < 2) {
            showToast('❌ +MILIONÁRIA: mínimo 2 trevos!', 'error');
            return;
        }
        if (trevosSelecionados.length > 6) {
            showToast('❌ +MILIONÁRIA: máximo 6 trevos!', 'error');
            return;
        }
        trevos = [...trevosSelecionados].sort((a, b) => a - b);
    }

    // Dia de Sorte exige o Mês da Sorte (sem ele não dá pra conferir o prêmio do mês)
    let mesSorte = null;
    if (loteriaAdmin === 'diadesorte') {
        mesSorte = _mesSorteDoCampo('mesSorteSelecao');
        if (!mesSorte) { showToast('❌ DIA DE SORTE: escolha o Mês da Sorte!', 'error'); return; }
    }

    const numeros = [...numerosSelecionados].sort((a, b) => a - b);

    if (await existeCartaoDuplicado(loteriaAdmin, concurso, bolao, numeros, trevos, mesSorte)) {
        showToast(`❌ Cartão já existe nesse bolão/concurso! Números: ${numeros.join(', ')}`, 'error');
        return;
    }

    try {
        const novoCartao = {
            concurso: concurso,
            bolao: bolao,
            numeros: numeros,
            tipo: loteriaAdmin,
            tipoParticipacao: tipoParticipacao,
            admin: true,
            dataCadastro: new Date().toISOString(),
            totalNumeros: numeros.length
        };
        if (trevos) novoCartao.trevos = trevos;
        if (mesSorte) novoCartao.mesSorte = mesSorte;
        const docRef = await db.collection('cartoes').add(novoCartao);
        cartoes.push({ id: docRef.id, ...novoCartao });
        cartoesMudaram();
        showToast(`✅ Cartão #${todosCartoesSelecao.length + 1} adicionado à ${label}!`, 'success');

        todosCartoesSelecao.push({
            concurso: concurso,
            bolao: bolao,
            numeros: numeros,
            trevos: trevos,
            mesSorte: mesSorte,
            tipo: loteriaAdmin,
            tipoParticipacao: tipoParticipacao
        });

        numerosSelecionados = [];
        atualizarGradeSelecaoVisual();
        atualizarContadorSelecao();
        atualizarPreviaSelecao();
        if (loteriaAdmin === 'maismilionaria') {
            trevosSelecionados = [];
            atualizarGradeTrevosVisual();
            atualizarContadorTrevosSelecao();
            atualizarPreviaTrevosSelecao();
        }
        atualizarTotalCartoesSelecao();

        atualizarUIComCartoesLocais();
    } catch (error) {
        console.error('Erro:', error);
        showToast('❌ Erro ao adicionar', 'error');
    }
}

// ============================================
// LIMPAR TODOS OS CARTÕES DA SELEÇÃO
// ============================================
function limparTodosCartoesSelecao() {
    if (!confirm('⚠️ ATENÇÃO!\n\nLimpar todos os cartões da seleção?\n\nEsta ação NÃO pode ser desfeita!')) return;
    todosCartoesSelecao = [];
    cartaoAtualSelecao = 0;
    numerosSelecionados = [];
    atualizarGradeSelecaoVisual();
    atualizarContadorSelecao();
    atualizarPreviaSelecao();
    atualizarTotalCartoesSelecao();
    showToast('🧹 Todos os cartões limpos!', 'info');
}

// ============================================
// PIX CONFIG
// ============================================
async function carregarPixConfig() {
    try {
        const doc = await db.collection('config_geral').doc('pix').get();
        const pix = doc.exists ? doc.data().chave : '';
        document.getElementById('pixConfig').value = pix;
    } catch(e) { console.log('Erro ao carregar PIX:', e); _bootFalhou('carregarPixConfig'); }
}

async function salvarPixConfig() {
    const pix = document.getElementById('pixConfig').value;
    await db.collection('config_geral').doc('pix').set({ chave: pix });
    showToast('✅ Chave PIX salva!', 'success');
}

// Badge "X cartões" na barra superior (visível em TODAS as seções,
// inclusive o Dashboard) — achado real (Rodada 92, usuário mandou
// print): 3 lugares diferentes escreviam nele, todos com
// `cartoes.filter(c => c.tipo === loteriaAdmin).length` (contagem só da
// loteria selecionada no Cadastro/Cartões, que começa em 'mega'), não o
// total de verdade. Por estar na barra GLOBAL, ao lado do botão Sair,
// parecia "o total do sistema" mas na prática mudava sozinho conforme
// qual loteria alguém tivesse clicado por último lá em Cadastro — e
// nunca batia com o card "Total de Cartões" do Dashboard (esse sim
// sempre foi o total real). Unificado numa função só, sempre com o
// total verdadeiro — mesmo número em todo lugar do admin, sem exceção.
function atualizarBadgeTotalCartoes() {
    const el = document.getElementById('totalCartoes');
    if (el) el.innerHTML = `📊 ${cartoes.length} cartões`;
}

// ============================================
// CARREGAR DADOS ADMIN
// ============================================
// meta/cartoes_indice é a referência de leitura barata: o site público
// lê só esse documento (concursos e bolões) em vez dos ~3.900 cartões,
// e o admin compara `versao` com a cópia guardada no IndexedDB.
const REF_INDICE_CARTOES = () => db.collection('meta').doc('cartoes_indice');
const CHAVE_INDICE_SUJO = 'cartoesIndiceSujo';
let _versaoCartoes = null;
let _publicandoIndice = false;
let _publicarIndiceDeNovo = false;
let _resolverCartoesProntos;
const _cartoesProntos = new Promise(resolve => { _resolverCartoesProntos = resolve; });

function montarIndiceCartoes(lista) {
    const tipos = ['mega', 'lotofacil', 'quina', 'maismilionaria', 'diadesorte', 'duplasena'];
    const ultimosConcursos = {}, concursosMap = {}, boloesMap = {};
    tipos.forEach(t => { ultimosConcursos[t] = null; concursosMap[t] = []; boloesMap[t] = {}; });
    lista.forEach(c => {
        if (!c || !c.concurso || !tipos.includes(c.tipo)) return;
        const n = parseInt(c.concurso);
        const bolao = c.bolao || 'Sem Bolão';
        if (ultimosConcursos[c.tipo] === null || n > ultimosConcursos[c.tipo]) ultimosConcursos[c.tipo] = n;
        if (!concursosMap[c.tipo].includes(n)) concursosMap[c.tipo].push(n);
        const porConcurso = boloesMap[c.tipo];
        if (!porConcurso[n]) porConcurso[n] = [];
        if (!porConcurso[n].includes(bolao)) porConcurso[n].push(bolao);
    });
    tipos.forEach(t => concursosMap[t].sort((a, b) => b - a));
    return { ultimosConcursos, concursosMap, boloesMap };
}

// v135: a tela de carregamento espera os cartões, então o cache local
// (IndexedDB) não pode travar sem fim (o Safari do iPhone às vezes não
// responde, e outra aba aberta pode bloquear). Passou de 4 s: desiste do
// cache e segue (lê do servidor / não guarda desta vez).
function _cacheComLimite(promessa) {
    return Promise.race([promessa, new Promise((_, rej) =>
        setTimeout(() => rej(new Error('cache local não respondeu em 4 s')), 4000))]);
}

function _abrirCacheCartoes() {
    return _cacheComLimite(new Promise((resolve, reject) => {
        const pedido = indexedDB.open('boloes_admin_cache', 1);
        pedido.onupgradeneeded = () => pedido.result.createObjectStore('kv');
        pedido.onsuccess = () => resolve(pedido.result);
        pedido.onerror = () => reject(pedido.error);
        pedido.onblocked = () => reject(new Error('cache local bloqueado por outra aba'));
    }));
}

async function lerCacheCartoes() {
    try {
        const banco = await _abrirCacheCartoes();
        return await _cacheComLimite(new Promise((resolve, reject) => {
            const pedido = banco.transaction('kv').objectStore('kv').get('cartoes');
            pedido.onsuccess = () => resolve(pedido.result || null);
            pedido.onerror = () => reject(pedido.error);
        }));
    } catch (e) {
        console.warn('Cache local de cartões indisponível:', e);
        return null;
    }
}

async function salvarCacheCartoes(versao) {
    try {
        const banco = await _abrirCacheCartoes();
        await _cacheComLimite(new Promise((resolve, reject) => {
            const tx = banco.transaction('kv', 'readwrite');
            tx.objectStore('kv').put({ versao, docs: cartoes }, 'cartoes');
            tx.oncomplete = resolve;
            tx.onerror = () => reject(tx.error);
        }));
    } catch (e) {
        console.warn('Não foi possível guardar o cache de cartões:', e);
    }
}

async function buscarTodosCartoesDoServidor() {
    const snapshot = await db.collection('cartoes').get();
    cartoes = [];
    snapshot.forEach(doc => cartoes.push({ id: doc.id, ...doc.data() }));
}

// Chamar sempre DEPOIS de atualizar o array `cartoes` em memória. A marca
// no localStorage garante republicar no próximo boot se a página fechar
// ou a cota acabar antes de o índice ser gravado.
function cartoesMudaram() {
    try { localStorage.setItem(CHAVE_INDICE_SUJO, '1'); } catch (e) { /* modo privado */ }
    return publicarIndiceCartoes();
}

async function publicarIndiceCartoes() {
    if (_publicandoIndice) { _publicarIndiceDeNovo = true; return; }
    _publicandoIndice = true;
    try {
        do {
            _publicarIndiceDeNovo = false;
            const atual = await REF_INDICE_CARTOES().get();
            // Outro dispositivo publicou depois da nossa leitura: a memória
            // daqui pode estar sem os cartões dele.
            if (atual.exists && atual.data().versao !== _versaoCartoes) {
                await buscarTodosCartoesDoServidor();
                atualizarUIComCartoesLocais();
            }
            const versao = Date.now();
            // v140: o set() troca o documento inteiro; a lista da vitrine
            // (que o site público usa) tem de continuar nele.
            const vitrineAtual = atual.exists ? atual.data().vitrine : null;
            await REF_INDICE_CARTOES().set({
                versao, total: cartoes.length, ...montarIndiceCartoes(cartoes), atualizadoEm: new Date(),
                ...(vitrineAtual ? { vitrine: vitrineAtual } : {})
            });
            _versaoCartoes = versao;
            await salvarCacheCartoes(versao);
        } while (_publicarIndiceDeNovo);
        try { localStorage.removeItem(CHAVE_INDICE_SUJO); } catch (e) { /* modo privado */ }
        agendarVitrine();
    } catch (e) {
        console.warn('Índice de cartões não publicado (será refeito na próxima abertura):', e);
    } finally {
        _publicandoIndice = false;
    }
}

async function obterCartoesComCache() {
    let indice = null;
    try {
        const doc = await REF_INDICE_CARTOES().get();
        indice = doc.exists ? doc.data() : null;
    } catch (e) {
        console.warn('Erro ao ler meta/cartoes_indice:', e);
    }
    let sujo = false;
    try { sujo = !!localStorage.getItem(CHAVE_INDICE_SUJO); } catch (e) { /* modo privado */ }

    if (indice && !sujo) {
        const cache = await lerCacheCartoes();
        if (cache && cache.versao === indice.versao && cache.docs.length === indice.total) {
            cartoes = cache.docs;
            _versaoCartoes = indice.versao;
            return;
        }
    }

    await buscarTodosCartoesDoServidor();
    _versaoCartoes = indice ? indice.versao : null;
    if (!indice || sujo || indice.total !== cartoes.length) {
        await publicarIndiceCartoes();
    } else {
        await salvarCacheCartoes(indice.versao);
    }
}

// ============================================
// v140: VITRINE DO SITE PÚBLICO (proteção contra cópia em massa)
// ============================================
// Pedido do usuário: no site público dá para escolher concurso e bolão e
// ver/copiar à mão, mas não puxar todos os cartões de uma vez. A coleção
// `cartoes` fica só do admin (que continua vendo tudo); o site lê 1 pacote
// por concurso em vitrine_cartoes/{loteria}_{concurso} (formato em
// vitrine-codec.js). meta/cartoes_indice.vitrine = { 'mega_3100': hash }
// diz ao site quais concursos aparecem. Só pacote com hash diferente é
// regravado. Sai do site o concurso sorteado há mais de VITRINE_DIAS dias.
const VITRINE_DIAS = 60;
const VITRINE_LIMITE_TAMANHO = 900000; // documento do Firestore: máx. 1 MiB
const REF_VITRINE = id => db.collection('vitrine_cartoes').doc(id);
let _datasConferidosPromise = null;
let _vitrineTimer = null;
let _sincronizandoVitrine = false;
let _vitrineDeNovo = false;
let vitrineStatus = null;

// 'DD/MM/AAAA' (API da Caixa) ou ISO 'AAAA-MM-DD...' -> ms; null se não der.
function _dataParaMs(texto) {
    if (!texto) return null;
    const s = String(texto).trim();
    let m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
    if (m) return Date.UTC(+m[3], +m[2] - 1, +m[1], 12);
    m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3], 12);
    return null;
}

function dataDoSorteioConferido(d) {
    if (!d) return null;
    const sorteio = _dataParaMs(d.dataSorteio);
    return sorteio !== null ? sorteio : _dataParaMs(d.dataConferencia);
}

// Quais concursos ficam no site e com quais cartões.
// datas: { 'mega_3000': ms | null } dos concursos já conferidos.
// - conferido: fica até VITRINE_DIAS dias depois do sorteio (sem data
//   legível, fica — melhor sobrar do que sumir um concurso por engano);
// - não conferido: fica, a não ser que um concurso MAIOR da mesma loteria
//   já tenha sido sorteado há mais de VITRINE_DIAS dias (cartão esquecido).
function planejarVitrine(lista, datas, agora) {
    const limite = agora - VITRINE_DIAS * 86400000;
    const velhoMax = {};
    Object.keys(datas).forEach(chave => {
        const ms = datas[chave];
        const i = chave.lastIndexOf('_');
        const tipo = chave.slice(0, i), n = parseInt(chave.slice(i + 1), 10);
        if (ms !== null && ms < limite && !(velhoMax[tipo] >= n)) velhoMax[tipo] = n;
    });
    const grupos = {};
    lista.forEach(c => {
        if (!c || !c.tipo || !c.concurso) return;
        const chave = `${c.tipo}_${String(c.concurso)}`;
        if (!grupos[chave]) grupos[chave] = { tipo: c.tipo, concurso: String(c.concurso), cartoes: [] };
        grupos[chave].cartoes.push(c);
    });
    const plano = {};
    Object.keys(grupos).forEach(chave => {
        const g = grupos[chave];
        const fica = Object.prototype.hasOwnProperty.call(datas, chave)
            ? (datas[chave] === null || datas[chave] >= limite)
            : !(velhoMax[g.tipo] >= parseInt(g.concurso, 10));
        if (fica) plano[chave] = g;
    });
    return plano;
}

function _lerDatasConferidos() {
    if (!_datasConferidosPromise) {
        _datasConferidosPromise = db.collection('resultados_conferidos').get().then(snap => {
            const datas = {};
            snap.forEach(doc => { datas[doc.id] = dataDoSorteioConferido(doc.data()); });
            return datas;
        }).catch(e => { _datasConferidosPromise = null; throw e; });
    }
    return _datasConferidosPromise;
}

function agendarVitrine(atraso = 2000) {
    clearTimeout(_vitrineTimer);
    _vitrineTimer = setTimeout(() => { sincronizarVitrine(); }, atraso);
}

async function sincronizarVitrine() {
    if (typeof VitrineCodec === 'undefined') return;
    if (_sincronizandoVitrine) { _vitrineDeNovo = true; return; }
    if (_publicandoIndice) { agendarVitrine(); return; }
    _sincronizandoVitrine = true;
    try {
        do {
            _vitrineDeNovo = false;
            await _sincronizarVitrineUmaVez();
        } while (_vitrineDeNovo);
    } catch (e) {
        console.warn('Vitrine do site público não atualizada (tenta de novo na próxima mudança ou abertura):', e);
        vitrineStatus = { erro: String((e && e.message) || e), em: new Date() };
    } finally {
        _sincronizandoVitrine = false;
    }
}

async function _sincronizarVitrineUmaVez() {
    const docIndice = await REF_INDICE_CARTOES().get();
    // Memória diferente do índice publicado (ainda carregando, ou outro
    // aparelho mudou): espera; publicarIndiceCartoes() chama de novo.
    if (!docIndice.exists || !cartoes.length || docIndice.data().total !== cartoes.length) return;
    const datas = await _lerDatasConferidos();
    const plano = planejarVitrine(cartoes, datas, Date.now());
    const antiga = docIndice.data().vitrine || {};
    const nova = {};
    const grandes = [];
    let gravados = 0;
    for (const chave of Object.keys(plano).sort()) {
        const g = plano[chave];
        const pacote = VitrineCodec.codificar(g.tipo, g.concurso, g.cartoes);
        if (pacote.d.length > VITRINE_LIMITE_TAMANHO) {
            // Não cabe num documento; o concurso que já estava no ar fica
            // com o pacote anterior em vez de sumir do site.
            grandes.push(chave);
            if (antiga[chave]) nova[chave] = antiga[chave];
            continue;
        }
        nova[chave] = pacote.h;
        if (antiga[chave] === pacote.h) continue;
        await REF_VITRINE(chave).set({ ...pacote, atualizadoEm: new Date() });
        gravados++;
    }
    const removidos = Object.keys(antiga).filter(chave => !Object.prototype.hasOwnProperty.call(nova, chave));
    if (gravados || removidos.length || Object.keys(nova).length !== Object.keys(antiga).length) {
        await REF_INDICE_CARTOES().update({ vitrine: nova, vitrineEm: new Date() });
    }
    // Apaga só depois de o índice parar de apontar para eles.
    for (const chave of removidos) await REF_VITRINE(chave).delete();
    vitrineStatus = { concursos: Object.keys(nova).length, gravados, removidos: removidos.length, grandes, em: new Date() };
    console.log(`🛡️ Vitrine do site: ${vitrineStatus.concursos} concurso(s) no ar, ${gravados} atualizado(s), ${removidos.length} retirado(s)`);
    if (grandes.length) showToast(`⚠️ Concurso grande demais para o site: ${grandes.join(', ')}`, 'warning');
}

// ============================================
// v142: CHANCES COMBINADAS (Início)
// ============================================
// Pedido do usuário: com mais de um bolão no mesmo sorteio, saber a chance
// GERAL de sena/quina/quadra dos bolões juntos. É a chance de PELO MENOS UM
// cartão de qualquer um deles acertar: a mesma conta exata do site
// (chance-exata.js) sobre a união dos cartões. Não é a soma das chances:
// sorteio em que dois bolões ganhariam juntos conta uma vez só.
// Só concursos ainda não conferidos e com 2 ou mais bolões.
const FAIXAS_CHANCE_COMBINADA = {
    mega:       { N: 60, k: 6,  faixas: [[6, 'Sena'], [5, 'Quina'], [4, 'Quadra']] },
    quina:      { N: 80, k: 5,  faixas: [[5, 'Quina'], [4, 'Quadra'], [3, 'Terno'], [2, 'Duque']] },
    lotofacil:  { N: 25, k: 15, faixas: [[15, '15 pts'], [14, '14 pts'], [13, '13 pts'], [12, '12 pts'], [11, '11 pts']] },
    diadesorte: { N: 31, k: 7,  faixas: [[7, '7 pts'], [6, '6 pts'], [5, '5 pts']] },
    duplasena:  { N: 50, k: 6,  faixas: [[6, 'Sena'], [5, 'Quina'], [4, 'Quadra'], [3, 'Terno']], sorteios: 2 },
};
const NOME_LOTERIA_CHANCE = { mega: 'Mega-Sena', quina: 'Quina', lotofacil: 'Lotofácil', diadesorte: 'Dia de Sorte', duplasena: 'Dupla Sena', maismilionaria: '+Milionária' };
const _CHANCE_ADMIN_LS = 'chanceCombinada:v1:';
let _chanceAdminWorker = null;
const _chanceAdminPendentes = new Map();
let _chancesCombinadasToken = 0;

// Concursos com 2+ bolões ainda não conferidos: [{ tipo, concurso, boloes: [[nome, cartões]] }]
function gruposChanceCombinada(lista, conferidos) {
    const porConcurso = {};
    (lista || []).forEach(c => {
        if (!c || !c.tipo || !c.concurso || !Array.isArray(c.numeros)) return;
        const chave = `${c.tipo}_${String(c.concurso)}`;
        if (conferidos && Object.prototype.hasOwnProperty.call(conferidos, chave)) return;
        const g = porConcurso[chave] || (porConcurso[chave] = { tipo: c.tipo, concurso: String(c.concurso), boloes: {} });
        const b = c.bolao || 'Sem Bolão';
        (g.boloes[b] = g.boloes[b] || []).push(c.numeros.map(Number));
    });
    return Object.values(porConcurso)
        .filter(g => Object.keys(g.boloes).length >= 2)
        .map(g => ({ tipo: g.tipo, concurso: g.concurso,
            boloes: Object.keys(g.boloes).sort((x, y) => x.localeCompare(y, 'pt-BR')).map(b => [b, g.boloes[b]]) }))
        .sort((x, y) => x.tipo.localeCompare(y.tipo) || (+x.concurso) - (+y.concurso));
}

function _chaveChanceAdmin(jogos, N, k, alvo) {
    const txt = `${N}|${k}|${alvo}|` + [...new Set(jogos.map(j => [...j].sort((a, b) => a - b).join(',')))].sort().join(';');
    let h1 = 2166136261, h2 = 5381;
    for (let i = 0; i < txt.length; i++) {
        const c = txt.charCodeAt(i);
        h1 = Math.imul(h1 ^ c, 16777619);
        h2 = (Math.imul(h2, 33) + c) | 0;
    }
    return `${alvo}|${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}|${txt.length}`;
}

// Probabilidade de 1 sorteio (Web Worker; guarda no aparelho pela chave dos cartões).
function _chanceExataAdmin(jogos, N, k, alvo) {
    const chave = _chaveChanceAdmin(jogos, N, k, alvo);
    try {
        const v = localStorage.getItem(_CHANCE_ADMIN_LS + chave);
        if (v !== null && v !== '' && isFinite(+v)) return Promise.resolve(+v);
    } catch (e) { /* modo privado */ }
    if (_chanceAdminPendentes.has(chave)) return _chanceAdminPendentes.get(chave).promessa;
    let resolver;
    const promessa = new Promise(r => { resolver = r; });
    _chanceAdminPendentes.set(chave, { promessa, resolver, args: [jogos, N, k, alvo] });
    const concluir = (ch, p) => {
        const pend = _chanceAdminPendentes.get(ch);
        _chanceAdminPendentes.delete(ch);
        try { localStorage.setItem(_CHANCE_ADMIN_LS + ch, String(p)); } catch (e) { /* cheio */ }
        if (pend) pend.resolver(p);
    };
    const naThreadPrincipal = ch => setTimeout(() => {
        const pend = _chanceAdminPendentes.get(ch);
        if (pend) concluir(ch, chanceExataUmSorteio(...pend.args));
    }, 30);
    try {
        if (typeof Worker === 'undefined') throw new Error('sem worker');
        if (!_chanceAdminWorker) {
            const src = `${_pc32.toString()}\n${chanceExataUmSorteio.toString()}\n` +
                'onmessage = function (e) { var d = e.data; postMessage({ chave: d.chave, p: chanceExataUmSorteio(d.jogos, d.N, d.k, d.alvo) }); };';
            _chanceAdminWorker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
            _chanceAdminWorker.onmessage = e => concluir(e.data.chave, e.data.p);
            _chanceAdminWorker.onerror = () => {
                _chanceAdminWorker = null;
                for (const ch of _chanceAdminPendentes.keys()) naThreadPrincipal(ch);
            };
        }
        _chanceAdminWorker.postMessage({ chave, jogos, N, k, alvo });
    } catch (e) {
        naThreadPrincipal(chave);
    }
    return promessa;
}

function formatarChanceAdmin(p) {
    if (p === null || p === undefined) return '<span class="cc-calc">calculando…</span>';
    if (p <= 0) return '0%';
    const pct = p * 100;
    const txt = pct >= 1 ? pct.toFixed(1) : pct >= 0.01 ? pct.toFixed(2) : pct >= 0.0001 ? pct.toFixed(4) : pct.toExponential(1);
    const umEm = Math.round(1 / p);
    return `${txt.replace('.', ',')}%<small>${p < 0.5 ? `1 em ${umEm.toLocaleString('pt-BR')}` : '&nbsp;'}</small>`;
}

async function carregarChancesCombinadas() {
    const box = document.getElementById('chancesCombinadas');
    if (!box) return;
    const token = ++_chancesCombinadasToken;
    let conferidos = {};
    try { conferidos = await _lerDatasConferidos(); } catch (e) { console.warn('Chances combinadas: resultados não lidos', e); }
    if (token !== _chancesCombinadasToken) return;
    const grupos = gruposChanceCombinada(cartoes, conferidos);
    if (!grupos.length) { box.innerHTML = ''; return; }
    const tarefas = [];
    const cartoesHtml = grupos.map((g, gi) => {
        const cfg = FAIXAS_CHANCE_COMBINADA[g.tipo];
        const titulo = `${NOME_LOTERIA_CHANCE[g.tipo] || g.tipo} · concurso ${escapeHtml(g.concurso)}`;
        if (!cfg) {
            return `<div class="cc-concurso"><div class="cc-titulo">${titulo}</div>
                <div class="acessos-nota">${g.boloes.length} bolões. A chance da +Milionária depende também dos trevos e não é calculada aqui.</div></div>`;
        }
        const linhas = g.boloes.map(([nome, jogos]) => ({ nome, jogos, total: false }));
        linhas.push({ nome: `Todos juntos (${g.boloes.length} bolões)`, jogos: [].concat(...g.boloes.map(b => b[1])), total: true });
        const corpo = linhas.map((l, li) => `<tr class="${l.total ? 'cc-total' : ''}"><td>${escapeHtml(l.nome)}<small>${l.jogos.length} cartões</small></td>${
            cfg.faixas.map(([alvo], fi) => {
                const id = `cc_${gi}_${li}_${fi}`;
                tarefas.push({ id, jogos: l.jogos, alvo, cfg, total: l.total });
                return `<td id="${id}">${formatarChanceAdmin(null)}</td>`;
            }).join('')}</tr>`).join('');
        return `<div class="cc-concurso"><div class="cc-titulo">${titulo}</div>
            <div class="cc-tabela-wrap"><table class="cc-tabela"><tr><th>Bolão</th>${cfg.faixas.map(([alvo, nome]) => `<th>${nome}${alvo < cfg.k ? ' ou +' : ''}</th>`).join('')}</tr>${corpo}</table></div></div>`;
    }).join('');
    box.innerHTML = `<div class="atencao-titulo">🎯 Chances combinadas (mais de um bolão no mesmo sorteio)</div>${cartoesHtml}
        <div class="acessos-nota">Chance de pelo menos um cartão acertar a faixa (ou mais), conta exata igual à do site. "Todos juntos" não é a soma das linhas: quando dois bolões acertariam no mesmo sorteio, conta uma vez só.${grupos.some(g => g.tipo === 'duplasena') ? ' Dupla Sena: considera os 2 sorteios do concurso.' : ''}</div>`;
    // "Todos juntos" primeiro (é o número pedido), depois cada bolão.
    tarefas.sort((x, y) => (y.total - x.total));
    for (const t of tarefas) {
        const p1 = await _chanceExataAdmin(t.jogos, t.cfg.N, t.cfg.k, t.alvo);
        if (token !== _chancesCombinadasToken) return;
        const p = t.cfg.sorteios === 2 ? 1 - (1 - p1) ** 2 : p1;
        const el = document.getElementById(t.id);
        if (el) el.innerHTML = formatarChanceAdmin(p);
    }
}

// ============================================
// v140: ACESSOS AO SITE PÚBLICO
// ============================================
// O site grava em visitas_site/{AAAA-MM-DD} só contadores (total, por hora
// e por página) — nenhum dado pessoal. Aparelho onde o admin entrou recebe
// a marca abaixo e não é contado (contador-visitas.js).
const CHAVE_NAO_CONTAR_VISITA = 'naoContarVisita';

function diaSaoPaulo(ms) {
    const p = {};
    new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' })
        .formatToParts(new Date(ms)).forEach(x => { p[x.type] = x.value; });
    return `${p.year}-${p.month}-${p.day}`;
}

// dias: [{ dia, total, horas: { '00': n, ... } }], hoje primeiro (8 dias).
function resumirAcessos(dias) {
    const hoje = dias[0] ? dias[0].total : 0;
    const ontem = dias[1] ? dias[1].total : 0;
    const anteriores = dias.slice(1, 8).map(d => d.total);
    const media = anteriores.length ? anteriores.reduce((s, n) => s + n, 0) / anteriores.length : 0;
    const semana = dias.slice(0, 7).reduce((s, d) => s + d.total, 0);
    let horaPico = null;
    const horas = (dias[0] && dias[0].horas) || {};
    Object.keys(horas).forEach(h => { if (horas[h] > 0 && (horaPico === null || horas[h] > horas[horaPico])) horaPico = h; });
    const pico = hoje >= 30 && hoje > 3 * Math.max(media, 5);
    return { hoje, ontem, semana, media, horaPico, horaPicoTotal: horaPico === null ? 0 : horas[horaPico], pico };
}

async function carregarAcessosSite() {
    const box = document.getElementById('acessosSite');
    if (!box) return;
    const agora = Date.now();
    const nomes = [];
    for (let i = 0; i < 8; i++) nomes.push(diaSaoPaulo(agora - i * 86400000));
    let dias;
    try {
        const docs = await Promise.all(nomes.map(n => db.collection('visitas_site').doc(n).get()));
        dias = docs.map((doc, i) => {
            const d = doc.exists ? doc.data() : {};
            const horas = {};
            Object.keys(d).forEach(k => { if (/^h\d{2}$/.test(k)) horas[k.slice(1)] = d[k] || 0; });
            return { dia: nomes[i], total: d.total || 0, horas };
        });
    } catch (e) {
        console.warn('Contador de acessos indisponível:', e);
        box.innerHTML = '<div class="atencao-titulo">Acessos ao site público</div>'
            + '<div class="acessos-nota">Contador ainda não disponível (regras do Firebase).</div>';
        return;
    }
    const r = resumirAcessos(dias);
    const semana = dias.slice(0, 7).reverse();
    const maior = Math.max(1, ...semana.map(d => d.total));
    const rotulo = dia => { const [, m, d] = dia.split('-'); return `${d}/${m}`; };
    box.innerHTML = `
        <div class="atencao-titulo">Acessos ao site público</div>
        <div class="acessos-numeros">
            <div><b>${r.hoje}</b><span>hoje</span></div>
            <div><b>${r.ontem}</b><span>ontem</span></div>
            <div><b>${r.semana}</b><span>últimos 7 dias</span></div>
        </div>
        <div class="acessos-barras">${semana.map(d => `
            <div class="acessos-dia" title="${rotulo(d.dia)}: ${d.total} acesso(s)">
                <div class="acessos-coluna"><div style="height:${Math.round(d.total / maior * 100)}%"></div></div>
                <small>${d.total}</small><span>${rotulo(d.dia)}</span>
            </div>`).join('')}
        </div>
        ${r.horaPico !== null ? `<div class="acessos-nota">Hora com mais acessos hoje: ${parseInt(r.horaPico, 10)}h (${r.horaPicoTotal})</div>` : ''}
        ${r.pico ? `<div class="acessos-alerta">📈 Movimento fora do normal hoje: ${r.hoje} acessos (média ${r.media.toFixed(1).replace('.', ',')} por dia)</div>` : ''}
        <div class="acessos-nota">Conta só dia, hora e página, sem dado pessoal. Este aparelho não entra na contagem.
        Cópia feita direto no banco, sem abrir o site, não aparece aqui: veja Firebase Console › Firestore › Uso.</div>`;
    window._alertaAcessos = r.pico ? `Movimento fora do normal no site hoje (${r.hoje} acessos)` : null;
    if (typeof atualizarResumoMenu === 'function') atualizarResumoMenu();
}

// v107: as telas de bolões (Gestão, Participantes, Pagamentos, Inscrições)
// liam a coleção `participantes` inteira cada uma por conta própria, ~5
// vezes a cada abertura do admin. Agora é 1 leitura compartilhada por
// carregamento; forcar=true relê (excluir bolão, abrir Inscrições).
let _boloesPromise = null;
function obterBoloesPublicados(forcar = false) {
    if (forcar || !_boloesPromise) {
        _boloesPromise = db.collection('participantes').get().then(snap => {
            const lista = [];
            snap.forEach(doc => lista.push({ id: doc.id, ...doc.data() }));
            boloes = lista;
            return lista;
        }).catch(e => { _boloesPromise = null; throw e; });
    }
    return _boloesPromise;
}

async function carregarDadosAdmin() {
    try {
        await obterCartoesComCache();

        try {
            await obterBoloesPublicados();
            console.log(`✅ ${boloes.length} bolões carregados`);
            atualizarResumoBoloesAtivos();
            atualizarListaBoloesCadastro();  // v146
            carregarNomesCertos();  // v158
        } catch (e) {
            console.log('⚠️ Nenhum bolão encontrado:', e);
            _bootFalhou('carregarDadosAdmin');
            boloes = [];
        }
        
        exibirCartoesAdmin();
        carregarConcursosAdmin();
        atualizarDashboardAdmin();
        atualizarBadgeTotalCartoes();
        carregarOtimizadorCotas();
        atualizarPainelConferencia();
        showToast('✅ Dados carregados!', 'success');
        // v140: pacotes da vitrine do site público, depois de tudo na tela.
        agendarVitrine(1500);
        // v142: chances combinadas no Início (conta pesada: Web Worker)
        setTimeout(() => carregarChancesCombinadas(), 2500);

    } catch (error) {
        console.error('Erro:', error);
        _bootFalhou('carregarDadosAdmin');
        showToast('❌ Erro ao carregar: ' + error.message, 'error');
    } finally {
        _resolverCartoesProntos();
    }
}

// Atualiza a tela com o array `cartoes` que já está em memória, sem
// reler a coleção inteira do Firestore de novo. Achado real (cota
// estourada num dia de cadastro em massa): salvar UM cartão e chamar
// carregarDadosAdmin() em seguida relia a coleção INTEIRA (centenas de
// documentos) — quem cadastra cartão a cartão (colar texto, clicar
// Adicionar repetidas vezes) multiplicava isso por cada clique. Usar
// isto no lugar de carregarDadosAdmin() sempre que já sabemos
// localmente o que mudou (acabamos de criar/editar o documento).
function atualizarUIComCartoesLocais() {
    exibirCartoesAdmin();
    carregarConcursosAdmin();
    atualizarDashboardAdmin();
    atualizarPainelConferencia();
}

// ============================================
// CONFERÊNCIA — seção própria (03/11): conferir ≠ publicar
// ============================================
// Pedido do usuário: antes, conferir já liberava pro público na hora —
// 1 ação só. Agora são 2 momentos: conferir (privado, só o admin vê) e
// publicar (quando ele decidir, separadamente). O campo `publicado`
// (novo) controla isso — ver firestore.rules. O mecanismo antigo
// (config_geral/conferencia_bloqueio, travando o 1º `create` público)
// foi removido: confirmado que o site público não grava mais nesta
// coleção há tempo (só lê), então só o admin cria esses docs — a trava
// virou redundante, o `publicado` já resolve tudo.

// Loteria selecionada no filtro da aba Conferência — achado real do
// usuário (07/11): a 1ª versão só mostrava o concurso MAIS RECENTE de
// cada loteria, sem filtro nem jeito de ver/gerenciar concursos mais
// antigos. Separado de `loteriaAdmin` de propósito (é um filtro
// independente, não precisa ficar sincronizado com a aba Cartões).
let loteriaFiltroConferencia = 'mega';

function setLoteriaConferencia(loteria) {
    loteriaFiltroConferencia = loteria;
    ['Mega', 'Lotofacil', 'Quina', 'Milionaria', 'DiaDeSorte', 'DuplaSena'].forEach(suf => {
        const btn = document.getElementById('confBtn' + suf);
        if (btn) {
            btn.classList.remove('active');
            btn.style.transform = 'scale(1)';
            btn.style.filter = 'brightness(1)';
            btn.style.boxShadow = 'none';
        }
    });
    const idPorLoteria = { mega: 'confBtnMega', lotofacil: 'confBtnLotofacil', quina: 'confBtnQuina', maismilionaria: 'confBtnMilionaria', diadesorte: 'confBtnDiaDeSorte', duplasena: 'confBtnDuplaSena' };
    const btnAtivo = document.getElementById(idPorLoteria[loteria]);
    if (btnAtivo) {
        btnAtivo.classList.add('active');
        btnAtivo.style.transform = 'scale(0.98)';
        btnAtivo.style.filter = 'brightness(0.9)';
        btnAtivo.style.boxShadow = 'inset 0 2px 4px rgba(0,0,0,0.1)';
    }
    atualizarPainelConferencia();
    if (typeof _consVisivel !== 'undefined' && _consVisivel) abrirConsolidado(true);
}

// Pra loteria filtrada: pega TODOS os concursos distintos cadastrados
// (array `cartoes` já em memória, sem query nova) e busca o status de
// TODOS eles numa leitura só (1 query filtrada por loteria, não 1
// leitura por concurso — achado das Rodadas 123/124/126: ler por item
// escala mal e já bateu em 429 antes). Desenha 1 card por concurso,
// mais recente primeiro.
async function atualizarPainelConferencia() {
    const container = document.getElementById('painelConferencia');
    if (!container) return;

    const nomes = { mega: '🎯 Mega-Sena', lotofacil: '🍀 Lotofácil', quina: '⭐ Quina', maismilionaria: '🌟 +Milionária', diadesorte: '📅 Dia de Sorte', duplasena: '🎲 Dupla Sena' };
    const loteria = loteriaFiltroConferencia;

    const concursos = [...new Set(cartoes.filter(c => c.tipo === loteria).map(c => c.concurso))]
        .filter(c => c)
        .sort((a, b) => parseInt(b, 10) - parseInt(a, 10));

    if (concursos.length === 0) {
        container.innerHTML = `<div class="card" style="background:#f8fafc; border:1px solid #e2e8f0;"><div style="font-size:13px; color:#64748b;">Nenhum cartão de ${nomes[loteria]} cadastrado ainda.</div></div>`;
        return;
    }

    let dadosPorConcurso = {};
    try {
        const snap = await db.collection('resultados_conferidos').where('loteria', '==', loteria).get();
        snap.forEach(doc => { dadosPorConcurso[doc.data().concurso] = doc.data(); });
    } catch (e) {
        console.warn('Erro ao checar resultados_conferidos:', e);
    }

    let html = '';
    for (const concurso of concursos) {
        const dados = dadosPorConcurso[concurso] && dadosPorConcurso[concurso].conferido === true
            ? dadosPorConcurso[concurso] : null;

        if (!dados) {
            html += `
                <div class="card" style="background:#fff7ed; border:1px solid #fdba74;">
                    <div class="card-header" style="color:#9a3412;">${nomes[loteria]} — concurso ${concurso}</div>
                    <div style="font-size:13px; color:#9a3412; margin-bottom:10px;">⏳ Ainda não conferido.</div>
                    <button class="btn btn-warning btn-block" data-conferir="${loteria}:${concurso}">✅ CONFERIR AGORA</button>
                </div>`;
        } else if (!dados.publicado) {
            html += `
                <div class="card" style="background:#eff6ff; border:1px solid #93c5fd;">
                    <div class="card-header" style="color:#1e40af;">${nomes[loteria]} — concurso ${concurso}</div>
                    <div style="font-size:13px; color:#1e40af; margin-bottom:10px;">
                        🔒 Conferido por você, só você vê. O público ainda não tem acesso.
                    </div>
                    ${melhorResultadoAdminHtml(loteria, concurso, dados)}
                    <button class="btn btn-block" style="margin-top:10px; background:#0071e3; color:white;" data-publicar="${loteria}:${concurso}">📢 PUBLICAR PRO PÚBLICO</button>
                </div>`;
        } else {
            const dataPub = dados.dataPublicacao && dados.dataPublicacao.toDate
                ? dados.dataPublicacao.toDate().toLocaleString('pt-BR') : '—';
            html += `
                <div class="card" style="background:#ecfdf5; border:1px solid #6ee7b7;">
                    <div class="card-header" style="color:#065f46;">${nomes[loteria]} — concurso ${concurso}</div>
                    <div style="font-size:13px; color:#065f46; margin-bottom:10px;">🔓 Publicado em ${dataPub}.</div>
                    ${melhorResultadoAdminHtml(loteria, concurso, dados)}
                    <button class="btn btn-block" style="margin-top:10px; background:transparent; color:#64748b; border:1px solid #cbd5e1;" data-despublicar="${loteria}:${concurso}">↩ Despublicar</button>
                </div>`;
        }
    }

    container.innerHTML = html;
    container.querySelectorAll('[data-conferir]').forEach(btn => {
        const [loteria, concurso] = btn.dataset.conferir.split(':');
        btn.onclick = () => conferirComoAdmin(loteria, concurso, btn);
    });
    container.querySelectorAll('[data-publicar]').forEach(btn => {
        const [loteria, concurso] = btn.dataset.publicar.split(':');
        btn.onclick = () => publicarResultado(loteria, concurso, btn);
    });
    container.querySelectorAll('[data-despublicar]').forEach(btn => {
        const [loteria, concurso] = btn.dataset.despublicar.split(':');
        btn.onclick = () => despublicarResultado(loteria, concurso, btn);
    });
}

// Monta o resumo do "melhor resultado" (maior nº de acertos) pro painel
// de conferência — pedido do usuário: ele quer ver isso no admin, não só
// descobrir olhando o site público depois de já ter liberado. Usa o
// array `cartoes` já carregado em memória (sem query nova no Firestore)
// e só a contagem de acertos (não duplica o cálculo de faixas de prêmio
// em dinheiro de calcularPremios/script.js, que é bem mais complexo e
// loteria-específico — o admin já vê os valores reais no site/Dashboard
// em seguida).
function melhorResultadoAdminHtml(loteria, concurso, dadosConferidos, bolaoFiltro = null) {
    const numeros = (dadosConferidos && dadosConferidos.numeros) || [];
    const trevos = (dadosConferidos && dadosConferidos.trevos) || null;
    const mesSorteSorteado = (dadosConferidos && dadosConferidos.mesSorte) || null;
    const numeros2 = (dadosConferidos && dadosConferidos.numeros2) || null;  // só Dupla Sena
    if (numeros.length === 0) return '';

    const cartoesDoConcurso = cartoes.filter(c => c.tipo === loteria && c.concurso === concurso
        && (bolaoFiltro === null || _nomeBolao(c.bolao) === bolaoFiltro));
    if (cartoesDoConcurso.length === 0) {
        return `<div style="font-size:12px; color:#64748b;">Nenhum cartão cadastrado pra este concurso ainda.</div>`;
    }

    const comAcertos = cartoesDoConcurso.map(c => {
        const acertos1 = (c.numeros || []).filter(n => numeros.includes(n)).length;
        const acertos2 = numeros2 ? (c.numeros || []).filter(n => numeros2.includes(n)).length : 0;
        const acertos = Math.max(acertos1, acertos2);
        const acertosTrevo = trevos ? (c.trevos || []).filter(t => trevos.includes(t)).length : 0;
        const acertouMes = !!(mesSorteSorteado && c.mesSorte === mesSorteSorteado);
        return { ...c, acertos, acertos1, acertos2, acertosTrevo, acertouMes };
    }).sort((a, b) => (b.acertos - a.acertos) || (b.acertosTrevo - a.acertosTrevo));

    const melhor = comAcertos[0];
    // Achado real do usuário: "empatados nesse topo" só dizia QUANTOS
    // cartões empataram, não QUAIS — pediu pra mostrar o código e os
    // números de cada um. Pega todos os cartões no topo (mesmo acertos
    // E mesmos acertos de trevo, quando a loteria tem trevo).
    const empatadosNoTopo = comAcertos.filter(c =>
        c.acertos === melhor.acertos && c.acertosTrevo === melhor.acertosTrevo);

    const numerosHtml = numeros.map(n => `<span class="numero-cartao-badge"${numeros2 ? ' style="background:#10b981;color:white;"' : ''}>${n.toString().padStart(2,'0')}</span>`).join('');
    const numeros2Html = numeros2 ? numeros2.map(n => `<span class="numero-cartao-badge" style="background:#0071e3;color:white;">${n.toString().padStart(2,'0')}</span>`).join('') : '';
    const trevosHtml = trevos ? trevos.map(t => `<span class="numero-cartao-badge" style="background:#dcfce7;color:#166534;border-radius:50%;">🍀${t.toString().padStart(2,'0')}</span>`).join('') : '';

    // 1 bloco por cartão empatado no topo — código (mesmo padrão já usado
    // na lista de Cartões, "Cartão #" + últimos 6 do id do Firestore) +
    // números do cartão, com os que bateram no sorteio destacados em
    // verde (mesmo padrão visual que o site público já usa).
    // v117: Dupla Sena — 1 linha por sorteio, só com os acertos daquele
    // sorteio, e a faixa com quantos prêmios rende (achado real 19/11).
    const NOMES_FAIXA = { 6: 'SENA', 5: 'QUINA', 4: 'QUADRA', 3: 'TERNO' };
    const linhaSorteioHtml = (nums, sorteados, rotulo, cor) => {
        const a = nums.filter(n => sorteados.includes(n)).length;
        const qtd = contarPremiosPorFaixaAdmin(nums.length, a, 6)[a] || 0;
        const faixa = NOMES_FAIXA[a] ? ` · <strong>${NOMES_FAIXA[a]}</strong>${qtd > 1 ? ` (${qtd} prêmios)` : ''}` : '';
        return `<div style="margin-top:4px;"><div style="font-size:11px; font-weight:600; color:${cor};">${rotulo}: ${a} acerto${a === 1 ? '' : 's'}${faixa}</div><div>${nums.map(n => {
            const ac = sorteados.includes(n);
            return `<span style="display:inline-block; padding:4px 8px; margin:2px; border-radius:6px; font-family:monospace; font-size:12px; font-weight:${ac ? '700' : '400'}; background:${ac ? cor : '#e2e8f0'}; color:${ac ? 'white' : '#334155'};">${n.toString().padStart(2,'0')}</span>`;
        }).join('')}</div></div>`;
    };
    // Resumo de prêmios por sorteio: quantos prêmios e em quantos cartões.
    let resumoDuplaHtml = '';
    if (numeros2) {
        const linhas = [[numeros, '1º sorteio', '#10b981'], [numeros2, '2º sorteio', '#0071e3']].map(([sorteados, rotulo, cor]) => {
            const partes = [6, 5, 4, 3].map(j => {
                let premiosJ = 0, cartoesJ = 0;
                for (const c of cartoesDoConcurso) {
                    const a = (c.numeros || []).filter(n => sorteados.includes(n)).length;
                    const q = a >= j ? (contarPremiosPorFaixaAdmin((c.numeros || []).length, a, 6)[j] || 0) : 0;
                    if (q) { premiosJ += q; cartoesJ++; }
                }
                return premiosJ ? `${premiosJ} ${NOMES_FAIXA[j].toLowerCase()}${premiosJ > 1 ? 's' : ''} em ${cartoesJ} ${cartoesJ === 1 ? 'cartão' : 'cartões'}` : '';
            }).filter(Boolean);
            return `<div><strong style="color:${cor};">${rotulo}:</strong> ${partes.length ? partes.join(' · ') : 'nenhum prêmio'}</div>`;
        }).join('');
        resumoDuplaHtml = `<div style="font-size:12px; color:#334155; background:white; border:1px solid #e2e8f0; border-radius:8px; padding:8px 10px; margin-top:8px; line-height:1.6;">
            <div style="font-weight:700; margin-bottom:2px;">🎯 Prêmios ${bolaoFiltro === null ? 'de todos os bolões' : 'deste bolão'} neste concurso</div>${linhas}
            <div style="font-size:11px; color:#64748b; margin-top:4px;">Cartão de 8 dezenas = 28 apostas simples: 4 acertos valem 6 quadras.</div></div>`;
    }

    const cartoesTopoHtml = empatadosNoTopo.map(c => {
        if (numeros2) {
            return `
            <div style="background:white; border:1px solid #e2e8f0; border-radius:8px; padding:8px 10px; margin-top:6px;">
                <div style="font-size:11px; color:#64748b;">🆔 Cartão #${c.id ? c.id.slice(-6) : '???'} — ${c.bolao || 'Sem Bolão'}</div>
                ${linhaSorteioHtml(c.numeros || [], numeros, '1º sorteio', '#10b981')}
                ${linhaSorteioHtml(c.numeros || [], numeros2, '2º sorteio', '#0071e3')}
            </div>`;
        }
        const numsCartaoHtml = (c.numeros || []).map(n => {
            // Dupla Sena: cada sorteio com sua cor (achado real 19/11 —
            // verde pra qualquer sorteio fazia quadra do 2º + 1 do 1º
            // parecer quina).
            const em1 = numeros.includes(n), em2 = !!(numeros2 && numeros2.includes(n));
            const acertou = em1 || em2;
            const fundo = em1 && em2 ? 'linear-gradient(135deg, #10b981 50%, #0071e3 50%)' : em2 ? '#0071e3' : em1 ? '#10b981' : '#e2e8f0';
            return `<span style="display:inline-block; padding:4px 8px; margin:2px; border-radius:6px; font-family:monospace; font-size:12px; font-weight:${acertou ? '700' : '400'}; background:${fundo}; color:${acertou ? 'white' : '#334155'};">${n.toString().padStart(2,'0')}</span>`;
        }).join('');
        const trevosCartaoHtml = trevos && c.trevos ? c.trevos.map(t => {
            const acertou = trevos.includes(t);
            return `<span style="display:inline-block; padding:4px 7px; margin:2px; border-radius:50%; font-family:monospace; font-size:12px; font-weight:${acertou ? '700' : '400'}; background:${acertou ? '#10b981' : '#e2e8f0'}; color:${acertou ? 'white' : '#334155'};">🍀${t}</span>`;
        }).join('') : '';
        const mesCartaoHtml = mesSorteSorteado && c.mesSorte ? _badgeMesSorte(c.mesSorte, c.mesSorte === mesSorteSorteado) : '';
        return `
            <div style="background:white; border:1px solid #e2e8f0; border-radius:8px; padding:8px 10px; margin-top:6px;">
                <div style="font-size:11px; color:#64748b; margin-bottom:4px;">🆔 Cartão #${c.id ? c.id.slice(-6) : '???'} — ${c.bolao || 'Sem Bolão'}${numeros2 ? ` · <strong style="color:#10b981;">1º sorteio: ${c.acertos1}</strong> · <strong style="color:#0071e3;">2º sorteio: ${c.acertos2}</strong>` : ''}</div>
                <div>${numsCartaoHtml}${trevosCartaoHtml}${mesCartaoHtml}</div>
            </div>`;
    }).join('');

    return `
        <div style="border-top:1px solid #cbd5e1; margin-top:4px; padding-top:10px;">
            <div style="font-size:12px; font-weight:700; color:#334155; margin-bottom:6px;">🔢 NÚMEROS SORTEADOS</div>
            ${numeros2 ? '<div style="font-size:11px; color:#64748b; margin-bottom:2px;">1º sorteio</div>' : ''}
            <div class="numeros-cartao-lista">${numerosHtml}</div>
            ${numeros2 ? `<div style="font-size:11px; color:#64748b; margin:6px 0 2px;">2º sorteio</div><div class="numeros-cartao-lista">${numeros2Html}</div>
                ${resumoDuplaHtml}` : ''}
            ${trevosHtml ? `<div class="numeros-cartao-lista" style="margin-top:4px;">${trevosHtml}</div>` : ''}
            ${mesSorteSorteado ? `<div class="numeros-cartao-lista" style="margin-top:4px;">${_badgeMesSorte(mesSorteSorteado)}</div>` : ''}
            <div style="font-size:13px; color:#334155; margin-top:10px;">
                🏆 <strong>Melhor resultado: ${melhor.acertos} acertos${trevos ? ` (+${melhor.acertosTrevo} trevo${melhor.acertosTrevo===1?'':'s'})` : ''}${numeros2 ? ' num mesmo sorteio' : ''}</strong>
                ${empatadosNoTopo.length > 1 ? `<span style="color:#64748b;"> (${empatadosNoTopo.length} cartões empatados nesse topo)</span>` : ''}
                ${mesSorteSorteado ? `<div style="margin-top:4px;">📅 Acertaram o Mês da Sorte: <strong>${comAcertos.filter(c => c.acertouMes).length}</strong> cartão(ões)</div>` : ''}
            </div>
            ${cartoesTopoHtml}
        </div>`;
}

// Busca o resultado oficial na API da Caixa e grava em
// resultados_conferidos com publicado:false (privado, só o admin vê —
// achado 03/11, ver comentário da seção). Mesma URL/formato que
// script.js usa em buscarResultadoInterno/salvarResultadoConferido;
// duplicado aqui porque admin.html não carrega script.js (páginas
// separadas, sem módulo compartilhado hoje).
async function conferirComoAdmin(loteria, concurso, btn) {
    if (btn) { btn.disabled = true; btn.textContent = '🔍 Buscando na Caixa...'; }

    try {
        let url;
        if (loteria === 'mega') url = `https://servicebus2.caixa.gov.br/portaldeloterias/api/megasena/${concurso}`;
        else if (loteria === 'lotofacil') url = `https://servicebus2.caixa.gov.br/portaldeloterias/api/lotofacil/${concurso}`;
        else if (loteria === 'maismilionaria') url = `https://servicebus2.caixa.gov.br/portaldeloterias/api/maismilionaria/${concurso}`;
        else if (loteria === 'diadesorte') url = `https://servicebus2.caixa.gov.br/portaldeloterias/api/diadesorte/${concurso}`;
        else if (loteria === 'duplasena') url = `https://servicebus2.caixa.gov.br/portaldeloterias/api/duplasena/${concurso}`;
        else url = `https://servicebus2.caixa.gov.br/portaldeloterias/api/quina/${concurso}`;

        const resp = await fetch(url);
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        const dados = await resp.json();
        const dezenas = dados.listaDezenas;
        const minLength = { mega: 6, lotofacil: 15, quina: 5, maismilionaria: 6, diadesorte: 7, duplasena: 6 }[loteria] || 5;
        // Dupla Sena: 2º sorteio vem em listaDezenasSegundoSorteio
        // (confirmado na API real em 13/11/2026, concurso 3031).
        const dezenas2 = loteria === 'duplasena' ? dados.listaDezenasSegundoSorteio : null;

        if (!dezenas || dezenas.length < minLength || (loteria === 'duplasena' && (!dezenas2 || dezenas2.length < 6))) {
            showToast(`⏳ Resultado do concurso ${concurso} ainda não saiu na Caixa`, 'warning');
            if (btn) { btn.disabled = false; btn.textContent = '✅ CONFERIR AGORA'; }
            return;
        }

        const numeros = dezenas.map(n => parseInt(n)).sort((a, b) => a - b);
        let trevos = null;
        if (loteria === 'maismilionaria') {
            const listaTrevos = dados.trevosSorteados || dados.listaTrevos || dados.dezenasTrevo || dados.trevos;
            if (listaTrevos && listaTrevos.length >= 2) {
                trevos = listaTrevos.map(t => parseInt(t)).sort((a, b) => a - b);
            }
        }

        const doc = {
            loteria, concurso, numeros,
            dataConferencia: new Date().toISOString(),
            dataSorteio: dados.dataApuracao || null,
            conferido: true,
            publicado: false,
            admin: true
        };
        if (trevos) doc.trevos = trevos;
        if (dezenas2) doc.numeros2 = dezenas2.map(n => parseInt(n)).sort((a, b) => a - b);
        // Dia de Sorte: a API devolve o mês por extenso ("Novembro") em
        // nomeTimeCoracaoMesSorte (confirmado na API real em 13/11/2026).
        if (loteria === 'diadesorte') {
            const mes = parseMesSorte(dados.nomeTimeCoracaoMesSorte);
            if (mes) doc.mesSorte = mes;
        }

        await db.collection('resultados_conferidos').doc(`${loteria}_${concurso}`).set(doc);
        try { await gerencialSalvarRateio(loteria, concurso, dados.listaRateioPremio); }
        catch (e) { console.warn('Rateio não gravado (a tela consolidada busca de novo):', e); }
        showToast(`✅ Concurso ${concurso} conferido — publique quando quiser liberar pro público.`, 'success');
        await atualizarPainelConferencia();
    } catch (error) {
        console.error('Erro ao conferir como admin:', error);
        showToast('❌ Erro ao conferir: ' + error.message, 'error');
        if (btn) { btn.disabled = false; btn.textContent = '✅ CONFERIR AGORA'; }
    }
}

// Publica pro público um resultado já conferido — 2º momento, separado
// de conferirComoAdmin (pedido do usuário 03/11). Só grava o campo
// publicado (+ a data), não reescreve o documento inteiro.
async function publicarResultado(loteria, concurso, btn) {
    if (btn) { btn.disabled = true; btn.textContent = '⏳ Publicando...'; }
    try {
        await db.collection('resultados_conferidos').doc(`${loteria}_${concurso}`).update({
            publicado: true,
            dataPublicacao: firebase.firestore.FieldValue.serverTimestamp()
        });
        showToast(`📢 Concurso ${concurso} publicado — já está visível pro público!`, 'success');
        await atualizarPainelConferencia();
    } catch (error) {
        console.error('Erro ao publicar resultado:', error);
        showToast('❌ Erro ao publicar: ' + error.message, 'error');
        if (btn) { btn.disabled = false; btn.textContent = '📢 PUBLICAR PRO PÚBLICO'; }
    }
}

// Despublica (volta pra privado) — rede de segurança pro admin corrigir
// um engano sem precisar apagar o resultado conferido.
async function despublicarResultado(loteria, concurso, btn) {
    if (!confirm('Tirar este resultado do ar pro público? Volta a ficar só visível aqui no admin.')) return;
    if (btn) { btn.disabled = true; btn.textContent = '⏳...'; }
    try {
        await db.collection('resultados_conferidos').doc(`${loteria}_${concurso}`).update({ publicado: false });
        showToast(`↩ Concurso ${concurso} despublicado — fora do ar pro público.`, 'success');
        await atualizarPainelConferencia();
    } catch (error) {
        console.error('Erro ao despublicar resultado:', error);
        showToast('❌ Erro ao despublicar: ' + error.message, 'error');
        if (btn) { btn.disabled = false; btn.textContent = '↩ Despublicar'; }
    }
}

// ============================================
// EXIBIR CARTÕES ADMIN
// ============================================
// ============================================
// v146: NOME DO BOLÃO CONFERIDO + CARTÕES SEM BOLÃO
// ============================================
// Um cartão só aparece no link de um bolão quando c.bolao é IGUAL ao título
// do bolão de participantes. Digitado à mão, um erro ("Mega da Virada Cotas"
// em vez de "Mega da Virada 2026 Cotas") deixava os cartões órfãos sem aviso.
// v157: os cartões de um bolão podem ter nome diferente do título dele
// (ex.: cartões "Mega da Virada 2026 Cotas" do bolão "Mega da Virada 2026").
// O bolão guarda esses nomes em `nomesCartoes`, sem renomear cartão nenhum
// (os links já enviados usam o nome do cartão). O desktop publica com
// PATCH só nos campos dele, então esse campo não se perde.
// Puro (testável): título + nomes ligados, sem repetir.
function nomesCartoesDoBolao(b) {
    if (!b) return [];
    const lista = [b.titulo, ...(Array.isArray(b.nomesCartoes) ? b.nomesCartoes : [])]
        .map(t => String(t || '').trim()).filter(Boolean);
    return [...new Set(lista)];
}
function titulosBoloes() {
    return (typeof boloes !== 'undefined' && Array.isArray(boloes) ? boloes : []).flatMap(nomesCartoesDoBolao);
}
// Puro (testável): bolões em ordem de parecença com o nome dos cartões
// (mesma loteria primeiro); o primeiro é a sugestão.
function sugerirBoloesParaNome(nome, lista, loteria) {
    const nn = _normNomeBolao(nome);
    return (lista || []).filter(b => b && b.titulo)
        .map(b => ({ b, nota: _similaridadeNomes(nn, _normNomeBolao(b.titulo)) + (loteria && b.loteria === loteria ? 0.05 : 0) }))
        .sort((x, y) => y.nota - x.nota || String(x.b.titulo).localeCompare(String(y.b.titulo), 'pt-BR'))
        .map(x => x.b);
}
async function ligarNomeAoBolao(nome, bolao) {
    await db.collection('participantes').doc(bolao.id).update({
        nomesCartoes: firebase.firestore.FieldValue.arrayUnion(nome)
    });
    const nomes = new Set(Array.isArray(bolao.nomesCartoes) ? bolao.nomesCartoes : []);
    nomes.add(nome);
    bolao.nomesCartoes = [...nomes];
    atualizarListaBoloesCadastro();
}
function _janelaLigarNome(nome, qtd) {
    const opcoes = sugerirBoloesParaNome(nome, boloes, loteriaAdmin);
    if (!opcoes.length) { showToast('⚠️ Nenhum bolão de participantes carregado.', 'warning'); return; }
    // v158: se o mais parecido já tem cartões com o próprio nome, os dois
    // podem ser grupos diferentes (ex.: "Mega da Virada 2026" e "... Cotas"):
    // não sugere nada, a pessoa escolhe.
    const _temGrupo = t => cartoes.some(c => String(c.bolao || '').trim() === String(t || '').trim());
    const sugere = !_temGrupo(opcoes[0].titulo);
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.6);z-index:10050;display:flex;align-items:center;justify-content:center;padding:16px';
    ov.innerHTML = `<div style="background:#fff;border-radius:18px;max-width:440px;width:100%;max-height:85vh;overflow:auto;padding:20px;box-shadow:0 20px 50px rgba(0,0,0,.3);font-size:15px;color:#0f172a">
        <div style="font-weight:700;font-size:17px;margin-bottom:6px">De qual bolão são os cartões “${escapeHtml(nome)}”?</div>
        <div style="color:#475569;margin-bottom:12px">${qtd} ${qtd === 1 ? 'cartão' : 'cartões'}. Escolha só se esses cartões pertencem mesmo ao bolão; se forem um grupo próprio, cancele e toque em “Está certo”. Nenhum cartão é renomeado: o bolão escolhido passa a reconhecer esse nome, e os links já enviados continuam valendo.</div>
        ${opcoes.map((b, i) => `<button type="button" data-ligar="${escapeHtml(b.id)}" style="display:block;width:100%;text-align:left;padding:12px 14px;margin-bottom:8px;border-radius:12px;border:1px solid ${i === 0 && sugere ? '#16a34a' : '#cbd5e1'};background:${i === 0 && sugere ? '#f0fdf4' : '#fff'};font-size:15px;color:#0f172a">${escapeHtml(b.titulo)}${i === 0 && sugere ? ' <span style="font-size:12px;color:#15803d;font-weight:700">· sugerido</span>' : ''}<span style="display:block;font-size:12px;color:#64748b">${escapeHtml(NOME_LOTERIA_CURTO[b.loteria] || b.loteria || '')}${b.cotasTotais > 0 ? ` · ${b.cotasTotais} cotas` : ''}</span></button>`).join('')}
        <button type="button" data-ligar="" style="width:100%;padding:10px;border-radius:10px;border:1px solid #cbd5e1;background:#fff;color:#334155;font-size:14px;margin-top:4px">Cancelar</button>
    </div>`;
    document.body.appendChild(ov);
    ov.addEventListener('click', async e => {
        const btn = e.target.closest('[data-ligar]');
        if (!btn) { if (e.target === ov) ov.remove(); return; }
        const id = btn.dataset.ligar;
        if (!id) return ov.remove();
        const bolao = boloes.find(x => x.id === id);
        btn.disabled = true;
        try {
            await ligarNomeAoBolao(nome, bolao);
            ov.remove();
            showToast(`✅ “${nome}” agora faz parte do bolão “${bolao.titulo}”`, 'success');
            renderAvisoOrfaos();
        } catch (err) {
            console.error('Erro ao ligar nome ao bolão:', err);
            btn.disabled = false;
            showToast('❌ Não gravou. Confira a internet e tente de novo.', 'error');
        }
    });
}
function _normNomeBolao(s) { return semAcento(String(s || '')).toLowerCase().replace(/[^a-z0-9]+/g, ''); }
function _similaridadeNomes(a, b) {
    if (a === b) return 1;
    if (a.length < 2 || b.length < 2) return 0;
    const big = s => { const m = new Map(); for (let i = 0; i < s.length - 1; i++) { const k = s.slice(i, i + 2); m.set(k, (m.get(k) || 0) + 1); } return m; };
    const A = big(a), B = big(b);
    let comum = 0;
    A.forEach((q, k) => { comum += Math.min(q, B.get(k) || 0); });
    return 2 * comum / ((a.length - 1) + (b.length - 1));
}
// Puro (testável): { status: 'vazio' | 'ok' | 'parecido' | 'novo', sugestao? }
function avaliarNomeBolao(nome, titulos) {
    const n = String(nome || '').trim();
    if (!n) return { status: 'vazio' };
    const lista = (titulos || []).map(t => String(t).trim());
    if (lista.includes(n)) return { status: 'ok' };
    const nn = _normNomeBolao(n);
    let melhor = null, nota = 0;
    for (const t of lista) { const x = _similaridadeNomes(nn, _normNomeBolao(t)); if (x > nota) { nota = x; melhor = t; } }
    if (melhor && nota >= 0.6) return { status: 'parecido', sugestao: melhor };
    return { status: 'novo' };
}
// v155: antes de gravar. Nome vazio bloqueia; nome que ainda não é bolão
// abre uma janela que CRIA o bolão na hora (página + desktop), com 1 toque.
// Devolve o nome final (string) ou null = não gravar.
const NOME_LOTERIA_CURTO = { mega: 'Mega-Sena', lotofacil: 'Lotofácil', quina: 'Quina', maismilionaria: '+Milionária', diadesorte: 'Dia de Sorte', duplasena: 'Dupla Sena', lotomania: 'Lotomania' };
// Puro (testável): mesmo id que o desktop gera (_bolao_doc_id, fallback por slug).
function idBolaoSite(titulo) {
    const s = semAcento(String(titulo || '')).replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').toLowerCase();
    return 'bolao_' + (s || 'novo');
}
// Puro (testável), v156: total de cotas digitado na janela; inteiro > 0 ou null.
function cotasDoCampo(v) {
    const n = Number(String(v ?? '').trim().replace(',', '.'));
    return Number.isInteger(n) && n > 0 && n <= 10000 ? n : null;
}
// Puro (testável), v159: o que a janela de bolão novo grava no site, no
// mesmo formato que o desktop publica (valorPorCota = valor total por
// participante; valorParcela; dataInicio AAAA-MM-DD), mais a participação
// do administrador, que o desktop lê ao trazer o bolão.
function dadosExtrasBolaoNovo(f) {
    const num = v => { const n = Number(String(v ?? '').trim().replace(',', '.')); return n > 0 ? Math.round(n * 100) / 100 : 0; };
    const out = {};
    const cotas = cotasDoCampo(f.totalCotas);
    if (cotas) { out.cotasTotais = cotas; out.cotasOcupadas = 0; }
    const vtot = num(f.valorCota);
    const vpar = num(f.valorParcela) || vtot;
    if (vpar) out.valorParcela = vpar;
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(f.dataInicio || ''))) out.dataInicio = f.dataInicio;
    if (vtot && vpar && out.dataInicio) out.parcelasTotal = Math.max(1, Math.round(vtot / vpar));
    const desc = String(f.descricao || '').trim();
    if (desc) out.descricao = desc.slice(0, 500);
    const modo = ['isento', 'paga', 'nao'].includes(f.admParticipa) ? f.admParticipa : 'nao';
    out.admParticipa = modo;
    if (modo === 'paga') {
        out.admCotas = cotasDoCampo(f.admCotas) || 1;
        out.admPagou = ['nada', 'parcela', 'tudo'].includes(f.admPagou) ? f.admPagou : 'nada';
    }
    return out;
}
async function criarBolaoNoSite(nome, loteria, campos) {
    const titulo = String(nome || '').trim();
    const f = campos || {};
    const extras = dadosExtrasBolaoNovo(f);

    const valorCota = f.valorCota;
    const base = idBolaoSite(titulo);
    let id = base;
    for (let n = 2; n < 20; n++) {
        const doc = await db.collection('participantes').doc(id).get();
        if (!doc.exists) break;
        if (String(doc.data().titulo || '').trim() === titulo) {
            // já existia: completa só o que estiver faltando lá
            const atual = doc.data(), falta = {};
            Object.entries(extras).forEach(([k, v]) => { if (atual[k] === undefined || atual[k] === '' || (k === 'cotasTotais' && !(atual[k] > 0))) falta[k] = v; });
            if (falta.cotasTotais) falta.cotasOcupadas = atual.cotasOcupadas || 0;
            if (Object.keys(falta).length) {
                await db.collection('participantes').doc(id).update(falta);
                const local = boloes.find(b => b.id === id);
                if (local) Object.assign(local, falta);
            }
            return { id, jaExistia: true };
        }
        id = `${base}_${n}`;
    }
    const dados = {
        titulo, loteria: loteria || 'mega', valorPorCota: Math.round((Number(String(valorCota ?? '').replace(',', '.')) || 0) * 100) / 100,
        dataLimite: '', admin: true, participantes: [], criadoNoSite: true, criadoEm: new Date().toISOString()
    };
    // v156/v159: cotas, parcela, início, descrição e participação do ADM
    Object.assign(dados, extras);
    await db.collection('participantes').doc(id).set(dados);
    if (!boloes.some(b => b.id === id)) boloes.push({ id, ...dados });
    atualizarListaBoloesCadastro();
    return { id, jaExistia: false };
}
function _janelaNomeBolao(n, r, loteria) {
    return new Promise(resolve => {
        const ov = document.createElement('div');
        ov.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.6);z-index:10050;display:flex;align-items:center;justify-content:center;padding:16px';
        const nomeLot = NOME_LOTERIA_CURTO[loteria] || loteria;
        const _rotNB = 'display:block;font-size:13px;color:#475569;margin-bottom:4px';
        const _campoNB = 'box-sizing:border-box;width:100%;padding:10px;font-size:16px;border:1px solid #cbd5e1;border-radius:10px;background:#fff';
        ov.innerHTML = `<div style="background:#fff;border-radius:18px;max-width:420px;width:100%;padding:20px;box-shadow:0 20px 50px rgba(0,0,0,.3);font-size:15px;color:#0f172a">
            <div style="font-weight:700;font-size:17px;margin-bottom:6px">Bolão novo: “${escapeHtml(n)}”</div>
            <div style="color:#475569;margin-bottom:14px">Ainda não existe. Crie agora e os cartões já aparecem no link do bolão; o computador recebe o bolão sozinho ao abrir.</div>
            ${r.status === 'parecido' ? `<button type="button" data-acao="sugestao" style="width:100%;padding:12px;border-radius:12px;border:1px solid #f59e0b;background:#fffbeb;color:#92400e;font-weight:600;margin-bottom:10px">Era “${escapeHtml(r.sugestao)}”? Usar este</button>` : ''}
<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px 10px;margin-bottom:10px">
                <div><label for="totalCotasNovoBolao" style="${_rotNB}">Quantas cotas</label>
                    <input type="number" inputmode="numeric" min="1" step="1" id="totalCotasNovoBolao" placeholder="ex.: 9" style="${_campoNB}"></div>
                <div><label for="valorCotaNovoBolao" style="${_rotNB}">Valor por cota (R$)</label>
                    <input type="number" inputmode="decimal" min="0" step="0.01" id="valorCotaNovoBolao" placeholder="ex.: 20" style="${_campoNB}"></div>
                <div><label for="valorParcelaNovoBolao" style="${_rotNB}">Valor da parcela (R$)</label>
                    <input type="number" inputmode="decimal" min="0" step="0.01" id="valorParcelaNovoBolao" placeholder="igual à cota" style="${_campoNB}"></div>
                <div><label for="inicioNovoBolao" style="${_rotNB}">Início</label>
                    <input type="date" id="inicioNovoBolao" value="${_hojeISO()}" style="${_campoNB}"></div>
            </div>
            <label style="${_rotNB}">Minha participação</label>
            <select id="admNovoBolao" style="${_campoNB};margin-bottom:8px">
                <option value="isento">Participo sem pagar (isento)</option>
                <option value="paga">Participo pagando</option>
                <option value="nao">Não participo deste bolão</option>
            </select>
            <div id="admPagaNovoBolao" style="display:none;grid-template-columns:1fr 1.4fr;gap:10px;margin-bottom:8px">
                <div><label for="admCotasNovoBolao" style="${_rotNB}">Minhas cotas</label>
                    <input type="number" inputmode="numeric" min="1" step="1" id="admCotasNovoBolao" value="1" style="${_campoNB}"></div>
                <div><label for="admPagouNovoBolao" style="${_rotNB}">Já paguei</label>
                    <select id="admPagouNovoBolao" style="${_campoNB}"><option value="nada">Ainda não</option><option value="parcela">1 parcela</option><option value="tudo">Tudo</option></select></div>
            </div>
            <label for="descNovoBolao" style="${_rotNB}">Descrição (opcional)</label>
            <input type="text" id="descNovoBolao" maxlength="500" placeholder="ex.: Mega da Virada, 10 jogos de 7 números" style="${_campoNB};margin-bottom:8px">
            <div style="font-size:12px;color:#64748b;margin:0 0 12px">${escapeHtml(nomeLot)} · tudo isto vai junto para o computador. Seu nome e telefone de administrador vêm do último bolão que você criou lá.</div>
            <button type="button" data-acao="criar" style="width:100%;padding:14px;border-radius:12px;border:0;background:#16a34a;color:#fff;font-weight:700;font-size:16px">➕ Criar bolão e cadastrar</button>
            <div style="display:flex;gap:8px;margin-top:10px">
                <button type="button" data-acao="semcriar" style="flex:1;padding:10px;border-radius:10px;border:1px solid #cbd5e1;background:#fff;color:#334155;font-size:13px">Gravar sem criar</button>
                <button type="button" data-acao="cancelar" style="flex:1;padding:10px;border-radius:10px;border:1px solid #cbd5e1;background:#fff;color:#334155;font-size:13px">Cancelar</button>
            </div></div>`;
        document.body.appendChild(ov);
        // última escolha de participação fica lembrada neste aparelho
        const selAdm = ov.querySelector('#admNovoBolao'), boxPaga = ov.querySelector('#admPagaNovoBolao');
        try { const ult = localStorage.getItem('adminUltimaParticipacao'); if (ult) selAdm.value = ult; } catch (e) { /* modo privado */ }
        const mostrarPaga = () => { boxPaga.style.display = selAdm.value === 'paga' ? 'grid' : 'none'; };
        selAdm.addEventListener('change', mostrarPaga); mostrarPaga();
        const fim = v => { ov.remove(); resolve(v); };
        ov.addEventListener('click', async e => {
            const b = e.target.closest('[data-acao]');
            if (!b) { if (e.target === ov) fim(null); return; }
            const acao = b.dataset.acao;
            if (acao === 'cancelar') return fim(null);
            if (acao === 'semcriar') return fim(n);
            if (acao === 'sugestao') return fim(r.sugestao);
            b.disabled = true; b.textContent = 'Criando…';
            try {
                const totalCotas = document.getElementById('totalCotasNovoBolao').value;
                if (String(totalCotas).trim() && !cotasDoCampo(totalCotas)) {
                    b.disabled = false; b.textContent = '➕ Criar bolão e cadastrar';
                    showToast('⚠️ Em "Quantas cotas", use um número inteiro, como 9.', 'warning');
                    return;
                }
                const valor = id => (document.getElementById(id) || {}).value;
                try { localStorage.setItem('adminUltimaParticipacao', valor('admNovoBolao')); } catch (e) { /* modo privado */ }
                const res = await criarBolaoNoSite(n, loteria, {
                    totalCotas, valorCota: valor('valorCotaNovoBolao'), valorParcela: valor('valorParcelaNovoBolao'),
                    dataInicio: valor('inicioNovoBolao'), descricao: valor('descNovoBolao'),
                    admParticipa: valor('admNovoBolao'), admCotas: valor('admCotasNovoBolao'), admPagou: valor('admPagouNovoBolao')
                });
                showToast(res.jaExistia ? `✅ Bolão “${n}” já existia no site` : `✅ Bolão “${n}” criado — o link já funciona`, 'success');
                fim(n);
            } catch (err) {
                console.error('Erro ao criar bolão:', err);
                b.disabled = false; b.textContent = '➕ Criar bolão e cadastrar';
                showToast('❌ Não criou o bolão — confira a internet e tente de novo.', 'error');
            }
        });
    });
}
async function confirmarNomeBolao(nome, loteria) {
    const n = String(nome || '').trim();
    const titulos = titulosBoloes();
    const r = avaliarNomeBolao(n, titulos);
    if (r.status === 'vazio') { showToast('⚠️ Escolha o bolão na lista.', 'warning'); return null; }
    if (r.status === 'ok') return n;
    const final = await _janelaNomeBolao(n, r, loteria || (typeof loteriaAdmin !== 'undefined' ? loteriaAdmin : 'mega'));
    if (final && final !== n) {
        CAMPOS_NOME_BOLAO.forEach(id => { const inp = document.getElementById(id); if (inp && inp.value.trim() === n) inp.value = final; });
    }
    if (final) CAMPOS_NOME_BOLAO.forEach(id => atualizarDicaBolao(id));
    return final;
}
const CAMPOS_NOME_BOLAO = ['bolaoIndividual', 'bolaoIndividualSelecao', 'bolaoNomeLote', 'pdfImportBolao'];
function atualizarListaBoloesCadastro() {
    const titulos = [...new Set(titulosBoloes())].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    let dl = document.getElementById('listaTitulosBoloes');
    if (!dl) { dl = document.createElement('datalist'); dl.id = 'listaTitulosBoloes'; document.body.appendChild(dl); }
    dl.innerHTML = titulos.map(t => `<option value="${escapeHtml(t)}"></option>`).join('');
    CAMPOS_NOME_BOLAO.forEach(id => {
        const inp = document.getElementById(id);
        if (!inp) return;
        inp.setAttribute('list', 'listaTitulosBoloes');
        inp.setAttribute('autocomplete', 'off');
        let dica = document.getElementById('dica-' + id);
        if (!dica) { dica = document.createElement('div'); dica.id = 'dica-' + id; dica.className = 'dica-bolao'; inp.insertAdjacentElement('afterend', dica); }
        if (!inp.dataset.dicaLigada) {
            inp.dataset.dicaLigada = '1';
            inp.addEventListener('input', () => atualizarDicaBolao(id));
            dica.addEventListener('click', e => {
                const b = e.target.closest('[data-usar]');
                if (!b) return;
                inp.value = b.dataset.usar;
                inp.dispatchEvent(new Event('input', { bubbles: true }));
                inp.dispatchEvent(new Event('change', { bubbles: true }));
            });
        }
        atualizarDicaBolao(id);
    });
}
function atualizarDicaBolao(id) {
    const inp = document.getElementById(id), dica = document.getElementById('dica-' + id);
    if (!inp || !dica) return;
    const titulos = titulosBoloes();
    if (!titulos.length) { dica.textContent = ''; return; }
    const nome = inp.value.trim();
    const r = avaliarNomeBolao(nome, titulos);
    if (r.status === 'ok') {
        const n = cartoes.filter(c => String(c.bolao || '').trim() === nome).length;
        dica.className = 'dica-bolao ok';
        dica.textContent = `✓ Bolão encontrado · ${n} ${n === 1 ? 'cartão já cadastrado' : 'cartões já cadastrados'}`;
    } else if (r.status === 'vazio') {
        // v147: escolher tocando, sem digitar
        dica.className = 'dica-bolao';
        const lista = [...new Set(titulos)].sort((a, b) => a.localeCompare(b, 'pt-BR'));
        dica.innerHTML = `Escolha o bolão:<div class="chips-bolao">${lista.map(t => `<button type="button" data-usar="${escapeHtml(t)}">${escapeHtml(t)}</button>`).join('')}</div>`;
    } else if (r.status === 'parecido') {
        dica.className = 'dica-bolao alerta';
        dica.innerHTML = `⚠ Nenhum bolão se chama assim. Você quis dizer <b>${escapeHtml(r.sugestao)}</b>? <button type="button" class="insc-link" data-usar="${escapeHtml(r.sugestao)}">Usar este</button>`;
    } else {
        dica.className = 'dica-bolao alerta';
        dica.textContent = '⚠ Nenhum bolão de participantes tem esse nome: os cartões não vão aparecer no link de nenhum bolão.';
    }
}

// Puro (testável): nomes de bolão usados em cartões recentes da loteria que
// não batem com nenhum bolão de participantes → [{ nome, qtd }].
function cartoesOrfaos(lista, titulos, loteria, agoraMs, dias = 45, ignorados = []) {
    if (!titulos || !titulos.length) return [];
    const validos = new Set(titulos.map(t => String(t).trim()));
    const ign = new Set(ignorados);
    const limite = agoraMs - dias * 86400000;
    const cont = new Map();
    for (const c of lista || []) {
        if (c.tipo !== loteria) continue;
        const nome = String(c.bolao || '').trim() || 'Sem Bolão';
        if (validos.has(nome) || ign.has(nome)) continue;
        const t = Date.parse(c.dataCadastro || '');
        if (!(t >= limite)) continue;
        cont.set(nome, (cont.get(nome) || 0) + 1);
    }
    return [...cont.entries()].map(([nome, qtd]) => ({ nome, qtd })).sort((a, b) => b.qtd - a.qtd || a.nome.localeCompare(b.nome, 'pt-BR'));
}
// v158: "Está certo" (grupo próprio de cartões, sem página de bolão) fica
// gravado no banco (config_geral/cartoes_grupos), valendo em todo aparelho;
// o que foi ignorado antes só neste aparelho continua valendo também.
let _nomesCertos = [];
function _orfaosIgnorados() {
    let local = [];
    try { local = JSON.parse(localStorage.getItem('adminOrfaosIgnorados') || '[]'); } catch (e) { local = []; }
    return [...new Set([...local, ..._nomesCertos])];
}
async function carregarNomesCertos() {
    try {
        const doc = await db.collection('config_geral').doc('cartoes_grupos').get();
        _nomesCertos = doc.exists && Array.isArray(doc.data().nomesCertos) ? doc.data().nomesCertos : [];
        renderAvisoOrfaos();
    } catch (e) { console.warn('cartoes_grupos não carregou:', e); }
}
async function marcarNomeCerto(nome) {
    await db.collection('config_geral').doc('cartoes_grupos').set(
        { nomesCertos: firebase.firestore.FieldValue.arrayUnion(nome) }, { merge: true });
    if (!_nomesCertos.includes(nome)) _nomesCertos.push(nome);
}
function renderAvisoOrfaos() {
    const box = document.getElementById('avisoOrfaos');
    if (!box) return;
    const orf = cartoesOrfaos(cartoes, titulosBoloes(), loteriaAdmin, Date.now(), 45, _orfaosIgnorados());
    if (!orf.length) { box.className = ''; box.innerHTML = ''; return; }
    box.className = 'aviso-orfaos';
    box.innerHTML = orf.map(o => `<div class="orfao-linha"><span>⚠ <b>${o.qtd} ${o.qtd === 1 ? 'cartão' : 'cartões'}</b> em “${escapeHtml(o.nome)}”, que não é o nome de nenhum bolão — não ${o.qtd === 1 ? 'aparece' : 'aparecem'} no link de bolão nenhum.</span>
        <button type="button" class="insc-link" data-orfao-ligar="${escapeHtml(o.nome)}" data-qtd="${o.qtd}" style="font-weight:700">É do bolão…</button>
        <button type="button" class="insc-link" data-orfao-ver="${escapeHtml(o.nome)}">Ver</button>
        <button type="button" class="insc-link" data-orfao-corrigir="${escapeHtml(o.nome)}">Corrigir</button>
        <button type="button" class="insc-link" data-orfao-ignorar="${escapeHtml(o.nome)}">Está certo</button></div>`).join('')
        + `<div style="font-size:13px;color:#9a3412;margin-top:6px">Se o nome é de um grupo próprio de cartões (como no site), toque em <b>Está certo</b> e o aviso some em todos os aparelhos.</div>`;
    if (!box.dataset.ligado) {
        box.dataset.ligado = '1';
        box.addEventListener('click', e => {
            const b = e.target.closest('button');
            if (!b) return;
            if (b.dataset.orfaoLigar) return _janelaLigarNome(b.dataset.orfaoLigar, Number(b.dataset.qtd) || 0);
            const nome = b.dataset.orfaoVer || b.dataset.orfaoCorrigir || b.dataset.orfaoIgnorar;
            if (b.dataset.orfaoIgnorar) {
                b.disabled = true;
                marcarNomeCerto(nome)
                    .then(() => { renderAvisoOrfaos(); showToast(`✅ “${nome}” marcado como grupo certo`, 'success'); })
                    .catch(er => {
                        console.error('Erro ao marcar nome certo:', er);
                        b.disabled = false;
                        showToast('❌ Não gravou. Confira a internet e tente de novo.', 'error');
                    });
                return;
            }
            const fc = document.getElementById('filtroConcursoLista'); if (fc) fc.value = 'todos';
            carregarBoloesFiltro();
            const fb = document.getElementById('filtroBolaoLista'); if (fb) fb.value = nome;
            const bu = document.getElementById('buscaCartoesLista'); if (bu) bu.value = '';
            exibirCartoesAdmin();
            if (b.dataset.orfaoCorrigir) abrirModalAlterarBolao();
        });
    }
}

function exibirCartoesAdmin() {
    console.log(`📋 Exibindo cartões da loteria: ${loteriaAdmin}`);
    renderAvisoOrfaos();  // v146
    
    let cartoesFiltrados = cartoes.filter(c => c.tipo === loteriaAdmin);

    const filtro = document.getElementById('filtroConcursoLista')?.value || 'todos';
    if (filtro !== 'todos') {
        cartoesFiltrados = cartoesFiltrados.filter(c => c.concurso == filtro);
    }

    // Um mesmo concurso pode ter vários bolões diferentes cadastrados —
    // precisa dar pra restringir a um só, não só ao concurso.
    const filtroBolao = document.getElementById('filtroBolaoLista')?.value || 'todos';
    if (filtroBolao !== 'todos') {
        cartoesFiltrados = cartoesFiltrados.filter(c => (c.bolao || 'Sem Bolão') === filtroBolao);
    }

    // v125: busca rápida (números, código do cartão, bolão ou concurso)
    const textoBusca = document.getElementById('buscaCartoesLista')?.value || '';
    const busca = filtrarCartoesPorBusca(cartoesFiltrados, textoBusca, loteriaAdmin);
    cartoesFiltrados = busca.lista;
    const infoBusca = document.getElementById('buscaCartoesInfo');
    if (infoBusca) infoBusca.textContent = busca.ativa
        ? `${cartoesFiltrados.length} ${cartoesFiltrados.length === 1 ? 'cartão encontrado' : 'cartões encontrados'}`
        : '';

    _cartoesListados = cartoesFiltrados.slice();

    const ordenarPor = document.getElementById('ordenarPorLista')?.value || 'data_desc';
    switch(ordenarPor) {
        case 'concurso_desc': cartoesFiltrados.sort((a,b) => (b.concurso||0) - (a.concurso||0)); break;
        case 'concurso_asc': cartoesFiltrados.sort((a,b) => (a.concurso||0) - (b.concurso||0)); break;
        case 'bolao': cartoesFiltrados.sort((a,b) => (a.bolao||'Sem Bolão').localeCompare(b.bolao||'Sem Bolão')); break;
        case 'data_desc': cartoesFiltrados.sort((a,b) => new Date(b.dataCadastro||0) - new Date(a.dataCadastro||0)); break;
        case 'data_asc': cartoesFiltrados.sort((a,b) => new Date(a.dataCadastro||0) - new Date(b.dataCadastro||0)); break;
        default: cartoesFiltrados.sort((a,b) => new Date(b.dataCadastro||0) - new Date(a.dataCadastro||0));
    }
    
    const container = document.getElementById('cartoesLista');
    if (!container) return;
    container.classList.toggle('selecionando', _modoSelecao);
    const contagemEl = document.getElementById('listaContagem');
    if (contagemEl) contagemEl.textContent = `${cartoesFiltrados.length} ${cartoesFiltrados.length === 1 ? 'cartão' : 'cartões'}`;

    if (cartoesFiltrados.length === 0) {
        atualizarContadorSelecionados();
        container.innerHTML = busca.ativa
            ? `<div class="empty-state">🔎 Nenhum cartão encontrado para "${escapeHtml(textoBusca.trim())}"</div>`
            : `<div class="empty-state">📭 Nenhum cartão da ${(ROTULO_LOTERIA[loteriaAdmin] || loteriaAdmin).toUpperCase()} cadastrado</div>`;
        return;
    }
    
    let html = '';

    // Números do cartão: antes eram tags cinzas retangulares em fonte
    // monoespaçada minúscula (10px na Lotofácil, pra caber os até 20
    // números) — difícil de ler rápido e sem nada em comum com a "bolinha"
    // que o site público usa pra mostrar dezena sorteada. Virou uma
    // bolinha só (.numero-cartao-badge, definida em admin.html), tamanho
    // fixo e legível não importa quantos números o cartão tenha — mais
    // números só ocupam mais linhas (flex-wrap), não ficam menores.
    // v147: agrupado por bolão (na ordem escolhida); tocar no cartão abre a
    // ficha (Editar / Mover / Apagar); no modo Selecionar, tocar marca.
    const grupos = agruparCartoesPorBolao(cartoesFiltrados);
    const marcadosAntes = new Set([...document.querySelectorAll('.checkbox-cartao:checked')].map(cb => cb.dataset.id));
    for (const grupo of grupos) {
    html += `<div class="grupo-bolao-cab"><b>${escapeHtml(grupo.nome)}</b><span>${grupo.cartoes.length} ${grupo.cartoes.length === 1 ? 'cartão' : 'cartões'}</span></div>`;
    for (const cartao of grupo.cartoes) {
        const dataFormatada = cartao.dataCadastro ? new Date(cartao.dataCadastro).toLocaleDateString('pt-BR') : 'Data não disponível';
        const tipoParticipacao = cartao.tipoParticipacao === 'cota' ? '🎟️ Cota' : '👥 Exclusivo';
        const qtdNumeros = cartao.numeros.length;
        const marcado = _modoSelecao && marcadosAntes.has(cartao.id);

        html += `
            <div class="cartao-item${marcado ? ' marcado' : ''}" data-id="${cartao.id}">
                <div style="display:flex; align-items:flex-start; gap:12px;">
                    <div class="cartao-marca"><input type="checkbox" class="checkbox-cartao" data-id="${cartao.id}" ${marcado ? 'checked' : ''} style="width:24px; height:24px;" aria-label="Marcar cartão"></div>
                    <div style="flex:1; min-width:0;">
                        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
                            <div>
                                <strong style="font-size:16px;">Cartão #${cartao.id ? cartao.id.slice(-6) : '???'}</strong>
                                <span style="font-size:14px; color:#3c3c43; margin-left:8px;">${tipoParticipacao}</span>
                                <span style="font-size:14px; color:#6e6e73; margin-left:8px;">${qtdNumeros} números</span>
                            </div>
                            <span class="cartao-seta" aria-hidden="true">›</span>
                        </div>
                        <div style="font-size:15px; color:#3c3c43; margin:6px 0;">
                            Concurso ${cartao.concurso}${cartao.recibo ? ` · cadastrado ${dataFormatada}` : ""}
                        </div>
                        ${linhaReciboHtml(cartao.recibo, cartao)}
                        <div class="numeros-cartao-lista">
                            ${cartao.numeros.map(n => `<span class="numero-cartao-badge${busca.numeros.has(n) ? ' numero-buscado' : ''}">${n.toString().padStart(2,'0')}</span>`).join('')}
                        </div>
                        ${cartao.trevos ? `<div class="numeros-cartao-lista" style="margin-top:4px;">
                            ${cartao.trevos.map(t => `<span class="numero-cartao-badge" style="background:#dcfce7;color:#166534;border-radius:50%;">🍀${t.toString().padStart(2,'0')}</span>`).join('')}
                        </div>` : ''}
                        ${cartao.mesSorte ? `<div class="numeros-cartao-lista" style="margin-top:4px;">${_badgeMesSorte(cartao.mesSorte)}</div>` : ''}
                    </div>
                </div>
            </div>
        `;
    }
    }
    container.innerHTML = html;

    // v147: um ouvinte só na lista — fora do modo Selecionar, tocar abre a
    // ficha do cartão (Editar / Mover / Apagar, que antes eram botões em
    // cada cartão); no modo Selecionar, tocar marca/desmarca.
    if (!container.dataset.toqueLigado) {
        container.dataset.toqueLigado = '1';
        container.addEventListener('click', e => {
            const item = e.target.closest('.cartao-item');
            if (!item) return;
            const cb = item.querySelector('.checkbox-cartao');
            if (_modoSelecao) {
                if (e.target !== cb && cb) cb.checked = !cb.checked;
                item.classList.toggle('marcado', !!(cb && cb.checked));
                atualizarContadorSelecionados();
                return;
            }
            abrirFichaCartao(item.dataset.id);
        });
    }
    atualizarContadorSelecionados();
    atualizarBadgeTotalCartoes();
    atualizarAtalhosCartoes();  // v148
    // atualizarPainelConferencia() não é mais chamada aqui — o painel de
    // conferência saiu da aba Cartões (ganhou seção própria, pedido do
    // usuário 03/11) e não depende mais de qual loteria está filtrada
    // nesta lista; chamar a cada filtro/ordenação só gastaria leitura à
    // toa. Atualiza ao carregar dados (carregarDadosAdmin/
    // atualizarUIComCartoesLocais) e ao abrir a seção Conferência.
    // Mantém o dropdown de bolões da aba Premiações sempre em dia com os
    // cartões mais recentes — evita qualquer corrida com o carregamento
    // inicial (ver carregarBoloesSelectPremiacoes).
    carregarBoloesSelectPremiacoes();
}

// v145: data/hora do recibo da Caixa (aposta e compra) num cartão.
function linhaReciboHtml(rec, cartao) {
    if (!rec) {
        // v148: sem recibo, vale o dia em que foi importado; sem isso, nada (pedido do usuário)
        const imp = dataImportacaoCartao(cartao);
        return imp ? `<div class="rec-linha">🧾 Importado em <strong>${imp.data}</strong> às <strong>${imp.hora}</strong></div>` : '';
    }
    const dh = (d, h) => d ? `<strong>${escapeHtml(d)}</strong>${h ? ` às <strong>${escapeHtml(h)}</strong>` : ''}` : '—';
    return `<div class="rec-linha">🧾 Aposta ${dh(rec.dataAposta, rec.horaAposta)} · Compra ${dh(rec.dataCompra, rec.horaCompra)}${rec.cota ? ` · cota ${escapeHtml(rec.cota)}` : ''}${rec.manual ? ' · <em>informada à mão</em>' : ''}</div>`;
}

// ============================================
// CARREGAR CONCURSOS ADMIN
// ============================================
function carregarConcursosAdmin() {
    const cartoesFiltrados = cartoes.filter(c => c.tipo === loteriaAdmin);
    const concursos = [...new Set(cartoesFiltrados.map(c => c.concurso))];
    concursos.sort((a,b) => b - a);
    const filtro = document.getElementById('filtroConcursoLista');

    if (filtro) {
        filtro.innerHTML = '<option value="todos">Todos os concursos</option>';
        concursos.forEach(c => filtro.innerHTML += `<option value="${c}">Concurso ${c}</option>`);
    }
    carregarBoloesFiltro();
}

// Um mesmo concurso pode ter vários bolões diferentes cadastrados — o
// filtro de bolão respeita o concurso já escolhido (se houver um
// específico) além da loteria, então só lista bolões que realmente
// existem na combinação atual.
function carregarBoloesFiltro() {
    const filtroConcurso = document.getElementById('filtroConcursoLista')?.value || 'todos';
    let cartoesFiltrados = cartoes.filter(c => c.tipo === loteriaAdmin);
    if (filtroConcurso !== 'todos') {
        cartoesFiltrados = cartoesFiltrados.filter(c => c.concurso == filtroConcurso);
    }
    const boloesEncontrados = [...new Set(cartoesFiltrados.map(c => c.bolao || 'Sem Bolão'))];
    boloesEncontrados.sort((a, b) => a.localeCompare(b));
    const select = document.getElementById('filtroBolaoLista');
    if (select) {
        select.innerHTML = '<option value="todos">Todos os bolões</option>';
        boloesEncontrados.forEach(b => {
            const seguro = escapeHtml(b);
            select.innerHTML += `<option value="${seguro}">${seguro}</option>`;
        });
    }
}

// ============================================
// SELECIONAR LOTERIA
// ============================================
function setLoteriaAdmin(loteria) {
    console.log(`🔄 Mudando loteria admin para: ${loteria}`);
    loteriaAdmin = loteria;
    
    // 2 seletores independentes compartilham o mesmo estado (loteriaAdmin):
    // o da aba Cadastro (adminBtn*) e o da aba Cartões (cartoesBtn*, pra
    // filtrar a lista/duplicados por loteria sem precisar ir na Cadastro
    // só pra trocar). Os dois têm que ficar sincronizados.
    const btnMega = document.getElementById('adminBtnMega');
    const btnLotofacil = document.getElementById('adminBtnLotofacil');
    const btnQuina = document.getElementById('adminBtnQuina');
    const btnMilionaria = document.getElementById('adminBtnMilionaria');
    const cartoesBtnMega = document.getElementById('cartoesBtnMega');
    const cartoesBtnLotofacil = document.getElementById('cartoesBtnLotofacil');
    const cartoesBtnQuina = document.getElementById('cartoesBtnQuina');
    const cartoesBtnMilionaria = document.getElementById('cartoesBtnMilionaria');
    const btnDiaDeSorte = document.getElementById('adminBtnDiaDeSorte');
    const cartoesBtnDiaDeSorte = document.getElementById('cartoesBtnDiaDeSorte');
    const btnDuplaSena = document.getElementById('adminBtnDuplaSena');
    const cartoesBtnDuplaSena = document.getElementById('cartoesBtnDuplaSena');

    [btnMega, btnLotofacil, btnQuina, btnMilionaria, btnDiaDeSorte, btnDuplaSena, cartoesBtnMega, cartoesBtnLotofacil, cartoesBtnQuina, cartoesBtnMilionaria, cartoesBtnDiaDeSorte, cartoesBtnDuplaSena].forEach(btn => {
        if (btn) {
            btn.classList.remove('active');
            btn.style.transform = 'scale(1)';
            btn.style.filter = 'brightness(1)';
            btn.style.boxShadow = 'none';
        }
    });

    let btnsSelecionados = [];
    if (loteria === 'mega') btnsSelecionados = [btnMega, cartoesBtnMega];
    else if (loteria === 'lotofacil') btnsSelecionados = [btnLotofacil, cartoesBtnLotofacil];
    else if (loteria === 'quina') btnsSelecionados = [btnQuina, cartoesBtnQuina];
    else if (loteria === 'maismilionaria') btnsSelecionados = [btnMilionaria, cartoesBtnMilionaria];
    else if (loteria === 'diadesorte') btnsSelecionados = [btnDiaDeSorte, cartoesBtnDiaDeSorte];
    else if (loteria === 'duplasena') btnsSelecionados = [btnDuplaSena, cartoesBtnDuplaSena];

    btnsSelecionados.forEach(btnSelecionado => {
        if (btnSelecionado) {
            btnSelecionado.classList.add('active');
            btnSelecionado.style.transform = 'scale(0.98)';
            btnSelecionado.style.filter = 'brightness(0.9)';
            btnSelecionado.style.boxShadow = 'inset 0 2px 4px rgba(0,0,0,0.1)';
        }
    });
    
    const cardLote = document.getElementById('cardLote');
    if (cardLote) {
        if (loteria === 'lotofacil') {
            cardLote.style.display = 'block';
            cardLote.style.opacity = '1';
        } else {
            cardLote.style.display = 'none';
            cardLote.style.opacity = '0.5';
        }
    }
    
    const labelIndividual = document.getElementById('labelNumerosIndividual');
    const dicaIndividual = document.getElementById('dicaNumerosIndividual');
    const inputIndividual = document.getElementById('numerosIndividual');
    
    if (labelIndividual) {
        if (loteria === 'mega') {
            labelIndividual.innerHTML = '🔢 Números (6 a 20 números separados por espaço)';
            if (dicaIndividual) dicaIndividual.innerHTML = '💡 MEGA: 6 a 20 números (1-60)';
            if (inputIndividual) inputIndividual.placeholder = 'Ex: 12 15 23 34 45 56 (6 a 20)';
        } else if (loteria === 'lotofacil') {
            labelIndividual.innerHTML = '🔢 Números (15 a 20 números separados por espaço)';
            if (dicaIndividual) dicaIndividual.innerHTML = '💡 LOTOFÁCIL: 15 a 20 números (1-25)';
            if (inputIndividual) inputIndividual.placeholder = 'Ex: 01 02 03 04 05 06 07 08 09 10 11 12 13 14 15 (15 a 20)';
        } else if (loteria === 'quina') {
            labelIndividual.innerHTML = '🔢 Números (5 a 15 números separados por espaço)';
            if (dicaIndividual) dicaIndividual.innerHTML = '💡 QUINA: 5 a 15 números (1-80)';
            if (inputIndividual) inputIndividual.placeholder = 'Ex: 12 15 23 34 45 (5 a 15)';
        } else if (loteria === 'maismilionaria') {
            labelIndividual.innerHTML = '🔢 Números (6 a 12 números separados por espaço)';
            if (dicaIndividual) dicaIndividual.innerHTML = '💡 +MILIONÁRIA: 6 a 12 números (1-50) + 2 a 6 trevos (1-6)';
            if (inputIndividual) inputIndividual.placeholder = 'Ex: 05 12 23 34 45 50 (6 a 12)';
        } else if (loteria === 'diadesorte') {
            labelIndividual.innerHTML = '🔢 Números (7 a 15 números separados por espaço)';
            if (dicaIndividual) dicaIndividual.innerHTML = '💡 DIA DE SORTE: 7 a 15 números (1-31) + 1 Mês da Sorte';
            if (inputIndividual) inputIndividual.placeholder = 'Ex: 02 07 11 16 22 27 31 (7 a 15)';
        } else if (loteria === 'duplasena') {
            labelIndividual.innerHTML = '🔢 Números (6 a 15 números separados por espaço)';
            if (dicaIndividual) dicaIndividual.innerHTML = '💡 DUPLA SENA: 6 a 15 números (1-50) — concorre nos 2 sorteios';
            if (inputIndividual) inputIndividual.placeholder = 'Ex: 03 11 16 28 37 49 (6 a 15)';
        }
    }

    // Campos de trevo (modo digitação e modo seleção) só existem/fazem
    // sentido na +Milionária — escondidos nas outras 3.
    const campoTrevosDigitacao = document.getElementById('campoTrevosDigitacao');
    if (campoTrevosDigitacao) campoTrevosDigitacao.style.display = loteria === 'maismilionaria' ? 'block' : 'none';
    const campoTrevosSelecao = document.getElementById('campoTrevosSelecao');
    if (campoTrevosSelecao) campoTrevosSelecao.style.display = loteria === 'maismilionaria' ? 'block' : 'none';
    // Mês da Sorte (digitação e seleção) só na Dia de Sorte
    ['campoMesSorteDigitacao', 'campoMesSorteSelecao'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.display = loteria === 'diadesorte' ? 'block' : 'none';
    });

    inicializarGradeSelecaoIndividual();
    
    todosCartoesSelecao = [];
    cartaoAtualSelecao = 0;
    numerosSelecionados = [];
    trevosSelecionados = [];
    atualizarTotalCartoesSelecao();
    atualizarContadorSelecao();
    atualizarPreviaSelecao();
    atualizarGradeSelecaoVisual();
    if (loteria === 'maismilionaria') {
        atualizarContadorTrevosSelecao();
        atualizarPreviaTrevosSelecao();
    }
    
    // Resultado de "Verificar Duplicados" é de uma loteria/concurso/bolão
    // específicos — trocar a loteria sem esconder isso deixava cartões da
    // loteria ANTERIOR visíveis na tela mesmo depois da troca.
    const duplicadosResultado = document.getElementById('duplicadosResultado');
    if (duplicadosResultado) { duplicadosResultado.innerHTML = ''; duplicadosResultado.style.display = 'none'; }

    carregarDadosAdmin();
    showToast(`🔄 Mudou para ${loteria.toUpperCase()}`, 'info');
}

// ============================================
// SUB-ABAS GENÉRICAS (Rodada 89, Cartões; generalizado 03/11)
// ============================================
// Pedido original: Cadastro/Importar PDF/Cartões eram 3 itens
// separados no menu lateral — viraram 1 só ("📋 Cartões"), com um
// seletor segmentado no topo. Reaproveitado agora (03/11) pra outros
// grupos do menu (Bolões, Financeiro, Mais), pedido do usuário pra
// reduzir o número de botões verticais.
//
// Achado real ao generalizar: a versão original só pra Cartões usava
// `document.querySelectorAll('.subsecao-cartoes')`/`.subsecao-btn`
// SEM nenhum escopo — reusar as mesmas classes num 2º grupo faria um
// clique ali esconder/mostrar as sub-abas de Cartões também. Corrigido
// escopando por `data-grupo` (cada botão/painel pertence a 1 grupo só;
// `data-sub` identifica qual sub-aba dentro do grupo).
function mostrarSubsecao(grupo, nome) {
    document.querySelectorAll(`.subsecao-painel[data-grupo="${grupo}"]`).forEach(div => {
        div.style.display = div.dataset.sub === nome ? 'block' : 'none';
    });
    document.querySelectorAll(`.subsecao-btn[data-grupo="${grupo}"]`).forEach(btn => {
        const ativo = btn.dataset.sub === nome;
        btn.style.background = ativo ? '#0071e3' : '#e2e8f0';
        btn.style.color = ativo ? 'white' : '#334155';
    });
    if (grupo === 'boloes' && nome === 'detalhes' && typeof abrirDetalhesBoloes === 'function') abrirDetalhesBoloes();
}

// ============================================
// SALVAR CONFIG BOLÕES
// ============================================
// v148: várias mudanças seguidas (ex.: ligar um destaque desliga os outros)
// viram 1 gravação só.
var _timerSalvarBoloes = null;
function agendarSalvarBoloes() {
    clearTimeout(_timerSalvarBoloes);
    const ind = document.getElementById('salvoBoloes');
    if (ind) { ind.className = 'salva-sozinho salvando'; ind.textContent = 'Salvando…'; }
    _timerSalvarBoloes = setTimeout(() => salvarConfigBoloes(), 300);
}

async function salvarConfigBoloes() {
    const checkboxes = document.querySelectorAll('.checkbox-bolao:checked');
    const idsSelecionados = Array.from(checkboxes).map(cb => cb.dataset.id);
    
    const statusMap = {};
    document.querySelectorAll('.status-select').forEach(select => {
        statusMap[select.dataset.id] = select.value;
    });
    
    const dataLimiteMap = {};
    document.querySelectorAll('.data-limite-input').forEach(input => {
        dataLimiteMap[input.dataset.id] = input.value;
    });
    
    const destaqueMap = {};
    document.querySelectorAll('.checkbox-destaque:checked').forEach(cb => {
        destaqueMap[cb.dataset.id] = true;
    });
    
    const estrategiaMap = {};
    document.querySelectorAll('.estrategia-textarea').forEach(textarea => {
        const valor = textarea.value.trim();
        if (valor) {
            estrategiaMap[textarea.dataset.id] = valor;
        }
    });

    // Metadados PÚBLICOS (sem dado pessoal nenhum — só título/loteria/
    // valor da cota) de cada bolão selecionado, pra consulta.html poder
    // listar "bolões abertos pra participar" lendo só este documento
    // único (já público) em vez de baixar a coleção "participantes"
    // inteira (Rodada 60 — mitigação de segurança sem custo).
    const metadadosMap = {};
    boloes.forEach(b => {
        if (idsSelecionados.includes(b.id)) {
            metadadosMap[b.id] = {
                titulo: b.titulo || '',
                loteria: b.loteria || '',
                valorPorCota: b.valorPorCota || 0,
            };
        }
    });

    try {
        await db.collection('config_boloes').doc('ativos').set({
            ids: idsSelecionados,
            status: statusMap,
            dataLimite: dataLimiteMap,
            destaque: destaqueMap,
            estrategia: estrategiaMap,
            metadados: metadadosMap
        }, { merge: true });
        const ind = document.getElementById('salvoBoloes');
        if (ind) {
            ind.className = 'salva-sozinho salvo';
            ind.textContent = `✓ Salvo às ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} — já vale no site.`;
        } else showToast('✅ Configurações salvas!', 'success');
    } catch (error) {
        console.error('Erro ao salvar:', error);
        const ind = document.getElementById('salvoBoloes');
        if (ind) { ind.className = 'salva-sozinho erro'; ind.textContent = '❌ Não salvou — confira a internet e mude de novo.'; }
        showToast('❌ Erro ao salvar', 'error');
    }
}

// ============================================
// EXCLUIR BOLÃO
// ============================================
async function excluirBolao(bolaoId, bolaoTitulo) {
    if (!confirm(`⚠️ ATENÇÃO!\n\nDeseja excluir o bolão "${bolaoTitulo}"?\n\nEsta ação NÃO pode ser desfeita!`)) {
        return;
    }
    
    try {
        await db.collection('participantes').doc(bolaoId).delete();
        
        const configRef = db.collection('config_boloes').doc('ativos');
        const configDoc = await configRef.get();
        
        if (configDoc.exists) {
            const dados = configDoc.data();
            const statusMap = dados.status || {};
            const dataLimiteMap = dados.dataLimite || {};
            const destaqueMap = dados.destaque || {};
            const estrategiaMap = dados.estrategia || {};
            
            delete statusMap[bolaoId];
            delete dataLimiteMap[bolaoId];
            delete destaqueMap[bolaoId];
            delete estrategiaMap[bolaoId];
            
            let ids = dados.ids || [];
            ids = ids.filter(id => id !== bolaoId);
            
            await configRef.update({
                ids: ids,
                status: statusMap,
                dataLimite: dataLimiteMap,
                destaque: destaqueMap,
                estrategia: estrategiaMap,
                admin: true
            });
        }
        
        showToast(`✅ Bolão "${bolaoTitulo}" excluído com sucesso!`, 'success');
        _boloesPromise = null;
        carregarDadosAdmin();
        carregarBoloesParaGerenciar();
        
    } catch (error) {
        console.error('Erro ao excluir bolão:', error);
        showToast('❌ Erro ao excluir bolão', 'error');
    }
}

// ============================================
// CARREGAR BOLÕES PARA GERENCIAR
// ============================================
async function carregarBoloesParaGerenciar() {
    const container = document.getElementById('listaBoloes');
    if (!container) return;

    try {
        const boloes = (await obterBoloesPublicados()).slice();
        
        if (boloes.length === 0) {
            container.innerHTML = '<div class="empty-state">Nenhum bolão encontrado.</div>';
            return;
        }
        
        let selecionados = [];
        let statusMap = {};
        let dataLimiteMap = {};
        let destaqueMap = {};
        let estrategiaMap = {};

        try {
            const configDoc = await db.collection('config_boloes').doc('ativos').get();
            if (configDoc.exists) {
                selecionados = configDoc.data().ids || [];
                statusMap = configDoc.data().status || {};
                dataLimiteMap = configDoc.data().dataLimite || {};
                destaqueMap = configDoc.data().destaque || {};
                estrategiaMap = configDoc.data().estrategia || {};
            }
        } catch (e) {
            console.log('Erro ao carregar seleção:', e);
            _bootFalhou('carregarBoloesParaGerenciar');
        }
        
        const ordemStatus = { 'aberto': 0, 'andamento': 1, 'encerrado': 2 };
        
        boloes.sort((a, b) => {
            const statusA = statusMap[a.id] || 'andamento';
            const statusB = statusMap[b.id] || 'andamento';
            if (statusA !== statusB) {
                return (ordemStatus[statusA] || 1) - (ordemStatus[statusB] || 1);
            }
            const tituloA = (a.titulo || '').toLowerCase();
            const tituloB = (b.titulo || '').toLowerCase();
            return tituloA.localeCompare(tituloB);
        });
        
        let html = '';
        for (const bolao of boloes) {
            const checked = selecionados.includes(bolao.id) ? 'checked' : '';
            const status = statusMap[bolao.id] || 'andamento';
            const isDestaque = destaqueMap[bolao.id] === true;
            
            // Tons de sistema da Apple (verde/laranja/vermelho), não mais
            // as cores genéricas de UI kit de antes — bate com a paleta
            // que o resto do admin já usa (var(--cor-sucesso) etc.).
            let statusIcon = '';
            let statusColor = '';
            let statusBg = '';
            if (status === 'aberto') {
                statusIcon = '🟢';
                statusColor = '#1a7431';
                statusBg = '#d1f7db';
            } else if (status === 'andamento') {
                statusIcon = '🟡';
                statusColor = '#9a5b00';
                statusBg = '#ffe8cc';
            } else if (status === 'encerrado') {
                statusIcon = '🔴';
                statusColor = '#c41e1a';
                statusBg = '#ffd9d6';
            }

            html += `
                <div style="padding: 14px 16px; margin-bottom: 10px; background: ${isDestaque ? '#fffbeb' : 'white'}; border-radius: 12px; border: 1px solid ${isDestaque ? '#fde68a' : '#e2e8f0'}; border-left: 4px solid ${status === 'aberto' ? 'var(--cor-sucesso)' : status === 'andamento' ? 'var(--cor-aviso)' : 'var(--cor-erro)'};">

                    <!-- Cabeçalho: checkbox + título + badges (título e a
                         estrela de destaque, se ligada, entram nesta MESMA
                         div — o toggle de destaque insere/remove a estrela
                         aqui via JS, sem re-renderizar o card inteiro) -->
                    <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
                        <strong style="font-size: 17px; color: #1e293b; flex: 1; min-width: 140px;">${escapeHtml(bolao.titulo || 'Sem título')}</strong>
                        <span style="font-size: 11px; background: ${statusBg}; color: ${statusColor}; padding: 3px 12px; border-radius: 30px; font-weight: 600; white-space: nowrap; font-size: 13px;">${statusIcon} ${status.toUpperCase()}</span>
                        <span style="font-size: 11px; color: #64748b; background: #f1f5f9; padding: 3px 10px; border-radius: 30px; white-space: nowrap;">👥 ${bolao.participantes?.length || 0}</span>
                        ${isDestaque ? '<span class="badge-destaque" style="font-size: 10px; background: #f59e0b; color: white; padding: 2px 8px; border-radius: 30px; font-weight: 700; margin-left: 4px;">⭐</span>' : ''}
                    </div>

                    <!-- Controles: 4 campos lado a lado, cada um com rótulo
                         pequeno em cima — mais fácil de escanear do que a
                         grade "auto 1fr auto 1fr auto" de antes. -->
                    <label class="mostrar-site"><input type="checkbox" class="checkbox-bolao" data-id="${bolao.id}" ${checked} style="width: 22px; height: 22px; cursor: pointer; accent-color: #0071e3; flex-shrink: 0;"> Mostrar no site</label>
                    <div class="bolao-controles-linha" style="display: flex; flex-wrap: wrap; gap: 14px; padding: 12px 0; margin: 10px 0; border-top: 1px solid #f1f5f9; border-bottom: 1px solid #f1f5f9;">
                        <div class="bolao-controle-campo" style="min-width: 100px;">
                            <div style="font-size: 13px; font-weight: 600; color: #6e6e73; margin-bottom: 4px;">Situação</div>
                            <select class="status-select" data-id="${bolao.id}" style="padding: 6px 8px; border-radius: 8px; border: 1px solid #e2e8f0; font-size: 15px; width: 100%; min-height: 40px;">
                                <option value="aberto" ${status === 'aberto' ? 'selected' : ''}>🟢 Aberto</option>
                                <option value="andamento" ${status === 'andamento' ? 'selected' : ''}>🟡 Andamento</option>
                                <option value="encerrado" ${status === 'encerrado' ? 'selected' : ''}>🔴 Encerrado</option>
                            </select>
                        </div>
                        <div class="bolao-controle-campo">
                            <div style="font-size: 13px; font-weight: 600; color: #6e6e73; margin-bottom: 4px;">Destaque (bolão principal)</div>
                            <div style="display: flex; align-items: center; gap: 8px; height: 32px;">
                                <label class="switch-destaque" style="position: relative; display: inline-block; width: 40px; height: 22px; flex-shrink: 0;">
                                    <input type="checkbox" class="checkbox-destaque" data-id="${bolao.id}" ${isDestaque ? 'checked' : ''} style="opacity: 0; width: 0; height: 0;">
                                    <span class="slider-destaque" style="position: absolute; cursor: pointer; top: 0; left: 0; right: 0; bottom: 0; background: ${isDestaque ? '#f59e0b' : '#cbd5e1'}; transition: 0.3s; border-radius: 30px;">
                                        <span class="thumb" style="position: absolute; height: 16px; width: 16px; left: ${isDestaque ? '21px' : '3px'}; bottom: 3px; background: white; transition: 0.3s; border-radius: 50%; box-shadow: 0 2px 4px rgba(0,0,0,0.15); display: flex; align-items: center; justify-content: center; font-size: 9px;">${isDestaque ? '⭐' : ''}</span>
                                    </span>
                                </label>
                                <span id="destaque-label-${bolao.id}" style="font-size: 14px; font-weight: 600; color: ${isDestaque ? '#b45309' : '#6e6e73'};">${isDestaque ? 'Sim' : 'Não'}</span>
                            </div>
                        </div>
                        <div class="bolao-controle-campo" style="min-width: 140px;">
                            <div style="font-size: 13px; font-weight: 600; color: #6e6e73; margin-bottom: 4px;">Inscrições até</div>
                            <input type="date" class="data-limite-input" data-id="${bolao.id}" value="${dataLimiteMap[bolao.id] || ''}" style="padding: 6px 8px; border-radius: 8px; border: 1px solid #e2e8f0; font-size: 15px; width: 100%; min-height: 40px;">
                        </div>
                        <div class="bolao-controle-campo" style="flex: 1; min-width: 160px;">
                            <div style="font-size: 13px; font-weight: 600; color: #6e6e73; margin-bottom: 4px;">Estratégia (recado no site)</div>
                            <input type="text" class="estrategia-textarea" data-id="${bolao.id}" value="${estrategiaMap[bolao.id] || ''}" placeholder="Ex: 2 apostas por semana" style="padding: 6px 8px; border-radius: 8px; border: 1px solid #e2e8f0; font-size: 15px; width: 100%; min-height: 40px;">
                        </div>
                    </div>

                    <div class="nota-nao-aberto" data-id="${bolao.id}" style="display: ${status === 'aberto' ? 'none' : 'block'};">ℹ️ Destaque, inscrições até e estratégia só aparecem no site quando o bolão está <b>Aberto</b>. Encerrado não aparece no site.</div>

                    <!-- Ações — botões padronizados (.btn), não mais pills
                         com tamanho/estilo próprios divergindo do resto do
                         painel. -->
                    <div class="compartilhar-rot">Compartilhar no grupo</div>
                    <div class="compartilhar-linha">
                        <button type="button" class="btn btn-success btn-sm" data-id="${escapeHtml(bolao.id)}" onclick="copiarLinkCartoesBolao(this.dataset.id)">🔗 Link dos cartões</button>
                        <button class="btn-link-participantes btn btn-primary btn-sm" data-id="${bolao.id}" data-titulo="${escapeHtml(bolao.titulo)}">📋 Link participantes</button>
                    </div>
                    ${atalhosBolaoHtml(bolao, 'site')}
                    <button class="btn-excluir-bolao excluir-bolao-link" data-id="${bolao.id}" data-titulo="${escapeHtml(bolao.titulo)}">Excluir bolão…</button>
                </div>
            `;
        }
        
        container.innerHTML = html;
        
        // EVENTOS
        document.querySelectorAll('.checkbox-destaque').forEach(checkbox => {
            checkbox.addEventListener('change', function() {
                const id = this.dataset.id;
                const isChecked = this.checked;
                
                const switchContainer = this.closest('.switch-destaque');
                if (switchContainer) {
                    const slider = switchContainer.querySelector('.slider-destaque');
                    const thumb = slider ? slider.querySelector('.thumb') : null;
                    const label = document.getElementById(`destaque-label-${id}`);
                    const card = this.closest('div[style*="border-left"]');
                    
                    if (isChecked) {
                        if (slider) slider.style.background = '#f59e0b';
                        if (thumb) {
                            thumb.style.left = '23px';
                            thumb.textContent = '⭐';
                        }
                        if (label) {
                            label.textContent = 'Sim';
                            label.style.color = '#f59e0b';
                        }
                        if (card) {
                            card.style.background = '#fef3c7';
                            const titleDiv = card.querySelector('div:first-child');
                            const oldBadge = card.querySelector('.badge-destaque');
                            if (oldBadge) oldBadge.remove();
                            if (titleDiv) {
                                const badge = document.createElement('span');
                                badge.className = 'badge-destaque';
                                badge.style.cssText = 'font-size: 10px; background: #f59e0b; color: white; padding: 2px 8px; border-radius: 30px; font-weight: 700; margin-left: 4px;';
                                badge.textContent = '⭐';
                                titleDiv.appendChild(badge);
                            }
                        }
                        const checkboxSelecao = document.querySelector(`.checkbox-bolao[data-id="${id}"]`);
                        if (checkboxSelecao && !checkboxSelecao.checked) {
                            checkboxSelecao.checked = true;
                        }
                        // v148: o site mostra 1 destaque só — ligar um desliga os outros
                        document.querySelectorAll('.checkbox-destaque:checked').forEach(outro => {
                            if (outro !== this) { outro.checked = false; outro.dispatchEvent(new Event('change')); }
                        });
                    } else {
                        if (slider) slider.style.background = '#cbd5e1';
                        if (thumb) {
                            thumb.style.left = '3px';
                            thumb.textContent = '';
                        }
                        if (label) {
                            label.textContent = 'Não';
                            label.style.color = '#94a3b8';
                        }
                        if (card) {
                            card.style.background = 'white';
                            const badge = card.querySelector('.badge-destaque');
                            if (badge) badge.remove();
                        }
                    }
                }
                agendarSalvarBoloes();
            });
        });
        
        document.querySelectorAll('.checkbox-bolao').forEach(checkbox => {
            checkbox.addEventListener('change', function() {
                const id = this.dataset.id;
                const isChecked = this.checked;
                const destaqueCheck = document.querySelector(`.checkbox-destaque[data-id="${id}"]`);
                if (!isChecked && destaqueCheck && destaqueCheck.checked) {
                    destaqueCheck.checked = false;
                    destaqueCheck.dispatchEvent(new Event('change'));
                }
                agendarSalvarBoloes();
            });
        });
        
        document.querySelectorAll('.status-select, .data-limite-input, .estrategia-textarea').forEach(el => {
            el.addEventListener('change', () => {
                agendarSalvarBoloes();
            });
        });
        
        // v146: o aviso de "só vale para Aberto" acompanha a situação escolhida
        document.querySelectorAll('.status-select').forEach(sel => sel.addEventListener('change', () => {
            const nota = document.querySelector(`.nota-nao-aberto[data-id="${sel.dataset.id}"]`);
            if (nota) nota.style.display = sel.value === 'aberto' ? 'none' : 'block';
        }));

        document.querySelectorAll('.btn-excluir-bolao').forEach(btn => {
            btn.onclick = () => {
                const bolaoId = btn.dataset.id;
                const bolaoTitulo = btn.dataset.titulo;
                excluirBolao(bolaoId, bolaoTitulo);
            };
        });
        
        console.log(`✅ ${boloes.length} bolões carregados`);
        adicionarBotaoLinkParticipantes();

    } catch (error) {
        console.error('Erro ao carregar bolões:', error);
        _bootFalhou('carregarBoloesParaGerenciar');
        container.innerHTML = '<div class="empty-state">Erro ao carregar bolões.</div>';
    }
}

// ============================================
// VERIFICAR DUPLICADOS
// ============================================
async function verificarDuplicados() {
    const concurso = document.getElementById('filtroConcursoLista').value;
    const bolaoFiltro = document.getElementById('filtroBolaoLista')?.value || 'todos';
    const container = document.getElementById('duplicadosResultado');

    if (!concurso || concurso === 'todos') {
        showToast('⚠️ Selecione um concurso específico!', 'warning');
        return;
    }

    showLoading('Verificando cartões do concurso ' + concurso + '...');

    try {
        // Filtra por tipo (loteria) além de concurso — sem isso, um
        // número de concurso que por acaso existisse em 2 loterias
        // diferentes misturava cartões de uma loteria que nem era a
        // selecionada na tela.
        const snapshotBruto = await db.collection('cartoes')
            .where('tipo', '==', loteriaAdmin)
            .where('concurso', '==', concurso)
            .get();

        // Bolão é filtrado no cliente (não na query) — mesmo padrão já
        // usado no site público pra esse tipo de filtro combinado.
        const docs = snapshotBruto.docs.filter(doc => {
            if (bolaoFiltro === 'todos') return true;
            const dados = doc.data();
            return (dados.bolao || 'Sem Bolão') === bolaoFiltro;
        });

        if (docs.length === 0) {
            hideLoading();
            const escopo = bolaoFiltro === 'todos' ? '' : ` no bolão "${escapeHtml(bolaoFiltro)}"`;
            container.innerHTML = '<div style="text-align:center;padding:20px;color:#10b981;"><div style="font-size:32px;">✅</div><div style="font-weight:600;margin-top:8px;">Nenhum cartão encontrado para o concurso ' + concurso + escopo + '</div></div>';
            container.style.display = 'block';
            return;
        }

        const numerosMap = {};
        docs.forEach(doc => {
            const data = doc.data();
            // +Milionária: mesmos números com trevos DIFERENTES são
            // apostas diferentes de verdade, não duplicado — a chave
            // inclui trevos quando o cartão tem (ver existeCartaoDuplicado,
            // mesma lógica usada no cadastro).
            const trevosOrd = data.trevos ? data.trevos.slice().sort((a,b) => a-b) : null;
            const numerosStr = data.numeros.slice().sort((a,b) => a-b).join('|') + (trevosOrd ? '#' + trevosOrd.join(',') : '')
                + (data.mesSorte ? '#m' + data.mesSorte : '');
            const numerosDisplay = data.numeros.slice().sort((a,b) => a-b).join(', ')
                + (trevosOrd ? ` 🍀 ${trevosOrd.join(', ')}` : '')
                + (data.mesSorte ? ` 📅 ${nomeMesSorte(data.mesSorte)}` : '');
            if (!numerosMap[numerosStr]) numerosMap[numerosStr] = [];
            numerosMap[numerosStr].push({
                id: doc.id,
                bolao: data.bolao || 'Sem Bolão',
                numeros: data.numeros,
                numerosDisplay: numerosDisplay,
                tipoParticipacao: data.tipoParticipacao || 'exclusivo',
                dataCadastro: data.dataCadastro || new Date(0).toISOString()
            });
        });
        
        const duplicados = {};
        let totalDuplicados = 0;
        Object.keys(numerosMap).forEach(key => {
            if (numerosMap[key].length > 1) {
                duplicados[key] = numerosMap[key];
                totalDuplicados += numerosMap[key].length;
            }
        });
        
        const gruposDuplicados = Object.keys(duplicados).length;
        
        if (gruposDuplicados === 0) {
            hideLoading();
            container.innerHTML = '<div style="text-align:center;padding:20px;color:#10b981;"><div style="font-size:32px;">✅</div><div style="font-weight:600;margin-top:8px;">Nenhum cartão duplicado encontrado!</div></div>';
            container.style.display = 'block';
            return;
        }
        
        cartoesDuplicadosSelecionados = {};
        
        let html = `
            <div style="background:#fef3c7;padding:15px 20px;border-radius:12px;margin-bottom:16px;border-left:4px solid #f59e0b;">
                <div style="font-weight:700;color:#92400e;display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;font-size:15px;">
                    <span>⚠️ ${gruposDuplicados} grupo(s) de cartões duplicados</span>
                    <span>📊 ${docs.length} cartões | 🔁 ${totalDuplicados} duplicados</span>
                </div>
                <div style="font-size:13px;color:#78350f;margin-top:6px;">
                    💡 <strong>Clique no cartão</strong> que deseja manter. O selecionado fica <strong style="color:#0071e3;">AZUL</strong>.
                </div>
            </div>
            <div style="max-height:450px;overflow-y:auto;margin-bottom:16px;">
        `;
        
        let grupoIndex = 0;
        for (const [numerosStr, cartoes] of Object.entries(duplicados)) {
            grupoIndex++;
            const grupoId = 'grupo-' + grupoIndex;
            
            html += `
                <div style="background:#f8fafc;border-radius:12px;padding:16px;margin-bottom:14px;border:2px solid #e2e8f0;">
                    <div style="font-weight:700;color:#1e293b;margin-bottom:12px;font-size:14px;">
                        🎯 Grupo ${grupoIndex} - Números: 
                        <span style="font-family:monospace;background:#e2e8f0;padding:3px 12px;border-radius:6px;font-size:14px;">
                            ${cartoes[0].numerosDisplay}
                        </span>
                        <span style="font-size:12px;color:#64748b;font-weight:normal;margin-left:8px;">
                            (${cartoes.length} cartões)
                        </span>
                    </div>
                    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
            `;
            
            cartoes.forEach((cartao, idx) => {
                const isFirst = idx === 0;
                const dataCadastro = cartao.dataCadastro ? new Date(cartao.dataCadastro).toLocaleDateString('pt-BR') : '---';
                const tipoLabel = cartao.tipoParticipacao === 'cota' ? '🎟️ Cota' : '👥 Exclusivo';
                const cartaoId = cartao.id;
                
                html += `
                    <div class="duplicado-item" 
                         data-grupo="${grupoId}" 
                         data-id="${cartaoId}"
                         style="
                             background: ${isFirst ? '#0071e3' : '#ffffff'};
                             border: 3px solid ${isFirst ? '#1d4ed8' : '#e2e8f0'};
                             border-radius: 10px;
                             padding: 14px 16px;
                             cursor: pointer;
                             transition: all 0.2s;
                             box-shadow: ${isFirst ? '0 4px 12px rgba(0,113,227,0.3)' : 'none'};
                         "
                         onclick="selecionarDuplicado('${grupoId}', '${cartaoId}')"
                         onmouseover="this.style.transform='scale(1.02)'"
                         onmouseout="this.style.transform='scale(1)'"
                    >
                        <div style="display:flex;align-items:center;gap:10px;margin-bottom:6px;">
                            <span style="font-weight:700;color:${isFirst ? '#ffffff' : '#1e293b'};font-size:15px;">
                                #${idx + 1}
                            </span>
                            ${isFirst ? '<span style="background:#ffffff;color:#1d4ed8;padding:2px 14px;border-radius:30px;font-size:12px;font-weight:700;">✅ SELECIONADO</span>' : ''}
                            <span style="font-size:11px;color:${isFirst ? '#bfdbfe' : '#64748b'};margin-left:auto;">
                                ID: ${cartaoId.slice(0,8)}
                            </span>
                        </div>
                        <div style="font-size:12px;color:${isFirst ? '#bfdbfe' : '#475569'};padding-left:4px;">
                            📌 ${cartao.bolao} | ${tipoLabel} | 📅 ${dataCadastro}
                        </div>
                        ${isFirst ? '<div style="font-size:11px;color:#93c5fd;margin-top:4px;padding-left:4px;">🔹 Este cartão será mantido</div>' : '<div style="font-size:11px;color:#94a3b8;margin-top:4px;padding-left:4px;">🔸 Clique para manter este</div>'}
                    </div>
                `;
                
                if (isFirst) {
                    cartoesDuplicadosSelecionados[grupoId] = cartaoId;
                }
            });
            
            html += `
                    </div>
                </div>
            `;
        }
        
        // Calcular total para excluir
        let totalParaExcluir = 0;
        for (const [key, cartoes] of Object.entries(duplicados)) {
            totalParaExcluir += cartoes.length - 1;
        }
        
        html += `
            </div>
            <div style="display:flex;gap:12px;flex-wrap:wrap;justify-content:flex-end;padding-top:12px;border-top:2px solid #e2e8f0;">
                <button id="btnExcluirDuplicados" class="btn btn-danger" style="flex:1;min-width:180px;padding:14px;font-size:16px;font-weight:700;">
                    🗑️ EXCLUIR DUPLICADOS (${totalParaExcluir} cartões)
                </button>
                <button id="btnFecharDuplicados" class="btn btn-secondary" style="flex:1;min-width:120px;padding:14px;font-size:14px;">
                    FECHAR
                </button>
            </div>
        `;
        
        container.innerHTML = html;
        container.style.display = 'block';
        hideLoading();
        
        // Evento: Excluir duplicados
        document.getElementById('btnExcluirDuplicados').addEventListener('click', function() {
            const idsManter = Object.values(cartoesDuplicadosSelecionados);
            const idsParaExcluir = [];
            
            const todosIds = [];
            for (const [numerosStr, cartoes] of Object.entries(duplicados)) {
                cartoes.forEach(c => todosIds.push(c.id));
            }
            
            idsParaExcluir.push(...todosIds.filter(id => !idsManter.includes(id)));
            
            if (idsParaExcluir.length === 0) {
                showToast('⚠️ Nenhum cartão para excluir', 'warning');
                return;
            }
            
            if (!confirm(
                '⚠️ ATENÇÃO!\n\n' +
                'Você está prestes a excluir ' + idsParaExcluir.length + ' cartões duplicados.\n\n' +
                idsManter.length + ' cartões serão mantidos.\n\n' +
                'Esta ação NÃO pode ser desfeita!\n\n' +
                'Deseja continuar?'
            )) {
                return;
            }
            
            showLoading('Excluindo ' + idsParaExcluir.length + ' cartões...');
            
            let excluidos = 0;
            let erros = 0;
            
            idsParaExcluir.forEach(id => {
                db.collection('cartoes').doc(id).delete()
                    .then(() => {
                        excluidos++;
                        cartoes = cartoes.filter(c => c.id !== id);
                        console.log('✅ ' + id + ' excluído');
                        if (excluidos + erros === idsParaExcluir.length) {
                            hideLoading();
                            showToast('✅ ' + excluidos + ' cartões duplicados excluídos com sucesso!', 'success');
                            container.style.display = 'none';
                            cartoesMudaram();
                            atualizarUIComCartoesLocais();
                            atualizarBadgeTotalCartoes();
                        }
                    })
                    .catch(err => {
                        erros++;
                        console.error('❌ Erro ao excluir ' + id + ':', err);
                        if (excluidos + erros === idsParaExcluir.length) {
                            hideLoading();
                            showToast('✅ ' + excluidos + ' excluídos, ⚠️ ' + erros + ' erros', 'warning');
                            if (excluidos > 0) {
                                cartoesMudaram();
                                atualizarUIComCartoesLocais();
                                atualizarBadgeTotalCartoes();
                            }
                        }
                    });
            });
        });
        
        // Evento: Fechar
        document.getElementById('btnFecharDuplicados').addEventListener('click', function() {
            container.style.display = 'none';
        });
        
    } catch (error) {
        console.error('Erro:', error);
        hideLoading();
        showToast('❌ Erro ao verificar duplicados: ' + error.message, 'error');
        container.innerHTML = '<div style="text-align:center;padding:20px;color:#ef4444;"><div style="font-size:32px;">❌</div><div style="font-weight:600;margin-top:8px;">Erro ao verificar duplicados</div><div style="font-size:13px;color:#64748b;margin-top:4px;">' + error.message + '</div></div>';
        container.style.display = 'block';
    }
}

// ============================================
// FUNÇÃO PARA SELECIONAR DUPLICADO (GLOBAL)
// ============================================
function selecionarDuplicado(grupoId, cartaoId) {
    cartoesDuplicadosSelecionados[grupoId] = cartaoId;
    
    const items = document.querySelectorAll(`.duplicado-item[data-grupo="${grupoId}"]`);
    items.forEach(item => {
        const id = item.dataset.id;
        const isSelected = id === cartaoId;
        
        item.style.background = isSelected ? '#0071e3' : '#ffffff';
        item.style.borderColor = isSelected ? '#1d4ed8' : '#e2e8f0';
        item.style.boxShadow = isSelected ? '0 4px 12px rgba(0,113,227,0.3)' : 'none';
        
        const textSpans = item.querySelectorAll('span');
        textSpans.forEach(span => {
            if (span.style.color !== '') {
                span.style.color = isSelected ? '#ffffff' : '#1e293b';
            }
        });
        
        const allBadges = item.querySelectorAll('span[style*="background:#ffffff"]');
        allBadges.forEach(b => {
            if (b.textContent.includes('SELECIONADO')) b.remove();
        });
        
        if (isSelected) {
            if (!item.querySelector('span:contains("SELECIONADO")')) {
                const firstDiv = item.querySelector('div:first-child');
                if (firstDiv) {
                    const newBadge = document.createElement('span');
                    newBadge.style.cssText = 'background:#ffffff;color:#1d4ed8;padding:2px 14px;border-radius:30px;font-size:12px;font-weight:700;';
                    newBadge.textContent = '✅ SELECIONADO';
                    firstDiv.appendChild(newBadge);
                }
            }
            const infoDivs = item.querySelectorAll('div[style*="font-size:11px"]');
            infoDivs.forEach(div => {
                if (div.textContent.includes('mantido') || div.textContent.includes('Clique para manter')) {
                    div.textContent = '🔹 Este cartão será MANTIDO';
                    div.style.color = '#93c5fd';
                }
            });
        } else {
            const badgeToRemove = item.querySelector('span:contains("SELECIONADO")');
            if (badgeToRemove) badgeToRemove.remove();
            
            const infoDivs = item.querySelectorAll('div[style*="font-size:11px"]');
            infoDivs.forEach(div => {
                if (div.textContent.includes('mantido') || div.textContent.includes('Clique para manter')) {
                    div.textContent = '🔸 Clique para manter este';
                    div.style.color = '#94a3b8';
                }
            });
        }
    });
    
    const btnExcluir = document.getElementById('btnExcluirDuplicados');
    if (btnExcluir) {
        const todosItems = document.querySelectorAll('.duplicado-item');
        const idsManter = Object.values(cartoesDuplicadosSelecionados);
        const idsTodos = Array.from(todosItems).map(el => el.dataset.id);
        const idsParaExcluir = idsTodos.filter(id => !idsManter.includes(id));
        btnExcluir.textContent = '🗑️ EXCLUIR DUPLICADOS (' + idsParaExcluir.length + ' cartões)';
    }
}

// ============================================
// ADICIONAR CARTÕES (CADASTRO TRADICIONAL)
// ============================================
// ============================================
// EDIÇÃO CARTÃO
// ============================================
async function editarCartao(id) {
    console.log('📝 Abrindo edição do cartão:', id);
    
    try {
        const doc = await db.collection('cartoes').doc(id).get();
        if (!doc.exists) {
            showToast('❌ Cartão não encontrado', 'error');
            return;
        }
        
        const cartao = doc.data();
        const loteria = cartao.tipo || 'mega';
        
        const regras = {
            mega: { min: 6, max: 60, label: 'MEGA-SENA' },
            lotofacil: { min: 15, max: 25, label: 'LOTOFÁCIL' },
            quina: { min: 5, max: 80, label: 'QUINA' },
            maismilionaria: { min: 6, max: 50, label: '+MILIONÁRIA' },
            diadesorte: { min: 7, max: 31, label: 'DIA DE SORTE' },
            duplasena: { min: 6, max: 50, label: 'DUPLA SENA' }
        };
        
        const regra = regras[loteria] || regras.mega;
        
        let modal = document.getElementById('modalEditarCartao');
        if (modal) modal.remove();
        
        modal = document.createElement('div');
        modal.id = 'modalEditarCartao';
        modal.style.cssText = `
            position: fixed; top: 0; left: 0; width: 100%; height: 100%;
            background: rgba(0,0,0,0.8); z-index: 10000;
            display: flex; justify-content: center; align-items: center;
            padding: 20px;
        `;
        
        const numerosAtuais = (cartao.numeros || []).join(' ');
        const trevosAtuais = (cartao.trevos || []).join(' ');
        const concursoAtual = cartao.concurso || '';
        const bolaoAtual = cartao.bolao || '';
        const tipoAtual = cartao.tipoParticipacao || 'exclusivo';
        
        modal.innerHTML = `
            <div style="background: white; border-radius: 20px; max-width: 500px; width: 100%; padding: 25px; max-height: 90vh; overflow-y: auto; position: relative;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px;">
                    <h3 style="margin: 0; font-size: 18px;">✏️ EDITAR CARTÃO</h3>
                    <button id="fecharModalEditar" style="background: none; border: none; font-size: 24px; cursor: pointer; padding: 0 10px;">✕</button>
                </div>
                
                <div style="margin-bottom: 15px;">
                    <label style="display: block; font-weight: 600; font-size: 13px; margin-bottom: 5px; color: #1e293b;">🎯 LOTERIA</label>
                    <select id="editarLoteria" style="width: 100%; padding: 10px; border-radius: 10px; border: 1px solid #e2e8f0; font-size: 14px; background: #f8fafc;">
                        <option value="mega" ${loteria === 'mega' ? 'selected' : ''}>MEGA-SENA</option>
                        <option value="lotofacil" ${loteria === 'lotofacil' ? 'selected' : ''}>LOTOFÁCIL</option>
                        <option value="quina" ${loteria === 'quina' ? 'selected' : ''}>QUINA</option>
                        <option value="maismilionaria" ${loteria === 'maismilionaria' ? 'selected' : ''}>+MILIONÁRIA</option>
                        <option value="diadesorte" ${loteria === 'diadesorte' ? 'selected' : ''}>DIA DE SORTE</option>
                        <option value="duplasena" ${loteria === 'duplasena' ? 'selected' : ''}>DUPLA SENA</option>
                    </select>
                </div>

                <div style="margin-bottom: 15px;">
                    <label style="display: block; font-weight: 600; font-size: 13px; margin-bottom: 5px; color: #1e293b;">📌 CONCURSO</label>
                    <input type="number" id="editarConcurso" value="${concursoAtual}" style="width: 100%; padding: 10px; border-radius: 10px; border: 1px solid #e2e8f0; font-size: 14px;" placeholder="Ex: 2700">
                </div>

                <div style="margin-bottom: 15px;">
                    <label style="display: block; font-weight: 600; font-size: 13px; margin-bottom: 5px; color: #1e293b;">👥 BOLÃO</label>
                    <input type="text" id="editarBolao" value="${escapeHtml(bolaoAtual)}" style="width: 100%; padding: 10px; border-radius: 10px; border: 1px solid #e2e8f0; font-size: 14px;" placeholder="Ex: Quina de São João 2026">
                </div>

                <div style="margin-bottom: 15px;">
                    <label style="display: block; font-weight: 600; font-size: 13px; margin-bottom: 5px; color: #1e293b;">🔢 NÚMEROS</label>
                    <input type="text" id="editarNumeros" value="${numerosAtuais}" style="width: 100%; padding: 10px; border-radius: 10px; border: 1px solid #e2e8f0; font-size: 14px;" placeholder="Ex: 12 15 23 34 45 56">
                </div>

                <div id="editarCampoTrevos" style="margin-bottom: 15px; display: ${loteria === 'maismilionaria' ? 'block' : 'none'};">
                    <label style="display: block; font-weight: 600; font-size: 13px; margin-bottom: 5px; color: #1e293b;">🍀 TREVOS (2 a 6)</label>
                    <input type="text" id="editarTrevos" value="${trevosAtuais}" style="width: 100%; padding: 10px; border-radius: 10px; border: 1px solid #e2e8f0; font-size: 14px;" placeholder="Ex: 02 05">
                </div>

                <div id="editarCampoMesSorte" style="margin-bottom: 15px; display: ${loteria === 'diadesorte' ? 'block' : 'none'};">
                    <label style="display: block; font-weight: 600; font-size: 13px; margin-bottom: 5px; color: #1e293b;">📅 MÊS DA SORTE</label>
                    <select id="editarMesSorte" style="width: 100%; padding: 10px; border-radius: 10px; border: 1px solid #e2e8f0; font-size: 14px; background: #f8fafc;">
                        <option value="">Escolha o mês</option>
                        ${MESES_SORTE.map((m, i) => `<option value="${i + 1}" ${cartao.mesSorte === i + 1 ? 'selected' : ''}>${m}</option>`).join('')}
                    </select>
                </div>

                <div style="margin-bottom: 20px;">
                    <label style="display: block; font-weight: 600; font-size: 13px; margin-bottom: 5px; color: #1e293b;">🎟️ TIPO DE PARTICIPAÇÃO</label>
                    <select id="editarTipoParticipacao" style="width: 100%; padding: 10px; border-radius: 10px; border: 1px solid #e2e8f0; font-size: 14px; background: #f8fafc;">
                        <option value="exclusivo" ${tipoAtual === 'exclusivo' ? 'selected' : ''}>👥 Grupo Exclusivo</option>
                        <option value="cota" ${tipoAtual === 'cota' ? 'selected' : ''}>🎟️ Cota de Bolão</option>
                    </select>
                </div>
                
                <button id="salvarEdicao" style="width: 100%; padding: 14px; background: #0071e3; color: white; border: none; border-radius: 12px; font-weight: bold; font-size: 16px; cursor: pointer;">
                    💾 SALVAR ALTERAÇÕES
                </button>
            </div>
        `;
        
        document.body.appendChild(modal);
        
        document.getElementById('fecharModalEditar').addEventListener('click', function() {
            modal.remove();
        });
        
        modal.addEventListener('click', function(e) {
            if (e.target === modal) {
                modal.remove();
            }
        });
        
        document.getElementById('editarLoteria').addEventListener('change', function() {
            const loteriaSelecionada = this.value;
            const campoTrevos = document.getElementById('editarCampoTrevos');
            if (campoTrevos) campoTrevos.style.display = loteriaSelecionada === 'maismilionaria' ? 'block' : 'none';
            const campoMes = document.getElementById('editarCampoMesSorte');
            if (campoMes) campoMes.style.display = loteriaSelecionada === 'diadesorte' ? 'block' : 'none';
        });

        document.getElementById('salvarEdicao').addEventListener('click', async function() {
            const novaLoteria = document.getElementById('editarLoteria').value;
            const novoConcurso = document.getElementById('editarConcurso').value.trim();
            const novoBolao = document.getElementById('editarBolao').value.trim() || 'Sem Bolão';
            const numerosTexto = document.getElementById('editarNumeros').value.trim();
            const novoTipo = document.getElementById('editarTipoParticipacao').value;

            if (!novoConcurso) {
                showToast('⚠️ Informe o concurso!', 'warning');
                return;
            }

            if (!numerosTexto) {
                showToast('⚠️ Informe os números!', 'warning');
                return;
            }

            const numeros = (numerosTexto.match(/\d+/g) || []).map(Number);
            const regraAtual = regras[novaLoteria] || regras.mega;

            if (numeros.length < regraAtual.min) {
                showToast(`❌ ${regraAtual.label}: mínimo ${regraAtual.min} números!`, 'error');
                return;
            }
            // v125: faltava o MÁXIMO de dezenas (ex.: Mega aceitava 25)
            const regraOficial = regrasLoteria(novaLoteria);
            if (regraOficial && numeros.length > regraOficial.maxNumeros) {
                showToast(`❌ ${regraAtual.label}: máximo ${regraOficial.maxNumeros} números!`, 'error');
                return;
            }

            if (numeros.some(n => n < 1 || n > regraAtual.max)) {
                showToast(`❌ Números devem estar entre 1 e ${regraAtual.max}!`, 'error');
                return;
            }

            const numerosUnicos = [...new Set(numeros)];
            if (numerosUnicos.length !== numeros.length) {
                showToast('❌ Números duplicados! Remova repetidos.', 'error');
                return;
            }

            numeros.sort((a, b) => a - b);

            let trevos = null;
            if (novaLoteria === 'maismilionaria') {
                const trevosTexto = (document.getElementById('editarTrevos') || {}).value || '';
                const resultadoTrevos = parseTrevosTexto(trevosTexto, { min: 2, max: 6, maxValor: 6 });
                if (resultadoTrevos.erro) { showToast('❌ ' + resultadoTrevos.erro, 'error'); return; }
                trevos = resultadoTrevos.trevos;
            }

            let mesSorte = null;
            if (novaLoteria === 'diadesorte') {
                mesSorte = _mesSorteDoCampo('editarMesSorte');
                if (!mesSorte) { showToast('❌ DIA DE SORTE: escolha o Mês da Sorte!', 'error'); return; }
                if (numeros.length > 15) { showToast('❌ DIA DE SORTE: máximo 15 números!', 'error'); return; }
            }
            if (novaLoteria === 'duplasena' && numeros.length > 15) { showToast('❌ DUPLA SENA: máximo 15 números!', 'error'); return; }

            // v125: não deixar a edição criar um cartão igual a outro do
            // mesmo concurso + bolão (a importação já barra isso).
            const depois = { tipo: novaLoteria, concurso: novoConcurso, bolao: novoBolao, numeros, trevos, mesSorte };
            const igual = cartaoIgualNaLista(cartoes, id, depois);
            if (igual) {
                showToast(`❌ Já existe um cartão igual neste concurso e bolão (#${String(igual.id).slice(-6)}).`, 'error');
                return;
            }
            const antes = { tipo: cartao.tipo || 'mega', concurso: cartao.concurso, bolao: cartao.bolao || 'Sem Bolão', numeros: cartao.numeros || [], trevos: cartao.trevos || null, mesSorte: cartao.mesSorte || null };

            try {
                const camposAtualizados = {
                    tipo: novaLoteria,
                    concurso: novoConcurso,
                    bolao: novoBolao,
                    numeros: numeros,
                    trevos: trevos,
                    mesSorte: mesSorte,
                    totalNumeros: numeros.length,
                    tipoParticipacao: novoTipo,
                    admin: true,
                    dataAtualizacao: new Date().toISOString()
                };
                await db.collection('cartoes').doc(id).update(camposAtualizados);
                const idxLocal = cartoes.findIndex(c => c.id === id);
                if (idxLocal !== -1) cartoes[idxLocal] = { ...cartoes[idxLocal], ...camposAtualizados };
                // índice público (concursos/bolões do index) + cache local
                await cartoesMudaram();

                // v125: as cotas (gerencial_cotas) acham o cartão pelos
                // números — sem isso, mudar 1 dezena tirava o cartão da
                // "nossa parte" na conferência consolidada.
                let avisoCotas = '';
                try {
                    const r = await gerencialAtualizarChaveCartao(antes, depois, cartoes);
                    if (r.removidos) avisoCotas = ' · cartão mudou de concurso/loteria: informe as cotas de novo na conferência consolidada';
                } catch (e) {
                    console.warn('Cotas do cartão não atualizadas:', e);
                    avisoCotas = ' · ⚠️ não consegui atualizar as cotas deste cartão';
                }
                _consCache = { loteria: null, resultados: {}, grupos: [] };

                modal.remove();
                atualizarUIComCartoesLocais();
                // v127: mostra o que a correção mudou nos resultados (pedido
                // do usuário: corrigir cartão = corrigir TODOS os resultados
                // dele, igual no admin e no site público).
                try {
                    await mostrarRelatorioCorrecaoCartao(antes, depois, avisoCotas);
                } catch (e) {
                    console.warn('Relatório da correção não montado:', e);
                    showToast('✅ Cartão atualizado — admin e site público' + avisoCotas, avisoCotas.includes('⚠️') ? 'warning' : 'success');
                }

            } catch (error) {
                console.error('Erro ao atualizar:', error);
                showToast('❌ Erro ao atualizar cartão: ' + error.message, 'error');
            }
        });
        
    } catch (error) {
        console.error('Erro ao abrir edição:', error);
        showToast('❌ Erro ao carregar cartão para edição', 'error');
    }
}

// ============================================
// EXCLUIR 1 CARTÃO (atalho direto na lista, sem precisar marcar
// checkbox) — pedido do usuário: precisava poder corrigir um cartão
// errado (ex.: veio torto de uma importação de PDF) sem caçar o
// checkbox dele no meio da lista e usar o botão de exclusão em lote.
// ============================================
async function excluirCartaoUnico(id) {
    const cartao = cartoes.find(c => c.id === id);
    const resumo = cartao
        ? `Concurso ${cartao.concurso} · Bolão: ${cartao.bolao || 'Sem Bolão'}\nNúmeros: ${(cartao.numeros || []).join(', ')}` +
          (cartao.trevos ? `\nTrevos: ${cartao.trevos.join(', ')}` : '')
        : `Cartão #${id.slice(-6)}`;

    if (!confirm(`⚠️ Excluir este cartão?\n\n${resumo}\n\nEsta ação NÃO pode ser desfeita!`)) {
        showToast('❌ Exclusão cancelada', 'info');
        return;
    }

    showLoading('Excluindo cartão...');
    try {
        await db.collection('cartoes').doc(id).delete();
        cartoes = cartoes.filter(c => c.id !== id);
        hideLoading();
        showToast('✅ Cartão excluído!', 'success');
        cartoesMudaram();
        atualizarUIComCartoesLocais();
        atualizarBadgeTotalCartoes();
    } catch (error) {
        hideLoading();
        console.error('Erro ao excluir cartão:', error);
        showToast('❌ Erro ao excluir cartão: ' + error.message, 'error');
    }
}

// ============================================
// EXCLUIR CARTÕES SELECIONADOS
// ============================================
async function excluirSelecionados() {
    const selecionados = document.querySelectorAll('.checkbox-cartao:checked');
    
    if (selecionados.length === 0) {
        showToast('⚠️ Selecione pelo menos um cartão para excluir', 'warning');
        return;
    }
    
    const mensagemConfirmacao = 
        `⚠️ ATENÇÃO! ⚠️\n\n` +
        `Você está prestes a excluir ${selecionados.length} cartão(ões).\n\n` +
        `Esta ação NÃO pode ser desfeita!\n\n` +
        `Deseja continuar?`;
    
    if (!confirm(mensagemConfirmacao)) {
        showToast('❌ Exclusão cancelada', 'info');
        return;
    }
    
    showLoading(`Excluindo ${selecionados.length} cartão(ões)...`);
    
    let excluidos = 0;
    let erros = 0;
    const idsExcluidos = [];
    
    for (const cb of selecionados) {
        const id = cb.dataset.id;
        try {
            await db.collection('cartoes').doc(id).delete();
            excluidos++;
            idsExcluidos.push(id);
        } catch (error) {
            erros++;
        }
    }
    
    hideLoading();
    
    if (excluidos > 0) {
        showToast(`✅ ${excluidos} cartão(ões) excluído(s)! ${erros > 0 ? `⚠️ ${erros} erro(s)` : ''}`, 'success');
        cartoes = cartoes.filter(c => !idsExcluidos.includes(c.id));
        cartoesMudaram();
        atualizarUIComCartoesLocais();
        atualizarBadgeTotalCartoes();
        atualizarContadorSelecionados();
    } else {
        showToast('❌ Nenhum cartão foi excluído', 'error');
    }
}

function atualizarContadorSelecionados() {
    const qtd = document.querySelectorAll('.checkbox-cartao:checked').length;
    const total = document.querySelectorAll('.checkbox-cartao').length;
    const rotulo = document.getElementById('bsQtd');
    if (rotulo) rotulo.textContent = qtd ? `${qtd} ${qtd === 1 ? 'marcado' : 'marcados'}` : 'Toque nos cartões para marcar';
    const todos = document.getElementById('bsTodos');
    if (todos) todos.textContent = total && qtd === total ? 'Desmarcar todos' : 'Marcar todos';
    ['btnAlterarBolao', 'btnAlterarTipo', 'btnExcluirSelecionados'].forEach(id => {
        const b = document.getElementById(id);
        if (b) b.disabled = qtd === 0;
    });
}

// ============================================
// v147: MODO SELECIONAR, MENU ⋯ E FICHA DO CARTÃO
// ============================================
var _modoSelecao = false;

// Puro/testável: grupos por bolão na ordem em que aparecem na lista já ordenada.
function agruparCartoesPorBolao(lista) {
    const mapa = new Map();
    for (const c of lista || []) {
        const nome = (c.bolao || '').trim() || 'Sem Bolão';
        if (!mapa.has(nome)) mapa.set(nome, []);
        mapa.get(nome).push(c);
    }
    return [...mapa].map(([nome, cartoes]) => ({ nome, cartoes }));
}

function definirModoSelecao(ligar) {
    _modoSelecao = !!ligar;
    if (!_modoSelecao) document.querySelectorAll('.checkbox-cartao:checked').forEach(cb => { cb.checked = false; });
    document.querySelectorAll('.cartao-item.marcado').forEach(el => { if (!_modoSelecao) el.classList.remove('marcado'); });
    const lista = document.getElementById('cartoesLista');
    if (lista) lista.classList.toggle('selecionando', _modoSelecao);
    const barra = document.getElementById('barraSelecao');
    if (barra) barra.hidden = !_modoSelecao;
    document.body.classList.toggle('com-barra-selecao', _modoSelecao);
    const btn = document.getElementById('btnModoSelecionar');
    if (btn) { btn.textContent = _modoSelecao ? 'Pronto' : 'Selecionar'; btn.classList.toggle('ativo', _modoSelecao); }
    atualizarContadorSelecionados();
}

function ligarListaCartoesV147() {
    const sel = document.getElementById('btnModoSelecionar');
    if (sel) sel.onclick = () => definirModoSelecao(!_modoSelecao);
    const canc = document.getElementById('bsCancelar');
    if (canc) canc.onclick = () => definirModoSelecao(false);
    const todos = document.getElementById('bsTodos');
    if (todos) todos.onclick = () => {
        const cbs = [...document.querySelectorAll('.checkbox-cartao')];
        const marcar = cbs.some(cb => !cb.checked);
        cbs.forEach(cb => { cb.checked = marcar; cb.closest('.cartao-item')?.classList.toggle('marcado', marcar); });
        atualizarContadorSelecionados();
    };
    const mais = document.getElementById('btnMaisLista');
    const menu = document.getElementById('menuMaisLista');
    if (mais && menu) {
        const fechar = () => { menu.hidden = true; mais.setAttribute('aria-expanded', 'false'); };
        mais.onclick = e => { e.stopPropagation(); menu.hidden = !menu.hidden; mais.setAttribute('aria-expanded', String(!menu.hidden)); };
        menu.addEventListener('click', fechar);
        document.addEventListener('click', e => { if (!menu.hidden && !e.target.closest('.mais-wrap')) fechar(); });
        document.addEventListener('keydown', e => { if (e.key === 'Escape') fechar(); });
    }
    // sair da aba Meus cartões desliga o modo Selecionar (a barra é fixa na tela)
    document.addEventListener('click', e => {
        const aba = e.target.closest('.aba-topo, .menu-item, [data-topo]');
        if (aba && _modoSelecao && !(aba.dataset.topo === 'cartoes' && aba.dataset.aba === 'lista')) definirModoSelecao(false);
    }, true);
}

// v148: atalhos entre as telas de um mesmo bolão (Pessoas ↔ Cartões ↔ Dinheiro ↔ No site)
function atalhosBolaoHtml(bolao, onde, atrasados = 0) {
    const titulo = (bolao && bolao.titulo) || '';
    const t = escapeHtml(titulo);
    const bts = [];
    bts.push(`<button type="button" data-atalho="cartoes" data-titulo="${t}">${rotuloAtalhoCartoes(titulo)}</button>`);
    if (onde !== 'pessoas') bts.push(`<button type="button" data-atalho="pessoas" data-id="${escapeHtml(bolao.id || '')}">👥 Pessoas</button>`);
    if (onde !== 'site') bts.push(`<button type="button" data-atalho="site">🌐 Como aparece no site</button>`);
    if (onde === 'pessoas' && atrasados) bts.push(`<button type="button" data-atalho="cobrar">💰 Cobrar ${atrasados} em atraso</button>`);
    return `<div class="atalhos-bolao">${bts.join('')}</div>`;
}

function rotuloAtalhoCartoes(titulo) {
    const n = cartoes.filter(c => (c.bolao || '').trim() === String(titulo).trim()).length;
    return `📋 ${n ? `Ver os ${n} ${n === 1 ? 'cartão' : 'cartões'}` : 'Ver cartões'}`;
}
// os bolões costumam carregar antes dos cartões: acerta a contagem depois
function atualizarAtalhosCartoes() {
    document.querySelectorAll('[data-atalho="cartoes"]').forEach(b => { b.textContent = rotuloAtalhoCartoes(b.dataset.titulo || ''); });
}

function verCartoesDoBolao(titulo) {
    const meus = cartoes.filter(c => (c.bolao || '').trim() === String(titulo).trim());
    irPara('cartoes', 'lista');
    if (meus.length && !meus.some(c => (c.tipo || 'mega') === loteriaAdmin)) setLoteriaAdmin(meus[0].tipo || 'mega');
    const fc = document.getElementById('filtroConcursoLista'); if (fc) fc.value = 'todos';
    carregarBoloesFiltro();
    const fb = document.getElementById('filtroBolaoLista');
    if (fb) fb.value = [...fb.options].some(o => o.value === titulo) ? titulo : 'todos';
    const bu = document.getElementById('buscaCartoesLista'); if (bu) bu.value = '';
    exibirCartoesAdmin();
}

document.addEventListener('click', e => {
    const b = e.target.closest('[data-atalho]');
    if (b) {
        const a = b.dataset.atalho;
        if (a === 'cartoes') verCartoesDoBolao(b.dataset.titulo || '');
        else if (a === 'site') irPara('boloes', 'site');
        else if (a === 'cobrar') irPara('dinheiro', 'atrasados');
        else if (a === 'pessoas') { if (b.dataset.id) abrirDetalhesDoBolao(b.dataset.id); else irPara('boloes', 'situacao'); }
        return;
    }
    const ir = e.target.closest('#oqueFazer [data-ir]');
    if (ir) {
        const [topo, aba] = ir.dataset.ir.split('/');
        document.getElementById('oqueFazer').open = false;
        irPara(topo, aba);
        if (ir.dataset.selecionar && !_modoSelecao) definirModoSelecao(true);
        if (ir.dataset.foco) setTimeout(() => document.getElementById(ir.dataset.foco)?.focus(), 50);
    }
});

function abrirFichaCartao(id) {
    const c = cartoes.find(x => x.id === id);
    if (!c) return;
    document.getElementById('fichaCartao')?.remove();
    const rec = c.recibo;
    const dh = (d, hr) => d ? `${escapeHtml(d)}${hr ? ' às ' + escapeHtml(hr) : ''}` : '—';
    const linha = (rot, val) => `<div class="ficha-linha"><span>${rot}</span><span>${val}</span></div>`;
    const fundo = document.createElement('div');
    fundo.id = 'fichaCartao';
    fundo.className = 'ficha-fundo';
    fundo.innerHTML = `
        <div class="ficha" role="dialog" aria-modal="true" aria-labelledby="fichaTitulo">
            <div class="ficha-pega"></div>
            <h3 id="fichaTitulo">Cartão #${escapeHtml((c.id || '').slice(-6))}</h3>
            <div class="ficha-sub">${escapeHtml(ROTULO_LOTERIA[c.tipo] || c.tipo || '')} · concurso ${escapeHtml(String(c.concurso))}</div>
            <div class="numeros-cartao-lista" style="margin-bottom:8px;">${(c.numeros || []).map(n => `<span class="numero-cartao-badge">${String(n).padStart(2, '0')}</span>`).join('')}</div>
            ${c.trevos ? `<div class="numeros-cartao-lista" style="margin-bottom:8px;">${c.trevos.map(t => `<span class="numero-cartao-badge" style="background:#dcfce7;color:#166534;">🍀${String(t).padStart(2, '0')}</span>`).join('')}</div>` : ''}
            ${c.mesSorte ? `<div class="numeros-cartao-lista" style="margin-bottom:8px;">${_badgeMesSorte(c.mesSorte)}</div>` : ''}
            ${linha('Bolão', escapeHtml(c.bolao || 'Sem Bolão'))}
            ${linha('Tipo', c.tipoParticipacao === 'cota' ? '🎟️ Cota' : '👥 Exclusivo')}
            ${rec ? linha('Aposta', dh(rec.dataAposta, rec.horaAposta)) : ''}
            ${rec ? linha('Compra', dh(rec.dataCompra, rec.horaCompra)) : ''}
            ${rec && rec.cota ? linha('Cota', escapeHtml(rec.cota)) : ''}
            ${rec && rec.loterica ? linha('Lotérica', escapeHtml(rec.loterica)) : ''}
            ${(() => { const imp = dataImportacaoCartao(c); return imp ? linha(rec ? 'Cadastrado' : 'Importado em', `${imp.data} às ${imp.hora}`) : ''; })()}
            <div class="ficha-acoes">
                <button type="button" class="principal" data-f="editar">✏️ Editar números</button>
                <button type="button" data-f="mover">🏷️ Mover para outro bolão</button>
                <button type="button" data-f="data">🧾 ${rec ? 'Corrigir' : 'Informar'} data/hora da compra</button>
                <button type="button" class="perigo" data-f="apagar">🗑️ Apagar cartão</button>
                <button type="button" class="fechar" data-f="fechar">Fechar</button>
            </div>
        </div>`;
    document.body.appendChild(fundo);
    const fechar = () => fundo.remove();
    fundo.addEventListener('click', e => {
        if (e.target === fundo) { fechar(); return; }
        const b = e.target.closest('[data-f]');
        if (!b) return;
        const acao = b.dataset.f;
        fechar();
        if (acao === 'editar') editarCartao(id);
        else if (acao === 'mover') abrirModalAlterarBolao([c]);
        else if (acao === 'data') informarDataReciboManual(id);
        else if (acao === 'apagar') excluirCartaoUnico(id);
    });
    fundo.querySelector('[data-f="editar"]').focus();
}

// ============================================
// ALTERAR TIPO DE PARTICIPAÇÃO EM LOTE
// ============================================
// ============================================
// v144: ALTERAR O BOLÃO DE CARTÕES JÁ CADASTRADOS
// ============================================
// Pedido do usuário: cadastrou cartões no bolão "Mega da Virada Cotas" mas
// era "Mega da Virada 2026 Cotas". Age nos cartões SELECIONADOS ou, sem
// seleção, em TODOS os cartões da lista filtrada na tela. Só muda o campo
// `bolao` -- as cotas (gerencial_cotas) acham o cartão pelos números, não
// pelo nome, e acertos/resultados são calculados na hora a partir do
// cartão; o índice público e a vitrine são republicados (cartoesMudaram).
var _cartoesListados = [];

// Puro/testável: quais cartões mudam, quais já estão no destino e quais
// ficariam repetidos no bolão de destino (mesma loteria, concurso e jogo).
function planejarTrocaBolao(todos, alvos, novoNome) {
    const destino = _nomeBolao(novoNome);
    const idsAlvo = new Set(alvos.map(c => c.id));
    const ocupadas = new Map();
    for (const c of todos || []) {
        if (idsAlvo.has(c.id) || _nomeBolao(c.bolao) !== destino) continue;
        ocupadas.set(`${c.tipo || 'mega'}|${c.concurso}|${_chaveCartaoGerencial(c)}`, c.id);
    }
    const mover = [], jaNoDestino = [], repetidos = [];
    for (const c of alvos) {
        if (_nomeBolao(c.bolao) === destino) { jaNoDestino.push(c.id); continue; }
        const k = `${c.tipo || 'mega'}|${c.concurso}|${_chaveCartaoGerencial(c)}`;
        if (ocupadas.has(k)) { repetidos.push({ id: c.id, igualA: ocupadas.get(k) }); continue; }
        ocupadas.set(k, c.id);
        mover.push(c.id);
    }
    return { destino, mover, jaNoDestino, repetidos };
}

function _alvosTrocaBolao() {
    const marcados = [...document.querySelectorAll('.checkbox-cartao:checked')].map(cb => cb.dataset.id);
    if (marcados.length) {
        const ids = new Set(marcados);
        return { alvos: cartoes.filter(c => ids.has(c.id)), origem: 'selecionados' };
    }
    return { alvos: _cartoesListados.slice(), origem: 'filtro' };
}

function abrirModalAlterarBolao(alvosForcados) {
    const { alvos, origem } = Array.isArray(alvosForcados) ? { alvos: alvosForcados, origem: 'um' } : _alvosTrocaBolao();
    if (!alvos.length) {
        showToast('⚠️ Nenhum cartão na lista — filtre o concurso/bolão ou selecione cartões', 'warning');
        return;
    }
    const contagem = {};
    alvos.forEach(c => {
        const k = `${_nomeBolao(c.bolao)} · concurso ${c.concurso}`;
        contagem[k] = (contagem[k] || 0) + 1;
    });
    const deOnde = Object.entries(contagem).sort((a, b) => b[1] - a[1])
        .map(([k, n]) => `<div>• ${escapeHtml(k)}: <b>${n}</b></div>`).join('');
    const nomes = [...new Set([
        ...cartoes.filter(c => (c.tipo || 'mega') === loteriaAdmin).map(c => _nomeBolao(c.bolao)),
        ...(boloes || []).map(b => b.titulo).filter(Boolean),
    ])].sort((a, b) => a.localeCompare(b));
    const titulos = new Set((boloes || []).map(b => b.titulo).filter(Boolean));

    let modal = document.getElementById('modalAlterarBolao');
    if (modal) modal.remove();
    modal = document.createElement('div');
    modal.id = 'modalAlterarBolao';
    modal.style.cssText = 'position:fixed; inset:0; background:rgba(0,0,0,0.8); z-index:10001; display:flex; justify-content:center; align-items:flex-start; padding:20px; overflow-y:auto;';
    modal.innerHTML = `
        <div style="background:white; border-radius:20px; max-width:440px; width:100%; padding:22px; margin-top:10px;">
            <div style="font-weight:bold; font-size:19px; margin-bottom:6px;">🏷️ Mover para outro bolão</div>
            <div style="font-size:13px; color:#475569; margin-bottom:10px;">
                ${origem === 'filtro' ? `<div class="aviso-todos-filtro">Nenhum cartão marcado: vai mudar <b>todos os ${alvos.length}</b> cartões que estão na lista agora.</div>` : ''}
                ${alvos.length} cartão(ões) ${origem === 'selecionados' ? 'marcado(s)' : origem === 'um' ? '' : 'da lista na tela'}:
                <div style="margin-top:4px;">${deOnde}</div>
            </div>
            <label style="font-size:13px; font-weight:600;">Novo nome do bolão</label>
            <input id="novoNomeBolao" list="listaNomesBolao" class="form-control" autocomplete="off" style="width:100%; font-size:16px; margin:4px 0 6px;">
            <datalist id="listaNomesBolao">${nomes.map(n => `<option value="${escapeHtml(n)}">`).join('')}</datalist>
            <div id="avisoTrocaBolao" style="font-size:12.5px; min-height:34px; margin-bottom:12px;"></div>
            <button id="btnConfirmarTrocaBolao" disabled style="width:100%; padding:13px; background:#0071e3; color:white; border:none; border-radius:12px; font-weight:bold; font-size:16px; cursor:pointer; opacity:.5;">Mover</button>
            <button id="btnCancelarTrocaBolao" style="width:100%; padding:10px; background:transparent; color:#64748b; border:none; font-size:13px; cursor:pointer;">Cancelar</button>
        </div>`;
    document.body.appendChild(modal);

    const input = document.getElementById('novoNomeBolao');
    const aviso = document.getElementById('avisoTrocaBolao');
    const btn = document.getElementById('btnConfirmarTrocaBolao');
    let plano = null;
    const avaliar = () => {
        const nome = input.value.trim();
        plano = nome ? planejarTrocaBolao(cartoes, alvos, nome) : null;
        const ok = !!(plano && plano.mover.length && !plano.repetidos.length);
        btn.disabled = !ok;
        btn.style.opacity = ok ? '1' : '.5';
        if (!plano) { aviso.innerHTML = ''; return; }
        const partes = [];
        if (plano.mover.length) partes.push(`✅ ${plano.mover.length} cartão(ões) vão para <b>${escapeHtml(plano.destino)}</b>.`);
        if (plano.jaNoDestino.length) partes.push(`${plano.jaNoDestino.length} já estão nesse bolão (ficam como estão).`);
        if (plano.repetidos.length) partes.push(`<span style="color:#b91c1c;">❌ ${plano.repetidos.length} cartão(ões) já existem iguais em ${escapeHtml(plano.destino)} (mesmo concurso e jogo) — exclua os repetidos antes (🔍 Verificar duplicados).</span>`);
        if (plano.mover.length && !titulos.has(plano.destino)) partes.push(`<span style="color:#b45309;">⚠️ Nenhum bolão de participantes tem esse título exato — o link de cartões do bolão usa o nome igual ao título.</span>`);
        if (!plano.mover.length && !plano.repetidos.length) partes.push('Nada a alterar.');
        aviso.innerHTML = partes.join('<br>');
    };
    input.oninput = avaliar;
    btn.onclick = () => { if (plano && !btn.disabled) aplicarTrocaBolao(plano, modal); };
    document.getElementById('btnCancelarTrocaBolao').onclick = () => modal.remove();
    modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
    setTimeout(() => input.focus(), 50);
}

async function aplicarTrocaBolao(plano, modal) {
    if (modal) modal.remove();
    const agora = new Date().toISOString();
    const campos = { bolao: plano.destino, admin: true, dataAtualizacao: agora };
    showLoading(`Alterando o bolão de ${plano.mover.length} cartão(ões)...`);
    let feitos = 0, erro = null;
    try {
        for (let i = 0; i < plano.mover.length; i += 400) {
            const lote = db.batch();
            const ids = plano.mover.slice(i, i + 400);
            ids.forEach(id => lote.update(db.collection('cartoes').doc(id), campos));
            await lote.commit();
            ids.forEach(id => {
                const idx = cartoes.findIndex(c => c.id === id);
                if (idx !== -1) cartoes[idx] = { ...cartoes[idx], ...campos };
            });
            feitos += ids.length;
        }
    } catch (e) {
        console.error('Erro ao alterar bolão:', e);
        erro = e;
    }
    hideLoading();
    if (feitos) {
        _consCache = { loteria: null, resultados: {}, grupos: [] };
        carregarBoloesFiltro();
        const sel = document.getElementById('filtroBolaoLista');
        if (sel && [...sel.options].some(o => o.value === plano.destino)) sel.value = plano.destino;
        atualizarUIComCartoesLocais();
        try { await cartoesMudaram(); } catch (e) { console.warn('Índice público não republicado:', e); }
    }
    if (erro) showToast(`⚠️ ${feitos} de ${plano.mover.length} alterados — erro: ${erro.message}. Recarregue e tente de novo para os que faltaram.`, 'error');
    else showToast(`✅ ${feitos} cartão(ões) agora no bolão "${plano.destino}" — admin e site público`, 'success');
}

function abrirModalAlterarTipo() {
    const selecionados = document.querySelectorAll('.checkbox-cartao:checked');
    if (selecionados.length === 0) {
        showToast('⚠️ Selecione pelo menos um cartão para alterar', 'warning');
        return;
    }

    let modal = document.getElementById('modalAlterarTipo');
    if (modal) modal.remove();

    modal = document.createElement('div');
    modal.id = 'modalAlterarTipo';
    modal.style.cssText = `
        position: fixed; top: 0; left: 0; width: 100%; height: 100%;
        background: rgba(0,0,0,0.8); z-index: 10001;
        display: flex; justify-content: center; align-items: center;
        padding: 20px;
    `;

    modal.innerHTML = `
        <div style="background: white; border-radius: 20px; max-width: 380px; width: 100%; padding: 25px; text-align: center;">
            <div style="font-size: 32px; margin-bottom: 8px;">🔄</div>
            <div style="font-weight: bold; font-size: 18px; margin-bottom: 4px;">ALTERAR TIPO</div>
            <div style="font-size: 13px; color: #64748b; margin-bottom: 20px;">${selecionados.length} cartão(ões) selecionado(s) — escolha o novo tipo:</div>
            <button id="btnTipoExclusivo" style="width:100%; padding: 14px; background: #0071e3; color: white; border: none; border-radius: 12px; font-weight: bold; font-size: 15px; cursor: pointer; margin-bottom: 10px;">👥 GRUPO EXCLUSIVO</button>
            <button id="btnTipoCota" style="width:100%; padding: 14px; background: #8b5cf6; color: white; border: none; border-radius: 12px; font-weight: bold; font-size: 15px; cursor: pointer; margin-bottom: 10px;">🎟️ COTA DE BOLÃO</button>
            <button id="btnCancelarAlterarTipo" style="width:100%; padding: 10px; background: transparent; color: #64748b; border: none; font-size: 13px; cursor: pointer;">Cancelar</button>
        </div>
    `;

    document.body.appendChild(modal);

    document.getElementById('btnTipoExclusivo').onclick = () => aplicarAlteracaoTipo('exclusivo');
    document.getElementById('btnTipoCota').onclick = () => aplicarAlteracaoTipo('cota');
    document.getElementById('btnCancelarAlterarTipo').onclick = () => modal.remove();
    modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
}

async function aplicarAlteracaoTipo(novoTipo) {
    const modal = document.getElementById('modalAlterarTipo');
    if (modal) modal.remove();

    const selecionados = document.querySelectorAll('.checkbox-cartao:checked');
    if (selecionados.length === 0) return;

    showLoading(`Alterando ${selecionados.length} cartão(ões)...`);

    let atualizados = 0;
    let erros = 0;
    for (const cb of selecionados) {
        const id = cb.dataset.id;
        try {
            const camposTipo = {
                tipoParticipacao: novoTipo,
                admin: true,
                dataAtualizacao: new Date().toISOString()
            };
            await db.collection('cartoes').doc(id).update(camposTipo);
            const idx = cartoes.findIndex(c => c.id === id);
            if (idx !== -1) cartoes[idx] = { ...cartoes[idx], ...camposTipo };
            atualizados++;
        } catch (error) {
            erros++;
        }
    }

    hideLoading();

    if (atualizados > 0) {
        const label = novoTipo === 'cota' ? 'Cota de Bolão' : 'Grupo Exclusivo';
        showToast(`✅ ${atualizados} cartão(ões) alterado(s) para ${label}!${erros > 0 ? ` ⚠️ ${erros} erro(s)` : ''}`, 'success');
        cartoesMudaram();
        atualizarUIComCartoesLocais();
    } else {
        showToast('❌ Nenhum cartão foi alterado', 'error');
    }
}

// ============================================
// EXPORTAR CARTÕES
// ============================================
async function exportarCartoes() {
    const cartoesFiltrados = cartoes.filter(c => c.tipo === loteriaAdmin);
    if (cartoesFiltrados.length === 0) { showToast('⚠️ Nenhum cartão', 'warning'); return; }
    const ehMilionaria = loteriaAdmin === 'maismilionaria';
    const ehDiaDeSorte = loteriaAdmin === 'diadesorte';
    const dados = [ehMilionaria
        ? ['ID', 'Concurso', 'Bolão', 'Números', 'Trevos', 'Quantidade', 'Data']
        : ehDiaDeSorte
            ? ['ID', 'Concurso', 'Bolão', 'Números', 'Mês da Sorte', 'Quantidade', 'Data']
            : ['ID', 'Concurso', 'Bolão', 'Números', 'Quantidade', 'Data']];
    for (const cartao of cartoesFiltrados) {
        const linha = [
            cartao.id.slice(-6),
            cartao.concurso,
            cartao.bolao || 'Sem Bolão',
            (cartao.numeros || []).join(' - '),
        ];
        if (ehMilionaria) linha.push((cartao.trevos || []).join(' - '));
        if (ehDiaDeSorte) linha.push(nomeMesSorte(cartao.mesSorte));
        linha.push((cartao.numeros || []).length,
            cartao.dataCadastro ? new Date(cartao.dataCadastro).toLocaleDateString('pt-BR') : '');
        dados.push(linha);
    }
    const ws = XLSX.utils.aoa_to_sheet(dados);
    const wb = XLSX.utils.book_new();
    const nomeAba = loteriaAdmin === 'mega' ? 'Mega' : loteriaAdmin === 'lotofacil' ? 'Lotofacil'
        : loteriaAdmin === 'maismilionaria' ? 'MaisMilionaria' : loteriaAdmin === 'diadesorte' ? 'DiaDeSorte'
        : loteriaAdmin === 'duplasena' ? 'DuplaSena' : 'Quina';
    XLSX.utils.book_append_sheet(wb, ws, `Cartoes_${nomeAba}`);
    XLSX.writeFile(wb, `boloes_selecionados_${loteriaAdmin}_${new Date().toISOString().slice(0,19).replace(/:/g, '-')}.xlsx`);
    showToast(`📊 ${cartoesFiltrados.length} cartões exportados!`, 'success');
}

// ============================================
// IMPORTAR EXCEL
// ============================================
// ============================================
// GERAR LINKS DOS PARTICIPANTES
// ============================================
// ============================================
// v161: ACHAR UMA PESSOA — digita o nome (ou telefone) e vê todos os bolões
// dela, com o link de cada um logo abaixo. Pedido do usuário: "tenho que
// consultar um a um... quero escrever o nome e ver todos os bolões".
// ============================================
// Puro (testável): agrupa por pessoa (telefone; sem telefone, nome) as que
// batem com o termo. Todas as palavras digitadas precisam estar no nome
// (sem acento/maiúscula); 4+ dígitos também procuram no telefone.
function buscarPessoasNosBoloes(listaBoloes, termo) {
    const t = semAcento(String(termo || '')).toLowerCase().trim();
    const digitos = String(termo || '').replace(/\D/g, '');
    const palavras = t.split(/\s+/).filter(Boolean);
    if (t.replace(/\s/g, '').length < 2 && digitos.length < 4) return [];
    const pessoas = new Map();
    for (const b of listaBoloes || []) {
        for (const p of (b && b.participantes) || []) {
            if (!p || !p.nome) continue;
            const nomeN = semAcento(String(p.nome)).toLowerCase();
            const tel = String(p.telefone || '').replace(/\D/g, '');
            const porNome = palavras.length && palavras.every(w => nomeN.includes(w));
            const porTel = digitos.length >= 4 && tel.includes(digitos);
            if (!porNome && !porTel) continue;
            const chave = _chavePessoaFinanceiro(p.nome, p.telefone);
            if (!pessoas.has(chave)) pessoas.set(chave, { nome: String(p.nome).trim(), telefone: p.telefone || '', boloes: [] });
            const pe = pessoas.get(chave);
            if (pe.boloes.some(x => x.id === b.id)) continue;
            pe.boloes.push({ id: b.id, titulo: b.titulo || 'Bolão', loteria: b.loteria || '', cotas: p.quantidadeCotas || 1, situacao: p.situacao || '' });
        }
    }
    const lista = [...pessoas.values()];
    lista.forEach(pe => pe.boloes.sort((x, y) => x.titulo.localeCompare(y.titulo, 'pt-BR')));
    return lista.sort((x, y) => x.nome.localeCompare(y.nome, 'pt-BR'));
}
// Puro (testável): texto pronto para o WhatsApp, sem valores.
function textoBoloesPessoa(pe, linkFn) {
    const linhas = [`Bolões de ${pe.nome}:`, ''];
    for (const b of pe.boloes) linhas.push(`• ${b.titulo}`, linkFn(b.id), '');
    return linhas.join('\n').trim();
}
let _bpUltimo = [], _bpTimer = null;
async function _bpRenderizar() {
    const inp = document.getElementById('buscaPessoaGlobal'), out = document.getElementById('buscaPessoaResultado');
    if (!inp || !out) return;
    const termo = inp.value;
    let lista;
    try { lista = await obterBoloesPublicados(); }
    catch (e) { out.innerHTML = '<div class="empty-state">❌ Não carregou os bolões. Confira a internet e tente de novo.</div>'; return; }
    if (inp.value !== termo) return;  // digitou mais enquanto carregava
    if (!termo.trim()) { out.innerHTML = '<div class="dica-bolao">Mostra todos os bolões em que a pessoa participa, com o link de cada um.</div>'; _bpUltimo = []; return; }
    _bpUltimo = buscarPessoasNosBoloes(lista, termo);
    if (!_bpUltimo.length) { out.innerHTML = '<div class="empty-state">Ninguém com esse nome ou telefone nos bolões.</div>'; return; }
    const rotSit = s => (s === 'quitado' || s === 'pago') ? '✅ Quitado' : '⏳ Em andamento';
    out.innerHTML = (_bpUltimo.length > 1 ? `<div class="dica-bolao">${_bpUltimo.length} pessoas encontradas</div>` : '') + _bpUltimo.map((pe, i) => `
        <div class="bp-pessoa">
            <div class="bp-topo">
                <div><div class="bp-nome">${escapeHtml(pe.nome)}</div>
                <div class="bp-sub">${pe.telefone ? '📞 ' + escapeHtml(pe.telefone) + ' · ' : ''}${pe.boloes.length} ${pe.boloes.length === 1 ? 'bolão' : 'bolões'}</div></div>
                <button type="button" data-bp-copiar-tudo="${i}">📱 Copiar todos os links</button>
            </div>
            ${pe.boloes.map(b => {
                const link = gerarLinkParticipantes(b.id);
                return `<div class="bp-bolao">
                    <div class="bp-tit">${escapeHtml(b.titulo)}</div>
                    <div class="bp-sub">🎰 ${escapeHtml(ROTULO_LOTERIA[b.loteria] || b.loteria || '—')} · 🎟️ ${escapeHtml(_txtCotas(b.cotas))} · ${rotSit(b.situacao)}</div>
                    <div class="bp-link"><code>${escapeHtml(link)}</code>
                        <button type="button" data-bp-copiar="${escapeHtml(link)}">📋 Copiar</button>
                        <a href="${escapeHtml(link)}" target="_blank" rel="noopener">Abrir</a></div>
                </div>`;
            }).join('')}
        </div>`).join('');
}
async function _bpCopiar(texto, ok) {
    try { await navigator.clipboard.writeText(texto); showToast(ok, 'success'); }
    catch (e) { showToast('⚠️ Não copiou. Segure o dedo no link para copiar.', 'warning'); }
}
document.addEventListener('input', e => {
    if (!e.target || e.target.id !== 'buscaPessoaGlobal') return;
    clearTimeout(_bpTimer);
    _bpTimer = setTimeout(_bpRenderizar, 200);
});
document.addEventListener('click', e => {
    const um = e.target.closest && e.target.closest('[data-bp-copiar]');
    if (um) return _bpCopiar(um.dataset.bpCopiar, '✅ Link copiado');
    const tudo = e.target.closest && e.target.closest('[data-bp-copiar-tudo]');
    if (tudo) { const pe = _bpUltimo[Number(tudo.dataset.bpCopiarTudo)]; if (pe) _bpCopiar(textoBoloesPessoa(pe, gerarLinkParticipantes), '✅ Links copiados — é só colar no WhatsApp'); }
});

function gerarLinkParticipantes(bolaoId) {
    const baseUrl = new URL('participantes.html', window.location.href).href;
    return `${baseUrl}?bolao=${bolaoId}`;
}

function mostrarModalLink(bolaoId, bolaoTitulo) {
    const link = gerarLinkParticipantes(bolaoId);
    
    let modal = document.getElementById('modalLinkParticipantes');
    if (modal) modal.remove();
    
    modal = document.createElement('div');
    modal.id = 'modalLinkParticipantes';
    modal.style.cssText = `
        position: fixed; top: 0; left: 0; width: 100%; height: 100%;
        background: rgba(0,0,0,0.8); z-index: 10001;
        display: flex; justify-content: center; align-items: center;
        padding: 20px;
    `;
    
    modal.innerHTML = `
        <div style="background: white; border-radius: 20px; max-width: 450px; width: 100%; padding: 25px; text-align: center;">
            <div style="font-size: 32px; margin-bottom: 10px;">📋</div>
            <div style="font-weight: bold; font-size: 18px; margin-bottom: 4px;">LINK DO BOLÃO</div>
            <div style="font-size: 13px; color: #64748b; margin-bottom: 15px;">${bolaoTitulo}</div>
            <div style="background: #f1f5f9; padding: 12px; border-radius: 10px; margin-bottom: 16px; word-break: break-all;">
                <code style="font-size: 12px; color: #1e293b;">${link}</code>
            </div>
            <div style="display: flex; gap: 10px;">
                <button id="btnCopiarLink" style="flex: 1; padding: 12px; background: #0071e3; color: white; border: none; border-radius: 12px; font-weight: bold; cursor: pointer; font-size: 14px;">📋 COPIAR LINK</button>
                <button id="btnFecharModalLink" style="flex: 1; padding: 12px; background: #64748b; color: white; border: none; border-radius: 12px; font-weight: bold; cursor: pointer; font-size: 14px;">FECHAR</button>
            </div>
            <div id="feedbackCopiar" style="display: none; margin-top: 10px; padding: 8px; background: #d1fae5; border-radius: 8px; color: #065f46; font-size: 13px;">✅ Link copiado com sucesso!</div>
        </div>
    `;
    
    document.body.appendChild(modal);
    
    document.getElementById('btnCopiarLink').onclick = async function() {
        try {
            await navigator.clipboard.writeText(link);
            const feedback = document.getElementById('feedbackCopiar');
            feedback.style.display = 'block';
            feedback.textContent = '✅ Link copiado com sucesso!';
            this.style.background = '#10b981';
            this.textContent = '✅ COPIADO!';
            setTimeout(() => {
                this.style.background = '#0071e3';
                this.textContent = '📋 COPIAR LINK';
                feedback.style.display = 'none';
            }, 3000);
            showToast('📋 Link copiado! Compartilhe no WhatsApp', 'success');
        } catch (error) {
            const codeElement = document.querySelector('#modalLinkParticipantes code');
            if (codeElement) {
                const range = document.createRange();
                range.selectNode(codeElement);
                window.getSelection().removeAllRanges();
                window.getSelection().addRange(range);
                try {
                    document.execCommand('copy');
                    showToast('📋 Link copiado!', 'success');
                } catch (e) {
                    showToast('❌ Não foi possível copiar. Copie manualmente.', 'error');
                }
            }
        }
    };
    
    document.getElementById('btnFecharModalLink').onclick = () => modal.remove();
    modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
}

function adicionarBotaoLinkParticipantes() {
    document.querySelectorAll('.btn-link-participantes').forEach(btn => {
        const novoBtn = btn.cloneNode(true);
        btn.parentNode.replaceChild(novoBtn, btn);
        novoBtn.addEventListener('click', function() {
            const bolaoId = this.dataset.id;
            const bolaoTitulo = this.dataset.titulo || 'Bolão';
            mostrarModalLink(bolaoId, bolaoTitulo);
        });
    });
}

// ============================================
// FUNÇÕES DO CADASTRO EM LOTE
// ============================================
function inicializarGradeNumeros() {
    const grade = document.getElementById('gradeNumeros');
    if (!grade) return;
    
    grade.innerHTML = '';
    for (let i = 1; i <= TOTAL_NUMEROS; i++) {
        const btn = document.createElement('button');
        btn.className = 'numero-btn';
        btn.dataset.numero = i;
        btn.textContent = i.toString().padStart(2, '0');
        btn.onclick = () => toggleNumero(i);
        grade.appendChild(btn);
    }
}

function toggleNumero(numero) {
    const cartao = cartoesLote[cartaoAtualIndex];
    if (!cartao) return;
    
    const index = cartao.indexOf(numero);
    if (index > -1) {
        cartao.splice(index, 1);
    } else {
        if (cartao.length >= MAX_NUMEROS_LOTOFACIL) {
            showToast(`⚠️ Máximo de ${MAX_NUMEROS_LOTOFACIL} números!`, 'warning');
            return;
        }
        cartao.push(numero);
        cartao.sort((a, b) => a - b);
    }
    
    atualizarGradeVisual();
    atualizarContador();
    atualizarPrevia();
    atualizarResumo();
}

function atualizarGradeVisual() {
    const cartao = cartoesLote[cartaoAtualIndex] || [];
    // Escopado a #gradeNumeros — antes pegava TODO .numero-btn da página,
    // incluindo a grade do "Modo Seleção" (outro fluxo, outro estado),
    // repintando os botões dela por engano quando os dois cards estavam
    // na tela ao mesmo tempo.
    const botoes = document.querySelectorAll('#gradeNumeros .numero-btn');
    botoes.forEach(btn => {
        const num = parseInt(btn.dataset.numero);
        if (cartao.includes(num)) {
            btn.classList.add('selecionado');
            btn.style.background = '#0071e3';
            btn.style.color = 'white';
            btn.style.borderColor = '#0071e3';
            btn.style.transform = 'scale(1.05)';
        } else {
            btn.classList.remove('selecionado');
            btn.style.background = '#f8fafc';
            btn.style.color = '#1e293b';
            btn.style.borderColor = '#e2e8f0';
            btn.style.transform = 'scale(1)';
        }
    });
}

function atualizarContador() {
    const cartao = cartoesLote[cartaoAtualIndex] || [];
    const contador = document.getElementById('contadorNumeros');
    if (contador) {
        contador.textContent = `${cartao.length}/${MAX_NUMEROS_LOTOFACIL} números selecionados`;
        contador.style.color = cartao.length === MAX_NUMEROS_LOTOFACIL ? '#10b981' : '#0071e3';
    }
}

function atualizarPrevia() {
    const container = document.getElementById('previaCartoes');
    if (!container) return;
    
    if (cartoesLote.length === 0) {
        container.innerHTML = '<div style="color: #94a3b8;">Nenhum cartão cadastrado ainda</div>';
        return;
    }
    
    // Antes era uma string crua "01 02 03..." em texto colorido — difícil
    // de bater o olho e ver se os números fazem sentido. Vira a mesma
    // bolinha (.numero-cartao-badge) da lista principal de cartões, só
    // que na variante compacta (-sm), porque aqui são várias linhas de
    // uma vez (até 20 cartões na prévia).
    let html = '';
    const maxExibir = Math.min(cartoesLote.length, 20);
    for (let i = 0; i < maxExibir; i++) {
        const numeros = cartoesLote[i] || [];
        const preenchido = numeros.length === MAX_NUMEROS_LOTOFACIL;
        const status = preenchido ? '✅' : '❌';
        const badgesHtml = numeros
            .map(n => `<span class="numero-cartao-badge numero-cartao-badge-sm">${n.toString().padStart(2, '0')}</span>`)
            .join('');
        html += `
            <div class="cartao-preview-lote">
                <span class="cartao-preview-lote-label">#${i + 1}</span>
                <span class="numeros-cartao-lista">${badgesHtml || '<em style="color:#94a3b8; font-size:12px;">(vazio)</em>'}</span>
                <span class="cartao-preview-lote-status">${status}</span>
            </div>`;
    }
    if (cartoesLote.length > maxExibir) {
        html += `<div style="color: #94a3b8;">... e mais ${cartoesLote.length - maxExibir} cartões</div>`;
    }
    container.innerHTML = html;
}

// ============================================
// PREENCHER O CARTÃO ATUAL DO LOTE POR TEXTO
// ============================================
function preencherCartaoLotePorTexto() {
    const input = document.getElementById('numerosTextoLote');
    if (!input) return;

    const { numeros, erro } = parseNumerosTexto(input.value, {
        minNumeros: MAX_NUMEROS_LOTOFACIL, maxNumeros: MAX_NUMEROS_LOTOFACIL,
        maxValor: TOTAL_NUMEROS, label: 'LOTOFÁCIL'
    });
    if (erro) { showToast('❌ ' + erro, 'error'); return; }

    cartoesLote[cartaoAtualIndex] = numeros;
    atualizarGradeVisual();
    atualizarContador();
    atualizarPrevia();
    atualizarResumo();
    input.value = '';
    showToast(`✅ Cartão #${cartaoAtualIndex + 1} preenchido`, 'success');
}

// ============================================
// COLAR VÁRIOS CARTÕES DE UMA VEZ (um por linha) — o maior ganho de tempo:
// substitui clicar cartão por cartão por colar tudo junto (ex.: já
// transcrito de várias imagens do app da Caixa) e revisar na prévia antes
// de gerar. Ajusta "Quantos cartões?" pra bater com quantas linhas vieram.
// ============================================
function preencherLotePorTextoEmMassa() {
    const textarea = document.getElementById('numerosTextoLoteMassa');
    if (!textarea) return;

    const linhas = textarea.value.split('\n').map(l => l.trim()).filter(Boolean);
    if (linhas.length === 0) { showToast('⚠️ Cole pelo menos uma linha de números!', 'warning'); return; }

    const regras = { minNumeros: MAX_NUMEROS_LOTOFACIL, maxNumeros: MAX_NUMEROS_LOTOFACIL, maxValor: TOTAL_NUMEROS, label: 'LOTOFÁCIL' };
    const novosCartoes = [];
    const erros = [];
    linhas.forEach((linha, i) => {
        const { numeros, erro } = parseNumerosTexto(linha, regras);
        if (erro) erros.push(`Linha ${i + 1}: ${erro}`);
        else novosCartoes.push(numeros);
    });

    if (erros.length > 0) {
        showToast(`❌ ${erros.length} linha(s) com erro. Ex.: ${erros[0]}`, 'error');
        return;
    }

    cartoesLote = novosCartoes;
    cartaoAtualIndex = 0;
    const inputQtd = document.getElementById('qtdCartoes');
    if (inputQtd) inputQtd.value = novosCartoes.length;

    atualizarGradeVisual();
    atualizarContador();
    atualizarPrevia();
    atualizarResumo();
    textarea.value = '';
    showToast(`✅ ${novosCartoes.length} cartões preenchidos! Revise a prévia antes de gerar.`, 'success');
}

function atualizarResumo() {
    const qtdCartoes = parseInt(document.getElementById('qtdCartoes').value) || 0;
    const qtdConcursos = parseInt(document.getElementById('qtdConcursos').value) || 0;
    const concursoInicial = parseInt(document.getElementById('concursoInicial').value) || 0;
    
    const preenchidos = cartoesLote.filter(c => c.length === MAX_NUMEROS_LOTOFACIL).length;
    const total = qtdCartoes * qtdConcursos;
    const concursoFinal = concursoInicial + qtdConcursos - 1;
    
    document.getElementById('resumoCartoes').textContent = qtdCartoes;
    document.getElementById('resumoConcursos').textContent = qtdConcursos;
    document.getElementById('resumoTotal').textContent = total.toLocaleString();
    document.getElementById('resumoConcursosRange').textContent = `${concursoInicial} → ${concursoFinal}`;
    document.getElementById('resumoPreenchidos').textContent = `${preenchidos}/${qtdCartoes}`;
    document.getElementById('totalCartoesNumero').textContent = qtdCartoes || 1;
    document.getElementById('totalCartoesNav').textContent = qtdCartoes || 1;
}

function navegarCartao(direcao) {
    const total = parseInt(document.getElementById('qtdCartoes').value) || 1;
    cartaoAtualIndex += direcao;
    if (cartaoAtualIndex < 0) cartaoAtualIndex = total - 1;
    if (cartaoAtualIndex >= total) cartaoAtualIndex = 0;
    
    while (cartoesLote.length < total) {
        cartoesLote.push([]);
    }
    
    document.getElementById('cartaoAtualNumero').textContent = cartaoAtualIndex + 1;
    document.getElementById('cartaoAtualNav').textContent = cartaoAtualIndex + 1;
    
    atualizarGradeVisual();
    atualizarContador();
    atualizarPrevia();
    atualizarResumo();
}

function duplicarCartaoLote() {
    const cartaoAtual = cartoesLote[cartaoAtualIndex] || [];
    if (cartaoAtual.length !== MAX_NUMEROS_LOTOFACIL) {
        showToast('⚠️ Preencha os 15 números antes de duplicar!', 'warning');
        return;
    }
    
    const novaPosicao = cartaoAtualIndex + 1;
    cartoesLote.splice(novaPosicao, 0, [...cartaoAtual]);
    const total = cartoesLote.length;
    document.getElementById('qtdCartoes').value = total;
    cartaoAtualIndex = novaPosicao;
    navegarCartao(0);
    showToast(`✅ Cartão duplicado! Total: ${total} cartões`, 'success');
}

function limparCartaoLote() {
    if (!confirm('Limpar os números deste cartão?')) return;
    cartoesLote[cartaoAtualIndex] = [];
    navegarCartao(0);
    showToast('🧹 Cartão limpo', 'info');
}

async function gerarLote() {
    if (!(await confirmarNomeBolao(document.getElementById('bolaoNomeLote').value))) return;  // v155
    const bolaoNome = document.getElementById('bolaoNomeLote').value.trim() || 'Bolão em Lote';
    const concursoInicial = parseInt(document.getElementById('concursoInicial').value);
    const qtdConcursos = parseInt(document.getElementById('qtdConcursos').value);
    const qtdCartoes = parseInt(document.getElementById('qtdCartoes').value);
    const tipoParticipacao = document.getElementById('tipoCartaoLote').value;
    
    if (!concursoInicial || concursoInicial < 1) {
        showToast('⚠️ Informe um concurso inicial válido!', 'warning');
        return;
    }
    if (!qtdConcursos || qtdConcursos < 1) {
        showToast('⚠️ Informe a quantidade de concursos!', 'warning');
        return;
    }
    if (!qtdCartoes || qtdCartoes < 1) {
        showToast('⚠️ Informe a quantidade de cartões!', 'warning');
        return;
    }
    
    const vazios = cartoesLote.some(c => c.length !== MAX_NUMEROS_LOTOFACIL);
    if (vazios) {
        showToast(`⚠️ Todos os ${qtdCartoes} cartões devem ter ${MAX_NUMEROS_LOTOFACIL} números!`, 'warning');
        return;
    }
    
    if (cartoesLote.length !== qtdCartoes) {
        showToast(`⚠️ Você tem ${cartoesLote.length} cartões, mas configurou ${qtdCartoes}.`, 'warning');
        return;
    }

    // Repetir o MESMO cartão em concursos DIFERENTES é o uso normal desta
    // tela — o que não pode é dois cartões DENTRO do mesmo lote serem
    // idênticos entre si (aí sim vira duplicata real dentro do mesmo
    // concurso). Checagem local, sem ida ao banco — o lote inteiro ainda
    // não foi salvo nesse ponto.
    const chavesLote = cartoesLote.map(c => c.slice().sort((a, b) => a - b).join(','));
    if (new Set(chavesLote).size !== chavesLote.length) {
        showToast('❌ Há 2+ cartões com os mesmos números dentro do lote! Corrija antes de gerar.', 'error');
        return;
    }

    const total = qtdCartoes * qtdConcursos;
    const confirmar = confirm(
        `⚠️ CONFIRMAR GERAÇÃO EM LOTE\n\n` +
        `📌 Bolão: ${bolaoNome}\n` +
        `🎯 ${qtdCartoes} cartões × ${qtdConcursos} concursos\n` +
        `📊 Total: ${total.toLocaleString()} cartões\n` +
        `📅 Concurso ${concursoInicial} → ${concursoInicial + qtdConcursos - 1}\n\n` +
        `Esta ação NÃO pode ser desfeita!`
    );
    if (!confirmar) return;
    
    showLoading(`Gerando ${total.toLocaleString()} cartões...`);
    
    let adicionados = 0;
    let erros = 0;
    
    try {
        for (let i = 0; i < qtdCartoes; i++) {
            const numeros = cartoesLote[i];
            for (let c = 0; c < qtdConcursos; c++) {
                const concurso = concursoInicial + c;
                try {
                    const cartaoLote = {
                        concurso: concurso.toString(),
                        bolao: bolaoNome,
                        numeros: numeros,
                        tipo: 'lotofacil',
                        tipoParticipacao: tipoParticipacao,
                        admin: true,
                        dataCadastro: new Date().toISOString(),
                        totalNumeros: numeros.length
                    };
                    const refLote = await db.collection('cartoes').add(cartaoLote);
                    cartoes.push({ id: refLote.id, ...cartaoLote });
                    adicionados++;
                } catch (error) {
                    erros++;
                }
            }
        }
        
        if (adicionados > 0) {
            showToast(`✅ ${adicionados.toLocaleString()} cartões gerados! ${erros > 0 ? `⚠️ ${erros} erros` : ''}`, 'success');
            cartoesLote = [];
            cartaoAtualIndex = 0;
            document.getElementById('qtdCartoes').value = 20;
            navegarCartao(0);
            cartoesMudaram();
            atualizarUIComCartoesLocais();
            atualizarBadgeTotalCartoes();
        } else {
            showToast('❌ Nenhum cartão foi gerado', 'error');
        }
    } catch (error) {
        showToast('❌ Erro ao gerar lote: ' + error.message, 'error');
    } finally {
        hideLoading();
    }
}

function limparLote() {
    if (!confirm('⚠️ LIMPAR TODOS OS CARTÕES DO LOTE?\n\nEsta ação NÃO pode ser desfeita!')) return;
    cartoesLote = [];
    cartaoAtualIndex = 0;
    document.getElementById('qtdCartoes').value = 20;
    navegarCartao(0);
    showToast('🧹 Lote limpo!', 'info');
}

// ============================================
// CADASTRO INDIVIDUAL
// ============================================
async function adicionarCartaoIndividual() {
    if (modoSelecaoAtivo) {
        document.getElementById('concursoIndividualSelecao').value = document.getElementById('concursoIndividual').value;
        document.getElementById('bolaoIndividualSelecao').value = document.getElementById('bolaoIndividual').value;
        document.getElementById('tipoCartaoIndividualSelecao').value = document.getElementById('tipoCartaoIndividual').value;
        await adicionarCartaoIndividualSelecao();
        return;
    }
    
    if (!(await confirmarNomeBolao(document.getElementById('bolaoIndividual').value))) return;  // v155
    const concurso = document.getElementById('concursoIndividual').value;
    const bolao = document.getElementById('bolaoIndividual').value || 'Sem Bolão';
    const tipoParticipacao = document.getElementById('tipoCartaoIndividual').value;
    const texto = document.getElementById('numerosIndividual').value;
    
    if (!concurso) {
        showToast('⚠️ Informe o concurso!', 'warning');
        return;
    }
    if (!texto.trim()) {
        showToast('⚠️ Informe os números!', 'warning');
        return;
    }
    
    const numeros = texto.match(/\d+/g).map(Number);
    
    let minNumeros, maxNumeros, maxValor, label;
    if (loteriaAdmin === 'mega') {
        minNumeros = 6;
        maxNumeros = 20;
        maxValor = 60;
        label = 'MEGA-SENA';
    } else if (loteriaAdmin === 'lotofacil') {
        minNumeros = 15;
        maxNumeros = 20;
        maxValor = 25;
        label = 'LOTOFÁCIL';
    } else if (loteriaAdmin === 'quina') {
        minNumeros = 5;
        maxNumeros = 15;
        maxValor = 80;
        label = 'QUINA';
    } else if (loteriaAdmin === 'maismilionaria') {
        minNumeros = 6;
        maxNumeros = 12;
        maxValor = 50;
        label = '+MILIONÁRIA';
    } else if (loteriaAdmin === 'diadesorte') {
        minNumeros = 7;
        maxNumeros = 15;
        maxValor = 31;
        label = 'DIA DE SORTE';
    } else if (loteriaAdmin === 'duplasena') {
        minNumeros = 6;
        maxNumeros = 15;
        maxValor = 50;
        label = 'DUPLA SENA';
    } else {
        showToast('⚠️ Loteria não reconhecida!', 'error');
        return;
    }

    if (numeros.length < minNumeros) {
        showToast(`❌ ${label}: mínimo ${minNumeros} números!`, 'error');
        return;
    }

    if (numeros.length > maxNumeros) {
        showToast(`❌ ${label}: máximo ${maxNumeros} números!`, 'error');
        return;
    }

    const numerosUnicos = [...new Set(numeros)];
    if (numerosUnicos.length !== numeros.length) {
        showToast('❌ Números duplicados!', 'error');
        return;
    }

    if (numeros.some(n => n < 1 || n > maxValor)) {
        showToast(`❌ Números devem estar entre 1 e ${maxValor}!`, 'error');
        return;
    }

    numeros.sort((a, b) => a - b);

    // +Milionária: campo de trevos separado (#trevosIndividual, só
    // visível pra essa loteria — ver setLoteriaAdmin).
    let trevos = null;
    if (loteriaAdmin === 'maismilionaria') {
        const textoTrevos = (document.getElementById('trevosIndividual') || {}).value || '';
        const resultado = parseTrevosTexto(textoTrevos, regrasLoteria('maismilionaria').trevos);
        if (resultado.erro) { showToast('❌ ' + resultado.erro, 'error'); return; }
        trevos = resultado.trevos;
    }

    let mesSorte = null;
    if (loteriaAdmin === 'diadesorte') {
        mesSorte = _mesSorteDoCampo('mesSorteIndividual');
        if (!mesSorte) { showToast('❌ DIA DE SORTE: escolha o Mês da Sorte!', 'error'); return; }
    }

    if (await existeCartaoDuplicado(loteriaAdmin, concurso, bolao, numeros, trevos, mesSorte)) {
        showToast(`❌ Cartão já existe nesse bolão/concurso! Números: ${numeros.join(', ')}`, 'error');
        return;
    }

    try {
        const novoCartao = {
            concurso: concurso,
            bolao: bolao,
            numeros: numeros,
            tipo: loteriaAdmin,
            tipoParticipacao: tipoParticipacao,
            admin: true,
            dataCadastro: new Date().toISOString(),
            totalNumeros: numeros.length
        };
        if (trevos) novoCartao.trevos = trevos;
        if (mesSorte) novoCartao.mesSorte = mesSorte;
        const docRef = await db.collection('cartoes').add(novoCartao);
        cartoes.push({ id: docRef.id, ...novoCartao });
        cartoesMudaram();
        showToast(`✅ Cartão adicionado à ${label}!`, 'success');
        document.getElementById('numerosIndividual').value = '';
        const campoTrevos = document.getElementById('trevosIndividual');
        if (campoTrevos) campoTrevos.value = '';
        atualizarUIComCartoesLocais();
    } catch (error) {
        console.error('Erro:', error);
        showToast('❌ Erro ao adicionar', 'error');
    }
}

async function adicionarCartaoIndividualSelecao() {
    if (!(await confirmarNomeBolao(document.getElementById('bolaoIndividualSelecao').value))) return;  // v155
    const concurso = document.getElementById('concursoIndividualSelecao').value;
    const bolao = document.getElementById('bolaoIndividualSelecao').value || 'Bolão Seleção';
    const tipoParticipacao = document.getElementById('tipoCartaoIndividualSelecao').value;
    
    if (!concurso) {
        showToast('⚠️ Informe o concurso!', 'warning');
        return;
    }
    
    if (numerosSelecionados.length === 0) {
        showToast('⚠️ Selecione pelo menos um número!', 'warning');
        return;
    }
    
    let minNumeros, maxNumeros, maxValor, label;
    if (loteriaAdmin === 'mega') {
        minNumeros = 6;
        maxNumeros = 20;
        maxValor = 60;
        label = 'MEGA-SENA';
    } else if (loteriaAdmin === 'lotofacil') {
        minNumeros = 15;
        maxNumeros = 20;
        maxValor = 25;
        label = 'LOTOFÁCIL';
    } else if (loteriaAdmin === 'quina') {
        minNumeros = 5;
        maxNumeros = 15;
        maxValor = 80;
        label = 'QUINA';
    } else if (loteriaAdmin === 'maismilionaria') {
        minNumeros = 6;
        maxNumeros = 12;
        maxValor = 50;
        label = '+MILIONÁRIA';
    } else if (loteriaAdmin === 'diadesorte') {
        minNumeros = 7;
        maxNumeros = 15;
        maxValor = 31;
        label = 'DIA DE SORTE';
    } else if (loteriaAdmin === 'duplasena') {
        minNumeros = 6;
        maxNumeros = 15;
        maxValor = 50;
        label = 'DUPLA SENA';
    } else {
        showToast('⚠️ Loteria não reconhecida!', 'error');
        return;
    }

    if (numerosSelecionados.length < minNumeros) {
        showToast(`❌ ${label}: mínimo ${minNumeros} números!`, 'error');
        return;
    }

    if (numerosSelecionados.length > maxNumeros) {
        showToast(`❌ ${label}: máximo ${maxNumeros} números!`, 'error');
        return;
    }

    let trevos = null;
    if (loteriaAdmin === 'maismilionaria') {
        if (trevosSelecionados.length < 2) { showToast('❌ +MILIONÁRIA: mínimo 2 trevos!', 'error'); return; }
        if (trevosSelecionados.length > 6) { showToast('❌ +MILIONÁRIA: máximo 6 trevos!', 'error'); return; }
        trevos = [...trevosSelecionados].sort((a, b) => a - b);
    }

    // Dia de Sorte exige o Mês da Sorte (sem ele não dá pra conferir o prêmio do mês)
    let mesSorte = null;
    if (loteriaAdmin === 'diadesorte') {
        mesSorte = _mesSorteDoCampo('mesSorteSelecao');
        if (!mesSorte) { showToast('❌ DIA DE SORTE: escolha o Mês da Sorte!', 'error'); return; }
    }

    const numeros = [...numerosSelecionados].sort((a, b) => a - b);

    if (await existeCartaoDuplicado(loteriaAdmin, concurso, bolao, numeros, trevos, mesSorte)) {
        showToast(`❌ Cartão já existe nesse bolão/concurso! Números: ${numeros.join(', ')}`, 'error');
        return;
    }

    try {
        const novoCartao = {
            concurso: concurso,
            bolao: bolao,
            numeros: numeros,
            tipo: loteriaAdmin,
            tipoParticipacao: tipoParticipacao,
            admin: true,
            dataCadastro: new Date().toISOString(),
            totalNumeros: numeros.length
        };
        if (trevos) novoCartao.trevos = trevos;
        if (mesSorte) novoCartao.mesSorte = mesSorte;
        const docRef = await db.collection('cartoes').add(novoCartao);
        cartoes.push({ id: docRef.id, ...novoCartao });
        cartoesMudaram();
        showToast(`✅ Cartão adicionado à ${label}!`, 'success');
        numerosSelecionados = [];
        atualizarGradeSelecaoVisual();
        atualizarContadorSelecao();
        atualizarPreviaSelecao();
        if (loteriaAdmin === 'maismilionaria') {
            trevosSelecionados = [];
            atualizarGradeTrevosVisual();
            atualizarContadorTrevosSelecao();
            atualizarPreviaTrevosSelecao();
        }
        atualizarUIComCartoesLocais();
    } catch (error) {
        console.error('Erro:', error);
        showToast('❌ Erro ao adicionar', 'error');
    }
}

// ============================================
// PARTICIPANTES POR BOLÃO
// ============================================
async function carregarBoloesSelectParticipantes() {
    const select = document.getElementById('bolaoSelectParticipantes');
    if (!select) return;

    try {
        const boloes = (await obterBoloesPublicados()).slice();
        
        select.innerHTML = '<option value="">Selecione um bolão</option>';
        for (const bolao of boloes) {
            const option = document.createElement('option');
            option.value = bolao.id;
            option.textContent = `${bolao.titulo} (${bolao.loteria || '?'}) - ${bolao.participantes?.length || 0} participantes`;
            select.appendChild(option);
        }
        
        select.removeEventListener('change', handleSelectChange);
        select.addEventListener('change', handleSelectChange);
        
        console.log(`✅ ${boloes.length} bolões carregados no select`);
        
    } catch (error) {
        console.error('Erro ao carregar bolões:', error);
        _bootFalhou('carregarBoloesSelectParticipantes');
    }
}

function handleSelectChange(event) {
    const id = event.target.value;
    console.log('📌 Bolão selecionado:', id);
    if (id) {
        carregarParticipantesAdmin(id);
    } else {
        document.getElementById('listaParticipantesAdmin').innerHTML = '<div class="empty-state">Selecione um bolão para ver os participantes</div>';
        const btnCopiar = document.getElementById('btnCopiarListaWhatsApp');
        if (btnCopiar) btnCopiar.disabled = true;
        _participantesAdminAtuais = [];
        _financeiroKpisAtualizar([]);
    }
}

// Guardados aqui pra "Copiar Lista pro WhatsApp" montar a mensagem sem
// reconsultar o Firestore — mesmos dados já calculados pra tela.
let _participantesAdminAtuais = [];
let _bolaoParticipantesAtual = { titulo: '', valorPorCota: 0 };

// Compara 2 datas no formato "DD/MM/AAAA" (strings) pra ordenar o
// histórico de pagamentos cronologicamente — localeCompare/sort direto
// na string ordenaria pelo DIA primeiro, não pelo ano/mês (mesmo achado
// real do backend, ver comentário em _montar_lista_part_firestore no
// bolao_pro_v3.py). Datas vazias/inválidas vão pro fim.
function _compararDataBR(a, b) {
    const parse = (h) => {
        const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec((h && h.data) || '');
        if (!m) return null;
        return Number(m[3]) * 10000 + Number(m[2]) * 100 + Number(m[1]);
    };
    const na = parse(a), nb = parse(b);
    if (na === null && nb === null) return 0;
    if (na === null) return 1;
    if (nb === null) return -1;
    return na - nb;
}

// Resumo financeiro no topo da seção (Rodada 87) — pedido do usuário:
// "ver todos os participantes e tudo que foi pago" de forma fácil. Some
// (display:none) sempre que não há um bolão com dados pra resumir, em
// vez de mostrar zeros enganosos.
// PURA (sem DOM) — separada de _financeiroKpisAtualizar pra poder ser
// testada direto, mesmo padrão já usado em parsearComprovanteCaixa/
// calcularEstatisticas (a parte que decide os números fica isolada da
// parte que escreve no DOM, que só faz sentido testar visualmente).
function _calcularKpisFinanceiro(participantesFormatados) {
    const lista = participantesFormatados || [];
    const totalArrecadado = lista.reduce((s, p) => s + (p.valorPago || 0), 0);
    const totalPendente = lista.reduce((s, p) => {
        const esperado = typeof p.valorEsperado === 'number' ? p.valorEsperado : p.valorPorCota * p.quantidadeCotas;
        return s + Math.max(0, esperado - (p.valorPago || 0));
    }, 0);
    return { totalParticipantes: lista.length, totalArrecadado, totalPendente };
}

function _financeiroKpisAtualizar(participantesFormatados) {
    const box = document.getElementById('finKpisResumo');
    if (!box) return;
    if (!participantesFormatados || participantesFormatados.length === 0) {
        box.style.display = 'none';
        return;
    }
    const { totalParticipantes, totalArrecadado, totalPendente } = _calcularKpisFinanceiro(participantesFormatados);
    const elTotal = document.getElementById('finKpiTotalParticipantes');
    const elArrecadado = document.getElementById('finKpiTotalArrecadado');
    const elPendente = document.getElementById('finKpiTotalPendente');
    if (elTotal) elTotal.textContent = String(totalParticipantes);
    if (elArrecadado) elArrecadado.textContent = `R$ ${totalArrecadado.toFixed(2)}`;
    if (elPendente) elPendente.textContent = `R$ ${totalPendente.toFixed(2)}`;
    box.style.display = 'grid';
}

// Card de 1 bolão (visto de dentro de 1 participante) ou de 1 participante
// (visto de dentro de 1 bolão) — mesmo layout, muda só o título e as 2
// legendas da linha de baixo. Extraído daqui (era inline só em
// carregarParticipantesAdmin) pra ser reaproveitado também por
// FINANCEIRO POR PARTICIPANTE (Rodada 88), sem duplicar a lógica de
// histórico de pagamentos.
function _renderCardFinanceiroHtml({ idHist, titulo, statusClass, statusText, linha1Esq, linha1Dir, valorPago, totalEsperado, historico }) {
    const hist = [...(historico || [])].sort(_compararDataBR);
    const temHist = hist.length > 0;
    const linhasHist = hist.map(h => `
        <div style="display:flex; justify-content:space-between; font-size:11px; padding:4px 0; border-bottom:1px dashed #e2e8f0;">
            <span>📅 ${escapeHtml(h.data || '—')}${h.mesReferencia ? ` <span style="color:#94a3b8;">(ref. ${escapeHtml(h.mesReferencia)})</span>` : ''}</span>
            <strong style="color:#10b981;">R$ ${(h.valor || 0).toFixed(2)}</strong>
        </div>`).join('');

    return `
        <div style="background: #ffffff; border-radius: 12px; padding: 12px; border: 1px solid #e2e8f0; box-shadow: 0 1px 2px rgba(0,0,0,0.05);">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; padding-bottom: 6px; border-bottom: 1px solid #e2e8f0;">
                <strong style="font-size: 14px;">${escapeHtml(titulo)}</strong>
                <span style="background: ${statusClass === 'pago' ? '#10b981' : '#f59e0b'}; color: white; font-size: 10px; font-weight: 600; padding: 3px 10px; border-radius: 30px;">${statusText}</span>
            </div>
            <div style="display: flex; justify-content: space-between; font-size: 12px; color: #475569;">
                <span>${linha1Esq}</span>
                <span>${linha1Dir}</span>
            </div>
            <div style="display: flex; justify-content: space-between; font-size: 12px; color: #475569; margin-top: 6px;">
                <span>💵 Pago: <strong style="color: #10b981;">R$ ${valorPago.toFixed(2)}</strong></span>
                <span>Total: R$ ${totalEsperado.toFixed(2)}</span>
            </div>
            ${temHist ? `
            <button type="button" class="btn-ver-hist-pagamento" data-alvo="${idHist}" data-qtd="${hist.length}" style="margin-top:8px; width:100%; background:#f1f5f9; color:#334155; border:none; padding:6px; border-radius:8px; font-size:11px; font-weight:600; cursor:pointer;">
                📋 Ver histórico (${hist.length} pagamento${hist.length > 1 ? 's' : ''})
            </button>
            <div id="${idHist}" style="display:none; margin-top:6px;">${linhasHist}</div>
            ` : `<div style="margin-top:8px; font-size:11px; color:#94a3b8;">📋 Sem histórico detalhado (sincronize o bolão de novo pelo desktop)</div>`}
        </div>
    `;
}

// Liga os botões "Ver histórico" SÓ dentro de um container específico —
// antes era document.querySelectorAll global, que (agora que existem 2
// listas de cards na mesma página, uma por bolão e outra por
// participante, usando a mesma classe de botão) ia religar listener
// duplicado nos botões da lista que NÃO estava sendo recarregada daquela
// vez, disparando o toggle 2x por clique depois de algumas trocas.
function _ligarBotoesHistoricoPagamento(container) {
    container.querySelectorAll('.btn-ver-hist-pagamento').forEach(btn => {
        btn.addEventListener('click', function() {
            const alvo = document.getElementById(this.dataset.alvo);
            if (!alvo) return;
            const vaiAbrir = alvo.style.display === 'none';
            alvo.style.display = vaiAbrir ? 'block' : 'none';
            const qtd = this.dataset.qtd;
            this.textContent = vaiAbrir
                ? `🙈 Ocultar histórico (${qtd} pagamento${qtd > 1 ? 's' : ''})`
                : `📋 Ver histórico (${qtd} pagamento${qtd > 1 ? 's' : ''})`;
        });
    });
}

async function carregarParticipantesAdmin(bolaoId) {
    const container = document.getElementById('listaParticipantesAdmin');
    const btnCopiar = document.getElementById('btnCopiarListaWhatsApp');
    if (!container) return;

    if (!bolaoId) {
        container.innerHTML = '<div class="empty-state">Selecione um bolão para ver os participantes</div>';
        if (btnCopiar) btnCopiar.disabled = true;
        _financeiroKpisAtualizar([]);
        return;
    }

    container.innerHTML = '<div class="loading">🔍 Carregando participantes...</div>';
    if (btnCopiar) btnCopiar.disabled = true;
    _financeiroKpisAtualizar([]);

    try {
        const doc = await db.collection('participantes').doc(bolaoId).get();
        if (!doc.exists) {
            container.innerHTML = '<div class="empty-state">Bolão não encontrado</div>';
            return;
        }

        const bolao = doc.data();
        const participantes = bolao.participantes || [];
        const valorPorCota = bolao.valorPorCota || 0;
        _bolaoParticipantesAtual = { titulo: bolao.titulo || 'Bolão', valorPorCota };

        if (participantes.length === 0) {
            container.innerHTML = '<div class="empty-state">Nenhum participante neste bolão</div>';
            _participantesAdminAtuais = [];
            return;
        }
        
        const participantesFormatados = participantes.map(p => {
            let statusClass = 'pago';
            let statusText = 'PAGO';
            let quantidadeCotas = p.quantidadeCotas || 1;
            let valorPago = p.valorPago || 0;
            
            if (p.situacao !== 'quitado' && p.situacao !== 'pago') {
                statusClass = 'pendente';
                statusText = 'EM ANDAMENTO';
            }
            
            return {
                nome: p.nome,
                telefone: p.telefone || '---',
                statusClass: statusClass,
                statusText: statusText,
                quantidadeCotas: quantidadeCotas,
                valorPago: valorPago,
                valorPorCota: valorPorCota,
                valorEsperado: _esperadoParticipante(p, valorPorCota),
                cessoes: p.cessoes || [],
                // Pedido do usuário: resumo completo de quantas cotas o
                // participante pagou, EM DETALHES, com data — antes só
                // existia o total agregado (valorPago), sem nenhum jeito
                // de ver quando cada parcela entrou. Sincronizado do
                // desktop desde a Rodada 82 (ver _montar_lista_part_firestore
                // em bolao_pro_v3.py); participantes publicados ANTES
                // dessa rodada ainda não têm esse campo até o bolão ser
                // republicado (ou o programa fechado de novo) — por isso
                // o "|| []" aqui, pra não quebrar com dado antigo.
                historicoPagamentos: p.historicoPagamentos || []
            };
        });
        
        participantesFormatados.sort((a, b) => {
            if (a.statusClass === 'pago' && b.statusClass !== 'pago') return -1;
            if (a.statusClass !== 'pago' && b.statusClass === 'pago') return 1;
            return 0;
        });
        
        let html = `<div style="margin-bottom: 15px; padding: 10px; background: #f1f5f9; border-radius: 12px; display: flex; justify-content: space-between; flex-wrap: wrap;">
                        <span><strong>📊 TOTAL:</strong> ${participantes.length} participantes</span>
                        <span><strong>💰 VALOR POR COTA:</strong> R$ ${valorPorCota.toFixed(2)}</span>
                    </div>`;
        html += '<div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">';

        participantesFormatados.forEach((p, i) => {
            const totalEsperado = p.valorEsperado;
            html += _renderCardFinanceiroHtml({
                idHist: `histPagAdmin${i}`,
                titulo: p.nome + (p.cessoes.length ? ` 🔀` : ''),
                statusClass: p.statusClass,
                statusText: p.statusText,
                linha1Esq: `📞 ${p.telefone}`,
                linha1Dir: `🎟️ ${_txtCotas(p.quantidadeCotas)}` + (p.cessoes.length ? ` · ${escapeHtml(_txtCessoes(p))}` : ''),
                valorPago: p.valorPago,
                totalEsperado,
                historico: p.historicoPagamentos,
            });
        });
        html += '</div>';

        container.innerHTML = html;
        _ligarBotoesHistoricoPagamento(container);
        _participantesAdminAtuais = participantesFormatados;
        _financeiroKpisAtualizar(participantesFormatados);
        if (btnCopiar) btnCopiar.disabled = false;

    } catch (error) {
        console.error('Erro ao carregar participantes:', error);
        container.innerHTML = '<div class="empty-state">❌ Erro ao carregar participantes</div>';
    }
}

// Monta a lista de participantes formatada pra colar direto no
// WhatsApp e copia pra área de transferência — pedido do usuário pra
// não ter que montar essa mensagem na mão toda vez.
function copiarListaParticipantesWhatsApp() {
    if (!_participantesAdminAtuais.length) {
        showToast('⚠️ Selecione um bolão com participantes primeiro', 'warning');
        return;
    }

    const { titulo, valorPorCota } = _bolaoParticipantesAtual;
    let texto = `📋 *Lista de Participantes — ${titulo}*\n`;
    texto += `💰 Valor por cota: R$ ${valorPorCota.toFixed(2)}\n\n`;

    _participantesAdminAtuais.forEach((p, i) => {
        const totalEsperado = p.valorEsperado;
        const icone = p.statusClass === 'pago' ? '✅' : '⚠️';
        texto += `${i + 1}. ${icone} *${p.nome}* — ${_txtCotas(p.quantidadeCotas)} — `
               + `R$ ${p.valorPago.toFixed(2)} de R$ ${totalEsperado.toFixed(2)}\n`;
    });

    const pagos = _participantesAdminAtuais.filter(p => p.statusClass === 'pago').length;
    texto += `\n📊 Total: ${_participantesAdminAtuais.length} participante(s) — `
           + `${pagos} pago(s), ${_participantesAdminAtuais.length - pagos} pendente(s)`;

    navigator.clipboard.writeText(texto)
        .then(() => showToast('✅ Lista copiada! Já pode colar no WhatsApp.', 'success'))
        .catch(error => {
            console.error('Erro ao copiar lista:', error);
            showToast('❌ Não foi possível copiar automaticamente — copie manualmente.', 'error');
        });
}

// ============================================
// FINANCEIRO POR PARTICIPANTE (Rodada 88)
// ============================================
// Pedido do usuário: o card "FINANCEIRO POR BOLÃO" já resolve "1 bolão →
// todos os participantes"; este resolve o caminho inverso, "1
// participante → todos os bolões dele, com situação de pagamento em
// cada um". Não existe uma coleção "pessoas" no Firestore (só o SQLite
// local do desktop tem isso) — a lista é montada escaneando TODOS os
// docs de "participantes" (1 por bolão) e agrupando por telefone, mesma
// chave que o desktop usa pra identificar a mesma pessoa entre bolões
// diferentes (ver _calcular_grupos_duplicados no bolao_pro_v3.py). Cache
// montado 1x e reaproveitado tanto pra popular o <select> quanto pra
// responder à seleção, sem reconsultar o Firestore a cada troca.
let _pessoasFinanceiroCache = {};

function _chavePessoaFinanceiro(nome, telefone) {
    const tel = (telefone || '').replace(/\D/g, '');
    if (tel) return `tel:${tel}`;
    return `nome:${(nome || '').trim().toLowerCase()}`;
}

async function carregarParticipantesSelectFinanceiro() {
    const select = document.getElementById('participanteSelectFinanceiro');
    if (!select) return;

    try {
        const listaBoloes = await obterBoloesPublicados();
        _pessoasFinanceiroCache = {};

        listaBoloes.forEach(bolao => {
            const valorPorCota = bolao.valorPorCota || 0;
            const participantes = bolao.participantes || [];
            participantes.forEach(p => {
                if (!p || !p.nome) return;
                const chave = _chavePessoaFinanceiro(p.nome, p.telefone);
                if (!_pessoasFinanceiroCache[chave]) {
                    _pessoasFinanceiroCache[chave] = { nome: p.nome, telefone: p.telefone || '', boloes: [] };
                }
                _pessoasFinanceiroCache[chave].boloes.push({
                    bolaoId: bolao.id,
                    bolaoTitulo: bolao.titulo || 'Bolão',
                    loteria: bolao.loteria || '',
                    valorPago: p.valorPago || 0,
                    quantidadeCotas: p.quantidadeCotas || 1,
                    totalEsperado: _esperadoParticipante(p, valorPorCota),
                    situacao: p.situacao,
                    historicoPagamentos: p.historicoPagamentos || [],
                });
            });
        });

        const chaves = Object.keys(_pessoasFinanceiroCache)
            .sort((a, b) => _pessoasFinanceiroCache[a].nome.localeCompare(_pessoasFinanceiroCache[b].nome, 'pt-BR'));

        select.innerHTML = '<option value="">Selecione um participante</option>';
        for (const chave of chaves) {
            const pessoa = _pessoasFinanceiroCache[chave];
            const option = document.createElement('option');
            option.value = chave;
            option.textContent = `${pessoa.nome} (${pessoa.boloes.length} ${pessoa.boloes.length > 1 ? 'bolões' : 'bolão'})`;
            select.appendChild(option);
        }

        select.removeEventListener('change', handleParticipanteFinanceiroChange);
        select.addEventListener('change', handleParticipanteFinanceiroChange);

        console.log(`✅ ${chaves.length} participante(s) distinto(s) carregado(s) no select de Financeiro por Participante`);
    } catch (error) {
        console.error('Erro ao carregar participantes pro select de Financeiro por Participante:', error);
        _bootFalhou('carregarParticipantesSelectFinanceiro');
    }
}

function handleParticipanteFinanceiroChange(event) {
    const chave = event.target.value;
    const container = document.getElementById('listaBoloesPorParticipante');
    if (!container) return;

    if (!chave) {
        container.innerHTML = '<div class="empty-state">Selecione um participante para ver em quais bolões ele está e a situação de pagamento em cada um</div>';
        return;
    }

    const pessoa = _pessoasFinanceiroCache[chave];
    if (!pessoa || pessoa.boloes.length === 0) {
        container.innerHTML = '<div class="empty-state">Nenhum bolão encontrado pra esse participante</div>';
        return;
    }

    const totalArrecadado = pessoa.boloes.reduce((s, b) => s + b.valorPago, 0);
    const totalPendente = pessoa.boloes.reduce((s, b) => s + Math.max(0, b.totalEsperado - b.valorPago), 0);

    let html = `<div style="margin-bottom: 15px; padding: 10px; background: #f1f5f9; border-radius: 12px; display: flex; justify-content: space-between; flex-wrap: wrap; gap: 6px;">
                    <span><strong>📞 ${pessoa.telefone || '—'}</strong></span>
                    <span><strong>💰 Arrecadado:</strong> R$ ${totalArrecadado.toFixed(2)}</span>
                    <span><strong>⏳ Pendente:</strong> R$ ${totalPendente.toFixed(2)}</span>
                </div>`;
    html += '<div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">';

    pessoa.boloes.forEach((b, i) => {
        const statusClass = (b.situacao === 'quitado' || b.situacao === 'pago') ? 'pago' : 'pendente';
        const statusText = statusClass === 'pago' ? 'PAGO' : 'EM ANDAMENTO';
        const loteriaLabel = ROTULO_LOTERIA[b.loteria] || b.loteria || '—';
        html += _renderCardFinanceiroHtml({
            idHist: `histPagParticipante${i}`,
            titulo: b.bolaoTitulo,
            statusClass, statusText,
            linha1Esq: `🎰 ${loteriaLabel}`,
            linha1Dir: `🎟️ ${_txtCotas(b.quantidadeCotas)}`,
            valorPago: b.valorPago,
            totalEsperado: b.totalEsperado,
            historico: b.historicoPagamentos,
        });
    });
    html += '</div>';

    container.innerHTML = html;
    _ligarBotoesHistoricoPagamento(container);
}


// ============================================
// PREMIAÇÕES — pedido do usuário: "quando ganhar algum prêmio... quero
// informar no admin... e quero que o sistema desktop atualize a
// premiação na aba gestão premiações". Mesmo padrão de reservas: grava
// numa fila (premiacoes_pendentes) que o desktop busca e importa pra
// tabela local `premiacoes` (ver _concluir_import_premiacoes, Python) —
// o site nunca mantém o histórico de premiações, só relay.
// ============================================
// Pedido do usuário ("aparecem poucos bolões na lista... quero todos"):
// a lista de "participantes" (bolões formalmente PUBLICADOS no site
// pelo desktop) só tinha os poucos que o admin publicou manualmente —
// a grande maioria dos bolões nunca passa por isso, só tem cartões
// cadastrados. "A tabela que grava as importações dos cartões... ali
// registros todos" — o array `cartoes` (já carregado em memória, campo
// `bolao`) é a lista completa de verdade, já que todo cartão tem um
// nome de bolão. Usa isso em vez de "participantes" — sem precisar de
// nenhuma publicação prévia.
function carregarBoloesSelectPremiacoes() {
    const select = document.getElementById('premBolaoSelect');
    if (!select) return;

    // {nomeBolao: loteria} — loteria vem do primeiro cartão achado com
    // esse nome (um bolão normalmente é de uma loteria só).
    const boloesMap = {};
    for (const c of cartoes) {
        const nome = c.bolao || 'Sem Bolão';
        if (!boloesMap[nome]) boloesMap[nome] = c.tipo || 'mega';
    }
    const nomes = Object.keys(boloesMap).sort((a, b) => a.localeCompare(b, 'pt-BR'));

    select.innerHTML = '<option value="">Selecione um bolão</option>';
    for (const nome of nomes) {
        const loteria = boloesMap[nome];
        const option = document.createElement('option');
        option.value = nome;
        option.dataset.loteria = loteria;
        option.textContent = `${nome} (${ROTULO_LOTERIA[loteria] || loteria || '?'})`;
        select.appendChild(option);
    }
    console.log(`✅ ${nomes.length} bolões carregados no select de premiações (a partir dos cartões)`);
}

// Pedido do usuário: "a partir da seleção do bolão vc deve já preencher
// concurso, data sorteio... eu preencherei o valor do prêmio e
// descrição." Loteria + concurso vêm dos próprios cartões (o concurso
// mais recente entre os cartões daquele bolão — um bolão normalmente
// tem 1 concurso só, mas se tiver mais de um, assume o mais novo). Data
// do sorteio só dá pra preencher se esse concurso já foi CONFERIDO
// (resultados_conferidos) — senão fica em branco, sem travar nada; o
// admin preenche na mão se quiser.
async function atualizarCamposPremiacaoPorBolao() {
    const select = document.getElementById('premBolaoSelect');
    const display = document.getElementById('premLoteriaDisplay');
    const concursoInput = document.getElementById('premConcurso');
    const dataInput = document.getElementById('premDataSorteio');
    if (!select || !display) return;

    const opt = select.selectedOptions[0];
    const loteria = opt ? (opt.dataset.loteria || '') : '';
    display.value = loteria ? (ROTULO_LOTERIA[loteria] || loteria) : '';
    if (dataInput) dataInput.value = '';

    const bolaoNome = select.value;
    if (!bolaoNome || !concursoInput) { if (concursoInput) concursoInput.value = ''; return; }

    let maiorConcurso = null;
    for (const c of cartoes) {
        if (c.bolao !== bolaoNome) continue;
        const n = parseInt(c.concurso, 10);
        if (!isNaN(n) && (maiorConcurso === null || n > maiorConcurso)) maiorConcurso = n;
    }
    concursoInput.value = maiorConcurso !== null ? String(maiorConcurso) : '';
    if (maiorConcurso === null || !loteria || !dataInput) return;

    try {
        const doc = await db.collection('resultados_conferidos').doc(`${loteria}_${maiorConcurso}`).get();
        if (doc.exists && doc.data().dataSorteio) {
            dataInput.value = converterDataParaInputDate(doc.data().dataSorteio);
        }
    } catch (e) {
        console.warn('Erro ao buscar data do sorteio pra pré-preencher:', e);
    }
}

// "DD/MM/AAAA" (como a API da Caixa manda) -> "AAAA-MM-DD" (formato que
// <input type="date"> exige). Se já vier em outro formato, devolve vazio
// em vez de preencher errado.
function converterDataParaInputDate(data) {
    if (!data || typeof data !== 'string') return '';
    const m = data.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (!m) return '';
    return `${m[3]}-${m[2]}-${m[1]}`;
}

async function registrarPremiacao() {
    const select = document.getElementById('premBolaoSelect');
    // O valor da opção já É o nome do bolão (ver carregarBoloesSelectPremiacoes
    // — lista vem dos cartões, não de um doc do Firestore com ID próprio).
    const bolaoNome = select ? select.value : '';
    const opt = select ? select.selectedOptions[0] : null;
    const loteria = opt ? (opt.dataset.loteria || '') : '';
    const concurso = (document.getElementById('premConcurso') || {}).value?.trim() || '';
    const dataSorteio = (document.getElementById('premDataSorteio') || {}).value || '';
    const valor = parseFloat((document.getElementById('premValor') || {}).value);
    const descricao = (document.getElementById('premDescricao') || {}).value?.trim() || '';

    if (!bolaoNome) { showToast('⚠️ Selecione o bolão', 'warning'); return; }
    if (!valor || valor <= 0) { showToast('⚠️ Informe o valor do prêmio', 'warning'); return; }

    const btn = document.getElementById('btnRegistrarPremiacao');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ Registrando...'; }

    try {
        await db.collection('premiacoes_pendentes').add({
            bolaoNome, loteria, concurso, dataSorteio,
            valorPremio: valor, descricao,
            criadoEm: new Date().toISOString()
        });
        showToast('✅ Premiação registrada! Vai aparecer na Gestão de Premiações quando o desktop abrir e sincronizar.', 'success');

        document.getElementById('premConcurso').value = '';
        document.getElementById('premValor').value = '';
        document.getElementById('premDescricao').value = '';

        carregarPremiacoesPendentes();
    } catch (error) {
        console.error('Erro ao registrar premiação:', error);
        showToast('❌ Erro ao registrar premiação: ' + error.message, 'error');
    } finally {
        if (btn) { btn.disabled = false; btn.textContent = '🏆 REGISTRAR PREMIAÇÃO'; }
    }
}

// Lista o que já foi registrado no site mas o desktop ainda não buscou —
// mesmo espírito de verPendentesReserva, pra não deixar o admin
// registrando "no escuro" sem saber se o item anterior já saiu da fila.
async function carregarPremiacoesPendentes() {
    const container = document.getElementById('listaPremiacoesPendentes');
    if (!container) return;

    try {
        const snapshot = await db.collection('premiacoes_pendentes').get();
        if (snapshot.empty) {
            container.innerHTML = '<div class="empty-state">Nenhuma premiação pendente</div>';
            return;
        }

        const itens = [];
        snapshot.forEach(doc => itens.push({ id: doc.id, ...doc.data() }));
        itens.sort((a, b) => String(b.criadoEm || '').localeCompare(String(a.criadoEm || '')));

        let html = '';
        itens.forEach(p => {
            const lotLabel = ROTULO_LOTERIA[p.loteria] || p.loteria || '?';
            html += `
                <div style="background:#fff7ed;border:1px solid #fdba74;border-radius:10px;padding:10px 14px;margin-bottom:8px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;">
                    <div>
                        <strong>${escapeHtml(p.bolaoNome || '?')}</strong> — ${escapeHtml(lotLabel)}${p.concurso ? ' · Concurso ' + escapeHtml(String(p.concurso)) : ''}
                        <div style="font-size:12px;color:#9a3412;">💰 R$ ${Number(p.valorPremio || 0).toFixed(2)}${p.descricao ? ' · ' + escapeHtml(p.descricao) : ''}</div>
                    </div>
                    <button class="btn btn-danger btn-sm" data-id="${p.id}" onclick="cancelarPremiacaoPendente('${p.id}')">🗑️ Cancelar</button>
                </div>`;
        });
        container.innerHTML = html;
    } catch (error) {
        console.error('Erro ao carregar premiações pendentes:', error);
        _bootFalhou('carregarPremiacoesPendentes');
        container.innerHTML = '<div class="empty-state">❌ Erro ao carregar pendentes</div>';
    }
}

// Cancela um registro feito por engano ANTES do desktop buscar — depois
// que o desktop importa, o item já some da fila sozinho (não tem mais
// nada aqui pra cancelar nesse ponto).
async function cancelarPremiacaoPendente(id) {
    if (!confirm('Cancelar esta premiação pendente? Ela ainda não foi buscada pelo desktop.')) return;
    try {
        await db.collection('premiacoes_pendentes').doc(id).delete();
        showToast('✅ Premiação pendente cancelada', 'success');
        carregarPremiacoesPendentes();
    } catch (error) {
        console.error('Erro ao cancelar premiação pendente:', error);
        showToast('❌ Erro ao cancelar: ' + error.message, 'error');
    }
}

// ============================================
// RESERVAS
// ============================================
// v113: situação do aviso de saldo baixo no card da pessoa (só quando o
// saldo está abaixo do limite ou há um aviso aberto) — mostra POR QUE o
// aviso aparece ou não, sem nenhuma leitura extra.
function _situacaoAvisoSaldoHtml(r) {
    const status = r.alertaSaldoBaixoStatus || null;
    const abaixo = (r.saldo || 0) < limiteAlertaSaldoBaixo;
    if (!status && !abaixo) return '';
    const quando = (ts) => ts && ts.toDate ? ' em ' + ts.toDate().toLocaleDateString('pt-BR') : '';
    let texto;
    if (status === 'enviado') texto = `🔔 Aviso de saldo baixo: já enviado${quando(r.alertaSaldoBaixoEnviadoEm)} (volta a avisar depois que o saldo passar de R$ ${limiteAlertaSaldoBaixo.toFixed(2)})`;
    else if (status === 'pendente') texto = `🔔 Aviso de saldo baixo: pendente${quando(r.alertaSaldoBaixoDesde)}`;
    else if (!r.qualificaAlertaSaldoBaixo) texto = `🔕 Sem aviso: nenhum depósito acima de R$ ${limiteAlertaSaldoBaixo.toFixed(2)} registrado`;
    else texto = '🔔 Aviso de saldo baixo: será criado ao atualizar';
    return `<div style="font-size: 11px; color: #9a3412; background: #fff7ed; border-radius: 6px; padding: 4px 8px; margin-bottom: 8px;">${texto}</div>`;
}

async function carregarReservas() {
    try {
        // Redesenho estrutural (07/11) — causa raiz do estouro de cota do
        // Firestore: a versão anterior (Rodada 133) resomava o ledger
        // INTEIRO de toda pessoa a cada carregamento, achando que o
        // guard de meta/reservas_version evitava isso — mas esse guard
        // era só uma variável `let` em memória, resetada a cada F5/
        // reload da página (o script roda do zero), então na prática
        // TODO reload fazia a conta mais cara de novo. Com ~32 pessoas e
        // vários dispositivos abertos, isso sozinho já estourava os
        // 50.000 reads/dia do plano gratuito.
        //
        // Desde a Rodada 132, toda gravação (registrarMovimentoNoFirestore,
        // web e desktop) já recalcula e grava saldoReserva como valor
        // ABSOLUTO — não mais um incremento — então o campo cacheado já
        // se autocorrige sozinho a cada lançamento real daquela pessoa.
        // Não há mais necessidade de resomar o ledger de todo mundo só
        // pra EXIBIR: confiar no campo cacheado volta o custo a 1 leitura
        // de documento por pessoa (não cresce com o histórico, nunca
        // mais bate em cota). Auditoria/correção pontual de alguma
        // divergência rara ficou no botão manual (verificarEcorrigirSaldos,
        // sob demanda, nunca automático).
        const snapshot = await db.collection('reservas_participantes').get();

        // Achado real (02/11): pessoas inativas/removidas (ex.: a de
        // teste da migração) entravam na lista e no total do site —
        // o desktop sempre excluiu quem está inativo (WHERE ativo=1).
        const docsAtivos = snapshot.docs.filter(doc => doc.data().ativo !== false);

        const reservas = docsAtivos.map(doc => {
            const data = doc.data();
            return { id: doc.id, ...data, saldo: data.saldoReserva || 0 };
        });

        reservas.sort((a, b) => b.saldo - a.saldo);
        reservasCarregadas = reservas;

        const totalSaldo = reservas.reduce((soma, r) => soma + (r.saldo || 0), 0);

        // Roda em segundo plano, sem bloquear o resto da tela — usa
        // reservasCarregadas que acabou de ser preenchida (zero leitura
        // extra por pessoa, ver verificarAlertasSaldoBaixo).
        verificarAlertasSaldoBaixo();

        document.getElementById('totalReservas').innerHTML = `R$ ${totalSaldo.toFixed(2)}`;

        const container = document.getElementById('listaReservas');

        if (reservas.length === 0) {
            container.innerHTML = '<div class="empty-state">📭 Nenhuma reserva encontrada</div>';
            return;
        }

        let html = '<div class="reservas-grid" style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">';
        for (const reserva of reservas) {
            const dataAtualizacao = reserva.dataAtualizacao && reserva.dataAtualizacao.toDate
                ? reserva.dataAtualizacao.toDate().toLocaleString('pt-BR') : '---';
            const saldo = reserva.saldo.toFixed(2);

            html += `
                <div class="reserva-card" style="background: #f8fafc; border-radius: 12px; padding: 14px; border: 1px solid #e2e8f0;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
                        <div style="font-weight: bold; font-size: 15px; color: #1e293b;">👤 ${escapeHtml(reserva.nome)}</div>
                        <div style="font-weight: bold; font-size: 16px; color: ${reserva.saldo > 0 ? '#10b981' : reserva.saldo < 0 ? '#ef4444' : '#64748b'};">R$ ${saldo}</div>
                    </div>
                    <div style="font-size: 12px; color: #64748b; margin-bottom: 8px;">
                        🆔 ${reserva.participanteId || reserva.id.substring(0, 8)} • 📅 ${dataAtualizacao}
                    </div>
                    ${_situacaoAvisoSaldoHtml(reserva)}
                    <button class="btn-ver-historico" data-id="${reserva.id}" data-nome="${escapeHtml(reserva.nome)}" style="background: #0071e3; color: white; border: none; padding: 8px 16px; border-radius: 8px; cursor: pointer; font-size: 13px; width: 100%; touch-action: manipulation;">
                        📜 VER HISTÓRICO
                    </button>
                    <div id="historico-${reserva.id}" style="display: none; margin-top: 12px; background: white; border-radius: 8px; padding: 12px; font-size: 13px; max-height: 200px; overflow-y: auto; border: 1px solid #e2e8f0;"></div>
                </div>
            `;
        }
        html += '</div>';
        container.innerHTML = html;
        
        document.querySelectorAll('.btn-ver-historico').forEach(btn => {
            btn.removeEventListener('click', handlerHistorico);
            btn.addEventListener('click', handlerHistorico);
        });
        
    } catch (error) {
        console.error('Erro ao carregar reservas:', error);
        _bootFalhou('carregarReservas');
        document.getElementById('listaReservas').innerHTML = '<div class="empty-state">❌ Erro ao carregar reservas</div>';
        showToast('❌ Erro ao carregar reservas', 'error');
    }
}

// Auditoria/correção manual, SOB DEMANDA — nunca automática. É a mesma
// conta cara que a versão antiga de carregarReservas() fazia em TODO
// carregamento (somar o ledger completo de cada pessoa); aqui só roda
// quando o admin clica o botão "🔎 Verificar/corrigir saldos" na aba
// Reservas, servindo de rede de segurança contra alguma divergência
// rara (ex.: edição manual direta no Firestore) sem voltar a pagar
// esse custo em todo F5 da página.
async function verificarEcorrigirSaldos() {
    if (!confirm('Isso confere o histórico completo de TODAS as pessoas contra o saldo exibido — é mais caro que o carregamento normal. Confirma?')) return;
    showToast('🔎 Verificando saldos de todo mundo...', 'info');
    try {
        let corrigidos = 0;
        for (const p of reservasCarregadas) {
            const historico = await buscarHistoricoDerivado(p.id);
            const saldoReal = historico.length > 0 ? historico[historico.length - 1].saldoNovo : 0;
            const saldoCacheado = p.saldo || 0;
            // Mesma trava de segurança do autocorrigirSaldoCacheado: nunca
            // zera por cima de um cache não-zero se a leitura veio vazia.
            if (historico.length === 0 && Math.abs(saldoCacheado) > 0.01) continue;
            if (Math.abs(saldoCacheado - saldoReal) > 0.01) {
                await db.collection('reservas_participantes').doc(p.id).update({ saldoReserva: saldoReal });
                p.saldo = saldoReal;
                corrigidos++;
            }
        }
        showToast(corrigidos > 0
            ? `✅ ${corrigidos} saldo(s) corrigido(s) — lista atualizada`
            : '✅ Tudo certo, nenhuma divergência encontrada', 'success');
        if (corrigidos > 0) carregarReservas();
    } catch (e) {
        console.error('Erro ao verificar/corrigir saldos:', e);
        showToast('❌ Erro ao verificar saldos: ' + e.message, 'error');
    }
}

// ============================================
// ALERTA DE SALDO BAIXO (03/11, redesenhado 07/11) — pedido do
// usuário: quem já depositou um valor "relevante" alguma vez
// (qualificaAlertaSaldoBaixo, gravado em registrarMovimentoNoFirestore
// no momento do depósito) e caiu abaixo do limite configurado
// (config_geral/alertas) gera um aviso que fica destacado no admin —
// em QUALQUER aba, não só Reservas — até ser marcado como enviado.
//
// Redesenho (07/11): antes vivia numa coleção separada
// (alertas_saldo_baixo) que só crescia (nunca apagava nada) e era lida
// por completo 2 VEZES a cada carregamento de Reservas — uma das
// causas do estouro de cota do Firestore. Agora o estado do alerta é
// só 3 campos no PRÓPRIO documento da pessoa (alertaSaldoBaixoStatus/
// Desde/EnviadoEm, ver firestore.rules) — o banner é calculado em cima
// dos MESMOS documentos que carregarReservas() já carregou, sem
// nenhuma leitura extra do Firestore.
// ============================================

// Roda a cada carregarReservas() (boot + toda vez que a lista é
// atualizada) — não lê nada do Firestore por conta própria (só a 1
// leitura barata de config_geral/alertas, já existia); só GRAVA
// (batch.update, direto no doc da pessoa) quando alguém de fato cruzou
// o limite pra baixo ou se recuperou. Mesma lógica de "crise aberta"
// de antes: enquanto o status não voltar a null (saldo recuperado), não
// gera alerta novo — só quando cai de novo depois de recuperar conta
// como uma crise NOVA.
async function verificarAlertasSaldoBaixo() {
    try {
        const docConfig = await db.collection('config_geral').doc('alertas').get();
        const limiteSalvo = docConfig.exists ? Number(docConfig.data().limiteSaldoBaixo) : null;
        limiteAlertaSaldoBaixo = (limiteSalvo && limiteSalvo > 0) ? limiteSalvo : 10;
        const inputLimite = document.getElementById('limiteAlertaSaldoBaixoInput');
        if (inputLimite && document.activeElement !== inputLimite) {
            inputLimite.value = limiteAlertaSaldoBaixo.toFixed(2);
        }

        // v112: uma gravação por pessoa (antes era 1 lote só — se o
        // documento de UMA pessoa fosse recusado, o lote inteiro falhava
        // em silêncio e nenhum aviso aparecia; achado real 13/11, Erika).
        const gravacoes = [];
        for (const p of reservasCarregadas) {
            const saldo = p.saldo || 0;
            const status = p.alertaSaldoBaixoStatus || null;
            const crisesAberta = status === 'pendente' || status === 'enviado';

            if (p.qualificaAlertaSaldoBaixo && saldo < limiteAlertaSaldoBaixo && !crisesAberta) {
                gravacoes.push([p, db.collection('reservas_participantes').doc(p.id).update({
                    alertaSaldoBaixoStatus: 'pendente',
                    alertaSaldoBaixoDesde: firebase.firestore.FieldValue.serverTimestamp(),
                    alertaSaldoBaixoEnviadoEm: null
                })]);
                p.alertaSaldoBaixoStatus = 'pendente'; // reflete na mesma renderização, sem reler
            } else if (saldo >= limiteAlertaSaldoBaixo && crisesAberta) {
                gravacoes.push([p, db.collection('reservas_participantes').doc(p.id).update({
                    alertaSaldoBaixoStatus: null,
                    alertaSaldoBaixoEnviadoEm: null
                })]);
                p.alertaSaldoBaixoStatus = null;
            }
        }

        // O aviso aparece mesmo se alguma gravação falhar.
        const pendentes = reservasCarregadas.filter(p => p.alertaSaldoBaixoStatus === 'pendente');
        renderizarBannerAlertasSaldoBaixo(pendentes);

        const resultados = await Promise.allSettled(gravacoes.map(([, promessa]) => promessa));
        const falhas = resultados
            .map((r, i) => r.status === 'rejected' ? `${gravacoes[i][0].nome}: ${r.reason && (r.reason.code || r.reason.message)}` : null)
            .filter(Boolean);
        if (falhas.length) {
            console.error('Alerta de saldo baixo não gravado:', falhas);
            showToast(`⚠️ Aviso de saldo baixo não gravado para ${falhas.join('; ')}`, 'error');
        }
    } catch (e) {
        console.error('Erro ao verificar alertas de saldo baixo:', e);
    }
}

// Banner fica FORA das seções (ver admin.html, logo depois da .top-bar)
// de propósito — precisa aparecer não importa em qual aba o admin
// esteja, e continuar visível até cada alerta ser marcado.
function renderizarBannerAlertasSaldoBaixo(pendentes) {
    const container = document.getElementById('bannerAlertasSaldoBaixo');
    if (!container) return;

    if (pendentes.length === 0) {
        container.style.display = 'none';
        container.innerHTML = '';
        return;
    }

    pendentes.sort((a, b) => (a.nome || '').localeCompare(b.nome || '', 'pt-BR'));

    let html = `
        <div style="background:#fff7ed; border-bottom:2px solid #fdba74; padding:10px 20px;">
            <div style="font-weight:700; font-size:13px; color:#9a3412; margin-bottom:8px;">
                🔔 ${pendentes.length} pessoa${pendentes.length === 1 ? '' : 's'} com reserva baixa — avise no WhatsApp
            </div>
            <div style="display:flex; flex-direction:column; gap:8px;">`;

    for (const a of pendentes) {
        html += `
            <div style="background:white; border:1px solid #fdba74; border-radius:8px; padding:8px 12px; display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
                <div style="font-size:13px; color:#1e293b;">
                    <strong>${escapeHtml(a.nome)}</strong> — saldo R$ ${(a.saldo || 0).toFixed(2)}
                </div>
                <div style="display:flex; gap:6px;">
                    <button class="btn btn-sm" style="background:#25D366; color:white;" data-copiar-alerta="${a.id}">📋 Copiar mensagem</button>
                    <button class="btn btn-sm" style="background:#e2e8f0; color:#334155;" data-marcar-alerta="${a.id}">✅ Já enviei</button>
                </div>
            </div>`;
    }

    html += `</div></div>`;
    container.innerHTML = html;
    container.style.display = 'block';

    container.querySelectorAll('[data-copiar-alerta]').forEach(btn => {
        const alerta = pendentes.find(a => a.id === btn.dataset.copiarAlerta);
        if (alerta) btn.onclick = () => copiarMensagemAlertaSaldoBaixo(alerta);
    });
    container.querySelectorAll('[data-marcar-alerta]').forEach(btn => {
        btn.onclick = () => marcarAlertaSaldoBaixoEnviado(btn.dataset.marcarAlerta);
    });
}

// Mesmo mecanismo (clipboard + fallback prompt) que copiarHistoricoWhatsApp
// já usa — mantém consistência com o resto do admin. Inclui a chave PIX
// já salva em Config pra pessoa já poder depositar na hora.
// v150: texto mais informal (modelo do usuário). Primeiro nome da pessoa e o
// saldo dela no formato "R$ -3,00"; a linha do PIX só entra se houver chave.
function mensagemAlertaSaldoBaixo(nome, saldo, chavePix) {
    const primeiro = String(nome || '').trim().split(/\s+/)[0] || '';
    let m = `👋 Oi${primeiro ? ', ' + primeiro : ''}! Tudo bem?\n\n`;
    m += `Passando só para avisar que o seu saldo no bolão ficou em ${_brl(saldo)}. Quando der, é só fazer um novo depósito, sem pressa. 🙂`;
    if (chavePix) m += `\n\n💰 PIX: ${chavePix}`;
    m += `\n\nQualquer coisa, me chama por aqui. Obrigado pela parceria! 🍀`;
    return m;
}

async function copiarMensagemAlertaSaldoBaixo(alerta) {
    let chavePix = '';
    try {
        const doc = await db.collection('config_geral').doc('pix').get();
        chavePix = doc.exists ? (doc.data().chave || '') : '';
    } catch (e) {
        console.warn('Erro ao buscar chave PIX pro alerta:', e);
    }

    const mensagem = mensagemAlertaSaldoBaixo(alerta.nome, alerta.saldo, chavePix);

    try {
        await navigator.clipboard.writeText(mensagem);
        showToast('✅ Mensagem copiada! Cole no WhatsApp', 'success');
    } catch (error) {
        console.error('Erro ao copiar:', error);
        prompt('Copie a mensagem abaixo:', mensagem);
        showToast('📋 Mensagem pronta para copiar!', 'info');
    }
}

async function marcarAlertaSaldoBaixoEnviado(pessoaId) {
    try {
        await db.collection('reservas_participantes').doc(pessoaId).update({
            alertaSaldoBaixoStatus: 'enviado',
            alertaSaldoBaixoEnviadoEm: firebase.firestore.FieldValue.serverTimestamp()
        });
        showToast('✅ Marcado como enviado!', 'success');
        // Atualiza localmente sem precisar reler do Firestore.
        const p = reservasCarregadas.find(r => r.id === pessoaId);
        if (p) p.alertaSaldoBaixoStatus = 'enviado';
        renderizarBannerAlertasSaldoBaixo(reservasCarregadas.filter(r => r.alertaSaldoBaixoStatus === 'pendente'));
    } catch (error) {
        console.error('Erro ao marcar alerta como enviado:', error);
        showToast('❌ Erro ao marcar: ' + error.message, 'error');
    }
}

async function salvarLimiteAlertaSaldoBaixo() {
    const input = document.getElementById('limiteAlertaSaldoBaixoInput');
    const valor = parseFloat(input ? input.value : '');
    if (!valor || valor <= 0) { showToast('⚠️ Informe um valor válido', 'warning'); return; }
    try {
        await db.collection('config_geral').doc('alertas').set({ limiteSaldoBaixo: valor });
        limiteAlertaSaldoBaixo = valor;
        showToast('✅ Limite salvo!', 'success');
        verificarAlertasSaldoBaixo();
    } catch (error) {
        console.error('Erro ao salvar limite de alerta:', error);
        showToast('❌ Erro ao salvar: ' + error.message, 'error');
    }
}

function handlerHistorico(event) {
    const btn = event.currentTarget;
    const id = btn.dataset.id;
    const nome = btn.dataset.nome;
    mostrarHistorico(id, nome);
}

async function mostrarHistorico(id, nome) {
    const div = document.getElementById(`historico-${id}`);
    const btn = document.querySelector(`.btn-ver-historico[data-id="${id}"]`);
    
    if (!div) {
        console.error('Div do histórico não encontrada para ID:', id);
        return;
    }
    
    if (div.style.display === 'block') {
        div.style.display = 'none';
        if (btn) btn.textContent = '📜 VER HISTÓRICO';
        return;
    }
    
    div.style.display = 'block';
    div.innerHTML = '<div style="text-align: center; color: #94a3b8;">🔄 Carregando histórico...</div>';
    if (btn) btn.textContent = '⏳ CARREGANDO...';
    
    try {
        const doc = await db.collection('reservas_participantes').doc(id).get();

        if (!doc.exists) {
            div.innerHTML = '<div style="color: #ef4444;">❌ Reserva não encontrada</div>';
            if (btn) btn.textContent = '📜 VER HISTÓRICO';
            return;
        }

        const historico = await buscarHistoricoDerivado(id);
        const saldoAtual = historico.length > 0 ? historico[historico.length - 1].saldoNovo : 0;
        autocorrigirSaldoCacheado(doc, saldoAtual, historico.length);

        if (historico.length === 0) {
            div.innerHTML = `
                <div style="text-align: center; color: #64748b;">📭 Nenhuma movimentação registrada</div>
                <button class="btn-copiar-historico" data-id="${id}" data-nome="${nome}" style="margin-top: 12px; background: #25D366; color: white; border: none; padding: 10px 16px; border-radius: 8px; cursor: pointer; font-size: 14px; width: 100%; touch-action: manipulation;">
                    📤 COPIAR HISTÓRICO
                </button>
            `;
            if (btn) btn.textContent = '📜 VER HISTÓRICO';
            document.querySelector(`.btn-copiar-historico[data-id="${id}"]`)?.addEventListener('click', function() {
                copiarHistoricoWhatsApp(id, nome);
            });
            return;
        }
        
        const historicoOrdenado = [...historico].reverse();
        
        let html = '<div style="font-weight: bold; margin-bottom: 8px; color: #1e293b;">📋 MOVIMENTAÇÕES</div>';
        html += `<div style="font-size: 13px; color: #475569; margin-bottom: 10px;">💰 Saldo atual: <strong style="color: ${saldoAtual >= 0 ? '#10b981' : '#ef4444'};">R$ ${saldoAtual.toFixed(2)}</strong></div>`;
        html += '<div style="max-height: 180px; overflow-y: auto;">';
        
        for (const item of historicoOrdenado) {
            const dataItem = item.data ? new Date(item.data).toLocaleString('pt-BR') : 'Data não disponível';
            const tipoIcon = item.tipo === 'deposito' ? '💰 DEPÓSITO' : (item.tipo === 'saque' ? '💸 SAQUE' : '🎯 USO');
            const valorClass = item.tipo === 'deposito' ? 'color: #10b981;' : 'color: #ef4444;';
            const valorSinal = item.tipo === 'deposito' ? '+' : '-';
            
            html += `
                <div style="border-bottom: 1px solid #e2e8f0; padding: 8px 0; font-size: 12px;">
                    <div style="display: flex; justify-content: space-between; align-items: center;">
                        <span style="font-weight: 600;">${tipoIcon}</span>
                        <span style="font-weight: bold; ${valorClass}">${valorSinal} R$ ${(item.valor || 0).toFixed(2)}</span>
                    </div>
                    <div style="display: flex; justify-content: space-between; color: #64748b; font-size: 11px;">
                        <span>${dataItem}</span>
                        <span>Saldo: R$ ${(item.saldoAnterior || 0).toFixed(2)} → <strong>R$ ${(item.saldoNovo || 0).toFixed(2)}</strong></span>
                    </div>
                    ${item.descricao ? `<div style="color: #475569; font-size: 11px; margin-top: 2px;">📝 ${item.descricao}</div>` : ''}
                </div>
            `;
        }
        html += '</div>';
        
        html += `
            <button class="btn-copiar-historico" data-id="${id}" data-nome="${nome}" style="margin-top: 12px; background: #25D366; color: white; border: none; padding: 10px 16px; border-radius: 8px; cursor: pointer; font-size: 14px; width: 100%; touch-action: manipulation; font-weight: 600;">
                📤 COPIAR HISTÓRICO PARA WHATSAPP
            </button>
            <button class="btn-copiar-historico-completo" data-id="${id}" data-nome="${nome}" style="margin-top: 8px; background: #475569; color: white; border: none; padding: 10px 16px; border-radius: 8px; cursor: pointer; font-size: 13px; width: 100%; touch-action: manipulation;">
                📜 COPIAR HISTÓRICO COMPLETO (desde o início)
            </button>
        `;

        div.innerHTML = html;
        if (btn) btn.textContent = '🙈 OCULTAR HISTÓRICO';
        document.querySelector(`.btn-copiar-historico[data-id="${id}"]`)?.addEventListener('click', function() {
            copiarHistoricoWhatsApp(id, nome);
        });
        // Achado real do usuário: o extrato pra WhatsApp sempre cortava
        // "a partir do último depósito" (ver copiarHistoricoWhatsApp),
        // sem jeito de pegar o histórico INTEIRO quando precisava. Este
        // botão é a opção extra pra isso — mesmo dado, sem o corte.
        document.querySelector(`.btn-copiar-historico-completo[data-id="${id}"]`)?.addEventListener('click', function() {
            copiarHistoricoWhatsApp(id, nome, true);
        });

    } catch (error) {
        console.error('Erro ao carregar histórico:', error);
        div.innerHTML = `<div style="color: #ef4444;">❌ Erro ao carregar histórico: ${error.message}</div>`;
        if (btn) btn.textContent = '📜 VER HISTÓRICO';
        showToast('❌ Erro ao carregar histórico', 'error');
    }
}

// Registra um depósito/saque de reserva — grava direto no saldo (via
// registrarMovimentoNoFirestore, commit atômico), aparece aqui e no
// desktop assim que o ciclo de verificação em segundo plano dele rodar
// de novo (poucos segundos). Substitui o modelo antigo de fila
// (reservas_movimentos_pendentes), que exigia o desktop abrir pra
// importar manualmente.
function abrirModalRegistrarMovimento() {
    let modal = document.getElementById('modalRegistrarMovimento');
    if (modal) modal.remove();

    modal = document.createElement('div');
    modal.id = 'modalRegistrarMovimento';
    modal.style.cssText = `
        position: fixed; top: 0; left: 0; width: 100%; height: 100%;
        background: rgba(0,0,0,0.8); z-index: 10001;
        display: flex; justify-content: center; align-items: flex-start;
        padding: 20px; overflow-y: auto;
    `;
    // v141: no topo, igual ao lote (no iPhone, centralizada, o teclado
    // empurrava a janela e cortava o começo dela).

    // Achado real do usuário: a lista aqui vinha "bagunçada" (sem ordem
    // aparente) e alguns nomes tinham telefone do lado, outros não.
    // Causa: reservasCarregadas é ordenada por SALDO (maior primeiro, ver
    // carregarReservas) — certo pra lista principal de Reservas, mas sem
    // sentido nenhum pra escolher "qual pessoa" aqui; e o telefone só
    // aparecia quando a pessoa tinha um cadastrado (inconsistente, e o
    // usuário pediu pra tirar de vez — não precisa pra identificar
    // ninguém, o nome já basta). Ordena uma CÓPIA por nome só pra este
    // seletor, sem mexer na ordem por saldo que a lista principal usa.
    const pessoasOrdenadas = [...reservasCarregadas].sort((a, b) =>
        (a.nome || '').localeCompare(b.nome || '', 'pt-BR'));
    const opcoesPessoas = pessoasOrdenadas.map(r =>
        `<option value="${r.id}">${escapeHtml(r.nome)}</option>`
    ).join('');

    const hoje = dataLocalISO();

    modal.innerHTML = `
        <div style="background: white; border-radius: 20px; max-width: 420px; width: 100%; padding: 25px; max-height: 90vh; overflow-y: auto;">
            <div style="font-size: 32px; text-align: center; margin-bottom: 8px;">💰</div>
            <div style="font-weight: bold; font-size: 18px; text-align: center; margin-bottom: 4px;">REGISTRAR MOVIMENTO DE RESERVA</div>
            <div style="font-size: 12px; color: #64748b; text-align: center; margin-bottom: 20px;">
                Grava direto no saldo — aparece aqui e no desktop na hora.
            </div>

            <div style="display: flex; gap: 8px; margin-bottom: 14px;">
                <button id="btnMovPessoaExistente" type="button" style="flex:1; padding: 10px; border-radius: 10px; border: 2px solid #0071e3; background: #0071e3; color: white; font-weight: 600; cursor: pointer;">Pessoa existente</button>
                <button id="btnMovPessoaNova" type="button" style="flex:1; padding: 10px; border-radius: 10px; border: 2px solid #e2e8f0; background: white; color: #64748b; font-weight: 600; cursor: pointer;">Pessoa nova</button>
            </div>

            <div id="movCamposExistente">
                <label style="font-size: 12px; font-weight: 600; color: #475569;">Pessoa</label>
                <select id="movPessoaSelect" class="form-control" style="margin-bottom: 12px;">
                    <option value="">Selecione...</option>
                    ${opcoesPessoas}
                </select>
            </div>

            <div id="movCamposNovo" style="display: none;">
                <label style="font-size: 12px; font-weight: 600; color: #475569;">Nome</label>
                <input type="text" id="movNomeNovo" class="form-control" placeholder="Nome completo" style="margin-bottom: 10px;">
                <label style="font-size: 12px; font-weight: 600; color: #475569;">Telefone</label>
                <input type="text" id="movTelefoneNovo" class="form-control" placeholder="(61) 99999-9999" style="margin-bottom: 10px;">
                <label style="font-size: 12px; font-weight: 600; color: #475569;">Chave PIX (opcional)</label>
                <input type="text" id="movPixNovo" class="form-control" placeholder="Chave PIX" style="margin-bottom: 12px;">
            </div>

            <label style="font-size: 12px; font-weight: 600; color: #475569;">Tipo</label>
            <select id="movTipo" class="form-control" style="margin-bottom: 12px;">
                <option value="deposito">💰 Depósito</option>
                <option value="saque">💸 Saque / Uso</option>
            </select>

            <label style="font-size: 12px; font-weight: 600; color: #475569;">Valor (R$)</label>
            <input type="number" id="movValor" class="form-control" step="0.01" min="0.01" placeholder="0,00" style="margin-bottom: 12px;">

            <label style="font-size: 12px; font-weight: 600; color: #475569;">Data</label>
            <input type="date" id="movData" class="form-control" value="${hoje}" style="margin-bottom: 12px;">

            <label style="font-size: 12px; font-weight: 600; color: #475569;">Descrição (opcional)</label>
            <input type="text" id="movDescricao" class="form-control" placeholder="Ex: depósito via PIX" style="margin-bottom: 18px;">

            <button id="btnConfirmarMovimento" style="width:100%; padding: 14px; background: #10b981; color: white; border: none; border-radius: 12px; font-weight: bold; font-size: 15px; cursor: pointer; margin-bottom: 10px;">✅ REGISTRAR</button>
            <button id="btnCancelarMovimento" style="width:100%; padding: 10px; background: transparent; color: #64748b; border: none; font-size: 13px; cursor: pointer;">Cancelar</button>
        </div>
    `;

    document.body.appendChild(modal);

    let pessoaExistente = true;
    const btnExistente = document.getElementById('btnMovPessoaExistente');
    const btnNova = document.getElementById('btnMovPessoaNova');
    const camposExistente = document.getElementById('movCamposExistente');
    const camposNovo = document.getElementById('movCamposNovo');

    function atualizarToggle() {
        if (pessoaExistente) {
            btnExistente.style.background = '#0071e3'; btnExistente.style.color = 'white'; btnExistente.style.borderColor = '#0071e3';
            btnNova.style.background = 'white'; btnNova.style.color = '#64748b'; btnNova.style.borderColor = '#e2e8f0';
            camposExistente.style.display = ''; camposNovo.style.display = 'none';
        } else {
            btnNova.style.background = '#0071e3'; btnNova.style.color = 'white'; btnNova.style.borderColor = '#0071e3';
            btnExistente.style.background = 'white'; btnExistente.style.color = '#64748b'; btnExistente.style.borderColor = '#e2e8f0';
            camposNovo.style.display = ''; camposExistente.style.display = 'none';
        }
    }
    btnExistente.onclick = () => { pessoaExistente = true; atualizarToggle(); };
    btnNova.onclick = () => { pessoaExistente = false; atualizarToggle(); };

    document.getElementById('btnCancelarMovimento').onclick = () => modal.remove();
    modal.onclick = (e) => { if (e.target === modal) modal.remove(); };

    document.getElementById('btnConfirmarMovimento').onclick = async () => {
        const tipo = document.getElementById('movTipo').value;
        const valor = parseFloat(document.getElementById('movValor').value);
        const data = document.getElementById('movData').value;
        const descricao = document.getElementById('movDescricao').value.trim();

        if (!valor || valor <= 0) { showToast('⚠️ Informe um valor válido', 'warning'); return; }
        if (!data) { showToast('⚠️ Informe a data', 'warning'); return; }

        let pessoaId, nome, telefone, chavePix, pessoaNova;

        if (pessoaExistente) {
            const select = document.getElementById('movPessoaSelect');
            const reservaId = select.value;
            if (!reservaId) { showToast('⚠️ Selecione a pessoa', 'warning'); return; }
            const reserva = reservasCarregadas.find(r => r.id === reservaId);
            pessoaId = reservaId;
            nome = reserva ? reserva.nome : '';
            telefone = reserva ? (reserva.telefone || '') : '';
            chavePix = '';
            pessoaNova = false;

            // Único aviso que ainda interrompe (1 clique): saldo ficar
            // negativo — os demais avisos inteligentes (nome parecido,
            // duplicata, valor fora do padrão, data suspeita) viraram
            // notificação passiva, não bloqueiam mais (pedido do
            // usuário: "não quero interação pra atualizar").
            if (tipo === 'saque' && reserva) {
                const saldoDepois = (reserva.saldo || 0) - valor;
                if (saldoDepois < 0 && !confirm(
                        `O saldo de ${nome} ficará negativo (R$ ${saldoDepois.toFixed(2)}). Confirmar mesmo assim?`)) {
                    return;
                }
            }
        } else {
            nome = document.getElementById('movNomeNovo').value.trim();
            telefone = document.getElementById('movTelefoneNovo').value.trim();
            chavePix = document.getElementById('movPixNovo').value.trim();
            if (!nome) { showToast('⚠️ Informe o nome', 'warning'); return; }
            if (!telefone) { showToast('⚠️ Informe o telefone', 'warning'); return; }
            telefone = telefone.replace(/\D/g, '');
            pessoaId = makePartId(nome, telefone);
            pessoaNova = true;
        }

        const btnConfirmar = document.getElementById('btnConfirmarMovimento');
        btnConfirmar.disabled = true;
        btnConfirmar.textContent = '⏳ Gravando...';

        try {
            const r = await registrarMovimentoNoFirestore({
                pessoaId, pessoaNova, nome, telefone, chavePix, tipo, valor, data, descricao
            });
            showToast('✅ Registrado — já está valendo no saldo!', 'success');
            // v141: mesmo resumo do lote (pedido do usuário): saldo da
            // pessoa e total da reserva, antes e depois deste registro.
            const totalOutros = (reservasCarregadas || [])
                .filter(x => x.id !== pessoaId)
                .reduce((s, x) => s + (x.saldo || 0), 0);
            const caixa = modal.firstElementChild;
            if (r && caixa) {
                if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
                caixa.innerHTML = _htmlResumoRegistroIndividual({
                    nome, tipo, valor,
                    antes: r.saldoAnterior, depois: r.saldoNovo,
                    totalAntes: totalOutros + r.saldoAnterior, totalDepois: totalOutros + r.saldoNovo
                });
                document.getElementById('btnResumoFechar').onclick = () => modal.remove();
                document.getElementById('btnResumoOutro').onclick = () => { modal.remove(); abrirModalRegistrarMovimento(); };
                modal.scrollTop = 0;
            } else {
                modal.remove();
            }
            carregarReservas();
        } catch (error) {
            console.error('Erro ao registrar movimento:', error);
            showToast('❌ Não gravou: ' + (error.message || error), 'error');
            btnConfirmar.disabled = false;
            btnConfirmar.textContent = '✅ REGISTRAR';
        }
    };

    atualizarToggle();
}

function _htmlResumoRegistroIndividual({ nome, tipo, valor, antes, depois, totalAntes, totalDepois }) {
    const fmt = v => `R$ ${v.toFixed(2)}`;
    const nomeTipo = tipo === 'deposito' ? '💰 Depósito' : '💸 Saque/uso';
    const diff = totalDepois - totalAntes;
    return `
        <div style="font-size: 32px; text-align: center; margin-bottom: 8px;">✅</div>
        <div style="font-weight: bold; font-size: 18px; text-align: center; margin-bottom: 14px;">REGISTRADO</div>
        <div style="border:1px solid #e2e8f0; border-radius:12px; padding:10px 12px; margin-bottom:14px; text-align:left;">
            <div style="font-weight:700; font-size:13px; color:#1e293b;">${nomeTipo} de ${fmt(Number(valor))}</div>
            <div style="font-size:13px; margin:6px 0; padding:8px; background:#f8fafc; border-radius:8px;">
                💼 Saldo total da reserva: <strong>${fmt(totalAntes)}</strong> → <strong>${fmt(totalDepois)}</strong>
                <span style="color:${diff < 0 ? '#dc2626' : '#16a34a'}; font-weight:700;">(${diff < 0 ? '−' : '+'}${fmt(Math.abs(diff))})</span>
            </div>
            <table style="width:100%; border-collapse:collapse; font-size:12px;">
                <tr style="color:#64748b;"><th style="text-align:left; padding:3px 4px;">Pessoa</th><th style="text-align:right; padding:3px 4px;">Antes</th><th style="text-align:right; padding:3px 4px;">Depois</th></tr>
                <tr><td style="padding:3px 4px;">${escapeHtml(nome)}</td>
                    <td style="padding:3px 4px; text-align:right; color:#64748b;">${fmt(antes)}</td>
                    <td style="padding:3px 4px; text-align:right; font-weight:700; color:${depois < 0 ? '#dc2626' : '#0f172a'};">${fmt(depois)}</td></tr>
            </table>
        </div>
        <div style="display:flex; gap:8px;">
            <button id="btnResumoOutro" type="button" style="flex:1; width:auto; padding:12px; border-radius:10px; border:2px solid #0071e3; background:white; color:#0071e3; font-weight:700;">➕ Registrar outro</button>
            <button id="btnResumoFechar" type="button" style="flex:1; width:auto; padding:12px; border-radius:10px; border:none; background:#0071e3; color:white; font-weight:700;">Fechar</button>
        </div>`;
}

// Lançamento em lote: marca vários nomes de uma vez, um valor só, registra
// tudo junto — pedido explícito do usuário porque registrar um por um no
// modal acima (abrirModalRegistrarMovimento) era lento demais quando o
// mesmo valor vale pra várias pessoas (ex.: "uso da reserva" de um cartão
// comprado por 15 pessoas). Cada pessoa marcada vira uma gravação atômica
// própria (registrarMovimentoNoFirestore) — não dá pra juntar num commit
// só porque cada uma incrementa o saldo de um documento diferente. O modal
// fica aberto depois de registrar: some as caixinhas marcadas e limpa o
// valor, pra já poder marcar outro grupo com outro valor sem reabrir nada
// — exatamente o fluxo descrito pelo usuário.
function abrirModalLancamentoLote() {
    let modal = document.getElementById('modalLancamentoLote');
    if (modal) modal.remove();

    if (!reservasCarregadas || reservasCarregadas.length === 0) {
        showToast('⚠️ Nenhuma reserva carregada ainda — clique em Atualizar primeiro', 'warning');
        return;
    }

    modal = document.createElement('div');
    modal.id = 'modalLancamentoLote';
    modal.style.cssText = `
        position: fixed; top: 0; left: 0; width: 100%; height: 100%;
        background: rgba(0,0,0,0.8); z-index: 10001;
        display: flex; justify-content: center; align-items: flex-start;
        padding: 20px; overflow-y: auto;
    `;
    // v139: alinhado no topo (antes: centro). No iPhone, o 1º toque no
    // REGISTRAR fechava o teclado, a janela recentralizava e o botão saía
    // de baixo do dedo: precisava tocar 2 vezes.

    const hoje = dataLocalISO();
    // Mesmo achado do modal simples (abrirModalRegistrarMovimento) — essa
    // lista vem de reservasCarregadas, ordenada por saldo pra tela
    // principal de Reservas, sem sentido pra marcar nomes aqui.
    const pessoasOrdenadas = [...reservasCarregadas].sort((a, b) =>
        (a.nome || '').localeCompare(b.nome || '', 'pt-BR'));
    const linhasPessoas = pessoasOrdenadas.map(r => {
        // r.saldo (somado do ledger em carregarReservas) — não r.saldoReserva,
        // o campo cacheado que pode ficar desatualizado (achado real 02/11).
        const saldo = (r.saldo || 0).toFixed(2);
        return `
            <label class="lote-linha-pessoa" data-nome-busca="${escapeHtml(r.nome).toLowerCase()}"
                   style="display:flex; align-items:center; gap:10px; padding:9px 6px; border-bottom:1px solid #f1f5f9; cursor:pointer;">
                <input type="checkbox" class="lote-checkbox" value="${r.id}" style="width:18px; height:18px; flex-shrink:0;">
                <span style="flex:1; font-size:14px; color:#1e293b;">${escapeHtml(r.nome)}</span>
                <span class="lote-saldo" style="font-size:12px; color:${r.saldo > 0 ? '#10b981' : r.saldo < 0 ? '#ef4444' : '#94a3b8'};">R$ ${saldo}</span>
            </label>`;
    }).join('');

    modal.innerHTML = `
        <div style="background: white; border-radius: 20px; max-width: 460px; width: 100%; padding: 25px; max-height: 92vh; overflow-y: auto; display: flex; flex-direction: column;">
            <div style="font-size: 32px; text-align: center; margin-bottom: 8px;">📦</div>
            <div style="font-weight: bold; font-size: 18px; text-align: center; margin-bottom: 4px;">LANÇAMENTO EM LOTE DE RESERVA</div>
            <div style="font-size: 12px; color: #64748b; text-align: center; margin-bottom: 18px;">
                Marque quem vai usar o mesmo valor, registre. Pra outro valor, marque outro grupo e registre de novo — o modal continua aberto.
            </div>

            <label style="font-size: 12px; font-weight: 600; color: #475569;">Tipo</label>
            <select id="loteTipo" class="form-control" style="margin-bottom: 12px;">
                <option value="saque" selected>💸 Saque / Uso</option>
                <option value="deposito">💰 Depósito</option>
            </select>

            <div style="display:flex; gap:10px;">
                <div style="flex:1;">
                    <label style="font-size: 12px; font-weight: 600; color: #475569;">Valor (R$) por pessoa</label>
                    <input type="number" id="loteValor" class="form-control" step="0.01" min="0.01" placeholder="0,00" style="margin-bottom: 12px;">
                </div>
                <div style="flex:1;">
                    <label style="font-size: 12px; font-weight: 600; color: #475569;">Data</label>
                    <input type="date" id="loteData" class="form-control" value="${hoje}" style="margin-bottom: 12px;">
                </div>
            </div>

            <label style="font-size: 12px; font-weight: 600; color: #475569;">Descrição (opcional)</label>
            <input type="text" id="loteDescricao" class="form-control" placeholder="Ex: cartão da Mega 2026" style="margin-bottom: 14px;">

            <input type="text" id="loteBusca" class="form-control" placeholder="🔍 Filtrar nomes..." style="margin-bottom: 8px;">

            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom: 6px;">
                <div style="display:flex; gap:8px;">
                    <button id="btnLoteMarcarTodos" type="button" style="font-size:12px; padding:5px 10px; border-radius:8px; border:1px solid #cbd5e1; background:white; color:#475569; cursor:pointer;">Marcar visíveis</button>
                    <button id="btnLoteDesmarcarTodos" type="button" style="font-size:12px; padding:5px 10px; border-radius:8px; border:1px solid #cbd5e1; background:white; color:#475569; cursor:pointer;">Desmarcar todos</button>
                </div>
                <div id="loteContadorSelecao" style="font-size:12px; font-weight:600; color:#8b5cf6;">0 selecionado(s)</div>
            </div>

            <div id="loteListaPessoas" style="border:1px solid #e2e8f0; border-radius:10px; max-height:260px; overflow-y:auto; margin-bottom: 14px;">
                ${linhasPessoas}
            </div>

            <div id="loteResumoSessao" style="font-size:12px; color:#64748b; text-align:center; margin-bottom:10px; display:none;"></div>

            <button id="btnConfirmarLote" type="button" style="width:100%; padding: 14px; background: #8b5cf6; color: white; border: none; border-radius: 12px; font-weight: bold; font-size: 15px; cursor: pointer; margin-bottom: 10px; touch-action: manipulation;">✅ REGISTRAR SELECIONADOS</button>

            <div id="loteRelatorio" style="display:none; margin-bottom:10px;"></div>
            <button id="btnFecharLote" style="width:100%; padding: 10px; background: transparent; color: #64748b; border: none; font-size: 13px; cursor: pointer;">Concluir e fechar</button>
        </div>
    `;

    document.body.appendChild(modal);

    const listaEl = document.getElementById('loteListaPessoas');
    const contadorEl = document.getElementById('loteContadorSelecao');
    const resumoEl = document.getElementById('loteResumoSessao');
    let totalRegistradoSessao = 0;
    // Achado real (08/11): o resumo que fica FIXO na tela só mostrava o
    // total de sucesso — quem falhava só aparecia no toast, que some
    // sozinho em 3s. Num lote com várias pessoas, é fácil não notar e
    // achar que todo mundo foi gravado. Acumula as falhas de TODAS as
    // rodadas desta sessão do modal e mantém visíveis até fechar.
    let falhasAcumuladasSessao = [];

    // v139: saldo conhecido de cada pessoa durante esta janela. Começa com o
    // da tela e é atualizado com o saldo devolvido por cada gravação, para
    // o total "antes" da rodada 2 já contar o que a rodada 1 debitou.
    const saldoConhecido = new Map(reservasCarregadas.map(r => [r.id, r.saldo || 0]));
    const totalReserva = () => [...saldoConhecido.values()].reduce((s, v) => s + v, 0);
    const rodadas = [];
    let loteEmAndamento = false;

    function checkboxesVisiveis() {
        return Array.from(listaEl.querySelectorAll('.lote-linha-pessoa'))
            .filter(linha => linha.style.display !== 'none')
            .map(linha => linha.querySelector('.lote-checkbox'));
    }

    function atualizarContador() {
        const marcados = listaEl.querySelectorAll('.lote-checkbox:checked').length;
        contadorEl.textContent = `${marcados} selecionado(s)`;
    }
    listaEl.addEventListener('change', (e) => {
        if (e.target.classList.contains('lote-checkbox')) atualizarContador();
    });

    document.getElementById('loteBusca').addEventListener('input', (e) => {
        const termo = e.target.value.trim().toLowerCase();
        listaEl.querySelectorAll('.lote-linha-pessoa').forEach(linha => {
            const bate = !termo || linha.dataset.nomeBusca.includes(termo);
            linha.style.display = bate ? '' : 'none';
        });
    });

    document.getElementById('btnLoteMarcarTodos').onclick = () => {
        checkboxesVisiveis().forEach(cb => { cb.checked = true; });
        atualizarContador();
    };
    document.getElementById('btnLoteDesmarcarTodos').onclick = () => {
        listaEl.querySelectorAll('.lote-checkbox').forEach(cb => { cb.checked = false; });
        atualizarContador();
    };

    document.getElementById('btnFecharLote').onclick = () => modal.remove();
    modal.onclick = (e) => { if (e.target === modal) modal.remove(); };

    const executarLote = async () => {
        if (loteEmAndamento) return;
        const tipo = document.getElementById('loteTipo').value;
        const valor = parseFloat(document.getElementById('loteValor').value);
        const data = document.getElementById('loteData').value;
        const descricao = document.getElementById('loteDescricao').value.trim();
        const selecionados = Array.from(listaEl.querySelectorAll('.lote-checkbox:checked'));

        if (!valor || valor <= 0) { showToast('⚠️ Informe um valor válido', 'warning'); return; }
        if (!data) { showToast('⚠️ Informe a data', 'warning'); return; }
        if (selecionados.length === 0) { showToast('⚠️ Marque pelo menos uma pessoa', 'warning'); return; }

        const btnConfirmar = document.getElementById('btnConfirmarLote');
        btnConfirmar.disabled = true;
        loteEmAndamento = true;
        if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
        const totalAntesRodada = totalReserva();
        const linhasRodada = [];

        // Cada pessoa tem sua própria gravação atômica (lançamento +
        // incremento do saldo dela + aviso global) — não dá pra juntar
        // várias pessoas num commit só porque cada incremento é num
        // documento diferente. Roda uma de cada vez (não em paralelo)
        // pra poder reportar exatamente quem deu certo e quem falhou,
        // em vez de um erro genérico "o lote falhou" sem saber quanto
        // já tinha sido gravado de verdade.
        let sucesso = 0;
        const falhas = [];
        for (let i = 0; i < selecionados.length; i++) {
            const cb = selecionados[i];
            btnConfirmar.textContent = `⏳ Gravando ${i + 1}/${selecionados.length}...`;
            const reserva = reservasCarregadas.find(r => r.id === cb.value);
            try {
                const r = await registrarMovimentoNoFirestore({
                    pessoaId: cb.value, pessoaNova: false,
                    nome: reserva ? reserva.nome : '',
                    telefone: reserva ? (reserva.telefone || '') : '',
                    tipo, valor, data, descricao
                });
                sucesso++;
                if (r) {
                    saldoConhecido.set(cb.value, r.saldoNovo);
                    linhasRodada.push({ nome: reserva ? reserva.nome : cb.value, antes: r.saldoAnterior, depois: r.saldoNovo });
                    const span = cb.closest('.lote-linha-pessoa')?.querySelector('.lote-saldo');
                    if (span) {
                        span.textContent = `R$ ${r.saldoNovo.toFixed(2)}`;
                        span.style.color = r.saldoNovo > 0 ? '#10b981' : r.saldoNovo < 0 ? '#ef4444' : '#94a3b8';
                    }
                }
            } catch (error) {
                console.error('Erro ao registrar lote para', cb.value, error);
                falhas.push(reserva ? reserva.nome : cb.value);
            }
        }

        try {
            if (sucesso > 0) {
                rodadas.push({ tipo, valor, sucesso, falhas: [...falhas], totalAntes: totalAntesRodada, totalDepois: totalReserva(), linhas: linhasRodada });
                _renderizarRelatorioLote(document.getElementById('loteRelatorio'), rodadas);
            }
            totalRegistradoSessao += sucesso;
            falhasAcumuladasSessao.push(...falhas);
            resumoEl.style.display = '';
            if (falhasAcumuladasSessao.length === 0) {
                resumoEl.style.color = '';
                resumoEl.textContent = `✅ ${totalRegistradoSessao} movimento(s) registrado(s) nesta sessão`;
                showToast(`✅ ${sucesso} movimento(s) registrado(s) — já valendo no saldo! Continue marcando outro grupo ou feche.`, 'success');
            } else {
                resumoEl.style.color = '#dc2626';
                resumoEl.textContent = `✅ ${totalRegistradoSessao} ok — ⚠️ FALHOU pra: ${falhasAcumuladasSessao.join(', ')} (confira e relance manualmente)`;
                showToast(`⚠️ ${sucesso} ok, ${falhas.length} falharam: ${falhas.join(', ')}`, 'warning');
            }
            if (sucesso > 0) carregarReservas();

            // Limpa pra próxima rodada com outro valor, mas mantém tipo/data
            // (o mais comum é continuar no mesmo dia/tipo, só trocando quem
            // e quanto).
            listaEl.querySelectorAll('.lote-checkbox').forEach(cb => { cb.checked = false; });
            document.getElementById('loteValor').value = '';
            document.getElementById('loteDescricao').value = '';
            atualizarContador();
            document.getElementById('loteValor').focus();
        } catch (error) {
            console.error('Erro ao finalizar lote:', error);
            showToast('❌ Erro ao finalizar o lote', 'error');
        } finally {
            btnConfirmar.disabled = false;
            btnConfirmar.textContent = '✅ REGISTRAR SELECIONADOS';
            loteEmAndamento = false;
        }
    };

    // v139: responde no 1º toque. pointerup dispara antes do teclado do
    // iPhone fechar e mexer na tela; o click fica de reserva (teclado de
    // computador, leitores de tela). loteEmAndamento + intervalo mínimo
    // garantem que um toque nunca vira 2 lançamentos.
    const btnConfirmarLote = document.getElementById('btnConfirmarLote');
    let ultimoDisparoLote = 0;
    const dispararLote = (e) => {
        if (e && e.type === 'pointerup' && e.pointerType === 'mouse') return;
        const agora = Date.now();
        if (agora - ultimoDisparoLote < 800) return;
        ultimoDisparoLote = agora;
        executarLote();
    };
    btnConfirmarLote.addEventListener('pointerup', dispararLote);
    btnConfirmarLote.addEventListener('click', dispararLote);
}

// v139: relatório que fica na janela do lote depois de cada REGISTRAR
// (pedido do usuário: "me informe o saldo anterior da reserva e o saldo
// após os registros"). Saldo de cada pessoa antes/depois vem da própria
// gravação; o total da reserva é a soma dos saldos de todas as pessoas.
function _renderizarRelatorioLote(el, rodadas) {
    if (!el) return;
    const fmt = v => `R$ ${v.toFixed(2)}`;
    const blocos = rodadas.map((rd, i) => {
        const nomeTipo = rd.tipo === 'deposito' ? '💰 Depósito' : '💸 Saque/uso';
        const diff = rd.totalDepois - rd.totalAntes;
        const linhas = rd.linhas.map(l => `<tr><td style="padding:3px 4px;">${escapeHtml(l.nome)}</td>
            <td style="padding:3px 4px; text-align:right; color:#64748b;">${fmt(l.antes)}</td>
            <td style="padding:3px 4px; text-align:right; font-weight:700; color:${l.depois < 0 ? '#dc2626' : '#0f172a'};">${fmt(l.depois)}</td></tr>`).join('');
        return `<div style="border:1px solid #e2e8f0; border-radius:12px; padding:10px 12px; margin-bottom:8px; text-align:left;">
            <div style="font-weight:700; font-size:13px; color:#1e293b;">Rodada ${i + 1} · ${nomeTipo} de ${fmt(rd.valor)} × ${rd.sucesso} = ${fmt(rd.valor * rd.sucesso)}</div>
            <div style="font-size:13px; margin:6px 0; padding:8px; background:#f8fafc; border-radius:8px;">
                💼 Saldo total da reserva: <strong>${fmt(rd.totalAntes)}</strong> → <strong>${fmt(rd.totalDepois)}</strong>
                <span style="color:${diff < 0 ? '#dc2626' : '#16a34a'}; font-weight:700;">(${diff < 0 ? '−' : '+'}${fmt(Math.abs(diff))})</span>
            </div>
            ${rd.falhas.length ? `<div style="font-size:12px; color:#dc2626; font-weight:700; margin-bottom:4px;">⚠️ Não gravou: ${rd.falhas.map(escapeHtml).join(', ')}</div>` : ''}
            <table style="width:100%; border-collapse:collapse; font-size:12px;">
                <tr style="color:#64748b;"><th style="text-align:left; padding:3px 4px;">Pessoa</th><th style="text-align:right; padding:3px 4px;">Antes</th><th style="text-align:right; padding:3px 4px;">Depois</th></tr>
                ${linhas}
            </table>
        </div>`;
    }).reverse();
    el.innerHTML = `<div style="font-weight:700; font-size:13px; color:#475569; margin-bottom:6px; text-align:left;">🧾 Relatório desta janela</div>` + blocos.join('');
    el.style.display = '';
    el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

// completo=true pula o filtro "a partir do último depósito" e manda o
// histórico INTEIRO — pedido do usuário: o extrato sempre vinha cortado
// no último depósito (bom pra conferir o ciclo atual rapidinho), mas sem
// nenhum jeito de pegar o histórico completo quando precisava (ex.:
// reclamação antiga, auditoria). Mantém o filtrado como padrão (já era o
// comportamento esperado, não muda nada pra quem só clica no botão de
// sempre) e acrescenta um segundo botão/opção só pra isso.
async function copiarHistoricoWhatsApp(id, nome, completo = false) {
    try {
        showToast('📋 Gerando mensagem...', 'info');

        const doc = await db.collection('reservas_participantes').doc(id).get();

        if (!doc.exists) {
            showToast('❌ Reserva não encontrada', 'error');
            return;
        }

        const historico = await buscarHistoricoDerivado(id);
        const saldoAtual = historico.length > 0 ? historico[historico.length - 1].saldoNovo : 0;
        autocorrigirSaldoCacheado(doc, saldoAtual, historico.length);

        if (historico.length === 0) {
            showToast('📭 Nenhuma movimentação para copiar', 'warning');
            return;
        }

        const historicoOrdenado = [...historico].reverse();
        let ultimoDepositoIndex = -1;

        if (!completo) {
            for (let i = 0; i < historicoOrdenado.length; i++) {
                if (historicoOrdenado[i].tipo === 'deposito') {
                    ultimoDepositoIndex = i;
                    break;
                }
            }
        }

        let historicoFiltrado;
        if (ultimoDepositoIndex === -1) {
            historicoFiltrado = [...historico];
        } else {
            const historicoApartirDeposito = historicoOrdenado.slice(0, ultimoDepositoIndex + 1);
            historicoFiltrado = historicoApartirDeposito.reverse();
        }

        const linha = '──────────────────';
        const dataAtual = new Date().toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
        const horaAtual = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

        let mensagem = `📊 *EXTRATO DE RESERVAS*\n`;
        mensagem += `👤 *Participante:* ${nome}\n`;
        mensagem += `📅 *Data:* ${dataAtual} às ${horaAtual}\n`;
        if (completo) {
            mensagem += `📌 *Histórico completo*\n`;
        } else if (ultimoDepositoIndex !== -1) {
            mensagem += `📌 *Mostrando movimentações a partir do último depósito*\n`;
        }
        mensagem += `${linha}\n\n`;
        
        let totalDepositos = 0;
        let totalSaques = 0;

        for (const item of historicoFiltrado) {
            if (item.tipo === 'deposito') totalDepositos += item.valor || 0;
            else if (item.tipo === 'saque') totalSaques += item.valor || 0;
        }

        // Quando o filtro corta no último depósito, os totais acima só
        // cobrem essa janela — se já existia saldo (inclusive negativo)
        // ANTES desse depósito, "depósitos - saques - uso" dessa janela
        // nunca vai bater sozinho com o saldo atual. Resgata o saldo que
        // já existia logo antes da janela (saldoNovo do item imediatamente
        // anterior, em ordem cronológica) pra fechar a conta certinho.
        const temJanelaParcial = ultimoDepositoIndex !== -1 && (ultimoDepositoIndex + 1) < historicoOrdenado.length;
        const saldoAnterior = temJanelaParcial ? (historicoOrdenado[ultimoDepositoIndex + 1].saldoNovo || 0) : 0;
        
        mensagem += `📋 *MOVIMENTAÇÕES:*\n\n`;
        
        for (const item of historicoFiltrado) {
            const dataItem = item.data ? new Date(item.data).toLocaleString('pt-BR') : 'Data não disponível';
            const tipoIcon = item.tipo === 'deposito' ? '💰' : (item.tipo === 'saque' ? '💸' : '🎯');
            const tipoNome = item.tipo === 'deposito' ? 'DEPÓSITO' : (item.tipo === 'saque' ? 'SAQUE' : 'USO');
            const valorSinal = item.tipo === 'deposito' ? '+' : '-';
            const valorFormatado = (item.valor || 0).toFixed(2);
            const saldoFormatado = (item.saldoNovo || 0).toFixed(2);
            
            mensagem += `${tipoIcon} *${tipoNome}*\n`;
            mensagem += `   📅 ${dataItem}\n`;
            mensagem += `   💰 ${valorSinal} R$ ${valorFormatado}\n`;
            mensagem += `   💵 Saldo: R$ ${saldoFormatado}\n`;
            if (item.descricao) {
                mensagem += `   📝 ${item.descricao}\n`;
            }
            mensagem += `\n`;
        }
        
        const rotuloResumo = completo ? 'completo' : 'a partir do último depósito';
        mensagem += `${linha}\n`;
        mensagem += `📊 *RESUMO (${rotuloResumo}):*\n`;
        if (temJanelaParcial) {
            mensagem += `   📂 *Saldo anterior: R$ ${saldoAnterior.toFixed(2)}*\n`;
        }
        mensagem += `   💰 Total de depósitos: R$ ${totalDepositos.toFixed(2)}\n`;
        mensagem += `   💸 Total de saques: R$ ${totalSaques.toFixed(2)}\n`;
        mensagem += `   💵 *Saldo atual: R$ ${saldoAtual.toFixed(2)}*\n`;
        mensagem += `   ──────────────────\n`;
        mensagem += `   📊 *${historicoFiltrado.length} movimentações* (${rotuloResumo})\n\n`;
        mensagem += `${linha}\n`;
        mensagem += `🔗 *Bolões Selecionados*\n`;
        mensagem += new URL('./', window.location.href).href;
        
        try {
            await navigator.clipboard.writeText(mensagem);
            showToast('✅ Mensagem copiada! Cole no WhatsApp', 'success');
        } catch (error) {
            console.error('Erro ao copiar:', error);
            prompt('Copie a mensagem abaixo:', mensagem);
            showToast('📋 Mensagem pronta para copiar!', 'info');
        }
        
    } catch (error) {
        console.error('Erro ao gerar mensagem:', error);
        showToast('❌ Erro ao gerar mensagem', 'error');
    }
}

// ============================================
// ESTATÍSTICAS AVANÇADAS DO DASHBOARD
// ============================================

// ============================================
// ESTATÍSTICAS AVANÇADAS DO DASHBOARD
// ============================================
async function carregarEstatisticasDashboard() {
    console.log('📊 Carregando estatísticas avançadas...');
    
    try {
        await _cartoesProntos;
        const todosCartoes = cartoes;

        if (todosCartoes.length === 0) {
            console.log('⚠️ Nenhum cartão encontrado');
            atualizarDashboardEstatisticasVazio();
            return;
        }
        
        // Buscar resultados dos Firestore (já salvos anteriormente)
        const resultados = await buscarResultadosFirestore();
        
        // Calcular estatísticas
        const stats = calcularEstatisticas(todosCartoes, resultados);
        
        // Atualizar dashboard
        atualizarDashboardEstatisticas(stats);
        
    } catch (error) {
        console.error('❌ Erro ao carregar estatísticas:', error);
        _bootFalhou('carregarEstatisticasDashboard');
        atualizarDashboardEstatisticasVazio();
    }
}

// Busca TODOS os resultados já conferidos (não só o mais recente), indexados
// por concurso, para permitir achados históricos (ex.: "melhor resultado de
// todos os tempos" de um bolão, mesmo que tenha sido em concurso antigo).
async function buscarResultadosFirestore() {
    const loterias = ['mega', 'lotofacil', 'quina', 'maismilionaria', 'diadesorte', 'duplasena'];
    const resultados = {};

    for (const loteria of loterias) {
        resultados[loteria] = {};
        try {
            const snapshot = await db.collection('resultados_conferidos')
                .where('loteria', '==', loteria)
                .get();

            snapshot.forEach(doc => {
                const data = doc.data();
                if (data.numeros && data.numeros.length > 0 && data.concurso) {
                    // dataSorteio é a data do sorteio em si (API da Caixa);
                    // dataConferencia é só quando ALGUÉM clicou conferir —
                    // preferimos a do sorteio, que é a que importa pro
                    // ranking "Top Concursos" do dashboard (pedido do
                    // usuário: "coloque a data ao lado do concurso").
                    resultados[loteria][data.concurso] = {
                        numeros: data.numeros,
                        numeros2: data.numeros2 || null,  // só Dupla Sena
                        trevos: data.trevos || null,      // v151: +Milionária (faixa depende do trevo)
                        mesSorte: data.mesSorte || null,  // v151: Dia de Sorte
                        data: data.dataSorteio || data.dataConferencia || null
                    };
                }
            });

            console.log(`✅ ${Object.keys(resultados[loteria]).length} concurso(s) conferido(s) carregado(s) para ${loteria}`);
        } catch (error) {
            console.error(`❌ Erro ao buscar resultados conferidos de ${loteria}:`, error);
        }
    }

    return resultados;
}

function calcularEstatisticas(cartoes, resultados) {
    // 1. Estatísticas por BOLÃO + LOTERIA + CONCURSO (combinação única)
    const boloesPorLoteria = {};

    // 2. Melhor resultado por CONCURSO (para o ranking top-3 por loteria)
    const porConcursoPorLoteria = { mega: {}, lotofacil: {}, quina: {}, maismilionaria: {}, diadesorte: {}, duplasena: {} };
    // Data do sorteio de cada concurso (pedido do usuário: "coloque a
    // data ao lado do concurso" no ranking "Top Concursos" do dashboard).
    const dataPorConcursoPorLoteria = { mega: {}, lotofacil: {}, quina: {}, maismilionaria: {}, diadesorte: {}, duplasena: {} };

    // Cartões por loteria (card "Total de Cartões" do dashboard, linha de
    // baixo) — achado real: atualizarDashboardEstatisticas calculava isso
    // lendo a variável global `cartoes` (declarada lá em cima do arquivo
    // pra seção "Cartões" do admin), não os cartões que ESTA função
    // recebeu como parâmetro — mesmo nome, escopo errado. Resultado:
    // o número de cima (stats.totalCartoes, certo) e o detalhamento por
    // loteria de baixo (lido da global, desatualizada/vazia conforme o
    // que a seção Cartões tinha carregado por último) raramente batiam.
    // Movido pra dentro daqui, que já percorre `cartoes` (o parâmetro
    // certo) por outro motivo — sem precisar de um 2º loop.
    const cartoesPorLoteria = { mega: 0, lotofacil: 0, quina: 0, maismilionaria: 0, diadesorte: 0, duplasena: 0 };

    for (const cartao of cartoes) {
        const tipo = cartao.tipo || 'mega';
        const concurso = cartao.concurso ? parseInt(cartao.concurso) : null;
        if (cartoesPorLoteria[tipo] !== undefined) cartoesPorLoteria[tipo]++;

        // Buscar o resultado específico para este concurso
        let dezenasSorteadas = [];
        let dezenasSorteadas2 = [];  // 2º sorteio (só Dupla Sena)
        if (concurso && resultados[tipo] && resultados[tipo][concurso]) {
            dezenasSorteadas = resultados[tipo][concurso].numeros || [];
            dezenasSorteadas2 = resultados[tipo][concurso].numeros2 || [];
            if (resultados[tipo][concurso].data) {
                dataPorConcursoPorLoteria[tipo][concurso] = resultados[tipo][concurso].data;
            }
        }

        const acertos1 = dezenasSorteadas.length > 0 ?
            cartao.numeros.filter(n => dezenasSorteadas.includes(n)).length : 0;
        const acertos2 = dezenasSorteadas2.length > 0 ?
            cartao.numeros.filter(n => dezenasSorteadas2.includes(n)).length : null;
        const acertos = Math.max(acertos1, acertos2 || 0);

        // Agrupar por BOLÃO + LOTERIA + CONCURSO: cada concurso cadastrado é
        // um bolão à parte, mesmo que reaproveite o mesmo nome de outro
        // concurso (ex.: "Lotofácil 24 Concursos" cadastrado em lote gera
        // 24 bolões distintos, um por concurso, não um único bolão gigante)
        const bolaoNome = cartao.bolao || 'Sem Bolão';
        const chave = `${bolaoNome}|${tipo}|${concurso}`;

        if (!boloesPorLoteria[chave]) {
            boloesPorLoteria[chave] = {
                nome: bolaoNome,
                loteria: tipo,
                concurso: concurso,
                totalAcertos: 0,
                totalCartoes: 0,
                maxAcertos: 0
            };
        }

        boloesPorLoteria[chave].totalAcertos += acertos;
        boloesPorLoteria[chave].totalCartoes++;

        if (acertos > boloesPorLoteria[chave].maxAcertos) {
            boloesPorLoteria[chave].maxAcertos = acertos;
        }

        // v151: o ranking conta só FAIXAS QUE PAGAM (as oficiais da Caixa,
        // mesmas do painel de premiados): Mega a partir da quadra, +Milionária
        // com o trevo exigido, Dia de Sorte com o Mês da Sorte. Antes contava
        // terno/duque da Mega e ignorava os trevos.
        if (concurso !== null && dezenasSorteadas.length > 0 && porConcursoPorLoteria[tipo]) {
            const pc = porConcursoPorLoteria[tipo];
            if (!pc[concurso]) pc[concurso] = {};
            const r = resultados[tipo][concurso];
            const res = { numeros: dezenasSorteadas, numeros2: dezenasSorteadas2, trevos: r.trevos || [], mesSorte: r.mesSorte || null };
            for (const f of _faixasConsolidado(tipo, null)) {
                const q = _qtdFaixaCartao(tipo, cartao, res, f);
                if (q > 0) { const k = _chaveFaixaTop(tipo, f); pc[concurso][k] = (pc[concurso][k] || 0) + q; }
            }
        }

    }

    // Top 3 concursos por loteria (só concursos com resultado conferido e
    // que bateram um nível que realmente conta como prêmio — 1 acerto
    // solto não é uma conquista, é ruído). Pra cada concurso, o "nível"
    // exibido é o MAIOR com prêmio real (> 0), e a quantidade é a soma de
    // prêmios reais nesse nível — não mais contagem de cartões.
    // Pedido do usuário: eram os 3 maiores, depois os 5, agora são os 10
    // — a chave `top3PorLoteria` ficou com nome desatualizado (renomear
    // quebraria os testes e outros call sites sem ganho real, já que é
    // só uma chave interna, não texto visível), mas o conteúdo agora tem
    // até 10 ("isso é muito importante").
    const QTD_TOP_CONCURSOS = 10;
    const top3PorLoteria = { mega: [], lotofacil: [], quina: [], maismilionaria: [], diadesorte: [], duplasena: [] };
    for (const tipo of ['mega', 'lotofacil', 'quina', 'maismilionaria', 'diadesorte', 'duplasena']) {
        // v151: ordem das faixas que pagam, da melhor pra pior
        const ordem = [...new Set(_faixasConsolidado(tipo, null).map(f => _chaveFaixaTop(tipo, f)))];
        top3PorLoteria[tipo] = Object.keys(porConcursoPorLoteria[tipo])
            .map(concurso => {
                const porFaixa = porConcursoPorLoteria[tipo][concurso];
                const pos = ordem.findIndex(k => porFaixa[k] > 0);
                if (pos < 0) return null;  // nada premiado neste concurso
                const k = ordem[pos];
                const item = { concurso, maxAcertos: _acertosDaChaveTop(k), quantidade: porFaixa[k],
                    data: dataPorConcursoPorLoteria[tipo][concurso] || null };
                const rot = _rotuloChaveTop(tipo, k);
                if (rot) item.rotulo = rot;
                // v153: as demais faixas que pagam no mesmo concurso (texto menor)
                const outras = ordem.slice(pos + 1).filter(x => porFaixa[x] > 0)
                    .map(x => ({ quantidade: porFaixa[x], texto: _textoOutraFaixaTop(tipo, x, porFaixa[x]) }));
                if (outras.length) item.outras = outras;
                Object.defineProperty(item, '_pos', { value: pos });
                return item;
            })
            .filter(Boolean)
            // desempate por quantidade de prêmios na faixa: 2 quadras no
            // mesmo concurso é mais notável que 1 quadra em outro
            .sort((a, b) => a._pos - b._pos || b.quantidade - a.quantidade || Number(a.concurso) - Number(b.concurso))
            .slice(0, QTD_TOP_CONCURSOS);
    }

    // 5. Bilhetes jogados por loteria: um cartão com mais números que o
    // mínimo (ex.: 8 na Mega em vez de 6) equivale a vários bilhetes
    // simples. Mesma matemática combinatória do "POTENCIAL DO BOLÃO" do
    // site público, só que somada por loteria em vez de por bolão.
    const minPicks = { mega: 6, lotofacil: 15, quina: 5, maismilionaria: 6, diadesorte: 7, duplasena: 6 };
    const bilhetesPorLoteria = { mega: 0, lotofacil: 0, quina: 0, maismilionaria: 0, diadesorte: 0, duplasena: 0 };
    for (const cartao of cartoes) {
        const tipo = cartao.tipo || 'mega';
        const qtd = (cartao.numeros || []).length;
        if (qtd > 0 && minPicks[tipo] && bilhetesPorLoteria[tipo] !== undefined) {
            bilhetesPorLoteria[tipo] += combinacaoAdmin(qtd, minPicks[tipo]);
        }
    }

    // 6. Total de bolões = total de instâncias (nome+loteria+concurso)
    // distintas encontradas nos cartões. Um mesmo nome de bolão usado em
    // vários concursos (ex.: cadastro em lote) conta um bolão por concurso.
    const totalBoloesDistintos = Object.keys(boloesPorLoteria).length;

    // 7. Maior bolão (mais cartões = maior cobertura/probabilidade de acerto)
    let maiorBolao = { nome: 'Nenhum', totalCartoes: 0, loteria: '', concurso: null };
    for (const chave in boloesPorLoteria) {
        const dados = boloesPorLoteria[chave];
        if (dados.totalCartoes > maiorBolao.totalCartoes) {
            maiorBolao = { nome: dados.nome, totalCartoes: dados.totalCartoes, loteria: dados.loteria, concurso: dados.concurso };
        }
    }

    return {
        top3PorLoteria,
        maiorBolao,
        bilhetesPorLoteria,
        cartoesPorLoteria,
        totalCartoes: cartoes.length,
        totalBoloes: totalBoloesDistintos
    };
}

// Combinação (n escolhe k) - quantos bilhetes simples um cartão de n
// números equivale, para uma loteria que sorteia k números
// Duplicada em script.js como combinacao() (sem build step pra
// compartilhar módulo entre as páginas) — mantenha as duas sincronizadas.
function combinacaoAdmin(n, k) {
    if (k > n) return 0;
    if (k === 0 || k === n) return 1;
    let resultado = 1;
    for (let i = 1; i <= k; i++) {
        resultado *= (n - k + i) / i;
    }
    return Math.round(resultado);
}

// Quantos prêmios reais (apostas simples) um cartão rende em cada faixa
// de acerto — um cartão com mais números que o mínimo da loteria (ex.:
// 8 na Mega em vez de 6) é uma aposta múltipla e pode render VÁRIOS
// prêmios, inclusive em faixas diferentes ao mesmo tempo (4 de 8
// acertos = quadra E terno E duque no mesmo cartão). Cartão do tamanho
// mínimo devolve exatamente 1 prêmio na faixa dos acertos, como sempre.
// Duplicada em script.js como contarPremiosPorFaixa() (sem build step
// pra compartilhar módulo entre as páginas) — mantenha as duas
// sincronizadas.
// v151: chave de faixa do Top. Dupla Sena junta os 2 sorteios na mesma
// faixa (terno do 1º + terno do 2º = 2 ternos); +Milionária fica por faixa
// oficial (o trevo muda a faixa); Dia de Sorte tem o Mês da Sorte.
function _chaveFaixaTop(tipo, f) {
    if (f.mes) return 'mes';
    if (tipo === 'maismilionaria') return 'f' + f.faixa;
    return 'a' + f.acertos;
}
function _acertosDaChaveTop(k) {
    if (k === 'mes') return null;
    if (k[0] === 'a') return Number(k.slice(1));
    const f = _faixasConsolidado('maismilionaria', null).find(x => 'f' + x.faixa === k);
    return f ? f.acertos : null;
}
// v153: linha menor do Top, ex.: "+ 42 de 13 pontos", "+ 2 quinas".
function _textoOutraFaixaTop(tipo, k, q) {
    if (k === 'mes') return `+ ${q} Mês da Sorte`;
    const rot = _rotuloChaveTop(tipo, k);
    if (rot) return `+ ${q} de ${rot}`;
    const a = _acertosDaChaveTop(k);
    if (tipo === 'lotofacil' || tipo === 'diadesorte') return `+ ${q} de ${a} pontos`;
    const nomes = { 6: 'sena', 5: 'quina', 4: 'quadra', 3: 'terno', 2: 'duque' };
    const nome = nomes[a];
    return nome ? `+ ${q} ${nome}${q > 1 ? 's' : ''}` : `+ ${q} de ${a} acertos`;
}

function _rotuloChaveTop(tipo, k) {
    if (k === 'mes') return 'Mês da Sorte';
    if (tipo !== 'maismilionaria') return null;
    const f = _faixasConsolidado('maismilionaria', null).find(x => 'f' + x.faixa === k);
    if (!f) return null;
    const t = f.trevos.length === 1 ? f.trevos[0] : null;
    return `${f.acertos} acertos + ${t === null ? '0 ou 1 trevo' : `${t} trevo${t === 1 ? '' : 's'}`}`;
}

function contarPremiosPorFaixaAdmin(qtdNumeros, acertos, k) {
    const porFaixa = {};
    const jMin = Math.max(0, k - (qtdNumeros - acertos));
    const jMax = Math.min(acertos, k);
    for (let j = jMin; j <= jMax; j++) {
        porFaixa[j] = combinacaoAdmin(acertos, j) * combinacaoAdmin(qtdNumeros - acertos, k - j);
    }
    return porFaixa;
}

// Formata "2 - ternos" / "1 - quadra" / "3 - 13 pontos" pro ranking do
// Dashboard. Pedido do usuário: na Lotofácil, sem separador ficava
// "3 13 pontos" — 2 números seguidos sem nada entre eles (quantidade de
// prêmios "3" colado no nome da faixa "13 pontos", que também começa com
// número) — ambíguo, parecia um erro de digitação. O "-" deixa claro
// onde a quantidade termina e o nome da faixa começa, em qualquer
// loteria (não só a Lotofácil, por consistência).
function formatarTierAcerto(loteria, acertos, quantidade) {
    let nome;
    if (loteria === 'lotofacil' || loteria === 'diadesorte') {
        nome = `${acertos} pontos`;
    } else {
        const nomes = { 6: 'sena', 5: 'quina', 4: 'quadra', 3: 'terno', 2: 'duque' };
        nome = nomes[acertos];
        if (!nome) return `${quantidade} cartão(ões) com ${acertos} acertos`;
        if (quantidade > 1) nome += 's';
    }
    return `${quantidade} - ${nome}`;
}

function atualizarDashboardEstatisticas(stats) {
    console.log('📊 Atualizando dashboard com estatísticas...');
    
    // ============================================
    // 1. TOP 3 CONCURSOS POR LOTERIA
    // ============================================
    // Rodada 90: lista estruturada (.rank-row) em vez de texto corrido
    // com <br> — pedido do usuário ("design muito pobre... dez vezes
    // melhor... padrão apple"). Mesmos dados de antes (stats.top3PorLoteria,
    // formatarTierAcerto), só a marcação HTML mudou.
    const detalhesIdPorLoteria = {
        mega: 'dashboardMelhorMegaDetalhes',
        lotofacil: 'dashboardMelhorLotofacilDetalhes',
        quina: 'dashboardMelhorQuinaDetalhes',
        maismilionaria: 'dashboardMelhorMilionariaDetalhes',
        diadesorte: 'dashboardMelhorDiaDeSorteDetalhes',
        duplasena: 'dashboardMelhorDuplaSenaDetalhes'
    };

    for (const [loteria, detId] of Object.entries(detalhesIdPorLoteria)) {
        const elDet = document.getElementById(detId);
        if (!elDet) continue;

        const top3 = stats.top3PorLoteria?.[loteria] || [];
        if (top3.length === 0) {
            elDet.innerHTML = '<div class="rank-empty">Nenhum concurso premiado ainda</div>';
            continue;
        }

        elDet.innerHTML = top3.map((item, i) => {
            const texto = item.rotulo ? `${item.quantidade} - ${item.rotulo}` : formatarTierAcerto(loteria, item.maxAcertos, item.quantidade);
            const classeBadge = i < 3 ? ` n${i + 1}` : '';
            // Data do sorteio ao lado do concurso (pedido do usuário) — a
            // API da Caixa já manda em "DD/MM/AAAA", então mostra direto,
            // sem reformatar (evita o risco clássico de new Date() ler
            // "DD/MM" como mês/dia invertido). Concurso sem data salva
            // (registros antigos, antes de guardarmos dataSorteio aqui)
            // simplesmente não mostra nada extra.
            const dataLabel = item.data ? ` · ${escapeHtml(String(item.data))}` : '';
            return `
                <div class="rank-row">
                    <span class="rank-badge${classeBadge}">${i + 1}</span>
                    <span class="rank-label">Concurso ${escapeHtml(String(item.concurso))}${dataLabel}</span>
                    <span class="rank-value">${escapeHtml(texto)}</span>
                    ${item.outras ? `<div class="rank-subs">${item.outras.map(o => `<span class="rank-sub">${escapeHtml(o.texto)}</span>`).join('')}</div>` : ''}
                </div>`;
        }).join('');
    }


    // ============================================
    // 3. BILHETES JOGADOS (equivalente em apostas simples)
    // ============================================
    const bp = stats.bilhetesPorLoteria || { mega: 0, lotofacil: 0, quina: 0, maismilionaria: 0, diadesorte: 0, duplasena: 0 };
    const totalBilhetes = bp.mega + bp.lotofacil + bp.quina + (bp.maismilionaria || 0) + (bp.diadesorte || 0) + (bp.duplasena || 0);
    const elBilhetes = document.getElementById('dashboardBilhetes');
    const elBilhetesDet = document.getElementById('dashboardBilhetesDetalhes');
    if (elBilhetes) elBilhetes.textContent = totalBilhetes.toLocaleString('pt-BR');
    if (elBilhetesDet) {
        elBilhetesDet.textContent = `Mega: ${bp.mega.toLocaleString('pt-BR')} · Lotofácil: ${bp.lotofacil.toLocaleString('pt-BR')} · Quina: ${bp.quina.toLocaleString('pt-BR')} · +Milionária: ${(bp.maismilionaria || 0).toLocaleString('pt-BR')} · Dia de Sorte: ${(bp.diadesorte || 0).toLocaleString('pt-BR')} · Dupla Sena: ${(bp.duplasena || 0).toLocaleString('pt-BR')}`;
    }

    // ============================================
    // 3b. MAIOR BOLÃO (mais cartões) — vira o detalhe do card "Total de
    // Bolões" (nome + tamanho num só lugar, em vez de um card à parte)
    // ============================================
    const elMaiorBolaoDet = document.getElementById('dashboardMaiorBolaoDetalhes');
    if (elMaiorBolaoDet) {
        if (stats.maiorBolao?.totalCartoes > 0) {
            const loteriaNome = stats.maiorBolao.loteria === 'mega' ? 'MEGA' : stats.maiorBolao.loteria === 'lotofacil' ? 'LOTOFÁCIL'
                : stats.maiorBolao.loteria === 'maismilionaria' ? '+MILIONÁRIA'
                : stats.maiorBolao.loteria === 'diadesorte' ? 'DIA DE SORTE'
                : stats.maiorBolao.loteria === 'duplasena' ? 'DUPLA SENA' : 'QUINA';
            elMaiorBolaoDet.textContent = `Maior: ${stats.maiorBolao.nome} — ${stats.maiorBolao.totalCartoes} cartões · Concurso ${stats.maiorBolao.concurso} (${loteriaNome})`;
            elMaiorBolaoDet.style.color = '#7c3aed';
        } else {
            elMaiorBolaoDet.textContent = 'Nenhum bolão cadastrado';
            elMaiorBolaoDet.style.color = '#9ca3af';
        }
    }

    // ============================================
    // 4. TOTAIS GERAIS
    // ============================================
    const totalCartoesEl = document.getElementById('dashboardTotalCartoes');
    if (totalCartoesEl) totalCartoesEl.textContent = stats.totalCartoes;
    
    const totalBoloesEl = document.getElementById('dashboardTotalBoloes');
    if (totalBoloesEl) totalBoloesEl.textContent = stats.totalBoloes;

    // Detalhamento por loteria — vira a linha de baixo do card "Total de
    // Cartões" (o total geral já é o próprio dashboardTotalCartoes acima,
    // sem repetir o mesmo número num card à parte). Achado real: isto
    // lia a variável global `cartoes` (da seção "Cartões" do admin, outro
    // escopo) em vez de stats.cartoesPorLoteria (calculado a partir dos
    // MESMOS cartões que renderam o número de cima) — os dois números
    // raramente batiam.
    const cp = stats.cartoesPorLoteria || { mega: 0, lotofacil: 0, quina: 0, maismilionaria: 0, diadesorte: 0, duplasena: 0 };

    const cartoesLoteriaDetEl = document.getElementById('dashboardCartoesLoteriaDetalhes');
    if (cartoesLoteriaDetEl) {
        cartoesLoteriaDetEl.textContent = `Mega: ${cp.mega} · Lotofácil: ${cp.lotofacil} · Quina: ${cp.quina} · +Milionária: ${cp.maismilionaria} · Dia de Sorte: ${cp.diadesorte || 0} · Dupla Sena: ${cp.duplasena || 0}`;
    }

    // ============================================
    // 5. ATUALIZAR TIMESTAMP
    // ============================================
    const ultimaAtualizacao = document.getElementById('ultimaAtualizacao');
    if (ultimaAtualizacao) {
        ultimaAtualizacao.textContent = new Date().toLocaleString('pt-BR');
    }
    
    console.log('✅ Dashboard atualizado!');
}

function atualizarDashboardEstatisticasVazio() {
    const valores = {
        'dashboardMelhorMegaDetalhes': 'Nenhum resultado conferido ainda',
        'dashboardMelhorLotofacilDetalhes': 'Nenhum resultado conferido ainda',
        'dashboardMelhorQuinaDetalhes': 'Nenhum resultado conferido ainda',
        'dashboardMelhorMilionariaDetalhes': 'Nenhum resultado conferido ainda',
        'dashboardMelhorDiaDeSorteDetalhes': 'Nenhum resultado conferido ainda',
        'dashboardMelhorDuplaSenaDetalhes': 'Nenhum resultado conferido ainda',
        'dashboardMaiorBolaoDetalhes': 'Nenhum bolão cadastrado',
        'dashboardBilhetes': '0',
        'dashboardBilhetesDetalhes': 'Mega: 0 · Lotofácil: 0 · Quina: 0 · +Milionária: 0 · Dia de Sorte: 0 · Dupla Sena: 0',
        'dashboardCartoesLoteriaDetalhes': 'Mega: 0 · Lotofácil: 0 · Quina: 0 · +Milionária: 0 · Dia de Sorte: 0 · Dupla Sena: 0',
        'dashboardTotalCartoes': '0',
        'dashboardTotalBoloes': '0'
    };

    for (const id in valores) {
        const el = document.getElementById(id);
        if (el) el.textContent = valores[id];
    }
}

// ============================================
// OTIMIZADOR DE COTAS (só visualização)
// ============================================
// Lê a coleção otimizador_cotas_geracoes, sincronizada pelo app desktop
// (D:\PROJETOS\OTIMIZADOR_COTAS, ver _sincronizar_geracao_nuvem). Este
// módulo NUNCA decide o que é "melhor resultado" nem recalcula nada --
// só ordena/filtra/exibe os campos já prontos que vieram de lá
// (chave_ranking, melhor_faixa_texto, resumo_resultado_texto). Gerar
// jogos novos continua existindo só no app desktop, de propósito (ver
// comentário no HTML da seção) -- mantém 1 motor de otimização só, sem
// risco de uma 2ª implementação em JS divergir da versão Python.
function carregarOtimizadorCotas() {
    const container = document.getElementById('listaOtimizadorCotas');
    // (data) : passou de leitura única (.get()) pra um listener ao vivo
    // (.onSnapshot()) -- pedido do usuário: uma geração salva no app
    // desktop deve aparecer aqui IMEDIATAMENTE, sem precisar recarregar a
    // página nem clicar em "Atualizar" (antes só carregava 1 vez, no
    // login do admin). Desinscreve qualquer listener anterior antes de
    // criar outro -- essa função também é o handler do botão "Atualizar",
    // que senão acumularia um listener novo a cada clique.
    if (_otimizadorCotasUnsub) {
        _otimizadorCotasUnsub();
        _otimizadorCotasUnsub = null;
    }
    _otimizadorCotasUnsub = db.collection('otimizador_cotas_geracoes').onSnapshot(snapshot => {
        otimizadorGeracoes = [];
        snapshot.forEach(doc => {
            otimizadorGeracoes.push({ id: doc.id, ...doc.data() });
        });
        exibirOtimizadorCotas();
    }, error => {
        console.error('Erro ao sincronizar gerações do Otimizador de Cotas:', error);
        if (container) container.innerHTML = '<div class="empty-state">❌ Erro ao carregar -- veja o console</div>';
    });
}

// (data) : usado só pelo "melhor resultado" dentro de cada card (cor/
// headline) -- a ORDEM da lista em si não usa mais isso, ver
// compararPorDataDesc abaixo (pedido do usuário: mais recentes primeiro).
function temMelhorResultado(g) {
    return g.chave_ranking && g.chave_ranking[0] === 1;
}

// (data) : ordena pela data de geração, mais recente primeiro. `g.id` é o
// próprio ID do documento, que o app desktop grava como timestamp
// ordenável (YYYYMMDDHHMMSSffffff, ver salvar_geracao) -- comparação de
// string já basta, sem precisar parsear `data_legivel` (formato dd/mm/aaaa
// não ordena certo como string).
function compararPorDataDesc(a, b) {
    return (b.id || '').localeCompare(a.id || '');
}

function exibirOtimizadorCotas() {
    const container = document.getElementById('listaOtimizadorCotas');
    if (!container) return;

    const filtradas = otimizadorGeracoes.filter(g =>
        otimizadorFiltroLoteria === 'Todas' || g.loteria === otimizadorFiltroLoteria);

    if (filtradas.length === 0) {
        container.innerHTML = '<div class="empty-state">📭 Nenhuma geração sincronizada ainda -- salve uma geração no app desktop.</div>';
        return;
    }

    const ordenadas = [...filtradas].sort(compararPorDataDesc);

    // (data) : '+Milionária' usa a mesma cor (magenta) do app desktop
    // (ver self.cores['milionaria'] em otimizador_cotas.py), pra manter
    // a mesma identidade visual entre os dois.
    const CORES_LOTERIA = { 'Mega-Sena': '#0071e3', 'Lotofácil': '#1b6b2e', 'Quina': '#5856d6', '+Milionária': '#a3157a', 'Dia de Sorte': '#704214', 'Dupla Sena': '#a61324' };

    let html = '';
    ordenadas.forEach(g => {
        const cor = CORES_LOTERIA[g.loteria] || '#0071e3';
        const temAlgo = temMelhorResultado(g);
        const headline = temAlgo
            ? `🏆 ${escapeHtml(g.melhor_faixa_texto || '')}`
            : (g.resultado_conferido ? '✅ Conferido, sem prêmio' : '— Sem resultado ainda');
        // (data) : "🥇"/"#N" era posição de RANKING (melhor resultado
        // primeiro) -- sem sentido agora que a lista ordena por data; um
        // "🥇" no 1º card só porque é o mais recente seria enganoso (pode
        // nem ter resultado ainda). Removido, sem substituto -- a data já
        // aparece no próprio card.
        const orcamentosTexto = g.orcamentos
            ? Object.entries(g.orcamentos).map(([k, v]) => `${k === 'qualquer_premio' ? '🎲' : '⚖️'} R$ ${Number(v).toFixed(2)}`).join('  ')
            : '';

        html += `
            <div class="reserva-card" style="background: #f8fafc; border-radius: 12px; padding: 14px; border: 1px solid #e2e8f0; border-left: 3px solid ${cor}; margin-bottom: 12px;">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; flex-wrap:wrap;">
                    <div>
                        <div style="font-size:12px; color:#64748b; font-weight:600;">${escapeHtml(g.loteria || 'Mega-Sena')} · ${escapeHtml(g.data_legivel || '')}</div>
                        <div style="font-weight:800; font-size:16px; color:${temAlgo ? '#9a7300' : '#64748b'}; margin-top:2px;">${headline}</div>
                        ${g.resumo_resultado_texto ? `<div style="font-size:12.5px; color:#64748b; margin-top:2px;">${escapeHtml(g.resumo_resultado_texto)}</div>` : ''}
                    </div>
                    <div style="font-size:12.5px; color:#64748b; text-align:right;">${escapeHtml(orcamentosTexto)}</div>
                </div>
                <button class="btn-ver-itens-otimizador" data-id="${g.id}" style="background:#0071e3; color:white; border:none; padding:7px 14px; border-radius:8px; cursor:pointer; font-size:12.5px; margin-top:10px;">
                    📋 Ver cotas sugeridas
                </button>
                <div id="itens-otimizador-${g.id}" style="display:none; margin-top:10px; background:white; border-radius:8px; padding:12px; font-size:13px; max-height:260px; overflow-y:auto; border:1px solid #e2e8f0;"></div>
            </div>
        `;
    });
    container.innerHTML = html;

    document.querySelectorAll('.btn-ver-itens-otimizador').forEach(btn => {
        btn.addEventListener('click', () => alternarItensOtimizador(btn.dataset.id, btn));
    });
}

function alternarItensOtimizador(id, btn) {
    const div = document.getElementById(`itens-otimizador-${id}`);
    if (!div) return;
    if (div.style.display === 'block') {
        div.style.display = 'none';
        btn.textContent = '📋 Ver cotas sugeridas';
        return;
    }
    const geracao = otimizadorGeracoes.find(g => g.id === id);
    const opcoes = (geracao && geracao.opcoes) || {};
    const rotulos = { qualquer_premio: '🎲 Qualquer Prêmio', equilibrada: '⚖️ Equilibrada' };
    let html = '';
    for (const chave of ['qualquer_premio', 'equilibrada']) {
        const itens = opcoes[chave];
        if (!itens || itens.length === 0) continue;
        html += `<div style="font-weight:700; margin-bottom:6px;">${rotulos[chave]}</div>`;
        itens.forEach(item => {
            // (data) : "+ N trevos" quando o item tem essa chave -- só a
            // +Milionária grava 'trevos' (ver _extrair_itens_cotas no app
            // desktop); aditivo, não muda nada pras outras 3 loterias.
            const trevosTxt = item.trevos != null ? ` + ${item.trevos} trevos` : '';
            // v143: +Milionária concentrada (Radar de Cotas v116) -- qtd =
            // nº de bolões DIFERENTES, 1 cota em cada; texto na ordem do
            // site da lotérica (apostas · dezenas · trevos).
            const desc = item.boloes_diferentes
                ? `${item.qtd} ${item.qtd === 1 ? 'bolão' : 'bolões diferentes'} (1 cota em cada) · ${item.cartoes} apostas · ${item.numeros} dezenas · ${item.trevos} trevos · de ${item.cotas} cotas · ≈ R$ ${Number(item.preco).toFixed(2)}/cota`
                : item.cotas != null
                ? `${item.qtd}x ${item.numeros} números${trevosTxt} · ${item.cartoes} cartões · ${item.cotas} cotas · R$ ${Number(item.preco).toFixed(2)}/cota`
                : `${item.qtd}x aposta de ${item.numeros} números${trevosTxt} · R$ ${Number(item.preco).toFixed(2)}/aposta`;
            const marcado = item.marcado ? '✅' : '⬜';
            html += `<div style="padding:4px 0; border-bottom:1px solid #f1f5f9;">${marcado} ${escapeHtml(desc)}</div>`;
        });
    }
    div.innerHTML = html || '<div style="color:#94a3b8;">Nenhuma cota nessa geração.</div>';
    div.style.display = 'block';
    btn.textContent = '📋 Esconder cotas sugeridas';
}

// ============================================
// INICIALIZAÇÃO (DOMContentLoaded)
// ============================================
document.addEventListener('DOMContentLoaded', () => {
    console.log('📄 Admin inicializado');
    atualizarBootProgress(); // mostra "0%" já na primeira pintura da página
    verificarAutenticacao();

    const btnEntrarSenha = document.getElementById('btnEntrarSenha');
    const senhaAdminInput = document.getElementById('senhaAdmin');
    const btnSair = document.getElementById('btnSair');
    const btnExcluirSelecionados = document.getElementById('btnExcluirSelecionados');
    const btnAlterarTipo = document.getElementById('btnAlterarTipo');
    const btnSalvarPix = document.getElementById('btnSalvarPix');
    const btnSalvarSelecao = document.getElementById('btnSalvarSelecao');
    const btnExportar = document.getElementById('btnExportarExcel');
    const filtroConcurso = document.getElementById('filtroConcursoLista');
    const filtroBolao = document.getElementById('filtroBolaoLista');
    const ordenarPor = document.getElementById('ordenarPorLista');
    const buscaCartoes = document.getElementById('buscaCartoesLista');
    if (buscaCartoes) {
        let tBusca = null;
        buscaCartoes.addEventListener('input', () => { clearTimeout(tBusca); tBusca = setTimeout(exibirCartoesAdmin, 200); });
    }
    const btnLimparBusca = document.getElementById('btnLimparBuscaCartoes');
    if (btnLimparBusca) btnLimparBusca.addEventListener('click', () => { if (buscaCartoes) { buscaCartoes.value = ''; buscaCartoes.focus(); } exibirCartoesAdmin(); });
    const btnAtualizarReservas = document.getElementById('btnAtualizarReservas');
    
    const adminBtnMega = document.getElementById('adminBtnMega');
    const adminBtnLotofacil = document.getElementById('adminBtnLotofacil');
    const adminBtnQuina = document.getElementById('adminBtnQuina');
    const btnVerificarDuplicados = document.getElementById('btnVerificarDuplicados');
    
    if (btnVerificarDuplicados) {
        btnVerificarDuplicados.addEventListener('click', verificarDuplicados);
    }

    const pdfImportInput = document.getElementById('pdfImportInput');
    if (pdfImportInput) {
        pdfImportInput.addEventListener('change', (e) => processarPdfsImportacao(e.target.files));
    }

    if (btnEntrarSenha) btnEntrarSenha.onclick = entrarComSenha;
    if (senhaAdminInput) senhaAdminInput.onkeypress = (e) => { if (e.key === 'Enter') entrarComSenha(); };
    if (btnSair) btnSair.onclick = sair;

    const linkEsqueciSenha = document.getElementById('linkEsqueciSenha');
    if (linkEsqueciSenha) linkEsqueciSenha.addEventListener('click', (e) => { e.preventDefault(); enviarResetSenha(); });
    const btnAbrirAlterarSenha = document.getElementById('btnAbrirAlterarSenha');
    if (btnAbrirAlterarSenha) btnAbrirAlterarSenha.onclick = abrirModalAlterarSenha;
    const btnConfirmarAlterarSenha = document.getElementById('btnConfirmarAlterarSenha');
    if (btnConfirmarAlterarSenha) btnConfirmarAlterarSenha.onclick = confirmarAlterarSenha;
    const btnCancelarAlterarSenha = document.getElementById('btnCancelarAlterarSenha');
    if (btnCancelarAlterarSenha) btnCancelarAlterarSenha.onclick = fecharModalAlterarSenha;
    const btnCopiarListaWhatsApp = document.getElementById('btnCopiarListaWhatsApp');
    if (btnCopiarListaWhatsApp) btnCopiarListaWhatsApp.onclick = copiarListaParticipantesWhatsApp;
    if (adminBtnMega) adminBtnMega.onclick = () => setLoteriaAdmin('mega');
    if (adminBtnLotofacil) adminBtnLotofacil.onclick = () => setLoteriaAdmin('lotofacil');
    if (adminBtnQuina) adminBtnQuina.onclick = () => setLoteriaAdmin('quina');
    const adminBtnMilionaria = document.getElementById('adminBtnMilionaria');
    if (adminBtnMilionaria) adminBtnMilionaria.onclick = () => setLoteriaAdmin('maismilionaria');
    const cartoesBtnMega = document.getElementById('cartoesBtnMega');
    const cartoesBtnLotofacil = document.getElementById('cartoesBtnLotofacil');
    const cartoesBtnQuina = document.getElementById('cartoesBtnQuina');
    const cartoesBtnMilionaria = document.getElementById('cartoesBtnMilionaria');
    if (cartoesBtnMega) cartoesBtnMega.onclick = () => setLoteriaAdmin('mega');
    if (cartoesBtnLotofacil) cartoesBtnLotofacil.onclick = () => setLoteriaAdmin('lotofacil');
    if (cartoesBtnQuina) cartoesBtnQuina.onclick = () => setLoteriaAdmin('quina');
    if (cartoesBtnMilionaria) cartoesBtnMilionaria.onclick = () => setLoteriaAdmin('maismilionaria');
    const cartoesBtnDiaDeSorte = document.getElementById('cartoesBtnDiaDeSorte');
    if (cartoesBtnDiaDeSorte) cartoesBtnDiaDeSorte.onclick = () => setLoteriaAdmin('diadesorte');
    const adminBtnDiaDeSorte = document.getElementById('adminBtnDiaDeSorte');
    if (adminBtnDiaDeSorte) adminBtnDiaDeSorte.onclick = () => setLoteriaAdmin('diadesorte');
    const cartoesBtnDuplaSena = document.getElementById('cartoesBtnDuplaSena');
    if (cartoesBtnDuplaSena) cartoesBtnDuplaSena.onclick = () => setLoteriaAdmin('duplasena');
    const adminBtnDuplaSena = document.getElementById('adminBtnDuplaSena');
    if (adminBtnDuplaSena) adminBtnDuplaSena.onclick = () => setLoteriaAdmin('duplasena');
    const confBtnMega = document.getElementById('confBtnMega');
    const confBtnLotofacil = document.getElementById('confBtnLotofacil');
    const confBtnQuina = document.getElementById('confBtnQuina');
    const confBtnMilionaria = document.getElementById('confBtnMilionaria');
    if (confBtnMega) confBtnMega.onclick = () => setLoteriaConferencia('mega');
    if (confBtnLotofacil) confBtnLotofacil.onclick = () => setLoteriaConferencia('lotofacil');
    if (confBtnQuina) confBtnQuina.onclick = () => setLoteriaConferencia('quina');
    if (confBtnMilionaria) confBtnMilionaria.onclick = () => setLoteriaConferencia('maismilionaria');
    const confBtnDiaDeSorte = document.getElementById('confBtnDiaDeSorte');
    if (confBtnDiaDeSorte) confBtnDiaDeSorte.onclick = () => setLoteriaConferencia('diadesorte');
    const confBtnDuplaSena = document.getElementById('confBtnDuplaSena');
    if (confBtnDuplaSena) confBtnDuplaSena.onclick = () => setLoteriaConferencia('duplasena');
    // v122: conferência consolidada
    document.querySelectorAll('.conf-visao-btn').forEach(b => b.onclick = () => mostrarVisaoConferencia(b.dataset.visao));
    const consSel = document.getElementById('consConcurso');
    if (consSel) consSel.onchange = () => _consRenderizar();
    const btnConsPend = document.getElementById('btnConsConferirPendentes');
    if (btnConsPend) btnConsPend.onclick = () => _consConferirPendentes();
    const btnConsAtual = document.getElementById('btnConsAtualizar');
    if (btnConsAtual) btnConsAtual.onclick = () => abrirConsolidado(true);
    document.querySelectorAll('.subsecao-btn').forEach(btn => {
        btn.onclick = () => mostrarSubsecao(btn.dataset.grupo, btn.dataset.sub);
    });
    const btnRecarregarLista = document.getElementById('btnRecarregarLista');
    if (btnRecarregarLista) btnRecarregarLista.onclick = carregarDadosAdmin;
    if (btnExcluirSelecionados) btnExcluirSelecionados.onclick = excluirSelecionados;
    if (btnAlterarTipo) btnAlterarTipo.onclick = abrirModalAlterarTipo;
    const btnAlterarBolao = document.getElementById('btnAlterarBolao');
    if (btnAlterarBolao) btnAlterarBolao.onclick = () => abrirModalAlterarBolao();
    ligarListaCartoesV147();
    ['pdfImportConcurso', 'pdfImportBolao'].forEach(id => document.getElementById(id)?.addEventListener('input', () => atualizarPassosImport()));
    atualizarPassosImport();
    if (btnSalvarPix) btnSalvarPix.onclick = salvarPixConfig;
    const btnSalvarLimiteAlerta = document.getElementById('btnSalvarLimiteAlerta');
    if (btnSalvarLimiteAlerta) btnSalvarLimiteAlerta.onclick = salvarLimiteAlertaSaldoBaixo;
    if (btnSalvarSelecao) btnSalvarSelecao.addEventListener('click', salvarConfigBoloes);
    if (btnExportar) btnExportar.onclick = exportarCartoes;
    const limparResultadoDuplicados = () => {
        const d = document.getElementById('duplicadosResultado');
        if (d) { d.innerHTML = ''; d.style.display = 'none'; }
    };
    if (filtroConcurso) filtroConcurso.onchange = () => { carregarBoloesFiltro(); exibirCartoesAdmin(); limparResultadoDuplicados(); };
    if (filtroBolao) filtroBolao.onchange = () => { exibirCartoesAdmin(); limparResultadoDuplicados(); };
    if (ordenarPor) ordenarPor.onchange = exibirCartoesAdmin;

    if (btnAtualizarReservas) btnAtualizarReservas.onclick = () => carregarReservas();

    const btnVerificarSaldos = document.getElementById('btnVerificarSaldos');
    if (btnVerificarSaldos) btnVerificarSaldos.onclick = () => verificarEcorrigirSaldos();

    const btnAtualizarOtimizador = document.getElementById('btnAtualizarOtimizador');
    if (btnAtualizarOtimizador) btnAtualizarOtimizador.onclick = () => carregarOtimizadorCotas();
    document.querySelectorAll('#filtroOtimizadorLoteria .otm-filtro').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('#filtroOtimizadorLoteria .otm-filtro').forEach(b => b.classList.remove('ativo'));
            btn.classList.add('ativo');
            otimizadorFiltroLoteria = btn.dataset.loteria;
            exibirOtimizadorCotas();
        });
    });
    const btnRegistrarMovimentoReserva = document.getElementById('btnRegistrarMovimentoReserva');
    if (btnRegistrarMovimentoReserva) btnRegistrarMovimentoReserva.onclick = abrirModalRegistrarMovimento;
    const btnLancamentoLoteReserva = document.getElementById('btnLancamentoLoteReserva');
    if (btnLancamentoLoteReserva) btnLancamentoLoteReserva.onclick = abrirModalLancamentoLote;

    const premBolaoSelect = document.getElementById('premBolaoSelect');
    if (premBolaoSelect) premBolaoSelect.onchange = atualizarCamposPremiacaoPorBolao;
    const btnRegistrarPremiacao = document.getElementById('btnRegistrarPremiacao');
    if (btnRegistrarPremiacao) btnRegistrarPremiacao.onclick = registrarPremiacao;

    setTimeout(() => {
        // v135: as leituras das abas saíram daqui e rodam em
        // iniciarCarregamentoAdmin(), depois do login, com a tela de
        // carregamento esperando cada uma.
        exibirCartoesAdmin();
    }, 300);
    
    inicializarGradeNumeros();
    
    function atualizarVisibilidadeLote() {
        const cardLote = document.getElementById('cardLote');
        if (cardLote) {
            if (loteriaAdmin === 'lotofacil') {
                cardLote.style.display = 'block';
                cardLote.style.opacity = '1';
            } else {
                cardLote.style.display = 'none';
                cardLote.style.opacity = '0.5';
            }
        }
    }
    
    setTimeout(atualizarVisibilidadeLote, 200);
    
    if (adminBtnMega) adminBtnMega.addEventListener('click', () => {
        setTimeout(atualizarVisibilidadeLote, 200);
    });
    if (adminBtnLotofacil) adminBtnLotofacil.addEventListener('click', () => {
        setTimeout(atualizarVisibilidadeLote, 200);
    });
    if (adminBtnQuina) adminBtnQuina.addEventListener('click', () => {
        setTimeout(atualizarVisibilidadeLote, 200);
    });
    if (adminBtnMilionaria) adminBtnMilionaria.addEventListener('click', () => {
        setTimeout(atualizarVisibilidadeLote, 200);
    });
    const adminBtnDiaDeSorteLote = document.getElementById('adminBtnDiaDeSorte');
    if (adminBtnDiaDeSorteLote) adminBtnDiaDeSorteLote.addEventListener('click', () => {
        setTimeout(atualizarVisibilidadeLote, 200);
    });
    const adminBtnDuplaSenaLote = document.getElementById('adminBtnDuplaSena');
    if (adminBtnDuplaSenaLote) adminBtnDuplaSenaLote.addEventListener('click', () => {
        setTimeout(atualizarVisibilidadeLote, 200);
    });

    const qtdCartoes = document.getElementById('qtdCartoes');
    if (qtdCartoes) {
        qtdCartoes.addEventListener('change', () => {
            const total = parseInt(qtdCartoes.value) || 1;
            while (cartoesLote.length < total) {
                cartoesLote.push([]);
            }
            while (cartoesLote.length > total) {
                cartoesLote.pop();
            }
            if (cartaoAtualIndex >= total) cartaoAtualIndex = total - 1;
            navegarCartao(0);
        });
    }

    
    const qtdConcursos = document.getElementById('qtdConcursos');
    if (qtdConcursos) qtdConcursos.addEventListener('change', atualizarResumo);
    const concursoInicial = document.getElementById('concursoInicial');
    if (concursoInicial) concursoInicial.addEventListener('change', atualizarResumo);
    
    const btnCartaoAnterior = document.getElementById('btnCartaoAnterior');
    if (btnCartaoAnterior) btnCartaoAnterior.addEventListener('click', () => navegarCartao(-1));
    const btnCartaoProximo = document.getElementById('btnCartaoProximo');
    if (btnCartaoProximo) btnCartaoProximo.addEventListener('click', () => navegarCartao(1));
    
    const btnDuplicarCartao = document.getElementById('btnDuplicarCartao');
    if (btnDuplicarCartao) btnDuplicarCartao.addEventListener('click', duplicarCartaoLote);
    const btnLimparCartao = document.getElementById('btnLimparCartao');
    if (btnLimparCartao) btnLimparCartao.addEventListener('click', limparCartaoLote);
    const btnGerarLote = document.getElementById('btnGerarLote');
    if (btnGerarLote) btnGerarLote.addEventListener('click', gerarLote);
    const btnLimparLote = document.getElementById('btnLimparLote');
    if (btnLimparLote) btnLimparLote.addEventListener('click', limparLote);
    document.getElementById('btnPreencherLoteTexto')?.addEventListener('click', preencherCartaoLotePorTexto);
    document.getElementById('numerosTextoLote')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); preencherCartaoLotePorTexto(); }
    });
    document.getElementById('btnPreencherLoteMassa')?.addEventListener('click', preencherLotePorTextoEmMassa);
    const btnAdicionarIndividual = document.getElementById('btnAdicionarIndividual');
    if (btnAdicionarIndividual) btnAdicionarIndividual.addEventListener('click', adicionarCartaoIndividual);
    
    navegarCartao(0);
    
    const toggleModo = document.getElementById('toggleModoSelecao');
    const modoDigitacao = document.getElementById('modoDigitacao');
    const modoSelecao = document.getElementById('modoSelecao');
    const statusModo = document.getElementById('statusModoSelecao');
    
    if (toggleModo) {
        toggleModo.addEventListener('change', function() {
            modoSelecaoAtivo = this.checked;
            if (this.checked) {
                modoDigitacao.style.display = 'none';
                modoSelecao.style.display = 'block';
                statusModo.textContent = '(Seleção ativa)';
                statusModo.style.color = '#10b981';
                inicializarGradeSelecaoIndividual();
                const concurso = document.getElementById('concursoIndividual').value;
                const bolao = document.getElementById('bolaoIndividual').value;
                const tipo = document.getElementById('tipoCartaoIndividual').value;
                if (concurso) document.getElementById('concursoIndividualSelecao').value = concurso;
                if (bolao) document.getElementById('bolaoIndividualSelecao').value = bolao;
                document.getElementById('tipoCartaoIndividualSelecao').value = tipo;
            } else {
                modoDigitacao.style.display = 'block';
                modoSelecao.style.display = 'none';
                statusModo.textContent = '(Digitação manual)';
                statusModo.style.color = '#64748b';
                const concurso = document.getElementById('concursoIndividualSelecao').value;
                const bolao = document.getElementById('bolaoIndividualSelecao').value;
                const tipo = document.getElementById('tipoCartaoIndividualSelecao').value;
                if (concurso) document.getElementById('concursoIndividual').value = concurso;
                if (bolao) document.getElementById('bolaoIndividual').value = bolao;
                document.getElementById('tipoCartaoIndividual').value = tipo;
                numerosSelecionados = [];
                atualizarGradeSelecaoVisual();
                atualizarContadorSelecao();
                atualizarPreviaSelecao();
            }
        });
    }
    
    document.getElementById('btnSelecaoAnterior')?.addEventListener('click', () => navegarSelecao(-1));
    document.getElementById('btnSelecaoProximo')?.addEventListener('click', () => navegarSelecao(1));
    document.getElementById('btnAdicionarSelecao')?.addEventListener('click', adicionarCartaoSelecaoAtual);
    document.getElementById('btnPreencherSelecaoTexto')?.addEventListener('click', preencherSelecaoPorTexto);
    document.getElementById('btnPreencherTrevosTexto')?.addEventListener('click', preencherTrevosPorTexto);
    document.getElementById('numerosTextoSelecao')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); preencherSelecaoPorTexto(); }
    });
    
    document.getElementById('btnLimparSelecao')?.addEventListener('click', function() {
        // Fechar o diálogo (Esc/X) o navegador trata como "Cancelar" — por
        // isso a ação destrutiva ("limpar todos") só roda com OK explícito;
        // Cancelar/Esc cai no caminho seguro (limpar só a seleção atual).
        if (todosCartoesSelecao.length > 0) {
            if (confirm('Limpar TODOS os cartões da seleção (não só o atual)?\n\n"OK" = limpar todos\n"Cancelar" = limpar só a seleção atual')) {
                limparTodosCartoesSelecao();
                return;
            }
        }
        numerosSelecionados = [];
        atualizarGradeSelecaoVisual();
        atualizarContadorSelecao();
        atualizarPreviaSelecao();
        showToast('🧹 Seleção limpa!', 'info');
    });
    
    inicializarGradeSelecaoIndividual();
    atualizarTotalCartoesSelecao();
    // Achado real investigando o pedido do usuário sobre lentidão no
    // carregamento: carregarEstatisticasDashboard() (busca TODOS os
    // cartões + resultados conferidos — uma das chamadas mais pesadas do
    // boot) estava agendada 2x, aqui com 1000ms e de novo mais acima com
    // 1500ms (ver _bootTrack(carregarEstatisticasDashboard)) — duplicação
    // sem motivo, dobrando o custo dessa busca em TODO carregamento da
    // página. Removida a cópia daqui; a de 1500ms (já contabilizada no
    // contador de progresso) é a única que roda agora.
});

// ============================================
// INSCRIÇÕES E PARCELAS PELO SITE (v106)
// Pedido do usuário: inscrever alguém ou receber parcela quando está na
// rua, sem o desktop. O site NÃO mexe na lista de participantes
// publicada (o desktop a reescreve inteira ao publicar): grava um item
// em lancamentos_pendentes, que o desktop v8.0 importa ao abrir e a cada
// minuto, e depois republica o bolão. Pago com reserva: o saque e o item
// da fila entram na MESMA transação (ou os dois, ou nenhum).
// Custo: abrir a tela lê os bolões publicados (poucos documentos) e a
// fila (normalmente vazia).
// ============================================
let _inscModo = 'inscricao';
let _inscPendentes = [];
let _inscIniciado = false;
let _inscGravando = false;

function _brl(v) {
    return 'R$ ' + Number(v || 0).toFixed(2).replace('.', ',');
}
function _soDigitos(s) { return String(s || '').replace(/\D/g, ''); }
function _hojeISO() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function _isoParaBR(iso) {
    const [a, m, d] = String(iso || '').split('-');
    return a && m && d ? `${d}/${m}/${a}` : '';
}

// Bolão apto: publicado por um desktop v8.0 (traz cotasTotais).
function _inscBolaoApto(b) { return b && typeof b.cotasTotais === 'number'; }
function _inscBolaoSel() { return boloes.find(b => b.id === document.getElementById('inscBolao').value) || null; }

function _inscCotasPendentes(bolaoId) {
    return _inscPendentes
        .filter(p => p.tipo === 'inscricao' && p.bolaoDocId === bolaoId && p.status !== 'recusado')
        .reduce((s, p) => s + (Number(p.cotas) || 0), 0);
}
function _inscCotasLivres(b) {
    if (!b || !(b.cotasTotais > 0)) return Infinity;
    return b.cotasTotais - (b.cotasOcupadas || 0) - _inscCotasPendentes(b.id);
}

// Pessoas conhecidas (participantes dos bolões + reservas), por telefone.
function _inscPessoasConhecidas() {
    const mapa = {};
    for (const b of boloes) {
        for (const p of (b.participantes || [])) {
            const tel = _soDigitos(p.telefone);
            if (tel.length >= 10 && !mapa[tel]) mapa[tel] = { nome: p.nome, telefone: tel };
        }
    }
    for (const r of reservasCarregadas) {
        const tel = _soDigitos(r.telefone);
        if (tel.length >= 10 && !mapa[tel]) mapa[tel] = { nome: r.nome, telefone: tel, chavePix: r.chavePix || '' };
    }
    return mapa;
}

async function abrirInscricoes() {
    if (!_inscIniciado) { _inscIniciado = true; _inscLigarEventos(); }
    if (!document.getElementById('inscData').value) document.getElementById('inscData').value = _hojeISO();
    try {
        await obterBoloesPublicados(true);
    } catch (e) {
        console.error('Erro ao ler bolões:', e);
        showToast('❌ Não consegui ler os bolões: ' + e.message, 'error');
    }
    await Promise.all([carregarLancamentosPendentes(), carregarStatusDesktop()]);
    _inscPreencherBoloes();
    _inscPreencherReservas();
    _inscPreencherNomes();
    _inscPreencherParticipantes();
    _inscAtualizar();
    _inscAplicarPreSelecao();
}

function _inscLigarEventos() {
    document.querySelectorAll('.insc-aba').forEach(aba => aba.addEventListener('click', () => {
        _inscModo = aba.dataset.modo;
        document.querySelectorAll('.insc-aba').forEach(a => {
            a.classList.toggle('ativa', a === aba);
            a.setAttribute('aria-selected', a === aba ? 'true' : 'false');
        });
        document.getElementById('inscPainelInscricao').style.display = _inscModo === 'inscricao' ? '' : 'none';
        document.getElementById('inscPainelPagamento').style.display = _inscModo === 'pagamento' ? '' : 'none';
        document.getElementById('btnRegistrarInscricao').textContent =
            _inscModo === 'inscricao' ? '✅ REGISTRAR INSCRIÇÃO' : '✅ REGISTRAR PAGAMENTO';
        document.querySelector('.insc-atalhos [data-atalho="zero"]').style.display = _inscModo === 'inscricao' ? '' : 'none';
        document.querySelector('.insc-atalhos [data-atalho="integral"]').textContent = _inscModo === 'inscricao' ? 'Integral' : 'Quitar';
        document.getElementById('inscValor').value = '';
        _inscPreencherParticipantes();
        _inscAtualizar();
    }));
    document.getElementById('inscBolao').addEventListener('change', () => {
        _inscPreencherParticipantes();
        _inscAtualizar();
    });
    document.getElementById('inscTelefone').addEventListener('input', () => {
        const tel = _soDigitos(document.getElementById('inscTelefone').value);
        const pessoa = _inscPessoasConhecidas()[tel];
        const nomeEl = document.getElementById('inscNome');
        if (pessoa && !nomeEl.value.trim()) nomeEl.value = pessoa.nome;
        if (pessoa && pessoa.chavePix && !document.getElementById('inscPix').value) document.getElementById('inscPix').value = pessoa.chavePix;
        _inscSelecionarReservaPorTelefone(tel);
        _inscAtualizar();
    });
    document.getElementById('inscNome').addEventListener('change', () => {
        const nome = document.getElementById('inscNome').value.trim().toLowerCase();
        const telEl = document.getElementById('inscTelefone');
        if (!_soDigitos(telEl.value)) {
            const achado = Object.values(_inscPessoasConhecidas()).find(p => p.nome.toLowerCase() === nome);
            if (achado) { telEl.value = achado.telefone; telEl.dispatchEvent(new Event('input')); }
        }
        _inscAtualizar();
    });
    document.getElementById('inscParticipante').addEventListener('change', () => {
        const p = _inscParticipanteSel();
        if (p) _inscSelecionarReservaPorTelefone(_soDigitos(p.telefone));
        _inscAtualizar();
    });
    ['inscCotas', 'inscValor', 'inscData', 'inscObs'].forEach(id =>
        document.getElementById(id).addEventListener('input', _inscAtualizar));
    document.getElementById('inscForma').addEventListener('change', () => {
        document.getElementById('inscReservaGrupo').style.display =
            document.getElementById('inscForma').value === 'reserva' ? '' : 'none';
        _inscAtualizar();
    });
    document.getElementById('inscReservaPessoa').addEventListener('change', _inscAtualizar);
    document.querySelectorAll('.insc-atalhos button').forEach(b => b.addEventListener('click', () => {
        const bolao = _inscBolaoSel();
        if (!bolao) { showToast('⚠️ Selecione o bolão', 'warning'); return; }
        const cotas = parseInt(document.getElementById('inscCotas').value, 10) || 1;
        let v = 0;
        if (b.dataset.atalho === 'parcela') {
            const parcela = bolao.valorParcela || bolao.valorPorCota || 0;
            if (_inscModo === 'inscricao') v = parcela * cotas;
            else {
                const p = _inscParticipanteSel();
                v = parcela * (p ? (Number(p.quantidadeCotas) || 1) : 1);
            }
        }
        if (b.dataset.atalho === 'integral') {
            if (_inscModo === 'inscricao') v = cotas * (bolao.valorPorCota || 0);
            else {
                const p = _inscParticipanteSel();
                v = p ? Math.max(0, _inscEsperado(p, bolao) - _inscPagoComPendentes(p, bolao)) : 0;
            }
        }
        document.getElementById('inscValor').value = v ? v.toFixed(2) : '0';
        _inscAtualizar();
    }));
    document.getElementById('btnRegistrarInscricao').addEventListener('click', registrarLancamentoSite);
    document.getElementById('btnAtualizarPendentesInsc').addEventListener('click', async () => {
        await Promise.all([carregarLancamentosPendentes(), carregarStatusDesktop()]);
        _inscPreencherBoloes();
        _inscAtualizar();
    });
}

function _inscPreencherBoloes() {
    const sel = document.getElementById('inscBolao');
    const atual = sel.value;
    const aptos = boloes.filter(_inscBolaoApto).sort((a, b) => (a.titulo || '').localeCompare(b.titulo || '', 'pt-BR'));
    let html = `<option value="">${aptos.length ? 'Selecione o bolão' : 'Nenhum bolão disponível ainda'}</option>`;
    for (const b of aptos) {
        const livres = _inscCotasLivres(b);
        const txtLivres = livres === Infinity ? '' : ` · ${Math.max(0, livres)} cota(s) livre(s)`;
        html += `<option value="${escapeHtml(b.id)}">${escapeHtml(b.titulo || b.id)} · ${_brl(b.valorPorCota)}/cota${txtLivres}</option>`;
    }
    sel.innerHTML = html;
    if (aptos.some(b => b.id === atual)) sel.value = atual;
}

function _inscPreencherReservas() {
    const sel = document.getElementById('inscReservaPessoa');
    const atual = sel.value;
    const lista = reservasCarregadas.slice().sort((a, b) => (a.nome || '').localeCompare(b.nome || '', 'pt-BR'));
    sel.innerHTML = '<option value="">Selecione a pessoa</option>' + lista.map(r =>
        `<option value="${escapeHtml(r.id)}">${escapeHtml(r.nome)} · saldo ${_brl(r.saldo)}</option>`).join('');
    if (lista.some(r => r.id === atual)) sel.value = atual;
}

function _inscPreencherNomes() {
    document.getElementById('inscNomesConhecidos').innerHTML = Object.values(_inscPessoasConhecidas())
        .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
        .map(p => `<option value="${escapeHtml(p.nome)}"></option>`).join('');
}

function _inscSelecionarReservaPorTelefone(tel) {
    if (tel.length < 10) return;
    const r = reservasCarregadas.find(x => _soDigitos(x.telefone) === tel);
    if (r) document.getElementById('inscReservaPessoa').value = r.id;
}

function _inscPreencherParticipantes() {
    const sel = document.getElementById('inscParticipante');
    const b = _inscBolaoSel();
    if (!b) { sel.innerHTML = '<option value="">Selecione o bolão primeiro</option>'; return; }
    const atual = sel.value;
    const lista = (b.participantes || []).map((p, i) => ({ ...p, _i: i }))
        .filter(p => p.idLocal || _soDigitos(p.telefone))
        .sort((x, y) => (x.nome || '').localeCompare(y.nome || '', 'pt-BR'));
    sel.innerHTML = '<option value="">Selecione o participante</option>' + lista.map(p => {
        const falta = Math.max(0, _inscEsperado(p, b) - _inscPagoComPendentes(p, b));
        return `<option value="${p._i}">${escapeHtml(p.nome)} · ${falta > 0 ? 'falta ' + _brl(falta) : 'quitado'}</option>`;
    }).join('');
    if (lista.some(p => String(p._i) === atual)) sel.value = atual;
}

function _inscParticipanteSel() {
    const b = _inscBolaoSel();
    const i = document.getElementById('inscParticipante').value;
    return b && i !== '' ? (b.participantes || [])[Number(i)] || null : null;
}
function _inscEsperado(p, b) { return _esperadoParticipante(p, b.valorPorCota); }
function _inscPagoComPendentes(p, b) {
    const tel = _soDigitos(p.telefone);
    const pend = _inscPendentes.filter(x => x.tipo === 'pagamento' && x.bolaoDocId === b.id && x.status !== 'recusado' &&
        ((p.idLocal && x.participanteIdLocal === p.idLocal) || (!p.idLocal && _soDigitos(x.telefone) === tel)))
        .reduce((s, x) => s + (Number(x.valorPago) || 0), 0);
    return (p.valorPago || 0) + pend;
}

// Monta o lançamento a partir do formulário. Devolve { erro } ou
// { dados, avisos, reserva, dataISO }: avisos pedem confirmação, erros bloqueiam.
function _inscMontar() {
    const b = _inscBolaoSel();
    if (!b) return { erro: 'Selecione o bolão.' };
    const valor = Math.round((parseFloat(document.getElementById('inscValor').value) || 0) * 100) / 100;
    const dataISO = document.getElementById('inscData').value;
    const forma = document.getElementById('inscForma').value;
    const obs = document.getElementById('inscObs').value.trim();
    const avisos = [];
    if (valor < 0) return { erro: 'Valor inválido.' };
    if (valor > 0 && !dataISO) return { erro: 'Informe a data do pagamento.' };

    let dados;
    if (_inscModo === 'inscricao') {
        const tel = _soDigitos(document.getElementById('inscTelefone').value);
        const nome = document.getElementById('inscNome').value.trim();
        const cotas = parseInt(document.getElementById('inscCotas').value, 10) || 0;
        if (tel.length < 10 || tel.length > 11) return { erro: 'Telefone precisa de DDD + número (10 ou 11 dígitos).' };
        if (!nome) return { erro: 'Informe o nome.' };
        if (cotas < 1) return { erro: 'Informe pelo menos 1 cota.' };
        const jaNoBolao = (b.participantes || []).find(p => _soDigitos(p.telefone) === tel);
        if (jaNoBolao) return { erro: `${jaNoBolao.nome} já está neste bolão. Use "Pagar parcela".` };
        if (_inscPendentes.some(p => p.tipo === 'inscricao' && p.bolaoDocId === b.id && p.status !== 'recusado' && _soDigitos(p.telefone) === tel)) {
            return { erro: 'Já existe uma inscrição desse telefone neste bolão aguardando o desktop.' };
        }
        const livres = _inscCotasLivres(b);
        if (cotas > livres) return { erro: `Este bolão tem ${Math.max(0, livres)} cota(s) livre(s).` };
        const esperado = Math.round(cotas * (b.valorPorCota || 0) * 100) / 100;
        if (valor > esperado * 1.05) avisos.push(`O valor pago (${_brl(valor)}) é maior que o total da inscrição (${_brl(esperado)}).`);
        dados = {
            tipo: 'inscricao', bolaoDocId: b.id, bolaoTitulo: b.titulo || b.id, nome, telefone: tel,
            chavePix: document.getElementById('inscPix').value.trim(), cotas, valorEsperado: esperado
        };
    } else {
        const p = _inscParticipanteSel();
        if (!p) return { erro: 'Selecione o participante.' };
        if (valor <= 0) return { erro: 'Informe o valor pago.' };
        const falta = _inscEsperado(p, b) - _inscPagoComPendentes(p, b);
        if (valor > falta + 0.01) avisos.push(`Falta só ${_brl(Math.max(0, falta))} para quitar e o pagamento é de ${_brl(valor)}.`);
        dados = {
            tipo: 'pagamento', bolaoDocId: b.id, bolaoTitulo: b.titulo || b.id,
            nome: p.nome || '', telefone: _soDigitos(p.telefone)
        };
        if (p.idLocal) dados.participanteIdLocal = p.idLocal;
    }

    let reserva = null;
    if (valor > 0 && forma === 'reserva') {
        reserva = reservasCarregadas.find(r => r.id === document.getElementById('inscReservaPessoa').value) || null;
        if (!reserva) return { erro: 'Escolha de qual reserva sai o valor.' };
        const depois = (reserva.saldo || 0) - valor;
        if (depois < 0) avisos.push(`A reserva de ${reserva.nome} ficará negativa (${_brl(depois)}).`);
    }
    Object.assign(dados, {
        valorPago: valor,
        dataPagamento: valor > 0 ? _isoParaBR(dataISO) : '',
        formaPagamento: valor > 0 ? forma : 'nenhum',
        observacoes: obs
    });
    return { dados, avisos, reserva, dataISO };
}

function _inscAtualizar() {
    const b = _inscBolaoSel();
    const info = document.getElementById('inscBolaoInfo');
    if (b) {
        const livres = _inscCotasLivres(b);
        const pend = _inscCotasPendentes(b.id);
        info.className = 'insc-info' + (livres <= 0 ? ' erro' : '');
        info.textContent = `${_brl(b.valorPorCota)} por cota` +
            (b.valorParcela ? ` · parcela ${_brl(b.valorParcela)}` : '') +
            (livres === Infinity ? '' : ` · ${b.cotasOcupadas || 0} de ${b.cotasTotais} cotas ocupadas` +
                (pend ? ` + ${pend} aguardando o desktop` : '') + ` · ${Math.max(0, livres)} livre(s)`);
    } else if (!boloes.some(_inscBolaoApto) && boloes.length) {
        info.className = 'insc-info alerta';
        info.textContent = 'Abra e feche o desktop v8.0 uma vez: ele publica os bolões com as cotas livres e eles aparecem aqui.';
    } else {
        info.textContent = '';
    }

    const pessoaInfo = document.getElementById('inscPessoaInfo');
    const tel = _soDigitos(document.getElementById('inscTelefone').value);
    const conhecida = tel.length >= 10 ? _inscPessoasConhecidas()[tel] : null;
    const jaNoBolao = b && tel.length >= 10 ? (b.participantes || []).find(p => _soDigitos(p.telefone) === tel) : null;
    if (jaNoBolao) { pessoaInfo.className = 'insc-info erro'; pessoaInfo.textContent = `${jaNoBolao.nome} já está neste bolão: use "Pagar parcela".`; }
    else if (conhecida) { pessoaInfo.className = 'insc-info'; pessoaInfo.textContent = `Pessoa já cadastrada: ${conhecida.nome}.`; }
    else pessoaInfo.textContent = '';

    const partInfo = document.getElementById('inscParticipanteInfo');
    const p = _inscModo === 'pagamento' ? _inscParticipanteSel() : null;
    if (p && b) {
        const esperado = _inscEsperado(p, b), pago = _inscPagoComPendentes(p, b);
        partInfo.className = 'insc-info';
        partInfo.textContent = `${_txtCotas(_cotasNum(p))} · total ${_brl(esperado)} · pago ${_brl(pago)}` +
            (pago > (p.valorPago || 0) ? ' (inclui o que aguarda o desktop)' : '') + ` · falta ${_brl(Math.max(0, esperado - pago))}`;
    } else partInfo.textContent = '';

    const resInfo = document.getElementById('inscReservaInfo');
    const r = reservasCarregadas.find(x => x.id === document.getElementById('inscReservaPessoa').value);
    const valor = parseFloat(document.getElementById('inscValor').value) || 0;
    if (r) {
        const depois = (r.saldo || 0) - valor;
        resInfo.className = 'insc-info' + (depois < 0 ? ' erro' : '');
        resInfo.textContent = `Saldo ${_brl(r.saldo)} → depois do lançamento ${_brl(depois)}`;
    } else resInfo.textContent = '';

    const m = _inscMontar();
    const resumo = document.getElementById('inscResumo');
    if (m.erro) { resumo.textContent = ''; return; }
    const d = m.dados;
    const formaTxt = { pix: 'PIX', dinheiro: 'dinheiro', reserva: `reserva de ${m.reserva ? m.reserva.nome : ''}`, nenhum: '' }[d.formaPagamento];
    resumo.innerHTML = d.tipo === 'inscricao'
        ? `<strong>${escapeHtml(d.nome)}</strong> em <strong>${escapeHtml(d.bolaoTitulo)}</strong>: ${d.cotas} cota(s), total ${_brl(d.valorEsperado)}` +
          (d.valorPago > 0 ? `, pagando agora ${_brl(d.valorPago)} (${escapeHtml(formaTxt)}).` : ', sem pagamento agora.')
        : `Parcela de <strong>${escapeHtml(d.nome)}</strong> em <strong>${escapeHtml(d.bolaoTitulo)}</strong>: ${_brl(d.valorPago)} (${escapeHtml(formaTxt)}).`;
}

async function registrarLancamentoSite() {
    if (_inscGravando) return;
    const m = _inscMontar();
    if (m.erro) { showToast('⚠️ ' + m.erro, 'warning'); return; }
    if (m.avisos.length && !confirm(m.avisos.join('\n\n') + '\n\nRegistrar mesmo assim?')) return;

    const btn = document.getElementById('btnRegistrarInscricao');
    const textoBtn = btn.textContent;
    _inscGravando = true; btn.disabled = true; btn.textContent = '⏳ Gravando...';
    const ref = db.collection('lancamentos_pendentes').doc();
    const doc = { ...m.dados, status: 'pendente', criadoEm: new Date().toISOString() };
    try {
        if (m.reserva) {
            const b = _inscBolaoSel();
            await registrarMovimentoNoFirestore({
                pessoaId: m.reserva.id, pessoaNova: false, nome: m.reserva.nome,
                telefone: m.reserva.telefone || '', chavePix: m.reserva.chavePix || '',
                tipo: 'saque', valor: m.dados.valorPago, data: m.dataISO,
                descricao: `${m.dados.tipo === 'inscricao' ? 'Inscrição' : 'Parcela'} ${m.dados.bolaoTitulo}` +
                    (m.dados.nome !== m.reserva.nome ? ` (${m.dados.nome})` : ''),
                loteria: (b && b.loteria) || '',
                extraTx: async (tx, movRef) => () => tx.set(ref, { ...doc, reservaPessoaId: m.reserva.id, reservaMovId: movRef.id })
            });
        } else {
            await ref.set(doc);
        }
        showToast(m.dados.tipo === 'inscricao'
            ? '✅ Inscrição registrada! O desktop grava ao abrir.'
            : '✅ Pagamento registrado! O desktop grava ao abrir.', 'success');
        ['inscTelefone', 'inscNome', 'inscPix', 'inscValor', 'inscObs'].forEach(id => { document.getElementById(id).value = ''; });
        document.getElementById('inscCotas').value = '1';
        document.getElementById('inscParticipante').value = '';
        if (m.reserva) await carregarReservas();
        await carregarLancamentosPendentes();
        _inscPreencherBoloes();
        _inscPreencherReservas();
        _inscPreencherParticipantes();
        _inscAtualizar();
    } catch (e) {
        console.error('Erro ao registrar lançamento:', e);
        showToast('❌ Não gravou: ' + (e.message || e), 'error');
    } finally {
        _inscGravando = false; btn.disabled = false; btn.textContent = textoBtn;
    }
}

// Status do desktop (v107): o desktop grava meta/desktop_status ao abrir,
// a cada 10 minutos aberto, ao importar e ao fechar. Aberto há mais de 15
// minutos sem sinal = considerado fechado (queda/desligamento sem fechar).
function _textoStatusDesktop(st) {
    if (!st || !st.ultimaVerificacao) return { txt: 'O desktop ainda não informou o status (abra o desktop v8.1).', cls: 'alerta' };
    const ult = new Date(st.ultimaVerificacao);
    const min = (Date.now() - ult.getTime()) / 60000;
    const quando = ult.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    const imp = st.ultimaImportacao ? ` · última importação ${new Date(st.ultimaImportacao).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : '';
    const conf = st.conflitos ? ` · ⚠ ${st.conflitos} com conflito esperando você no desktop` : '';
    if (st.aberto && min <= 15) return { txt: `🟢 Desktop aberto (${st.versao || ''}) · confere a fila a cada minuto · último sinal ${quando}${imp}${conf}`, cls: st.conflitos ? 'alerta' : '' };
    return { txt: `⚪ Desktop fechado · última sincronização ${quando}${imp}${conf}`, cls: st.conflitos ? 'alerta' : '' };
}

async function carregarStatusDesktop() {
    let st = null;
    try {
        const doc = await db.collection('meta').doc('desktop_status').get();
        st = doc.exists ? doc.data() : null;
    } catch (e) {
        console.warn('Status do desktop indisponível:', e);
    }
    const el = document.getElementById('inscStatusDesktop');
    if (el) {
        const { txt, cls } = _textoStatusDesktop(st);
        el.textContent = txt;
        el.className = 'insc-status' + (cls ? ' ' + cls : '');
    }
    return st;
}

function _atualizarBadgeInscricoes() {
    const badge = document.getElementById('badgeInscricoes');
    if (!badge) return;
    const n = _inscPendentes.length;
    badge.textContent = n;
    badge.style.display = n ? '' : 'none';
    badge.title = `${n} lançamento(s) aguardando o desktop`;
}

async function carregarLancamentosPendentes() {
    const container = document.getElementById('listaLancamentosPendentes');
    try {
        const snap = await db.collection('lancamentos_pendentes').get();
        _inscPendentes = [];
        snap.forEach(d => _inscPendentes.push({ id: d.id, ...d.data() }));
        _inscPendentes.sort((a, b) => String(b.criadoEm || '').localeCompare(String(a.criadoEm || '')));
        _atualizarBadgeInscricoes();
        atualizarResumoBoloesAtivos();
    } catch (e) {
        console.error('Erro ao ler lançamentos pendentes:', e);
        if (container) container.innerHTML = `<div class="empty-state">Não consegui ler a fila: ${escapeHtml(e.message)}</div>`;
        return;
    }
    if (!container) return;
    if (!_inscPendentes.length) {
        container.innerHTML = '<div class="empty-state">Nada aguardando: tudo já está no desktop.</div>';
        return;
    }
    const rotulo = { pendente: 'aguardando', importando: 'sendo gravado', recusado: 'recusado no desktop' };
    container.innerHTML = _inscPendentes.map(p => {
        const quando = p.criadoEm ? new Date(p.criadoEm).toLocaleString('pt-BR') : '';
        const donoReserva = p.formaPagamento === 'reserva'
            ? ((reservasCarregadas.find(r => r.id === p.reservaPessoaId) || {}).nome || p.reservaPessoaId || '')
            : '';
        const forma = p.formaPagamento === 'reserva'
            ? `reserva de ${donoReserva}`
            : ({ pix: 'PIX', dinheiro: 'dinheiro', nenhum: 'sem pagamento' }[p.formaPagamento] || p.formaPagamento || '');
        const titulo = (p.tipo === 'inscricao' ? '➕ ' : '💵 ') + escapeHtml(p.nome);
        const det = p.tipo === 'inscricao'
            ? `Inscrição em ${escapeHtml(p.bolaoTitulo)} · ${p.cotas} cota(s) · pago ${_brl(p.valorPago)} (${escapeHtml(forma)})`
            : `Parcela de ${escapeHtml(p.bolaoTitulo)} · ${_brl(p.valorPago)} (${escapeHtml(forma)})`;
        const motivo = p.status === 'recusado' && p.motivoRecusa ? `<br><strong>Motivo:</strong> ${escapeHtml(p.motivoRecusa)}` : '';
        const podeCancelar = p.status !== 'importando';
        return `<div class="insc-item ${p.status === 'recusado' ? 'recusado' : ''}">
            <div>
                <div class="insc-item-titulo">${titulo}<span class="insc-chip ${escapeHtml(p.status)}">${rotulo[p.status] || escapeHtml(p.status)}</span></div>
                <div class="insc-item-det">${det}<br>${escapeHtml(quando)}${motivo}</div>
            </div>
            ${podeCancelar ? `<button type="button" class="insc-cancelar" data-id="${escapeHtml(p.id)}">${p.formaPagamento === 'reserva' ? 'Cancelar e devolver' : 'Cancelar'}</button>` : ''}
        </div>`;
    }).join('');
    container.querySelectorAll('.insc-cancelar').forEach(b => b.addEventListener('click', () => cancelarLancamentoPendente(b.dataset.id)));
}

// Cancela um item que o desktop ainda não reservou. Pago com reserva: o
// valor volta como depósito (o histórico da reserva nunca é apagado) na
// mesma transação que remove o item da fila.
async function cancelarLancamentoPendente(id) {
    const p = _inscPendentes.find(x => x.id === id);
    if (!p) return;
    const devolver = p.formaPagamento === 'reserva' && p.reservaPessoaId && p.valorPago > 0;
    const pessoaReserva = devolver ? (reservasCarregadas.find(r => r.id === p.reservaPessoaId) || { nome: p.nome }) : null;
    if (!confirm(`Cancelar ${p.tipo === 'inscricao' ? 'a inscrição' : 'o pagamento'} de ${p.nome} em ${p.bolaoTitulo}?` +
        (devolver ? `\n\n${_brl(p.valorPago)} volta para a reserva de ${pessoaReserva.nome}.` : ''))) return;

    const ref = db.collection('lancamentos_pendentes').doc(id);
    const conferir = async (tx) => {
        const s = await tx.get(ref);
        if (!s.exists) throw new Error('este lançamento já foi gravado pelo desktop.');
        if (s.data().status === 'importando') throw new Error('o desktop está gravando este lançamento agora.');
        return () => tx.delete(ref);
    };
    try {
        if (devolver) {
            await registrarMovimentoNoFirestore({
                pessoaId: p.reservaPessoaId, pessoaNova: false, nome: pessoaReserva.nome,
                telefone: pessoaReserva.telefone || '', chavePix: pessoaReserva.chavePix || '',
                tipo: 'deposito', valor: p.valorPago, data: _hojeISO(),
                descricao: `Estorno: ${p.tipo === 'inscricao' ? 'inscrição' : 'parcela'} ${p.bolaoTitulo} cancelada`,
                extraTx: conferir
            });
            await carregarReservas();
        } else {
            await db.runTransaction(async tx => { (await conferir(tx))(); });
        }
        showToast('✅ Cancelado' + (devolver ? ' e devolvido à reserva.' : '.'), 'success');
    } catch (e) {
        console.error('Erro ao cancelar:', e);
        showToast('❌ Não cancelou: ' + (e.message || e), 'error');
    }
    await carregarLancamentosPendentes();
    _inscPreencherBoloes();
    _inscPreencherReservas();
    _inscPreencherParticipantes();
    _inscAtualizar();
}

// ============================================
// COBRANÇAS E VAGAS (v108)
// Parcelas em atraso calculadas no site com a MESMA regra do desktop
// (bolao_pro_v3.py _parcelas_vencidas/_situacao_atraso; os dois testes
// leem test/casos_atraso.json). Dados vêm dos bolões já publicados (zero
// leitura extra); pagamentos lançados no site e ainda não importados
// contam como pagos. "Cobrado em" fica em meta/cobrancas.
// ============================================
let _cobEnviadas = null;
let _cobPix = null;
let _cobIniciado = false;
let _inscPreSelecao = null;

// v109: cota pode ser fração (0,6 / 1,4) depois de uma cessão de parcelas.
function _cotasNum(p) { const q = Number(p && p.quantidadeCotas); return q > 0 ? q : 1; }
function _fmtCotas(q) {
    const v = Math.round((Number(q) || 0) * 100) / 100;
    return Number.isInteger(v) ? String(v) : String(v).replace('.', ',');
}
function _txtCotas(q) { return `${_fmtCotas(q)} cota${Number(q) > 1 ? 's' : ''}`; }
// Valor esperado exato publicado pelo desktop (v8.3); antigo = cotas x valor.
function _esperadoParticipante(p, valorPorCota) {
    if (typeof p.valorEsperado === 'number') return p.valorEsperado;
    // ADM que não paga: o desktop publica sem valorEsperado, "quitado" e
    // valorPago 0 — não deve nada. Antes caía em cotas x valor e somava
    // 1 cota a mais no total previsto (achado real 18/11: Mega da Virada
    // 2026 mostrava R$ 50.290 em vez de R$ 49.220).
    if (p.situacao === 'quitado' && !(Number(p.valorPago) > 0)) return 0;
    return _cotasNum(p) * (valorPorCota || 0);
}
function _txtCessoes(p) {
    return (p.cessoes || []).map(c => c.tipo === 'saida'
        ? `cedeu as parcelas ${c.parcelaInicial} em diante para ${c.outro} em ${c.data}`
        : `assumiu as parcelas ${c.parcelaInicial} em diante de ${c.outro} em ${c.data}`).join(' · ');
}

// Mesma regra do desktop (_devido_ate_agora): parcela assumida só vence
// depois do mês da cessão. Casos compartilhados em test/casos_cessao.json.
function _devidoComCessoes(b, p, hoje = new Date()) {
    const parc = b.valorParcela || 0, vt = b.valorPorCota || 0;
    if (!(parc > 0) || !(vt > 0) || !b.dataInicio) return 0;
    const [ano, mes] = String(b.dataInicio).split('-').map(Number);
    const m = Math.max(0, (hoje.getFullYear() - ano) * 12 + (hoje.getMonth() + 1 - mes));
    const k = Math.min(m, b.parcelasTotal || Math.round(vt / parc));
    const ve = _esperadoParticipante(p, vt);
    const ces = p.cessoes || [];
    const cedido = ces.filter(c => c.tipo === 'saida').reduce((s, c) => s + c.valor, 0);
    const assumido = ces.filter(c => c.tipo === 'entrada').reduce((s, c) => s + c.valor, 0);
    let unid = (ve + cedido - assumido) / vt * k;
    for (const c of ces) {
        const bloco = c.cotas * Math.max(0, k - c.parcelaInicial + 1);
        if (c.tipo === 'saida') unid -= bloco;
        else if (c.mesCessao <= m) unid += bloco;
    }
    return Math.round(Math.max(0, unid * parc) * 100) / 100;
}

function _situacaoAtrasoValor(pago, ve, devido, parc) {
    const un = v => parc > 0 ? Math.floor(v / parc * 10 + 0.5) / 10 : 0;
    if ((ve || 0) - (pago || 0) <= 0.009 || devido - (pago || 0) <= 0.05 * (parc || 0)) {
        return { emAtraso: false, pagas: un(pago || 0), devidas: un(devido), valor: 0 };
    }
    return { emAtraso: true, pagas: un(pago || 0), devidas: un(devido),
        valor: Math.round(Math.max(0, Math.min(devido, ve || 0) - (pago || 0)) * 100) / 100 };
}

function _parcelasVencidasBolao(b, hoje = new Date()) {
    if (!b || !b.dataInicio || !(b.valorParcela > 0)) return 0;
    const [ano, mes] = String(b.dataInicio).split('-').map(Number);
    if (!ano || !mes) return 0;
    const mesesTotal = (hoje.getFullYear() - ano) * 12 + (hoje.getMonth() + 1 - mes) + 1;
    return Math.min(Math.max(0, mesesTotal - 1), b.parcelasTotal || 0);
}

function _situacaoAtraso(pago, esperado, cotas, devidas, parcela) {
    const porParcela = (parcela || 0) * Math.max(1, cotas || 1);
    if (porParcela <= 0 || devidas <= 0) return { emAtraso: false, pagas: 0, valor: 0 };
    const pagas = Math.floor((pago || 0) / porParcela * 10 + 0.5) / 10;
    if ((esperado || 0) - (pago || 0) <= 0.009 || pagas >= devidas) return { emAtraso: false, pagas, valor: 0 };
    const devido = Math.min(devidas * porParcela, esperado || 0);
    return { emAtraso: true, pagas, valor: Math.round(Math.max(0, devido - (pago || 0)) * 100) / 100 };
}

function _cobChave(b, p) { return `${b.id}__${p.idLocal || _soDigitos(p.telefone)}`; }

function _cobPagoParticipante(p, b) {
    const hist = Array.isArray(p.historicoPagamentos) ? p.historicoPagamentos : [];
    const base = hist.length ? hist.reduce((s, h) => s + (Number(h.valor) || 0), 0) : (Number(p.valorPago) || 0);
    const tel = _soDigitos(p.telefone);
    const pend = _inscPendentes.filter(x => x.tipo === 'pagamento' && x.bolaoDocId === b.id && x.status !== 'recusado' &&
        ((p.idLocal && x.participanteIdLocal === p.idLocal) || (!p.idLocal && tel && _soDigitos(x.telefone) === tel)))
        .reduce((s, x) => s + (Number(x.valorPago) || 0), 0);
    return { pago: Math.round((base + pend) * 100) / 100, pendente: pend, ultimo: hist.length ? hist[hist.length - 1].data : '' };
}

// Situação de pagamento de 1 participante — regra única das Cobranças e
// dos Detalhes do bolão (v114). devidasBolao = _parcelasVencidasBolao(b).
function _situacaoParticipante(b, p, devidasBolao, hoje = new Date()) {
    const cotas = _cotasNum(p);
    const { pago, pendente, ultimo } = _cobPagoParticipante(p, b);
    const esperado = _esperadoParticipante(p, b.valorPorCota);
    let sit, devidas = devidasBolao, devido = null;
    if ((p.cessoes || []).length) {
        devido = _devidoComCessoes(b, p, hoje);
        sit = _situacaoAtrasoValor(pago, esperado, devido, b.valorParcela);
        devidas = sit.devidas;
    } else {
        sit = _situacaoAtraso(pago, esperado, cotas, devidasBolao, b.valorParcela);
    }
    const quitado = p.situacao === 'quitado' || esperado - pago <= 0.009;
    return { cotas, pago, pendente, ultimo, esperado, devido,
        porParcela: (b.valorParcela || 0) * cotas, ...sit,
        devidas, quitado, emAtraso: !quitado && sit.emAtraso };
}

// Lista de quem está em atraso + situação de cada bolão ativo.
function _calcularCobrancas(hoje = new Date()) {
    const itens = [];
    const resumo = [];
    for (const b of boloes.filter(_inscBolaoApto)) {
        const r = { bolao: b, devidas: 0, atrasados: 0, valor: 0, semData: false, antigo: false };
        if (b.dataInicio === undefined) r.antigo = true;
        else if (!b.dataInicio) r.semData = true;
        r.devidas = _parcelasVencidasBolao(b, hoje);
        for (const p of (b.participantes || [])) {
            if (!p || p.situacao === 'quitado') continue;
            const s = _situacaoParticipante(b, p, r.devidas, hoje);
            if (!s.emAtraso) continue;
            r.atrasados++; r.valor += s.valor;
            itens.push({ bolao: b, p, ...s });
        }
        r.valor = Math.round(r.valor * 100) / 100;
        resumo.push(r);
    }
    itens.sort((a, b) => b.valor - a.valor || (a.p.nome || '').localeCompare(b.p.nome || '', 'pt-BR'));
    return { itens, resumo };
}

// v133: achado real (Mega da Virada 2026, 10 de 10 parcelas pagas): a tela
// dizia "Todos em dia (10 parcela(s) vencida(s))", que soa como 10 parcelas
// ATRASADAS. "Vencida" aqui sempre foi "o dia de pagar já chegou" -- o texto
// agora diz isso, e quando todas já venceram e ninguém deve, diz "quitado".
function textoBolaoEmDia(devidas, total) {
    if (total > 0 && devidas >= total) return `✅ Quitado: todos pagaram as ${total} parcelas`;
    return `✅ Todos em dia: ${devidas}${total > 0 ? ` de ${total}` : ''} parcela(s) já venceram e foram pagas`;
}

function textoParcelasJaVenceram(devidas, total) {
    if (total > 0 && devidas >= total) return `Todas as ${total} parcelas já venceram (não há mais parcelas por vencer)`;
    return `${devidas} de ${total || '?'} parcela(s) já venceram até agora (a do mês atual ainda não)`;
}

// Visão geral (só informação, sem botões) + contador do menu.
function atualizarResumoBoloesAtivos() {
    const { itens, resumo } = _calcularCobrancas();
    const badge = document.getElementById('badgeCobrancas');
    if (badge) {
        badge.textContent = itens.length;
        badge.style.display = itens.length ? '' : 'none';
        badge.title = `${itens.length} participante(s) com parcela em atraso`;
    }
    const el = document.getElementById('dashboardBoloesAtivos');
    if (!el) return;
    if (!resumo.length) { el.innerHTML = ''; return; }
    el.innerHTML = resumo.map(r => {
        const b = r.bolao;
        const livres = Math.max(0, (b.cotasTotais || 0) - (b.cotasOcupadas || 0));
        const vagas = b.cotasTotais > 0
            ? `🎟 ${b.cotasOcupadas || 0} de ${b.cotasTotais} cotas · <strong>${livres} livre(s)</strong>`
            : `🎟 ${b.cotasOcupadas || 0} cotas ocupadas`;
        let atraso;
        if (r.antigo) atraso = '<span class="dash-bolao-aviso">Atrasos aparecem depois que o desktop v8.2 publicar este bolão</span>';
        else if (r.semData) atraso = '<span class="dash-bolao-aviso">⚠ Data de início inválida no desktop: corrija para calcular atrasos</span>';
        else if (!r.devidas) atraso = '✅ Nenhuma parcela vencida ainda';
        else if (!r.atrasados) atraso = textoBolaoEmDia(r.devidas, b.parcelasTotal);
        else atraso = `⚠ <strong>${r.atrasados}</strong> em atraso · ${_brl(r.valor)}`;
        return `<div class="dash-bolao" data-bolao="${escapeHtml(b.id)}" role="button" tabindex="0" title="Ver todos os detalhes deste bolão">
            <div class="dash-bolao-titulo">${escapeHtml(b.titulo || b.id)}</div>
            <div class="dash-bolao-linha">${vagas}</div>
            <div class="dash-bolao-linha">${atraso}</div>
            <div class="dash-bolao-linha dash-bolao-link">Ver detalhes →</div>
        </div>`;
    }).join('');
    el.querySelectorAll('.dash-bolao').forEach(d => {
        d.onclick = () => abrirDetalhesDoBolao(d.dataset.bolao);
        d.onkeydown = (e) => { if (e.key === 'Enter') abrirDetalhesDoBolao(d.dataset.bolao); };
    });
}

async function abrirCobrancas() {
    if (!_cobIniciado) {
        _cobIniciado = true;
        document.getElementById('cobFiltroBolao').addEventListener('change', _cobRenderizar);
        document.getElementById('cobOcultarCobrados').addEventListener('change', _cobRenderizar);
        document.getElementById('btnAtualizarCobrancas').addEventListener('click', () => abrirCobrancas());
    }
    const lista = document.getElementById('listaCobrancas');
    lista.innerHTML = '<div class="empty-state">Carregando...</div>';
    try {
        await Promise.all([
            obterBoloesPublicados(true),
            carregarLancamentosPendentes(),
            (async () => {
                const doc = await db.collection('meta').doc('cobrancas').get();
                _cobEnviadas = doc.exists ? (doc.data().enviadas || {}) : {};
            })(),
            (async () => {
                if (_cobPix !== null) return;
                const doc = await db.collection('config_geral').doc('pix').get();
                _cobPix = doc.exists ? (doc.data().chave || '') : '';
            })()
        ]);
    } catch (e) {
        console.error('Erro ao carregar cobranças:', e);
        showToast('❌ Não consegui carregar: ' + e.message, 'error');
        if (_cobEnviadas === null) _cobEnviadas = {};
    }
    const sel = document.getElementById('cobFiltroBolao');
    const atual = sel.value;
    sel.innerHTML = '<option value="">Todos os bolões</option>' + boloes.filter(_inscBolaoApto)
        .map(b => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.titulo || b.id)}</option>`).join('');
    if (boloes.some(b => b.id === atual)) sel.value = atual;
    atualizarResumoBoloesAtivos();
    _cobRenderizar();
}

function _cobMensagem(it) {
    const primeiro = String(it.p.nome || '').trim().split(/\s+/)[0] || '';
    let msg = `👋 Oi ${primeiro}! Tudo bem?\n`;
    if (it.devido !== null && it.devido !== undefined) {
        msg += `Passando para lembrar do bolão *${it.bolao.titulo}* (${_txtCotas(it.cotas)}): até agora venceu ${_brl(it.devido)}`;
    } else {
        msg += `Passando para lembrar do bolão *${it.bolao.titulo}*: até agora venceram ${it.devidas} parcela(s) de ${_brl(it.porParcela)}`;
    }
    msg += ` e ficou em aberto *${_brl(it.valor)}*.`;
    if (_cobPix) msg += `\n\n💰 Chave PIX: ${_cobPix}`;
    msg += `\n\nSe já pagou, me avise que eu atualizo aqui. Obrigado! 🍀`;
    return msg;
}

function _cobRenderizar() {
    const lista = document.getElementById('listaCobrancas');
    const filtro = document.getElementById('cobFiltroBolao').value;
    const ocultar = document.getElementById('cobOcultarCobrados').checked;
    const { itens, resumo } = _calcularCobrancas();
    const hojeTxt = new Date().toLocaleDateString('pt-BR');

    const avisos = resumo.filter(r => (!filtro || r.bolao.id === filtro) && (r.semData || r.antigo)).map(r => r.semData
        ? `⚠ <strong>${escapeHtml(r.bolao.titulo)}</strong>: a data de início está inválida no desktop. Corrija em Gerenciar Bolões → Editar para os atrasos aparecerem.`
        : `<strong>${escapeHtml(r.bolao.titulo)}</strong>: abra e feche o desktop v8.2 para os atrasos deste bolão aparecerem.`);
    document.getElementById('cobAvisos').innerHTML = avisos.map(a => `<div class="insc-status alerta">${a}</div>`).join('');

    let visiveis = itens.filter(it => !filtro || it.bolao.id === filtro);
    const total = visiveis.reduce((s, it) => s + it.valor, 0);
    if (ocultar) visiveis = visiveis.filter(it => {
        const env = (_cobEnviadas || {})[_cobChave(it.bolao, it.p)];
        return !(env && new Date(env).toLocaleDateString('pt-BR') === hojeTxt);
    });
    document.getElementById('cobResumo').innerHTML = itens.length
        ? `<strong>${itens.filter(it => !filtro || it.bolao.id === filtro).length}</strong> participante(s) em atraso · total em aberto <strong>${_brl(total)}</strong>`
        : '';

    if (!visiveis.length) {
        lista.innerHTML = `<div class="empty-state">${itens.length ? 'Nada para mostrar com esse filtro.' : '🎉 Ninguém com parcela em atraso.'}</div>`;
        return;
    }
    lista.innerHTML = visiveis.map((it, i) => {
        const env = (_cobEnviadas || {})[_cobChave(it.bolao, it.p)];
        const envTxt = env ? `<span class="insc-chip importando">cobrado ${new Date(env).toLocaleDateString('pt-BR')}</span>` : '';
        const tel = _soDigitos(it.p.telefone);
        return `<div class="insc-item">
            <div style="min-width:0;">
                <div class="insc-item-titulo">${escapeHtml(it.p.nome)}${envTxt}</div>
                <div class="insc-item-det">${escapeHtml(it.bolao.titulo)} · ${_txtCotas(it.cotas)}${(it.p.cessoes || []).length ? ` · 🔀 ${escapeHtml(_txtCessoes(it.p))}` : ''}<br>
                    Pagou ${it.pagas.toString().replace('.', ',')} de ${it.devidas} parcela(s) que já venceram · em aberto <strong>${_brl(it.valor)}</strong>
                    ${it.ultimo ? `<br>Último pagamento: ${escapeHtml(it.ultimo)}` : ''}
                    ${it.pendente ? `<br>Inclui ${_brl(it.pendente)} lançado no site, aguardando o desktop` : ''}</div>
            </div>
            <div class="cob-acoes">
                ${tel.length >= 10 ? `<button type="button" class="cob-btn whats" data-acao="whats" data-i="${i}">📲 WhatsApp</button>` : ''}
                <button type="button" class="cob-btn" data-acao="copiar" data-i="${i}">📋 Copiar</button>
                <button type="button" class="cob-btn" data-acao="pagar" data-i="${i}">💵 Pagamento</button>
            </div>
        </div>`;
    }).join('');
    lista.querySelectorAll('.cob-btn').forEach(btn => btn.addEventListener('click', () => _cobAcao(btn.dataset.acao, visiveis[Number(btn.dataset.i)])));
}

async function _cobMarcarCobrado(it) {
    const chave = _cobChave(it.bolao, it.p);
    const agora = new Date().toISOString();
    try {
        await db.collection('meta').doc('cobrancas').set({ enviadas: { [chave]: agora } }, { merge: true });
        _cobEnviadas = { ...(_cobEnviadas || {}), [chave]: agora };
    } catch (e) {
        console.warn('Não marcou como cobrado:', e);
    }
}

async function _cobAcao(acao, it) {
    if (!it) return;
    if (acao === 'pagar') {
        _inscPreSelecao = { bolaoId: it.bolao.id, idLocal: it.p.idLocal || null, telefone: _soDigitos(it.p.telefone) };
        if (typeof irPara === 'function') irPara('dinheiro', 'receber');
        return;
    }
    const msg = _cobMensagem(it);
    if (acao === 'whats') {
        window.open(`https://wa.me/55${_soDigitos(it.p.telefone)}?text=${encodeURIComponent(msg)}`, '_blank');
    } else {
        try {
            await navigator.clipboard.writeText(msg);
            showToast('✅ Mensagem copiada! Cole no WhatsApp', 'success');
        } catch (e) {
            prompt('Copie a mensagem abaixo:', msg);
        }
    }
    await _cobMarcarCobrado(it);
    _cobRenderizar();
}

// ============================================
// DETALHES DO BOLÃO (v114) — pedido do usuário: "o admin deveria ser
// completo e me mostrar todas as informações dos bolões... participantes,
// cotas, quem pagou, quem está atrasado" (antes só o site público tinha
// isso junto). Usa os documentos de bolão já carregados
// (obterBoloesPublicados) + a fila do site + 1 leitura de config_boloes;
// a regra de atraso é a mesma das Cobranças (_situacaoParticipante).
// ============================================
let _detIniciado = false;
let _detStatus = {};
let _detFiltro = 'todos';
let _detItens = [];

const _DET_STATUS = { aberto: '🟢 Aberto', andamento: '🟡 Em andamento', encerrado: '🔴 Encerrado' };

// Resumo de 1 bolão + situação de cada participante (função pura, testável).
function _detResumoBolao(b, hoje = new Date()) {
    const devidas = _parcelasVencidasBolao(b, hoje);
    const pessoas = (b.participantes || []).filter(Boolean).map(p => ({ p, ...(_situacaoParticipante(b, p, devidas, hoje)) }));
    const soma = (f) => Math.round(pessoas.reduce((s, x) => s + f(x), 0) * 100) / 100;
    const ordem = x => x.emAtraso ? 0 : x.quitado ? 2 : 1;
    pessoas.sort((a, c) => ordem(a) - ordem(c) || c.valor - a.valor || (a.p.nome || '').localeCompare(c.p.nome || '', 'pt-BR'));
    return {
        devidas,
        semData: !b.dataInicio,
        pessoas,
        cotas: Math.round(pessoas.reduce((s, x) => s + x.cotas, 0) * 100) / 100,
        pago: soma(x => x.pago),
        esperado: soma(x => x.esperado),
        aberto: soma(x => x.quitado ? 0 : Math.max(0, x.esperado - x.pago)),
        atrasados: pessoas.filter(x => x.emAtraso).length,
        valorAtraso: soma(x => x.emAtraso ? x.valor : 0),
        quitados: pessoas.filter(x => x.quitado).length,
    };
}

async function abrirDetalhesBoloes(forcar = false) {
    const sel = document.getElementById('detBolao');
    if (!sel) return;
    if (!_detIniciado) {
        _detIniciado = true;
        sel.addEventListener('change', _detRenderizar);
        document.getElementById('detBusca').addEventListener('input', _detRenderizarLista);
        document.getElementById('btnAtualizarDetalhes').addEventListener('click', () => abrirDetalhesBoloes(true));
        document.getElementById('btnCopiarDetalhes').addEventListener('click', _detCopiarLista);
        document.querySelectorAll('.det-filtro').forEach(btn => btn.addEventListener('click', () => {
            _detFiltro = btn.dataset.filtro;
            _detRenderizarLista();
        }));
        forcar = true;
    }
    if (forcar) {
        document.getElementById('detConteudo').innerHTML = '<div class="empty-state">Carregando...</div>';
        try {
            await Promise.all([
                obterBoloesPublicados(true),
                carregarLancamentosPendentes(),
                (async () => {
                    const doc = await db.collection('config_boloes').doc('ativos').get();
                    _detStatus = doc.exists ? (doc.data().status || {}) : {};
                })()
            ]);
        } catch (e) {
            console.error('Erro ao carregar detalhes dos bolões:', e);
            showToast('❌ Não consegui carregar: ' + e.message, 'error');
        }
    }
    const ordemStatus = { aberto: 0, andamento: 1, encerrado: 2 };
    const lista = boloes.filter(b => b && (b.participantes || []).length)
        .sort((a, c) => (ordemStatus[_detStatus[a.id] || 'andamento'] - ordemStatus[_detStatus[c.id] || 'andamento'])
            || (a.titulo || '').localeCompare(c.titulo || '', 'pt-BR'));
    const atual = sel.value;
    const grupos = { aberto: [], andamento: [], encerrado: [] };
    for (const b of lista) {
        const r = _detResumoBolao(b);
        const extra = r.atrasados ? ` · ⚠ ${r.atrasados} em atraso` : '';
        (grupos[_detStatus[b.id] || 'andamento'] || grupos.andamento)
            .push(`<option value="${escapeHtml(b.id)}">${escapeHtml(b.titulo || b.id)} — ${(b.participantes || []).length} pessoa(s)${extra}</option>`);
    }
    sel.innerHTML = '<option value="">Selecione um bolão</option>' + Object.entries(grupos)
        .filter(([, ops]) => ops.length)
        .map(([st, ops]) => `<optgroup label="${_DET_STATUS[st]}">${ops.join('')}</optgroup>`).join('');
    if (_detPreSelecao && lista.some(b => b.id === _detPreSelecao)) sel.value = _detPreSelecao;
    else if (lista.some(b => b.id === atual)) sel.value = atual;
    else if (lista.length) sel.value = lista[0].id;
    _detPreSelecao = null;
    _detRenderizar();
}

// Abre os detalhes já num bolão (usado pelos quadros da Visão geral).
let _detPreSelecao = null;
function abrirDetalhesDoBolao(bolaoId) {
    _detPreSelecao = bolaoId;
    if (typeof irPara === 'function') irPara('boloes', 'situacao');
}

function _detBolaoAtual() {
    const id = document.getElementById('detBolao').value;
    return boloes.find(b => b.id === id) || null;
}

function _detRenderizar() {
    const cont = document.getElementById('detConteudo');
    const b = _detBolaoAtual();
    document.getElementById('detFerramentas').style.display = b ? '' : 'none';
    if (!b) {
        cont.innerHTML = '<div class="empty-state">Selecione um bolão para ver todos os detalhes</div>';
        _detItens = [];
        document.getElementById('detLista').innerHTML = '';
        return;
    }

    const r = _detResumoBolao(b);
    _detItens = r.pessoas;
    const status = _detStatus[b.id] || 'andamento';
    const loteria = ROTULO_LOTERIA[b.loteria] || b.loteria || '—';
    const pctPago = r.esperado > 0 ? Math.min(100, Math.round(r.pago / r.esperado * 100)) : 0;
    const livres = b.cotasTotais > 0 ? Math.max(0, b.cotasTotais - (b.cotasOcupadas || 0)) : null;
    const _nomesB = new Set(nomesCartoesDoBolao(b));  // v157
    const cartoesBolao = cartoes.filter(c => _nomesB.has(String(c.bolao || '').trim()));
    const concursos = [...new Set(cartoesBolao.map(c => c.concurso).filter(Boolean))].sort((x, y) => y - x);
    const pendSite = _inscPendentes.filter(x => x.bolaoDocId === b.id && x.status !== 'recusado');
    const pendInsc = pendSite.filter(x => x.tipo === 'inscricao');
    const pendPag = pendSite.filter(x => x.tipo === 'pagamento');
    const dataInicio = b.dataInicio ? b.dataInicio.split('-').reverse().join('/') : '';

    const infos = [
        `🎯 ${escapeHtml(loteria)}`,
        `${_DET_STATUS[status] || status}`,
        `💰 Cota ${_brl(b.valorPorCota || 0)}`,
        b.valorParcela > 0 ? `📆 ${b.parcelasTotal || '?'} parcela(s) de ${_brl(b.valorParcela)} por cota` : '',
        dataInicio ? `▶ Início ${escapeHtml(dataInicio)}` : '',
        b.dataLimite ? `⏰ Limite ${escapeHtml(String(b.dataLimite))}` : '',
    ].filter(Boolean).map(t => `<span class="det-info">${t}</span>`).join('');

    let parcelasTxt;
    if (r.semData) parcelasTxt = b.dataInicio === undefined
        ? 'Atrasos aparecem depois que o desktop publicar este bolão de novo'
        : '⚠ Data de início inválida no desktop: corrija para calcular atrasos';
    else parcelasTxt = textoParcelasJaVenceram(r.devidas, b.parcelasTotal);

    cont.innerHTML = `
        <div class="det-cabecalho">
            <div class="det-titulo">${escapeHtml(b.titulo || b.id)}</div>
            <div class="det-infos">${infos}</div>
        </div>
        <div class="det-kpis">
            <div class="det-kpi"><div class="det-kpi-num">${(b.participantes || []).length}</div><div class="det-kpi-rot">pessoas · ${_fmtCotas(r.cotas)} cota(s)</div></div>
            <div class="det-kpi"><div class="det-kpi-num">${b.cotasTotais > 0 ? `${b.cotasOcupadas || 0}/${b.cotasTotais}` : (b.cotasOcupadas || '—')}</div><div class="det-kpi-rot">cotas ocupadas${livres !== null ? ` · <strong>${livres} livre(s)</strong>` : ''}</div></div>
            <div class="det-kpi ok"><div class="det-kpi-num">${_brl(r.pago)}</div><div class="det-kpi-rot">pago de ${_brl(r.esperado)} (${pctPago}%)</div><div class="det-barra"><span style="width:${pctPago}%"></span></div></div>
            <div class="det-kpi ${r.atrasados ? 'alerta' : 'ok'}"><div class="det-kpi-num">${r.atrasados ? _brl(r.valorAtraso) : '✅'}</div><div class="det-kpi-rot">${r.atrasados ? `${r.atrasados} pessoa(s) em atraso` : 'ninguém em atraso'}</div></div>
        </div>
        <div class="det-linhas">
            <div>📆 ${parcelasTxt}</div>
            <div>💵 Falta receber até o fim do bolão: <strong>${_brl(r.aberto)}</strong> · ✅ ${r.quitados} quitado(s)</div>
            <div>🎫 ${cartoesBolao.length ? `${cartoesBolao.length} cartão(ões) cadastrado(s) · concurso(s) ${concursos.slice(0, 6).join(', ')}${concursos.length > 6 ? '…' : ''}` : 'Nenhum cartão cadastrado no site para este bolão'}</div>
            ${cartoesBolao.length ? `<div><button type="button" class="btn btn-primary btn-sm det-link-cartoes" data-id="${escapeHtml(b.id)}" onclick="copiarLinkCartoesBolao(this.dataset.id)">🔗 Copiar link dos cartões</button></div>` : ''}
            ${atalhosBolaoHtml(b, 'pessoas', r.atrasados)}
            ${pendSite.length ? `<div class="det-aviso">⏳ Aguardando o desktop: ${[
                pendInsc.length ? `${pendInsc.length} inscrição(ões) feita(s) no site (${pendInsc.map(x => escapeHtml(x.nome || '')).join(', ')}), que ainda não aparecem na lista` : '',
                pendPag.length ? `${pendPag.length} pagamento(s) lançado(s) no site, que já contam nos valores` : ''
            ].filter(Boolean).join(' · ')}</div>` : ''}
        </div>`;
    _detRenderizarLista();
}

function _detTextoSituacao(x) {
    if (x.quitado) return { chip: '<span class="insc-chip det-quitado">✅ Quitado</span>', det: '' };
    if (x.emAtraso) return {
        chip: '<span class="insc-chip recusado">⚠ Em atraso</span>',
        det: `Pagou ${String(x.pagas).replace('.', ',')} de ${x.devidas} parcela(s) que já venceram · em atraso <strong>${_brl(x.valor)}</strong>`
    };
    return {
        chip: '<span class="insc-chip importando">🟢 Em dia</span>',
        det: x.devidas ? `Pagou ${String(x.pagas).replace('.', ',')} de ${x.devidas} parcela(s) que já venceram` : ''
    };
}

function _detRenderizarLista() {
    const el = document.getElementById('detLista');
    if (!el) return;
    const busca = semAcento(document.getElementById('detBusca').value || '').toLowerCase().trim();
    const cont = {
        todos: _detItens.length,
        atraso: _detItens.filter(x => x.emAtraso).length,
        emdia: _detItens.filter(x => !x.emAtraso && !x.quitado).length,
        quitados: _detItens.filter(x => x.quitado).length,
    };
    document.querySelectorAll('.det-filtro').forEach(btn => {
        btn.classList.toggle('ativo', btn.dataset.filtro === _detFiltro);
        btn.textContent = `${btn.dataset.rotulo} (${cont[btn.dataset.filtro]})`;
    });
    const visiveis = _detItens.filter(x =>
        (_detFiltro === 'todos' || (_detFiltro === 'atraso' && x.emAtraso) || (_detFiltro === 'quitados' && x.quitado)
            || (_detFiltro === 'emdia' && !x.emAtraso && !x.quitado))
        && (!busca || semAcento(x.p.nome || '').toLowerCase().includes(busca) || _soDigitos(x.p.telefone).includes(_soDigitos(busca) || '§')));
    if (!visiveis.length) { el.innerHTML = '<div class="empty-state">Ninguém com esse filtro.</div>'; return; }

    const b = _detBolaoAtual();
    el.innerHTML = visiveis.map((x, i) => {
        const s = _detTextoSituacao(x);
        const tel = _soDigitos(x.p.telefone);
        const pct = x.quitado ? 100 : x.esperado > 0 ? Math.min(100, Math.round(x.pago / x.esperado * 100)) : 0;
        const hist = [...(x.p.historicoPagamentos || [])].sort(_compararDataBR);
        const histHtml = hist.map(h => `<div class="det-hist-linha"><span>📅 ${escapeHtml(h.data || '—')}${h.mesReferencia ? ` <span style="color:#94a3b8;">(ref. ${escapeHtml(h.mesReferencia)})</span>` : ''}</span><strong>${_brl(h.valor || 0)}</strong></div>`).join('');
        return `<div class="insc-item det-item${x.emAtraso ? ' atraso' : ''}">
            <div style="min-width:0; flex:1;">
                <div class="insc-item-titulo">${escapeHtml(x.p.nome || '—')}${s.chip}</div>
                <div class="insc-item-det">
                    ${tel ? `📞 ${escapeHtml(tel)} · ` : ''}🎟 ${_txtCotas(x.cotas)}${(x.p.cessoes || []).length ? ` · 🔀 ${escapeHtml(_txtCessoes(x.p))}` : ''}<br>
                    💵 Pagou <strong>${_brl(x.pago)}</strong>${x.quitado ? '' : ` de ${_brl(x.esperado)}`}${!x.quitado && x.esperado - x.pago > 0.009 ? ` · falta ${_brl(x.esperado - x.pago)}` : ''}
                    ${s.det ? `<br>${s.det}` : ''}
                    ${x.ultimo ? `<br>Último pagamento: ${escapeHtml(x.ultimo)}` : ''}
                    ${x.pendente ? `<br>⏳ Inclui ${_brl(x.pendente)} lançado no site, aguardando o desktop` : ''}
                </div>
                <div class="det-barra"><span style="width:${pct}%"></span></div>
                ${hist.length ? `<button type="button" class="insc-link det-hist-btn" data-i="${i}">📋 Ver ${hist.length} pagamento(s)</button><div class="det-hist" id="detHist${i}" style="display:none;">${histHtml}</div>` : ''}
            </div>
            <div class="cob-acoes">
                ${tel.length >= 10 ? `<button type="button" class="cob-btn whats" data-acao="whats" data-i="${i}">📲 ${x.emAtraso ? 'Cobrar' : 'WhatsApp'}</button>` : ''}
                ${x.emAtraso ? `<button type="button" class="cob-btn" data-acao="copiar" data-i="${i}">📋 Copiar cobrança</button>` : ''}
                ${!x.quitado ? `<button type="button" class="cob-btn" data-acao="pagar" data-i="${i}">💵 Pagamento</button>` : ''}
            </div>
        </div>`;
    }).join('');

    el.querySelectorAll('.det-hist-btn').forEach(btn => btn.addEventListener('click', () => {
        const alvo = document.getElementById('detHist' + btn.dataset.i);
        const abrir = alvo.style.display === 'none';
        alvo.style.display = abrir ? 'block' : 'none';
        btn.textContent = abrir ? '🙈 Ocultar pagamentos' : `📋 Ver ${alvo.children.length} pagamento(s)`;
    }));
    el.querySelectorAll('.cob-btn').forEach(btn => btn.addEventListener('click', () => {
        const x = visiveis[Number(btn.dataset.i)];
        if (!x) return;
        if (btn.dataset.acao === 'whats' && !x.emAtraso) {
            window.open(`https://wa.me/55${_soDigitos(x.p.telefone)}`, '_blank');
            return;
        }
        _detAcaoCobranca(btn.dataset.acao, { bolao: b, ...x });
    }));
}

async function _detAcaoCobranca(acao, it) {
    if (acao !== 'pagar' && _cobPix === null) {
        try {
            const doc = await db.collection('config_geral').doc('pix').get();
            _cobPix = doc.exists ? (doc.data().chave || '') : '';
        } catch (e) { _cobPix = ''; }
    }
    if (acao !== 'pagar' && _cobEnviadas === null) _cobEnviadas = {};
    await _cobAcao(acao, it);
}

function _detCopiarLista() {
    const b = _detBolaoAtual();
    if (!b || !_detItens.length) return;
    const r = _detResumoBolao(b);
    let t = `📋 *${b.titulo}*\n💰 Cota ${_brl(b.valorPorCota || 0)} · ${(b.participantes || []).length} participante(s) · ${_fmtCotas(r.cotas)} cota(s)\n\n`;
    _detItens.forEach((x, i) => {
        const icone = x.quitado ? '✅' : x.emAtraso ? '⚠️' : '🟢';
        t += `${i + 1}. ${icone} *${x.p.nome}* — ${_txtCotas(x.cotas)} — ${_brl(x.pago)} de ${_brl(x.esperado)}`
            + (x.emAtraso ? ` (em atraso ${_brl(x.valor)})` : '') + '\n';
    });
    t += `\n✅ ${r.quitados} quitado(s) · 🟢 ${_detItens.length - r.quitados - r.atrasados} em dia · ⚠️ ${r.atrasados} em atraso`;
    navigator.clipboard.writeText(t)
        .then(() => showToast('✅ Lista copiada! Já pode colar no WhatsApp.', 'success'))
        .catch(() => prompt('Copie a lista abaixo:', t));
}

// Chamado no fim de abrirInscricoes: abre direto "Pagar parcela" da pessoa
// escolhida na tela de Cobranças.
function _inscAplicarPreSelecao() {
    const pre = _inscPreSelecao;
    _inscPreSelecao = null;
    if (!pre) return;
    const aba = document.querySelector('.insc-aba[data-modo="pagamento"]');
    if (aba) aba.click();
    document.getElementById('inscBolao').value = pre.bolaoId;
    _inscPreencherParticipantes();
    const b = _inscBolaoSel();
    const idx = b ? (b.participantes || []).findIndex(p =>
        (pre.idLocal && p.idLocal === pre.idLocal) || (!pre.idLocal && _soDigitos(p.telefone) === pre.telefone)) : -1;
    if (idx >= 0) {
        document.getElementById('inscParticipante').value = String(idx);
        const p = b.participantes[idx];
        _inscSelecionarReservaPorTelefone(_soDigitos(p.telefone));
    }
    _inscAtualizar();
}

// ============================================
// CONFERÊNCIA CONSOLIDADA (v122) — pedido do usuário: com vários bolões
// no mesmo concurso, conferir todos de uma vez e ver um resultado por
// bolão (maior pontuação, prêmios por faixa) e a NOSSA PARTE em R$,
// pela fração de cotas de cada bolão da Caixa. Cotas e valores são
// GERENCIAIS: ficam em gerencial_cotas / gerencial_rateio, que só o admin
// lê (firestore.rules) — nada disso aparece no site público.
// ============================================

// Nome de bolão sem espaço sobrando ("Aleatório" e "Aleatório " são o mesmo).
// v137: link direto para os cartões de um bolão no site público. Pedido do
// usuário: quem clica já cai no concurso e no bolão certos, sem escolher
// nada (o site lê ?loteria=&concurso=&bolao= em aplicarSelecaoDaUrl).
// Mesma regra da tela Situação: o cartão é do bolão quando c.bolao é
// igual ao título. Leva ao concurso MAIS RECENTE do bolão, na loteria dele.
// O nome vai exatamente como está nos cartões, que é o mesmo nome que o
// índice público (montarIndiceCartoes) usa nas opções do site.
function linkCartoesDoBolao(b) {
    if (!b || !b.titulo) return null;
    const nomes = new Set(nomesCartoesDoBolao(b));  // v157
    let doBolao = cartoes.filter(c => nomes.has(String(c.bolao || '').trim()) && c.concurso && c.tipo);
    if (b.loteria) {
        const mesmaLoteria = doBolao.filter(c => c.tipo === b.loteria);
        if (mesmaLoteria.length) doBolao = mesmaLoteria;
    }
    if (!doBolao.length) return null;
    const ultimo = doBolao.reduce((m, c) => (parseInt(c.concurso, 10) > parseInt(m.concurso, 10) ? c : m));
    const base = new URL('./', window.location.href).href;
    const url = `${base}?loteria=${encodeURIComponent(ultimo.tipo)}&concurso=${encodeURIComponent(String(ultimo.concurso))}&bolao=${encodeURIComponent(ultimo.bolao)}`;
    return { url, concurso: String(ultimo.concurso), loteria: ultimo.tipo };
}

async function copiarLinkCartoesBolao(bolaoId) {
    const b = (boloes || []).find(x => x.id === bolaoId);
    const link = linkCartoesDoBolao(b);
    if (!link) {
        showToast('⚠️ Este bolão ainda não tem cartões cadastrados no site', 'warning');
        return;
    }
    const rotulo = `${ROTULO_LOTERIA[link.loteria] || link.loteria} · concurso ${link.concurso}`;
    try {
        await navigator.clipboard.writeText(link.url);
        showToast(`🔗 Link copiado (${rotulo}). Cole no WhatsApp`, 'success');
    } catch (error) {
        console.error('Erro ao copiar:', error);
        prompt(`Copie o link dos cartões (${rotulo}):`, link.url);
    }
}

function _nomeBolao(s) { return String(s || 'Sem Bolão').trim().replace(/\s+/g, ' ') || 'Sem Bolão'; }

// Mesma chave da importação/duplicados: números + trevos + mês.
function _chaveCartaoGerencial(c) {
    const nums = [...(c.numeros || [])].sort((a, b) => a - b).join(',');
    const trevos = c.trevos && c.trevos.length ? '|' + [...c.trevos].sort((a, b) => a - b).join(',') : '';
    return nums + trevos + (c.mesSorte ? '|m' + c.mesSorte : '');
}

// Hash curto e estável (cyrb53) — só pra nomear o documento do grupo.
function _hashTexto(str) {
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) {
        const ch = str.charCodeAt(i);
        h1 = Math.imul(h1 ^ ch, 2654435761);
        h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

function _idGrupoCotas(loteria, concurso, chaves, total) {
    const ordenadas = [...new Set(chaves)].sort();
    return `${loteria}_${concurso}_${_hashTexto(ordenadas.join(';') + '#' + total)}`;
}

// 1 grupo = 1 bolão da Caixa (mesmos jogos, mesmo total de cotas). Cada
// recibo soma as suas cotas em `recibos` (chave = número da cota do
// recibo), então importar o mesmo PDF 2x não conta 2x, e 2 recibos do
// mesmo bolão somam 2/35.
// v162: `bolao` = bolão em que o recibo foi cadastrado (bolaoRecibo[recibo]).
// O mesmo bolão da Caixa pode ter cotas compradas para bolões nossos
// diferentes (caso real: Mega 3100, 47 jogos); cada bolão usa só as suas.
async function gerencialRegistrarGrupo(loteria, concurso, chaves, cotas, chaveRecibo = null, loterica = null, bolao = null) {
    const ordenadas = [...new Set(chaves)].sort();
    const id = _idGrupoCotas(loteria, concurso, ordenadas, cotas.total);
    const recibo = chaveRecibo || (cotas.numero ? 'cota' + cotas.numero : 'r' + _hashTexto(ordenadas.join(';')));
    const doc = {
        loteria, concurso: String(concurso), chaves: ordenadas, cotasTotal: cotas.total,
        recibos: { [recibo]: cotas.nossas }, atualizadoEm: new Date().toISOString()
    };
    if (loterica) doc.loterica = loterica;  // v123
    if (bolao) doc.bolaoRecibo = { [recibo]: _nomeBolao(bolao) };  // v162
    await db.collection('gerencial_cotas').doc(id).set(doc, { merge: true });
}

async function gerencialSalvarRateio(loteria, concurso, listaRateio) {
    if (!Array.isArray(listaRateio) || !listaRateio.length) return null;
    const faixas = listaRateio.map(r => ({ faixa: Number(r.faixa), descricao: String(r.descricaoFaixa || ''), valor: Number(r.valorPremio) || 0 }));
    await db.collection('gerencial_rateio').doc(`${loteria}_${concurso}`).set({
        loteria, concurso: String(concurso), faixas, atualizadoEm: new Date().toISOString()
    });
    return faixas;
}

// Faixas oficiais (mesmo texto da API da Caixa) — usadas pra contar os
// prêmios mesmo sem o rateio (valor) disponível.
const FAIXAS_PADRAO_LOTERIA = {
    mega: ['6 acertos', '5 acertos', '4 acertos'],
    lotofacil: ['15 acertos', '14 acertos', '13 acertos', '12 acertos', '11 acertos'],
    quina: ['5 acertos', '4 acertos', '3 acertos', '2 acertos'],
    maismilionaria: ['6 acertos + 2 trevos', '6 acertos + 1 ou nenhum trevo', '5 acertos + 2 trevos', '5 acertos + 1 ou nenhum trevo',
        '4 acertos + 2 trevos', '4 acertos + 1 ou nenhum trevo', '3 acertos + 2 trevos', '3 acertos + 1 trevo', '2 acertos + 2 trevos', '2 acertos + 1 trevo'],
    diadesorte: ['7 acertos', '6 acertos', '5 acertos', '4 acertos', 'Mês da Sorte'],
    duplasena: ['6 acertos', '5 acertos', '4 acertos', '3 acertos', '6 acertos', '5 acertos', '4 acertos', '3 acertos'],
};
const DEZENAS_SORTEADAS = { mega: 6, lotofacil: 15, quina: 5, maismilionaria: 6, diadesorte: 7, duplasena: 6 };
const NOME_FAIXA_ACERTOS = { 6: 'Sena', 5: 'Quina', 4: 'Quadra', 3: 'Terno', 2: 'Duque' };

function _comb(n, k) { return (k < 0 || n < 0 || k > n) ? 0 : combinacaoAdmin(n, k); }

// Lista de faixas → { faixa, valor, acertos, trevos, mes, sorteio, rotulo }.
function _faixasConsolidado(loteria, faixasRateio) {
    const base = (faixasRateio && faixasRateio.length)
        ? faixasRateio
        : (FAIXAS_PADRAO_LOTERIA[loteria] || []).map((d, i) => ({ faixa: i + 1, descricao: d, valor: null }));
    return base.map(f => {
        const desc = String(f.descricao || '');
        const mes = /m[eê]s/i.test(desc);
        const acertos = mes ? null : parseInt((desc.match(/(\d+)\s*acerto/i) || [])[1], 10);
        let trevos = null;
        if (loteria === 'maismilionaria') {
            if (/1\s+ou\s+nenhum/i.test(desc)) trevos = [0, 1];
            else { const m = desc.match(/(\d)\s*trevo/i); trevos = m ? [parseInt(m[1], 10)] : [0, 1, 2]; }
        }
        const sorteio = loteria === 'duplasena' && Number(f.faixa) > 4 ? 2 : 1;
        let rotulo;
        if (mes) rotulo = 'Mês da Sorte';
        else if (loteria === 'lotofacil' || loteria === 'diadesorte') rotulo = `${acertos} pontos`;
        else if (loteria === 'maismilionaria') rotulo = `${acertos}${trevos.length === 1 ? ` + ${trevos[0]} trevo${trevos[0] === 1 ? '' : 's'}` : ' + 0/1 trevo'}`;
        else rotulo = NOME_FAIXA_ACERTOS[acertos] || `${acertos} acertos`;
        if (loteria === 'duplasena') rotulo += ` ${sorteio}º`;
        return { faixa: Number(f.faixa), valor: f.valor === null || f.valor === undefined ? null : Number(f.valor), acertos, trevos, mes, sorteio, rotulo };
    });
}

// Quantos prêmios (apostas simples) um cartão rende numa faixa.
function _qtdFaixaCartao(loteria, c, res, f) {
    const nums = c.numeros || [];
    const n = nums.length, K = DEZENAS_SORTEADAS[loteria] || 6;
    if (f.mes) return (res.mesSorte && c.mesSorte === res.mesSorte) ? _comb(n, K) : 0;
    const sorteados = f.sorteio === 2 ? (res.numeros2 || []) : (res.numeros || []);
    if (!sorteados.length || !(f.acertos >= 0)) return 0;
    const a = nums.filter(x => sorteados.includes(x)).length;
    let q = _comb(a, f.acertos) * _comb(n - a, K - f.acertos);
    if (f.trevos) {
        const t = (c.trevos || []).length;
        const ta = (c.trevos || []).filter(x => (res.trevos || []).includes(x)).length;
        q *= f.trevos.reduce((s, b) => s + _comb(ta, b) * _comb(t - ta, 2 - b), 0);
    }
    return q;
}

// Melhor pontuação de um cartão: { pontos, ordem, rotulo }.
function _melhorPontuacaoCartao(loteria, c, res) {
    const nums = c.numeros || [];
    const h = s => nums.filter(x => (s || []).includes(x)).length;
    if (loteria === 'duplasena') {
        const a1 = h(res.numeros), a2 = h(res.numeros2);
        const a = Math.max(a1, a2);
        return { pontos: a, ordem: a, rotulo: `${a} acertos (${a2 > a1 ? '2º' : '1º'} sorteio)` };
    }
    const a = h(res.numeros);
    if (loteria === 'maismilionaria') {
        const t = (c.trevos || []).filter(x => (res.trevos || []).includes(x)).length;
        return { pontos: a, ordem: a * 10 + t, rotulo: `${a} acertos + ${t} trevo${t === 1 ? '' : 's'}` };
    }
    if (loteria === 'diadesorte') {
        const mes = !!(res.mesSorte && c.mesSorte === res.mesSorte);
        return { pontos: a, ordem: a * 10 + (mes ? 1 : 0), rotulo: `${a} pontos${mes ? ' + mês' : ''}` };
    }
    if (loteria === 'lotofacil') return { pontos: a, ordem: a, rotulo: `${a} pontos` };
    return { pontos: a, ordem: a, rotulo: `${a} acertos${NOME_FAIXA_ACERTOS[a] && a >= (loteria === 'quina' ? 2 : 4) ? ` (${NOME_FAIXA_ACERTOS[a].toUpperCase()})` : ''}` };
}

// Fração nossa de cada cartão: exclusivo = 1; cota = nossas/total do
// grupo (gerencial_cotas); cota sem grupo = null (desconhecida — fica fora
// da nossa parte em vez de mostrar valor errado).
function _mapaFracaoCotas(grupos, loteria, concurso) {
    const mapa = new Map();
    for (const g of grupos || []) {
        if (g.loteria !== loteria || String(g.concurso) !== String(concurso) || !(g.cotasTotal > 0)) continue;
        const nossas = Object.values(g.recibos || {}).reduce((s, v) => s + (Number(v) || 0), 0);
        // v162: cotas de cada bolão nosso, quando o recibo diz de qual bolão é
        let porBolao = null;
        if (g.bolaoRecibo && typeof g.bolaoRecibo === 'object') {
            porBolao = new Map();
            for (const [rec, q] of Object.entries(g.recibos || {})) {
                const b = g.bolaoRecibo[rec];
                if (b) porBolao.set(_nomeBolao(b), (porBolao.get(_nomeBolao(b)) || 0) + (Number(q) || 0));
            }
        }
        for (const ch of g.chaves || []) mapa.set(ch, { nossas, total: g.cotasTotal, fracao: nossas / g.cotasTotal, loterica: g.loterica || null, porBolao });
    }
    return mapa;
}

// Consolidação pura (testável): cartões do concurso + resultado + faixas
// com valor + grupos de cotas → resumo por bolão e total.
function consolidarConcurso(loteria, cartoesConcurso, res, faixasRateio, grupos, concurso) {
    const faixas = _faixasConsolidado(loteria, faixasRateio);
    const fracoes = _mapaFracaoCotas(grupos, loteria, concurso);
    // v162: jogo de cota que aparece em mais de um bolão nosso no concurso.
    // Cada bolão usa só as próprias cotas (bolaoRecibo); sem essa informação,
    // a parte fica "sem cotas" em vez de somar as cotas do grupo inteiro em
    // cada bolão (antes contava em dobro).
    const bolsDaChave = new Map();
    for (const c of cartoesConcurso) {
        if (c.tipoParticipacao !== 'cota') continue;
        const ch = _chaveCartaoGerencial(c);
        if (!bolsDaChave.has(ch)) bolsDaChave.set(ch, new Set());
        bolsDaChave.get(ch).add(_nomeBolao(c.bolao));
    }
    const fracaoDoCartao = c => {
        const ch = _chaveCartaoGerencial(c);
        const fr = fracoes.get(ch);
        if (!fr) return null;
        if ((bolsDaChave.get(ch) || new Set()).size <= 1) return fr;
        const n = fr.porBolao ? fr.porBolao.get(_nomeBolao(c.bolao)) : undefined;
        return n > 0 ? { ...fr, nossas: n, fracao: n / fr.total } : null;
    };
    const porBolao = new Map();
    const novoResumo = nome => ({ nome, cartoes: 0, melhor: null, faixas: {}, bruto: 0, nossa: 0, semCota: [], valorIndisponivel: false, melhorCartao: null });
    const total = novoResumo('TOTAL');
    const premiados = [];  // v145: cada cartão que paga algo (pra resgatar na Caixa)
    for (const c of cartoesConcurso) {
        const nome = _nomeBolao(c.bolao);
        if (!porBolao.has(nome)) porBolao.set(nome, novoResumo(nome));
        const b = porBolao.get(nome);
        const melhor = _melhorPontuacaoCartao(loteria, c, res);
        let bruto = 0;
        const qtds = {};
        for (const f of faixas) {
            const q = _qtdFaixaCartao(loteria, c, res, f);
            if (!q) continue;
            qtds[f.faixa] = q;
            if (f.valor === null || f.valor <= 0) { b.valorIndisponivel = true; total.valorIndisponivel = true; }
            else bruto += q * f.valor;
        }
        const ehCota = c.tipoParticipacao === 'cota';
        const fr = ehCota ? fracaoDoCartao(c) : { fracao: 1 };
        if (Object.keys(qtds).length) {
            const premios = faixas.filter(f => qtds[f.faixa]).map(f => ({ rotulo: f.rotulo, qtd: qtds[f.faixa], valor: f.valor }));
            premiados.push({
                cartao: c, bolao: nome, melhor, premios, bruto: Math.round(bruto * 100) / 100,
                // v149: nossa parte do prêmio deste cartão (o que cai na conta ao sacar).
                // Exclusivo = tudo; cota = prêmio × nossas cotas ÷ cotas do bolão; sem cotas registradas = null.
                nossa: fr ? Math.round(bruto * fr.fracao * 100) / 100 : null,
                cotas: ehCota && fr ? { nossas: fr.nossas, total: fr.total } : null,
                valorIndisponivel: Object.keys(qtds).some(fx => { const f = faixas.find(x => String(x.faixa) === String(fx)); return !f || f.valor === null || f.valor <= 0; }),
                loterica: (c.recibo && c.recibo.loterica) || (fr && fr.loterica) || null
            });
        }
        for (const r of [b, total]) {
            r.cartoes++;
            if (!r.melhor || melhor.ordem > r.melhor.ordem) { r.melhor = melhor; r.melhorCartao = c; }
            for (const [fx, q] of Object.entries(qtds)) r.faixas[fx] = (r.faixas[fx] || 0) + q;
            r.bruto += bruto;
            if (fr) r.nossa += bruto * fr.fracao;
            else r.semCota.push(c);
        }
    }
    const arred = r => { r.bruto = Math.round(r.bruto * 100) / 100; r.nossa = Math.round(r.nossa * 100) / 100; return r; };
    const boloes = [...porBolao.values()].map(arred)
        .sort((x, y) => (y.melhor ? y.melhor.ordem : -1) - (x.melhor ? x.melhor.ordem : -1) || y.nossa - x.nossa || y.bruto - x.bruto || x.nome.localeCompare(y.nome, 'pt-BR'));
    // v145: agrupados por bolão (mesma ordem do ranking) e, dentro do
    // bolão, pela data/hora da compra — sem data vão pro fim.
    const ordemBolao = new Map(boloes.map((b, i) => [b.nome, i]));
    premiados.sort((x, y) => (ordemBolao.get(x.bolao) - ordemBolao.get(y.bolao))
        || (() => { const a = _chaveDataCartao(x.cartao) || '~', b = _chaveDataCartao(y.cartao) || '~'; return a < b ? -1 : a > b ? 1 : 0; })()
        || (y.melhor.ordem - x.melhor.ordem));
    return { faixas, boloes, total: arred(total), premiados };
}

// ---------------- Tela ----------------
let _consVisivel = false;
let _consCache = { loteria: null, resultados: {}, grupos: [] };

function mostrarVisaoConferencia(visao) {
    _consVisivel = visao === 'consolidado';
    document.getElementById('painelConferencia').style.display = _consVisivel ? 'none' : 'flex';
    document.getElementById('painelConsolidado').style.display = _consVisivel ? 'block' : 'none';
    document.querySelectorAll('.conf-visao-btn').forEach(b => b.classList.toggle('ativo', b.dataset.visao === visao));
    if (_consVisivel) abrirConsolidado(true);
}

async function abrirConsolidado(recarregar = false) {
    const loteria = loteriaFiltroConferencia;
    const cont = document.getElementById('consConteudo');
    const sel = document.getElementById('consConcurso');
    if (!cont || !sel) return;
    if (recarregar || _consCache.loteria !== loteria) {
        cont.innerHTML = '<div class="empty-state">Carregando...</div>';
        const resultados = {}; let grupos = [];
        try {
            const [snapR, snapG] = await Promise.all([
                db.collection('resultados_conferidos').where('loteria', '==', loteria).get(),
                db.collection('gerencial_cotas').where('loteria', '==', loteria).get()
            ]);
            snapR.forEach(d => { const x = d.data(); if (x.conferido === true) resultados[x.concurso] = x; });
            snapG.forEach(d => grupos.push(d.data()));
        } catch (e) {
            console.error('Erro ao carregar a conferência consolidada:', e);
            showToast('❌ Não consegui carregar: ' + e.message, 'error');
        }
        const nomesLot = {};  // v145: nome das lotéricas no painel de premiados
        try { (await db.collection('gerencial_lotericas').get()).forEach(d => { nomesLot[d.id] = (d.data() || {}).nome || ''; }); }
        catch (e) { console.warn('Nomes das lotéricas não carregados:', e); }
        _consCache = { loteria, resultados, grupos, nomesLot };
    }
    const concursos = [...new Set(cartoes.filter(c => c.tipo === loteria).map(c => c.concurso))].filter(Boolean)
        .sort((x, y) => parseInt(y, 10) - parseInt(x, 10));
    const atual = sel.value;
    sel.innerHTML = concursos.length ? concursos.map(cc => {
        const nb = new Set(cartoes.filter(c => c.tipo === loteria && c.concurso === cc).map(c => _nomeBolao(c.bolao))).size;
        const st = _consCache.resultados[cc] ? (_consCache.resultados[cc].publicado ? '✅' : '🔒') : '⏳';
        return `<option value="${escapeHtml(String(cc))}">${st} Concurso ${escapeHtml(String(cc))} · ${nb} ${nb === 1 ? 'bolão' : 'bolões'}</option>`;
    }).join('') : '<option value="">Nenhum concurso</option>';
    if (concursos.includes(atual)) sel.value = atual;
    const pendentes = concursos.filter(cc => !_consCache.resultados[cc]);
    const btnTodos = document.getElementById('btnConsConferirPendentes');
    btnTodos.textContent = `✅ Conferir todos os pendentes (${pendentes.length})`;
    btnTodos.disabled = !pendentes.length;
    await _consRenderizar();
}

async function _consRenderizar() {
    const loteria = loteriaFiltroConferencia;
    const concurso = document.getElementById('consConcurso').value;
    const cont = document.getElementById('consConteudo');
    if (!concurso) { cont.innerHTML = '<div class="empty-state">Nenhum cartão cadastrado nesta loteria.</div>'; return; }
    const doConcurso = cartoes.filter(c => c.tipo === loteria && c.concurso === concurso);
    const res = _consCache.resultados[concurso];
    const nBoloes = new Set(doConcurso.map(c => _nomeBolao(c.bolao))).size;
    if (!res) {
        cont.innerHTML = `<div class="insc-status alerta">⏳ Concurso ${escapeHtml(concurso)} ainda não conferido · ${nBoloes} ${nBoloes === 1 ? 'bolão' : 'bolões'} · ${doConcurso.length} cartões</div>
            <button type="button" class="btn btn-warning btn-block" id="btnConsConferir">✅ CONFERIR ${nBoloes > 1 ? `OS ${nBoloes} BOLÕES` : 'AGORA'}</button>`;
        document.getElementById('btnConsConferir').onclick = async (e) => {
            await conferirComoAdmin(loteria, concurso, e.target);
            await abrirConsolidado(true);
        };
        return;
    }

    // Rateio (gerencial): grava na hora de conferir; se faltar (concurso
    // conferido antes da v122), busca na Caixa e guarda.
    let faixasRateio = null;
    try {
        const doc = await db.collection('gerencial_rateio').doc(`${loteria}_${concurso}`).get();
        if (doc.exists) faixasRateio = doc.data().faixas;
        else {
            const api = { mega: 'megasena' }[loteria] || loteria;
            const resp = await fetch(`https://servicebus2.caixa.gov.br/portaldeloterias/api/${api}/${concurso}`);
            if (resp.ok) faixasRateio = await gerencialSalvarRateio(loteria, concurso, (await resp.json()).listaRateioPremio);
        }
    } catch (e) { console.warn('Rateio indisponível:', e); }

    const r = consolidarConcurso(loteria, doConcurso, res, faixasRateio, _consCache.grupos, concurso);
    const brl = v => _brl(v);
    const faixasComPremio = (resumo) => r.faixas.filter(f => resumo.faixas[f.faixa]).map(f => `<span class="cons-chip">${resumo.faixas[f.faixa]} × ${escapeHtml(f.rotulo)}</span>`).join('') || '<span class="cons-chip vazio">nenhum prêmio</span>';
    const linhaValores = (x) => `<div class="cons-valores">
            <span>Prêmio dos bolões da Caixa: <strong>${brl(x.bruto)}</strong></span>
            <span class="cons-nossa">💰 Nossa parte: <strong>${brl(x.nossa)}</strong></span></div>
        ${x.semCota.length ? `<div class="cons-aviso">⚠ ${x.semCota.length} cartão(ões) de cota sem as cotas informadas — fora da nossa parte</div>` : ''}
        ${x.valorIndisponivel ? `<div class="cons-aviso">⚠ Alguma faixa premiada está sem valor no rateio da Caixa (prêmio acumulado ou ainda não divulgado)</div>` : ''}`;
    const campeao = r.boloes[0];
    const sorteadosTxt = `${(res.numeros || []).map(n => String(n).padStart(2, '0')).join(' ')}${res.numeros2 ? ` · 2º sorteio: ${res.numeros2.map(n => String(n).padStart(2, '0')).join(' ')}` : ''}${res.trevos ? ` · trevos ${res.trevos.join(' ')}` : ''}${res.mesSorte ? ` · mês ${nomeMesSorte(res.mesSorte)}` : ''}`;

    cont.innerHTML = `
        <div class="cons-topo">
            <div class="cons-sorteados">🔢 ${res.numeros2 ? '1º sorteio: ' : ''}${escapeHtml(sorteadosTxt)}</div>
            ${campeao && campeao.melhor ? `<div class="cons-campeao">🏆 Melhor do concurso: <strong>${escapeHtml(campeao.nome)}</strong> — ${escapeHtml(campeao.melhor.rotulo)}</div>` : ''}
            <div class="cons-total">
                <div class="cons-total-tit">TOTAL · ${r.boloes.length} ${r.boloes.length === 1 ? 'bolão' : 'bolões'} · ${r.total.cartoes} cartões</div>
                <div class="cons-chips">${faixasComPremio(r.total)}</div>
                ${linhaValores(r.total)}
            </div>
            <div class="cons-acoes">
                ${res.publicado ? '<span class="insc-chip importando">✅ Publicado</span>' : '<button type="button" class="btn btn-sm" id="btnConsPublicar" style="background:#0071e3;color:#fff;">📢 Publicar pro público</button>'}
                <button type="button" class="btn btn-success btn-sm" id="btnConsCopiar">📱 Copiar resumo</button>
            </div>
        </div>
        ${painelPremiadosHtml(loteria, res, r, _consCache.nomesLot || {})}
        ${r.boloes.map((b, i) => `
            <div class="cons-bolao${i === 0 && b.melhor && b.melhor.pontos > 0 ? ' campeao' : ''}">
                <div class="cons-bolao-cab">
                    <span class="cons-pos">${i + 1}º</span>
                    <strong class="cons-nome">${escapeHtml(b.nome)}</strong>
                    <span class="cons-melhor">${escapeHtml(b.melhor ? b.melhor.rotulo : '—')}</span>
                </div>
                <div class="cons-sub">${b.cartoes} cartão(ões)</div>
                <div class="cons-chips">${faixasComPremio(b)}</div>
                ${linhaValores(b)}
                <div class="cons-bolao-acoes">
                    <button type="button" class="insc-link" data-cons-ver="${i}">🔎 Ver melhor cartão</button>
                    ${b.semCota.length ? `<button type="button" class="insc-link" data-cons-cotas="${i}">🎟 Informar cotas</button>` : ''}
                </div>
                <div class="cons-detalhe" id="consDet${i}" style="display:none;"></div>
            </div>`).join('')}`;

    const btnPub = document.getElementById('btnConsPublicar');
    if (btnPub) btnPub.onclick = async () => { await publicarResultado(loteria, concurso, btnPub); await abrirConsolidado(true); };
    document.getElementById('btnConsCopiar').onclick = () => _consCopiar(loteria, concurso, res, r);
    cont.querySelectorAll('[data-cons-ver]').forEach(btn => btn.onclick = () => {
        const i = Number(btn.dataset.consVer), el = document.getElementById('consDet' + i);
        const abrir = el.style.display === 'none';
        if (abrir && !el.innerHTML) el.innerHTML = melhorResultadoAdminHtml(loteria, concurso, res, r.boloes[i].nome);
        el.style.display = abrir ? 'block' : 'none';
        btn.textContent = abrir ? '🙈 Ocultar' : '🔎 Ver melhor cartão';
    });
    cont.querySelectorAll('[data-cons-cotas]').forEach(btn => btn.onclick = () => _consInformarCotas(loteria, concurso, r.boloes[Number(btn.dataset.consCotas)]));
    cont.querySelectorAll('[data-prem-data]').forEach(btn => btn.onclick = () => informarDataReciboManual(btn.dataset.premData));
    const btnCopPrem = document.getElementById('btnPremCopiar');
    if (btnCopPrem) btnCopPrem.onclick = () => _copiarListaPremiados(loteria, concurso, r, _consCache.nomesLot || {});
    const btnEnv = document.getElementById('btnPremEnviarCaixa');
    if (btnEnv) btnEnv.onclick = () => _enviarNossaParteDesktop(loteria, concurso, res, r, btnEnv);
}

// v152: a "nossa parte a sacar" do concurso vai pra fila premiacoes_pendentes
// com id fixo (conf_<loteria>_<concurso>): o programa do computador importa
// uma vez só (origem_doc_id) e, ao abrir, pergunta como lançar na Caixa.
function nossaParteConcurso(r) {
    const lista = (r && r.premiados) || [];
    return {
        soma: Math.round(lista.reduce((s, p) => s + (p.nossa || 0), 0) * 100) / 100,
        faltam: lista.filter(p => p.nossa === null || p.nossa === undefined).length,
        cartoes: lista.length
    };
}

async function _enviarNossaParteDesktop(loteria, concurso, res, r, btn) {
    const { soma, faltam, cartoes } = nossaParteConcurso(r);
    if (!(soma > 0)) return;
    const nome = `${ROTULO_LOTERIA[loteria] || loteria} ${concurso}`;
    if (!confirm(`Enviar a nossa parte de ${nome} (${_brl(soma)}) para o programa do computador?\n\n`
        + 'Ela entra em Premiações e, ao abrir, o programa pergunta como lançar na Caixa por Loteria.'
        + (faltam ? `\n\n⚠️ ${faltam} cartão(ões) sem cotas registradas ficam de fora desse valor.` : '')
        + '\n\nNão registre este mesmo prêmio de novo na aba Premiações.')) return;
    const ref = db.collection('premiacoes_pendentes').doc(`conf_${loteria}_${concurso}`);
    btn.disabled = true;
    try {
        if ((await ref.get()).exists) { showToast('ℹ️ Este prêmio já está na fila, esperando o computador abrir.', 'warning'); return; }
        await ref.set({
            bolaoNome: '', loteria, concurso: String(concurso), dataSorteio: (res && res.dataSorteio) || '',
            valorPremio: soma, descricao: `Nossa parte · ${cartoes} cartão(ões) premiado(s)`,
            criadoEm: new Date().toISOString(), origem: 'conferencia'
        });
        showToast('✅ Enviado! O computador recebe ao abrir (ou em "Verificar Prêmios do Site").', 'success');
    } catch (e) {
        console.error('Erro ao enviar a nossa parte:', e);
        showToast('❌ Não consegui enviar: ' + e.message, 'error');
    } finally { btn.disabled = false; }
}

// v149: bloco da direita do cartão premiado — NOSSA PARTE grande, prêmio do cartão embaixo.
function _nossaParteHtml(p) {
    if (p.valorIndisponivel && !(p.bruto > 0)) return `<div class="prem-nossa"><div class="pn-falta">valor do prêmio ainda não divulgado</div></div>`;
    const total = p.bruto > 0 ? `<div class="pn-total">prêmio do cartão ${_brl(p.bruto)}${p.valorIndisponivel ? ' + faixa sem valor' : ''}</div>` : '';
    if (p.nossa === null || p.nossa === undefined) {
        return `<div class="prem-nossa"><div class="pn-falta">nossa parte: faltam as cotas do recibo</div>${total}</div>`;
    }
    const quem = p.cotas ? `${p.cotas.nossas} de ${p.cotas.total} cotas` : 'cartão inteiro nosso';
    return `<div class="prem-nossa"><div class="pn-rot">NOSSA PARTE · ${quem}</div><div class="pn-valor">${_brl(p.nossa)}</div>${total}</div>`;
}

// v145: painel "cartões premiados — para resgatar na Caixa". Letra grande,
// 1 bloco por bolão, cartões em ordem de data/hora da compra.
function painelPremiadosHtml(loteria, res, r, nomesLot) {
    const lista = r.premiados || [];
    if (!lista.length) return '';
    const sorteados = new Set([...(res.numeros || []), ...(res.numeros2 || [])]);
    const trevosSort = new Set(res.trevos || []);
    const porBolao = [];
    lista.forEach(p => {
        let g = porBolao.find(x => x.nome === p.bolao);
        if (!g) porBolao.push(g = { nome: p.bolao, itens: [] });
        g.itens.push(p);
    });
    const dataHora = (d, h) => d ? `${escapeHtml(d)}${h ? ` <span class="prem-hora">${escapeHtml(h)}</span>` : ''}` : '<span class="prem-falta">—</span>';
    const cartaoHtml = (p, i) => {
        const c = p.cartao, rec = c.recibo;
        const lot = p.loterica ? rotuloLoterica(p.loterica, nomesLot) : null;
        return `<div class="prem-cartao">
            <div class="prem-cab"><span class="prem-num">${i + 1}</span>
                <span class="prem-premios">${p.premios.map(x => `${x.qtd} × ${escapeHtml(x.rotulo)}`).join(' · ')}</span>
                ${_nossaParteHtml(p)}</div>
            ${rec ? `<div class="prem-datas">
                <div><div class="prem-rot">DATA DA COMPRA</div><div class="prem-dh">${dataHora(rec.dataCompra, rec.horaCompra)}</div></div>
                <div><div class="prem-rot">DATA DA APOSTA</div><div class="prem-dh">${dataHora(rec.dataAposta, rec.horaAposta)}</div></div>
            </div>` : (() => { const imp = dataImportacaoCartao(c); return imp ? `<div class="prem-datas">
                <div><div class="prem-rot">DATA DA IMPORTAÇÃO</div><div class="prem-dh">${dataHora(imp.data, imp.hora)}</div></div>
            </div>` : ''; })()}
            <div class="prem-info">${[lot ? `🏪 ${escapeHtml(lot)}` : '', rec && rec.cota ? `🎟 cota ${escapeHtml(rec.cota)}` : '',
                `Cartão #${escapeHtml(c.id ? c.id.slice(-6) : '???')}`, `${(c.numeros || []).length} dezenas`,
                rec && rec.manual ? '<em>data informada à mão</em>' : ''].filter(Boolean).join(' · ')} <button type="button" class="insc-link" data-prem-data="${escapeHtml(c.id || '')}" title="Informar/corrigir data da compra">✏️</button></div>
            <div class="prem-dezenas">${(c.numeros || []).map(n => `<span class="prem-bola${sorteados.has(n) ? ' acerto' : ''}">${String(n).padStart(2, '0')}</span>`).join('')}
                ${(c.trevos || []).map(t => `<span class="prem-bola trevo${trevosSort.has(t) ? ' acerto' : ''}">🍀${t}</span>`).join('')}</div>
        </div>`;
    };
    return `<div class="prem-painel">
        <div class="prem-titulo">🏆 CARTÕES PREMIADOS — PARA RESGATAR NA CAIXA</div>
        ${(() => {
            const soma = lista.reduce((s, p) => s + (p.nossa || 0), 0);
            const faltam = lista.filter(p => p.nossa === null || p.nossa === undefined).length;
            return soma > 0 ? `<div class="prem-total-nossa">Nossa parte: ${_brl(Math.round(soma * 100) / 100)} <span>a sacar${faltam ? ` · fora ${faltam} cartão(ões) sem cotas registradas` : ''}</span></div>` : '';
        })()}
        <div class="prem-resumo">${lista.length} ${lista.length === 1 ? 'cartão premiado' : 'cartões premiados'} em ${porBolao.length} ${porBolao.length === 1 ? 'bolão' : 'bolões'} · ordenados pela data/hora da compra · dezenas sorteadas em verde
</div>
        <button type="button" class="btn btn-secondary btn-sm" id="btnPremCopiar">📋 Copiar lista de resgate</button>
        ${lista.some(p => p.nossa > 0) ? '<button type="button" class="btn btn-success btn-sm" id="btnPremEnviarCaixa">📤 Enviar nossa parte para o computador</button>' : ''}
        ${porBolao.map(g => `<div class="prem-bolao">
            <div class="prem-bolao-nome">${escapeHtml(g.nome)} <span>· ${g.itens.length} ${g.itens.length === 1 ? 'cartão' : 'cartões'}</span></div>
            ${g.itens.map(cartaoHtml).join('')}
        </div>`).join('')}
    </div>`;
}

function _copiarListaPremiados(loteria, concurso, r, nomesLot) {
    let t = `🏆 Cartões premiados — ${(ROTULO_LOTERIA[loteria] || loteria).toUpperCase()} ${concurso}\n`;
    let atual = null;
    (r.premiados || []).forEach(p => {
        if (p.bolao !== atual) { atual = p.bolao; t += `\n*${p.bolao}*\n`; }
        const rec = p.cartao.recibo;
        const imp = rec ? null : dataImportacaoCartao(p.cartao);
        t += `• ${p.premios.map(x => `${x.qtd} × ${x.rotulo}`).join(', ')}`;
        t += rec ? ` — compra ${rec.dataCompra || '?'} ${rec.horaCompra || ''} · aposta ${rec.dataAposta || '?'} ${rec.horaAposta || ''}`.replace(/\s+·/g, ' ·') : imp ? ` — importado em ${imp.data} ${imp.hora}` : '';
        if (p.loterica) t += ` · ${rotuloLoterica(p.loterica, nomesLot)}`;
        if (rec && rec.cota) t += ` · cota ${rec.cota}`;
        if (p.nossa !== null && p.nossa !== undefined) t += ` · NOSSA PARTE ${_brl(p.nossa)}${p.bruto > 0 ? ` (prêmio ${_brl(p.bruto)})` : ''}`;
        t += ` · ${(p.cartao.numeros || []).map(n => String(n).padStart(2, '0')).join(' ')}\n`;
    });
    navigator.clipboard.writeText(t)
        .then(() => showToast('✅ Lista de resgate copiada!', 'success'))
        .catch(() => prompt('Copie a lista abaixo:', t));
}

// v145: data/hora à mão (cartão cadastrado sem PDF). Valida o formato.
function normalizarDataHoraRecibo(txt) {
    const m = String(txt || '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
    if (!m) return null;
    const [dd, mm, aa] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const dt = new Date(aa, mm - 1, dd);
    if (dt.getFullYear() !== aa || dt.getMonth() !== mm - 1 || dt.getDate() !== dd) return null;
    if (m[4] !== undefined && (Number(m[4]) > 23 || Number(m[5]) > 59 || Number(m[6] || 0) > 59)) return null;
    const p2 = n => String(n).padStart(2, '0');
    return { data: `${p2(dd)}/${p2(mm)}/${aa}`, hora: m[4] !== undefined ? `${p2(m[4])}:${m[5]}:${m[6] || '00'}` : null };
}

async function informarDataReciboManual(id) {
    const c = cartoes.find(x => x.id === id);
    if (!c) return;
    const atual = c.recibo || {};
    const pedir = (rot, d, h) => {
        const v = prompt(`${rot} do cartão #${id.slice(-6)} (dd/mm/aaaa hh:mm:ss)\nDeixe vazio se não souber.`, d ? `${d}${h ? ' ' + h : ''}` : '');
        if (v === null) return undefined;
        if (!v.trim()) return { data: null, hora: null };
        const n = normalizarDataHoraRecibo(v);
        if (!n) { showToast('⚠️ Formato inválido — use dd/mm/aaaa hh:mm:ss', 'warning'); return undefined; }
        return n;
    };
    const compra = pedir('Data e hora da COMPRA', atual.dataCompra, atual.horaCompra);
    if (compra === undefined) return;
    const aposta = pedir('Data e hora da APOSTA', atual.dataAposta, atual.horaAposta);
    if (aposta === undefined) return;
    if (!compra.data && !aposta.data) { showToast('⚠️ Informe ao menos uma data.', 'warning'); return; }
    const rec = { ...atual, manual: true };
    [['Compra', compra], ['Aposta', aposta]].forEach(([k, v]) => {
        if (v.data) rec['data' + k] = v.data; else delete rec['data' + k];
        if (v.hora) rec['hora' + k] = v.hora; else delete rec['hora' + k];
    });
    try {
        await db.collection('cartoes').doc(id).update({ recibo: rec });
        c.recibo = rec;
        showToast('✅ Data/hora gravada no cartão.', 'success');
        await _consRenderizar();
        if (typeof exibirCartoesAdmin === 'function') exibirCartoesAdmin();
    } catch (e) {
        showToast('❌ Não gravou: ' + e.message, 'error');
    }
}

async function _consInformarCotas(loteria, concurso, bolao) {
    const nossas = parseInt(prompt(`Bolão "${bolao.nome}": quantas cotas NÓS temos?\n(vale para os ${bolao.semCota.length} cartão(ões) de cota sem cotas informadas)`, '1'), 10);
    if (!(nossas > 0)) return;
    const total = parseInt(prompt(`Bolão "${bolao.nome}": total de cotas do bolão da Caixa?`, ''), 10);
    if (!(total >= nossas)) { showToast('⚠️ Total de cotas inválido.', 'warning'); return; }
    try {
        await gerencialRegistrarGrupo(loteria, concurso, bolao.semCota.map(_chaveCartaoGerencial), { nossas, total }, 'manual', null, bolao.nome);
        showToast('✅ Cotas registradas!', 'success');
        await abrirConsolidado(true);
    } catch (e) {
        showToast('❌ Não gravou: ' + e.message, 'error');
    }
}

// Resumo pro WhatsApp: pontuação e prêmios por bolão, SEM valores em R$
// (cotas e valores são gerenciais — decisão do usuário).
function _consCopiar(loteria, concurso, res, r) {
    let t = `📊 *Conferência — ${(ROTULO_LOTERIA[loteria] || loteria).toUpperCase()} ${concurso}*\n`;
    t += `🔢 ${res.numeros2 ? '1º sorteio: ' : ''}${(res.numeros || []).map(n => String(n).padStart(2, '0')).join(' ')}\n`;
    if (res.numeros2) t += `🔢 2º sorteio: ${res.numeros2.map(n => String(n).padStart(2, '0')).join(' ')}\n`;
    if (r.boloes[0] && r.boloes[0].melhor) t += `🏆 Melhor: *${r.boloes[0].nome}* — ${r.boloes[0].melhor.rotulo}\n`;
    t += '\n';
    r.boloes.forEach((b, i) => {
        const pr = r.faixas.filter(f => b.faixas[f.faixa]).map(f => `${b.faixas[f.faixa]} × ${f.rotulo}`).join(', ');
        t += `${i + 1}. *${b.nome}* — ${b.melhor ? b.melhor.rotulo : '—'}${pr ? ` · ${pr}` : ''}\n`;
    });
    navigator.clipboard.writeText(t)
        .then(() => showToast('✅ Resumo copiado (sem valores)!', 'success'))
        .catch(() => prompt('Copie o resumo abaixo:', t));
}

async function _consConferirPendentes() {
    const loteria = loteriaFiltroConferencia;
    const pendentes = [...new Set(cartoes.filter(c => c.tipo === loteria).map(c => c.concurso))].filter(cc => cc && !_consCache.resultados[cc]);
    if (!pendentes.length) return;
    if (!confirm(`Conferir ${pendentes.length} concurso(s) pendente(s) de ${ROTULO_LOTERIA[loteria] || loteria} na Caixa?`)) return;
    for (const cc of pendentes) await conferirComoAdmin(loteria, cc, null);
    await abrirConsolidado(true);
}

// ============================================
// v123: LOTÉRICA DO RECIBO (só admin)
// ============================================
// Pedido do usuário: ver na importação de qual lotérica é cada recibo,
// pra não comprar 2 vezes o mesmo bolão. O comprovante da Caixa só traz
// o "Código E. Lotérico"; o nome o admin digita 1 vez e fica em
// gerencial_lotericas (regras: só admin). A lotérica de cada recibo fica
// no grupo de gerencial_cotas — nada disso vai pro site público.

let pdfImportContexto = { nomes: {}, grupos: {} };

function _escTxt(t) { return String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }

function _idLoterica(codigo) { return String(codigo || '').replace(/\D/g, ''); }

function nomeLoterica(codigo, nomes) {
    const n = (nomes || {})[_idLoterica(codigo)];
    return n ? String(n) : '';
}

function rotuloLoterica(codigo, nomes) {
    if (!codigo) return 'lotérica não informada';
    const n = nomeLoterica(codigo, nomes);
    return n ? `${n} (cód. ${codigo})` : `lotérica cód. ${codigo}`;
}

// 2 leituras pequenas por lote importado: os nomes das lotéricas e os
// grupos (recibos) já registrados deste concurso.
async function carregarContextoImportacao(loteria, concurso) {
    const ctx = { nomes: {}, grupos: {} };
    try {
        const s = await db.collection('gerencial_lotericas').get();
        s.forEach(d => { ctx.nomes[d.id] = (d.data() || {}).nome || ''; });
    } catch (e) { console.warn('Nomes das lotéricas não carregados:', e); }
    try {
        const s = await db.collection('gerencial_cotas')
            .where('loteria', '==', loteria).where('concurso', '==', String(concurso)).get();
        s.forEach(d => { ctx.grupos[d.id] = d.data() || {}; });
    } catch (e) { console.warn('Recibos já registrados não carregados:', e); }
    pdfImportContexto = ctx;
    return ctx;
}

// Avisos por PDF (puro, testável):
//  - 'info'  : recibo já importado antes (mesma cota do mesmo bolão)
//  - 'alerta': outra cota de um bolão que você JÁ tem (mesmos jogos)
//  - 'alerta': 2 PDFs do mesmo bolão neste lote
//  - 'alerta': jogos já cadastrados em outro cartão/bolão do concurso
function avisosCompraRepetida(estado, cartoesLista, ctx, loteria, concurso) {
    const nomes = (ctx && ctx.nomes) || {};
    const grupos = (ctx && ctx.grupos) || {};
    const avisos = estado.map(() => []);
    const vistosNoLote = new Map();  // id do grupo → índice do 1º PDF
    const existentes = new Map();    // chave do jogo → bolões
    for (const c of cartoesLista || []) {
        if (c.tipo !== loteria || String(c.concurso) !== String(concurso)) continue;
        const ch = _chaveCartaoGerencial(c);
        if (!existentes.has(ch)) existentes.set(ch, new Set());
        existentes.get(ch).add(_nomeBolao(c.bolao));
    }
    estado.forEach((item, idx) => {
        const r = item.resultado || {};
        if (r.status !== 'ok') return;
        const chaves = (r.validacao || []).filter(v => v.ok)
            .map(v => _chaveCartaoGerencial({ numeros: v.jogo, trevos: v.trevo, mesSorte: v.mesSorte }));
        if (!chaves.length) return;
        let tratado = false;
        if (r.cotasRecibo) {
            const id = _idGrupoCotas(loteria, concurso, chaves, r.cotasRecibo.total);
            const g = grupos[id];
            const esteRecibo = r.cotasRecibo.numero ? 'cota' + r.cotasRecibo.numero : null;
            if (g) {
                const recibosG = Object.keys(g.recibos || {});
                const lot = rotuloLoterica(g.loterica || r.loterica, nomes);
                if (esteRecibo && recibosG.includes(esteRecibo)) {
                    avisos[idx].push({ tipo: 'info', texto: `ℹ️ Este recibo (cota ${r.cotasRecibo.numero}/${r.cotasRecibo.total}) já foi importado antes — reimportar só completa os dados.` });
                } else {
                    const cotasJa = Object.values(g.recibos || {}).reduce((s, v) => s + (Number(v) || 0), 0);
                    avisos[idx].push({ tipo: 'alerta', texto: `⚠️ Você já tem ${cotasJa} cota(s) deste MESMO bolão (${_escTxt(lot)}) — mesmos jogos. Confira se queria mesmo comprar outra cota.` });
                }
                tratado = true;
            }
            if (vistosNoLote.has(id)) {
                avisos[idx].push({ tipo: 'alerta', texto: `⚠️ Mesmo bolão (mesmos jogos) do PDF "${_escTxt(estado[vistosNoLote.get(id)].arquivo)}" deste lote.` });
                tratado = true;
            } else vistosNoLote.set(id, idx);
        }
        if (!tratado) {
            const repetidos = chaves.filter(ch => existentes.has(ch));
            if (repetidos.length) {
                const boloesRep = [...new Set(repetidos.flatMap(ch => [...existentes.get(ch)]))];
                avisos[idx].push({ tipo: 'alerta', texto: `⚠️ ${repetidos.length} de ${chaves.length} jogo(s) já cadastrado(s) neste concurso (${boloesRep.map(_escTxt).join(', ')}).` });
            }
        }
    });
    return avisos;
}

// Lotéricas onde já há recibo registrado neste concurso (antes do lote).
function resumoLotericasConcursoHtml(ctx) {
    const grupos = Object.values((ctx && ctx.grupos) || {});
    if (!grupos.length) return '';
    const porLot = new Map();
    for (const g of grupos) {
        const k = g.loterica || '';
        const cotas = Object.values(g.recibos || {}).reduce((s, v) => s + (Number(v) || 0), 0);
        const atual = porLot.get(k) || { boloes: 0, cotas: 0 };
        atual.boloes++; atual.cotas += cotas;
        porLot.set(k, atual);
    }
    const itens = [...porLot.entries()].map(([cod, x]) =>
        `<li>🏪 ${escapeHtml(cod ? rotuloLoterica(cod, ctx.nomes) : 'sem lotérica registrada (importado antes da v123)')} — ${x.boloes} ${x.boloes === 1 ? 'bolão' : 'bolões'}, ${x.cotas} ${x.cotas === 1 ? 'cota' : 'cotas'}</li>`).join('');
    return `<div class="card imp-lotericas"><div style="font-weight:700;margin-bottom:4px;">Já comprados neste concurso</div><ul>${itens}</ul></div>`;
}

function lotericaReciboHtml(codigo, idx, ctx) {
    if (!codigo) return `<div class="imp-loterica">🏪 lotérica não encontrada no recibo</div>`;
    const nome = nomeLoterica(codigo, ctx && ctx.nomes);
    if (nome) return `<div class="imp-loterica">🏪 <strong>${escapeHtml(nome)}</strong> · cód. ${escapeHtml(codigo)}
        <button type="button" class="insc-link" onclick="editarNomeLoterica(${idx})">editar</button></div>`;
    return `<div class="imp-loterica">🏪 Lotérica cód. <strong>${escapeHtml(codigo)}</strong>
        <input type="text" id="lotNome-${idx}" class="imp-loterica-input" placeholder="nome da lotérica" maxlength="60">
        <button type="button" class="btn btn-secondary imp-loterica-btn" onclick="salvarNomeLoterica(${idx})">Salvar nome</button></div>`;
}

function editarNomeLoterica(idx) {
    const item = pdfImportEstado[idx];
    if (!item || !item.resultado.loterica) return;
    const cod = item.resultado.loterica;
    delete pdfImportContexto.nomes[_idLoterica(cod)];
    renderImportacaoPdf();
}

async function salvarNomeLoterica(idx) {
    const item = pdfImportEstado[idx];
    const inp = document.getElementById('lotNome-' + idx);
    if (!item || !inp) return;
    const cod = item.resultado.loterica;
    const nome = inp.value.trim().replace(/\s+/g, ' ');
    if (!nome) { showToast('⚠️ Digite o nome da lotérica.', 'warning'); return; }
    try {
        await db.collection('gerencial_lotericas').doc(_idLoterica(cod)).set({ codigo: cod, nome, atualizadoEm: new Date().toISOString() });
        pdfImportContexto.nomes[_idLoterica(cod)] = nome;
        showToast(`✅ Lotérica ${cod} = ${nome}`, 'success');
        renderImportacaoPdf();
    } catch (e) {
        console.error('Nome da lotérica não gravado:', e);
        showToast('❌ Não consegui gravar o nome da lotérica.', 'error');
    }
}

// ============================================
// v125: BUSCA NA LISTA DE CARTÕES + INTEGRIDADE NA EDIÇÃO
// ============================================
// Busca (puro, testável). Cada termo do texto restringe a lista:
//  - número dentro do volante da loteria (ex.: "05 12 33"): o cartão
//    precisa ter TODOS esses números;
//  - número maior que o volante (ex.: "3036"): concurso;
//  - "#abc123" ou texto com letras: código do cartão ou nome do bolão.
function filtrarCartoesPorBusca(lista, texto, loteria) {
    const termos = String(texto || '').toLowerCase().split(/[\s,;]+/).map(t => t.trim()).filter(Boolean);
    const numeros = new Set();
    if (!termos.length) return { lista, ativa: false, numeros };
    const regra = regrasLoteria(loteria);
    const maxValor = regra ? regra.maxValor : 60;
    const dezenas = [], concursos = [], textos = [];
    for (const t of termos) {
        if (/^\d+$/.test(t)) {
            const n = parseInt(t, 10);
            if (n >= 1 && n <= maxValor && t.length <= 2) { dezenas.push(n); numeros.add(n); }
            else concursos.push(String(n));
        } else textos.push(t.replace(/^#/, ''));
    }
    const sem = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const filtrada = lista.filter(c => {
        const nums = c.numeros || [];
        if (!dezenas.every(n => nums.includes(n))) return false;
        if (!concursos.every(k => String(c.concurso) === k)) return false;
        const id = String(c.id || '').toLowerCase();
        const bolao = sem(c.bolao || 'Sem Bolão');
        return textos.every(t => (t && id.endsWith(t)) || id.includes(t) || bolao.includes(sem(t)));
    });
    return { lista: filtrada, ativa: true, numeros };
}

// Outro cartão (id diferente) com os mesmos números/trevos/mês no mesmo
// concurso + bolão + loteria.
function cartaoIgualNaLista(lista, id, novo) {
    const chave = _chaveCartaoGerencial(novo);
    const bolao = _nomeBolao(novo.bolao);
    return (lista || []).find(c => c.id !== id && (c.tipo || 'mega') === novo.tipo
        && String(c.concurso) === String(novo.concurso) && _nomeBolao(c.bolao) === bolao
        && _chaveCartaoGerencial(c) === chave) || null;
}

// Novas chaves de um grupo de cotas depois da edição (puro, testável).
// A chave antiga só sai se nenhum OUTRO cartão do concurso ainda a usa
// (o mesmo jogo pode estar em 2 bolões).
function _chavesGrupoAposEdicao(chaves, chAntes, chDepois, mesmoConcurso, antesAindaUsada) {
    let novas = [...(chaves || [])];
    if (!antesAindaUsada) novas = novas.filter(c => c !== chAntes);
    if (mesmoConcurso) novas.push(chDepois);
    return [...new Set(novas)].sort();
}

async function gerencialAtualizarChaveCartao(antes, depois, listaAtual) {
    const chA = _chaveCartaoGerencial(antes), chD = _chaveCartaoGerencial(depois);
    const mesmoConcurso = antes.tipo === depois.tipo && String(antes.concurso) === String(depois.concurso);
    if (mesmoConcurso && chA === chD) return { atualizados: 0, removidos: 0 };
    const antesAindaUsada = (listaAtual || []).some(c => (c.tipo || 'mega') === antes.tipo
        && String(c.concurso) === String(antes.concurso) && _chaveCartaoGerencial(c) === chA);
    const snap = await db.collection('gerencial_cotas')
        .where('loteria', '==', antes.tipo).where('concurso', '==', String(antes.concurso)).get();
    let atualizados = 0, removidos = 0;
    for (const d of snap.docs) {
        const g = d.data() || {};
        if (!(g.chaves || []).includes(chA)) continue;
        const chaves = _chavesGrupoAposEdicao(g.chaves, chA, chD, mesmoConcurso, antesAindaUsada);
        await d.ref.update({ chaves, atualizadoEm: new Date().toISOString() });
        if (mesmoConcurso) atualizados++; else removidos++;
    }
    return { atualizados, removidos };
}

// ============================================
// v127: RELATÓRIO DA CORREÇÃO DE UM CARTÃO
// ============================================
// Nada guardado no Firestore é calculado a partir do cartão: a conferência
// (resultados_conferidos) guarda só as dezenas sorteadas, e os acertos são
// calculados NA HORA, a partir do cartão, no admin (painel, conferência,
// consolidado) e no site público (index, Meus Bolões). Corrigido o cartão,
// tudo passa a mostrar o resultado novo. A única coisa que NÃO se corrige
// sozinha é prêmio digitado à mão (Premiações / desktop) — por isso o aviso.

function acertosCartaoTexto(loteria, c, res) {
    if (!res || !res.numeros) return null;
    const nums = c.numeros || [];
    const h = s => nums.filter(x => (s || []).includes(x)).length;
    if (loteria === 'duplasena') return `1º sorteio: ${h(res.numeros)} · 2º sorteio: ${h(res.numeros2)}`;
    const a = h(res.numeros);
    const unid = loteria === 'lotofacil' || loteria === 'diadesorte' ? 'pontos' : 'acertos';
    let t = `${a} ${unid}`;
    if (loteria === 'maismilionaria') {
        const tr = (c.trevos || []).filter(x => (res.trevos || []).includes(x)).length;
        t += ` + ${tr} trevo${tr === 1 ? '' : 's'}`;
    }
    if (loteria === 'diadesorte' && res.mesSorte) t += c.mesSorte === res.mesSorte ? ' + mês' : ' (mês não)';
    return t;
}

// Puro (testável): linhas do relatório e se o resultado mudou.
function compararCorrecaoCartao(antes, depois, resAntes, resDepois) {
    const rot = c => `${ROTULO_LOTERIA[c.tipo] || c.tipo} ${c.concurso} · ${_nomeBolao(c.bolao)}`;
    const aTxt = acertosCartaoTexto(antes.tipo, antes, resAntes);
    const dTxt = acertosCartaoTexto(depois.tipo, depois, resDepois);
    const mesmoConcurso = antes.tipo === depois.tipo && String(antes.concurso) === String(depois.concurso);
    const linhas = [];
    if (rot(antes) !== rot(depois)) linhas.push(`📌 ${rot(antes)} → ${rot(depois)}`);
    const nA = (antes.numeros || []).join(' '), nD = (depois.numeros || []).join(' ');
    if (nA !== nD) linhas.push(`🔢 Números: ${nA} → ${nD}`);
    let mudouResultado = false;
    if (aTxt || dTxt) {
        mudouResultado = !mesmoConcurso || aTxt !== dTxt;
        if (mesmoConcurso) linhas.push(`🎯 Resultado: ${aTxt || '—'}${mudouResultado ? ` → <strong>${dTxt || '—'}</strong>` : ' (não mudou)'}`);
        else {
            if (aTxt) linhas.push(`🎯 No concurso ${antes.concurso}: tinha ${aTxt} — saiu dele`);
            if (dTxt) linhas.push(`🎯 No concurso ${depois.concurso}: <strong>${dTxt}</strong>`);
        }
    } else linhas.push('⏳ Concurso ainda não conferido — o cartão já vale com os números novos quando conferir.');
    return { linhas, mudouResultado };
}

async function mostrarRelatorioCorrecaoCartao(antes, depois, avisoCotas) {
    const ler = async c => {
        const d = await db.collection('resultados_conferidos').doc(`${c.tipo}_${c.concurso}`).get();
        return d.exists ? d.data() : null;
    };
    const resAntes = await ler(antes);
    const mesmo = antes.tipo === depois.tipo && String(antes.concurso) === String(depois.concurso);
    const resDepois = mesmo ? resAntes : await ler(depois);
    const { linhas, mudouResultado } = compararCorrecaoCartao(antes, depois, resAntes, resDepois);
    const publicado = [resAntes, resDepois].some(r => r && r.publicado);

    let modal = document.getElementById('modalRelatorioCorrecao');
    if (modal) modal.remove();
    modal = document.createElement('div');
    modal.id = 'modalRelatorioCorrecao';
    modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:10001;display:flex;align-items:center;justify-content:center;padding:20px;';
    modal.innerHTML = `<div style="background:#fff;border-radius:18px;max-width:480px;width:100%;padding:22px;max-height:90vh;overflow:auto;">
        <h3 style="margin:0 0 12px;font-size:18px;">✅ Cartão corrigido</h3>
        ${linhas.map(l => `<div style="font-size:14px;color:#334155;margin:6px 0;">${l}</div>`).join('')}
        <div style="font-size:13px;color:#166534;background:#dcfce7;border-radius:10px;padding:8px 10px;margin-top:12px;">
            ✔ Admin atualizado (lista, painel, conferência e consolidado)<br>
            ✔ Site público ${publicado ? 'já mostra o resultado corrigido' : 'atualizado (o resultado aparece quando você publicar a conferência)'}
        </div>
        ${mudouResultado && (resAntes || resDepois) ? `<div style="font-size:13px;color:#991b1b;background:#fee2e2;border-radius:10px;padding:8px 10px;margin-top:8px;font-weight:600;">
            ⚠️ O resultado deste cartão mudou. Se você já registrou prêmio deste concurso/bolão (Premiações ou desktop), confira se o valor continua certo — prêmio digitado à mão não se corrige sozinho.</div>` : ''}
        ${avisoCotas ? `<div style="font-size:12px;color:#854d0e;margin-top:8px;">${escapeHtml(avisoCotas.replace(/^ · /, ''))}</div>` : ''}
        <button type="button" class="btn btn-primary" style="width:100%;margin-top:14px;" onclick="document.getElementById('modalRelatorioCorrecao').remove()">OK</button>
    </div>`;
    document.body.appendChild(modal);
}
