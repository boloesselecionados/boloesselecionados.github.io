// ============================================================
// Projetos de Lotofácil: administração (v160).
// Página separada do admin.js de propósito: não mexe em nada dos bolões
// atuais. Usa as coleções próprias `projetos` (só o admin) e
// `projetos_publico` (o que o site mostra). Cálculos em projeto-core.js.
// ============================================================

const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
let projetos = [];                 // [{ id, ...dados }]
let atual = null;                  // { id, dados }
let cartoesPorChave = {};          // { fixos | "3894": { cartoes, sorteioEm (ms), publicadoEm (ISO) } }
let concursosEdit = [];            // cópia editável da lista de concursos
let validacaoAtual = null;         // resultado de projLerCartoes do texto atual
let origemCartoes = 'colado';

const $ = id => document.getElementById(id);

function aviso(msg, ms = 3500) {
    const el = $('aviso');
    el.textContent = msg;
    el.style.display = 'block';
    clearTimeout(aviso._t);
    aviso._t = setTimeout(() => { el.style.display = 'none'; }, ms);
}
function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function linkPublico(slug) {
    return new URL(`projeto.html?p=${encodeURIComponent(slug)}`, location.href).href;
}
function dadosPadrao() {
    return {
        nome: '', periodoInicio: '', periodoFim: '', cotas: null, qtdCartoes: 25, modo: 'fixo',
        selo: 'Jogos montados pelos Agentes Evolutivos', slug: '', encerrado: false,
        concursos: [], apuracoes: {}
    };
}

// ---------------- carregar ----------------
async function carregarProjetos(idPreferido) {
    const snap = await db.collection('projetos').get();
    projetos = [];
    snap.forEach(d => projetos.push({ id: d.id, ...d.data() }));
    projetos.sort((a, b) => String(b.periodoInicio || '').localeCompare(String(a.periodoInicio || '')));
    const sel = $('selProjeto');
    sel.innerHTML = projetos.length
        ? projetos.map(p => `<option value="${esc(p.id)}">${esc(p.nome || '(sem nome)')}</option>`).join('')
        : '<option value="">Nenhum projeto ainda</option>';
    let id = idPreferido;
    if (!id) { try { id = localStorage.getItem('projetoAtual'); } catch (e) { /* modo privado */ } }
    if (!projetos.some(p => p.id === id)) id = projetos.length ? projetos[0].id : null;
    if (id) { sel.value = id; await abrirProjeto(id); } else novoProjeto();
}

async function abrirProjeto(id) {
    const doc = await db.collection('projetos').doc(id).get();
    if (!doc.exists) { aviso('Projeto não encontrado.'); return; }
    atual = { id, dados: { ...dadosPadrao(), ...doc.data() } };
    try { localStorage.setItem('projetoAtual', id); } catch (e) { /* modo privado */ }
    await carregarCartoes();
    preencherTudo();
}

async function carregarCartoes() {
    cartoesPorChave = {};
    if (!atual || !atual.id) return;
    const snap = await db.collection('projetos').doc(atual.id).collection('cartoes').get();
    snap.forEach(d => {
        const x = d.data();
        cartoesPorChave[d.id] = {
            cartoes: Array.isArray(x.cartoes) ? x.cartoes : [],
            sorteioEm: x.sorteioEm && x.sorteioEm.toMillis ? x.sorteioEm.toMillis() : 0,
            publicadoEm: x.publicadoEm && x.publicadoEm.toDate ? x.publicadoEm.toDate().toISOString() : '',
            origem: x.origem || ''
        };
    });
}

function novoProjeto() {
    atual = { id: null, dados: dadosPadrao() };
    cartoesPorChave = {};
    $('selProjeto').value = '';
    preencherTudo();
    $('pNome').focus();
}

// ---------------- 1. dados ----------------
function preencherTudo() {
    const d = atual.dados;
    $('pNome').value = d.nome || '';
    $('pIni').value = d.periodoInicio || '';
    $('pFim').value = d.periodoFim || '';
    $('pCotas').value = d.cotas || '';
    $('pQtd').value = d.qtdCartoes || 25;
    $('pModo').value = d.modo === 'concurso' ? 'concurso' : 'fixo';
    $('pSelo').value = d.selo || '';
    $('pSlug').value = d.slug || '';
    $('pEncerrado').checked = !!d.encerrado;
    atualizarLink();
    concursosEdit = (d.concursos || []).map(c => ({ ...c }));
    renderConcursos();
    const existe = !!atual.id;
    ['cardConcursos', 'cardCartoes', 'cardApuracao'].forEach(id => { $(id).style.display = existe ? '' : 'none'; });
    if (existe) { renderCartoes(); renderApuracao(); }
    renderPainel();
}

