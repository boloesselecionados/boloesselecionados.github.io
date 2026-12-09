
let resultadosMaisMilionaria = {};
let loteriaAtual = 'mega';
// Config central de "k" (dezenas sorteadas) e universo de números por
// loteria — várias funções abaixo tinham essa mesma cadeia de ternários
// (mega?6 : lotofacil?15 : 5) repetida, com Quina como fallback
// silencioso pra QUALQUER tipo não reconhecido. Adicionar a +Milionária
// direto nessas tabelas evita repetir — e esquecer — um branch novo em
// cada função. numerosPossiveis é só o universo de NÚMEROS (a
// +Milionária também sorteia 2 trevos de 1-6, tratado à parte onde
// precisa — ver LOTERIA_TREVOS).
const LOTERIA_K = { mega: 6, lotofacil: 15, quina: 5, maismilionaria: 6, diadesorte: 7, duplasena: 6 };
const LOTERIA_UNIVERSO = { mega: 60, lotofacil: 25, quina: 80, maismilionaria: 50, diadesorte: 31, duplasena: 50 };
// Nome exibido por loteria (antes eram ternários "mega ? ... : QUINA" que
// tratavam qualquer loteria nova como Quina).
const NOME_LOTERIA = { mega: 'MEGA-SENA', lotofacil: 'LOTOFÁCIL', quina: 'QUINA', maismilionaria: '+MILIONÁRIA', diadesorte: 'DIA DE SORTE', duplasena: 'DUPLA SENA' };
const TODAS_LOTERIAS = ['mega', 'lotofacil', 'quina', 'maismilionaria', 'diadesorte', 'duplasena'];
// Dupla Sena: 2 sorteios de 6 dezenas (1-50) no mesmo concurso; o mesmo
// cartão concorre nos dois. O resultado guarda numeros (1º) e numeros2 (2º).
// v117: cada sorteio numa linha própria, só com os acertos DAQUELE sorteio
// (achado real 19/11: os 2 sorteios pintados na mesma linha faziam uma
// quadra do 2º + 1 número do 1º parecer quina) e o nome da faixa com
// quantos prêmios ela rende (cartão de 8 dezenas = 28 apostas simples).
const NOME_FAIXA_DUPLA = { 6: 'SENA', 5: 'QUINA', 4: 'QUADRA', 3: 'TERNO' };
// comIds: só no melhor cartão — é nele que as setas "quase acertou" apontam
// (cartaonum-N na linha do 1º sorteio, cartaonum2-N na do 2º).
// v121: números "quase" (a até 2 de um sorteado, mesma regra das setas,
// só com 3+ acertos naquele sorteio). Devolve Map número do cartão ->
// número sorteado de que ficou perto. Usado pra SUBLINHAR nos cartões que
// não são o melhor (o melhor já tem as setas).
function numerosQuase(numeros, sorteados) {
    const quase = new Map();
    if (!sorteados || numeros.filter(n => sorteados.includes(n)).length < MIN_ACERTOS_SETAS) return quase;
    for (const [sorteado, doCartao] of calcularParesProximidade(sorteados, numeros)) quase.set(doCartao, sorteado);
    return quase;
}
function _spanNumeroCartao(n, classeAcerto, acertou, quase, idAttr = '') {
    const perto = !acertou && quase && quase.has(n);
    const classe = acertou ? classeAcerto : 'numero-normal' + (perto ? ' numero-quase' : '');
    const titulo = perto ? ` title="Ficou perto do ${String(quase.get(n)).padStart(2, '0')} sorteado"` : '';
    return `<span${idAttr} class="${classe}"${titulo}>${n.toString().padStart(2, '0')}</span>`;
}

function linhasDuplaSenaHtml(numeros, sorteados, sorteados2, comIds = false, sublinhar = false) {
    return [[sorteados, '1º sorteio', '', 'cartaonum-'], [sorteados2, '2º sorteio', ' sorteio2', 'cartaonum2-']].map(([s, rotulo, cls, pref]) => {
        const a = numeros.filter(n => s.includes(n)).length;
        const quase = sublinhar ? numerosQuase(numeros, s) : null;
        const qtd = contarPremiosPorFaixa(numeros.length, a, 6)[a] || 0;
        const faixa = NOME_FAIXA_DUPLA[a]
            ? ` · <strong>${NOME_FAIXA_DUPLA[a]}</strong>${qtd > 1 ? ` (${qtd} prêmios)` : ''}` : '';
        return `<div class="linha-sorteio${cls}">
            <div class="linha-sorteio-rotulo">${rotulo}: ${a} acerto${a === 1 ? '' : 's'}${faixa}</div>
            <div class="cartao-numeros${cls}">${numeros.map(n =>
                _spanNumeroCartao(n, 'numero-acertado' + cls, s.includes(n), quase, comIds ? ` id="${pref}${n}"` : '')).join('')}</div>
        </div>`;
    }).join('');
}
// Quantos cartões renderam prêmio na faixa j de um sorteio (acertos >= j).
function cartoesNaFaixa(cartoes, sorteados, j) {
    return cartoes.filter(c => c.numeros.filter(n => sorteados.includes(n)).length >= j).length;
}

function acertosNoMelhorSorteio(cartao, sorteados, sorteados2 = null) {
    const a1 = sorteados ? cartao.numeros.filter(n => sorteados.includes(n)).length : 0;
    const a2 = sorteados2 ? cartao.numeros.filter(n => sorteados2.includes(n)).length : 0;
    return Math.max(a1, a2);
}
// Dia de Sorte: além das 7 dezenas (de 31), sorteia 1 "Mês da Sorte" (1-12).
const MESES_SORTE = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
    'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
function nomeMesSorte(n) { return MESES_SORTE[(Number(n) || 0) - 1] || ''; }
function badgeMesSortePublico(mes, acertou = null) {
    if (!mes) return '';
    const bg = acertou === true ? '#10b981' : acertou === false ? '#e2e8f0' : '#fef3c7';
    const fg = acertou === true ? 'white' : acertou === false ? '#333' : '#704214';
    return `<span style="background:${bg};color:${fg};padding:6px 12px;border-radius:999px;font-size:12px;font-weight:${acertou ? 'bold' : '600'};">📅 ${nomeMesSorte(mes)}</span>`;
}
// Só a +Milionária tem essa segunda dimensão (trevo da sorte).
const LOTERIA_TREVOS = { maismilionaria: { k: 2, universo: 6 } };
let ultimoResultadoConcurso = null;
let ultimoResultadoDados = null;
let pixGeral = '';
let dadosCarregados = false;
let resultadoSalvo = null;
let loadingActive = false;
let deferredInstallPrompt = null;

// ========== FUNÇÕES DE LOADING ÚNICO ==========
function showLoading(mensagem = 'Carregando...') {
    if (loadingActive) return;
    loadingActive = true;
    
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
    loadingActive = false;
}

// ========== FUNÇÕES AUXILIARES ==========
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
        setTimeout(() => {
            if (toast.parentNode) toast.remove();
            if (container.children.length === 0 && container.parentNode) container.remove();
        }, 300);
    }, 3000);
}

// Escapa texto vindo do Firestore (nome de participante, título de bolão)
// antes de inserir em innerHTML — sem isso, um nome cadastrado com HTML
// (ex.: "<img src=x onerror=...>") executaria no navegador de quem vir.
function escapeHtml(texto) {
    const div = document.createElement('div');
    div.textContent = texto ?? '';
    // textContent->innerHTML já escapa <, > e &, mas não aspas — escapa
    // também pra ser seguro tanto em texto quanto dentro de atributos.
    return div.innerHTML.replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// ============================================
// INSTALAÇÃO DO PWA
// ============================================
function appJaInstalado() {
    return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

function ehIOS() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
}

// Botão "SALVAR COMO APP" do rodapé: dispara a instalação nativa de
// verdade quando o navegador oferece (Chrome/Edge/Android), com as
// instruções manuais como alternativa só quando não há como automatizar.
async function mostrarPopupInstalar() {
    if (deferredInstallPrompt) {
        deferredInstallPrompt.prompt();
        await deferredInstallPrompt.userChoice;
        deferredInstallPrompt = null;
        return;
    }

    const isAndroid = /Android/.test(navigator.userAgent);
    let mensagem = '';

    if (ehIOS()) {
        mensagem = '📲 No iPhone/iPad:\n\n1. Toque no botão "Compartilhar" 📤\n2. Role a tela para baixo\n3. Toque em "Adicionar à Tela de Início"\n4. Confirme o nome\n\nO app aparecerá na tela inicial!';
    } else if (isAndroid) {
        mensagem = '📲 No Android (Chrome):\n\n1. Toque nos 3 pontinhos ⋮ no canto superior direito\n2. Toque em "Instalar aplicativo"\n3. Confirme a instalação\n\nO app aparecerá na tela inicial!';
    } else {
        mensagem = '💻 No computador, acesso normal.\nNo celular siga as instruções acima.';
    }

    let modal = document.getElementById('modalInstalar');
    if (modal) modal.remove();

    modal = document.createElement('div');
    modal.id = 'modalInstalar';
    modal.style.cssText = 'position: fixed; top: 0; left: 0; width: 100%; height: 100%; background: rgba(0,0,0,0.8); z-index: 10000; display: flex; justify-content: center; align-items: center;';

    const modalContent = document.createElement('div');
    modalContent.style.cssText = 'background: white; border-radius: 20px; max-width: 350px; width: 90%; padding: 25px; text-align: center;';
    modalContent.innerHTML = `
        <div style="font-size: 48px;">📱</div>
        <div style="font-size: 20px; font-weight: bold; margin: 10px 0;">📱 SALVAR COMO APP</div>
        <div style="white-space: pre-line; text-align: left; font-size: 14px; margin: 15px 0;">${mensagem}</div>
        <button id="fecharModalInstalar" style="background: #3b82f6; color: white; border: none; padding: 12px; border-radius: 30px; width: 100%;">Fechar</button>
    `;

    modal.appendChild(modalContent);
    document.body.appendChild(modal);
    document.getElementById('fecharModalInstalar').onclick = () => modal.remove();
    modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
}

// Banner proativo: aparece sozinho a partir da 2ª visita (em vez de
// depender de alguém notar o botão discreto no rodapé), com o
// comportamento certo pra cada aparelho.
function criarBannerInstalacao(conteudoHtml) {
    let banner = document.getElementById('installBanner');
    if (banner) banner.remove();
    banner = document.createElement('div');
    banner.id = 'installBanner';
    banner.style.cssText = `
        position: fixed; left: 12px; right: 12px; bottom: 12px; z-index: 9998;
        max-width: 500px; margin: 0 auto;
        background: #1e293b; border-radius: 16px; padding: 14px;
        box-shadow: 0 8px 20px rgba(0,0,0,0.35);
        display: flex; align-items: center; gap: 12px;
        animation: slideUp 0.3s ease-out;
        -webkit-text-size-adjust: 100%; text-size-adjust: 100%;
    `;
    banner.innerHTML = conteudoHtml;
    // v134: a regra global "button { width: 100% }" esticava o ✕ e espremia o
    // texto (uma palavra por linha no iPhone). Botões do aviso: só o tamanho deles.
    banner.querySelectorAll('button').forEach(b => {
        b.style.width = 'auto';
        b.style.flex = '0 0 auto';
        b.style.whiteSpace = 'nowrap';
    });
    document.body.appendChild(banner);
    return banner;
}

function fecharBannerInstalacao(naoMostrarDeNovo) {
    const banner = document.getElementById('installBanner');
    if (banner) banner.remove();
    if (naoMostrarDeNovo) {
        localStorage.setItem('installPromptDispensado', 'true');
    }
}

function mostrarBannerInstalacaoAndroid() {
    criarBannerInstalacao(`
        <img src="apple-touch-icon.png" alt="" width="46" height="46" style="width:46px;height:46px;border-radius:11px;flex:0 0 46px;display:block;">
        <div style="flex:1;min-width:0;">
            <strong style="display:block;color:white;font-size:13px;">Instale o Bolões Selecionados</strong>
            <span style="color:#94a3b8;font-size:11px;">Acesso rápido, sem abrir o navegador</span>
        </div>
        <div style="display:flex;flex-direction:column;gap:4px;flex-shrink:0;">
            <button id="btnInstalarBanner" style="border:none;border-radius:20px;font-size:11px;font-weight:700;padding:6px 12px;cursor:pointer;background:#8b5cf6;color:white;">Instalar</button>
            <button id="btnDepoisBanner" style="border:none;border-radius:20px;font-size:11px;font-weight:700;padding:6px 12px;cursor:pointer;background:transparent;color:#94a3b8;">Agora não</button>
        </div>
    `);

    document.getElementById('btnInstalarBanner').onclick = async () => {
        if (!deferredInstallPrompt) { fecharBannerInstalacao(true); return; }
        deferredInstallPrompt.prompt();
        await deferredInstallPrompt.userChoice;
        deferredInstallPrompt = null;
        fecharBannerInstalacao(true);
    };
    document.getElementById('btnDepoisBanner').onclick = () => fecharBannerInstalacao(false);
}

function mostrarBannerInstalacaoIOS() {
    criarBannerInstalacao(`
        <img src="apple-touch-icon.png" alt="" width="46" height="46" style="width:46px;height:46px;border-radius:11px;flex:0 0 46px;display:block;">
        <div style="flex:1;min-width:0;">
            <strong style="display:block;color:white;font-size:13px;">Instale o Bolões Selecionados</strong>
            <span style="color:#94a3b8;font-size:11px;">Toque em <strong style="color:white;">⬆️ Compartilhar</strong> → "Adicionar à Tela de Início"</span>
        </div>
        <button id="btnFecharBannerIOS" style="border:none;border-radius:20px;font-size:11px;font-weight:700;padding:6px 12px;cursor:pointer;background:transparent;color:#94a3b8;flex-shrink:0;">✕</button>
    `);
    document.getElementById('btnFecharBannerIOS').onclick = () => fecharBannerInstalacao(true);
}

function tentarMostrarBannerInstalacaoProativo() {
    if (appJaInstalado()) return;
    if (localStorage.getItem('installPromptDispensado') === 'true') return;

    const visitas = parseInt(localStorage.getItem('visitCount') || '0', 10);
    if (visitas < 2) return;

    if (ehIOS()) {
        mostrarBannerInstalacaoIOS();
    } else if (deferredInstallPrompt) {
        mostrarBannerInstalacaoAndroid();
    }
}

window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    tentarMostrarBannerInstalacaoProativo();
});

window.addEventListener('appinstalled', () => {
    fecharBannerInstalacao(true);
    deferredInstallPrompt = null;
});

async function carregarPixGeral() {
    try {
        const doc = await db.collection('config_geral').doc('pix').get();
        pixGeral = doc.exists ? doc.data().chave : '';
    } catch(e) { console.log('Erro ao carregar PIX:', e); }
}

async function carregarConfiguracoes() {
    await carregarPixGeral();
}

// Endereço do site a partir da própria página (vale no endereço antigo e no
// boloesselecionados.github.io, sem link fixo nem encurtador de terceiros).
function urlDoSite() {
    return new URL('./', window.location.href).href;
}

function compartilharSite() {
    const url = urlDoSite();
    const mensagem = `🎲 *BOLÕES SELECIONADOS* 🎲\n\n🏆 Rumo ao Grande Prêmio!\n\nVenha participar e conferir os resultados dos nossos bolões!!!\n\n🔗 ${url}`;
    const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
    const whatsappUrl = isMobile ? `https://api.whatsapp.com/send?text=${encodeURIComponent(mensagem)}` : `https://web.whatsapp.com/send?text=${encodeURIComponent(mensagem)}`;
    window.open(whatsappUrl, '_blank');
    showToast('📱 Abrindo WhatsApp...', 'info');
}

// v138: link direto do bolão que está aberto (loteria + concurso + bolão),
// para o admin divulgar aos participantes. Quem clica cai no mesmo lugar,
// sem escolher nada. Sem valores em dinheiro, só o endereço.
function linkDoBolaoAtual() {
    const concursoSelect = document.getElementById('concursoSelect');
    const bolaoSelect = document.getElementById('bolaoSelect');
    const concurso = concursoSelect ? concursoSelect.value : '';
    if (!concurso) return null;
    const bolao = bolaoSelect && bolaoSelect.value && bolaoSelect.value !== 'todos' ? bolaoSelect.value : null;
    let url = `${urlDoSite()}?loteria=${encodeURIComponent(loteriaAtual)}&concurso=${encodeURIComponent(concurso)}`;
    if (bolao) url += `&bolao=${encodeURIComponent(bolao)}`;
    return { url, concurso, bolao, loteria: NOME_LOTERIA[loteriaAtual] || loteriaAtual };
}

function mensagemLinkBolao(link) {
    const titulo = link.bolao ? `🎯 *${link.bolao}*` : `🎯 *Bolões ${link.loteria}*`;
    return `${titulo}\n${link.loteria} · concurso ${link.concurso}\n\n🎫 Veja todos os cartões${link.bolao ? ' do bolão' : ''} e acompanhe o resultado:\n🔗 ${link.url}`;
}

function enviarLinkBolaoWhatsApp() {
    const link = linkDoBolaoAtual();
    if (!link) { showToast('Escolha um concurso primeiro', 'warning'); return; }
    const mensagem = mensagemLinkBolao(link);
    const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
    const whatsappUrl = isMobile ? `https://api.whatsapp.com/send?text=${encodeURIComponent(mensagem)}` : `https://web.whatsapp.com/send?text=${encodeURIComponent(mensagem)}`;
    window.open(whatsappUrl, '_blank');
    showToast('📱 Abrindo WhatsApp...', 'info');
}

async function copiarLinkBolao() {
    const link = linkDoBolaoAtual();
    if (!link) { showToast('Escolha um concurso primeiro', 'warning'); return; }
    try {
        await navigator.clipboard.writeText(link.url);
        showToast(link.bolao ? '🔗 Link do bolão copiado!' : '🔗 Link do concurso copiado!', 'success');
    } catch (e) {
        prompt('Copie o link:', link.url);
    }
}

function enviarSugestao() {
    const numeroAdmin = '5561998507770';
    const mensagem = `💡 *SUGESTÃO PARA O SITE* 💡\n\nOlá! Gostaria de sugerir: `;
    const url = `https://wa.me/${numeroAdmin}?text=${encodeURIComponent(mensagem)}`;
    window.open(url, '_blank');
    showToast('📱 Abrindo WhatsApp...', 'info');
}

function entrarGrupoWhatsApp() {
    const linkGrupo = 'https://chat.whatsapp.com/HpJzQTlhN7hJJmlvIEspbK';
    window.open(linkGrupo, '_blank');
    showToast('📱 Abrindo grupo oficial do WhatsApp...', 'info');
}

// Duplicada em admin.js como combinacaoAdmin() (sem build step pra
// compartilhar módulo entre as páginas) — mantenha as duas sincronizadas.
function combinacao(n, k) {
    if (k > n) return 0;
    if (k === 0 || k === n) return 1;
    let resultado = 1;
    for (let i = 1; i <= k; i++) {
        resultado *= (n - k + i) / i;
    }
    return Math.round(resultado);
}

// Formata uma probabilidade (fração 0-1) como % legível, ajustando as
// casas decimais conforme a grandeza — sem isso, valores bem pequenos
// (comuns na Quina, cujo universo é gigante) apareceriam como "0.00%".
function formatarProbabilidade(p) {
    const pct = p * 100;
    if (pct <= 0) return '0%';
    if (pct >= 1) return pct.toFixed(1) + '%';
    if (pct >= 0.01) return pct.toFixed(2) + '%';
    if (pct >= 0.0001) return pct.toFixed(4) + '%';
    return pct.toExponential(1) + '%';
}

