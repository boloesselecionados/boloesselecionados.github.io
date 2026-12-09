// v140: "vitrine" dos cartões do site público.
//
// Pedido do usuário: quem acessa o site público não deve conseguir puxar
// TODOS os cartões de uma vez (scraping); ver e copiar à mão continua
// liberado. A coleção `cartoes` passa a ser só do admin, e o site lê um
// pacote por concurso em vitrine_cartoes/{loteria}_{concurso} (a regra
// permite abrir um pacote pelo nome, nunca listar a coleção).
//
// O pacote vai embaralhado (não é criptografia: quem estudar este arquivo
// consegue desfazer). O objetivo é não entregar os cartões em texto puro
// para quem lê o banco direto; a proteção de verdade é a regra do Firebase
// e os concursos antigos saírem do site.
//
// Arquivo sem dependências (nem TextEncoder/btoa) para rodar igual no
// navegador e nos testes do Node.
var VitrineCodec = (function () {
    'use strict';

    var VERSAO = 1;
    var B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

    function hash32(texto, semente) {
        var h = (0x811c9dc5 ^ semente) >>> 0;
        for (var i = 0; i < texto.length; i++) {
            h ^= texto.charCodeAt(i);
            h = Math.imul(h, 0x01000193) >>> 0;
        }
        return h >>> 0;
    }

    function hex8(n) { return ('0000000' + n.toString(16)).slice(-8); }

    function bytesDeTexto(texto) {
        var b = unescape(encodeURIComponent(texto));
        var out = new Array(b.length);
        for (var i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
        return out;
    }

    function textoDeBytes(bytes) {
        var partes = [];
        for (var i = 0; i < bytes.length; i += 8192) {
            partes.push(String.fromCharCode.apply(null, bytes.slice(i, i + 8192)));
        }
        return decodeURIComponent(escape(partes.join('')));
    }

    function embaralhar(bytes, chave) {
        var x = hash32(chave + '|vitrine', 0x5bd1e995) || 0x9e3779b9;
        var out = new Array(bytes.length);
        for (var i = 0; i < bytes.length; i++) {
            x ^= x << 13; x >>>= 0;
            x ^= x >>> 17;
            x ^= x << 5; x >>>= 0;
            out[i] = bytes[i] ^ (x & 255);
        }
        return out;
    }

    function paraBase64(bytes) {
        var s = '';
        for (var i = 0; i < bytes.length; i += 3) {
            var a = bytes[i], b = bytes[i + 1], c = bytes[i + 2];
            var n = (a << 16) | ((b || 0) << 8) | (c || 0);
            s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63]
                + (b === undefined ? '=' : B64[(n >> 6) & 63])
                + (c === undefined ? '=' : B64[n & 63]);
        }
        return s;
    }

    function deBase64(s) {
        var limpo = s.replace(/=+$/, '');
        var out = [];
        var buf = 0, bits = 0;
        for (var i = 0; i < limpo.length; i++) {
            var v = B64.indexOf(limpo[i]);
            if (v < 0) throw new Error('pacote da vitrine corrompido');
            buf = (buf << 6) | v; bits += 6;
            if (bits >= 8) { bits -= 8; out.push((buf >> bits) & 255); }
        }
        return out;
    }

    function chaveDe(tipo, concurso) { return tipo + '_' + String(concurso); }

    // Cartões de UM concurso -> texto do pacote. Mesma ordem da consulta
    // antiga (id do documento) e só os campos que o site público mostra;
    // campo ausente continua ausente (trevos: [] é diferente de nada).
    function montarConteudo(cartoes) {
        var lista = cartoes.filter(function (c) { return c && Array.isArray(c.numeros); })
            .slice().sort(function (a, b) {
                var x = String(a.id || ''), y = String(b.id || '');
                return x < y ? -1 : x > y ? 1 : 0;
            });
        var boloes = [];
        var itens = lista.map(function (c) {
            var item = { n: c.numeros };
            if (c.bolao) {
                var i = boloes.indexOf(c.bolao);
                if (i < 0) { i = boloes.length; boloes.push(c.bolao); }
                item.b = i;
            }
            if (c.tipoParticipacao != null) item.p = c.tipoParticipacao;
            if (c.trevos != null) item.t = c.trevos;
            if (c.mesSorte != null) item.m = c.mesSorte;
            return item;
        });
        return { texto: JSON.stringify({ v: VERSAO, b: boloes, c: itens }), total: itens.length };
    }

    function codificar(tipo, concurso, cartoes) {
        var conteudo = montarConteudo(cartoes);
        var chave = chaveDe(tipo, concurso);
        return {
            d: paraBase64(embaralhar(bytesDeTexto(conteudo.texto), chave)),
            n: conteudo.total,
            h: hex8(hash32(conteudo.texto, 0)) + hex8(hash32(conteudo.texto, 0x9747b28c)),
            v: VERSAO
        };
    }

    function decodificar(tipo, concurso, d) {
        var chave = chaveDe(tipo, concurso);
        var pacote = JSON.parse(textoDeBytes(embaralhar(deBase64(String(d || '')), chave)));
        if (!pacote || pacote.v !== VERSAO || !Array.isArray(pacote.c)) {
            throw new Error('pacote da vitrine em formato desconhecido');
        }
        var boloes = pacote.b || [];
        return pacote.c.map(function (item, i) {
            var cartao = { id: chave + '_' + i, tipo: tipo, concurso: String(concurso), numeros: item.n };
            if (item.b !== undefined) cartao.bolao = boloes[item.b];
            if (item.p !== undefined) cartao.tipoParticipacao = item.p;
            if (item.t !== undefined) cartao.trevos = item.t;
            if (item.m !== undefined) cartao.mesSorte = item.m;
            return cartao;
        });
    }

    return { VERSAO: VERSAO, chaveDe: chaveDe, codificar: codificar, decodificar: decodificar };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = VitrineCodec;