function atualizarLink() {
    const slug = $('pSlug').value.trim() || projSlug($('pNome').value);
    $('pLink').innerHTML = `Página pública: <a href="${esc(linkPublico(slug))}" target="_blank" rel="noopener">${esc(linkPublico(slug))}</a>`;
}

async function salvarDados() {
    const nome = $('pNome').value.trim();
    if (!nome) { aviso('Informe o nome do projeto.'); return; }
    const ini = $('pIni').value, fim = $('pFim').value;
    if (!ini || !fim || fim < ini) { aviso('Confira o período: o fim não pode vir antes do início.'); return; }
    const cotas = parseInt($('pCotas').value, 10);
    const qtd = parseInt($('pQtd').value, 10);
    if (!(qtd > 0)) { aviso('Informe quantos cartões por concurso.'); return; }
    const slug = projSlug($('pSlug').value.trim() || nome);
    const novos = {
        nome, periodoInicio: ini, periodoFim: fim, cotas: cotas > 0 ? cotas : null, qtdCartoes: qtd,
        modo: $('pModo').value === 'concurso' ? 'concurso' : 'fixo', selo: $('pSelo').value.trim(), slug,
        encerrado: $('pEncerrado').checked, atualizadoEm: new Date().toISOString()
    };
    const outro = projetos.find(p => p.slug === slug && p.id !== atual.id);
    if (outro) { aviso(`O endereço "${slug}" já é do projeto "${outro.nome}". Escolha outro.`); return; }
    const btn = $('btnSalvarDados'); btn.disabled = true;
    try {
        if (!atual.id) {
            const ref = await db.collection('projetos').add({ ...dadosPadrao(), ...novos, criadoEm: new Date().toISOString() });
            aviso('Projeto criado. Agora cadastre os concursos.');
            await carregarProjetos(ref.id);
        } else {
            const slugAntigo = atual.dados.slugPublicado;
            await db.collection('projetos').doc(atual.id).update(novos);
            Object.assign(atual.dados, novos);
            if (slugAntigo && slugAntigo !== slug) await db.collection('projetos_publico').doc(slugAntigo).delete();
            await publicarSite();
            aviso('Dados salvos.');
            await carregarProjetos(atual.id);
        }
    } catch (e) {
        console.error(e); aviso('Não salvou: ' + e.message);
    } finally { btn.disabled = false; }
}

// ---------------- 2. concursos ----------------
function renderDias() {
    const marcados = [1, 2, 3, 4, 5, 6];
    $('cDias').innerHTML = DIAS_SEMANA.map((n, i) => `<label><input type="checkbox" value="${i}" ${marcados.includes(i) ? 'checked' : ''}> ${n}</label>`).join('');
}

function renderConcursos() {
    concursosEdit.sort((a, b) => a.numero - b.numero);
    $('tbConcursos').innerHTML = concursosEdit.map((c, i) => `<tr>
        <td><input type="number" inputmode="numeric" data-i="${i}" data-campo="numero" value="${esc(c.numero)}" style="max-width:110px"></td>
        <td><input type="date" data-i="${i}" data-campo="data" value="${esc(c.data || '')}"></td>
        <td><input type="checkbox" data-i="${i}" data-campo="cancelado" ${c.cancelado ? 'checked' : ''} style="width:auto"></td>
        <td><button class="btn peq" data-remover="${i}" title="Remover">✕</button></td></tr>`).join('')
        || '<tr><td colspan="4" class="dica">Nenhum concurso ainda. Use "Propor concursos do período".</td></tr>';
    const validos = concursosEdit.filter(c => !c.cancelado).length;
    $('cResumo').textContent = concursosEdit.length
        ? `${validos} ${validos === 1 ? 'concurso previsto' : 'concursos previstos'}${concursosEdit.length > validos ? ` (${concursosEdit.length - validos} cancelado${concursosEdit.length - validos > 1 ? 's' : ''})` : ''}.`
        : '';
}