function calcularChancesBolao(cartoesBolao, loteria) {
    const totalCartoes = cartoesBolao.length;
    
    let totalCombinacoesPossiveis = 0;
    let numerosPossiveis = 0;
    
    if (loteria === 'mega') {
        totalCombinacoesPossiveis = 50063860;
        numerosPossiveis = 60;
    } else if (loteria === 'lotofacil') {
        totalCombinacoesPossiveis = 3268760;
        numerosPossiveis = 25;
    } else if (loteria === 'maismilionaria') {
        // C(50,6) — só a parte de NÚMEROS. O trevo (C(6,2)=15 combinações)
        // é uma dimensão separada, somada à parte na "chance" e nos
        // "bilhetes equivalentes" abaixo — ver comentários mais adiante.
        totalCombinacoesPossiveis = 15890700;
        numerosPossiveis = 50;
    } else if (loteria === 'diadesorte') {
        totalCombinacoesPossiveis = 2629575; // C(31,7)
        numerosPossiveis = 31;
    } else if (loteria === 'duplasena') {
        totalCombinacoesPossiveis = 15890700; // C(50,6), por sorteio
        numerosPossiveis = 50;
    } else {
        totalCombinacoesPossiveis = 24040016;
        numerosPossiveis = 80;
    }

    // Dezenas sorteadas (k) por loteria — usado tanto no cálculo do prêmio
    // máximo (bilhetes/estrelas, abaixo) quanto no de "chance real".
    const dezenasSorteadas = LOTERIA_K[loteria] || 5;

    // "Chance real" mostrava a chance do prêmio MÁXIMO (sena/15 pontos/
    // quina) — na prática, sempre uma fração minúscula (ex.: 0,007%),
    // porque ganhar o prêmio máximo É raro mesmo com um bolão grande. O
    // usuário pediu pra mostrar a chance de um prêmio mais alcançável:
    // quadra na Mega e na Quina, 13 pontos na Lotofácil — mais realista
    // de acontecer, então um número que realmente diz algo útil.
    //
    // Isso não é mais "quantos bilhetes o cartão vale" (combinação(n,k)) —
    // é a probabilidade hipergeométrica de acertar EXATAMENTE j das k
    // dezenas sorteadas, tendo n números marcados num universo de N:
    //   P(exatamente j acertos) = C(n,j) × C(N-n, k-j) / C(N,k)
    // Somado entre os cartões do bolão (valor esperado de cartões
    // premiados nessa faixa — mesma lógica de agregação já usada no
    // "bilhetes equivalentes" abaixo, só que pra essa faixa de prêmio).
    // Quina usava quadra (j=4) igual à Mega, mas isso dava sempre uma
    // fração minúscula (ex.: 0,63%) mesmo em bolões grandes — o usuário
    // pediu terno (j=3), mais alcançável e que rende um % que já diz
    // algo por si só (ver também a classificação por estrelas abaixo,
    // que na Quina passou a usar esse mesmo % em vez de "bilhetes").
    // Dia de Sorte: 4 pontos (R$5,00 fixo) deixou de contar como prêmio
    // de verdade no Otimizador de Cotas (decisão do usuário: "4 pontos é
    // pouco... elimine" — valor menor que qualquer outro piso excluído no
    // sistema). O piso real aqui é 5 pontos, igual o motor principal.
    const acertosAlvoChance = loteria === 'lotofacil' ? 13 : (loteria === 'quina' ? 3
        : (loteria === 'diadesorte' ? 5 : 4));
    // +Milionária: a "chance" mostrada é só da parte NÚMEROS (4 de 6) —
    // os dois sorteios (números/trevo) são independentes, então o trevo
    // não muda essa probabilidade; ele entra separado nas faixas de
    // prêmio reais (ver calcularPremios), não neste resumo rápido.
    const rotuloChance = loteria === 'lotofacil' ? '13 PTS'
        : (loteria === 'quina' ? 'TERNO' : (loteria === 'maismilionaria' ? '4 NÚMEROS'
            : (loteria === 'diadesorte' ? '5 PONTOS' : 'QUADRA')));

    let totalCombinacoesCobertas = 0;
    let numerosUtilizados = new Set();
    const trevoCfg = LOTERIA_TREVOS[loteria];

    for (const cartao of cartoesBolao) {
        const qtdNumeros = cartao.numeros.length;
        let combinacoesDoCartao = combinacao(qtdNumeros, dezenasSorteadas);
        // "Bilhetes equivalentes" da +Milionária precisa multiplicar pela
        // combinatória de trevos também — um cartão com mais trevos que o
        // mínimo (2) é aposta múltipla NESSA dimensão também, igual já
        // vale pros números. Sem isso, um cartão de 6 números + 6 trevos
        // (que cobre 15 combinações de trevo) contaria como 1 bilhete só.
        if (trevoCfg && cartao.trevos && cartao.trevos.length > 0) {
            combinacoesDoCartao *= combinacao(cartao.trevos.length, trevoCfg.k);
        }
        totalCombinacoesCobertas += combinacoesDoCartao;

        cartao.numeros.forEach(n => numerosUtilizados.add(n));
    }
    const numerosCobertos = numerosUtilizados.size;
    const percentualCobertura = Math.round((numerosCobertos / numerosPossiveis) * 100);
    const vezesMelhor = Math.round(totalCombinacoesCobertas);

    // A classificação por estrelas usava faixas fixas de "bilhetes
    // equivalentes" (10000/5000/1000/100) iguais pras 3 loterias — só que
    // esse número cresce em ritmos muito diferentes conforme a loteria,
    // porque o k (dezenas sorteadas) muda: k=6 na Mega, k=15 na Lotofácil,
    // k=5 na Quina.
    //
    // Uma primeira correção normalizou pela probabilidade real (bilhetes
    // cobertos / total de combinações possíveis) — matematicamente
    // consistente, mas na prática ficou generoso demais com a Lotofácil:
    // 3 cartões de 18 números (2.448 bilhetes, um bolão pequeno de
    // verdade) batiam EXCELENTE, porque o universo da Lotofácil é ~15x
    // menor que o da Mega, então qualquer fatia dele "pesa" mais em %.
    // Só que EXCELENTE tem que representar um bolão GRANDE de verdade,
    // não uma fração relativamente alta de um universo pequeno.
    //
    // A correção final: voltar a faixas de número ABSOLUTO de bilhetes
    // (mais fácil de calibrar contra bolões reais), mas com uma faixa por
    // loteria em vez de uma só — Mega fica como já estava (confirmado
    // correto), Lotofácil sobe bastante (pra não bater EXCELENTE/ÓTIMO
    // com só alguns cartões grandes).
    //
    // A Quina saiu desse esquema (ver bloco abaixo): "bilhetes cobertos"
    // não funciona bem lá porque os cartões quase sempre têm o mínimo de
    // 5 números (1 combinação cada), então praticamente nunca saía de 1
    // estrela. Só que exibir a chance de terno do bolão ao lado de uma
    // classificação vinda de outra conta totalmente diferente ficava
    // contraditório (ex.: 4★ ÓTIMO ao lado de 0,63% de chance de quadra).
    // Decisão do usuário: na Quina, a classificação passa a vir direto do
    // % de chance de terno.
    const FAIXAS_ESTRELAS = {
        mega:      { excelente: 10000, otimo: 5000,  bom: 1000, regular: 100 },
        // Referência: 3 cartões de 18 números = 2.448 bilhetes → cai em
        // BOM (não EXCELENTE/ÓTIMO, que precisam ser MUITO acima da média).
        lotofacil: { excelente: 60000, otimo: 20000, bom: 1500, regular: 300 },
        // Calibração inicial por PROPORÇÃO de universo (sem bolões reais
        // da +Milionária ainda pra calibrar contra, diferente das outras
        // 3 — ajustar aqui quando houver histórico real): universo
        // completo (números × trevo) é ~4,76× o da Mega
        // (238.360.500 / 50.063.860), então as faixas da Mega escaladas
        // pelo mesmo fator.
        maismilionaria: { excelente: 48000, otimo: 24000, bom: 4800, regular: 500 },
        // Calibração inicial (sem histórico real ainda): universo C(31,7) é
        // ~19x menor que o da Mega e os bolões reais de Dia de Sorte têm
        // ~1 a 10 cartões de 7 a 10 dezenas (ver Otimizador de Cotas).
        diadesorte: { excelente: 5000, otimo: 2000, bom: 500, regular: 100 },
        // Calibração inicial (sem histórico real): universo C(50,6) é ~1/3
        // do da Mega, mas são 2 sorteios — faixas da Mega × ~0,6.
        duplasena: { excelente: 6000, otimo: 3000, bom: 600, regular: 60 },
    };

    // "Chance real" = chance de PELO MENOS UM cartão do bolão fazer a faixa
    // de prêmio mais alcançável (ver acertosAlvoChance) OU MAIS.
    // v129 -- CORREÇÃO (achado 28/11, Quina 7173: site mostrava 72,3%, a
    // chance verdadeira é 53,49%): antes somava a chance de cada cartão
    // separadamente. Essa soma é o NÚMERO MÉDIO de cartões premiados, não a
    // probabilidade -- quando 2 cartões fazem terno no MESMO sorteio, a soma
    // conta 2x, e o erro cresce com o tamanho do bolão. Agora é a conta
    // EXATA (todos os sorteios possíveis contados, ver
    // chanceExataUmSorteio), conferida contra enumeração força-bruta.
    // Bolões grandes levam ~1-3 s: roda em segundo plano (Web Worker) e o
    // card é preenchido quando termina; resultado fica em cache.
    const chaveChance = chaveChanceBolao(cartoesBolao, loteria, numerosPossiveis, dezenasSorteadas, acertosAlvoChance);
    const probabilidadeUmSorteio = chanceBolaoEmCache(chaveChance);
    // Dupla Sena: 2 sorteios por concurso, o mesmo cartão vale pros dois --
    // CORREÇÃO (achado real, 13 comprovantes do usuário, concurso 3034):
    // o código antigo fazia `totalCombinacoesChance *= 2`, literalmente
    // dobrando a probabilidade -- matematicamente errado (probabilidade
    // não se soma assim) e que ESTOURAVA pra cima quanto maior a chance de
    // 1 sorteio já fosse (ex.: 30,72% virava 61,44% em vez do correto
    // ~52%, um erro de quase 10 pontos percentuais). A forma certa de
    // combinar 2 chances independentes é 1-(1-p)², aplicada só UMA vez,
    // por cima da probabilidade já agregada de 1 sorteio -- nunca somando
    // ou multiplicando a probabilidade bruta.
    const probabilidade = probabilidadeUmSorteio === null ? null
        : combinarSorteiosChance(probabilidadeUmSorteio, loteria);

    let estrelas = 0;
    let estrelasHtml = '';
    let classificacao = '';

    if (loteria === 'quina') {
        // Faixas de % de chance de terno (não usa "bilhetes cobertos").
        // Enquanto a chance exata é calculada, fica "CALCULANDO".
        const cq = classeQuinaPorChance(probabilidade);
        estrelas = cq.estrelas;
        classificacao = cq.classificacao;
    } else {
        const faixas = FAIXAS_ESTRELAS[loteria] || FAIXAS_ESTRELAS.mega;
        if (totalCombinacoesCobertas >= faixas.excelente) {
            estrelas = 5;
            classificacao = 'EXCELENTE';
        } else if (totalCombinacoesCobertas >= faixas.otimo) {
            estrelas = 4;
            classificacao = 'ÓTIMO';
        } else if (totalCombinacoesCobertas >= faixas.bom) {
            estrelas = 3;
            classificacao = 'BOM';
        } else if (totalCombinacoesCobertas >= faixas.regular) {
            estrelas = 2;
            classificacao = 'REGULAR';
        } else {
            estrelas = 1;
            classificacao = 'SIMPLES';
        }
    }

    estrelasHtml = estrelasTexto(estrelas);
    const corGradient = gradientePorEstrelas(estrelas);
    const pendente = probabilidade === null;
    const token = pendente ? 'pb' + (++_chanceTokenSeq) : '';
    if (pendente) agendarChanceExata(token, chaveChance, cartoesBolao, loteria, numerosPossiveis, dezenasSorteadas, acertosAlvoChance);

    return `
        <div class="pb-card"${token ? ` data-chance-token="${token}"` : ''} style="background: ${corGradient}; border-radius: 16px; padding: 14px 16px; margin-bottom: 16px; color: white;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
                <div style="display: flex; align-items: center; gap: 6px;">
                    <span style="font-size: 18px;">🎲</span>
                    <span style="font-size: 12px; font-weight: 600;">POTENCIAL DO BOLÃO</span>
                </div>
                <div style="display: flex; align-items: center; gap: 4px;">
                    <span class="pb-estrelas" style="font-size: 13px; font-weight: bold; color: #fbbf24;">${estrelasHtml}</span>
                    <span class="pb-classe" style="font-size: 9px; opacity: 0.9;">(${classificacao})</span>
                </div>
            </div>
            
            <div style="text-align: center; margin-bottom: 12px;">
                <div style="font-size: 20px; font-weight: bold; margin-bottom: 4px;">
                    🚀 ${vezesMelhor.toLocaleString()} BILHETES!
                </div>
                <div style="font-size: 11px; opacity: 0.9;">
                    Isso equivale a jogar ${vezesMelhor.toLocaleString()} bilhetes simples!
                </div>
            </div>
            
            <div style="display: flex; justify-content: center; gap: 16px; text-align: center; padding-top: 8px; border-top: 1px solid rgba(255,255,255,0.15);">
                <div>
                    <div style="font-size: 16px; font-weight: bold;">${numerosCobertos}/${numerosPossiveis}</div>
                    <div style="font-size: 8px; opacity: 0.8;">NÚMEROS</div>
                </div>
                <div>
                    <div style="font-size: 16px; font-weight: bold;">${percentualCobertura}%</div>
                    <div style="font-size: 8px; opacity: 0.8;">DO UNIVERSO</div>
                </div>
                <div>
                    <div class="pb-chance" style="font-size: 16px; font-weight: bold;">${pendente ? '<span style="font-size:11px;opacity:.85">calculando…</span>' : formatarProbabilidade(probabilidade)}</div>
                    <div style="font-size: 8px; opacity: 0.8;">CHANCE (${rotuloChance} OU +)</div>
                </div>
                <div>
                    <div style="font-size: 16px; font-weight: bold;">${totalCartoes}</div>
                    <div style="font-size: 8px; opacity: 0.8;">CARTÕES</div>
                </div>
            </div>
        </div>
    `;
}

// ===================== v129: chance EXATA do bolão =====================
// Probabilidade de PELO MENOS UM cartão ter >= alvo acertos num sorteio
// de k dezenas entre 1..N. Conta exata dos C(N,k) sorteios possíveis:
// percorre as dezenas sorteadas em ordem crescente; assim que algum cartão
// chega no alvo, todos os complementos daquele ramo contam de uma vez
// (C(resto)); na última dezena, conta direto quantas dezenas restantes
// completam um cartão que está "a 1 do alvo" (máscara de bits). Conferida
// contra enumeração força-bruta (test/chance-exata.test.js).
function _pc32(x) { x = x - ((x >>> 1) & 0x55555555); x = (x & 0x33333333) + ((x >>> 2) & 0x33333333); return (((x + (x >>> 4)) & 0x0F0F0F0F) * 0x01010101) >>> 24; }

function chanceExataUmSorteio(cartoes, N, k, alvo) {
    // cartões repetidos não mudam "algum cartão acertou": entram 1 vez
    const vistos = new Set(), uteis = [];
    for (const c of cartoes) {
        const ns = [...new Set(c)].filter(n => n >= 1 && n <= N).sort((a, b) => a - b);
        const ch = ns.join(',');
        if (ns.length >= alvo && !vistos.has(ch)) { vistos.add(ch); uteis.push(ns); }
    }
    if (!uteis.length || alvo > k || alvo < 1) return 0;
    // renumera: dezena mais frequente primeiro (acertos aparecem antes = menos ramos)
    const freq = new Array(N + 1).fill(0);
    uteis.forEach(c => c.forEach(n => freq[n]++));
    const ordem = [];
    for (let n = 1; n <= N; n++) ordem.push(n);
    ordem.sort((a, b) => freq[b] - freq[a] || a - b);
    const novo = new Array(N + 1);
    ordem.forEach((n, i) => { novo[n] = i + 1; });
    const nums = uteis.map(c => Int32Array.from(c.map(n => novo[n])));
    const Q = nums.length, W = Math.ceil((N + 1) / 32);
    const porNum = Array.from({ length: N + 1 }, () => []);
    nums.forEach((c, i) => c.forEach(n => porNum[n].push(i)));
    const pn = porNum.map(l => Int32Array.from(l));
    const faixa = [];
    for (let n = 0; n <= N + 1; n++) {
        const f = new Uint32Array(W);
        for (let x = Math.max(n, 1); x <= N; x++) f[x >>> 5] |= (1 << (x & 31)) >>> 0;
        faixa.push(f);
    }
    const C = [];
    for (let a = 0; a <= N; a++) {
        C[a] = new Float64Array(k + 1);
        C[a][0] = 1;
        for (let b = 1; b <= k; b++) C[a][b] = a === 0 ? 0 : C[a - 1][b - 1] + C[a - 1][b];
    }
    const cont = new Int32Array(Q);
    // comp[x] = quantos cartões "a 1 do alvo" têm a dezena x; U = bits de comp > 0
    const comp = new Int32Array(N + 1), U = new Uint32Array(W);
    const marca = (i, d) => {
        const ns = nums[i];
        for (let j = 0; j < ns.length; j++) {
            const x = ns[j], antes = comp[x];
            comp[x] += d;
            if (antes === 0 && comp[x] > 0) U[x >>> 5] |= (1 << (x & 31)) >>> 0;
            else if (antes > 0 && comp[x] === 0) U[x >>> 5] &= ~(1 << (x & 31)) >>> 0;
        }
    };
    if (alvo === 1) for (let i = 0; i < Q; i++) marca(i, 1);
    let fav = 0;
    function rec(inicio, faltam) {
        if (faltam === 1) {
            const f = faixa[inicio];
            for (let w = 0; w < W; w++) fav += _pc32(U[w] & f[w]);
            return;
        }
        for (let n = inicio; n <= N - faltam + 1; n++) {
            const l = pn[n];
            let bateu = false;
            for (let j = 0; j < l.length; j++) {
                const i = l[j], v = ++cont[i];
                if (v >= alvo) bateu = true;
                if (v === alvo - 1) marca(i, 1); else if (v === alvo) marca(i, -1);
            }
            if (bateu) fav += C[N - n][faltam - 1]; else rec(n + 1, faltam - 1);
            for (let j = 0; j < l.length; j++) {
                const i = l[j], v = cont[i]--;
                if (v === alvo - 1) marca(i, -1); else if (v === alvo) marca(i, 1);
            }
        }
    }
    rec(1, k);
    return fav / C[N][k];
}

// Dupla Sena: 2 sorteios independentes no mesmo concurso -> 1-(1-p)².
function combinarSorteiosChance(p, loteria) {
    return loteria === 'duplasena' ? 1 - (1 - p) ** 2 : p;
}

// Quina: classificação vem do % de chance de terno ou mais.
// Sem faixa REGULAR/2★ — decisão explícita do usuário.
function classeQuinaPorChance(probabilidade) {
    if (probabilidade === null || probabilidade === undefined) return { estrelas: 0, classificacao: 'CALCULANDO' };
    const pct = probabilidade * 100;
    if (pct >= 80) return { estrelas: 5, classificacao: 'EXCELENTE' };
    if (pct >= 50) return { estrelas: 4, classificacao: 'ÓTIMO' };
    if (pct >= 15) return { estrelas: 3, classificacao: 'BOM' };
    return { estrelas: 1, classificacao: 'SIMPLES' };
}

function estrelasTexto(estrelas) {
    let t = '';
    for (let i = 1; i <= 5; i++) t += i <= estrelas ? '★' : '☆';
    return t;
}

function gradientePorEstrelas(estrelas) {
    if (estrelas === 5) return 'linear-gradient(135deg, #f59e0b 0%, #ea580c 100%)';
    if (estrelas === 4) return 'linear-gradient(135deg, #8b5cf6 0%, #7c3aed 100%)';
    if (estrelas === 3) return 'linear-gradient(135deg, #06b6d4 0%, #0891b2 100%)';
    if (estrelas === 2) return 'linear-gradient(135deg, #10b981 0%, #059669 100%)';
    return 'linear-gradient(135deg, #3b82f6 0%, #2563eb 100%)';
}

