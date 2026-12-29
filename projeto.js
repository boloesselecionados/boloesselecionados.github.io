// ============================================================
// Página pública de um projeto (projeto.html?p=slug).
// Lê só projetos_publico/{slug}, que nunca contém cotas, valores
// arrecadados, custo, sobra ou taxa (ver projMontarPublico).
// ============================================================

const FAIXAS = [15, 14, 13, 12, 11];
const $ = id => document.getElementById(id);
const pad = n => String(n).padStart(2, '0');
const brl = v => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const brlCurto = v => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const dataBR = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };
const nums = txt => String(txt || '').split(/\D+/).filter(Boolean).map(Number);
function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function plural(n, um, varios) { return `${n.toLocaleString('pt-BR')} ${n === 1 ? um : varios}`; }

function cartoesDe(pub, numero) {
    if (pub.modo === 'concurso') return ((pub.cartoesPorConcurso || {})[String(numero)]) || [];
    return pub.cartoes || [];
}

// ---------- cartões com acertos destacados ----------
function htmlCartoes(cartoes, sorteadas) {
    const set = new Set(sorteadas || []);
    const lista = cartoes.map((txt, i) => {
        const n = nums(txt);
        const acertos = sorteadas ? n.filter(x => set.has(x)).length : null;
        return { i, n, acertos };
    });
    if (sorteadas) lista.sort((a, b) => b.acertos - a.acertos || a.i - b.i);
    return lista.map(c => {
        const premiado = c.acertos !== null && c.acertos >= 11;
        return `<div class="cartao${premiado ? ' premiado' : ''}">
            <div class="topo"><span>Cartão ${pad(c.i + 1)}</span>${c.acertos !== null ? `<strong>${c.acertos} ${c.acertos === 1 ? 'acerto' : 'acertos'}</strong>` : ''}</div>
            <div class="dz">${c.n.map(x => `<span class="${set.has(x) ? 'hit' : ''}">${pad(x)}</span>`).join('')}</div>
        </div>`;
    }).join('');
}