function proporConcursos() {
    const primeiro = parseInt($('cPrimeiro').value, 10);
    const ini = $('pIni').value, fim = $('pFim').value;
    if (!(primeiro > 0) || !ini || !fim) { aviso('Informe o primeiro concurso e o período (salve os dados antes).'); return; }
    const dias = [...$('cDias').querySelectorAll('input:checked')].map(x => Number(x.value));
    const sem = $('cSem').value.split(/[,;\s]+/).filter(Boolean);
    const lista = projProporConcursos(primeiro, ini, fim, dias, sem);
    if (concursosEdit.length && !confirm(`Trocar os ${concursosEdit.length} concursos da lista pelos ${lista.length} propostos?`)) return;
    concursosEdit = lista;
    renderConcursos();
    aviso(`${lista.length} concursos propostos. Confira as datas e salve.`);
}

async function salvarConcursos() {
    const nums = concursosEdit.map(c => Number(c.numero));
    if (nums.some(n => !(n > 0))) { aviso('Há concurso sem número.'); return; }
    if (new Set(nums).size !== nums.length) { aviso('Há número de concurso repetido.'); return; }
    if (concursosEdit.some(c => c.data && !projDataISO(c.data))) { aviso('Há data inválida.'); return; }
    const lista = concursosEdit.map(c => ({ numero: Number(c.numero), data: c.data || '', cancelado: !!c.cancelado }))
        .sort((a, b) => a.numero - b.numero);
    try {
        await db.collection('projetos').doc(atual.id).update({ concursos: lista });
        atual.dados.concursos = lista;
        // cartões fixos ainda não travados acompanham o 1º concurso válido
        const f = cartoesPorChave.fixos;
        const primeiro = lista.find(c => !c.cancelado && c.data);
        if (atual.dados.modo !== 'concurso' && f && f.sorteioEm > Date.now() && primeiro) {
            const m = projMomentoSorteio(primeiro.data);
            if (m > Date.now() && m !== f.sorteioEm) {
                await refCartoes('fixos').update({ sorteioEm: firebase.firestore.Timestamp.fromMillis(m) });
                await carregarCartoes();
            }
        }
        await publicarSite();
        renderCartoes(); renderApuracao();
        aviso('Concursos salvos.');
    } catch (e) { console.error(e); aviso('Não salvou: ' + e.message); }
}

// ---------------- 3. cartões ----------------
function refCartoes(chave) { return db.collection('projetos').doc(atual.id).collection('cartoes').doc(chave); }