// Cache: memória + localStorage (a conta de um bolão grande leva segundos;
// quem volta ao mesmo bolão vê na hora). A chave muda se QUALQUER cartão
// mudar (edição/correção), então nunca mostra chance de cartões antigos.
const _chanceCache = new Map();
let _chanceTokenSeq = 0;
const _CHANCE_LS = 'chanceExata:v1:';

function chaveChanceBolao(cartoes, loteria, N, k, alvo) {
    const jogos = [...new Set(cartoes.map(c => [...(c.numeros || [])].sort((a, b) => a - b).join(',')))].sort();
    const txt = `${loteria}|${N}|${k}|${alvo}|${jogos.join(';')}`;
    let h1 = 2166136261, h2 = 5381;
    for (let i = 0; i < txt.length; i++) {
        const c = txt.charCodeAt(i);
        h1 = Math.imul(h1 ^ c, 16777619);
        h2 = (Math.imul(h2, 33) + c) | 0;
    }
    return `${loteria}|${alvo}|${jogos.length}|${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}|${txt.length}`;
}

function chanceBolaoEmCache(chave) {
    if (_chanceCache.has(chave)) return _chanceCache.get(chave);
    try {
        const v = typeof localStorage !== 'undefined' ? localStorage.getItem(_CHANCE_LS + chave) : null;
        if (v !== null && v !== undefined && v !== '' && isFinite(+v)) {
            _chanceCache.set(chave, +v);
            return +v;
        }
    } catch (e) { /* modo privado etc. */ }
    return null;
}

function _guardarChance(chave, p) {
    _chanceCache.set(chave, p);
    try { localStorage.setItem(_CHANCE_LS + chave, String(p)); } catch (e) { /* cheio/privado: fica só em memória */ }
}

// Preenche o card (chance; na Quina também estrelas/classe/cor) quando a conta termina.
function _aplicarChanceNoCard(token, p1, loteria) {
    if (typeof document === 'undefined' || !document.querySelector) return;
    const el = document.querySelector(`[data-chance-token="${token}"]`);
    if (!el) return; // usuário já trocou de concurso/bolão
    const p = combinarSorteiosChance(p1, loteria);
    const ch = el.querySelector('.pb-chance');
    if (ch) ch.textContent = formatarProbabilidade(p);
    if (loteria === 'quina') {
        const cq = classeQuinaPorChance(p);
        const es = el.querySelector('.pb-estrelas'), cl = el.querySelector('.pb-classe');
        if (es) es.textContent = estrelasTexto(cq.estrelas);
        if (cl) cl.textContent = `(${cq.classificacao})`;
        el.style.background = gradientePorEstrelas(cq.estrelas);
    }
}

// chave -> { alvos: [{token, loteria}], args: [jogos, N, k, alvo] }
const _chancePendentes = new Map();
let _chanceWorker = null;

function _concluirChance(chave, p1) {
    const pend = _chancePendentes.get(chave);
    _chancePendentes.delete(chave);
    _guardarChance(chave, p1);
    if (pend) pend.alvos.forEach(a => _aplicarChanceNoCard(a.token, p1, a.loteria));
}

function _chanceNaThreadPrincipal(chave) {
    setTimeout(() => {
        const pend = _chancePendentes.get(chave);
        if (pend) _concluirChance(chave, chanceExataUmSorteio(...pend.args));
    }, 30);
}

function agendarChanceExata(token, chave, cartoes, loteria, N, k, alvo) {
    if (typeof setTimeout === 'undefined') return; // testes (vm) não rodam a conta assíncrona
    const pend = _chancePendentes.get(chave);
    if (pend) { pend.alvos.push({ token, loteria }); return; }
    const args = [cartoes.map(c => [...(c.numeros || [])]), N, k, alvo];
    _chancePendentes.set(chave, { alvos: [{ token, loteria }], args });
    try {
        if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') throw new Error('sem worker');
        if (!_chanceWorker) {
            const src = `${_pc32.toString()}\n${chanceExataUmSorteio.toString()}\n` +
                'onmessage = function (e) { var d = e.data; postMessage({ chave: d.chave, p: chanceExataUmSorteio(d.jogos, d.N, d.k, d.alvo) }); };';
            _chanceWorker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
            _chanceWorker.onmessage = (e) => _concluirChance(e.data.chave, e.data.p);
            _chanceWorker.onerror = () => {
                // worker falhou: refaz o que estava pendente na thread principal
                _chanceWorker = null;
                for (const ch of _chancePendentes.keys()) _chanceNaThreadPrincipal(ch);
            };
        }
        _chanceWorker.postMessage({ chave, jogos: args[0], N, k, alvo });
    } catch (e) {
        _chanceNaThreadPrincipal(chave);
    }
}

// v128: card "Composição do bolão", logo abaixo do Potencial do Bolão.
// Pedido do usuário: valorizar o bolão mostrando quantos cartões de cada
// tamanho (8, 9, 10 dezenas...) e quanto cada grupo pesa em apostas
// simples, mais o mapa de cobertura dos números (quantos cartões têm cada
// número). Sem R$ nem cotas -- isso é só do admin. Usa os cartões que a
// página já carregou (zero leitura extra no Firestore) e segue o filtro de
// bolão do index. Números fora do bolão aparecem apagados: o card roxo já
// mostra "64/80 NÚMEROS", então o mapa só detalha o mesmo dado.
function gerarComposicaoBolao(cartoesBolao, loteria) {
    if (!cartoesBolao || cartoesBolao.length === 0) return '';
    const k = LOTERIA_K[loteria] || 5;
    const universo = { mega: 60, lotofacil: 25, maismilionaria: 50, diadesorte: 31, duplasena: 50, quina: 80 }[loteria] || 60;
    const trevoCfg = LOTERIA_TREVOS[loteria];
    const fmt = n => Number(n).toLocaleString('pt-BR');
    const grupos = {};
    const freq = new Array(universo + 1).fill(0);
    let totalApostas = 0;
    for (const c of cartoesBolao) {
        const n = (c.numeros || []).length;
        const t = trevoCfg && c.trevos ? c.trevos.length : 0;
        let apostas = combinacao(n, k);
        if (trevoCfg && t > 0) apostas *= combinacao(t, trevoCfg.k);
        const chave = t ? `${n}|${t}` : `${n}`;
        if (!grupos[chave]) grupos[chave] = { n, t, qtd: 0, apostasCada: apostas };
        grupos[chave].qtd++;
        totalApostas += apostas;
        for (const x of c.numeros || []) if (x >= 1 && x <= universo) freq[x]++;
    }
    const lista = Object.values(grupos).sort((a, b) => b.n - a.n || b.t - a.t);
    const unidade = loteria === 'lotofacil' || loteria === 'diadesorte' ? 'números' : 'dezenas';
    const linhas = lista.map(g => {
        const tot = g.qtd * g.apostasCada;
        const pct = totalApostas ? tot / totalApostas * 100 : 0;
        const rot = g.t ? `${g.n} ${unidade} + ${g.t} trevos` : `${g.n} ${unidade}`;
        const plural = (q, sing, plur) => `${fmt(q)} ${q === 1 ? sing : plur}`;
        return `<div class="comp-linha">
            <div class="comp-cab"><b>${rot}</b><span class="comp-val">${fmt(tot)} apostas <small>(${Math.round(pct)}%)</small></span></div>
            <div class="comp-trilho"><div class="comp-barra" style="width:${Math.max(pct, 2).toFixed(1)}%"></div></div>
            <div class="comp-sub">${plural(g.qtd, 'cartão', 'cartões')} × ${plural(g.apostasCada, 'aposta', 'apostas')} cada</div>
        </div>`;
    }).join('');
    // "Cada dezena a mais multiplica": do mínimo da loteria até 1 acima do maior cartão
    const maior = Math.max(...lista.map(g => g.n));
    const escala = [];
    for (let n = k; n <= Math.max(maior + 1, k + 3) && escala.length < 5; n++) escala.push(`<b>${n}</b>→${fmt(combinacao(n, k))}`);
    // Mapa de cobertura
    const usados = freq.slice(1).filter(f => f > 0);
    const fMax = Math.max(1, ...usados), fMin = usados.length ? Math.min(...usados) : 0;
    let grade = '';
    for (let x = 1; x <= universo; x++) {
        const f = freq[x];
        if (!f) { grade += `<span class="comp-n vazio">${String(x).padStart(2, '0')}</span>`; continue; }
        const r = fMax === fMin ? 1 : (f - fMin) / (fMax - fMin);
        const luz = Math.round(90 - r * 48);
        grade += `<span class="comp-n" style="background:hsl(215,80%,${luz}%);color:${luz < 62 ? '#fff' : '#1e3a8a'}" title="${f} cartões">${String(x).padStart(2, '0')}</span>`;
    }
    const cols = loteria === 'lotofacil' ? 5 : (loteria === 'diadesorte' ? 8 : 10);
    const cobertos = usados.length;
    const frase = cobertos === universo
        ? `Todos os <b>${universo} números</b> estão no bolão`
        : `<b>${cobertos} de ${universo} números</b> estão no bolão`;
    const faixa = fMin === fMax ? `cada um em <b>${fMin} ${fMin > 1 ? 'cartões' : 'cartão'}</b>` : `cada um aparece em <b>${fMin} a ${fMax} cartões</b>`;
    return `<div class="comp-card">
        <div class="comp-tit">🧩 COMPOSIÇÃO DO BOLÃO</div>
        ${linhas}
        <div class="comp-total">Total: <b>${fmt(cartoesBolao.length)} cartões = ${fmt(totalApostas)} apostas simples</b></div>
        <div class="comp-nota">💡 Cada ${unidade === 'dezenas' ? 'dezena' : 'número'} a mais multiplica as apostas (dezenas→apostas): ${escala.join(' · ')}</div>
        <div class="comp-tit" style="margin-top:14px">🗺️ COBERTURA DOS NÚMEROS</div>
        <div class="comp-grade" style="grid-template-columns:repeat(${cols},1fr)">${grade}</div>
        <div class="comp-leg"><span>menos cartões</span><span class="comp-grad"></span><span>mais cartões</span></div>
        <div class="comp-nota">${frase} · ${faixa}</div>
    </div>`;
}

// trevosSorteados é opcional — só a +Milionária usa (desempate por
// acertos de trevo quando dois cartões empatam em números).
function ordenarCartoesPorAcertos(cartoesLista, numerosSorteados, trevosSorteados = null, numerosSorteados2 = null) {
    if (!numerosSorteados) {
        // Antes de conferir o resultado não existe "acertos" pra ordenar
        // por — mostra do cartão com MAIS dezenas pro com menos (o
        // rótulo "Cota · N números" de cada cartão é exatamente esse
        // critério, então a lista fica visivelmente em ordem). Em caso de
        // empate na quantidade, desempata pelas próprias dezenas
        // (crescente, posição a posição). Depois que o resultado é
        // conferido, quem chama esta função sempre passa
        // numerosSorteados — cai no ramo de baixo, que não muda em nada
        // (melhor resultado primeiro, como sempre).
        return [...cartoesLista].sort((a, b) => {
            const na = a.numeros, nb = b.numeros;
            if (nb.length !== na.length) return nb.length - na.length;
            const len = na.length;
            for (let i = 0; i < len; i++) {
                if (na[i] !== nb[i]) return na[i] - nb[i];
            }
            return 0;
        });
    }

    return [...cartoesLista].sort((a, b) => {
        const acertosA = acertosNoMelhorSorteio(a, numerosSorteados, numerosSorteados2);
        const acertosB = acertosNoMelhorSorteio(b, numerosSorteados, numerosSorteados2);
        if (acertosB !== acertosA) return acertosB - acertosA;
        if (trevosSorteados) {
            const trevosA = (a.trevos || []).filter(t => trevosSorteados.includes(t)).length;
            const trevosB = (b.trevos || []).filter(t => trevosSorteados.includes(t)).length;
            return trevosB - trevosA;
        }
        return 0;
    });
}

// ============================================
// CONTAGEM DE PRÊMIOS — aposta múltipla vale VÁRIAS apostas simples
// ============================================
// Um cartão com mais números que o mínimo da loteria (ex.: 8 números na
// Mega, em vez de 6) é uma "aposta múltipla": na prática, equivale a
// C(qtdNumeros, k) apostas simples jogadas de uma vez (k = tamanho da
// aposta simples — 6 na Mega, 5 na Quina, 15 na Lotofácil), exatamente
// como a Caixa paga de verdade. Contar "1 cartão = 1 prêmio" (como este
// código fazia antes) subestima o prêmio real: um cartão de 8 números
// da Mega com 4 acertos não vale 1 quadra, vale C(4,4)×C(4,2) = 6
// quadras — e ainda esconde 16 ternos e 6 duques no mesmo cartão, que
// antes nem apareciam. Pra um cartão do tamanho mínimo (o caso mais
// comum), a fórmula devolve exatamente 1 prêmio na faixa dos acertos,
// igual ao comportamento antigo.
function contarPremiosPorFaixa(qtdNumeros, acertos, k) {
    const porFaixa = {};
    const jMin = Math.max(0, k - (qtdNumeros - acertos));
    const jMax = Math.min(acertos, k);
    for (let j = jMin; j <= jMax; j++) {
        porFaixa[j] = combinacao(acertos, j) * combinacao(qtdNumeros - acertos, k - j);
    }
    return porFaixa;
}

// +Milionária: as 10 faixas oficiais combinam acertos de NÚMEROS (até 6)
// com acertos de TREVO (até 2) — confirmado contra fontes externas (não
// achei a tabela no site oficial da Caixa, só em reportagens, mas as 10
// faixas batem entre elas): 6+2t, 6+(1 ou 0)t, 5+2t, 5+(1 ou 0)t,
// 4+2t, 4+(1 ou 0)t, 3+2t, 3+1t, 2+2t, 2+1t. Importante: 3 ou 2 números
// com ZERO trevo não ganha nada (diferente das faixas 6/5/4, que pagam
// mesmo sem trevo) — essa assimetria é real, não erro de digitação.
function tierChaveMilionaria(acertosNum, acertosTrevo) {
    if (acertosNum === 6) return acertosTrevo === 2 ? 'n6t2' : 'n6t';
    if (acertosNum === 5) return acertosTrevo === 2 ? 'n5t2' : 'n5t';
    if (acertosNum === 4) return acertosTrevo === 2 ? 'n4t2' : 'n4t';
    if (acertosNum === 3) return acertosTrevo === 2 ? 'n3t2' : (acertosTrevo === 1 ? 'n3t1' : null);
    if (acertosNum === 2) return acertosTrevo === 2 ? 'n2t2' : (acertosTrevo === 1 ? 'n2t1' : null);
    return null;
}

function calcularPremiosMilionaria(cartoesLista, numerosSorteados, trevosSorteados) {
    const somaFaixas = { n6t2:0, n6t:0, n5t2:0, n5t:0, n4t2:0, n4t:0,
                          n3t2:0, n3t1:0, n2t2:0, n2t1:0 };
    cartoesLista.forEach(cartao => {
        const trevosCartao = cartao.trevos || [];
        const acertosNum = cartao.numeros.filter(n => numerosSorteados.includes(n)).length;
        const acertosTrevo = trevosCartao.filter(t => trevosSorteados.includes(t)).length;
        const faixasNum = contarPremiosPorFaixa(cartao.numeros.length, acertosNum, 6);
        // Mesma função genérica, aplicada aos trevos (k=2 em vez de 6) —
        // reaproveita exatamente a mesma matemática de aposta múltipla.
        const faixasTrevo = contarPremiosPorFaixa(trevosCartao.length, acertosTrevo, 2);
        for (const [jNumStr, qtdNum] of Object.entries(faixasNum)) {
            for (const [jTrevoStr, qtdTrevo] of Object.entries(faixasTrevo)) {
                const chave = tierChaveMilionaria(Number(jNumStr), Number(jTrevoStr));
                if (chave) somaFaixas[chave] += qtdNum * qtdTrevo;
            }
        }
    });
    return somaFaixas;
}

// Grade de 8 itens (não os 10 oficiais) — pedido do usuário: as 2 faixas
// de 2 números (2N+2T/2N+1T) pagam muito pouco e só poluíam o resumo;
// mostrar a partir de 3 números já cobre tudo que realmente importa
// destacar. calcularPremiosMilionaria continua calculando as 10 faixas
// certinho (nada muda nos valores) — só essas 2 somem da TELA.
function gerarResumoPremiosMilionaria(premios) {
    const itens = [
        ['n6t2', '6N+2T', '#f59e0b'], ['n6t', '6N+1T/0T', '#eab308'],
        ['n5t2', '5N+2T', '#f97316'], ['n5t', '5N+1T/0T', '#a855f7'],
        ['n4t2', '4N+2T', '#8b5cf6'], ['n4t', '4N+1T/0T', '#3b82f6'],
        ['n3t2', '3N+2T', '#06b6d4'], ['n3t1', '3N+1T', '#10b981'],
    ];
    return itens.map(([chave, rotulo, cor]) =>
        `<div class="resultado-resumo-item"><div class="resultado-resumo-numero" style="color:${cor}">${premios[chave] || 0}</div><div class="resultado-resumo-label">${rotulo}</div></div>`
    ).join('');
}

// trevosSorteados só é usado (e obrigatório) pra +Milionária;
// mesSorteSorteado só pra Dia de Sorte; numerosSorteados2 só pra Dupla Sena.
function calcularPremios(cartoesLista, numerosSorteados, loteria, trevosSorteados = null, mesSorteSorteado = null, numerosSorteados2 = null) {
    if (loteria === 'duplasena') {
        // Faixas oficiais: 6, 5, 4 e 3 acertos em CADA sorteio (a Caixa paga
        // separado: sena do 1º, sena do 2º...). Sufixo 2 = 2º sorteio.
        const soma = { sena: 0, quina: 0, quadra: 0, terno: 0, sena2: 0, quina2: 0, quadra2: 0, terno2: 0 };
        const nomes = { 6: 'sena', 5: 'quina', 4: 'quadra', 3: 'terno' };
        cartoesLista.forEach(cartao => {
            [[numerosSorteados, ''], [numerosSorteados2, '2']].forEach(([sorteados, suf]) => {
                if (!sorteados) return;
                const acertos = cartao.numeros.filter(n => sorteados.includes(n)).length;
                const faixas = contarPremiosPorFaixa(cartao.numeros.length, acertos, 6);
                for (const [j, qtd] of Object.entries(faixas)) {
                    if (nomes[j]) soma[nomes[j] + suf] += qtd;
                }
            });
        });
        return soma;
    }
    if (loteria === 'maismilionaria') {
        return calcularPremiosMilionaria(cartoesLista, numerosSorteados, trevosSorteados || []);
    }
    if (loteria === 'diadesorte') {
        // Faixas oficiais: 7, 6, 5 e 4 acertos (aposta múltipla vale várias
        // apostas simples, mesma conta das outras) + Mês da Sorte, que conta
        // cartões com o mês sorteado.
        const soma = { pontos7: 0, pontos6: 0, pontos5: 0, pontos4: 0, mes: 0 };
        cartoesLista.forEach(cartao => {
            const acertos = cartao.numeros.filter(n => numerosSorteados.includes(n)).length;
            const faixas = contarPremiosPorFaixa(cartao.numeros.length, acertos, 7);
            for (const j of [7, 6, 5, 4]) soma['pontos' + j] += faixas[j] || 0;
            if (mesSorteSorteado && cartao.mesSorte === mesSorteSorteado) soma.mes++;
        });
        return soma;
    }
    const k = LOTERIA_K[loteria] || 5;
    const somaFaixas = { sena:0, quina:0, quadra:0, terno:0, duque:0,
                          pontos15:0, pontos14:0, pontos13:0, pontos12:0, pontos11:0 };
    const nomesPorJ = loteria === 'lotofacil'
        ? { 15:'pontos15', 14:'pontos14', 13:'pontos13', 12:'pontos12', 11:'pontos11' }
        : { 6:'sena', 5:'quina', 4:'quadra', 3:'terno', 2:'duque' };

    cartoesLista.forEach(cartao => {
        const acertos = cartao.numeros.filter(n => numerosSorteados.includes(n)).length;
        const faixas = contarPremiosPorFaixa(cartao.numeros.length, acertos, k);
        for (const [j, qtd] of Object.entries(faixas)) {
            const nome = nomesPorJ[j];
            if (nome) somaFaixas[nome] += qtd;
        }
    });
    return somaFaixas;
}

