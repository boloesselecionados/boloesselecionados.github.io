// v140: contador de acessos do site público, mostrado no Início do admin.
//
// Grava só contadores em visitas_site/{AAAA-MM-DD} (horário de Brasília):
// total do dia, por hora (h00..h23) e por página. Nenhum dado pessoal,
// nenhum identificador do aparelho. Conta 1 vez por página por aba aberta.
// Não conta aparelho onde o admin já entrou (marca naoContarVisita, gravada
// pelo admin.js), nem quem abrir qualquer página com ?naoContar=1.
(function () {
    try {
        if (/[?&]naoContar=1\b/.test(location.search)) localStorage.setItem('naoContarVisita', '1');
        if (localStorage.getItem('naoContarVisita') === '1') return;
        if (typeof db === 'undefined' || !firebase.firestore || !firebase.firestore.FieldValue) return;

        var caminho = location.pathname;
        var pagina = /consulta/.test(caminho) ? 'consulta' : /meus-boloes/.test(caminho) ? 'meusboloes' : 'inicio';
        var marca = 'visitaContada_' + pagina;
        if (sessionStorage.getItem(marca)) return;

        var p = {};
        new Intl.DateTimeFormat('en-US', {
            timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', hourCycle: 'h23'
        }).formatToParts(new Date()).forEach(function (x) { p[x.type] = x.value; });
        var dia = p.year + '-' + p.month + '-' + p.day;
        var hora = p.hour === '24' ? '00' : p.hour;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || !/^\d{2}$/.test(hora)) return;

        var mais1 = firebase.firestore.FieldValue.increment(1);
        var dados = { dia: dia, total: mais1 };
        dados['h' + hora] = mais1;
        dados['p_' + pagina] = mais1;
        sessionStorage.setItem(marca, '1');
        db.collection('visitas_site').doc(dia).set(dados, { merge: true }).catch(function (e) {
            try { sessionStorage.removeItem(marca); } catch (e2) { /* sem sessionStorage */ }
            console.warn('Contador de acessos não gravou:', e && e.code);
        });
    } catch (e) { /* contador nunca atrapalha o site */ }
})();