// ---------- gráfico da premiação acumulada (uma série, uma cor) ----------
function desenharGrafico(apurados) {
    const W = Math.max(280, Math.round($('grafico').clientWidth || 640)), H = W < 500 ? 180 : 220, mL = 8, mR = 8, mT = 16, mB = 28;
    const n = apurados.length;
    const max = Math.max(...apurados.map(c => c.acumulado), 1);
    const x = i => mL + (n === 1 ? (W - mL - mR) / 2 : i * (W - mL - mR) / (n - 1));
    const y = v => mT + (H - mT - mB) * (1 - v / max);
    const pts = apurados.map((c, i) => [x(i), y(c.acumulado)]);
    const linha = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
    const area = `${linha} L${pts[n - 1][0].toFixed(1)},${y(0)} L${pts[0][0].toFixed(1)},${y(0)} Z`;
    const ultimo = apurados[n - 1];
    // rótulos do eixo: primeiro e último concurso (e o do meio, se couber)
    const marcas = n > 2 ? [0, Math.floor((n - 1) / 2), n - 1] : [...Array(n).keys()];
    const svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Premiação acumulada: ${brl(ultimo.acumulado)} após ${plural(n, 'concurso apurado', 'concursos apurados')}">
        <line x1="${mL}" x2="${W - mR}" y1="${y(0)}" y2="${y(0)}" stroke="rgba(0,0,0,.12)" stroke-width="1"/>
        <line x1="${mL}" x2="${W - mR}" y1="${y(max)}" y2="${y(max)}" stroke="rgba(0,0,0,.06)" stroke-width="1" stroke-dasharray="3 4"/>
        <text x="${mL}" y="${y(max) - 5}" font-size="11" fill="#6e6e73">${brlCurto(max)}</text>
        <path d="${area}" fill="#0071e3" fill-opacity=".10"/>
        <path d="${linha}" fill="none" stroke="#0071e3" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
        ${pts.map(p => `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="4" fill="#0071e3" stroke="#fff" stroke-width="2"/>`).join('')}
        ${marcas.map(i => `<text x="${x(i)}" y="${H - 8}" font-size="11" fill="#6e6e73" text-anchor="${i === 0 && n > 1 ? 'start' : i === n - 1 && n > 1 ? 'end' : 'middle'}">${apurados[i].numero}</text>`).join('')}
        <line id="gCruz" x1="0" x2="0" y1="${mT}" y2="${y(0)}" stroke="rgba(0,0,0,.25)" stroke-width="1" visibility="hidden"/>
        <rect x="0" y="0" width="${W}" height="${H}" fill="transparent" id="gAlvo"/>
    </svg><div class="dica-graf" id="gDica"></div>`;
    const box = $('grafico');
    box.innerHTML = svg;
    const alvo = $('gAlvo'), dica = $('gDica'), cruz = $('gCruz'), el = box.querySelector('svg');
    const mostrar = ev => {
        const r = el.getBoundingClientRect();
        const px = ((ev.touches ? ev.touches[0].clientX : ev.clientX) - r.left) * W / r.width;
        let i = 0, best = Infinity;
        pts.forEach((p, k) => { const d = Math.abs(p[0] - px); if (d < best) { best = d; i = k; } });
        const c = apurados[i];
        cruz.setAttribute('x1', pts[i][0]); cruz.setAttribute('x2', pts[i][0]); cruz.setAttribute('visibility', 'visible');
        dica.innerHTML = `Concurso ${c.numero}: <strong>${brl(c.acumulado)}</strong>${c.premio ? ` (+${brl(c.premio)})` : ''}`;
        dica.style.left = `${pts[i][0] * r.width / W}px`;
        dica.style.top = `${pts[i][1] * r.height / H}px`;
        dica.style.display = 'block';
    };
    const esconder = () => { dica.style.display = 'none'; cruz.setAttribute('visibility', 'hidden'); };
    alvo.addEventListener('mousemove', mostrar);
    alvo.addEventListener('touchstart', mostrar, { passive: true });
    alvo.addEventListener('touchmove', mostrar, { passive: true });
    alvo.addEventListener('mouseleave', esconder);
}

// ---------- montagem ----------
function montar(pub) {
    document.title = `${pub.nome} · Bolões Selecionados`;
    $('carregando').hidden = true;
    $('conteudo').hidden = false;   // antes do gráfico, que mede a largura
    $('nome').textContent = pub.nome;
    if (pub.selo) { $('selo').textContent = `✦ ${pub.selo}`; $('selo').hidden = false; }
    const periodo = pub.periodoInicio && pub.periodoFim ? `De ${dataBR(pub.periodoInicio)} a ${dataBR(pub.periodoFim)}` : '';
    $('periodo').textContent = [periodo, pub.encerrado ? 'Projeto encerrado' : 'Em andamento'].filter(Boolean).join(' · ');

    const t = pub.totais || {};
    const tiles = [
        ['Concursos conferidos', `${t.apurados || 0} de ${t.previstos || 0}`],
        ['Cartões conferidos', (t.cartoesConferidos || 0).toLocaleString('pt-BR')],
        ['Cartões premiados', (t.premiados || 0).toLocaleString('pt-BR')],
        ['Maior acerto', t.maior ? `${t.maior} pontos` : '–']
    ];
    $('tiles').innerHTML = `<div class="tile destaque"><div class="rot">Premiação acumulada</div><div class="val">${brl(t.premioTotal)}</div>${
        pub.encerrado && pub.premioPorCota ? `<div class="rot" style="margin-top:4px">${brl(pub.premioPorCota)} por cota (${plural(pub.cotas, 'cota', 'cotas')})</div>` : ''}</div>`
        + tiles.map(([r, v]) => `<div class="tile"><div class="rot">${r}</div><div class="val">${v}</div></div>`).join('');

    // próximo concurso
    const prox = (pub.concursos || []).find(c => c.numero === pub.proximo);
    if (prox && !pub.encerrado) {
        const cart = cartoesDe(pub, prox.numero);
        $('tProximo').textContent = `Próximo concurso: ${prox.numero}`;
        const pubEm = pub.modo === 'concurso' ? (pub.publicadoEmPorConcurso || {})[String(prox.numero)] : pub.publicadoEm;
        $('pProximo').textContent = [
            prox.data ? `Sorteio ${prox.prevista ? 'previsto para' : 'em'} ${dataBR(prox.data)}, às 20h` : '',
            cart.length ? `${plural(cart.length, 'cartão registrado', 'cartões registrados')}${pubEm ? ` em ${new Date(pubEm).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}` : ''}` : 'Cartões ainda não publicados'
        ].filter(Boolean).join(' · ');
        $('cartoesProximo').innerHTML = htmlCartoes(cart, null);
        if (cart.length) {
            const btn = $('btnVerProximo'), rot = aberto => aberto ? 'Esconder os cartões' : `Ver os ${cart.length} cartões`;
            btn.textContent = rot(false); btn.hidden = false;
            btn.onclick = () => { const box = $('cartoesProximo'); box.hidden = !box.hidden; btn.textContent = rot(!box.hidden); };
        }
        $('secProximo').hidden = false;
    }

    // gráfico
    const apurados = (pub.concursos || []).filter(c => c.status === 'apurado');
    if (apurados.length) {
        $('secGrafico').hidden = false; desenharGrafico(apurados);
        let t0; window.addEventListener('resize', () => { clearTimeout(t0); t0 = setTimeout(() => desenharGrafico(apurados), 150); });
    }

    // faixas
    $('tbFaixas').innerHTML = FAIXAS.map(f => `<tr><td>${f} pontos</td><td class="num">${((t.faixas || {})[f] || 0).toLocaleString('pt-BR')}</td></tr>`).join('');

    // lista de concursos, do mais recente para o mais antigo
    const lista = [...(pub.concursos || [])].sort((a, b) => b.numero - a.numero);
    $('listaConcursos').innerHTML = lista.map(c => {
        let info = dataBR(c.data).slice(0, 5) + (c.prevista && c.data ? ' (prevista)' : ''), dir = '', chip = '';
        if (c.status === 'apurado') {
            const p = FAIXAS.reduce((s, f) => s + ((c.faixas || {})[f] || 0), 0);
            const maior = Math.max(0, ...(c.acertos || []));
            info += ` · melhor: ${maior}`;
            dir = `<span class="c-premio">${c.premio ? brl(c.premio) : ''}</span>`;
            chip = p ? `<span class="chip ok">${plural(p, 'premiado', 'premiados')}</span>` : '<span class="chip">Sem prêmio</span>';
        } else if (c.status === 'cancelado') chip = '<span class="chip">Sem sorteio</span>';
        else chip = '<span class="chip">Aguardando</span>';
        const abre = c.status === 'apurado';
        return `<div class="concurso" data-n="${c.numero}">
            <button type="button" ${abre ? 'aria-expanded="false"' : 'disabled style="cursor:default"'}>
                <span class="c-num">${c.numero}</span><span class="c-info">${esc(info)}</span>${chip}${dir}${abre ? '<span class="seta">›</span>' : ''}
            </button>
            ${abre ? '<div class="detalhe"></div>' : ''}
        </div>`;
    }).join('') || '<p class="vazio">Nenhum concurso cadastrado ainda.</p>';
    $('listaConcursos').onclick = ev => {
        const b = ev.target.closest('.concurso > button');
        if (!b || b.disabled) return;
        const box = b.parentElement, num = Number(box.dataset.n);
        const c = lista.find(x => x.numero === num);
        const det = box.querySelector('.detalhe');
        if (!det.innerHTML) {
            const faixasTxt = FAIXAS.filter(f => (c.faixas || {})[f]).map(f => `${c.faixas[f]} com ${f} pontos`).join(', ');
            det.innerHTML = `<div class="rotulo">Dezenas sorteadas</div>
                <div class="bolas">${(c.numeros || []).map(x => `<span class="bola">${pad(x)}</span>`).join('')}</div>
                ${faixasTxt ? `<p class="sub">Premiados: ${faixasTxt}.${c.semValor && c.semValor.length ? ' Algum valor de prêmio ainda não foi divulgado pela Caixa.' : ''}</p>` : ''}
                <div class="cartoes">${htmlCartoes(cartoesDe(pub, num), c.numeros)}</div>`;
        }
        const aberto = box.classList.toggle('aberto');
        b.setAttribute('aria-expanded', aberto ? 'true' : 'false');
    };

    $('rodape').innerHTML = `Resultados e valores de prêmio oficiais da Caixa.${pub.atualizadoEm ? `<br>Atualizado em ${new Date(pub.atualizadoEm).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}.` : ''}<br><a href="index.html">Bolões Selecionados</a>`;
}

async function iniciar() {
    const slug = new URLSearchParams(location.search).get('p');
    if (!slug) { $('carregando').textContent = 'Projeto não informado.'; return; }
    try {
        const doc = await db.collection('projetos_publico').doc(slug).get();
        if (!doc.exists) { $('carregando').textContent = 'Projeto não encontrado.'; return; }
        montar(doc.data());
    } catch (e) {
        console.error(e);
        $('carregando').textContent = 'Não foi possível carregar o projeto agora. Tente de novo em instantes.';
    }
}

if (typeof window !== 'undefined' && typeof db !== 'undefined') iniciar();
if (typeof module !== 'undefined' && module.exports) module.exports = { montar, htmlCartoes };