// Nota exibida sob o resumo de prêmios só quando existe pelo menos um
// cartão com mais números que o mínimo da loteria — sem isso, os
// números de SENA/QUINA/QUADRA/etc. batem exatamente com a contagem de
// cartões (1 cartão = 1 prêmio) e a nota seria só ruído.
function notaApostaMultiplaHtml(cartoesLista, loteria) {
    const k = LOTERIA_K[loteria] || 5;
    const trevoCfg = LOTERIA_TREVOS[loteria];
    const temMultiplaNum = cartoesLista.some(c => c.numeros.length > k);
    const temMultiplaTrevo = trevoCfg && cartoesLista.some(c => (c.trevos || []).length > trevoCfg.k);
    if (!temMultiplaNum && !temMultiplaTrevo) return '';
    const extra = temMultiplaTrevo
        ? ` (e cartões com mais de ${trevoCfg.k} trevos valem várias apostas simples também, na combinação de trevo)`
        : '';
    return `<div style="font-size: 11px; color: #64748b; text-align: center; margin: -6px 0 14px;">
        💡 Cartões com mais de ${k} números valem várias apostas simples${extra} — os números acima contam <strong>prêmios</strong>, não cartões.
    </div>`;
}

// ============================================
// BANNER DE TROFÉU (melhor resultado do bolão selecionado)
// ============================================
// acertosTrevo só é usado (e só faz sentido) pra +Milionária — as faixas
// de prêmio reais combinam números com trevo, ver calcularPremiosMilionaria.
function nomeNivelAcerto(loteria, acertos, acertosTrevo = null) {
    if (loteria === 'lotofacil' || loteria === 'diadesorte') return `${acertos} PONTOS`;
    if (loteria === 'maismilionaria') {
        const sufixoTrevo = acertosTrevo === null ? '' :
            (acertosTrevo >= 2 ? ' + 2 TREVOS' : (acertosTrevo === 1 ? ' + 1 TREVO' : ''));
        return `${acertos} NÚMEROS${sufixoTrevo}`;
    }
    const nomes = { 6: 'SENA', 5: 'QUINA', 4: 'QUADRA' };
    return nomes[acertos] || `${acertos} ACERTOS`;
}

// Só acende para resultados realmente notáveis (quadra+ na Mega/Quina,
// 13+ pontos na Lotofácil, 4+ números na +Milionária) — faixas menores
// são comuns demais pra virar comemoração, banalizaria o destaque.
// trevosSorteados/melhorAcertosTrevo só entram pra +Milionária.
function gerarBannerTrofeu(melhorCartao, melhorAcertos, loteria, numerosSorteados, trevosSorteados = null, melhorAcertosTrevo = 0, rotuloSorteio = '') {
    if (!melhorCartao || !melhorAcertos) return '';
    const piso = loteria === 'lotofacil' ? 13 : 4;
    if (melhorAcertos < piso) return '';

    const nivel = nomeNivelAcerto(loteria, melhorAcertos, loteria === 'maismilionaria' ? melhorAcertosTrevo : null);
    // Número batido (⭐ + dourado) vs número do cartão que não saiu —
    // antes os 8 (ou mais) números do cartão apareciam todos iguais,
    // sem dar pra ver de cara QUAIS bateram.
    const numerosHtml = melhorCartao.numeros
        .map(n => {
            const bateu = numerosSorteados && numerosSorteados.includes(n);
            const bg = bateu ? '#f59e0b' : '#2e7d32';
            const estrela = bateu ? '⭐' : '';
            return `<span style="font-family:monospace;font-size:12px;font-weight:800;background:${bg};color:white;border-radius:8px;padding:6px 8px;min-width:26px;text-align:center;display:inline-block;box-shadow:0 2px 4px rgba(0,0,0,0.15);">${estrela}${n.toString().padStart(2, '0')}</span>`;
        })
        .join('');

    // +Milionária: chips dos trevos do melhor cartão, mesmo esquema visual
    // dos números (dourado+⭐ = trevo batido).
    const trevosHtml = (loteria === 'maismilionaria' && melhorCartao.trevos && melhorCartao.trevos.length)
        ? melhorCartao.trevos.map(t => {
            const bateu = trevosSorteados && trevosSorteados.includes(t);
            const bg = bateu ? '#f59e0b' : '#16a34a';
            const estrela = bateu ? '⭐' : '';
            return `<span style="font-family:monospace;font-size:12px;font-weight:800;background:${bg};color:white;border-radius:50%;padding:6px 9px;min-width:14px;text-align:center;display:inline-block;box-shadow:0 2px 4px rgba(0,0,0,0.15);">${estrela}🍀${t}</span>`;
        }).join('')
        : '';

    // Cartão com mais números que o mínimo da loteria (aposta múltipla)
    // vale VÁRIAS apostas simples na mesma faixa de prêmio — 4 acertos
    // num cartão de 8 números não é "1 quadra", é uma pra cada
    // combinação de 6 que cobre exatamente esses 4 acertos. Deixa isso
    // explícito aqui, no cartão que mais chamou atenção, pra não parecer
    // que o resumo abaixo (que já soma isso certo) "inventou" números.
    const k = LOTERIA_K[loteria] || 5;
    let notaMultipla = '';
    if (melhorCartao.numeros.length > k) {
        const faixas = contarPremiosPorFaixa(melhorCartao.numeros.length, melhorAcertos, k);
        const qtdNesseNivel = faixas[melhorAcertos] || 0;
        if (qtdNesseNivel > 1) {
            notaMultipla = `
                <div style="margin-top: 8px; font-size: 11px; color: #92400e; background: rgba(245,158,11,0.12); border-radius: 8px; padding: 6px 8px;">
                    💡 Cartão de ${melhorCartao.numeros.length} números (aposta múltipla) = várias apostas simples de uma vez.
                    Esses ${melhorAcertos} acertos valem <strong>${qtdNesseNivel}× ${nivel}</strong>, não só 1.
                </div>`;
        }
    }

    return `
        <div style="background: linear-gradient(135deg, #fef3c7 0%, #ffffff 55%); border: 2px solid #f59e0b; border-radius: 16px; padding: 14px; margin-bottom: 12px;">
            <div style="font-size: 10px; font-weight: 800; letter-spacing: 0.06em; text-transform: uppercase; color: #92400e; margin-bottom: 6px;">🎉 Melhor resultado do concurso</div>
            <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 10px;">
                <div style="font-size: 30px; line-height: 1;">🏆</div>
                <div>
                    <strong style="display: block; font-size: 15px; color: #78350f;">${melhorCartao.bolao || 'Bolão'} bateu ${nivel}${rotuloSorteio}!</strong>
                    <span style="font-size: 11px; color: #92400e;">${melhorAcertos} números certos neste cartão${rotuloSorteio}</span>
                </div>
            </div>
            <div style="display: flex; gap: 5px; flex-wrap: wrap;">${numerosHtml}</div>
            ${trevosHtml ? `<div style="display: flex; gap: 5px; flex-wrap: wrap; margin-top: 6px;">${trevosHtml}</div>` : ''}
            ${notaMultipla}
        </div>
    `;
}

function limparEstadoCompleto() {
    console.log('🧹 Limpando estado completo...');
    ultimoResultadoConcurso = null;
    ultimoResultadoDados = null;
    
    const resultadosArea = document.getElementById('resultadosArea');
    if (resultadosArea) {
        resultadosArea.innerHTML = HTML_CARREGANDO_RESULTADO;
    }

    const cartoesArea = document.getElementById('cartoesArea');
    if (cartoesArea && !cartoesArea.innerHTML.includes('Carregando')) {
        if (!cartoesArea.innerHTML.includes('Carregando')) {
            cartoesArea.innerHTML = '<div class="empty-state">📋 Selecione um concurso para ver os cartões</div>';
        }
    }

    const potencialArea = document.getElementById('potencialArea');
    if (potencialArea) potencialArea.innerHTML = '';
}

// ========== EXIBIR RESULTADO SALVO COM FILTRO POR BOLÃO E ESTATÍSTICAS SEPARADAS ==========
async function exibirResultadoSalvo(loteria, concurso, numerosSorteados) {
    console.log('📢 exibirResultadoSalvo executando...');
    const area = document.getElementById('resultadosArea');
    if (!area) return;
    
    const bolaoSelect = document.getElementById('bolaoSelect');
    const bolaoFiltro = bolaoSelect ? bolaoSelect.value : 'todos';
    
    // O resultado já está na mão: mostra os números na hora, enquanto os
    // cartões chegam (antes a tela inteira ficava coberta pelo "Carregando").
    if (!selecaoAindaAtual(loteria, concurso)) return;
    const areaAguardando = document.getElementById('cartoesArea');
    if (areaAguardando) areaAguardando.innerHTML = '';
    area.innerHTML = `<div class="numeros-sorteados-titulo">🎱 ${loteria === 'duplasena' ? '1º Sorteio' : 'Números Sorteados'}</div>
        <div class="numeros-sorteados">${numerosSorteados.map(n => `<div class="numero-sorteado-card">${n.toString().padStart(2, '0')}</div>`).join('')}</div>
        <div class="loading-skeleton">🔄 Conferindo os cartões...</div>`;

    try {
        const [listaCartoes, trevosSorteados, mesSorteSorteado, numerosSorteados2] = await Promise.all([
            lerCartoesConcurso(loteria, concurso),
            buscarTrevosConferidos(loteria, concurso),
            buscarMesSorteConferido(loteria, concurso),
            buscarSegundoSorteioConferido(loteria, concurso)
        ]);

        if (!selecaoAindaAtual(loteria, concurso, bolaoFiltro)) return;
        const cartoesFiltrados = [];
        listaCartoes.forEach(d => {
            if (d && d.numeros) {
                const bolao = d.bolao || 'Sem Bolão';
                if (bolaoFiltro !== 'todos' && bolao !== bolaoFiltro) {
                    return;
                }
                cartoesFiltrados.push({
                    numeros: d.numeros,
                    trevos: d.trevos || null,
                    mesSorte: d.mesSorte || null,
                    bolao: bolao,
                    tipoParticipacao: d.tipoParticipacao || 'exclusivo'
                });
            }
        });

        if (cartoesFiltrados.length === 0) {
            area.innerHTML = `<div class="empty-state">📋 Nenhum cartão encontrado para este bolão</div>`;
            hideLoading();
            return;
        }

        const cartoesOrdenados = ordenarCartoesPorAcertos(cartoesFiltrados, numerosSorteados, trevosSorteados, numerosSorteados2);
        const chancesHtml = calcularChancesBolao(cartoesFiltrados, loteria) + gerarComposicaoBolao(cartoesFiltrados, loteria);

        const premios = calcularPremios(cartoesOrdenados, numerosSorteados, loteria, trevosSorteados, mesSorteSorteado, numerosSorteados2);

        const melhorCartaoSalvo = cartoesOrdenados[0];
        const melhorAcertosSalvo = melhorCartaoSalvo ? acertosNoMelhorSorteio(melhorCartaoSalvo, numerosSorteados, numerosSorteados2) : 0;
        // Dupla Sena: destaque de número batido vale pra qualquer um dos 2 sorteios
        // Dupla Sena: cada sorteio é conferido à parte (achado real 19/11:
        // pintar de verde quem saiu em QUALQUER sorteio fazia uma quadra do
        // 2º sorteio + 1 número do 1º parecer uma quina). O troféu usa só o
        // sorteio em que o melhor cartão acertou mais.
        let sorteadosTrofeu = numerosSorteados, rotuloSorteioTrofeu = '';
        if (numerosSorteados2 && melhorCartaoSalvo) {
            const a1 = melhorCartaoSalvo.numeros.filter(n => numerosSorteados.includes(n)).length;
            const a2 = melhorCartaoSalvo.numeros.filter(n => numerosSorteados2.includes(n)).length;
            if (a2 > a1) { sorteadosTrofeu = numerosSorteados2; rotuloSorteioTrofeu = ' no 2º sorteio'; }
            else rotuloSorteioTrofeu = ' no 1º sorteio';
        }
        const melhorAcertosTrevoSalvo = (melhorCartaoSalvo && trevosSorteados)
            ? (melhorCartaoSalvo.trevos || []).filter(t => trevosSorteados.includes(t)).length : 0;

        // Os números sorteados NÃO aparecem mais aqui — pedido do usuário
        // é vê-los bem PERTO do primeiro cartão (o que mais acertou), não
        // só "no início do resumo". Como #resultadosArea (este bloco) fica
        // antes de #cartoesArea na página (ver index.html) mas ainda não é
        // adjacente ao cartão em si, o bloco de números é injetado direto
        // em #cartoesArea, logo acima do primeiro cartão da lista ordenada
        // — ver mostrarCartoes(). Aqui mostra só o resumo (troféu/potencial/
        // prêmios), sem duplicar os números.
        let html = gerarBannerTrofeu(melhorCartaoSalvo, melhorAcertosSalvo, loteria, sorteadosTrofeu, trevosSorteados, melhorAcertosTrevoSalvo, rotuloSorteioTrofeu);
        html += chancesHtml;
        html += `<div class="resultado-resumo${loteria === 'duplasena' ? ' dupla' : ''}">`;

        if (loteria === 'mega') {
            html += `
                <div class="resultado-resumo-item"><div class="resultado-resumo-numero" style="color:#f59e0b">${premios.sena}</div><div class="resultado-resumo-label">SENA</div></div>
                <div class="resultado-resumo-item"><div class="resultado-resumo-numero" style="color:#eab308">${premios.quina}</div><div class="resultado-resumo-label">QUINA</div></div>
                <div class="resultado-resumo-item"><div class="resultado-resumo-numero" style="color:#a855f7">${premios.quadra}</div><div class="resultado-resumo-label">QUADRA</div></div>
                <div class="resultado-resumo-item"><div class="resultado-resumo-numero" style="color:#3b82f6">${premios.terno}</div><div class="resultado-resumo-label">TERNO</div></div>
                <div class="resultado-resumo-item"><div class="resultado-resumo-numero" style="color:#64748b">${premios.duque}</div><div class="resultado-resumo-label">DUQUE</div></div>`;
        } else if (loteria === 'lotofacil') {
            html += `
                <div class="resultado-resumo-item"><div class="resultado-resumo-numero" style="color:#f59e0b">${premios.pontos15}</div><div class="resultado-resumo-label">15 PTS</div></div>
                <div class="resultado-resumo-item"><div class="resultado-resumo-numero" style="color:#eab308">${premios.pontos14}</div><div class="resultado-resumo-label">14 PTS</div></div>
                <div class="resultado-resumo-item"><div class="resultado-resumo-numero" style="color:#a855f7">${premios.pontos13}</div><div class="resultado-resumo-label">13 PTS</div></div>
                <div class="resultado-resumo-item"><div class="resultado-resumo-numero" style="color:#3b82f6">${premios.pontos12}</div><div class="resultado-resumo-label">12 PTS</div></div>
                <div class="resultado-resumo-item"><div class="resultado-resumo-numero" style="color:#64748b">${premios.pontos11}</div><div class="resultado-resumo-label">11 PTS</div></div>`;
        } else if (loteria === 'maismilionaria') {
            html += gerarResumoPremiosMilionaria(premios);
        } else if (loteria === 'duplasena') {
            // Número grande = PRÊMIOS; embaixo, em quantos cartões saíram.
            for (const [suf, rotulo, sorteados] of [['', '1º sorteio', numerosSorteados], ['2', '2º sorteio', numerosSorteados2 || []]]) {
                html += `<div class="resultado-resumo-titulo${suf ? ' sorteio2' : ''}">${rotulo}</div>`;
                for (const [chave, j, cor] of [['sena', 6, '#f59e0b'], ['quina', 5, '#eab308'], ['quadra', 4, '#a855f7'], ['terno', 3, '#3b82f6']]) {
                    const qtd = premios[chave + suf];
                    const nc = qtd ? cartoesNaFaixa(cartoesOrdenados, sorteados, j) : 0;
                    html += `<div class="resultado-resumo-item"><div class="resultado-resumo-numero" style="color:${cor}">${qtd}</div><div class="resultado-resumo-label">${chave.toUpperCase()}${qtd === 1 ? '' : 'S'}</div>${nc ? `<div class="resultado-resumo-sub">em ${nc} ${nc === 1 ? 'cartão' : 'cartões'}</div>` : ''}</div>`;
                }
            }
        } else if (loteria === 'diadesorte') {
            html += `
                <div class="resultado-resumo-item"><div class="resultado-resumo-numero" style="color:#f59e0b">${premios.pontos7}</div><div class="resultado-resumo-label">7 PTS</div></div>
                <div class="resultado-resumo-item"><div class="resultado-resumo-numero" style="color:#eab308">${premios.pontos6}</div><div class="resultado-resumo-label">6 PTS</div></div>
                <div class="resultado-resumo-item"><div class="resultado-resumo-numero" style="color:#a855f7">${premios.pontos5}</div><div class="resultado-resumo-label">5 PTS</div></div>
                <div class="resultado-resumo-item"><div class="resultado-resumo-numero" style="color:#3b82f6">${premios.pontos4}</div><div class="resultado-resumo-label">4 PTS</div></div>
                <div class="resultado-resumo-item"><div class="resultado-resumo-numero" style="color:#b45309">${premios.mes}</div><div class="resultado-resumo-label">MÊS DA SORTE</div></div>`;
        } else {
            html += `
                <div class="resultado-resumo-item"><div class="resultado-resumo-numero" style="color:#f59e0b">${premios.quina}</div><div class="resultado-resumo-label">QUINA</div></div>
                <div class="resultado-resumo-item"><div class="resultado-resumo-numero" style="color:#a855f7">${premios.quadra}</div><div class="resultado-resumo-label">QUADRA</div></div>
                <div class="resultado-resumo-item"><div class="resultado-resumo-numero" style="color:#3b82f6">${premios.terno}</div><div class="resultado-resumo-label">TERNO</div></div>
                <div class="resultado-resumo-item"><div class="resultado-resumo-numero" style="color:#64748b">${premios.duque}</div><div class="resultado-resumo-label">DUQUE</div></div>`;
        }
        html += `<div class="resultado-resumo-item resumo-cartoes"><div class="resultado-resumo-numero">${cartoesOrdenados.length}</div><div class="resultado-resumo-label">CARTÕES</div></div>`;
        html += `</div>`;
        html += notaApostaMultiplaHtml(cartoesOrdenados, loteria);

        html += `<button id="btnWhatsAppResultado" style="background:#25D366; width:100%; padding:12px; border-radius:30px; margin-bottom:20px; font-weight:bold;">📱 COMPARTILHAR RESULTADO NO WHATSAPP</button>`;
        html += `<div class="aviso-conferido" style="background: #d1fae5; padding: 8px; border-radius: 12px; text-align: center; font-size: 12px; color: #065f46; margin-top: 10px;">
                    ✅ Resultado já conferido anteriormente
                </div>`;

        // Números sorteados logo aqui — bem acima do primeiro cartão da
        // lista abaixo (cartoesOrdenados[0] = o que mais acertou, ver
        // ordenarCartoesPorAcertos). Essa lista é renderizada INLINE
        // dentro deste mesmo bloco (não em #cartoesArea, que fica sem uso
        // neste fluxo de "resultado já salvo") — por isso entram aqui
        // dentro, não no topo do resumo lá em cima.
        html += `<div class="numeros-sorteados-titulo">🎱 ${numerosSorteados2 ? '1º Sorteio' : 'Números Sorteados'}</div>`;
        html += `<div class="numeros-sorteados" id="numerosSorteadosLista">${numerosSorteados.map(n => `<div class="numero-sorteado-card" id="sorteado-${n}">${n.toString().padStart(2,'0')}</div>`).join('')}</div>`;
        if (numerosSorteados2) {
            html += `<div class="numeros-sorteados-titulo">🎱 2º Sorteio</div>`;
            html += `<div class="numeros-sorteados">${numerosSorteados2.map(n => `<div class="numero-sorteado-card sorteio2" id="sorteado2-${n}">${n.toString().padStart(2,'0')}</div>`).join('')}</div>`;
            html += `<div class="legenda-sorteios">Cada cartão é conferido em cada sorteio separadamente: <span class="numero-acertado">00</span> acerto no 1º <span class="numero-acertado sorteio2">00</span> acerto no 2º</div>`;
        }
        if (loteria === 'maismilionaria' && trevosSorteados) {
            html += `<div class="numeros-sorteados-titulo">🍀 Trevos Sorteados</div>`;
            html += `<div class="numeros-sorteados">${trevosSorteados.map(t => `<div class="numero-sorteado-card" style="background:#16a34a;">${t}</div>`).join('')}</div>`;
        }
        if (loteria === 'diadesorte' && mesSorteSorteado) {
            html += `<div class="numeros-sorteados-titulo">📅 Mês da Sorte</div>`;
            html += `<div class="numeros-sorteados"><div class="numero-sorteado-card" style="background:#b45309;width:auto;padding:0 14px;">${nomeMesSorte(mesSorteSorteado)}</div></div>`;
        }

        // Sublinhado "quase" nos outros cartões: mesmas loterias das setas.
        const comSublinhado = LOTERIAS_COM_SETAS.includes(loteria);
        if (comSublinhado) html += `<div class="legenda-quase">🎯 <strong>Ficou perto:</strong> seta no melhor cartão e <span class="quase-exemplo">número sublinhado</span> nos outros, quando o cartão acertou 3 ou mais e o número ficou a até 2 de um sorteado.</div>`;
        let _indiceCartao = -1;
        for (const cartao of cartoesOrdenados) {
            _indiceCartao++;
            const acertos = acertosNoMelhorSorteio(cartao, numerosSorteados, numerosSorteados2);
            const acertosTrevo = (loteria === 'maismilionaria' && trevosSorteados)
                ? (cartao.trevos || []).filter(t => trevosSorteados.includes(t)).length : null;
            let corAcertos;
            if (loteria === 'diadesorte') {
                if (acertos >= 7) corAcertos = '#f59e0b';
                else if (acertos === 6) corAcertos = '#eab308';
                else if (acertos === 5) corAcertos = '#a855f7';
                else if (acertos === 4) corAcertos = '#3b82f6';
                else corAcertos = '#cbd5e1';
            } else if (loteria === 'mega' || loteria === 'maismilionaria' || loteria === 'duplasena') {
                if (acertos >= 6) corAcertos = '#f59e0b';
                else if (acertos === 5) corAcertos = '#eab308';
                else if (acertos === 4) corAcertos = '#a855f7';
                else if (acertos === 3) corAcertos = '#3b82f6';
                else corAcertos = '#cbd5e1';
            } else {
                if (acertos >= 5) corAcertos = '#f59e0b';
                else if (acertos === 4) corAcertos = '#eab308';
                else if (acertos === 3) corAcertos = '#a855f7';
                else corAcertos = '#cbd5e1';
            }

            const tipoParticipacao = (cartao.tipoParticipacao === 'cota' ? '🎟️ Cota' : '👥 Exclusivo')
                + ` · ${cartao.numeros.length} números`
                + (cartao.trevos ? ` + ${cartao.trevos.length} trevos` : '');

            const acertouMes = !!(mesSorteSorteado && cartao.mesSorte === mesSorteSorteado);
            const rotuloAcertos = numerosSorteados2
                ? `<span style="white-space:nowrap">1º sorteio: ${cartao.numeros.filter(n => numerosSorteados.includes(n)).length}</span> · <span style="white-space:nowrap">2º sorteio: ${cartao.numeros.filter(n => numerosSorteados2.includes(n)).length}</span>`
                : (acertosTrevo === null ? `${acertos} acertos` : `${acertos} núm + ${acertosTrevo} trevo${acertosTrevo === 1 ? '' : 's'}`)
                + (acertouMes ? ' + mês' : '');

            // id no número só do MELHOR cartão (índice 0, o primeiro da
            // lista já ordenada por acertos) — é nele que as setas de
            // "quase acertou" apontam (ver desenharSetasProximidade);
            // os outros cartões não precisam do id.
            html += `<div class="cartao-item-unificado"${_indiceCartao === 0 ? ' id="melhorCartaoContainer"' : ''}>
                        <div class="cartao-header">
                            <span class="cartao-bolao">${cartao.bolao} - ${tipoParticipacao}</span>
                            <span class="cartao-acertos" style="background:${corAcertos};">${rotuloAcertos}</span>
                        </div>
                        ${numerosSorteados2 ? linhasDuplaSenaHtml(cartao.numeros, numerosSorteados, numerosSorteados2, _indiceCartao === 0, comSublinhado && _indiceCartao > 0) : `<div class="cartao-numeros">
                            ${(() => {
                                const quase = comSublinhado && _indiceCartao > 0 ? numerosQuase(cartao.numeros, numerosSorteados) : null;
                                return cartao.numeros.map(n => _spanNumeroCartao(n, 'numero-acertado', numerosSorteados.includes(n), quase,
                                    _indiceCartao === 0 ? ` id="cartaonum-${n}"` : '')).join('');
                            })()}
                        </div>`}
                        ${cartao.trevos ? `<div class="cartao-numeros" style="margin-top:4px;">
                            ${cartao.trevos.map(t => {
                                const acertou = trevosSorteados && trevosSorteados.includes(t);
                                return `<span class="${acertou ? 'numero-acertado' : 'numero-normal'}" style="border-radius:50%;">🍀${t}</span>`;
                            }).join('')}
                        </div>` : ''}
                        ${cartao.mesSorte ? `<div class="cartao-numeros" style="margin-top:4px;">${badgeMesSortePublico(cartao.mesSorte, mesSorteSorteado ? cartao.mesSorte === mesSorteSorteado : null)}</div>` : ''}
                    </div>`;
        }

        area.innerHTML = html;

        const btnWhats = document.getElementById('btnWhatsAppResultado');
        if (btnWhats) btnWhats.addEventListener('click', compartilharWhatsApp);

        ultimoResultadoConcurso = concurso;
        const cartoesFaixa = {};
        if (numerosSorteados2) {
            for (const [suf, sorteados] of [['', numerosSorteados], ['2', numerosSorteados2]]) {
                for (const [chave, j] of [['sena', 6], ['quina', 5], ['quadra', 4], ['terno', 3]]) {
                    cartoesFaixa[chave + suf] = cartoesNaFaixa(cartoesOrdenados, sorteados, j);
                }
            }
        }
        ultimoResultadoDados = { numeros: numerosSorteados, numeros2: numerosSorteados2, trevos: trevosSorteados, mesSorte: mesSorteSorteado, premios, cartoesFaixa };

        // Setas "quase acertou" — pedido do usuário, só na Mega por
        // enquanto ("na conferência da mega-sena... quando o número for
        // próximo"), focando sempre no melhor cartão (cartoesOrdenados[0]
        // — ver melhorCartaoSalvo acima). Espera o layout assentar
        // (requestAnimationFrame) antes de medir posição dos números.
        // v118: também Quina, +Milionária e Dupla Sena (pedido do usuário:
        // "fundamentais pra mostrar como perto ficamos"). Lotofácil (15 de
        // 25) e Dia de Sorte (7 de 31) ficam de fora: dezenas tão densas
        // que quase todo número fica a 2 de outro — as setas virariam ruído.
        // Dupla Sena: 1 grupo de setas por sorteio, cada um apontando pra
        // linha daquele sorteio no melhor cartão.
        if (LOTERIAS_COM_SETAS.includes(loteria) && melhorCartaoSalvo) {
            const grupos = [{ sorteados: numerosSorteados, idOrigem: 'sorteado-', idDestino: 'cartaonum-', cor: '#991b1b' }];
            if (numerosSorteados2) grupos.push({ sorteados: numerosSorteados2, idOrigem: 'sorteado2-', idDestino: 'cartaonum2-', cor: '#1e3a8a' });
            requestAnimationFrame(() => desenharSetasProximidade(grupos, melhorCartaoSalvo.numeros));
        }

        console.log(`✅ Resultado exibido com ${cartoesOrdenados.length} cartões ordenados`);
    } catch (error) {
        console.error('Erro ao exibir resultado salvo:', error);
        area.innerHTML = '<div class="empty-state">❌ Erro ao carregar resultado salvo</div>';
    } finally {
        hideLoading();
    }
}