function chaveCartoesAtual() {
    if (atual.dados.modo !== 'concurso') return 'fixos';
    return $('selConcursoCartoes').value || '';
}
function momentoDaChave(chave) {
    const lista = (atual.dados.concursos || []).filter(c => !c.cancelado);
    if (chave === 'fixos') {
        const primeiro = lista.find(c => c.data);
        return primeiro ? projMomentoSorteio(primeiro.data) : NaN;
    }
    const c = lista.find(x => String(x.numero) === chave);
    return c && c.data ? projMomentoSorteio(c.data) : NaN;
}
function dataHora(ms) {
    return new Date(ms).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function renderCartoes() {
    const porConcurso = atual.dados.modo === 'concurso';
    $('escolhaConcurso').style.display = porConcurso ? '' : 'none';
    if (porConcurso) {
        const sel = $('selConcursoCartoes'), antes = sel.value;
        sel.innerHTML = (atual.dados.concursos || []).filter(c => !c.cancelado).map(c => {
            const tem = cartoesPorChave[String(c.numero)];
            return `<option value="${c.numero}">${c.numero}${c.data ? ` · ${projDataBR(c.data)}` : ''}${tem ? ` · ${tem.cartoes.length} cartões` : ''}</option>`;
        }).join('');
        if (antes) sel.value = antes;
    }
    const chave = chaveCartoesAtual();
    const salvo = cartoesPorChave[chave];
    const travado = salvo && salvo.sorteioEm && salvo.sorteioEm <= Date.now();
    let html = '';
    if (salvo) {
        html += `<div class="ok">✓ ${salvo.cartoes.length} cartões publicados${salvo.publicadoEm ? ` em ${dataHora(Date.parse(salvo.publicadoEm))}` : ''}.</div>`;
        html += travado
            ? `<div class="trava">🔒 Travado desde ${dataHora(salvo.sorteioEm)} (horário do sorteio). Não dá mais para alterar.</div>`
            : `<div class="dica">Pode alterar até ${dataHora(salvo.sorteioEm)}.</div>`;
    }
    $('estadoCartoes').innerHTML = html;
    $('editorCartoes').style.display = travado ? 'none' : '';
    if (salvo && !travado && !$('txtCartoes').value.trim()) {
        $('txtCartoes').value = salvo.cartoes.map(c => c.replace(/-/g, ' ')).join('\n');
    }
    validarTexto();
}

function validarTexto() {
    const qtd = atual.dados.qtdCartoes || 25;
    const txt = $('txtCartoes').value;
    if (!txt.trim()) { validacaoAtual = null; $('valCartoes').innerHTML = ''; $('btnSalvarCartoes').disabled = true; return; }
    validacaoAtual = projLerCartoes(txt, qtd);
    $('valCartoes').innerHTML = validacaoAtual.erros.length
        ? `<ul class="erros">${validacaoAtual.erros.slice(0, 12).map(e => `<li>${esc(e)}</li>`).join('')}${validacaoAtual.erros.length > 12 ? `<li>e mais ${validacaoAtual.erros.length - 12}…</li>` : ''}</ul>`
        : `<div class="ok">✓ ${validacaoAtual.cartoes.length} cartões válidos, sem repetição.</div>`;
    $('btnSalvarCartoes').disabled = !!validacaoAtual.erros.length;
}

async function lerArquivo(ev) {
    const arq = ev.target.files && ev.target.files[0];
    if (!arq) return;
    const texto = await arq.text();
    const planos = projLerCsvAgentes(texto);
    $('planosCsv').innerHTML = '';
    if (planos.length) {
        $('planosCsv').innerHTML = `<div class="dica">Planos no arquivo do Agentes Evolutivos. Toque no que vai usar:</div>
            <div class="linha">${planos.map((p, i) => `<button type="button" class="btn peq" data-plano="${i}">${esc(p.nome || 'Plano ' + p.planoId)} · ${p.qtd} cartelas</button>`).join('')}</div>`;
        $('planosCsv').onclick = e => {
            const b = e.target.closest('[data-plano]');
            if (!b) return;
            const p = planos[Number(b.dataset.plano)];
            $('txtCartoes').value = p.texto.replace(/-/g, ' ');
            origemCartoes = `Agentes Evolutivos: ${p.nome || p.planoId}`;
            validarTexto();
        };
        if (planos.length === 1) $('planosCsv').querySelector('[data-plano]').click();
    } else {
        $('txtCartoes').value = texto;
        origemCartoes = `arquivo ${arq.name}`;
        validarTexto();
    }
    ev.target.value = '';
}

async function salvarCartoes() {
    if (!validacaoAtual || validacaoAtual.erros.length) return;
    const chave = chaveCartoesAtual();
    if (!chave) { aviso('Escolha o concurso.'); return; }
    const momento = momentoDaChave(chave);
    if (!Number.isFinite(momento)) { aviso('Informe a data do concurso (seção 2) antes de publicar os cartões.'); return; }
    if (momento <= Date.now()) { aviso('O horário do sorteio já passou: estes cartões não podem mais ser publicados.'); return; }
    const btn = $('btnSalvarCartoes'); btn.disabled = true;
    try {
        await refCartoes(chave).set({
            cartoes: validacaoAtual.cartoes,
            sorteioEm: firebase.firestore.Timestamp.fromMillis(momento),
            publicadoEm: firebase.firestore.FieldValue.serverTimestamp(),
            origem: origemCartoes
        });
        await carregarCartoes();
        await publicarSite();
        $('txtCartoes').value = '';
        renderCartoes(); renderApuracao();
        aviso('Cartões salvos e publicados no site.');
    } catch (e) {
        console.error(e);
        aviso(/permission/i.test(e.message) ? 'O banco recusou: o horário do sorteio já passou ou a sessão expirou.' : 'Não salvou: ' + e.message, 6000);
    } finally { btn.disabled = false; }
}

// ---------------- painel (o que o administrador vê primeiro) ----------------
function renderPainel() {
    const tem = !!(atual && atual.id);
    $('painelVazio').style.display = !tem && !projetos.length ? '' : 'none';
    $('painelCheio').style.display = tem ? '' : 'none';
    $('cardPainel').style.display = tem || !projetos.length ? '' : 'none';
    if (!tem) return;
    const d = atual.dados, ap = apuracaoAtual(), link = linkPublico(d.slug);
    $('pnNome').textContent = d.nome + (d.encerrado ? ' (encerrado)' : '');
    $('pnAbrir').href = link;
    const r = d.robo;
    $('pnRobo').innerHTML = (r && r.ultimaExecucao
        ? `<span class="${r.ok === false ? 'robo-falha' : 'robo-ok'}">${r.ok === false ? '⚠' : '✓'} Conferência automática em ${dataHora(Date.parse(r.ultimaExecucao))}: ${esc(r.mensagem)}.</span>`
        : 'A conferência é automática: roda toda noite depois do sorteio, sem precisar abrir nada.')
        + (d.encerrado ? '' : ' <button class="btn peq" id="pnConferir">Conferir agora</button>');
    const nums = [
        ['Concursos apurados', `${ap.apurados} de ${ap.previstos}`],
        ['Premiação acumulada', projBRL(ap.premioTotal)],
        ['Cartões premiados', String(ap.premiados)],
        ['Maior acerto', ap.maior ? `${ap.maior} pontos` : '–']
    ];
    $('pnNumeros').innerHTML = nums.map(([a, b]) => `<div class="num"><div class="r">${a}</div><div class="v">${b}</div></div>`).join('');
    const ult = [...ap.concursos].reverse().find(l => l.status === 'apurado');
    const prox = ap.concursos.find(l => l.status === 'aguardando');
    let html = '';
    if (ult) {
        const txt = projResumoWhatsApp(d, ap, ult.numero, link);
        html += `<label style="margin-top:0">Resumo do concurso ${ult.numero}, pronto para o grupo</label>
            <div class="resumo" id="pnTexto">${esc(txt)}</div>
            <div class="linha"><button class="btn prim" id="pnCopiarResumo">Copiar resumo</button>
            <a class="btn" target="_blank" rel="noopener" href="https://api.whatsapp.com/send?text=${encodeURIComponent(txt)}">Abrir no WhatsApp</a></div>`;
    }
    if (prox && !d.encerrado) {
        html += `<div class="dica" style="font-size:14px">Próximo: concurso ${prox.numero}${prox.data ? `, ${prox.prevista ? 'previsto para' : 'em'} ${projDataBR(prox.data)} às 20h` : ''}.</div>`;
    }
    $('pnUltimo').innerHTML = html;
    const f = cartoesPorChave.fixos;
    const origem = d.origem && d.origem.sistema ? `Cartões vindos do ${esc(d.origem.sistema)}${d.origem.planoNome ? ` (${esc(d.origem.planoNome)})` : ''}. ` : '';
    $('pnOrigem').innerHTML = origem + (f
        ? `${f.cartoes.length} cartões publicados${f.publicadoEm ? ` em ${dataHora(Date.parse(f.publicadoEm))}` : ''}; ${f.sorteioEm <= Date.now() ? 'travados' : 'travam'} em ${dataHora(f.sorteioEm)}.`
        : (d.modo === 'concurso' ? '' : 'Cartões ainda não publicados.'));
}

// ---------------- 4. apuração ----------------
function apuracaoAtual() {
    return projApurar(atual.dados, cartoesPorChave, atual.dados.apuracoes || {});
}

function renderApuracao() {
    const ap = apuracaoAtual();
    $('apResumo').innerHTML = `${ap.apurados} de ${ap.previstos} concursos apurados · ${ap.cartoesConferidos} cartões conferidos · ${ap.premiados} premiados · maior acerto ${ap.maior || '–'} · premiação acumulada <strong>${projBRL(ap.premioTotal)}</strong>`
        + (ap.semValor.length ? `<div class="trava" style="margin-top:8px">⚠ Faixa premiada ainda sem valor da Caixa nos concursos ${ap.semValor.map(s => s.numero).join(', ')}. Busque de novo mais tarde.</div>` : '');
    const rot = { apurado: 'Apurado', aguardando: 'Aguardando', cancelado: 'Cancelado' };
    $('tbApuracao').innerHTML = [...ap.concursos].reverse().map(l => `<tr>
        <td><strong>${l.numero}</strong><div class="dica" style="margin:0">${esc(projDataBR(l.data))}</div></td>
        <td><span class="chip ${l.status}">${rot[l.status]}</span>${l.fonte === 'manual' ? ' <span class="dica">(digitado)</span>' : ''}${!l.cartoes && l.status !== 'cancelado' ? '<div class="dica" style="margin:0;color:#b91c1c">sem cartões</div>' : ''}</td>
        <td>${l.status === 'apurado' ? `${l.maior} pts` : ''}</td>
        <td>${l.status === 'apurado' ? projBRL(l.premio) : ''}</td>
        <td style="white-space:nowrap">${l.status === 'cancelado' ? '' : `
            <button class="btn peq" data-buscar="${l.numero}">${l.status === 'apurado' ? 'Buscar de novo' : 'Buscar'}</button>
            <button class="btn peq" data-digitar="${l.numero}">Digitar</button>`}
            ${l.status === 'apurado' ? `<button class="btn peq" data-resumo="${l.numero}">WhatsApp</button>` : ''}</td></tr>`).join('')
        || '<tr><td colspan="5" class="dica">Cadastre os concursos primeiro.</td></tr>';
    renderPainel();
}

async function gravarApuracao(numero, apuracao, dataOficial) {
    const ref = db.collection('projetos').doc(atual.id);
    await ref.update(new firebase.firestore.FieldPath('apuracoes', String(numero)), apuracao);
    atual.dados.apuracoes = { ...(atual.dados.apuracoes || {}), [String(numero)]: apuracao };
    // a data oficial do sorteio substitui a prevista
    if (dataOficial) {
        const lista = (atual.dados.concursos || []).map(c => c.numero === Number(numero) && c.data !== dataOficial ? { ...c, data: dataOficial } : c);
        if (JSON.stringify(lista) !== JSON.stringify(atual.dados.concursos)) {
            await ref.update({ concursos: lista });
            atual.dados.concursos = lista;
            concursosEdit = lista.map(c => ({ ...c }));
            renderConcursos();
        }
    }
}

// Busca o resultado oficial. Devolve 'ok', 'indisponivel' ou lança erro.
async function buscarNaCaixa(numero) {
    const resp = await fetch(`https://servicebus2.caixa.gov.br/portaldeloterias/api/lotofacil/${numero}`);
    if (!resp.ok) return 'indisponivel';
    const d = await resp.json();
    if (Number(d.numero) !== Number(numero) || !Array.isArray(d.listaDezenas) || d.listaDezenas.length !== 15) return 'indisponivel';
    const dataISO = projDataISO(d.dataApuracao);
    await gravarApuracao(numero, {
        numeros: d.listaDezenas.map(Number).sort((a, b) => a - b),
        rateio: projRateioDaCaixa(d.listaRateioPremio),
        dataSorteio: dataISO, fonte: 'caixa', conferidoEm: new Date().toISOString()
    }, dataISO);
    return 'ok';
}

async function buscarUm(numero, btn) {
    if (btn) { btn.disabled = true; btn.textContent = 'Buscando…'; }
    try {
        const r = await buscarNaCaixa(numero);
        if (r === 'ok') { await publicarSite(); aviso(`Concurso ${numero} apurado e site atualizado.`); }
        else aviso(`O resultado do concurso ${numero} ainda não saiu na Caixa. Se a consulta continuar falhando, use "Digitar".`, 6000);
    } catch (e) {
        console.error(e);
        aviso(`A consulta à Caixa falhou (${e.message}). Tente de novo ou use "Digitar".`, 6000);
    } finally { renderApuracao(); }
}

async function buscarTodos() {
    const ap = apuracaoAtual();
    const hoje = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
    const faltam = ap.concursos.filter(l => l.status === 'aguardando' && (!l.data || l.data <= hoje));
    const comValorFaltando = ap.semValor.map(s => s.numero);
    const alvo = [...new Set([...faltam.map(l => l.numero), ...comValorFaltando])];
    if (!alvo.length) { aviso('Nenhum concurso para buscar agora.'); return; }
    const btn = $('btnBuscarTodos'); btn.disabled = true;
    let ok = 0, nao = 0, falha = 0;
    for (const n of alvo) {
        btn.textContent = `Buscando ${n}…`;
        try { (await buscarNaCaixa(n)) === 'ok' ? ok++ : nao++; } catch (e) { console.error(e); falha++; }
    }
    btn.disabled = false; btn.textContent = 'Buscar na Caixa os que faltam';
    if (ok) await publicarSite();
    renderApuracao();
    aviso(`${ok} apurado(s)${nao ? `, ${nao} ainda sem resultado` : ''}${falha ? `, ${falha} com falha na consulta` : ''}.`, 6000);
}

// ---- digitação manual ----
let numeroManual = null;
function abrirManual(numero) {
    numeroManual = Number(numero);
    const ap = (atual.dados.apuracoes || {})[String(numero)];
    const c = (atual.dados.concursos || []).find(x => x.numero === numeroManual) || {};
    $('mmTitulo').textContent = `Resultado do concurso ${numero}`;
    $('mmData').value = (ap && ap.dataSorteio) || c.data || '';
    $('mmDezenas').value = ap ? ap.numeros.map(n => String(n).padStart(2, '0')).join(' ') : '';
    $('mmValores').innerHTML = PROJ_FAIXAS.map(f => `<div><label for="mmV${f}">Prêmio de ${f} pontos (R$)</label>
        <input id="mmV${f}" type="number" step="0.01" min="0" inputmode="decimal" value="${ap && ap.rateio && ap.rateio[f] && ap.rateio[f].valor ? ap.rateio[f].valor : ''}"></div>`).join('');
    $('mmErros').innerHTML = '';
    $('modalManual').style.display = 'flex';
}
async function salvarManual() {
    const nums = $('mmDezenas').value.split(/[^0-9]+/).filter(Boolean).map(Number);
    const erros = [];
    if (nums.length !== 15) erros.push(`São ${nums.length} dezenas; precisa ter 15.`);
    if (nums.some(n => n < 1 || n > 25)) erros.push('Há dezena fora de 01 a 25.');
    if (new Set(nums).size !== nums.length) erros.push('Há dezena repetida.');
    const data = $('mmData').value;
    if (!data) erros.push('Informe a data do sorteio.');
    $('mmErros').innerHTML = erros.map(e => `<li>${esc(e)}</li>`).join('');
    if (erros.length) return;
    const rateio = {};
    PROJ_FAIXAS.forEach(f => { const v = parseFloat($(`mmV${f}`).value.replace(',', '.')); rateio[f] = { valor: v > 0 ? Math.round(v * 100) / 100 : 0 }; });
    try {
        await gravarApuracao(numeroManual, { numeros: nums.sort((a, b) => a - b), rateio, dataSorteio: data, fonte: 'manual', conferidoEm: new Date().toISOString() }, data);
        await publicarSite();
        $('modalManual').style.display = 'none';
        renderApuracao();
        aviso(`Concurso ${numeroManual} salvo e site atualizado.`);
    } catch (e) { console.error(e); aviso('Não salvou: ' + e.message); }
}

// ---- resumo WhatsApp ----
function abrirResumo(numero) {
    const txt = projResumoWhatsApp(atual.dados, apuracaoAtual(), numero, linkPublico(atual.dados.slug));
    $('mrTexto').textContent = txt;
    $('mrWhats').href = `https://api.whatsapp.com/send?text=${encodeURIComponent(txt)}`;
    $('modalResumo').style.display = 'flex';
}

// ---------------- site público ----------------
async function publicarSite() {
    if (!atual || !atual.id || !atual.dados.slug) return;
    const pub = projMontarPublico(atual.dados, cartoesPorChave, atual.dados.apuracoes || {});
    await db.collection('projetos_publico').doc(atual.dados.slug).set(pub);
    if (atual.dados.slugPublicado !== atual.dados.slug) {
        await db.collection('projetos').doc(atual.id).update({ slugPublicado: atual.dados.slug });
        atual.dados.slugPublicado = atual.dados.slug;
    }
}

// ---------------- ligar a tela ----------------
function ligar() {
    renderDias();
    $('selProjeto').onchange = e => e.target.value && abrirProjeto(e.target.value);
    $('btnNovo').onclick = () => { novoProjeto(); $('ajustes').open = true; $('pNome').focus(); };
    $('btnSalvarDados').onclick = salvarDados;
    $('pNome').oninput = () => { if (!atual.id && !$('pSlug').dataset.mexeu) $('pSlug').value = projSlug($('pNome').value); atualizarLink(); };
    $('pSlug').oninput = () => { $('pSlug').dataset.mexeu = '1'; atualizarLink(); };
    $('btnPropor').onclick = proporConcursos;
    $('btnMaisConcurso').onclick = () => {
        const ultimo = concursosEdit.length ? Math.max(...concursosEdit.map(c => Number(c.numero) || 0)) : 0;
        concursosEdit.push({ numero: ultimo ? ultimo + 1 : '', data: '', cancelado: false });
        renderConcursos();
    };
    $('tbConcursos').oninput = $('tbConcursos').onchange = e => {
        const el = e.target, i = el.dataset.i;
        if (i === undefined) return;
        const c = concursosEdit[Number(i)];
        if (el.dataset.campo === 'cancelado') c.cancelado = el.checked;
        else if (el.dataset.campo === 'numero') c.numero = parseInt(el.value, 10) || '';
        else c.data = el.value;
        if (e.type === 'change') renderConcursos();
    };
    $('tbConcursos').onclick = e => {
        const b = e.target.closest('[data-remover]');
        if (!b) return;
        concursosEdit.splice(Number(b.dataset.remover), 1);
        renderConcursos();
    };
    $('btnSalvarConcursos').onclick = salvarConcursos;
    $('selConcursoCartoes').onchange = () => { $('txtCartoes').value = ''; renderCartoes(); };
    $('arqCartoes').onchange = lerArquivo;
    $('txtCartoes').oninput = () => { origemCartoes = 'colado'; validarTexto(); };
    $('btnSalvarCartoes').onclick = salvarCartoes;
    $('btnBuscarTodos').onclick = buscarTodos;
    $('btnRecalcular').onclick = async () => {
        try { await publicarSite(); renderApuracao(); aviso('Recalculado do zero e site atualizado.'); }
        catch (e) { console.error(e); aviso('Não atualizou: ' + e.message); }
    };
    $('tbApuracao').onclick = e => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.dataset.buscar) buscarUm(b.dataset.buscar, b);
        else if (b.dataset.digitar) abrirManual(b.dataset.digitar);
        else if (b.dataset.resumo) abrirResumo(b.dataset.resumo);
    };
    $('pnCopiarLink').onclick = async () => {
        try { await navigator.clipboard.writeText(linkPublico(atual.dados.slug)); aviso('Link copiado.'); }
        catch (e) { aviso('Não deu para copiar: ' + linkPublico(atual.dados.slug), 8000); }
    };
    $('cardPainel').addEventListener('click', async e => {
        if (e.target.id === 'pnConferir') { e.target.disabled = true; await buscarTodos(); }
        if (e.target.id === 'pnCopiarResumo') {
            try { await navigator.clipboard.writeText($('pnTexto').textContent); aviso('Resumo copiado.'); }
            catch (err) { aviso('Não deu para copiar; selecione o texto e copie.'); }
        }
    });
    $('mmSalvar').onclick = salvarManual;
    $('mmCancelar').onclick = () => { $('modalManual').style.display = 'none'; };
    $('mrFechar').onclick = () => { $('modalResumo').style.display = 'none'; };
    $('mrCopiar').onclick = async () => {
        try { await navigator.clipboard.writeText($('mrTexto').textContent); aviso('Resumo copiado.'); }
        catch (e) { aviso('Não deu para copiar; selecione o texto e copie.'); }
    };
}

if (typeof firebase !== 'undefined' && firebase.auth) {
    document.addEventListener('DOMContentLoaded', () => {
        ligar();
        firebase.auth().onAuthStateChanged(async user => {
            if (!user) { $('semLogin').style.display = ''; $('app').style.display = 'none'; return; }
            $('quem').textContent = user.email || '';
            $('semLogin').style.display = 'none';
            $('app').style.display = '';
            try { await carregarProjetos(); }
            catch (e) { console.error(e); aviso('Não carregou os projetos: ' + e.message, 8000); }
        });
    });
}
