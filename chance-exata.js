// v142: conta EXATA de chance usada pelo admin (Chances combinadas).
// Cópia LITERAL de _pc32/chanceExataUmSorteio do script.js (site público),
// conferida contra força bruta em test/chance-exata.test.js; o teste
// test/chances-combinadas.test.js falha se as duas cópias divergirem.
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