// ========== SETAS "QUASE ACERTOU" ==========
// Pedido do usuário: "na conferência da mega-sena sistema fizesse essas
// setas quando o número for próximo... focando no melhor cartão de
// todos e se o número ficar até 2 números de diferença... exemplo
// sorteou 5 e temos 7". Pra cada número sorteado que NÃO foi acerto, se
// o melhor cartão tiver um número (também sem ser acerto) a até 2 de
// distância, desenha uma seta ligando os dois — só no melhor cartão
// (cartoesOrdenados[0]), não em todos, pra não poluir a tela.
let _setasProximidadeResizeListener = null;
const LOTERIAS_COM_SETAS = ['mega', 'quina', 'maismilionaria', 'duplasena'];
// v120: pedido do usuário — seta só quando o cartão acertou pelo menos 3
// números NAQUELE sorteio (aí o "quase" significa quadra/quina/sena);
// com 1 ou 2 acertos não mostra seta nenhuma.
const MIN_ACERTOS_SETAS = 3;
function gruposComSetas(grupos, numerosCartao) {
    return grupos.filter(g => numerosCartao.filter(n => g.sorteados.includes(n)).length >= MIN_ACERTOS_SETAS);
}

// Função pura (sem DOM) — fácil de testar isolada. Pra cada número
// sorteado que NÃO foi acerto, acha o número do cartão (também sem ser
// acerto) mais próximo, até 2 de distância. Casamento guloso pelo PAR
// mais próximo primeiro (não pela ordem dos números) — achado real ao
// testar: processar os sorteados em ordem crescente deixava um sorteado
// mais distante "roubar" um número do cartão de um sorteado mais
// próximo que ainda nem tinha sido considerado (ex.: sorteados [5,6] e
// cartão [7] — 5 reivindicava o 7 antes de 6 ser avaliado, mesmo o 6
// estando mais perto). Cada sorteado e cada número do cartão só entram
// em 1 par, pra não empilhar várias setas na mesma bolinha quando
// desenhado. Retorna uma lista de [sorteado, doCartao].
function calcularParesProximidade(numerosSorteados, numerosCartao) {
    const naoAcertosCartao = numerosCartao.filter(n => !numerosSorteados.includes(n));
    const naoAcertosSorteados = numerosSorteados.filter(n => !numerosCartao.includes(n));

    const candidatos = [];
    for (const sorteado of naoAcertosSorteados) {
        for (const doCartao of naoAcertosCartao) {
            const dist = Math.abs(sorteado - doCartao);
            if (dist <= 2) candidatos.push({ sorteado, doCartao, dist });
        }
    }
    // Mais próximos primeiro; desempate determinístico pelos próprios
    // números, pra não depender da ordem de iteração do objeto/array.
    candidatos.sort((a, b) => a.dist - b.dist || a.sorteado - b.sorteado || a.doCartao - b.doCartao);

    const sorteadosUsados = new Set();
    const cartaoUsados = new Set();
    const pares = [];
    for (const c of candidatos) {
        if (sorteadosUsados.has(c.sorteado) || cartaoUsados.has(c.doCartao)) continue;
        sorteadosUsados.add(c.sorteado);
        cartaoUsados.add(c.doCartao);
        pares.push([c.sorteado, c.doCartao]);
    }
    return pares;
}

function desenharSetasProximidade(grupos, numerosCartao) {
    // Compatível com a chamada antiga (lista de números sorteados).
    if (Array.isArray(grupos) && typeof grupos[0] === 'number') {
        grupos = [{ sorteados: grupos, idOrigem: 'sorteado-', idDestino: 'cartaonum-', cor: '#991b1b' }];
    }
    // Remove a seta antiga (se o usuário trocar de concurso/bolão e essa
    // função rodar de novo) antes de desenhar a nova.
    const svgAntigo = document.getElementById('svgSetasProximidade');
    if (svgAntigo) svgAntigo.remove();

    const area = document.getElementById('resultadosArea');
    const container = document.getElementById('melhorCartaoContainer');
    if (!area || !container) return;

    const todosPares = gruposComSetas(grupos, numerosCartao).flatMap(g => calcularParesProximidade(g.sorteados, numerosCartao)
        .map(par => ({ par, g })));
    if (todosPares.length === 0) return;

    const areaRect = area.getBoundingClientRect();
    area.style.position = area.style.position || 'relative';

    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('id', 'svgSetasProximidade');
    svg.setAttribute('width', areaRect.width);
    svg.setAttribute('height', areaRect.height);
    svg.style.cssText = 'position:absolute; top:0; left:0; pointer-events:none; z-index:5; overflow:visible;';

    svg.innerHTML = `
        <defs>${[...new Set(grupos.map(g => g.cor))].map((cor, i) => `
            <marker id="setaProximidadePonta${i}" markerWidth="8" markerHeight="8" refX="4" refY="4" orient="auto">
                <path d="M0,0 L8,4 L0,8 Z" fill="${cor}"></path>
            </marker>`).join('')}
        </defs>`;
    const coresMarcador = [...new Set(grupos.map(g => g.cor))];

    let setasDesenhadas = 0;
    for (const { par: [sorteado, doCartao], g } of todosPares) {
        const elOrigem = document.getElementById(`${g.idOrigem}${sorteado}`);
        const elDestino = document.getElementById(`${g.idDestino}${doCartao}`);
        if (!elOrigem || !elDestino) continue;

        const rOrigem = elOrigem.getBoundingClientRect();
        const rDestino = elDestino.getBoundingClientRect();

        const x1 = rOrigem.left + rOrigem.width / 2 - areaRect.left;
        const y1 = rOrigem.bottom - areaRect.top;
        const x2 = rDestino.left + rDestino.width / 2 - areaRect.left;
        const y2 = rDestino.top - areaRect.top;

        // Curva suave (não reta) pra ficar com a cara de "seta desenhada à
        // mão", mais próxima do exemplo que o usuário mostrou. Achado
        // real do usuário ("a seta cobriu o número"): a ponta parava
        // 10px DENTRO da bolinha (y2 + 10), cobrindo o número — agora
        // para um pouco ANTES do topo da bolinha (y2 - 6), não em cima.
        const y2Final = y2 - 6;
        const meioY = (y1 + y2Final) / 2;
        const path = document.createElementNS(svgNS, 'path');
        path.setAttribute('d', `M ${x1} ${y1} C ${x1} ${meioY}, ${x2} ${meioY}, ${x2} ${y2Final}`);
        path.setAttribute('stroke', g.cor);
        path.setAttribute('stroke-width', '3');
        path.setAttribute('fill', 'none');
        path.setAttribute('marker-end', `url(#setaProximidadePonta${coresMarcador.indexOf(g.cor)})`);
        svg.appendChild(path);
        setasDesenhadas++;
    }

    if (setasDesenhadas > 0) {
        area.appendChild(svg);
    }

    // Redesenha ao redimensionar (layout responsivo pode mover os
    // números de lugar) — só 1 listener vivo por vez.
    if (_setasProximidadeResizeListener) {
        window.removeEventListener('resize', _setasProximidadeResizeListener);
    }
    _setasProximidadeResizeListener = () => desenharSetasProximidade(grupos, numerosCartao);
    window.addEventListener('resize', _setasProximidadeResizeListener);
}

// ========== MOSTRAR CARTÕES COM FILTRO POR BOLÃO ==========
// ========== MOSTRAR CARTÕES COM FILTRO POR BOLÃO E PROBABILIDADES ==========
// trevosSorteados só é relevante (e só é passado) pra +Milionária.
async function mostrarCartoes(numerosSorteados = null, trevosSorteados = null) {
    const concurso = document.getElementById('concursoSelect').value;
    const container = document.getElementById('cartoesArea');
    const potencialArea = document.getElementById('potencialArea');
    const bolaoSelect = document.getElementById('bolaoSelect');

    if (!container) return;

    if (!concurso) {
        container.innerHTML = '<div class="empty-state">📋 Selecione um concurso para ver os cartões</div>';
        if (potencialArea) potencialArea.innerHTML = '';
        return;
    }
    
    const loteria = loteriaAtual;
    const resultado = await lerResultadoConferido(loteria, concurso);
    if (!selecaoAindaAtual(loteria, concurso)) return;
    if (resultado.estado === 'conferido') {
        console.log('✅ Resultado já conferido, exibindo resultado salvo com marcação');
        await exibirResultadoSalvo(loteria, concurso, resultado.dados.numeros);
        return;
    }
    // Só diz "Aguardando" depois que o banco RESPONDEU que não há resultado.
    const areaResultado = document.getElementById('resultadosArea');
    if (areaResultado) areaResultado.innerHTML = resultado.estado === 'erro' ? HTML_ERRO_RESULTADO : HTML_AGUARDANDO_RESULTADO;
    
    const bolaoFiltro = bolaoSelect ? bolaoSelect.value : 'todos';
    
    container.innerHTML = '<div class="loading-skeleton">🔄 Carregando cartões...</div>';
    
    try {
        const listaCartoes = await lerCartoesConcurso(loteria, concurso);
        if (!selecaoAindaAtual(loteria, concurso, bolaoFiltro)) return;

        const filtrados = [];
        listaCartoes.forEach(d => {
            if (d && d.numeros) {
                const bolao = d.bolao || 'Sem Bolão';
                if (bolaoFiltro !== 'todos' && bolao !== bolaoFiltro) {
                    return;
                }
                filtrados.push({
                    id: d.id,
                    concurso: d.concurso,
                    bolao: bolao,
                    numeros: d.numeros,
                    trevos: d.trevos || null,
                    mesSorte: d.mesSorte || null,
                    tipo: d.tipo,
                    tipoParticipacao: d.tipoParticipacao || 'exclusivo'
                });
            }
        });

        if (filtrados.length === 0) {
            container.innerHTML = `<div class="empty-state">📋 Nenhum cartão da ${NOME_LOTERIA[loteriaAtual] || loteriaAtual.toUpperCase()} para o concurso ${concurso} ${bolaoFiltro !== 'todos' ? 'no bolão ' + bolaoFiltro : ''}</div>`;
            if (potencialArea) potencialArea.innerHTML = '';
            return;
        }

        // --- CALCULAR PROBABILIDADES DO BOLÃO FILTRADO ---
        // Renderizado em #potencialArea, SEPARADO de #cartoesArea — pedido
        // do usuário pra o botão Conferir (entre os dois na página) aparecer
        // logo depois da probabilidade, sem precisar rolar a lista inteira
        // de cartões primeiro.
        const chancesHtml = calcularChancesBolao(filtrados, loteriaAtual) + gerarComposicaoBolao(filtrados, loteriaAtual);
        if (potencialArea) potencialArea.innerHTML = chancesHtml;

        // --- ORDENAR POR BOLÃO ---
        const porBolao = {};
        filtrados.forEach(c => {
            const b = c.bolao || 'Sem Bolão';
            if (!porBolao[b]) porBolao[b] = [];
            porBolao[b].push(c);
        });

        // Pedido do usuário: números sorteados bem PERTO do primeiro
        // cartão que mais acertou (ordenarCartoesPorAcertos, abaixo,
        // sempre coloca o de mais acertos primeiro) — por isso entram
        // aqui, logo antes do primeiro grupo de bolão/cartão, não lá no
        // resumo (gerarBannerTrofeu), que fica numa seção separada.
        let html = numerosSorteados ? (
            `<div class="numeros-sorteados-titulo">🎱 Números Sorteados</div>` +
            `<div class="numeros-sorteados">${numerosSorteados.map(n => `<div class="numero-sorteado-card">${n.toString().padStart(2,'0')}</div>`).join('')}</div>`
        ) : '';
        if (loteriaAtual === 'maismilionaria' && trevosSorteados) {
            html += `<div class="numeros-sorteados-titulo">🍀 Trevos Sorteados</div>` +
                `<div class="numeros-sorteados">${trevosSorteados.map(t => `<div class="numero-sorteado-card" style="background:#16a34a;">${t}</div>`).join('')}</div>`;
        }

        for (const [bolao, listaOriginal] of Object.entries(porBolao)) {
            // Cartões com mais acertos primeiro — sem isso, a ordem era a de
            // gravação no Firestore, não a de acertos.
            const lista = ordenarCartoesPorAcertos(listaOriginal, numerosSorteados, trevosSorteados);
            html += `<div style="margin-bottom:20px"><div style="background:#3b82f6;color:white;padding:8px 12px;border-radius:8px;margin-bottom:10px;">🎯 ${bolao}</div>`;
            html += `<div style="display:flex;flex-direction:column;gap:10px;">`;

            for (const cartao of lista) {
                const tipoParticipacao = (cartao.tipoParticipacao === 'cota' ? '🎟️ Cota' : '👥 Exclusivo')
                    + ` · ${cartao.numeros.length} números`
                    + (cartao.trevos ? ` + ${cartao.trevos.length} trevos` : '');
                const acertosCount = numerosSorteados ? cartao.numeros.filter(n => numerosSorteados.includes(n)).length : 0;
                const acertosTrevoCount = (trevosSorteados && cartao.trevos)
                    ? cartao.trevos.filter(t => trevosSorteados.includes(t)).length : null;
                const rotuloAcertos = acertosTrevoCount === null ? `${acertosCount} acertos`
                    : `${acertosCount} núm + ${acertosTrevoCount} trevo${acertosTrevoCount === 1 ? '' : 's'}`;

                const numsHtml = cartao.numeros.map(n => {
                    const acertou = numerosSorteados ? numerosSorteados.includes(n) : false;
                    return `<span style="background:${acertou ? '#10b981' : '#e2e8f0'};color:${acertou ? 'white' : '#333'};padding:6px 10px;border-radius:8px;font-family:monospace;font-size:12px;font-weight:${acertou ? 'bold' : 'normal'};min-width:35px;text-align:center;">${n.toString().padStart(2,'0')}</span>`;
                }).join('');
                const trevosHtmlCartao = cartao.trevos ? cartao.trevos.map(t => {
                    const acertou = trevosSorteados ? trevosSorteados.includes(t) : false;
                    return `<span style="background:${acertou ? '#10b981' : '#e2e8f0'};color:${acertou ? 'white' : '#333'};padding:6px 9px;border-radius:50%;font-family:monospace;font-size:12px;font-weight:${acertou ? 'bold' : 'normal'};min-width:14px;text-align:center;">🍀${t}</span>`;
                }).join('') : '';

                html += `<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:12px;">
                            <div style="display:flex;justify-content:space-between;margin-bottom:8px;">
                                <span style="font-weight:bold;font-size:12px;">${tipoParticipacao}</span>
                                ${numerosSorteados ? `<span style="background:#cbd5e1;padding:4px 10px;border-radius:20px;font-size:11px;">${rotuloAcertos}</span>` : ''}
                            </div>
                            <div style="display:flex;flex-wrap:wrap;gap:6px;justify-content:center;">${numsHtml}</div>
                            ${trevosHtmlCartao ? `<div style="display:flex;flex-wrap:wrap;gap:6px;justify-content:center;margin-top:6px;">${trevosHtmlCartao}</div>` : ''}
                            ${cartao.mesSorte ? `<div style="display:flex;justify-content:center;margin-top:6px;">${badgeMesSortePublico(cartao.mesSorte)}</div>` : ''}
                        </div>`;
            }
            html += `</div></div>`;
        }
        container.innerHTML = html;

        // --- ATUALIZAR PROBABILIDADES NO TÍTULO DO CARD ---
        const cardHeader = document.getElementById('cardHeaderConferencia');
        if (cardHeader) {
            const totalCartoes = filtrados.length;
            const loteriaNome = loteriaAtual === 'mega' ? 'MEGA' : (NOME_LOTERIA[loteriaAtual] || 'QUINA');
            cardHeader.innerHTML = `🎯 RESULTADO - ${loteriaNome} (${totalCartoes} cartões)`;
        }
        
    } catch (error) {
        console.error('Erro ao carregar cartões:', error);
        container.innerHTML = `<div class="empty-state">❌ Erro ao carregar cartões do concurso ${concurso}</div>`;
        if (potencialArea) potencialArea.innerHTML = '';
    }
}

// ========== CARTÕES NOVOS COM A PÁGINA JÁ ABERTA (v124) ==========
// Achado real (Dupla Sena 3036): o index lia o índice de cartões só ao
// abrir — com a página/app já aberto, cartões cadastrados depois no
// admin não apareciam até recarregar. Agora, ao voltar pra página ou
// trocar de loteria, relê o índice (1 leitura, no máx. a cada 30s) e,
// se mudou, recarrega tudo.
let _versaoIndiceSite = null;
// v140: { 'mega_3100': hash } — concursos com pacote na vitrine; null =
// índice sem vitrine (antes de o admin publicar os pacotes) ou não lido.
let _vitrineSite = null;

function assinaturaIndiceSite(d) {
    const v = (d && d.vitrine) || {};
    return String(d && d.versao) + '|' + Object.keys(v).sort().map(k => k + ':' + v[k]).join(',');
}

function filtrarIndicePelaVitrine(vitrine, ultimosConcursos, concursosMap, boloesMap) {
    const tem = (lot, n) => Object.prototype.hasOwnProperty.call(vitrine, `${lot}_${n}`);
    for (const lot of Object.keys(concursosMap)) {
        concursosMap[lot] = (concursosMap[lot] || []).filter(n => tem(lot, n));
        ultimosConcursos[lot] = concursosMap[lot].length ? Math.max(...concursosMap[lot]) : null;
        const porConcurso = boloesMap[lot] || {};
        for (const n of Object.keys(porConcurso)) if (!tem(lot, n)) delete porConcurso[n];
    }
}
let _ultimaChecagemIndice = 0;
let _recarregandoPorIndice = false;

async function indiceDeCartoesMudou() {
    if (!dadosCarregados || _recarregandoPorIndice) return false;
    const agora = Date.now();
    if (agora - _ultimaChecagemIndice < 30000) return false;
    _ultimaChecagemIndice = agora;
    try {
        const doc = await db.collection('meta').doc('cartoes_indice').get();
        return doc.exists && assinaturaIndiceSite(doc.data()) !== _versaoIndiceSite;
    } catch (e) {
        console.warn('Não consegui conferir se há cartões novos:', e);
        return false;
    }
}

async function recarregarSeHouverCartoesNovos() {
    if (!(await indiceDeCartoesMudou())) return false;
    _recarregandoPorIndice = true;
    try {
        showToast('🔄 Cartões novos cadastrados — atualizando...', 'info');
        await carregarDados();
    } finally {
        _recarregandoPorIndice = false;
    }
    return true;
}

document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') recarregarSeHouverCartoesNovos().catch(e => console.warn(e));
});

// ========== CARREGAMENTO PRINCIPAL ==========
async function carregarDados() {
    console.log('🔄 Carregando dados otimizado...');
    dadosCarregados = false;
    
    _cacheCartoesConcurso.clear();
    _cacheResultado.clear();
    adiantarUltimoConcurso(loteriaAtual);

    try {
        // 1 leitura em vez de todos os cartões a cada visita. v140: sem o
        // índice não há mais "ler a coleção inteira" (era o jeito mais fácil
        // de copiar todos os cartões); cai no aviso de erro e tenta de novo.
        const docIndice = await db.collection('meta').doc('cartoes_indice').get();
        if (!docIndice.exists) throw new Error('índice de cartões ainda não publicado');
        const indiceCartoes = docIndice.data();
        _versaoIndiceSite = assinaturaIndiceSite(indiceCartoes);
        _ultimaChecagemIndice = Date.now();
        _vitrineSite = (indiceCartoes.vitrine && typeof indiceCartoes.vitrine === 'object') ? indiceCartoes.vitrine : null;

        const ultimosConcursos = (indiceCartoes && indiceCartoes.ultimosConcursos) || {};
        const concursosMap = (indiceCartoes && indiceCartoes.concursosMap) || {};
        const boloesMap = (indiceCartoes && indiceCartoes.boloesMap) || {};
        // Índice gravado antes de uma loteria nova existir não tem a chave dela.
        for (const lot of TODAS_LOTERIAS) {
            if (ultimosConcursos[lot] === undefined) ultimosConcursos[lot] = null;
            if (!concursosMap[lot]) concursosMap[lot] = [];
            if (!boloesMap[lot]) boloesMap[lot] = {};
        }

        // v140: só os concursos que estão na vitrine (sorteados há até 60
        // dias, ou ainda por sortear) aparecem para escolher.
        if (_vitrineSite) filtrarIndicePelaVitrine(_vitrineSite, ultimosConcursos, concursosMap, boloesMap);

        for (const loteria of TODAS_LOTERIAS) {
            for (const concurso in boloesMap[loteria]) {
                boloesMap[loteria][concurso] = Array.from(boloesMap[loteria][concurso] || []);
            }
        }

        for (const loteria of TODAS_LOTERIAS) {
            concursosMap[loteria].sort((a, b) => b - a);
        }
        
        window.ultimosConcursos = ultimosConcursos;
        window.concursosDisponiveis = concursosMap;
        window.boloesDisponiveis = boloesMap;
        
        // resultado pedido junto com os cartões, sem esperar um pelo outro
        if (concursosMap[loteriaAtual][0]) lerResultadoConferido(loteriaAtual, String(concursosMap[loteriaAtual][0]));
        try { localStorage.setItem(_LS_ULTIMOS, JSON.stringify(ultimosConcursos)); } catch (e) { /* modo privado */ }

        const select = document.getElementById('concursoSelect');
        if (select) {
            const concursos = concursosMap[loteriaAtual] || [];
            let html = '<option value="">Selecione um concurso</option>';
            concursos.forEach(con => {
                html += `<option value="${con}">Concurso ${con}</option>`;
            });
            select.innerHTML = html;
            if (concursos.length > 0) {
                select.value = concursos[0];
            }
        }

        dadosCarregados = true;
        
        await atualizarSelectBoloesAsync();
        
        const bolaoSelect = document.getElementById('bolaoSelect');
        if (bolaoSelect && bolaoSelect.options.length > 1) {
            const ultimoIndice = bolaoSelect.options.length - 1;
            bolaoSelect.selectedIndex = ultimoIndice;
            console.log(`✅ Bolão selecionado automaticamente: ${bolaoSelect.value}`);
        }
        
        const concursoAtual = select ? select.value : null;
        
        if (concursoAtual && dadosCarregados) {
            const resultadoConferido = await verificarResultadoConferido(loteriaAtual, concursoAtual);
            if (resultadoConferido) {
                console.log('🎯 Resultado conferido encontrado! Exibindo direto...');
                await exibirResultadoSalvo(loteriaAtual, concursoAtual, resultadoConferido);
            } else {
                await mostrarCartoes();
            }
        } else {
            await mostrarCartoes();
        }
        
        // O que o visitante vê primeiro já está na tela; agora adianta os
        // resultados mais recentes das outras loterias (1 leitura cada). Os
        // cartões delas só são lidos ao tocar na loteria (cota do Firestore).
        for (const lot of TODAS_LOTERIAS) {
            if (lot !== loteriaAtual && ultimosConcursos[lot]) lerResultadoConferido(lot, String(ultimosConcursos[lot]));
        }

        if ('requestIdleCallback' in window) {
            requestIdleCallback(() => {
                carregarBolaoAtivo().catch(e => console.warn(e));
                carregarBolaoAberto().catch(e => console.warn(e));
            });
        } else {
            setTimeout(() => {
                carregarBolaoAtivo().catch(e => console.warn(e));
                carregarBolaoAberto().catch(e => console.warn(e));
            }, 500);
        }

    } catch (error) {
        console.error('Erro ao carregar dados:', error);
        showToast('❌ Erro ao carregar dados. Recarregue a página.', 'error');
        const areaResultado = document.getElementById('resultadosArea');
        if (areaResultado) areaResultado.innerHTML = HTML_ERRO_RESULTADO;
    }
}

// ========== ATUALIZAR SELECT DE BOLÕES (VERSÃO ASSÍNCRONA) ==========
async function atualizarSelectBoloesAsync() {
    const select = document.getElementById('bolaoSelect');
    if (!select) return;
    
    const concurso = document.getElementById('concursoSelect').value;
    if (!concurso) {
        select.innerHTML = '<option value="todos">Todos os bolões</option>';
        return;
    }
    
    try {
        const loteria = loteriaAtual;
        const listaCartoes = await lerCartoesConcurso(loteria, concurso);
        if (!selecaoAindaAtual(loteria, concurso)) return;

        const boloesSet = new Set();
        listaCartoes.forEach(d => {
            if (d && d.bolao) {
                boloesSet.add(d.bolao);
            }
        });
        
        const boloesLista = Array.from(boloesSet);
        let html = '<option value="todos">Todos os bolões</option>';
        for (const bolao of boloesLista) {
            html += `<option value="${bolao}">${bolao}</option>`;
        }
        select.innerHTML = html;
        console.log(`✅ ${boloesLista.length} bolões carregados para ${loteriaAtual} concurso ${concurso}`);
        
        if (boloesLista.length > 0) {
            select.value = boloesLista[boloesLista.length - 1];
        }
        
    } catch (error) {
        console.error('Erro ao buscar bolões:', error);
        select.innerHTML = '<option value="todos">Todos os bolões</option>';
    }
}

function atualizarSelectConcursos() {
    const concursosDisponiveis = window.concursosDisponiveis || {};
    const concursos = concursosDisponiveis[loteriaAtual] || [];
    
    const select = document.getElementById('concursoSelect');
    if (!select) return;
    
    let html = '<option value="">Selecione um concurso</option>';
    
    if (concursos.length === 0) {
        html = '<option value="">Nenhum concurso disponível</option>';
    } else {
        concursos.forEach(con => {
            html += `<option value="${con}">Concurso ${con}</option>`;
        });
    }
    
    select.innerHTML = html;

    if (concursos.length > 0) {
        select.value = concursos[0];
    }
}

// ========== TROCAR LOTERIA ==========
async function setLoteria(loteria) {
    if (loteriaAtual === loteria) return;
    
    console.log(`🔄 Trocando loteria de ${loteriaAtual} para ${loteria}`);
    loteriaAtual = loteria;
    
    const btnMega = document.getElementById('btnMegaSena');
    const btnLoto = document.getElementById('btnLotofacil');
    const btnQuina = document.getElementById('btnQuina');
    const btnMilionaria = document.getElementById('btnMaisMilionaria');
    const btnDiaDeSorte = document.getElementById('btnDiaDeSorte');
    if (btnDiaDeSorte) btnDiaDeSorte.classList.remove('active');
    const btnDuplaSena = document.getElementById('btnDuplaSena');
    if (btnDuplaSena) btnDuplaSena.classList.remove('active');

    btnMega.classList.remove('active');
    btnLoto.classList.remove('active');
    btnQuina.classList.remove('active');
    if (btnMilionaria) btnMilionaria.classList.remove('active');

    if (loteria === 'mega') {
        btnMega.classList.add('active');
        document.getElementById('cardHeaderConferencia').innerHTML = '🎯 RESULTADO - MEGA';
    } else if (loteria === 'lotofacil') {
        btnLoto.classList.add('active');
        document.getElementById('cardHeaderConferencia').innerHTML = '🎯 RESULTADO - LOTOFÁCIL';
    } else if (loteria === 'maismilionaria') {
        if (btnMilionaria) btnMilionaria.classList.add('active');
        document.getElementById('cardHeaderConferencia').innerHTML = '🎯 RESULTADO - +MILIONÁRIA';
    } else if (loteria === 'diadesorte') {
        if (btnDiaDeSorte) btnDiaDeSorte.classList.add('active');
        document.getElementById('cardHeaderConferencia').innerHTML = '🎯 RESULTADO - DIA DE SORTE';
    } else if (loteria === 'duplasena') {
        if (btnDuplaSena) btnDuplaSena.classList.add('active');
        document.getElementById('cardHeaderConferencia').innerHTML = '🎯 RESULTADO - DUPLA SENA';
    } else {
        btnQuina.classList.add('active');
        document.getElementById('cardHeaderConferencia').innerHTML = '🎯 RESULTADO - QUINA';
    }
    
    limparEstadoCompleto();

    // v124: cartões cadastrados depois que a página abriu
    if (await recarregarSeHouverCartoesNovos()) return;

    atualizarSelectConcursos();
    
    const select = document.getElementById('concursoSelect');
    const concursoAtual = select ? select.value : null;
    
    if (concursoAtual) {
        await atualizarSelectBoloesAsync();
        
        const bolaoSelect = document.getElementById('bolaoSelect');
        if (bolaoSelect && bolaoSelect.options.length > 1) {
            const ultimoIndice = bolaoSelect.options.length - 1;
            bolaoSelect.selectedIndex = ultimoIndice;
            console.log(`✅ Bolão selecionado automaticamente: ${bolaoSelect.value}`);
        }
        
        const resultadoConferido = await verificarResultadoConferido(loteriaAtual, concursoAtual);
        if (resultadoConferido) {
            await exibirResultadoSalvo(loteriaAtual, concursoAtual, resultadoConferido);
        } else {
            await mostrarCartoes();
        }
    } else {
        await mostrarCartoes();
    }
    
    const nomeToast = loteria === 'mega' ? 'MEGA' : (NOME_LOTERIA[loteria] || 'QUINA');
    showToast(`🔄 Mudou para ${nomeToast}`, 'info');
}

// ========== APLICAR SELEÇÃO VINDA DA URL (link "Ver Cartões" da
// consulta "Meus Bolões") ==========
// Ex.: index.html?loteria=mega&concurso=2830&bolao=Mega%20da%20Virada
// Roda depois que carregarDados() já deixou tudo com os padrões
// (loteria mega, concurso mais recente, algum bolão) — aqui só
// sobrescreve pro que veio na URL, reaproveitando os mesmos selects e
// funções de carregamento que o usuário usaria clicando manualmente.
async function aplicarSelecaoDaUrl() {
    const params = new URLSearchParams(window.location.search);
    const loteriaParam = params.get('loteria');
    const concursoParam = params.get('concurso');
    const bolaoParam = params.get('bolao');
    if (!loteriaParam && !concursoParam && !bolaoParam) return;

    if (loteriaParam && TODAS_LOTERIAS.includes(loteriaParam)) {
        await setLoteria(loteriaParam);
    }

    const concursoSelect = document.getElementById('concursoSelect');
    if (concursoParam && concursoSelect) {
        const existe = Array.from(concursoSelect.options).some(o => o.value === concursoParam);
        if (existe) {
            concursoSelect.value = concursoParam;
            await atualizarSelectBoloesAsync();
        } else {
            console.warn(`⚠️ Concurso ${concursoParam} (da URL) não encontrado nas opções disponíveis.`);
        }
    }

    const bolaoSelect = document.getElementById('bolaoSelect');
    if (bolaoParam && bolaoSelect) {
        const existe = Array.from(bolaoSelect.options).some(o => o.value === bolaoParam);
        if (existe) {
            bolaoSelect.value = bolaoParam;
        } else {
            console.warn(`⚠️ Bolão "${bolaoParam}" (da URL) não encontrado — mantendo seleção padrão.`);
            showToast('Não achamos esse bolão automaticamente — selecione abaixo.', 'warning');
        }
    }

    const concursoAtual = concursoSelect ? concursoSelect.value : null;
    if (concursoAtual) {
        const resultadoConferido = await verificarResultadoConferido(loteriaAtual, concursoAtual);
        if (resultadoConferido) {
            await exibirResultadoSalvo(loteriaAtual, concursoAtual, resultadoConferido);
        } else {
            await mostrarCartoes();
        }
    }

    // Veio de outra página — leva o olhar direto pro card de
    // cartões/conferência em vez de deixar no topo da hero.
    const cardConferencia = document.getElementById('cardHeaderConferencia');
    if (cardConferencia) {
        cardConferencia.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
}

// buscarResultadoInterno()/conferirResultados() foram removidas (pedido
// do usuário: "eu que confiro no admin... então não tem que ter botão
// de conferência no index"). A busca na API da Caixa + gravação em
// resultados_conferidos agora só acontece no admin.html
// (conferirComoAdmin, admin.js) — o site público só LÊ o que já foi
// conferido (verificarResultadoConferido/exibirResultadoSalvo), nunca
// grava nada. Ver firestore.rules: resultados_conferidos (create).
function compartilharWhatsApp() {
    if (!ultimoResultadoConcurso || !ultimoResultadoDados) {
        showToast('⚠️ Nenhum resultado para compartilhar', 'warning');
        return;
    }
    const { numeros, numeros2, trevos, mesSorte, dataSorteio, premios, cartoesFaixa } = ultimoResultadoDados;
    const linha = '──────────';
    let loteriaNome = NOME_LOTERIA[loteriaAtual] || 'QUINA';

    let msg = `*🏆 RESULTADO - ${loteriaNome}* 🎲\n🏆 Rumo ao Grande Prêmio!\n${linha}\n📌 Concurso: ${ultimoResultadoConcurso}\n🎯 ${numeros2 ? '1º Sorteio' : 'Números Sorteados'}:\n   ${numeros.join(' - ')}\n`;
    if (numeros2) msg += `🎯 2º Sorteio:\n   ${numeros2.join(' - ')}\n`;
    if (loteriaAtual === 'maismilionaria' && trevos) {
        msg += `🍀 Trevos Sorteados:\n   ${trevos.join(' - ')}\n`;
    }
    if (loteriaAtual === 'diadesorte' && mesSorte) {
        msg += `📅 Mês da Sorte: ${nomeMesSorte(mesSorte)}\n`;
    }
    
    if (dataSorteio) {
        let dataFormatada = '';
        try {
            if (typeof dataSorteio === 'string' && dataSorteio.includes('/')) {
                const partes = dataSorteio.split('/');
                if (partes.length === 3) {
                    dataFormatada = `${partes[0]}/${partes[1]}/${partes[2]}`;
                }
            } else if (dataSorteio instanceof Date && !isNaN(dataSorteio)) {
                dataFormatada = dataSorteio.toLocaleDateString('pt-BR');
            } else if (typeof dataSorteio === 'string' && dataSorteio.includes('-')) {
                const dataObj = new Date(dataSorteio);
                if (!isNaN(dataObj)) {
                    dataFormatada = dataObj.toLocaleDateString('pt-BR');
                } else {
                    dataFormatada = dataSorteio;
                }
            } else {
                dataFormatada = dataSorteio;
            }
        } catch(e) {
            dataFormatada = dataSorteio;
        }
        
        if (dataFormatada && dataFormatada !== 'Invalid Date') {
            msg += `📅 Sorteio: ${dataFormatada}\n`;
        }
    }
    
    msg += `${linha}\n📊 DESEMPENHO DO GRUPO:\n`;
    
    if (loteriaAtual === 'mega') {
        msg += `   ✨ Sena: ${premios.sena}\n   ✨ Quina: ${premios.quina}\n   ✨ Quadra: ${premios.quadra}\n   ✅ Terno: ${premios.terno}\n   ✅ Duque: ${premios.duque}\n\n`;
        if (premios.sena > 0) msg += `🎉🎉🎉 SENA! PARABÉNS! 🎉🎉🎉\n`;
        else if (premios.quina > 0) msg += `⭐ Quina! Quase lá!\n`;
        else if (premios.quadra > 0) msg += `⚠️ Quadra! Estamos no caminho certo!\n`;
        else msg += `💪 Vamos tentar novamente no próximo concurso.\n`;
    } else if (loteriaAtual === 'lotofacil') {
        msg += `   ✨ 15 Pontos: ${premios.pontos15}\n   ✨ 14 Pontos: ${premios.pontos14}\n   ✨ 13 Pontos: ${premios.pontos13}\n   ✅ 12 Pontos: ${premios.pontos12}\n   ✅ 11 Pontos: ${premios.pontos11}\n\n`;
        if (premios.pontos15 > 0) msg += `🎉🎉🎉 15 PONTOS! PARABÉNS! 🎉🎉🎉\n`;
        else if (premios.pontos14 > 0) msg += `⭐ 14 pontos! Muito perto!\n`;
        else if (premios.pontos13 > 0) msg += `⚠️ 13 pontos! Quase lá!\n`;
        else msg += `💪 Vamos tentar novamente no próximo concurso.\n`;
    } else if (loteriaAtual === 'maismilionaria') {
        // Achado real do usuário: a mensagem só listava as 6 faixas de
        // cima (4 a 6 números) — as 4 de baixo (3 e 2 números) também são
        // faixas de prêmio REAIS da Caixa (valor fixo, R$50/R$24/R$12/R$6),
        // só que só pagam combinadas com trevo (0 trevo não premia nessas
        // 2 faixas — ver tierChaveMilionaria). Completo com as 10, igual
        // já mostra no resumo do site (gerarResumoPremiosMilionaria).
        msg += `   ✨ 6N+2Trevos: ${premios.n6t2}\n   ✨ 6N+Trevo: ${premios.n6t}\n   ✨ 5N+2Trevos: ${premios.n5t2}\n   ✅ 5N+Trevo: ${premios.n5t}\n   ✅ 4N+2Trevos: ${premios.n4t2}\n   ✅ 4N+Trevo: ${premios.n4t}\n   🍀 3N+2Trevos: ${premios.n3t2}\n   🍀 3N+1Trevo: ${premios.n3t1}\n   🍀 2N+2Trevos: ${premios.n2t2}\n   🍀 2N+1Trevo: ${premios.n2t1}\n\n`;
        if (premios.n6t2 > 0) msg += `🎉🎉🎉 6 NÚMEROS + 2 TREVOS! PARABÉNS! 🎉🎉🎉\n`;
        else if (premios.n6t > 0) msg += `🎉🎉🎉 SENA! PARABÉNS! 🎉🎉🎉\n`;
        else if (premios.n5t2 > 0 || premios.n5t > 0) msg += `⭐ Quina! Quase lá!\n`;
        else if (premios.n4t2 > 0 || premios.n4t > 0) msg += `⚠️ Quadra! Estamos no caminho certo!\n`;
        else if (premios.n3t2 > 0 || premios.n3t1 > 0 || premios.n2t2 > 0 || premios.n2t1 > 0) msg += `🍀 Prêmio garantido nas faixas de 2 ou 3 números com trevo!\n`;
        else msg += `💪 Vamos tentar novamente no próximo concurso.\n`;
    } else if (loteriaAtual === 'duplasena') {
        const cf = cartoesFaixa || {};
        const item = (nome, chave) => `${nome}: ${premios[chave]}${premios[chave] && cf[chave] ? ` (em ${cf[chave]} ${cf[chave] === 1 ? 'cartão' : 'cartões'})` : ''}`;
        msg += `   1º sorteio — ✨ ${item('Sena', 'sena')} · ${item('Quina', 'quina')} · ${item('Quadra', 'quadra')} · ✅ ${item('Terno', 'terno')}\n`;
        msg += `   2º sorteio — ✨ ${item('Sena', 'sena2')} · ${item('Quina', 'quina2')} · ${item('Quadra', 'quadra2')} · ✅ ${item('Terno', 'terno2')}\n`;
        msg += `   _(cartão de 8 dezenas = 28 apostas: 4 acertos valem 6 quadras)_\n\n`;
        if (premios.sena + premios.sena2 > 0) msg += `🎉🎉🎉 SENA! PARABÉNS! 🎉🎉🎉\n`;
        else if (premios.quina + premios.quina2 > 0) msg += `⭐ Quina! Quase lá!\n`;
        else if (premios.quadra + premios.quadra2 > 0) msg += `⚠️ Quadra! Estamos no caminho certo!\n`;
        else if (premios.terno + premios.terno2 > 0) msg += `✅ Terno premiado!\n`;
        else msg += `💪 Vamos tentar novamente no próximo concurso.\n`;
    } else if (loteriaAtual === 'diadesorte') {
        msg += `   ✨ 7 Pontos: ${premios.pontos7}\n   ✨ 6 Pontos: ${premios.pontos6}\n   ✅ 5 Pontos: ${premios.pontos5}\n   ✅ 4 Pontos: ${premios.pontos4}\n   📅 Mês da Sorte: ${premios.mes} cartão(ões)\n\n`;
        if (premios.pontos7 > 0) msg += `🎉🎉🎉 7 PONTOS! PARABÉNS! 🎉🎉🎉\n`;
        else if (premios.pontos6 > 0) msg += `⭐ 6 pontos! Muito perto!\n`;
        else if (premios.pontos5 > 0 || premios.pontos4 > 0) msg += `⚠️ Premiados! Estamos no caminho certo!\n`;
        else if (premios.mes > 0) msg += `📅 Acertamos o Mês da Sorte!\n`;
        else msg += `💪 Vamos tentar novamente no próximo concurso.\n`;
    } else {
        msg += `   ✨ Quina: ${premios.quina}\n   ✨ Quadra: ${premios.quadra}\n   ✅ Terno: ${premios.terno}\n   ✅ Duque: ${premios.duque}\n\n`;
        if (premios.quina > 0) msg += `🎉🎉🎉 QUINA! PARABÉNS! 🎉🎉🎉\n`;
        else if (premios.quadra > 0) msg += `⚠️ Quadra! Quase lá!\n`;
        else msg += `💪 Vamos tentar novamente no próximo concurso.\n`;
    }
    
    msg += `${linha}\n🔗 Acesse o resultado completo:\n${urlDoSite()}`;
    
    const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
    const whatsappUrl = isMobile ? `https://api.whatsapp.com/send?text=${encodeURIComponent(msg)}` : `https://web.whatsapp.com/send?text=${encodeURIComponent(msg)}`;
    window.open(whatsappUrl, '_blank');
    showToast('📱 Abrindo WhatsApp...', 'info');
}

async function carregarBolaoAtivo() {
    const card = document.getElementById('cardBolaoAtivo');
    const container = document.getElementById('bolaoContainer');
    if (!card || !container) return;
    
    try {
        const configDoc = await db.collection('config_boloes').doc('ativos').get();
        if (!configDoc.exists) {
            card.style.display = 'none';
            return;
        }
        
        const dados = configDoc.data();
        let idsSelecionados = dados.ids || [];
        const statusMap = dados.status || {};
        const dataLimiteMap = dados.dataLimite || {};
        
        if (idsSelecionados.length === 0) {
            card.style.display = 'none';
            return;
        }
        
        const boloesAtivos = [];
        for (const id of idsSelecionados) {
            if (statusMap[id] === 'aberto' || statusMap[id] === 'andamento') {
                const doc = await db.collection('participantes').doc(id).get();
                if (doc.exists) {
                    boloesAtivos.push({ id: id, data: doc.data() });
                }
            }
        }
        
        if (boloesAtivos.length === 0) {
            card.style.display = 'none';
            return;
        }
        
        boloesAtivos.sort((a, b) => {
            const statusA = statusMap[a.id] || 'andamento';
            const statusB = statusMap[b.id] || 'andamento';
            const tituloA = (a.data.titulo || '').toLowerCase();
            const tituloB = (b.data.titulo || '').toLowerCase();
            
            if (statusA === 'aberto' && statusB !== 'aberto') return -1;
            if (statusA !== 'aberto' && statusB === 'aberto') return 1;
            if (tituloA < tituloB) return -1;
            if (tituloA > tituloB) return 1;
            return 0;
        });
        
        card.style.display = 'block';
        let html = '';
        
        for (const bolao of boloesAtivos) {
            const participantes = bolao.data.participantes || [];
            const pessoasQuitadas = participantes.filter(p => p.situacao === 'quitado' || p.situacao === 'pago');
            const totalPessoasQuitadas = pessoasQuitadas.length;
            const pessoasEmAndamento = participantes.filter(p => p.situacao !== 'quitado' && p.situacao !== 'pago');
            const totalPessoasEmAndamento = pessoasEmAndamento.length;
            const totalPessoas = participantes.length;
            
            const totalCotasQuitadas = pessoasQuitadas.reduce((acc, p) => acc + (p.quantidadeCotas || 1), 0);
            const totalCotasEmAndamento = pessoasEmAndamento.reduce((acc, p) => acc + (p.quantidadeCotas || 1), 0);
            const totalCotas = participantes.reduce((acc, p) => acc + (p.quantidadeCotas || 1), 0);
            
            const statusText = statusMap[bolao.id] === 'aberto' ? 'ABERTO' : 'EM ANDAMENTO';
            const statusClass = statusMap[bolao.id] === 'aberto' ? 'aberto' : 'andamento';
            
            const dataLimiteAdmin = dataLimiteMap[bolao.id] || '';
            let dataTexto = '';
            if (statusMap[bolao.id] === 'aberto' && dataLimiteAdmin) {
                let dataFormatada = dataLimiteAdmin;
                if (dataLimiteAdmin.match(/^\d{4}-\d{2}-\d{2}$/)) {
                    const [ano, mes, dia] = dataLimiteAdmin.split('-');
                    dataFormatada = `${dia}/${mes}/${ano}`;
                }
                dataTexto = `<div class="bolao-data">📅 Inscrições até ${dataFormatada}</div>`;
            }
            
            html += `
                <div class="bolao-card">
                    <div class="bolao-header">
                        <div class="bolao-nome">
                            <span>🎯</span> ${escapeHtml(bolao.data.titulo)}
                        </div>
                        <div class="bolao-status ${statusClass}">${statusText}</div>
                    </div>
                    <div class="bolao-body">
                        <div class="bolao-info">
                            <div class="bolao-valor">💰 R$ ${(bolao.data.valorPorCota || 0).toFixed(2).replace('.', ',')} <span style="font-size:12px;">/ cota</span></div>
                            ${dataTexto}
                        </div>
                        
                        <div style="margin-top: 8px; font-size: 12px; font-weight: bold; color: #475569;">👥 PESSOAS</div>
                        <div class="bolao-stats" style="margin-top: 4px;">
                            <div class="stat-item">
                                <div class="stat-number quitado">${totalPessoasQuitadas}</div>
                                <div class="stat-label">✅ QUITADOS</div>
                            </div>
                            <div class="stat-item">
                                <div class="stat-number andamento">${totalPessoasEmAndamento}</div>
                                <div class="stat-label">⏳ EM ANDAMENTO</div>
                            </div>
                            <div class="stat-item">
                                <div class="stat-number">${totalPessoas}</div>
                                <div class="stat-label">👥 TOTAL</div>
                            </div>
                        </div>
                        
                        <div style="margin-top: 12px; font-size: 12px; font-weight: bold; color: #475569;">🎟️ COTAS</div>
                        <div class="bolao-stats" style="margin-top: 4px;">
                            <div class="stat-item">
                                <div class="stat-number quitado" style="color: #10b981;">${totalCotasQuitadas}</div>
                                <div class="stat-label">✅ QUITADAS</div>
                            </div>
                            <div class="stat-item">
                                <div class="stat-number andamento" style="color: #f59e0b;">${totalCotasEmAndamento}</div>
                                <div class="stat-label">⏳ EM ANDAMENTO</div>
                            </div>
                            <div class="stat-item">
                                <div class="stat-number" style="color: #3b82f6;">${totalCotas}</div>
                                <div class="stat-label">🎟️ TOTAL</div>
                            </div>
                        </div>
                        
                        <button class="btn-ver-participantes" data-id="${bolao.id}">
                            👁 VER LISTA DE PARTICIPANTES
                        </button>
                        <div id="participantes-${bolao.id}" style="display: none; margin-top: 16px;"></div>
                    </div>
                </div>
            `;
        }
        container.innerHTML = html;
        
        document.querySelectorAll('.btn-ver-participantes').forEach(btn => {
            btn.onclick = async () => {
                const id = btn.dataset.id;
                const div = document.getElementById(`participantes-${id}`);
                
                if (div.style.display === 'none') {
                    const bolaoData = boloesAtivos.find(b => b.id === id);
                    const participantes = bolaoData.data.participantes || [];
                    
                    const participantesFormatados = participantes.map(p => {
                        let statusClass = 'pendente';
                        let statusText = 'EM ANDAMENTO';
                        let quantidadeCotas = p.quantidadeCotas || 1;
                        
                        if (p.situacao === 'quitado' || p.situacao === 'pago') {
                            statusClass = 'pago';
                            statusText = 'PAGO';
                        }
                        
                        return {
                            nome: p.nome,
                            statusClass: statusClass,
                            statusText: statusText,
                            quantidadeCotas: quantidadeCotas
                        };
                    });
                    
                    participantesFormatados.sort((a, b) => {
                        if (a.statusClass === 'pago' && b.statusClass !== 'pago') return -1;
                        if (a.statusClass !== 'pago' && b.statusClass === 'pago') return 1;
                        return 0;
                    });
                    
                    let listaHtml = '<div class="participantes-grid">';
                    participantesFormatados.forEach(p => {
                        listaHtml += `
                            <div class="participante-card">
                                <div style="display: flex; flex-direction: column; gap: 2px;">
                                    <span class="participante-nome">${escapeHtml(p.nome)}</span>
                                    <span style="font-size: 9px; color: #64748b;">🎟️ ${fmtCotasPublico(p.quantidadeCotas)}</span>
                                </div>
                                <span class="participante-status ${p.statusClass}">${p.statusText}</span>
                            </div>
                        `;
                    });
                    listaHtml += '</div>';
                    
                    div.innerHTML = listaHtml;
                    div.style.display = 'block';
                    btn.textContent = '🙈 OCULTAR LISTA';
                } else {
                    div.style.display = 'none';
                    btn.textContent = '👁 VER LISTA DE PARTICIPANTES';
                }
            };
        });
        
    } catch (error) {
        console.error('Erro ao carregar bolões:', error);
        card.style.display = 'none';
    }
}

// salvarResultadoConferido() foi removida junto com conferirResultados()
// (ver comentário acima de compartilharWhatsApp) — só o admin.html grava
// em resultados_conferidos agora (conferirComoAdmin, admin.js).

// ========== LEITURAS ÚNICAS (v130) ==========
// Achado real (03/12): ao abrir, o site lia os mesmos cartões 3 vezes e o
// mesmo resultado 2-3 vezes, uma leitura esperando a outra, e mostrava
// "Aguardando o resultado" antes de perguntar ao banco. Agora cada coisa é
// lida 1 vez (quem pedir junto divide a mesma leitura) e em paralelo.
const HTML_CARREGANDO_RESULTADO = '<div class="loading-skeleton">🔄 Carregando resultado...</div>';
const HTML_AGUARDANDO_RESULTADO = '<div class="empty-state">⏳ Aguardando o resultado deste concurso</div>';
const HTML_ERRO_RESULTADO = '<div class="empty-state">⚠️ Não foi possível carregar o resultado. Verifique a internet.<br><button onclick="location.reload()" style="margin-top:10px;width:auto;padding:8px 20px;">🔄 Tentar de novo</button></div>';
const _LS_ULTIMOS = 'ultimosConcursosSite';
const VALIDADE_LEITURA_MS = 60000;
const _cacheCartoesConcurso = new Map();
const _cacheResultado = new Map();

// Guarda a promessa por até 60s; leitura que falhou (ou que `guardar`
// recusar) sai do cache, pra próxima tentativa perguntar de novo ao banco.
function _leituraUnica(cache, chave, ler, guardar = () => true) {
    const atual = cache.get(chave);
    if (atual && Date.now() - atual.em < VALIDADE_LEITURA_MS) return atual.promessa;
    const item = { em: Date.now(), promessa: null };
    const tirar = () => { if (cache.get(chave) === item) cache.delete(chave); };
    item.promessa = ler().then(v => { if (!guardar(v)) tirar(); return v; }, e => { tirar(); throw e; });
    cache.set(chave, item);
    return item.promessa;
}

// v140: pacote do concurso em vitrine_cartoes (formato em vitrine-codec.js).
// null = não há pacote (ou a regra ainda não existe); outro erro sobe.
async function _lerPacoteVitrine(loteria, concurso) {
    if (typeof VitrineCodec === 'undefined') return null;
    try {
        const doc = await db.collection('vitrine_cartoes').doc(`${loteria}_${concurso}`).get();
        if (!doc.exists) return null;
        return VitrineCodec.decodificar(loteria, String(concurso), doc.data().d);
    } catch (e) {
        if (e && e.code === 'permission-denied') return null;
        throw e;
    }
}

function lerCartoesConcurso(loteria, concurso) {
    return _leituraUnica(_cacheCartoesConcurso, `${loteria}_${concurso}`, async () => {
        const chave = `${loteria}_${concurso}`;
        // Concurso fora da vitrine (sorteado há mais de 60 dias): saiu do site.
        if (_vitrineSite && !Object.prototype.hasOwnProperty.call(_vitrineSite, chave)) return [];
        const pacote = await _lerPacoteVitrine(loteria, concurso);
        if (pacote) return pacote;
        if (_vitrineSite) throw new Error('pacote do concurso indisponível');
        // Transição: antes de o admin publicar os pacotes, consulta antiga.
        let snapshot;
        try {
            snapshot = await db.collection('cartoes')
                .where('tipo', '==', loteria)
                .where('concurso', '==', String(concurso))
                .get();
        } catch (e) {
            // coleção já fechada ao público e concurso sem pacote: não está no site
            if (e && e.code === 'permission-denied') return [];
            throw e;
        }
        // sem internet o Firestore devolve lista vazia em vez de erro
        if (snapshot.empty && snapshot.metadata && snapshot.metadata.fromCache) throw new Error('sem conexão');
        const lista = [];
        snapshot.forEach(doc => lista.push({ ...doc.data(), id: doc.id }));
        return lista;
    });
}

// estado: 'conferido' | 'aguardando' (o banco respondeu que não há resultado
// publicado) | 'erro' (não deu pra saber -- nunca tratar como aguardando).
function lerResultadoConferido(loteria, concurso) {
    return _leituraUnica(_cacheResultado, `${loteria}_${concurso}`, async () => {
        try {
            const doc = await db.collection('resultados_conferidos').doc(`${loteria}_${concurso}`).get();
            if (doc.exists && doc.data().conferido === true) return { estado: 'conferido', dados: doc.data() };
            return { estado: 'aguardando', dados: null };
        } catch (error) {
            // a regra nega a leitura de resultado inexistente ou não publicado
            if (error && error.code === 'permission-denied') return { estado: 'aguardando', dados: null };
            console.error('Erro ao ler resultado conferido:', error);
            return { estado: 'erro', dados: null };
        }
    }, r => r.estado === 'conferido' || _bootEmAndamento);
}

// Durante a abertura o "aguardando" também é reaproveitado (evita reler 2x);
// no máximo 60s; fora dela, cada consulta pergunta de novo ao banco.
let _bootEmAndamento = false;

// Começa a ler o último concurso que este aparelho conhece ENQUANTO o índice
// carrega. Se já houver um mais novo, o normal segue e isto é só ignorado.
function adiantarUltimoConcurso(loteria) {
    try {
        const concurso = (JSON.parse(localStorage.getItem(_LS_ULTIMOS) || '{}') || {})[loteria];
        if (!concurso) return;
        lerResultadoConferido(loteria, String(concurso));
        lerCartoesConcurso(loteria, String(concurso)).catch(() => {});
    } catch (e) { /* sem histórico: carrega normalmente */ }
}

// Uma leitura lenta não pode pintar a tela depois que a pessoa já trocou.
function selecaoAindaAtual(loteria, concurso, bolao) {
    const sel = document.getElementById('concursoSelect'), selB = document.getElementById('bolaoSelect');
    return loteria === loteriaAtual && (!sel || sel.value === String(concurso))
        && (bolao === undefined || !selB || selB.value === bolao);
}

async function _campoConferido(loteria, concurso, campo) {
    const r = await lerResultadoConferido(loteria, concurso);
    return (r.dados && r.dados[campo]) || null;
}
async function verificarResultadoConferido(loteria, concurso) { return _campoConferido(loteria, concurso, 'numeros'); }
async function buscarTrevosConferidos(loteria, concurso) { return loteria === 'maismilionaria' ? _campoConferido(loteria, concurso, 'trevos') : null; }
async function buscarMesSorteConferido(loteria, concurso) { return loteria === 'diadesorte' ? _campoConferido(loteria, concurso, 'mesSorte') : null; }
async function buscarSegundoSorteioConferido(loteria, concurso) { return loteria === 'duplasena' ? _campoConferido(loteria, concurso, 'numeros2') : null; }

// ========== CARREGAR BOLÃO ABERTO (COM DESTAQUE) ==========
// ========== CARREGAR BOLÃO ABERTO (COM DESTAQUE CORRIGIDO) ==========
async function carregarBolaoAberto() {
    const card = document.getElementById('cardBolaoAberto');
    const container = document.getElementById('bolaoAbertoContainer');
    if (!card || !container) return;

    try {
        console.log('🔄 Carregando bolão aberto...');
        
        const configDoc = await db.collection('config_boloes').doc('ativos').get();
        if (!configDoc.exists) {
            console.log('❌ Configuração de bolões não encontrada');
            card.style.display = 'none';
            return;
        }

        const dados = configDoc.data();
        const idsSelecionados = dados.ids || [];
        const statusMap = dados.status || {};
        const destaqueMap = dados.destaque || {};
        const estrategiaMap = dados.estrategia || {};
        const dataLimiteMap = dados.dataLimite || {};

        console.log('📌 IDs selecionados:', idsSelecionados);
        console.log('📌 Status:', statusMap);
        console.log('📌 Destaques:', destaqueMap);

        // Filtrar apenas os que estão abertos
        const boloesAbertos = [];
        for (const id of idsSelecionados) {
            if (statusMap[id] === 'aberto') {
                try {
                    const doc = await db.collection('participantes').doc(id).get();
                    if (doc.exists) {
                        boloesAbertos.push({ id: id, data: doc.data() });
                        console.log(`✅ Bolão aberto encontrado: ${doc.data().titulo} (${id})`);
                    }
                } catch (e) {
                    console.warn(`⚠️ Erro ao buscar bolão ${id}:`, e);
                }
            }
        }

        if (boloesAbertos.length === 0) {
            console.log('❌ Nenhum bolão aberto encontrado');
            card.style.display = 'none';
            return;
        }

        console.log(`📊 ${boloesAbertos.length} bolão(ões) aberto(s) encontrado(s)`);

        // Tentar encontrar o que está com destaque (true)
        let bolaoDestaque = null;
        for (const b of boloesAbertos) {
            if (destaqueMap[b.id] === true) {
                bolaoDestaque = b;
                console.log(`⭐ Bolão em destaque encontrado: ${b.data.titulo}`);
                break;
            }
        }

        // Se não houver destaque, pega o primeiro
        const bolaoSelecionado = bolaoDestaque || boloesAbertos[0];
        const bolaoId = bolaoSelecionado.id;
        const bolao = bolaoSelecionado.data;
        const estrategia = estrategiaMap[bolaoId] || '';

        console.log(`🎯 Bolão selecionado: ${bolao.titulo} (${bolaoId}) - ${bolaoDestaque ? '⭐ EM DESTAQUE' : 'PRIMEIRO DA LISTA'}`);

        card.style.display = 'block';

        const vagasDisponiveis = bolao.vagasDisponiveis || 0;
        const vagasTotais = bolao.vagasTotais || 0;
        let vagasTexto = '';
        if (vagasTotais > 0 && vagasDisponiveis <= 5 && vagasDisponiveis > 0) {
            vagasTexto = `🔴 ÚLTIMAS ${vagasDisponiveis} VAGAS!`;
        } else if (vagasDisponiveis > 0) {
            vagasTexto = `${vagasDisponiveis} vagas disponíveis${vagasTotais > 0 ? ` de ${vagasTotais}` : ''}`;
        } else if (vagasDisponiveis === 0 && vagasTotais > 0) {
            vagasTexto = `🔴 LOTADO - Inscrições encerradas`;
        }

        const dataLimite = dataLimiteMap[bolaoId] || '';
        let dataTexto = '';
        if (dataLimite && dataLimite.match(/^\d{4}-\d{2}-\d{2}$/)) {
            const [ano, mes, dia] = dataLimite.split('-');
            dataTexto = ` | 📅 Até ${dia}/${mes}/${ano}`;
        }

        // Nome da loteria
        const loteriaNomes = {
            'mega': 'MEGA-SENA',
            'lotofacil': 'LOTOFÁCIL',
            'quina': 'QUINA',
            'maismilionaria': '+MILIONÁRIA',
            'diadesorte': 'DIA DE SORTE',
            'duplasena': 'DUPLA SENA'
        };
        const loteriaNome = loteriaNomes[bolao.loteria] || bolao.loteria?.toUpperCase() || 'LOTERIA';

        let html = `<div style="text-align:center; padding: 4px 0;">
            <div style="font-size: 18px; font-weight: 700; color: #1e293b;">🎯 ${escapeHtml(bolao.titulo)}</div>
            <div style="font-size: 14px; color: #475569; margin-top: 2px;">
                ${loteriaNome} ${bolao.concurso ? `- Concurso ${bolao.concurso}` : ''}
                <span style="display: inline-block; background: #d1fae5; color: #065f46; padding: 0 12px; border-radius: 30px; font-size: 12px; font-weight: 600; margin-left: 6px;">🟢 ABERTO</span>
            </div>
            <div style="font-size: 14px; color: #475569; margin-top: 4px;">
                💰 R$ ${(bolao.valorPorCota || 0).toFixed(2).replace('.', ',')} / cota${dataTexto}
            </div>
            ${vagasTexto ? `<div style="font-size: 13px; font-weight: 600; color:${vagasTexto.includes('LOTADO') ? '#ef4444' : '#059669'}; margin-top: 4px;">${vagasTexto}</div>` : ''}`;

        if (estrategia) {
            html += `
                <div style="margin-top: 8px;">
                    <button id="btnVerEstrategia" style="background:transparent; border:1px solid #cbd5e1; border-radius:30px; padding:4px 16px; color:#3b82f6; cursor:pointer; font-size: 12px;">💡 VER ESTRATÉGIA</button>
                </div>
                <div id="modalEstrategia" style="display:none; position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.8); z-index:10001; justify-content:center; align-items:center;">
                    <div style="background:white; border-radius:20px; max-width:350px; width:90%; padding:25px; text-align:center;">
                        <div style="font-size:24px;">💡</div>
                        <div style="font-weight:bold; font-size:16px; margin:8px 0;">ESTRATÉGIA DO BOLÃO</div>
                        <div style="font-size:14px; text-align:left; margin:12px 0; color: #1e293b;">${estrategia.replace(/\n/g, '<br>')}</div>
                        <button id="fecharModalEstrategia" style="background:#3b82f6; color:white; border:none; width:100%; padding:10px; border-radius:30px; font-weight:600; cursor:pointer;">FECHAR</button>
                    </div>
                </div>`;
        }

        html += `
            <button id="btnParticiparAberto" style="background:#10b981; color:white; border:none; margin-top:10px; padding:10px 30px; border-radius:30px; font-weight:600; font-size:15px; cursor:pointer;">📝 QUERO PARTICIPAR</button>
        </div>`;

        container.innerHTML = html;

        document.getElementById('btnVerEstrategia')?.addEventListener('click', () => {
            document.getElementById('modalEstrategia').style.display = 'flex';
        });
        document.getElementById('fecharModalEstrategia')?.addEventListener('click', () => {
            document.getElementById('modalEstrategia').style.display = 'none';
        });
        document.getElementById('btnParticiparAberto').onclick = () => mostrarModalParticipacao(bolao);

    } catch (error) {
        console.error('❌ Erro ao carregar bolão aberto:', error);
        card.style.display = 'none';
    }
}

function mostrarModalParticipacao(bolao) {
    let modal = document.getElementById('modalParticipacao');
    if (modal) modal.remove();
    
    modal = document.createElement('div');
    modal.id = 'modalParticipacao';
    modal.style.cssText = 'position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.8); z-index:10000; display:flex; justify-content:center; align-items:center;';
    
    const loadingDiv = document.createElement('div');
    loadingDiv.style.cssText = 'background:white; border-radius:20px; max-width:400px; width:90%; padding:25px; text-align:center;';
    loadingDiv.innerHTML = '<div>🔄 Carregando PIX...</div>';
    modal.appendChild(loadingDiv);
    document.body.appendChild(modal);
    
    (async () => {
        try {
            const doc = await db.collection('config_geral').doc('pix').get();
            let pixChave = doc.exists && doc.data().chave ? doc.data().chave : 'Chave PIX não cadastrada';
            
            const modalContent = document.createElement('div');
            modalContent.style.cssText = 'background:white; border-radius:20px; max-width:400px; width:90%; padding:25px; text-align:center;';
            modalContent.innerHTML = `
                <div style="font-size:28px;">📝</div>
                <div style="font-weight:bold; font-size:20px;">COMO PARTICIPAR</div>
                <div style="text-align:left; margin-top:15px;">
                    <p><strong>🎯 ${bolao.titulo || 'Bolão'}</strong></p>
                    <p>💰 Valor da cota: R$ ${(bolao.valorPorCota || 0).toFixed(2).replace('.', ',')}</p>
                    <p>💳 Pague via PIX:</p>
                    <div style="background:#f1f5f9; padding:12px; border-radius:10px; display:flex; justify-content:space-between; align-items:center;">
                        <code style="font-size:14px;">${pixChave}</code>
                        <button id="copiarPix" style="background:#3b82f6; border:none; padding:8px 15px; border-radius:8px; color:white;">📋 COPIAR</button>
                    </div>
                    <p>Após o pagamento, envie o comprovante para:</p>
                    <button id="falarAdmin" style="background:#25D366; width:100%; padding:10px; border-radius:10px; margin-top:5px;">📲 FALAR COM ADMIN</button>
                </div>
                <button id="fecharModalParticipacao" style="background:#64748b; width:100%; padding:10px; border-radius:30px; margin-top:15px;">Fechar</button>
            `;
            
            modal.innerHTML = '';
            modal.appendChild(modalContent);
            
            document.getElementById('fecharModalParticipacao').onclick = () => modal.remove();
            modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
            document.getElementById('copiarPix').onclick = () => { navigator.clipboard.writeText(pixChave); showToast('✅ PIX copiado!', 'success'); };
            document.getElementById('falarAdmin').onclick = () => window.open(`https://wa.me/5561998507770?text=${encodeURIComponent(`Olá! Gostaria de participar do bolão "${bolao.titulo}"`)}`, '_blank');
            
        } catch (error) {
            modal.innerHTML = `<div style="background:white; border-radius:20px; max-width:400px; width:90%; padding:25px;"><div>⚠️ Erro ao carregar PIX. Contate o admin.</div><button id="fecharErro" style="margin-top:10px;">Fechar</button></div>`;
            document.getElementById('fecharErro').onclick = () => modal.remove();
        }
    })();
}

// buscarResultadoAutomatico() foi removida (só pré-buscava pra sugerir
// clicar num botão "Conferir" que não existe mais — ver comentário
// acima de compartilharWhatsApp).

// ========== EVENT LISTENERS ==========
document.addEventListener('DOMContentLoaded', async () => {
    console.log('📄 Inicializando sistema (versão otimizada)...');

    // Conta visitas pra decidir quando mostrar o banner de instalação
    // proativo (a partir da 2ª). No iOS o banner não depende do evento
    // beforeinstallprompt (que nunca dispara lá), então tenta aqui direto.
    const visitasAtuais = parseInt(localStorage.getItem('visitCount') || '0', 10) + 1;
    localStorage.setItem('visitCount', visitasAtuais.toString());
    setTimeout(() => tentarMostrarBannerInstalacaoProativo(), 3000);

    carregarConfiguracoes(); // PIX: não precisa segurar a abertura
    _bootEmAndamento = true;
    try { await carregarDados(); } finally { _bootEmAndamento = false; }

    // Se veio de "Meus Bolões" (botão "Ver Cartões"), sobrescreve os
    // padrões acima pra loteria/concurso/bolão certos.
    await aplicarSelecaoDaUrl();

    document.getElementById('btnMegaSena').addEventListener('click', () => setLoteria('mega'));
    document.getElementById('btnLotofacil').addEventListener('click', () => setLoteria('lotofacil'));
    document.getElementById('btnQuina').addEventListener('click', () => setLoteria('quina'));
    document.getElementById('btnMaisMilionaria')?.addEventListener('click', () => setLoteria('maismilionaria'));
    document.getElementById('btnDiaDeSorte')?.addEventListener('click', () => setLoteria('diadesorte'));
    document.getElementById('btnDuplaSena')?.addEventListener('click', () => setLoteria('duplasena'));
    
    document.getElementById('concursoSelect').addEventListener('change', async () => {
        console.log('🔄 Concurso alterado, limpando estado...');
        limparEstadoCompleto();

        const concurso = document.getElementById('concursoSelect').value;
        if (concurso) {
            await atualizarSelectBoloesAsync();
            
            const bolaoSelect = document.getElementById('bolaoSelect');
            if (bolaoSelect && bolaoSelect.options.length > 1) {
                const ultimoIndice = bolaoSelect.options.length - 1;
                bolaoSelect.selectedIndex = ultimoIndice;
            }
            
            const resultadoConferido = await verificarResultadoConferido(loteriaAtual, concurso);
            if (resultadoConferido) {
                console.log('✅ Resultado já conferido para este concurso, exibindo direto');
                await exibirResultadoSalvo(loteriaAtual, concurso, resultadoConferido);
            } else {
                console.log('📋 Nenhum resultado conferido, mostrando cartões');
                await mostrarCartoes();
            }
        } else {
            const cartoesArea = document.getElementById('cartoesArea');
            if (cartoesArea) {
                cartoesArea.innerHTML = '<div class="empty-state">📋 Selecione um concurso para ver os cartões</div>';
            }
            const potencialArea = document.getElementById('potencialArea');
            if (potencialArea) potencialArea.innerHTML = '';
            const resultadosArea = document.getElementById('resultadosArea');
            if (resultadosArea) {
                resultadosArea.innerHTML = '<div class="empty-state">📋 Selecione um concurso para ver o resultado</div>';
            }
            const bolaoSelect = document.getElementById('bolaoSelect');
            if (bolaoSelect) {
                bolaoSelect.innerHTML = '<option value="todos">Todos os bolões</option>';
            }
        }
    });
    
    document.getElementById('bolaoSelect').addEventListener('change', async () => {
        console.log('🔄 Bolão alterado, recarregando...');
        const concurso = document.getElementById('concursoSelect').value;
        if (concurso) {
            const resultadoConferido = await verificarResultadoConferido(loteriaAtual, concurso);
            if (resultadoConferido) {
                await exibirResultadoSalvo(loteriaAtual, concurso, resultadoConferido);
            } else {
                await mostrarCartoes();
            }
        }
    });
    
    document.getElementById('btnCompartilhar').addEventListener('click', compartilharSite);
    document.getElementById('btnWhatsappGrupo').addEventListener('click', entrarGrupoWhatsApp);
    document.getElementById('btnSugestao').addEventListener('click', enviarSugestao);
    document.getElementById('btnInstalarApp').addEventListener('click', mostrarPopupInstalar);
    
    const btnMeusBoloes = document.getElementById('btnMeusBoloes');
    if (btnMeusBoloes) {
        btnMeusBoloes.addEventListener('click', () => {
            window.location.href = 'meus-boloes.html';
        });
    } else {
        console.warn('⚠️ Botão "btnMeusBoloes" não encontrado no HTML');
    }
    
    console.log('✅ Sistema carregado (versão otimizada)');
    showToast('🎲 Sistema Bolões Selecionados carregado!', 'success');
});

// v109: cota pode ser fração (0,6 / 1,4) após cessão de parcelas.
function fmtCotasPublico(q) { const v = Math.round((Number(q) || 0) * 100) / 100; return (Number.isInteger(v) ? String(v) : String(v).replace('.', ',')) + ' cota' + (v > 1 ? 's' : ''); }
