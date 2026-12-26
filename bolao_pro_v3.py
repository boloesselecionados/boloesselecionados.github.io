#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
SISTEMA DE GESTÃO DE BOLÕES PRO v9.0
Novidade v9.0 (criar bolão já com o administrador + busca sem acento):
- "Criar Novo Bolão" pergunta a participação do administrador (isento,
  pagando ou não participa) e, se paga, já cadastra a pessoa, as cotas e o
  que ela já pagou. Tudo numa gravação só.
- Todas as buscas por nome ignoram acento e maiúscula ("jessica" acha
  "Jéssica").

Novidade v8.9 (administrador na contagem do Financeiro):
- Financeiro > Participantes conta e lista o administrador que não paga,
  como Início, Relatório, Cards e site já faziam ("56 (55 pagam)").

Novidade v8.8 (saque emergencial reposto):
- Saque marcado como "Reposto" deixa de contar como saque emergencial e
  de descontar do saldo (Início, Depósitos e limite de um novo saque).

Novidade v8.6 (Dupla Sena):
- Bolão de Dupla Sena (pelo nome ou pela loteria escolhida) é publicado
  no site como "duplasena".

Novidade v8.5 (alerta de saldo baixo):
- Grava a marca qualificaAlertaSaldoBaixo em depósitos acima do limite e,
  ao abrir, de quem já depositou acima do limite antes.

Novidade v8.4 (Dia de Sorte):
- Bolão de Dia de Sorte (pelo nome ou pela loteria escolhida) é publicado
  no site como "diadesorte"; premiação lançada no site para Dia de Sorte
  entra no desktop com a loteria "Dia de Sorte".

Novidade v8.3 (cessão de parcelas / fração de cota):
- Quem desiste fica com a fração que pagou (ex.: 6 de 10 parcelas = 0,6
  cota) e outra pessoa assume as parcelas restantes (0,4 cota). Registro
  em cessoes_cota; o valor esperado das duas pessoas é ajustado e as cotas
  passam a aceitar fração em todo o sistema (0,6 / 1,4).
- As parcelas assumidas só vencem a partir do mês seguinte à cessão
  (decisão do usuário: nunca antes de a pessoa assumir).
- Relatórios (tela, texto completo, WhatsApp, Excel) mostram as frações e a
  lista de cessões; a publicação leva cotas fracionadas, valor esperado e
  as cessões de cada pessoa, e o site calcula atrasos com a mesma regra.
- Cessão pode ser desfeita (volta os valores esperados).

Novidade v8.2 (parcelas em atraso):
- Regra de atraso numa função só (_situacao_atraso), considerando as cotas
  de cada pessoa; o Dashboard ("Participantes atrasados") passa a usá-la.
  Antes ele dividia o pago por 1 parcela, então quem tem 2 cotas e paga
  1 parcela por mês aparecia em dia.
- A publicação do bolão leva a data de início e o total de parcelas, pra o
  site calcular os atrasos com a mesma regra (tela Cobranças).

Novidade v8.1 (transparência e menos gravações):
- Informa ao site se está aberto, quando sincronizou e se há conflito
  esperando decisão (meta/desktop_status; 1 gravação a cada 10 min aberto).
- Ao fechar, só publica os bolões que mudaram desde a última publicação
  (impressão digital do documento em boloes.publicado_hash).

Novidade v8.0 (inscrições e parcelas lançadas pelo site):
- Inscrição e pagamento de parcela feitos no admin web ficam numa fila
  (lancamentos_pendentes) que o desktop importa ao abrir e a cada minuto.
  Cada item é gravado uma vez só (índice único por origem), conflitos
  (cota esgotada, já inscrito) nunca entram sozinhos, e o bolão afetado
  é republicado na hora. A publicação passa a levar cotas livres e o
  valor da parcela, que o site usa pra validar antes de lançar.

Novidade v7.9 (conferência automática das reservas):
- A cada sincronização, compara o saldo local de cada pessoa com o que o
  site exibe e alerta em vermelho, por nome, qualquer diferença de 1
  centavo ou mais. Usa dados já lidos, sem custo extra de cota.

Correções v7.8 (lançamento em lote contado duas vezes no desktop):
- A sincronização em segundo plano trazia parte do lote enquanto ele
  ainda gravava, e o fim do lote inseria tudo de novo. Índice único por
  firebase_doc_id + INSERT OR IGNORE; duplicados existentes são removidos.

Correções v7.7 (espelho local preso numa leitura cortada):
- O carimbo por pessoa foi gravado pela v7.5, quando o ledger ainda
  vinha cortado em 100 documentos; como o carimbo bate com o remoto,
  a sincronização incremental pulava essas pessoas e o espelho nunca
  se corrigia. Coluna nova (vazia): força 1 releitura completa, 1 vez.

Correções v7.6 (achado crítico: leitura do ledger cortava em ~100 docs):
- Achado real do usuário (08/11): um depósito de R$100,00 feito pela
  web não aparecia no desktop pro Cosme. Causa raiz: a API REST do
  Firestore, sem `pageSize` explícito, corta `listDocuments` em ~100
  documentos SEM avisar (nem erro, nem nextPageToken omitido por
  acaso — só devolve menos do que existe). O Cosme tem 106 movimentos
  — qualquer leitura do ledger dele pela API crua (usada só no
  desktop, a web usa o SDK que não tem esse problema) vinha sempre
  incompleta, inclusive dentro do próprio recálculo absoluto do saldo
  a cada gravação.
- Novo helper `_rsv_get_all_docs` pagina (nextPageToken) toda leitura
  de coleção do Firestore — usado agora em `_rsv_somar_ledger_pessoa` e
  `_rsv_buscar_estado_atual`. Ninguém mais lê um ledger cortado, não
  importa quantos lançamentos a pessoa já tenha.

Correções v7.5 (solução definitiva contra estouro de cota do Firestore):
- Achado real do usuário: depois de várias rodadas de correção do saldo
  de reserva, ficou "muito tempo sem poder usar o Firebase" — o projeto
  bateu no limite de leitura do plano gratuito. Causa raiz: o laço de
  sincronização em segundo plano rebuscava o histórico COMPLETO de
  TODAS as pessoas a cada mudança detectada (de qualquer pessoa,
  qualquer lugar), em vez de só de quem mudou.
- Reconciliação virou incremental: compara o `dataAtualizacao` remoto
  de cada pessoa com o último conhecido localmente (nova coluna
  firebase_ts_ledger_completo) e só rebusca o ledger de quem de fato
  mudou. Intervalo do laço de 7s pra 20s (margem extra).

Correções v7.4 (saldo cacheado da reserva divergindo do ledger — 3ª
vez, causa raiz nunca 100% isolável):
- Achado real do usuário: o saldo mostrado divergiu do histórico real
  de novo (2 pessoas, valores bem errados), mesmo já tendo sido
  corrigido 2 vezes antes. Causa provável: incrementar um contador
  (FieldValue.increment) é frágil por desenho — uma vez que algo dá
  errado, o erro fica arrastado pra sempre, porque incrementar um
  valor errado só preserva o erro.
- Trocado por recálculo absoluto: todo lançamento (desktop e site)
  agora lê o ledger INTEIRO da pessoa antes de gravar e manda o saldo
  = soma certa, não mais um incremento. Qualquer drift futuro se
  autocorrige sozinho no próximo lançamento dessa pessoa — segurança
  por construção, não por vigilância.

Correções v7.3 (popup de sucesso a cada lançamento de reserva
atrapalhava):
- Achado real do usuário: todo lançamento de reserva (registrar, lote,
  estorno) abria um popup "Gravado" exigindo clique pra fechar antes
  de continuar. Trocado por uma confirmação na barra de status, que
  aparece e some sozinha — erro continua abrindo popup de verdade
  (precisa parar e avisar nesse caso).

Correções v7.2 (saldo de reserva divergindo entre site e desktop +
limpeza pós-migração):
- Achado real do usuário (auditado pessoa por pessoa, ver Rodada 122):
  o campo saldoReserva (cache incrementado a cada lançamento, usado só
  pelo site) tinha ficado desatualizado pra 3 pessoas reais — o
  desktop nunca usou esse campo pra mostrar saldo (sempre soma o
  histórico local na hora), por isso sempre mostrou certo. Corrigido
  no site (admin.js) e o dado real das 3 pessoas realinhado.
- Removida a sincronização de reservas antiga, duplicada, de dentro de
  `_on_close` — sempre falhava com 403 a cada fechamento do app desde
  a Rodada 118 (regras novas proíbem o campo "historico" que essa
  rotina ainda tentava gravar), mostrando uma parede de erro vermelho
  sem motivo nenhum pra preocupar.
- Combo de pessoa da aba Reservas agora limpa depois de registrar um
  lançamento, em vez de continuar com a mesma pessoa selecionada
  (atrapalhava o próximo lançamento — achado real do usuário).

Correções v7.1 (barra de status geral ficava presa em "Conectando ao
Firebase..." pra sempre, mesmo com tudo funcionando):
- Achado real do usuário: abriu a v7.0, o rodapé ficou parado em
  "Conectando ao Firebase..." por minutos, parecia travado — mas o
  resto do sistema respondia normalmente e a aba Reservas já mostrava
  "🟢 Sincronizado" (confirmando que login e sincronização
  funcionaram). Era só cosmético: nada depois do login atualizava mais
  a barra de status geral (o indicador novo da sincronização de
  reservas é outro, só da aba Reservas).
- Corrigido: `_login_inicial` agora mostra "✅ Conectado ao Firebase"
  ao final (some sozinho depois de alguns segundos).

Correções v7.0 (reservas: solução definitiva — sincronização ao vivo,
sem fila de pendências):
- Pedido explícito do usuário: "quero uma solução definitiva... quando
  eu lançar depósito ou saque pela web, o sistema imediatamente
  atualiza o banco de dados e mostra na web... quando eu abrir o
  desktop o sistema atualiza o movimento de acordo com o que estiver
  no banco de dados... não quero interação para atualização... não
  deixe pendências." Investigado com 5 agentes, plano aprovado,
  implementado por completo — ver Rodadas 118-121 no changelog
  (prompt-multiagente-claude-code.md) pra todos os detalhes técnicos
  e os 3 bugs reais encontrados e corrigidos durante a migração dos
  dados de produção (URL de commit errada desde sempre, combinar 2
  tipos de transform na mesma gravação, campo "historico" antigo
  bloqueando pessoas já sincronizadas).
- A fila reservas_movimentos_pendentes deixa de existir. Cada
  depósito/saque (web ou desktop) agora é 1 commit atômico só —
  ledger só-de-inserção + incremento de saldo + aviso global — e a
  UI só mostra sucesso depois da confirmação real do Firestore, nunca
  antes.
- Novo laço em segundo plano verifica automaticamente a cada poucos
  segundos (mais na hora de qualquer gravação local e ao focar a
  janela) — sem precisar clicar em nada. SQLite local vira espelho,
  nunca mais a fonte de verdade.
- "✏ Editar Selecionado"/"🗑 Excluir Selecionado" viraram
  "↩ Estornar Selecionado" — o ledger não permite mais editar/apagar
  histórico (um engano vira um lançamento reverso novo).
- Dados de produção já migrados com sucesso (31 pessoas, saldos
  conferidos um a um, batendo exatamente).

Correções v6.53 (botão "Limpar Pendências" travava em "Verificando..."
pra sempre, sem erro nenhum):
- Achado real do usuário, clicando no botão manual direto: "aparece
  verificando pendências já resolvidas e não mostra mais nada."
  Causa provável: um .exe "windowed" (sem console, como este) não
  mostra NADA quando uma thread de fundo levanta uma exceção não
  tratada — o Python só imprime no stderr, que não existe nessa
  build, e a thread morre em silêncio, sem nenhum rastro visível.
- Corrigido: TODO o corpo de _limpar_pendencias_ja_importadas (leitura
  do SQLite, início da thread, e o laço inteiro dentro da thread)
  agora está envolvido em try/except que sempre termina em algo
  visível — popup de erro com o nome e texto completos da exceção,
  nunca mais silêncio puro. Acrescentado também um "vigia"
  (root.after 25s): se nada tiver respondido até lá (nem sucesso nem
  erro — ex.: um travamento de rede que não dispara exceção nenhuma
  do Python), avisa isso explicitamente em vez de ficar preso pra
  sempre sem nenhum aviso.
- 35 testes automatizados + py_compile, todos OK.

Correções v6.52 (blindagem: falha na limpeza automática não pode mais
travar o resto do login):
- Depois da v6.51, usuário reportou "abri e não apareceu nada,
  nenhuma mensagem" — nem a limpeza, nem a importação principal.
  Hipótese de risco real: se _limpar_pendencias_ja_importadas falhar
  logo no início (antes de abrir a thread, ex.: erro lendo
  reservas_fila_decisoes), a exceção non-tratada dentro de
  _login_inicial abortaria o resto da função silenciosamente —
  cooldown e importação principal nunca seriam alcançados nessa
  abertura, sem nenhum aviso em lugar nenhum.
- Corrigido: a chamada em _login_inicial agora está dentro de um
  try/except — qualquer falha aqui vira uma linha em log_auditoria,
  mas NUNCA impede o resto do login de continuar.
- Ainda sem confirmação de qual é a causa raiz de verdade do que o
  usuário está vendo — pedido feito: clicar direto no botão "🧹 Limpar
  Pendências Já Importadas" (silencioso=False, sempre mostra popup) e
  colar o texto exato que aparecer, pra investigar com evidência real
  em vez de mais hipótese.
- 35 testes automatizados + py_compile, todos OK.

Correções v6.51 (limpeza automática da v6.50 nunca rodava quando
havia cooldown ativo — causa raiz real de "nada mudou"):
- Achado real do usuário, depois de abrir a v6.50 e nada ter sido
  limpo: "não apareceu tela nenhuma" ao abrir o app. Causa: o cooldown
  de 15min (ativado quando uma tentativa recente de buscar a fila
  principal leva 429 do Firestore) fazia _login_inicial retornar ANTES
  de chegar em _importar_movimentos_pendentes_web — e era DENTRO desse
  caminho que a limpeza automática da v6.50 rodava (dentro de
  _concluir_import_pendentes). Toda vez que o cooldown estava ativo, a
  limpeza nunca rodava nem uma vez — só um texto discreto na barra de
  status, sem tela, sem popup, fácil de nunca notar.
- Corrigido: _limpar_pendencias_ja_importadas(silencioso=True) agora é
  chamada em _login_inicial ANTES da checagem de cooldown — é uma
  leitura independente e bem mais leve que o backlog completo, não faz
  sentido ficar presa no mesmo cooldown da busca principal. Roda
  sempre que o app abre, mesmo com o cooldown ativo.
- 35 testes automatizados + py_compile, todos OK.

Correções v6.50 (limpar pendências presas vira automático — não é
mais um botão manual):
- Achado real do usuário, logo depois da v6.49: "NÃO TENHO QUE CLICAR
  EM NADA DISSO... O SISTEMA DEVE ATUALIZAR AUTOMATICAMENTE... QUERO
  UM SISTEMA INTELIGENTE." Razão — o botão "🧹 Limpar Pendências Já
  Importadas" da v6.49 era só uma ferramenta manual de diagnóstico;
  a expectativa certa é essa varredura rodar sozinha sempre.
- Corrigido: _limpar_pendencias_ja_importadas ganhou um modo
  silencioso=True, chamado automaticamente toda vez que o ciclo normal
  de sincronização de reservas roda (abrir o app, ou clicar em
  "Verificar Reservas do Site") — faz sua própria busca independente
  na fila do site, então pega qualquer item antigo preso por uma falha
  de exclusão anterior, mesmo que a sincronização do momento não tenha
  achado nada novo pra revisar. Só interrompe com um popup quando
  sobra erro de verdade (idêntico ao que já existe há de verdade pra
  resolver); sucesso ou "nada preso" vira só uma linha de status que
  some sozinha. O botão manual continua existindo, pra rodar sob
  demanda com popup sempre.
- 35 testes automatizados + py_compile, todos OK.

Correções v6.49 (reservas: 68 pendências presas no site mesmo já
importadas — sem erro visível em lugar nenhum):
- Achado real do usuário: "continua apresentando 68 movimentos de
  pendência no web... que inclusive já foram importados. ERRO GRAVE."
  Causa: _apagar_fila_em_lote engolia qualquer erro de exclusão (menos
  429) num "except Exception: break" silencioso — sem gravar nada em
  lugar nenhum, impossível saber SE estava falhando ou por quê.
- Corrigido: agora captura o erro real (status HTTP + corpo da
  resposta) e grava em log_auditoria quando a limpeza automática
  falhar. Novo botão "🧹 Limpar Pendências Já Importadas" na aba
  Reservas — ferramenta manual que busca a fila do site, acha quem já
  está resolvido localmente (reservas_movimentos OU reservas_fila_
  decisoes) mas continua preso lá, tenta apagar de novo e mostra o
  resultado real, erro incluso se houver (apagar um doc que já não
  existe mais não dá erro no Firestore — rodar isso à toa não tem
  risco).
- 35 testes automatizados + py_compile, todos OK.

Correções v6.48 (reservas: item importado e depois apagado voltava a
pedir revisão de novo):
- Achado real do usuário: confirmou a importação de um lançamento que
  a revisão avisou como "parece repetido", depois foi na aba Reservas
  e apagou esse lançamento (confirmou que era mesmo duplicado) — e o
  MESMO item voltou a pedir revisão de novo ao reabrir. Causa raiz: a
  checagem de "já importado" olhava só a linha viva em reservas_
  movimentos — apagar essa linha apagava junto a única lembrança de
  que aquele doc_id já tinha sido decidido.
- Corrigido: nova tabela reservas_fila_decisoes, gravada junto com
  cada lançamento confirmado na tela de revisão, guardando a decisão
  separada da tabela financeira — sobrevive a qualquer exclusão
  posterior do lançamento em si. _analisar_pendentes_reserva agora
  considera "já resolvido" (sem perguntar de novo) tanto quem ainda
  tem a linha em reservas_movimentos quanto quem só tem a decisão
  registrada aqui.
- Validado no mesmo teste isolado de Tk ao vivo (acrescentado o
  cenário exato do usuário: confirma, apaga o lançamento, reabre a
  mesma fila com o mesmo doc_id — confirma que NÃO volta a pedir
  revisão). 35 testes automatizados + py_compile, todos OK.

Correções v6.47 (reservas: desktop e site ficavam com saldo diferente
depois de importar):
- Achado real do usuário, logo depois da v6.46 (revisão antes de
  importar): "desktop informa reserva de 381,25, web informa reserva
  de 271,25". Causa raiz: importar do site (site→desktop) e
  sincronizar pro site (desktop→site) sempre foram 2 ações manuais
  separadas — _pub_sincronizar_reservas só roda quando alguém clica
  em "📤 Sincronizar Reservas com Site". A importação da v6.46 grava
  certo no SQLite local, mas não avisava o site sozinha — o site
  ficava mostrando o saldo antigo até alguém lembrar de clicar no
  outro botão.
- Corrigido: ao confirmar uma importação na tela de revisão (quando
  pelo menos 1 item for importado), _pub_sincronizar_reservas roda
  sozinha logo em seguida — fecha o ciclo site→desktop→site numa
  ação só, sem precisar lembrar de um segundo clique.
- Validado no mesmo teste isolado de Tk ao vivo da v6.46 (acrescentado
  um stub de _pub_sincronizar_reservas pra confirmar que é chamado
  exatamente 1 vez depois de uma importação com sucesso). 35 testes
  automatizados + py_compile, todos OK.

Correções v6.46 (reservas do site: revisão inteligente antes de importar,
não grava mais direto):
- Pedido do usuário, depois de uma semana sem abrir o desktop pra
  sincronizar reservas: "quero que ele avalie com inteligência para
  evitar que eu cadastre com erro, tente identificar possíveis
  problemas e me mostrar para confirmar". Antes, _concluir_import_
  pendentes gravava tudo direto no SQLite assim que achava na fila do
  site, e só mostrava um resumo depois — sem chance de revisar antes.
- Agora: _analisar_pendentes_reserva lê a fila (reservas_movimentos_
  pendentes) e só ANALISA, sem gravar nada, calculando avisos por
  item — nome parecido com pessoa já cadastrada, possível duplicata
  (contra o histórico OU contra outro item da mesma leva), débito que
  deixaria o saldo negativo, valor bem acima do habitual da pessoa,
  data no futuro ou com mais de 90 dias. _abrir_revisao_import_reserva
  mostra tudo numa lista com checkbox (tudo marcado por padrão, itens
  com aviso em destaque laranja) — só grava no SQLite o que for
  confirmado; o que ficar desmarcado continua intacto na fila pra
  revisar depois, sem duplicar nem se perder.
- Novo botão "📥 Verificar Reservas do Site" na aba Reservas, pra
  rodar a checagem a qualquer momento (sem precisar fechar/abrir o
  app) — mesmo padrão do botão equivalente de premiações.
- Validado com teste isolado de Tk ao vivo simulando o cenário real
  (pessoa com nome parecido, débito que estoura o saldo, valor fora
  do padrão, duplicata dentro da mesma leva, erro bloqueante) —
  confirma que a análise não grava nada sozinha, que só os itens
  marcados na tela são gravados, e que os desmarcados permanecem na
  fila. 35 testes automatizados + py_compile + varredura de método
  duplicado, todos OK.

Correções v6.45 (premiações do site: não exige mais um bolão cadastrado
— só a loteria importa):
 - Pedido do usuário: "lancei a premiação no site vinculada a um bolão
   25,00... ao abrir o desktop deu erro pois esse bolão não está
   cadastrado... mas não quero que no desktop fique vinculado a um
   bolão específico... na premiação, no cadastro desktop a premiação
   deve ser incluída no tipo de loteria... isso que é importante...
   pois quero saber quanto ganhamos em cada loteria... quando vier do
   site não precisa registrar a informação de qual bolão."
 - Causa raiz de verdade: duas rodadas anteriores (109) já tinham
   tentado casar a premiação importada com um bolão local — primeiro
   por `firebase_doc_id`, depois por nome — mas o problema nunca foi
   COMO casar, e sim que o site não deveria exigir achar um bolão igual
   no desktop pra começo de conversa. Uma premiação pode muito bem ser
   de um "Bolão 25,00" que nunca existiu (ou foi renomeado/apagado) no
   desktop — isso não pode impedir o registro do prêmio.
 - Corrigido: `_concluir_import_premiacoes` não tenta mais achar/casar
   nenhum bolão — toda premiação vinda da fila do site entra com
   `bolao_id = NULL`, só com a loteria (já convertida pelo
   `LOTERIA_WEB_PARA_DESKTOP`), concurso, data e valor. `_load_prem()`
   já usava `LEFT JOIN` com `boloes` e mostrava "-" quando não achava
   (nenhuma mudança necessária ali) — o "RESUMO POR LOTERIA" da aba
   Gestão → Premiações já soma por `loteria`, não por bolão, então
   "quanto ganhamos em cada loteria" já funciona direto. O cadastro
   manual direto no desktop (`_reg_prem`, vinculado ao bolão ativo)
   continua exatamente como sempre — essa correção é só no caminho que
   vem da fila do site.
 - Validado com teste isolado de Tk ao vivo (premiação importada SEM
   nenhum bolão cadastrado no banco local, mesmo com `bolaoNome` ainda
   vindo no payload — é ignorado; resumo mostra só loteria/concurso/
   valor, sem mencionar bolão; valor inválido continua gerando erro
   isolado sem quebrar os outros itens da leva).
Correções v6.44 (premiações: casamento do bolão por nome, não mais por
publicação no site):
 - Pedido do usuário: "aparecem poucos bolões na lista.... não mostram
   todos... quero todos.... dos bolões vc precisa recuperar de onde é a
   tabela que grava as importações dos cartões.... pois ali registros
   todos."
 - Causa raiz: o dropdown "Bolão" da aba Premiações (admin web) listava
   a coleção `participantes` — um doc por bolão FORMALMENTE PUBLICADO no
   site pelo desktop (botão "🌐 PUBLICAR NO SITE") — mas a maioria dos
   bolões nunca passa por essa publicação manual, só tem cartões
   cadastrados. A lista de verdade e completa é o array `cartoes`
   (campo `bolao`, texto livre, sempre presente em todo cartão) — já
   carregado em memória no admin web pra outras telas.
 - Corrigido do lado web (`admin.js`): `carregarBoloesSelectPremiacoes`
   agora monta a lista a partir dos nomes únicos de `cartoes[].bolao`
   (com a loteria do primeiro cartão achado com aquele nome), em vez de
   consultar `participantes` — sem depender de nenhuma publicação
   prévia. Também chamada no fim de `exibirCartoesAdmin()` (não só no
   boot inicial), pra nunca ficar desatualizada em relação aos cartões
   carregados.
 - Corrigido do lado desktop: como a lista agora não tem mais nenhum ID
   de documento do Firestore por trás (é só o nome), o casamento em
   `_concluir_import_premiacoes` deixou de usar `boloes.firebase_doc_id`
   e passou a casar por `LOWER(boloes.nome)=LOWER(?)` — mesmo princípio
   já usado em `reservas_pessoas` pra casar por nome sem diferenciar
   maiúscula/minúscula.
 - Validado com teste isolado de Tk ao vivo (reconfirma que o bolão
   certo é casado, idempotência, erro isolado — mais um caso novo:
   nome do bolão com caixa diferente ainda casa certo).
Correções v6.43 (premiações: admin web registra, desktop importa pra
Gestão → Premiações automaticamente):
 - Pedido do usuário: "quando ganhar algum prêmio em um concurso quero
   informar no admin... e quero também que por meio do admin o sistema
   desktop atualize a premiação na aba gestão premiações... faça uma
   análise de como podemos fazer isso e integrar os sistemas."
 - Reaproveitado o mesmo padrão já usado (e testado) pras reservas: o
   admin web grava numa fila no Firestore (`premiacoes_pendentes`,
   admin-only), o desktop busca essa fila ao abrir (e por um botão novo
   "🔄 Verificar Prêmios do Site" dentro da própria aba Gestão →
   Premiações) e grava na tabela local `premiacoes` — a mesma que o
   formulário manual da aba sempre usou.
 - Ponte bolão-web ↔ bolão-desktop: reaproveita `boloes.firebase_doc_id`
   (já existia, usado pra publicar bolões no site) — o admin escolhe o
   bolão por nome no site, e o desktop casa automaticamente com o bolão
   certo localmente por esse ID, sem precisar de nenhum mapeamento novo.
 - Novo dicionário `LOTERIA_WEB_PARA_DESKTOP` traduz a chave interna do
   site ("mega","lotofacil",...) pro nome que o resto do desktop usa
   ("Mega-Sena","Lotofácil",...), pra não quebrar a cor/agrupamento por
   loteria que a aba Gestão → Premiações já tinha.
 - `_apagar_fila_reservas_em_lote` virou `_apagar_fila_em_lote(colecao,
   doc_ids)`, genérica — a mesma função agora serve tanto pra reservas
   quanto pra premiações (e qualquer fila futura do mesmo tipo), em vez
   de duplicar a lógica de apagar em lote/com retry de novo.
 - Novas `_importar_premiacoes_pendentes_web`/`_concluir_import_
   premiacoes` já nascem com as lições da Rodada 101 aplicadas desde o
   início (só conta/avisa o que é NOVO de verdade; limpeza da fila
   sempre tenta rodar, mesmo sem nada novo pra reportar) — não repetem o
   mesmo bug que as reservas tiveram antes de serem corrigidas.
 - Nova coluna `premiacoes.origem_doc_id` (migração) garante idempotência
   — item preso na fila nunca duplica a premiação se reimportado.
 - Validado com teste isolado de Tk ao vivo: premiação nova casa com o
   bolão certo (por firebase_doc_id), mensagem de resumo mostra bolão +
   loteria + valor + horário; reimportar o mesmo item não duplica nem
   avisa de novo; bolão não encontrado localmente vira erro isolado (não
   quebra os outros itens da mesma leva, nem entra no lote de apagar).
   Reconfirmados os 3 testes de reservas já existentes (sem regressão
   depois de generalizar _apagar_fila_em_lote).
Correções v6.42 (reservas: resumo detalhado por pessoa e horário, ao
abrir o desktop):
 - Pedido do usuário: "o resumo da reserva quando eu abro no desktop
   deve além de mostrar o total de depósito e saque, mostrar
   separadamente os lançamentos por usuário e o horário que registrei...
   se não tiver a informação do horário não tem problema... pode seguir
   sem... mas quero os detalhes ao abrir o desktop."
 - O site admin já gravava um timestamp (campo `criadoEm`, ISO 8601 UTC)
   em todo lançamento de reserva registrado por lá, mas o desktop nunca
   lia esse campo — só usava os totais pra montar o popup de
   sincronização. Agora `_concluir_import_pendentes` também lê
   `criadoEm`, converte pra horário de Brasília (`fmt_hora_web`, UTC-3)
   e guarda numa coluna nova (`reservas_movimentos.registrado_em`).
 - O popup que já aparecia ao abrir o desktop (quando há lançamento novo
   da fila do site) ganhou uma seção "Detalhes por pessoa": cada pessoa
   com lançamento novo aparece com o saldo líquido da leva e a lista de
   cada depósito/saque, com o horário quando disponível
   ("às 14:32") ou "(sem horário)" quando o lançamento for antigo/sem
   esse campo — exatamente como pedido, sem travar nada por falta dessa
   informação.
 - Validado com teste isolado de Tk ao vivo: 3 lançamentos (2 pessoas,
   1 com horário, 1 sem) geram a mensagem agrupada certa, convertem o
   horário UTC→Brasília corretamente, e gravam `registrado_em` no banco
   (vazio quando a fila não manda o campo). Reconfirmados os 2 testes
   anteriores da Rodada 101 (sem regressão).
Correções v6.41 (reservas: não avisa mais "atualizado" pra item que já
tinha sido importado antes):
 - Pedido do usuário: "quando abro o sistema ele está informando a
   atualização da reserva. Ocorre que já abri hoje 3 vezes e nas três
   ele informou a atualização... se já abri e atualizei não deveria
   informar novamente e isso é um problema grave pois pode alterar a
   reserva e me dar prejuízo."
 - Causa raiz real: `_concluir_import_pendentes` contava TODO item vindo
   da fila do site como "importado" na mensagem/popup final — inclusive
   os que já tinham sido importados antes (idempotência por
   `origem_doc_id` corretamente pulava o INSERT duplicado, mas o
   CONTADOR da mensagem incrementava mesmo assim). Enquanto o item
   continuasse "preso" na fila do site (ex.: a limpeza em lote da Rodada
   96 ainda não tinha tido tempo/sucesso de apagar), toda abertura do
   app recontava ele como novidade e repetia o popup "✅ N movimento(s)
   importado(s)" — exatamente o "já abri 3 vezes e nas 3 informou"
   relatado.
 - IMPORTANTE pra tranquilizar: a idempotência (`origem_doc_id`) sempre
   protegeu o LANÇAMENTO de verdade — nenhum depósito/saque foi
   duplicado na reserva em nenhum momento, só a MENSAGEM estava mentindo
   sobre o que de fato aconteceu. Confirmado com teste isolado que
   reproduz o cenário exato (item já importado voltando na fila): 0
   lançamentos duplicados no banco em todos os casos testados.
 - Corrigido: só conta/soma como "importado" quem é um INSERT novo de
   verdade; item repetido não aparece mais em nenhuma mensagem — só
   continua entrando silenciosamente no lote de limpeza da fila (que
   agora roda mesmo quando não há nada novo pra reportar, bug relacionado
   que também foi corrigido — antes só rodava se a contagem, inflada,
   fosse maior que zero).
 - Achado extra, robustez: a limpeza da fila (`_apagar_fila_reservas_em_lote`)
   rodava numa thread "daemon" — se o usuário fechasse o app logo depois
   de abrir, a thread podia ser morta no meio da tentativa, sem nunca
   concluir o apagar, perpetuando o mesmo item preso (e, antes desta
   correção, o mesmo aviso falso) indefinidamente. Virou a única thread
   do arquivo que NÃO é daemon — a janela fecha na hora normalmente, só
   o processo em si leva uns instantes a mais pra encerrar de vez nos
   casos raros em que a limpeza precisa de retry.
 - Validado com 2 testes isolados de Tk ao vivo: um reproduzindo o bug
   relatado (item já conhecido voltando na fila → confirma 0 popups, a
   limpeza ainda é tentada, e nada duplica no banco) e outro confirmando
   que item genuinamente novo continua mostrando o aviso normalmente, com
   o valor certo.
Correções v6.40 (reservas: cooldown pra não martelar o Firestore em toda
abertura do app quando o limite diário do plano gratuito está baixo):
 - Usuário mostrou print do erro "Erro ao verificar reservas do site:
   HTTP Error 429: Too Many Requests" — mesmo já rodando o .exe com a
   correção da Rodada 96 (apagar a fila em lote). Confirmado com o
   usuário que já era o executável novo.
 - Esse 429 é da BUSCA (GET), que já tentava de novo sozinha por ~37s
   (2/5/10/20s de espera) antes de desistir — o fato de TODAS as 5
   tentativas falharem ao longo de 37s (não só a 1ª) é sinal mais forte
   de limite DIÁRIO gratuito do Firestore (plano Spark) baixo/esgotado
   — provavelmente consumido pelas aberturas anteriores, de antes da
   Rodada 96, quando cada abertura tentava apagar a fila item por item
   em rajada. Isso não dá pra resolver na hora (o limite só libera de
   novo no reset diário do Firestore) — mas dava pra parar de piorar.
 - Corrigido: antes essa busca rodava automaticamente TODA vez que o
   app abria, sem memória nenhuma de ter falhado por rate-limit pouco
   antes — reabrir o app várias vezes seguidas (comum quando algo não
   está funcionando) continuava consumindo do pouco que sobrava do
   limite do dia. Agora, quando a busca falha especificamente com 429,
   fica marcado um cooldown de 15 min (arquivo local
   `boloes.db.sync_cooldown`, ao lado do banco); enquanto ele estiver
   ativo, a próxima abertura do app NÃO tenta de novo sozinha — só
   mostra na barra de status quanto falta e deixa o link manual
   "Tentar novamente" disponível, pra quem quiser insistir mesmo assim.
   Uma busca bem-sucedida (mesmo sem nada novo pra importar) limpa o
   cooldown na hora.
 - Validado com teste isolado das funções de cooldown (marca, expira
   sozinho depois de 15 min, limpa, tolera arquivo inexistente), os 35
   testes automatizados do desktop e `py_compile`.
Correções v6.39 (encerrar/reativar bolão — ação única, num só lugar):
 - Pedido do usuário: "a dinâmica de encerramento do bolão é confusa...
   vou em vários botões... e o botão encerrar e reativar ficam sempre
   disponíveis... quero uma revisão completa do sistema para que o
   encerramento do bolão seja feito de forma objetiva e em um único
   lugar."
 - Levantamento: a ação estava espalhada em 3 lugares com comportamentos
   diferentes — botão "Reativar Encerrado" solto no cabeçalho da Visão
   Geral; botões "Encerrar Bolão" E "Reativar Encerrado" juntos no
   cabeçalho de "Bolão Selecionado" (os dois SEMPRE visíveis, mesmo
   quando um deles não fazia sentido pro bolão atual); e dentro de
   "Gerenciar Bolões" só existia "✅ Ativar" (que na verdade só troca
   qual bolão é o selecionado por padrão — nada a ver com encerrar) e
   "🗑 Excluir" (apaga tudo, irreversível, fácil de confundir com
   "encerrar").
 - Corrigido: toda a ação de encerrar/reativar passou a viver só dentro
   de "⚙ Gerenciar Bolões" (botão fixo no topo, acessível de qualquer
   tela). A lista agora mostra uma coluna "Situação" (🟢 Ativo / 🔴
   Encerrado) objetiva por bolão, e existe um botão SÓ que troca de
   nome e cor conforme o bolão selecionado na lista: "🔒 Encerrar"
   quando está ativo, "🔓 Reativar" quando já está encerrado — nunca os
   dois ao mesmo tempo. Os botões duplicados saíram da Visão Geral e do
   cabeçalho de "Bolão Selecionado"; o antigo "✅ Ativar" foi renomeado
   pra "🎯 Selecionar" pra não se confundir com "ativo/encerrado".
 - `_adm_encerrar_bolao`/`_adm_reativar_bolao` (os métodos antigos, com
   popup próprio pra reativar) foram removidos — a lógica de ambos virou
   um único `alternar_encerrado()` dentro de `_gerenciar_boloes`.
 - Validado com `py_compile`, varredura de método duplicado (nenhum
   encontrado), os 35 testes automatizados e um teste isolado de Tk ao
   vivo (abre a janela "Gerenciar Bolões" de verdade com 2 bolões, um
   ativo e um encerrado, seleciona cada um e confirma que o botão troca
   de texto certo, clica reativar/encerrar de verdade e confirma que o
   banco e a lista atualizam).
Correções v6.38 (sincronização de reservas do site — apagar a fila em
lote, não mais 1 por 1):
 - Pedido do usuário: "não estou conseguindo atualizar as reservas... o
   sistema fala que reservas do site está ocupado. Quero aprimorar esse
   sistema de atualização para evitar problema... faça isso, aprimore."
 - Causa raiz: ao importar os movimentos pendentes da fila do site
   (`_concluir_import_pendentes`), cada item confirmado no SQLite local
   disparava, na hora, 1 requisição DELETE individual pro Firestore,
   numa rajada sem nenhum retry — diferente da busca (GET), que já tinha
   espera crescente (2/5/10/20s) pra erro 429. Rajada de deletes
   individuais numa coleção pequena/pouco usada
   (`reservas_movimentos_pendentes`) é exatamente o padrão que o
   Firestore rate-limita (429 "Too Many Requests"), e como o delete
   falhava, o item continuava na fila e repetia o mesmo erro na próxima
   sincronização.
 - Corrigido: o loop de importação não apaga mais nada individualmente —
   só acumula os ids dos itens já garantidos no SQLite
   (`doc_ids_para_apagar`). Depois do loop, um novo método,
   `_apagar_fila_reservas_em_lote`, apaga tudo de uma vez só, num único
   commit em lote (endpoint `:commit` do Firestore, até 500 writes por
   lote), com o mesmo retry/espera crescente (2/5/10/20/30s) pra 429, e
   roda em background (thread separada) — não trava a UI nem depende do
   que já foi importado no SQLite, que não muda em nada.
 - Se mesmo assim algum lote falhar, o item fica na fila e sai na
   próxima abertura do app — sem duplicar nada, pois a idempotência por
   `origem_doc_id` já existia e continua garantindo isso.
 - Validado: `py_compile`, varredura de método duplicado (nenhum
   encontrado) e os 35 testes automatizados do desktop, todos passando.
Correções v6.37 (recibo do participante não mostra mais status de
depósito):
 - Pedido do usuário: "o recibo dos participantes tem um item que
   informa se o dinheiro já foi depositado. Não quero essa informação
   no recibo do participantes... Retire. E ajuste o recibo."
 - O status de depósito é controle INTERNO do organizador (fluxo
   próprio, aba Depósitos) — não tem nenhuma utilidade pro participante
   que recebe o recibo, só expõe um detalhe operacional que não é da
   conta dele. Removida a coluna inteira da tabela de histórico de
   pagamentos do recibo (`_emitir_recibo`), não só escondida — a coluna
   "Observação" ganhou o espaço que sobrou (truncamento de 40 → 60
   caracteres, já que uma coluna a menos deixa mais largura disponível).
 - Validado com teste isolado: gera um recibo de verdade (2 pagamentos,
   1 depositado e 1 não) e confirma que nenhuma referência a "depósito"
   sobra no HTML gerado, e que a tabela tem exatamente as 5 colunas
   esperadas (#, Data, Mês Ref., Valor, Observação).
Correções v6.36 (aba renomeada pra "Financeiro" e redesenhada do zero —
lista em acordeão com resumo financeiro):
 - Pedido do usuário, mesmo depois da fusão (Rodada 83) e do polimento
   (Rodada 84): "o nome devia ser financeiro... ela precisa ser
   totalmente redesenhada... mais fácil de usar... com as
   funcionalidades mais usadas à mão... e facilidade de obter todas as
   informações do membro". Perguntado se era refinar o que já existia ou
   redesenhar do zero — o usuário confirmou: do zero.
 - Aba de topo renomeada de "👥 Participantes" pra "💰 Financeiro" (as 6
   seções que ela abriga — Participantes, Depósitos, Relatório, Reservas,
   Histórico, Pessoas — são todas sobre dinheiro/pessoas do bolão, o nome
   novo cabe melhor que "Participantes").
 - O layout lista+detalhe fixo (treeview estreita + painel ao lado) foi
   abandonado — não tinha nenhum resumo agregado ("como está o bolão?"),
   só servia pra olhar 1 pessoa de cada vez. Virou uma LISTA EM ACORDEÃO,
   largura cheia (`_build_financeiro`): resumo financeiro sempre visível
   no topo (total de participantes, total arrecadado, total pendente,
   contagem quitados/em dia/pendentes — NOVO, não existia antes), barra
   de busca + filtro por status + ações, e uma linha por participante que
   expande no próprio lugar ao clicar (mesmo conteúdo completo de antes —
   cards, observações, registrar pagamento, histórico — só desenhado
   dentro da linha, não mais num painel fixo). Só 1 linha fica aberta por
   vez, o que permite continuar reaproveitando os widgets de formulário
   ÚNICOS que já existiam (self.pag_val etc.) sem reescrever o sistema de
   registro de pagamento inteiro.
 - Ação mais usada (registrar pagamento) ganhou um atalho "💳" direto na
   linha COLAPSADA (reaproveita o popup rápido já existente
   `_abrir_popup_registrar_pagamento`) — não precisa mais expandir a
   linha só pra lançar um pagamento comum.
 - Toda a LÓGICA de dados foi reaproveitada sem mudar (`_pag_info`,
   `_registrar_pag`, `_confirmar_pagamento_isento`, `_emitir_recibo`,
   `_abrir_popup_editar_participante`, `_abrir_popup_novo_participante`,
   `_unificar_duplicados`, `_status_part_adm`/`_n_cotas_participante`) —
   só a estrutura visual ao redor mudou.
Correções v6.35 (polimento de design/usabilidade da aba Participantes
fundida, revisão com 5 agentes em paralelo):
 - Pedido do usuário após a fusão da Rodada 83: "deixar essa guia
   perfeita... ainda tem redundâncias... quero design padrão apple...
   e usabilidade perfeita". 5 agentes revisaram em paralelo (redundância,
   paleta/estética, fluxo de interação, limpeza de código, validação
   funcional ao vivo) e os achados foram consolidados numa implementação
   só, pra não ter edições conflitantes no mesmo arquivo.
 - [Bug real encontrado] A lista mestre e o card de status do Perfil
   calculavam status na mão (só Quitado/Pendente binário), em vez de usar
   os mesmos helpers centrais do Dashboard/Relatório
   (_n_cotas_participante/_status_part_adm). Consequência: quem estava
   "Em Dia" (pagou o esperado até o mês atual, sem terminar o total)
   aparecia idêntico a quem estava realmente atrasado, e o status de um
   participante ADM isento divergia entre telas. Corrigido chamando os
   mesmos helpers em toda parte — agora os 3 estados (Quitado/Em
   Dia/Pendente) aparecem certos e iguais em qualquer tela.
 - [Redundância] Popup "Editar Cadastro" recriava uma combobox com todos
   os participantes e "re-selecionava" o já conhecido via regex, mesmo
   quando chamado com o id já certo (duplo-clique ou botão no painel) —
   duplicava a lista mestre que o usuário já tinha usado pra chegar até
   ali. Agora, com id conhecido, abre direto com o formulário carregado,
   sem combobox.
 - [Redundância] Registrar um pagamento não atualizava a lista mestre
   (coluna Status/Cotas) até o usuário clicar no botão manual de
   atualizar ou trocar de seção — corrigido chamando a atualização da
   lista automaticamente ao registrar.
 - [Design] Paleta reduzida ao padrão "1 cor de destaque" (Apple HIG):
   seletor segmentado do topo e seleção da treeview agora usam o MESMO
   azul (antes o seletor usava laranja, a mesma cor que em todo o resto
   do app significa "pendente/alerta" — dois significados pra uma cor
   só). Os 4 cards financeiros do painel de detalhe (antes 4 cores
   saturadas diferentes, "dashboard arco-íris") viraram cards neutros
   brancos com borda fina; só o valor do saldo ganha cor (vermelho se
   falta pagar, verde se quitado).
 - [Design] Hierarquia de botões: "Incluir Participante" é a única ação
   em destaque sólido da lista; "Atualizar"/"Remover"/"Unificar" (e
   "Editar Cadastro"/"Recibo" no painel de detalhe) viraram botões
   "texto" (sem bloco de cor), só a cor do texto sinaliza o tipo de
   ação — antes "Remover" (destrutivo) tinha o mesmo peso visual de
   "Incluir" (a ação mais comum).
 - [Usabilidade] Campo de observações ganhou moldura leve (antes era
   texto cinza-itálico minúsculo entre os cards e o formulário de
   pagamento, fácil de ignorar mesmo carregando acordos de pagamento
   relevantes). Comboboxes de Mês/Ano do formulário de pagamento
   entraram na cadeia de Enter/Tab (faltavam, só Valor/Data/Obs
   avançavam campo a campo).
 - Validado com teste isolado de Tk ao vivo (3 participantes com os 3
   status diferentes, incluindo o caso "Em Dia" que não existia antes) e
   os 35 testes Python existentes continuam passando.
Correções v6.34 (abas Participantes e Financeiro fundidas numa só):
 - Pedido do usuário: as abas "Participantes" e "Financeiro" ficavam
   confusas — pra ver tudo sobre uma pessoa (cadastro + situação
   financeira + histórico) era preciso ir em duas telas diferentes, cada
   uma com busca própria, sem nenhuma mostrar tudo junto. Pedido
   explícito: "resolver tudo em uma aba... ter na mão as informações do
   participante de forma completa ao selecionar o nome dele".
 - A real duplicação era entre a lista de cadastro e a sub-aba
   "Pagamentos" (que já era, na prática, o perfil financeiro de UM
   participante). As outras 4 sub-abas de Financeiro (Depósitos,
   Relatório, Reservas Pessoais, Histórico) são ferramentas do
   bolão/fundo inteiro, não de uma pessoa só — fundir tudo numa tela
   mesclando os dois tipos de informação pioraria a usabilidade, por
   isso usei o mesmo padrão "seletor segmentado + tkraise()" já aprovado
   antes pelo usuário na fusão da aba Gestão (_build_gestao_unificada).
 - Nova seção "👤 Perfil do Participante", mestre-detalhe: lista de
   participantes sempre visível à esquerda (antes só em "Participantes"),
   e ao clicar num nome aparece à direita o cadastro completo, status,
   cards financeiros (esperado/pago/saldo/qtd pagamentos), observações,
   formulário de registrar pagamento e o histórico de pagamentos dessa
   pessoa — tudo que antes exigia trocar de aba e buscar de novo. Botões
   "✏ Editar Cadastro" e "🧾 Recibo" ficam visíveis ali, não só via
   duplo-clique como antes.
 - As 5 outras seções (Depósitos/Relatório/Reservas Pessoais/
   Histórico Geral/Pessoas-Unificar) tiveram só o contêiner trocado (de
   ttk.Notebook pra este seletor) — nenhuma lógica interna delas mudou.
Correções v6.33 (histórico detalhado de pagamentos sincronizado pro
admin web):
 - Pedido do usuário: na tela de Participantes do admin web, ele só via
   o valorPago TOTAL de cada participante, sem nenhum detalhe de QUANDO
   cada parcela foi paga — queria "o resumo completo... em detalhes, com
   data inclusive" ao clicar num bolão.
 - A tabela local "pagamentos" sempre teve esse detalhe (um registro por
   pagamento, com data e valor) — só nunca tinha sido sincronizado pro
   Firestore, que só recebia o agregado. _montar_lista_part_firestore()
   (usada por "Publicar no Site" e pela sincronização em lote) e o bloco
   equivalente da sincronização automática do fechamento (_on_close)
   ganharam um novo campo "historicoPagamentos": array de
   {valor, data, mesReferencia} por participante, lido direto da tabela
   "pagamentos" e ordenado cronologicamente.
 - Achado real ao implementar: "ORDER BY data_pagamento" na consulta
   SQL (data_pagamento é texto "DD/MM/AAAA") ordena pelo DIA primeiro,
   não pelo ano/mês — "10/01/2026" vinha antes de "20/12/2025" na
   ordenação, mesmo sendo depois de verdade. Corrigido remontando
   "AAAAMMDD" só pra ordenar (substr), testado com um cenário que expõe
   exatamente esse caso (dia maior numa data mais antiga).
Correções v6.32 (+Milionária adicionada ao combo de loterias):
 - Pedido do usuário: o site e o admin ganharam suporte à +Milionária
   (ver script.js/admin.js/admin.html/index.html) — o desktop não
   cadastra cartões (isso é só pelo site), mas registra bolões,
   participantes, premiações e reservas, e esses módulos têm um combo
   de loteria com texto livre. "+Milionária" entrou em LOTERIAS (845).
 - Os 3 pontos que INFEREM a loteria a partir do NOME do bolão (não da
   coluna `loteria` salva) pra decidir o que publicar no Firestore —
   _pub_montar_dados_impl, _pub_sincronizar_busca_telefone, e a
   sincronização automática do fechamento (_on_close) — ganharam um
   branch pra "milionaria"/"milionária" no nome, ANTES do fallback que
   sempre cai em "mega". Sem isso, um bolão chamado "+Milionária de
   Natal" seria publicado no site como `loteria: "mega"`, com os
   cartões nunca aparecendo na aba certa.
Correções v6.31 (lançamento de reserva: padrão vira DÉBITO/SAÍDA, não
CRÉDITO/ENTRADA):
 - Pedido do usuário: "já ocorreu antes" de lançar um débito como
   crédito num vacilo, porque os três formulários de NOVO lançamento de
   reserva (Reservas Pessoais — individual e em lote; Reserva por
   Loteria — individual) sempre abriam com CRÉDITO/ENTRADA pré-marcado.
   Um clique apressado em "Registrar" sem reparar no combo já marcava
   dinheiro entrando quando era saída — erro silencioso, nada trava um
   crédito indevido.
 - Os três passam a abrir com DÉBITO/SAÍDA marcado por padrão: Reservas
   Pessoais individual (`self._rsv_tipo`), Reservas Pessoais em lote
   (`tipo_cb` em `_abrir_popup_lote_reserva`) e Reserva por Loteria
   (`self.res_tipo`). As telas de EDIÇÃO de movimento já existente
   (`_rsv_editar_mov`, `_editar_mov_res`) não foram tocadas — essas já
   carregam o tipo real do registro, nunca tiveram um "padrão" fixo.
Correções v6.30 (fechamento do programa demorando minutos — regressão
introduzida pela própria correção da busca por telefone na v6.29):
 - A correção da v6.29 (sincronizar busca_participante também no
   fechamento automático) fazia 1 GET + 1 PATCH no Firestore pra CADA
   participante de CADA bolão publicado — TODA vez que o programa
   fechava, mesmo pra quem não tinha mudado nada desde o fechamento
   anterior. Com bolões de 40+ pessoas, isso sozinho virava minutos de
   espera, e a tela não dava nenhum sinal do que estava rolando (barra
   de progresso parada na mesma % por muito tempo).
 - Corrigido com um "fingerprint" (hash) salvo por participante no
   SQLite local (`participantes.busca_sync_hash`) do que foi mandado da
   última vez pra cada bolão — se nada mudou (nome/situação/cotas/valor
   pago), pula o GET+PATCH inteiro sem nenhuma chamada de rede. Na
   prática, depois do primeiro fechamento pós-atualização, a maioria dos
   fechamentos seguintes não vai precisar sincronizar quase ninguém.
 - Visibilidade pedida pelo usuário ("preciso ter noção do que está
   acontecendo"): cronômetro "⏱ Xs"/"XmYYs" na janela de fechamento,
   atualizado a cada segundo, visível mesmo quando a % geral fica parada
   num mesmo número. A etapa de busca por telefone (antes totalmente
   silenciosa) agora mostra progresso ao vivo no rodapé ("N/total, X
   atualizados, Y sem mudança") e um resumo com tempo gasto no log.
 - Validado com testes isolados (sem rede real): hash igual não faz
   NENHUMA chamada HTTP; participante alterado faz GET+PATCH normalmente
   e o hash é salvo depois; cronômetro formata e atualiza corretamente e
   não quebra se a janela for destruída com um tick pendente.
Correções v6.29 (causa raiz real do bug "Cadastrar+Pagar grava valor errado",
busca por telefone do site vazia, e revisão de UX com 5 agentes):
 - CAUSA RAIZ do bug reportado 3x (ex.: Fabrício Ataíde pagando R$75,00,
   sistema registrando R$25,00): _cadastrar_e_pagar() lia o campo
   "Pagamento Já Recebido" DEPOIS de chamar _cadastrar() — mas
   _cadastrar() SEMPRE limpa esse campo no final (reseta pro padrão de
   1 parcela), mesmo quando chamado internamente pelo fluxo de pagar.
   As Rodadas 68/69 corrigiram bugs REAIS de dessincronia, mas não esse.
   Corrigido lendo o valor ANTES de chamar _cadastrar().
 - Busca por telefone do site ("Meus Bolões") vinha vazia pra TODOS os
   participantes, de TODOS os bolões — confirmado consultando o
   Firestore ao vivo. Causa: a sincronização automática ao fechar o
   programa nunca chamava atualizar_busca_participante() (só o botão
   manual "Publicar no Site" fazia isso). Corrigido chamando essa
   função também no fechamento automático. Dados já publicados antes
   desta correção continuam faltando até rodar "🔄 Sincronizar Busca
   por Telefone" uma vez na aba Publicar.
 - Revisão de UX da tela "Incluir Participante" com 5 agentes em
   paralelo, focada em achar outros "furos" do mesmo tipo:
   * ADM isento (adm_paga=0) estava 100% quebrado: _cad_adm_toggle
     zera Cotas pra "0", mas _cadastrar rejeitava QUALQUER cotas<1
     incondicionalmente — cadastrar o ADM isento sempre travava.
   * ADM isento não zerava "Pagamento Já Recebido" (podia registrar
     pagamento pra alguém isento) nem se protegia de recálculos
     automáticos subsequentes (_cad_cotas_recalcular etc. reescreviam
     o zeramento em silêncio).
   * Desmarcar ADM isento não restaurava Cotas="1", travando o próximo
     cadastro normal também.
   * Checagem de limite de cotas rodava DEPOIS de criar a pessoa nova
     em "pessoas" — se o limite estourasse, ficava um registro órfão.
   * Importar membro de bolão anterior podia trazer nome/telefone
     desatualizados (usava a cópia antiga de "participantes" em vez do
     dado já corrigido em "pessoas", que a própria busca já exibia).
   * Sem validação de dígitos do telefone (quebrava a busca por
     telefone do site) e sem nenhuma trava contra dois administradores
     no mesmo bolão.
   * Pagamento maior que o Valor Esperado era gravado sem aviso —
     agora pede confirmação quando passa 5% do esperado.
   * Indicador visual de modo (1 parcela/integral/editado manualmente)
     adicionado ao lado do campo de pagamento; botões CADASTRAR e
     CADASTRAR+PAGAR mais espaçados (reduz risco de clique errado).
   Validado com 35/35 testes automatizados + testes isolados cobrindo
   ADM isento (cadastro, recálculo, desmarcar), pagamento integral
   (cenário real do Fabrício) e confirmação de segundo ADM.
Correções v6.28 (Integral ainda ficava desatualizado — faltava o campo Valor Esperado):
 - A v6.27 corrigiu a dessincronia quando o campo COTAS mudava depois
   de clicar Integral/1 Parcela, mas o usuário reportou o mesmo
   sintoma de novo: cadastrou pagando Integral R$75,00, mensagem
   final mostrou R$25,00. Causa remanescente: "Valor Total Esperado"
   é um campo LIVRE, editável direto (rótulo já dizia isso) — dá pra
   mudar esse valor sem passar pelo campo Cotas nenhuma vez, e nesse
   caminho o Pagamento Já Recebido não era avisado da mudança.
 - Corrigido: Valor Total Esperado agora também dispara o mesmo
   recálculo (só quando o modo ainda é "integral" — parcela não
   depende desse campo, só de cotas × valor da parcela).
 - Validado reproduzindo o cenário exato relatado num teste isolado:
   importa participante (1 cota, R$25), clica Integral, edita Valor
   Esperado na mão pra 75,00 — Pagamento Já Recebido acompanha e
   também vira 75,00.
Correções v6.27 (Pagamento Já Recebido ficava desatualizado ao mudar cotas):
 - Bug real reportado pelo usuário: cadastrou participante marcando
   "Integral", mas o valor registrado saiu menor que o esperado — e
   "Depósitos Pendentes"/"Últimos Pagamentos" só refletiam certo esse
   dado errado (não eram bugs à parte). Causa: mudar o campo Cotas
   DEPOIS de clicar "1 Parcela"/"Integral" recalculava o Valor
   Esperado mas não o Pagamento Já Recebido, que ficava travado no
   valor das cotas antigas.
 - Corrigido com rastreamento de modo (_cad_pago_modo: "parcela" /
   "integral" / None): mudar Cotas (FocusOut, Enter, ou botão
   "🔢 Calcular") agora recalcula o Pagamento Já Recebido também, MAS
   só se ainda estiver seguindo um modo automático — editar o campo
   manualmente (digitar direto) sai dos modos automáticos e protege
   o valor contra ser sobrescrito.
 - Validado com 3 cenários num teste isolado rodando o app de
   verdade: Integral acompanhando mudança de cotas (100→200 ao
   dobrar), 1 Parcela recalculando certo (50→75 ao mudar pra 3
   cotas), e edição manual protegida contra sobrescrita.
Correções v6.26 (busca de Pagamentos igual a Importar Membro, de vez):
 - A v6.25 tinha corrigido o roubo de foco mas deixado "clique na
   setinha" como jeito de ver a lista — usuário pediu explicitamente
   o MESMO comportamento de "Importar Membro de Bolão Anterior":
   lista sempre visível embaixo do campo, filtrando a cada tecla,
   sem precisar clicar em nada.
 - Combobox de participante em Pagamentos trocada por Entry + Treeview
   (mesmo padrão de _imp_buscar) — Treeview não disputa foco com o
   Entry, então não tem o problema que a combobox tinha. Clicar num
   nome da lista seleciona. _pag_info/_registrar_pag/_emitir_recibo
   passam a usar self._pag_pid_atual em vez de parsear o texto da
   combobox. Seleção atual é preservada ao atualizar a lista em
   segundo plano (troca de aba), só é limpa de propósito depois de
   uma ação que muda o estado geral (_refresh_all).
 - Testado de ponta a ponta rodando o app de verdade numa pasta
   isolada com dados reais: digitar "carlos" mostra 2 resultados,
   "carlos ro" filtra pra 1, selecionar carrega os cards e sugere o
   valor certo — sem crash na inicialização nem em nenhum passo.
Correções v6.25 (2 bugs reportados: busca em Pagamentos e valor no Cadastrar+Pagar):
 - Busca de participante na aba Pagamentos só aceitava 1 letra: o
   código forçava a lista suspensa a abrir a cada tecla digitada
   (event_generate("<Down>")), e isso ROUBA O FOCO do teclado pra
   dentro do popup interno da combobox — confirmado ao vivo com um
   teste isolado (root.focus_get() virava o widget "popdown" depois
   do Down). As teclas seguintes iam pro popup, que não aceita
   texto, e pareciam simplesmente não fazer nada. Corrigido só
   atualizando a lista de opções sem forçar abertura.
 - "Cadastrar + Pagar" sempre registrava exatamente 1 parcela fixa
   no código, sem jeito de mudar ANTES de cadastrar — quem já tinha
   recebido o pagamento integral (ou qualquer outro valor) do
   participante tinha que cadastrar sem pagar e corrigir depois na
   aba Pagamentos, com risco real de esquecer. Novo campo
   "Pagamento Já Recebido (R$)" no popup de Incluir Participante,
   editável, com atalhos "1 Parcela" (já corrige de brinde um bug
   relacionado: não multiplicava pelas cotas do participante) e
   "Integral" (usa o Valor Total Esperado inteiro). Recalculado
   automaticamente ao abrir o popup, depois de importar membro de
   outro bolão, e depois de cada "CADASTRAR" (fluxo de cadastrar
   vários participantes seguidos).
Correções v6.24 (slots vazios nos Cards Visuais):
 - A correção da v6.23 foi no lugar errado — o usuário se referia à
   tela "🖼 Cards Visuais" (grid de 1 card por participante), não ao
   card "Cotas Ocupadas". Corrigido de verdade: depois dos cards de
   gente, o grid agora completa com cards "➕ VAGO" cinza pra cada
   cota ainda não vendida (max_cotas - cotas_ocupadas), no mesmo
   layout de 10 colunas. Legenda ganhou a cor "Vago".
Correções v6.23 (mostra vagas livres, não só a fração de cotas):
 - Pedido do usuário: os cards que mostram "quantos já estão no bolão"
   (fração ocupadas/total) não deixavam claro quantas vagas ainda
   sobram sem fazer conta de cabeça. Card "Cotas Ocupadas" (Início >
   Bolão Selecionado) ganhou uma segunda linha com "N vaga(s) livre(s)"
   (ou "✅ Lotado"), destacada em laranja quando restam 20% ou menos das
   cotas. Resumo de texto da aba Relatório (Financeiro) ganhou o mesmo
   dado ("Vagas: 🟢 N" / "✅ Lotado").
Correções v6.22 (novo ícone):
 - Ícone trocado: bola de loteria dourada com disco branco (como bola
   numerada) e um "E" itálico estilizado no meio, mais 3 bolinhas nas
   cores das modalidades da Caixa (verde Mega-Sena, roxo Lotofácil,
   azul Quina) sobre a placa navy do app. Sem dado. Mesmo app_icon.ico.
Correções v6.21 (sincronização retroativa — corrige unificações feitas ANTES da v6.20):
 - A correção da v6.20 só evita a cópia de telefone ficar desatualizada
   em unificações NOVAS — quem já tinha unificado "Carlos Sena" antes
   (Rodada 59) continuava com resíduo, porque _calcular_grupos_
   duplicados não encontra mais nada pra reprocessar (pessoas já só
   tem 1 registro). Nova _sincronizar_telefones_participantes() roda
   SEMPRE que "🧹 Unificar Duplicados" é aberto (mesmo sem duplicata
   nova pra achar) e corrige qualquer resíduo de uma vez — idempotente,
   nunca apaga telefone, só copia quando a pessoa tem um.
 - Novo teste reproduzindo exatamente o cenário retroativo (pessoas já
   unificada, participantes ainda com cópia velha) — 35/35 passando.
Correções v6.20 (unificação de duplicados: corrige a causa raiz de verdade):
 - Bug real relatado pelo usuário DEPOIS de já ter unificado com
   sucesso: "Carlos Sena" continuava aparecendo 2x em "Importar Membro
   de Bolão Anterior". Causa: essa tela lê nome/telefone direto da
   CÓPIA denormalizada em participantes.telefone (uma cópia por linha,
   uma linha por bolão que a pessoa participa) — a unificação da
   Rodada 59 só corrigia a cópia das linhas REAPONTADAS (dos
   duplicados), nunca a cópia das linhas que já apontavam pro
   PRINCIPAL antes da unificação (bolões mais antigos). Uma pessoa com
   participação em 2+ bolões, unificada com sucesso na tabela pessoas,
   continuava "duplicada" em qualquer tela que lê telefone direto de
   participantes.
 - Duas correções, uma em cada ponta:
   1. _unificar_duplicados agora também atualiza TODAS as linhas de
      participantes do principal (não só as reapontadas) com o
      telefone final — fecha a causa raiz, evita a mesma cópia velha
      vazar em qualquer tela futura que leia telefone de participantes
      direto (inclusive a publicação pro site, Rodada 60).
   2. _imp_buscar ("Importar Membro de Bolão Anterior") passa a
      deduplicar por pessoa_id (o vínculo real, já corrigido pela
      unificação) em vez de nome+telefone da própria linha — e mostra
      nome/telefone de "pessoas" (fonte atual) quando o vínculo existe,
      não a cópia por linha. Blindado contra a MESMA classe de bug
      mesmo que uma cópia desatualizada volte a aparecer em algum lugar.
 - Novo teste de regressão reproduzindo o cenário exato do relatado
   (principal com participação antiga sem telefone + duplicado com
   telefone real) — test/test_bolao_pro_v3.py, 34/34 passando.
Correções v6.19 (mitiga exposição do Firestore SEM plano pago — busca_participante):
 - Correção definitiva (de graça) da exposição pública da coleção
   "participantes" (achada na Rodada 56) — usuário recusou o plano
   Blaze (Storage e Cloud Functions exigem ele), pediu solução
   diferente e sem custo. Solução: get()/list() são permissões
   SEPARADAS no Firestore — dá pra permitir buscar 1 documento pelo ID
   e travar "listar a coleção inteira" ao mesmo tempo. Nova coleção
   busca_participante/{telefone} — 1 doc por PESSOA, chave = telefone
   só dígitos, com a lista de bolões que ela participa. get() sempre
   liberado (a pessoa busca o próprio telefone), list() travado de vez
   (ninguém baixa todo mundo de uma vez, nem pelo console do navegador).
 - Novas funções módulo-level: atualizar_busca_participante() (upsert
   por telefone, remove/substitui a entrada do mesmo bolão antes de
   adicionar a nova) + _firestore_valor_para_python()/_python_para_
   valor() (codec REST do Firestore, testado com round-trip).
 - _montar_lista_part_firestore() extraída de _pub_montar_dados_impl
   (mesma lógica, sem duplicar) — reaproveitada tanto na publicação
   normal quanto no novo botão "🔄 Sincronizar Busca por Telefone"
   (aba Publicar), que roda o upsert pra TODOS os bolões já publicados
   de uma vez — o backfill pros dados que existiam antes dessa mudança.
   Roda sozinho a cada publicação normal daqui pra frente.
 - firestore.rules: participantes vira get() público + list() só admin
   (admin.js só chama list() autenticado, confirmado); nova coleção
   busca_participante com get() público + list() travado.
 - admin.js: config_boloes/ativos ganhou um campo "metadados" (título/
   loteria/valor por cota de cada bolão público, sem dado pessoal) —
   permite consulta.html listar "bolões abertos pra participar" sem
   ler a coleção participantes.
 - consulta.js/consulta.html: reescritos pra ler busca_participante +
   config_boloes/ativos em vez de baixar participantes inteira.
Correções v6.18 (remove Importar Extrato de novo + corrige unificação de duplicados de verdade):
 - Importar Extrato (da v6.17) removida a pedido do usuário — sem
   motivo além de não querer o módulo. Reverte pdfplumber do
   SistemaBoloes.spec (hiddenimports/excludes voltam vazios).
 - Unificar Duplicados corrigido de verdade: agrupar só por telefone
   deixava passar o caso mais comum — participante com telefone e o
   MESMO participante sem telefone nenhum (registro antigo, ou
   importado antes do telefone virar campo confiável) nunca eram
   comparados, e continuavam duplicados pra sempre mesmo depois de
   "unificar". Achado ao vivo pelo usuário: "Carlos Sena" aparecia 2x
   ao selecionar, um com telefone um sem.
   Nova função _calcular_grupos_duplicados() (testada, 7 casos em
   test/test_bolao_pro_v3.py): agrupa por telefone OU por nome
   normalizado quando pelo menos um dos dois não tem telefone
   (union-find, cobre cadeia transitiva A-nome-B-telefone-C). Por
   segurança, só entra na unificação em massa quem tem no máximo 1
   telefone real distinto no grupo — mesmo nome com 2+ telefones reais
   diferentes vira um aviso separado na tela (pode ser gente diferente,
   não mexe sozinho). Popup agora mostra as duas listas.
Correções v6.17 (Importar Extrato reconstruído — 5ª das "5 sugestões"):
 - Aba "📥 Importar Extrato" de volta, refeita do zero com um PDF real
   do Nubank calibrando cada passo (a causa raiz do fracasso anterior:
   a extração de texto corrido quebrava com acentuação, e o pdfplumber
   nunca esteve de fato empacotado em nenhum .exe publicado).
 - Extração agora é POSITION-AWARE (coordenadas x/y de cada palavra na
   página, mesma técnica já usada no import de cartões), não texto
   corrido — funciona mesmo com o bug de encoding de fonte do PDF do
   Nubank (letra acentuada vira "�" no extract_text(), mas nomes em
   CAIXA ALTA e valores continuam legíveis, e a posição na página não
   depende da acentuação). Funções novas em nível de módulo:
   _extrair_creditos_pix_extrato() e _extrato_match_participante()
   (casamento só quando há UM candidato certo — ambíguo ou zero vira
   "sem correspondência" pra revisão manual, nunca adivinha).
 - Tela nova: escolhe o PDF, analisa (roda em thread, não trava a UI),
   mostra cada crédito Pix encontrado com o participante sugerido
   (verde = pronto, laranja = sem participante, cinza = já importado
   antes — checa duplicata por participante+valor+data). Duplo-clique
   troca o participante manualmente. Nada é lançado sem estar
   selecionado na lista e confirmado no botão "Importar Selecionados".
 - Mês de referência do pagamento importado vem da DATA DO PIX no
   extrato, não da data de hoje (extrato antigo = pagamentos de meses
   passados). Log de auditoria registra o total importado por PDF.
 - SistemaBoloes.spec: pdfplumber + dependências em hiddenimports
   (garante que desta vez é empacotado de verdade). Achado no processo:
   o analisador do PyInstaller incluía numpy/pandas/scipy/pyarrow por
   causa de um caminho de código do pdfplumber que nunca é chamado
   aqui (extract_table, não usado — só extract_words) — inflava o .exe
   de ~32MB pra >115MB à toa. Confirmado com um teste bloqueando esses
   imports deliberadamente que extract_words() funciona sem eles, e
   excluídos do build — .exe final fica em ~36MB.
Correções v6.16 (3 das "5 sugestões pra levantar o nível": backup na nuvem, testes, log de auditoria):
 - Backup fora da máquina: enviar_backup_para_nuvem()/listar_backups_
   nuvem()/_limpar_backups_nuvem() sobem o .db pro Firebase Storage
   (mesmo login/projeto já usado em todo o resto do sistema). Roda
   sozinho ao fechar o app (nova "Etapa 3/3" na janela de sincronização,
   não bloqueia o fechamento se falhar) e sob demanda na aba
   Backup/Restore ("☁ Enviar Backup Agora" + lista dos já enviados).
   Retenção de 10 mais recentes, igual ao backup local. Novo
   storage.rules (backups/ só pro admin) — aguardando deploy.
 - Testes automatizados: test/test_bolao_pro_v3.py (unittest, sem
   dependência nova — mesma filosofia do node:test já usado no lado
   web), 27 testes cobrindo to_float/fmt_brl, _n_cotas_participante,
   _status_part (fixa o contrato do bug da Rodada 44), critério de
   crédito/débito da reserva, ordenação cronológica de data-texto, e a
   lógica de unificação de duplicados/importação idempotente —
   formaliza simulações que antes eram só ad-hoc e descartadas a cada
   rodada.
 - Log de auditoria: nova tabela log_auditoria + self._log(), chamado
   nas 8 ações destrutivas do sistema (remover participante, excluir
   premiação/movimento de caixa/movimento de reserva/lançamento,
   excluir pagamento, unificar duplicados, excluir BOLÃO inteiro — a
   mais destrutiva de todas). Nova aba "📜 Log de Alterações" (Sistema)
   pra consultar, com busca.
 - Segurança do Firestore (sugestão 3, investigada a fundo): concluído
   que uma mitigação via regras não é segura de fazer sem testar ao
   vivo contra o modelo de dados atual (participantes é 1 doc POR
   BOLÃO com array de pessoas dentro — Firestore não filtra array por
   campo no servidor, o cliente precisa baixar tudo). firestore.rules
   ganhou uma análise bem mais completa (comentário, sem mudar
   comportamento) com o plano concreto da correção real (Cloud
   Function callable, filtra por telefone no servidor).
 - Importar Extrato (sugestão 5): pausado — depende de um PDF real do
   usuário pra calibrar, combinado antes de começar.
Correções v6.15 (ícone minimalista):
 - Ícone da Rodada 54 (arte colorida do site reaproveitada) reportado
   como não ficou bom. Substituído por um ícone minimalista próprio,
   desenhado do zero com Pillow: quadrado arredondado navy (mesma cor
   do cabeçalho do app, #1a2a3a) com um dado branco levemente
   inclinado, pips em dourado (#f39c12, a mesma cor usada pra
   "premiação" no resto do sistema) — cores 100% da própria paleta do
   app, não do site. Testado em miniatura (32px/16px) pra garantir que
   continua legível no tamanho da barra de tarefas. Mesmo arquivo
   app_icon.ico (nome não mudou — spec e _resource_path já apontavam
   pra ele, só o conteúdo foi substituído).
Correções v6.14 (ícone próprio do app + tela de Pagamentos reformulada):
 - Ícone próprio (mesma arte do PWA/site, "BOLÕES ALEATÓRIOS") — antes
   o Windows usava o ícone padrão do Tk (uma pena), reportado como
   ruim. app_icon.ico gerado a partir do icon.png já existente do site,
   empacotado junto do .exe (SistemaBoloes.spec) e aplicado na janela
   via root.iconbitmap() — com _resource_path() pra achar o arquivo
   tanto rodando o .py direto quanto no .exe onefile (sys._MEIPASS).
 - Tela "💳 Pagamentos" (Financeiro) reformulada — reportada como "UX
   péssima": campo de participante virou busca ao vivo (Combobox
   editável + filtro por tecla, mesmo padrão já usado em
   Participantes/Histórico) em vez de lista suspensa simples; mensagem
   de estado vazio orienta o que fazer antes de escolher alguém; campo
   Valor agora sugere a parcela × cotas do participante (sem passar do
   saldo restante) em vez de nascer sempre em branco; formulário
   compactado numa linha com Enter avançando de campo em campo até
   registrar; botão "Atualizar lista" virou ícone compacto.
Correções v6.13 (Gestão virou tela única + card de premiação corrigido):
 - Bug real corrigido: o card "GANHO NESTE ANO" do Dashboard mostrava o
   ganho do ORGANIZADOR (taxa_adm, aba Lançamentos), mas o pedido
   original (Rodada 51) era a premiação que o BOLÃO ganhou jogando
   (tabela premiacoes, mesma fonte da aba Premiações) — conflitei os
   dois conceitos. Renomeado pra "🏆 PREMIAÇÃO ANO", agora somando
   premiacoes.valor_premio do ano corrente. Card ficou clicável — abre
   o detalhe por loteria (_mostrar_premiacao_ano_detalhe), já que o
   card só tem espaço pro total.
 - "Caixa por Loteria", "Premiações" e "Lançamentos" (3 sub-abas de um
   notebook interno em Gestão) viraram uma tela só
   (_build_gestao_unificada) — pedido explícito do usuário. Resumo
   geral (3 cards: Premiação do ano, Saldo Caixa por todas as loterias,
   Saldo do Organizador) fica sempre visível no topo, e um seletor
   segmentado (3 botões) troca qual seção aparece embaixo via
   tkraise() — mesma técnica "notebook sem abas" já usada em Início >
   Visão Geral/Bolão Selecionado. _build_prem/_build_res/_build_lanc
   não mudaram nada por dentro, só o contêiner ao redor.
Correções v6.12 (remove a aba "Importar Extrato"):
 - Excluída a pedido do usuário, depois de confirmado que nunca
   funcionou de fato — pdfplumber (a biblioteca que lê o PDF) nunca
   esteve empacotado em nenhum .exe já publicado, então a tela sempre
   caía em "Biblioteca ausente" desde o primeiro build. Removidos:
   _imp_escolher_pdf, _imp_analisar, _imp_carregar_tabela,
   _imp_toggle_sel, _imp_sel_para_edicao, _imp_aplicar_vinculo,
   _imp_add_manual, _imp_importar_pagamentos, _imp_gerar_whatsapp,
   _flb_conferencia, _imp_limpar, _build_importar, e a aba
   "📥 Importar Extrato" do notebook Financeiro. Cadastro manual de
   pagamento já cobre a necessidade; se precisar de novo no futuro, a
   ideia é reconstruir com extração position-aware (mesma técnica já
   usada no import de cartões em PDF), não texto plano.
   ⚠ Não confundir com _imp_buscar/_imp_importar (busca de "Importar
   Membro de Bolão Anterior", dentro do cadastro de participante) —
   função completamente diferente, mesmo prefixo por coincidência,
   preservada intacta.
Correções v6.11 (unificar participantes duplicados + reorganização Dashboard/Gestão):
 - Bug real corrigido: telefone era salvo sem normalizar — a mesma
   pessoa com telefone digitado em formatos diferentes ("(61) 99999-9999"
   vs "61999999999") em bolões diferentes virava um registro NOVO em
   "pessoas" a cada formatação diferente (o UNIQUE em pessoas.telefone
   não pega — são strings diferentes), fragmentando a mesma pessoa em
   vários registros. É a causa raiz de "participante aparece 2-3 vezes"
   ao buscar/importar de outro bolão. Telefone agora é normalizado (só
   dígitos) em todo lugar que grava/compara: _cadastrar, editar
   participante (que também passou a propagar nome/telefone/pix pro
   registro em "pessoas" ligado, evitando os dois ficarem dessincronizados),
   e a chave de deduplicação da busca "Importar Membro de Bolão Anterior".
 - Nova ferramenta "🧹 Unificar Duplicados" (aba Participantes) — agrupa
   pessoas pelo telefone normalizado, mostra os grupos encontrados e
   junta com um clique (reaponta os participantes pro registro mais
   antigo do grupo, apaga os duplicados). Não mexe em pagamento nem
   histórico — só no cadastro. Testado à parte com SQLite em memória.
 - "Reativar Encerrado" passou a aparecer também na Visão Geral (topo do
   Dashboard) — antes só existia dentro do detalhe de "Bolão
   Selecionado", só que um bolão encerrado não aparece nos seletores
   normais pra chegar até lá, deixando o botão praticamente inalcançável.
 - "Histórico de Lançamentos" (taxa_adm — ganhos/saques do organizador)
   saiu do Dashboard e virou aba própria "📋 Lançamentos" dentro de
   Gestão, junto de Premiações e Caixa por Loteria (mesmo tipo de tela).
   Dashboard ganhou um KPI "GANHO NESTE ANO" no lugar, pra ver o resumo
   sem precisar abrir a lista completa.
Correções v6.10 (Caixa por Loteria: edição de movimento + Premiações: editar o bolão):
 - Aba "💼 Caixa por Loteria" (dentro de Gestão, ao lado de Premiações —
   nome parecido, achado real de confusão) só tinha exclusão — lançou um
   movimento errado, só dava pra excluir e recadastrar do zero. Nova
   _editar_mov_res (popup, mesmo padrão já usado em Reservas Pessoais e
   Premiações) permite corrigir loteria, tipo, valor, data e descrição
   de um movimento já registrado. Botão "✏ Editar Movimento" e
   duplo-clique na lista abrem o popup.
 - Editar Premiação (v6.9) não deixava trocar o Bolão — ficava fixo no
   que estava ativo no momento do cadastro, sem jeito de corrigir se o
   bolão errado tivesse sido selecionado ao registrar. Novo campo Bolão
   (combobox com todos os bolões, inclusive encerrados) no topo do
   popup de edição.
Correções v6.9 (tela de Premiações: reformulada, edição, ordem cronológica correta):
 - Bug real corrigido: registros ordenados por "data_sorteio DESC" mas
   esse campo é texto "DD/MM/AAAA" — ordenar a string direto não dá
   ordem cronológica real (dia vem primeiro no texto; "05/01/2026"
   ficava lexicograficamente ANTES de "20/12/2025", mesmo sendo mais
   recente). Reconvertido pra "AAAAMMDD" antes de ordenar.
 - Agora dá pra EDITAR uma premiação já registrada ("✏ Editar
   Selecionada" ou duplo-clique) — antes só dava pra excluir e
   recadastrar do zero.
 - Campo Concurso virou entry_numerico() — só aceita dígitos, mesmo
   padrão já usado nas Reservas depois de um achado real de campo livre
   salvando lixo.
 - Removida a "🧮 Calculadora de Rateio" da tela (fora do escopo dela).
 - Resumo por loteria perdeu a coluna "Último Concurso" — desnecessária,
   a "Última Data" já mostra o que interessa.
 - Nova coluna "Bolão" no histórico — antes não dava pra saber, só
   olhando a lista, pra qual bolão cada premiação foi registrada (mesmo
   sendo obrigatório escolher um bolão ativo pra registrar). Label
   "📌 Registrando para o bolão ativo: X" no formulário, pelo mesmo
   motivo.
 - Botões padronizados (mesma largura/família de cores já usada em
   Reservas: dourado pra registrar, laranja pra editar, vermelho pra
   excluir) — antes cada botão tinha um tamanho diferente.
Correções v6.8 (verificação de reservas do site não trava mais nem exige reabrir o app):
 - "429 Too Many Requests" ao abrir o app: a busca por reservas
   pendentes do site rodava na thread da UI, com só 3 tentativas rápidas
   (1s/2s) antes de desistir — pouco tempo pra uma rajada de rate-limit
   do Firestore passar. Achado real: usuário relatou 5 aberturas
   seguidas do app batendo nesse erro. Agora a busca roda em background
   (thread separada), com até 5 tentativas e espera crescente (2s, 5s,
   10s, 20s — ~37s de fôlego total) sem travar a janela.
 - Se ainda assim falhar, apareceu um link "🔄 Tentar novamente" na
   barra de status — antes o único jeito de tentar de novo era fechar e
   reabrir o sistema inteiro.
 - Gravações no SQLite (não pode rodar fora da thread principal)
   continuam acontecendo na thread principal — só a espera pela resposta
   do Firestore foi pra background.
Correções v6.7 (evolução do cadastro de participantes: menos cliques, sem tela cortada):
 - Corrigido erro real: o campo "Valor Total Esperado" começava fixo em
   "0,00" e só era recalculado quando o campo Cotas perdia o foco ou
   dava Enter. Quem preenchia Nome+Telefone só com o mouse (sem passar
   pelo campo Cotas) cadastrava valor_esperado=0 sem perceber — e o
   sistema mostra R$0 esperado como "quitado" em toda tela. Agora o
   valor já vem calculado (1 cota) assim que o popup abre.
 - Busca de "Importar Membro de Bolão Anterior" virou ao vivo (filtra a
   cada tecla, mesmo padrão já usado na lista de participantes) — sem
   precisar clicar em "Buscar" nem apertar Enter. Botão "🔍 Buscar"
   removido por virar redundante.
 - Enter avança pro próximo campo (Nome→Telefone→PIX→Cotas→Valor) em
   vez de exigir clicar com o mouse em cada um. Foco inicial no campo
   de busca de importação ao abrir o popup (é o caminho mais usado).
 - Janela deixou de ter altura fixa em 800px (não cabia inteira em
   notebooks comuns, cortando o rodapé/botões) — agora calcula a altura
   a partir da tela e abre centralizada.
 - Mensagem de confirmação de cadastro deixou de ser messagebox (exigia
   clicar OK) e virou um aviso dentro do próprio popup — o formulário
   fica aberto de propósito pra cadastrar vários participantes seguidos
   (ver Rodada 43), e um OK obrigatório a cada um ia contra isso.
Correções v6.6 (auditoria matemática: reserva, depósitos pendentes, cotas):
 - "Situação" contraditória entre telas: Relatório, relatório-texto,
   exportação Excel e "Cards Visuais" comparavam quanto a pessoa pagou
   contra a parcela SEM multiplicar pelas cotas dela (só o Dashboard já
   fazia certo) — quem tinha 2+ cotas podia aparecer "Em Dia"/"Quitado"
   numa tela e "Pendente" em outra, com o mesmo dado. Lista de
   "Confirmados" do relatório de WhatsApp tinha o mesmo problema. Criado
   um único helper (_n_cotas_participante) usado em todo lugar agora.
 - "✏ Editar Selecionado" (Reservas Pessoais) deixava mudar tipo ou
   valor de um lançamento já salvo sem checar se o saldo da pessoa
   ficava negativo — diferente do cadastro normal e do lote, que já
   avisavam. Agora avisa igual, projetando o saldo antes de salvar.
 - Import de depósitos/saques pendentes do site podia duplicar um
   lançamento: o INSERT local já ficava salvo (com commit) antes da
   exclusão do item na fila do Firestore — se essa exclusão falhasse
   (rede caiu, app fechou no meio), o mesmo item era importado de novo
   na próxima abertura. Novo campo origem_doc_id guarda de qual
   documento da fila veio cada lançamento; antes de inserir, checa se
   aquele doc_id já foi aplicado.
 - 5 critérios ligeiramente diferentes (alguns com comparação exata só
   "CRÉDITO"/"DÉBITO", outros aceitando variantes antigas como
   "ENTRADA"/"DEPOSITO", um deles com "SAIDA" que os outros não tinham)
   decidiam separadamente o que conta como crédito/débito no saldo de
   reserva. Unificados em TIPOS_CREDITO_RESERVA/TIPOS_DEBITO_RESERVA,
   usados em todo lugar que soma saldo de reserva.
Correções v6.5 (cadastro de participante: solução profissional):
 - Botão "➕ Novo Participante" renomeado para "➕ Incluir Participante"
   (o nome antigo escondia que o botão também importa membro de bolão
   anterior, não só cadastra do zero).
 - Popup de inclusão: seção "Importar Membro de Bolão Anterior" passou a
   vir ANTES de "Cadastrar Novo Participante" (é o caminho mais usado).
   Janela alargada (720x800) e ganhou rolagem por mouse (faltava). Campo
   de busca e botões da importação encolhidos pra não cortar mais o
   texto do botão. Campo Observações reduzido (não precisa de 3 linhas).
 - "Cadastrar + Pagar" agora cadastra E registra o pagamento (usando o
   valor da parcela do bolão) num fluxo único — sem a mensagem
   intermediária de "Participante Cadastrado" seguida de um segundo
   popup pra confirmar o pagamento. Só uma mensagem final, combinando
   os dois resultados. O antigo popup separado de pagamento
   (_cad_pag_abrir) foi removido por ficar sem uso.
Correções v6.4.2 (editar lançamento de reserva + erro de senha claro):
 - Aba "Reservas Pessoais" ganhou "✏ Editar Selecionado" — corrige um
   lançamento já salvo (tipo/valor/data/loteria/concurso/descrição)
   direto na tela, sem precisar excluir e recadastrar. O campo Concurso
   já mostra só os dígitos ao abrir, mesmo se o registro antigo tinha
   lixo salvo (ex.: "3057-942,25" vira "3057942" pra editar — corrija
   pra "3057" e salve).
 - Login do Firebase com senha errada mostrava o erro cru do Firebase
   (JSON, código HTTP) na caixinha. Agora reconhece o código de erro
   (INVALID_LOGIN_CREDENTIALS etc.) e mostra "Senha incorreta." — e
   outros casos comuns (conta desativada, muitas tentativas) também
   viram mensagem em português.
Correções v6.4.1 (campo Concurso das Reservas só aceita número):
 - Campo "Concurso" (registro individual e lançamento em lote de
   Reservas Pessoais) virou entry_numerico() — só aceita dígitos, tecla
   por tecla. Achado real: um lançamento salvou "3057-942,25" no
   concurso (erro de digitação/colagem) sem nada barrar. Não conserta
   registros já salvos assim — só evita que aconteça de novo.
Correções v6.4 (Reservas: retry no "too many requests" + lançamento em lote):
 - Verificação de reservas pendentes do site na abertura do app tentava
   só 1 vez; um "429 Too Many Requests" do Firestore (limite de quota,
   não é o app pedindo demais) já mostrava erro na hora. Agora tenta
   de novo (até 2x, com espera curta) antes de desistir.
 - Nova aba "Reservas Pessoais": botão "📦 Lançamento em Lote" —
   registra Tipo/Valor/Data (e Loteria/Concurso/Descrição se DÉBITO)
   pra VÁRIAS pessoas de uma vez, igual já existia no site (admin.js,
   "📦 LANÇAMENTO EM LOTE"). Lista de pessoas com busca por nome,
   "marcar visíveis"/"desmarcar todos", e validação de saldo (pra
   débito) resumida numa única confirmação pro lote inteiro.
 - Removida uma chamada morta (sincronizar_reserva) que nunca
   funcionou — a função não existia neste arquivo, então todo
   lançamento de reserva sempre lançava um erro silencioso. A
   sincronização com o site continua sendo o botão "📤 Sincronizar
   Reservas com Site" (reenvia o saldo atual de todo mundo).
Correções v6.3 (Situação dos Participantes funde com Pendências deste Bolão):
 - As duas tabelas que mostravam a mesma coisa por participante (pago/
   saldo/status) em "Bolão Selecionado" — "Situação dos Participantes"
   (coluna estreita, com busca) e "Pendências deste Bolão" (largura
   toda, embaixo) — viraram uma só. "Situação dos Participantes" ganhou
   a coluna Cotas e o resumo de rodapé (N pendente(s) | M em dia/
   quitado(s) | Parcelas esperadas) que só existiam em Pendências.
 - Corrigido de quebra: o status desta tabela não multiplicava a
   parcela por n_cotas (só "Pendências" fazia isso certo) — um
   participante com 2+ cotas podia aparecer "🟦 Em Dia" antes da hora.
   Agora o status distingue Quitado/Em Dia/Pendente (antes só Quitado/
   Pendente).
 - Botões "Encerrar Bolão"/"Reativar Encerrado" (que ficavam no
   cabeçalho da seção removida) foram para o cabeçalho do topo da tela
   (ao lado do botão de atualizar).
Correções v6.2 (Participantes consolidado — 4 abas viram 2):
 - "➕ Novo Participante" e "✏ Editar Participante" (2 das 4 sub-abas
   de Participantes) viraram popups abertos a partir da lista "👥
   Participantes", mesmo padrão já usado em Início/Financeiro: uma
   lista só, com botão "+ Novo" e duplo-clique pra editar, em vez de
   abas fixas pro mesmo assunto.
 - A lista de Participantes ganhou busca por nome (filtro ao digitar,
   sem nova consulta ao banco) e duplo-clique abre a edição já com o
   participante selecionado.
Correções v6.1 (ajuste de feedback do usuário sobre o v6.0):
 - "📊 Ganhos por Loteria" e "➕ Registrar Lançamento" saíram de um bloco
   solto acima das tabelas (sem relação clara com o resto da tela) e
   foram pro card "Histórico de Lançamentos" — são ações/consultas
   sobre o mesmo assunto desse card (ganhos/saques do organizador),
   não da tela toda.
Correções v6.0 (Início vira layout mestre-detalhe — proposta do Fable):
 - "Início" não usa mais Notebook interno (2 sub-abas). Virou um
   PanedWindow: lista de bolões numa coluna fixa à ESQUERDA (sempre
   visível, nunca "some" atrás de uma troca de aba) + conteúdo à
   direita trocando com tkraise() entre "Visão Geral" e "Bolão
   Selecionado" — sem trocar de aba. O item "📊 Visão Geral" fica
   fixado no topo da lista, acima dos bolões.
 - O antigo cabeçalho "Selecione um bolão" (dentro da aba Bolão
   Selecionado) foi removido — a seleção agora só existe na coluna
   esquerda (_build_inicio_lista), evitando o "qual dos dois vale?"
   entre ela e o combo do cabeçalho.
 - Duplo clique agora funciona em "Situação dos Participantes" também
   (antes só em "Pendências deste Bolão") — mesmo popup rápido de
   pagamento (_abrir_popup_registrar_pagamento, extraído/generalizado
   de código antes duplicado). Funciona pra pendente ou quitado.
 - Novo campo de busca por nome em "Situação dos Participantes".
 - Corrigido: o popup de pagamento por duplo-clique não respeitava o
   aviso de "participante isento" que o formulário principal já tinha
   — centralizado em _confirmar_pagamento_isento(), usado pelos dois.
Correções v5.5 (Fase 2 da revisão multiagente — Financeiro 7→6 abas):
 - "🔍 Visualizar / Recibo" fundida em "💳 Pagamentos" (era "Registrar"):
   mesmo participante, mesmos dados — a aba de Registrar já tinha cards
   com tudo que "Dados do Participante" mostrava em texto, só faltava
   o histórico de pagamentos e o botão de recibo. Elimina de vez o
   StringVar `_pag_part_sync`, que só existia pra sincronizar as duas
   abas e fingir que eram uma coisa só.
 - Removido código morto confirmado por grep: `_editar_part`/
   `_form_part`/`_remover_part` — um segundo formulário de editar/
   remover participante, sem nenhum botão que o chamasse em lugar
   nenhum do sistema (editar/remover já é coberto pela aba
   Participantes).
Correções v5.4 ("Pendências por Bolão" virou seção de "Bolão Selecionado"):
 - A aba "📅 Pendências por Bolão" (com uma sub-aba por bolão — uma
   segunda forma de escolher bolão, diferente dos cartões) deixou de
   existir separada. Virou uma seção dentro de "🎯 Bolão Selecionado",
   já filtrada pro bolão escolhido nos cartões — só uma forma de navegar
   por bolão em "Início" agora.
 - Os botões "Encerrar Bolão" e "Reativar Bolão" continuam existindo,
   só que "Encerrar" agora opera direto no bolão selecionado (antes
   dependia de qual sub-aba estava visível) e "Reativar" abre uma
   janelinha com a lista de encerrados (antes ficava fixa ocupando
   espaço na aba o tempo todo).
 - Duplo clique numa linha PENDENTE continua registrando pagamento
   direto, sem trocar de tela.
Correções v5.3 (auto-atualização + janela de lançamento maior):
 - Janela "Registrar Lançamento" (Dashboard) aumentada de 380x420 para
   440x600 — abria pequena demais, com campos apertados.
 - CORRIGIDO: nenhuma tela recarregava os dados automaticamente ao ser
   aberta. Registrar um pagamento numa aba e abrir "Depósitos" logo
   depois mostrava dados velhos até clicar em "Atualizar" na mão. Agora
   TODA troca de aba (grupo principal ou sub-aba, em qualquer parte do
   sistema) recarrega os dados na hora — dashboard, depósitos, histórico,
   relatório, reservas, premiações, listas de participantes, combos etc.
   Isso NÃO limpa formulários nem seleções em andamento (ex.: participante
   já escolhido em Registrar Pagamento) — só atualiza os números.
Correções v5.2 (vazios na tela "Visão Geral"):
 - CORRIGIDO: a área de rolagem do canvas era calculada só uma vez, na
   montagem da tela — se a janela fosse redimensionada/maximizada depois,
   ela ficava desatualizada e o conteúdo desalinhava, deixando uma faixa
   vazia acima do título. Agora recalcula sempre que o conteúdo muda de
   tamanho.
 - CORRIGIDO: como a aba "Visão Geral" ficou mais curta (o resumo do
   bolão selecionado virou aba própria na v5.1), sobrava uma faixa de
   canvas em branco embaixo das tabelas em janelas maiores. Agora as
   tabelas (Depósitos Pendentes/Atrasados/Últimos Pagamentos/Histórico)
   esticam pra preencher o espaço sobrando em vez de deixá-lo vazio.
Correções v5.1 (Bolão Selecionado virou aba própria):
 - "Início" agora tem 3 sub-abas: Visão Geral | Bolão Selecionado |
   Pendências por Bolão. Antes o resumo+detalhe do bolão escolhido vinha
   logo abaixo da Visão Geral, na mesma aba com rolagem — ficava uma
   rolagem longa e incômoda. Cada bloco agora tem sua própria aba, mais
   curta e sem precisar rolar tanto.
 - Cartões de seleção de bolão ganharam um badge de status (✅ em dia /
   ⚠ N atrasado(s)) calculado a partir da mesma contagem usada em
   "Participantes Atrasados" — dá pra ver o status de cada bolão sem
   precisar clicar nele.
 - KPIs "Participantes Atrasados" e "Pendente Depósito" (Visão Geral)
   ganharam um prefixo ✅/⚠ pra sinalizar de cara se está tudo em dia.
Correções v5.0 (reestruturação de "Início > Visão Geral"):
 - CORRIGIDO: coluna "Devidas" em Participantes Atrasados mostrava um
   número cumulativo (parcelas esperadas desde o início do bolão), não
   quanto realmente falta — alguém que pagou 7 de 8 parcelas esperadas
   aparecia com "Devidas: 8", parecendo que faltavam 8 e não 1. Virou
   "Faltam", mostrando a diferença real (consistente com a coluna Saldo,
   que já estava certa).
 - Tela reordenada: Visão Geral (todos os bolões) primeiro, com o que é
   essencial no dia a dia — Bolões Ativos, Arrecadado Geral, Pendente de
   Depósito Geral, Participantes Atrasados, e os totais do organizador.
   Novo bloco "Últimos Pagamentos (Geral)".
 - "Ganhos por Loteria" e "Registrar Lançamento" viraram botões que
   abrem janelas próprias — não competem mais por espaço na tela
   principal com informação essencial.
 - Novo seletor de bolão: cartões clicáveis (um por bolão ativo) no
   lugar de depender só do combo pequeno do cabeçalho.
 - Abaixo do seletor: resumo do bolão escolhido primeiro, detalhe depois
   (mesmo conteúdo de antes, só reordenado).
Correções v4.3 (revisão de UX em "Início > Visão Geral"):
 - Árvores "Situação dos Participantes"/"Últimos Pagamentos" reduzidas
   de 20 pra 10 linhas — herdaram altura de tela cheia de quando o
   Dashboard era uma aba sozinha, e agora empurravam a metade
   "Administração" pra bem longe do topo
 - Bloco "Financeiro" simplificado: removidos "Arrecadado", "Depositado"
   e "A Receber" — já apareciam nos KPIs do topo, duplicados
 - Divisória entre "este bolão" e "todos os bolões" virou uma faixa
   colorida de largura total com legenda, no lugar de uma linha de 3px
 - Cores dos KPIs da Administração trocadas — 4 das 5 repetiam cores já
   usadas nos KPIs do Dashboard acima com significados diferentes
 - Formulário "Registrar Lançamento" movido pra logo após os KPIs da
   Administração, antes das tabelas de leitura (era a única ação da
   tela inteira e ficava espremida no meio do scroll)
Correções v4.2:
 - CORRIGIDO: rolagem do mouse não funcionava na tela "Início > Visão
   Geral" — o evento só disparava com o cursor sobre a área vazia do
   canvas, quase impossível na prática já que a tela é preenchida por
   widgets. Agora liga/desliga a rolagem conforme o mouse entra/sai da
   área (cobre estar em cima de qualquer widget filho também)
Correções v4.1:
 - REMOVIDO: aba "✏ Editar" (Financeiro) — redundante com "📋
   Histórico" (busca por nome + duplo-clique já cobria tudo). Histórico
   ganhou um botão "🗑 Excluir Selecionado" pra fechar a única diferença
   real que havia (excluir um pagamento).
 - REMOVIDO: sub-aba "🔄 Sincronizar Participantes" (Site/Publicar) —
   código morto, nada escreve na fila que ela lia desde que o site
   mudou de fluxo. A limpeza de "Pagamentos Órfãos" (que ficava dentro
   dela) continua existindo, agora como botão em "📋 Histórico".
 - MELHORADO: aba "💼 Reserva / Caixa" renomeada pra "💼 Caixa por
   Loteria" — tinha nome parecido demais com "💰 Reservas Pessoais"
   apesar de serem conceitos diferentes (fundo do organizador vs.
   saldo de cada pessoa)
Correções v4.0:
 - MELHORADO: "Início" tinha 3 níveis de abas (Início > Administração >
   Visão Geral/Pendências), exigindo 2 cliques pra chegar em qualquer
   uma. Agora tem só 2 abas diretas: "🏠 Visão Geral" (Dashboard do
   bolão selecionado + resumo da Administração, uma tela só com
   rolagem) e "📅 Pendências por Bolão" (separada, como já era)
Correções v3.9:
 - CORRIGIDO (grave): "Total Esperado" no Dashboard somava o valor
   esperado de TODOS os participantes cadastrados, inclusive o ADM
   isento (que não paga) — o campo só é zerado automaticamente se o ADM
   for cadastrado DEPOIS do bolão já estar marcado como isento; se virou
   isento depois, o valor antigo ficava salvo e inflava o total. Ex.:
   bolão com 47 participantes onde o ADM não paga mostrava o total como
   se fossem 47 pagantes, não 46.
 - CORRIGIDO (grave): mesmo problema no Relatório — a linha do ADM
   isento somava o valor esperado dele tanto no "esperado" quanto no
   "arrecadado", inflando os dois totais igualmente.
 - NOVO: aviso ao tentar registrar um pagamento pro ADM isento (não
   bloqueia, mas confirma — esse tipo de lançamento aparecia escondido
   no "Total Recebido" da aba Depósitos mesmo o ADM não pagando)
 - MELHORADO: bloco "Ganhos por Loteria" (aba Administração) ficou
   menor — só tinha 3-4 loterias mas ocupava o mesmo tanto de espaço
   que o Histórico
Correções v3.8:
 - NOVO: barra de status discreta no rodapé, mostrando o que o sistema
   está fazendo ao abrir (conectando, verificando reservas do site...)
 - CORRIGIDO: quando TODOS os itens da fila de reservas do site davam
   erro ao importar, o app não avisava nada (só um print() invisível no
   .exe empacotado) — agora sempre mostra o que aconteceu, com o erro
   de cada item, tanto na barra de status quanto num aviso
Correções v3.7:
 - NOVO: sincronização de reservas passa a ser nos dois sentidos. Antes só
   ia desktop→site; agora dá pra registrar um depósito/saque de reserva no
   admin do site (inclusive pra gente nova) e, na próxima vez que o app
   desktop abrir, ele importa esses lançamentos pro banco local sozinho e
   avisa quantos importou.
Correções v3.6 (revisão de qualidade multiagente):
 - CORRIGIDO: editar um pagamento com valor inválido zerava o valor
   silenciosamente, sem avisar (2 pontos corrigidos)
 - CORRIGIDO: auto-atualização do Dashboard/Administração ao trocar de
   aba estava morta (um bind() sobrescrevia o outro, e a condição que
   sobrou nunca era verdadeira)
 - CORRIGIDO: registrar pagamento não atualizava o Dashboard na hora
 - CORRIGIDO: detecção "é o administrador?" divergia entre o Relatório
   (só checava a flag) e Dashboard/Cards/publicação (checava flag OU
   nome) — Relatório agora usa o mesmo critério
 - CORRIGIDO: publicação manual de bolão não tinha a trava de "sem
   valor de cota" que a sincronização automática já tinha
 - CORRIGIDO: excluir um bolão não limpava saques_emergenciais/taxa_adm
   (ficava lixo órfão no banco)
 - LIMPEZA: removidas funções mortas, chaves duplicadas no mapeamento
   de ID do Firebase, e uma reimplementação de fmt_brl()
Correções v3.5:
 - MELHORADO: a senha do Firebase agora é pedida logo na abertura do
   sistema, não mais no meio do fechamento — ao fechar, a sincronização
   já roda direto, sem popup de senha no caminho
Correções v3.4:
 - MELHORADO: Enter no campo "Buscar membro" já dispara a busca
 - MELHORADO: duplo-clique num resultado da busca já importa (sem precisar
   clicar em "Importar Selecionado" depois)
 - MELHORADO: popup de registrar pagamento aceita Enter pra confirmar
   (os campos já vêm preenchidos com o padrão) e o aviso final virou
   inline em vez de um popup bloqueante
Correções v3.3:
 - MELHORADO: importar membro de bolão anterior já recalcula o valor
   esperado (cotas x valor da cota), em vez de deixar "0,00" pra ajustar
   na mão
 - MELHORADO: confirmação de importação agora é um aviso na tela em vez
   de um popup bloqueante
Correções v3.2:
 - CORRIGIDO: fechar o app podia sumir com erros de sincronização sem avisar
   (agora exige fechamento manual quando algo falha)
 - CORRIGIDO: bolão excluído no site podia ser recriado no próximo fechamento
   do app (agora reflete a exclusão localmente em vez de recriar)
 - CORRIGIDO: remover bolão do site não usava o ID fixo salvo (falhava depois
   de renomear o bolão)
 - CORRIGIDO: envio ao Firebase sobrescrevia o documento inteiro em vez de
   atualizar só os campos enviados (updateMask)
Correções v3.1:
 - CORRIGIDO: combos de participantes não carregavam ao iniciar
 - NOVO: aba Administração com KPIs, ganhos por loteria e histórico
 - Versionamento interno do banco de dados
"""

import tkinter as tk
from tkinter import ttk, messagebox, filedialog
import sqlite3
import os, shutil, sys
from datetime import datetime, date, timedelta
import math
import re

# ─────────────────────────────────────────────
DB_FILE    = "boloes.db"
BACKUP_DIR = "backups"

def _resource_path(nome_arquivo):
    """Acha um arquivo empacotado junto do app (ex.: ícone), funcionando
    tanto rodando como script .py quanto como .exe do PyInstaller —
    onefile extrai os arquivos de 'datas' pra uma pasta temporária
    (sys._MEIPASS) em vez de deixar ao lado do .exe."""
    base = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))
    return os.path.join(base, nome_arquivo)

CORES = {
    "header_bg":    "#1a2a3a",
    "header_fg":    "#ffffff",
    "btn_verde":    "#27ae60",
    "btn_azul":     "#2196F3",
    "btn_laranja":  "#e67e22",
    "btn_vermelho": "#e74c3c",
    "btn_roxo":     "#8e44ad",
    "btn_cinza":    "#7f8c8d",
    "btn_teal":     "#16a085",
    "btn_dourado":  "#f39c12",
    "bg_frame":     "#f0f2f5",
    "bg_section":   "#ffffff",
    "fg_label":     "#2c3e50",
    "fg_title":     "#1a2a3a",
}

MESES    = ["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"]
LOTERIAS = ["Mega-Sena","Lotofácil","Quina","+Milionária","Lotomania","Loteca","Timemania",
            "Dia de Sorte","Super Sete","Dupla Sena","Federal","Outros"]

# O site (admin web) guarda a loteria de cada bolão com a chave interna
# minúscula (campo "loteria" em participantes/{doc}, ver
# enviar_bolao_para_site) — o desktop usa os nomes completos acima em
# tudo (LOTERIAS, coluna boloes.loteria, premiacoes.loteria etc.). Usado
# só na importação de premiações da fila do site (ver
# _concluir_import_premiacoes), pra gravar a premiação com o mesmo nome
# de loteria que o resto do desktop já usa.
LOTERIA_WEB_PARA_DESKTOP = {
    "mega": "Mega-Sena", "lotofacil": "Lotofácil",
    "quina": "Quina", "maismilionaria": "+Milionária",
    "lotomania": "Lotomania", "diadesorte": "Dia de Sorte",
    "duplasena": "Dupla Sena",
}


def _eh_dupla_sena(bd):
    """Bolão de Dupla Sena: pelo nome ou pela loteria escolhida no cadastro."""
    nome = (bd.get("nome") or "").lower()
    return ("dupla sena" in nome or "dupla-sena" in nome or "duplasena" in nome
            or (bd.get("loteria") or "").strip().lower() == "dupla sena")


def _eh_dia_de_sorte(bd):
    """Bolão de Dia de Sorte: pelo nome ou pela loteria escolhida no cadastro."""
    nome = (bd.get("nome") or "").lower()
    return ("dia de sorte" in nome or "dia da sorte" in nome
            or (bd.get("loteria") or "").strip().lower() == "dia de sorte")

# ─────────────────────────────────────────────
def to_float(s):
    """
    Converte string para float, tratando formato brasileiro (vírgula decimal)
    e formato internacional (ponto decimal).
    Regras:
      "1.234,56" → 1234.56  (ponto = milhar, vírgula = decimal)
      "1,234.56" → 1234.56  (vírgula = milhar, ponto = decimal)
      "33,00"    → 33.0     (vírgula decimal, sem milhar)
      "33.00"    → 33.0     (ponto decimal, sem milhar)
      "33.0"     → 33.0     (ponto decimal — NÃO remove o ponto!)
      "1234"     → 1234.0
    """
    try:
        s = str(s).strip().replace(" ", "").replace("R$", "")
        if not s: return 0.0
        # Caso 1: tem vírgula E ponto → brasileiro: ponto=milhar, vírgula=decimal
        if "," in s and "." in s:
            ultimo_virgula = s.rfind(",")
            ultimo_ponto   = s.rfind(".")
            if ultimo_virgula > ultimo_ponto:
                # "1.234,56" → remove pontos, troca vírgula por ponto
                return float(s.replace(".", "").replace(",", "."))
            else:
                # "1,234.56" → remove vírgulas
                return float(s.replace(",", ""))
        # Caso 2: só vírgula → decimal brasileiro "33,00" ou "1.234" sem decimal
        elif "," in s:
            return float(s.replace(",", "."))
        # Caso 3: só ponto → pode ser decimal "33.0" ou milhar "1.234"
        elif "." in s:
            partes = s.split(".")
            # Se a parte após o ponto tem 1 ou 2 dígitos → é decimal
            if len(partes) == 2 and len(partes[1]) <= 2:
                return float(s)
            # Se tem mais de 3 dígitos após o ponto → milhar (ex: "1.234")
            else:
                return float(s.replace(".", ""))
        # Caso 4: número inteiro puro
        else:
            return float(s)
    except:
        return 0.0

def fmt_brl(v):
    try:
        return f"R$ {float(v):,.2f}".replace(",","X").replace(".",",").replace("X",".")
    except:
        return "R$ 0,00"

def fmt_hora_web(iso_str):
    """Converte o timestamp UTC ISO 8601 que o site grava (campo "criadoEm",
    ex.: "2026-01-02T14:32:10.123Z") pra "HH:MM" em horário de Brasília
    (UTC-3, sem horário de verão). Retorna "" se vier vazio/inválido — o
    chamador decide o que mostrar nesse caso (pedido do usuário: "se não
    tiver a informação do horário não tem problema, pode seguir sem")."""
    if not iso_str:
        return ""
    try:
        s = iso_str.replace("Z", "+00:00")
        dt_utc = datetime.fromisoformat(s)
        dt_local = dt_utc - timedelta(hours=3)
        return dt_local.strftime("%H:%M")
    except Exception:
        return ""

def btn(parent, text, color, cmd, width=22, **kw):
    b = tk.Button(parent, text=text, bg=color, fg="white",
                  font=("Arial",9,"bold"), relief="flat",
                  activebackground=color, cursor="hand2",
                  padx=10, pady=6, command=cmd, width=width, **kw)
    return b

def btn_secundario(parent, text, fg, cmd, width=10, **kw):
    """Botão "texto" (sem bloco de cor sólida) — usado ao lado de um
    `btn()` primário pra dar hierarquia visual: 1 ação em destaque sólido
    por tela, as outras só com a cor do texto sinalizando o tipo (azul
    neutro, vermelho pra destrutivo, cinza pra utilitário), no padrão de
    botões secundários do HIG da Apple."""
    return tk.Button(parent, text=text, bg=CORES["bg_frame"], fg=fg,
                      font=("Arial",9,"bold"), relief="flat", bd=0,
                      activebackground="#e5e5ea", activeforeground=fg,
                      cursor="hand2", padx=8, pady=6, width=width, command=cmd, **kw)

def section(parent, title="", pady=8):
    return tk.LabelFrame(parent, text=f"  {title}  " if title else "",
                         bg=CORES["bg_section"], fg=CORES["fg_title"],
                         font=("Arial",10,"bold"), bd=1, relief="groove",
                         padx=12, pady=pady)

def entry(parent, width=40, **kw):
    return tk.Entry(parent, width=width, relief="solid", bd=1,
                    font=("Arial",9), **kw)

def entry_numerico(parent, width=40, **kw):
    """Como entry(), mas só aceita dígitos — usado em campos tipo
    Concurso, onde qualquer coisa fora número é sempre erro de digitação
    (ex.: colar/digitar errado virando "3057-942,25" em vez de "3057")."""
    w = entry(parent, width=width, **kw)
    vcmd = (parent.register(lambda p: p == "" or p.isdigit()), "%P")
    w.configure(validate="key", validatecommand=vcmd)
    return w

def make_tree(parent, cols, height=15):
    style = ttk.Style()
    style.theme_use("clam")
    style.configure("T.Treeview", background="white", foreground="#2c3e50",
                    rowheight=24, fieldbackground="white", font=("Arial",9))
    style.configure("T.Treeview.Heading", background="#1a2a3a",
                    foreground="white", font=("Arial",9,"bold"))
    style.map("T.Treeview", background=[("selected","#2196F3")])
    frame = tk.Frame(parent, bg=CORES["bg_section"])
    tree  = ttk.Treeview(frame, columns=list(cols.keys()),
                         show="headings", height=height, style="T.Treeview")
    for col, w in cols.items():
        tree.heading(col, text=col)
        tree.column(col, width=w, anchor="center")
    vsb = ttk.Scrollbar(frame, orient="vertical", command=tree.yview)
    tree.configure(yscrollcommand=vsb.set)
    tree.pack(side="left", fill="both", expand=True)
    vsb.pack(side="right", fill="y")
    return frame, tree

# ─────────────────────────────────────────────
#  BANCO DE DADOS
# ─────────────────────────────────────────────
class Database:
    def __init__(self):
        self.conn = sqlite3.connect(DB_FILE)
        self.conn.row_factory = sqlite3.Row
        self._create_tables()

    def _create_tables(self):
        c = self.conn.cursor()
        c.executescript("""
        CREATE TABLE IF NOT EXISTS boloes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            nome TEXT NOT NULL,
            loteria TEXT DEFAULT 'Mega-Sena',
            data_inicio TEXT,
            num_participantes INTEGER DEFAULT 0,
            valor_total REAL DEFAULT 0,
            valor_parcela REAL DEFAULT 0,
            descricao TEXT,
            status TEXT DEFAULT 'ATIVO',
            adm_nome TEXT DEFAULT '',
            adm_paga INTEGER DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS pessoas (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            nome TEXT NOT NULL,
            telefone TEXT UNIQUE,
            chave_pix TEXT,
            observacoes TEXT
        );
        CREATE TABLE IF NOT EXISTS participantes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            bolao_id INTEGER,
            pessoa_id INTEGER,
            nome TEXT NOT NULL,
            telefone TEXT,
            chave_pix TEXT,
            valor_esperado REAL DEFAULT 0,
            observacoes TEXT,
            ativo INTEGER DEFAULT 1,
            is_adm INTEGER DEFAULT 0,
            FOREIGN KEY(bolao_id) REFERENCES boloes(id),
            FOREIGN KEY(pessoa_id) REFERENCES pessoas(id)
        );
        CREATE TABLE IF NOT EXISTS pagamentos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            participante_id INTEGER,
            bolao_id INTEGER,
            mes_referencia TEXT,
            valor REAL DEFAULT 0,
            data_pagamento TEXT,
            depositado INTEGER DEFAULT 0,
            data_deposito TEXT,
            observacoes TEXT,
            FOREIGN KEY(participante_id) REFERENCES participantes(id),
            FOREIGN KEY(bolao_id) REFERENCES boloes(id)
        );
        CREATE TABLE IF NOT EXISTS premiacoes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            bolao_id INTEGER,
            loteria TEXT DEFAULT 'Mega-Sena',
            concurso TEXT,
            data_sorteio TEXT,
            valor_premio REAL DEFAULT 0,
            descricao TEXT,
            data_registro TEXT,
            FOREIGN KEY(bolao_id) REFERENCES boloes(id)
        );
        CREATE TABLE IF NOT EXISTS reserva_caixa (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            bolao_id INTEGER,
            loteria TEXT,
            tipo TEXT,
            valor REAL DEFAULT 0,
            descricao TEXT,
            data_movimento TEXT,
            FOREIGN KEY(bolao_id) REFERENCES boloes(id)
        );
        CREATE TABLE IF NOT EXISTS reservas_pessoas (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            nome TEXT NOT NULL,
            telefone TEXT,
            chave_pix TEXT,
            observacoes TEXT,
            ativo INTEGER DEFAULT 1
        );
        CREATE TABLE IF NOT EXISTS reservas_movimentos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            pessoa_id INTEGER NOT NULL,
            tipo TEXT NOT NULL,
            valor REAL NOT NULL,
            data_mov TEXT,
            loteria TEXT,
            concurso TEXT,
            descricao TEXT,
            origem_doc_id TEXT,
            FOREIGN KEY(pessoa_id) REFERENCES reservas_pessoas(id)
        );
        CREATE TABLE IF NOT EXISTS reservas_fila_decisoes (
            origem_doc_id TEXT PRIMARY KEY,
            decisao TEXT NOT NULL,
            decidido_em TEXT
        );
        CREATE TABLE IF NOT EXISTS saques_emergenciais (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            bolao_id INTEGER,
            valor REAL DEFAULT 0,
            data_saque TEXT,
            motivo TEXT,
            reposto INTEGER DEFAULT 0,
            data_reposicao TEXT,
            obs TEXT,
            FOREIGN KEY(bolao_id) REFERENCES boloes(id)
        );
        CREATE TABLE IF NOT EXISTS taxa_adm (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            bolao_id INTEGER,
            loteria TEXT,
            concurso TEXT,
            valor_ganho REAL DEFAULT 0,
            valor_sacado REAL DEFAULT 0,
            descricao TEXT,
            data_registro TEXT,
            tipo TEXT DEFAULT 'GANHO',
            FOREIGN KEY(bolao_id) REFERENCES boloes(id)
        );
        CREATE TABLE IF NOT EXISTS cessoes_cota (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            bolao_id INTEGER NOT NULL,
            de_participante_id INTEGER NOT NULL,
            para_participante_id INTEGER NOT NULL,
            cotas_cedidas REAL NOT NULL,
            parcela_inicial INTEGER NOT NULL,
            parcelas_total INTEGER NOT NULL,
            valor_parcela REAL NOT NULL,
            valor REAL NOT NULL,
            data_cessao TEXT NOT NULL,
            observacoes TEXT,
            criado_em TEXT,
            desfeita INTEGER DEFAULT 0,
            desfeita_em TEXT
        );
        CREATE TABLE IF NOT EXISTS log_auditoria (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            data_hora TEXT,
            acao TEXT,
            detalhes TEXT
        );
        """)
        # migrações seguras
        migs = [
            "ALTER TABLE boloes ADD COLUMN loteria TEXT DEFAULT 'Mega-Sena'",
            "ALTER TABLE boloes ADD COLUMN adm_nome TEXT DEFAULT ''",
            "ALTER TABLE boloes ADD COLUMN adm_paga INTEGER DEFAULT 0",
            "ALTER TABLE participantes ADD COLUMN is_adm INTEGER DEFAULT 0",
            "ALTER TABLE premiacoes ADD COLUMN loteria TEXT DEFAULT 'Mega-Sena'",
            "ALTER TABLE participantes ADD COLUMN pessoa_id INTEGER",
            "ALTER TABLE boloes ADD COLUMN encerrado INTEGER DEFAULT 0",
            # ID fixo do documento no Firebase: gerado uma unica vez na
            # primeira publicacao e reaproveitado sempre depois, mesmo que
            # o nome do bolao mude. Sem isso, renomear um bolao publicado
            # criava um documento novo no Firebase em vez de atualizar o
            # existente (o antigo ficava orfao, com todo o historico).
            "ALTER TABLE boloes ADD COLUMN firebase_doc_id TEXT",
            # ID do documento Firestore de origem (fila reservas_movimentos_
            # pendentes) que gerou este lançamento, quando importado do
            # site. Evita duplicar o lançamento se o app conseguir inserir
            # localmente mas falhar ao excluir da fila (rede caiu bem nessa
            # hora) — na próxima importação, o mesmo doc_id é reconhecido
            # como já aplicado em vez de virar uma segunda linha.
            "ALTER TABLE reservas_movimentos ADD COLUMN origem_doc_id TEXT",
            # "Fingerprint" do que foi mandado por último pra
            # busca_participante (ver atualizar_busca_participante) — sem
            # isso, toda sincronização (inclusive a automática ao fechar
            # o programa) fazia 1 GET + 1 PATCH no Firestore pra CADA
            # participante de CADA bolão publicado, mesmo pra quem não
            # mudou nada desde a última vez — com bolões de 40+ pessoas,
            # isso sozinho respondia por minutos de espera ao fechar.
            "ALTER TABLE participantes ADD COLUMN busca_sync_hash TEXT",
            # Horário (ISO 8601, UTC) em que o lançamento foi registrado no
            # site admin (campo "criadoEm" da fila reservas_movimentos_
            # pendentes) — pedido do usuário: ver quem registrou o quê e
            # quando, não só os totais, ao abrir o desktop (ver resumo em
            # _concluir_import_pendentes). Fica vazio pra lançamentos sem
            # essa informação (ex.: registrados direto no desktop).
            "ALTER TABLE reservas_movimentos ADD COLUMN registrado_em TEXT",
            # Mesma ideia de reservas_movimentos.origem_doc_id, agora pra
            # premiações registradas pelo admin no site (fila
            # premiacoes_pendentes) — evita duplicar a premiação se o
            # INSERT local funcionar mas o apagar da fila falhar logo
            # depois. Ver _concluir_import_premiacoes.
            "ALTER TABLE premiacoes ADD COLUMN origem_doc_id TEXT",
            # Reservas — sincronização ao vivo (Rodada 118): SQLite local
            # vira um ESPELHO do Firestore (nunca mais o lugar que uma
            # gravação do usuário muda direto), reconciliado por inteiro
            # a cada vez que o contador meta/reservas_version mudar.
            # firebase_doc_id é a chave de ligação com o documento real.
            "ALTER TABLE reservas_pessoas ADD COLUMN firebase_doc_id TEXT",
            "ALTER TABLE reservas_movimentos ADD COLUMN firebase_doc_id TEXT",
            # Reconciliação incremental (07/11, solução definitiva contra
            # estouro de cota do Firestore): guarda o último `dataAtualizacao`
            # remoto conhecido de cada pessoa, pra o laço de sincronização
            # só reler o ledger de quem de fato mudou, não de todo mundo a
            # cada evento. Ver _rsv_buscar_estado_atual/_rsv_reconciliar.
            "ALTER TABLE reservas_pessoas ADD COLUMN firebase_ts_ledger_completo TEXT",
            # v8.0: id do item da fila lancamentos_pendentes que gerou a
            # inscrição/pagamento; o índice único abaixo impede importar
            # o mesmo lançamento do site duas vezes.
            "ALTER TABLE participantes ADD COLUMN origem_doc_id TEXT",
            "ALTER TABLE pagamentos ADD COLUMN origem_doc_id TEXT",
            # v8.1: impressão digital do último documento publicado ao
            # fechar; igual = nada mudou, não publica de novo.
            "ALTER TABLE boloes ADD COLUMN publicado_hash TEXT",
            # v8.5: 1 = já gravou qualificaAlertaSaldoBaixo no Firebase
            # (ver _rsv_qualificar_alertas_pendentes).
            "ALTER TABLE reservas_pessoas ADD COLUMN alerta_qualifica_ok INTEGER DEFAULT 0",
            # v9.2: prêmio -> Caixa por Loteria. As premiações que já
            # existiam ficam 'antigo' (não perguntam nada); as novas
            # entram 'pendente' e o programa pergunta ao abrir.
            # 'lancado' = já entrou na Caixa; 'ignorado' = não entra.
            "ALTER TABLE premiacoes ADD COLUMN caixa_status TEXT DEFAULT 'antigo'",
            # v9.2: movimento da Caixa criado a partir de uma premiação.
            "ALTER TABLE reserva_caixa ADD COLUMN premiacao_id INTEGER",
        ]
        for m in migs:
            try: c.execute(m)
            except: pass
        for idx in ("CREATE UNIQUE INDEX IF NOT EXISTS ux_participantes_origem "
                    "ON participantes(origem_doc_id) WHERE origem_doc_id IS NOT NULL",
                    "CREATE UNIQUE INDEX IF NOT EXISTS ux_pagamentos_origem "
                    "ON pagamentos(origem_doc_id) WHERE origem_doc_id IS NOT NULL"):
            try: c.execute(idx)
            except Exception as ex: print("Falha ao criar índice de origem:", ex)
        # A sincronização pode trazer um lançamento enquanto o lote ainda
        # grava: o índice único impede contar o mesmo lançamento duas vezes.
        try:
            c.execute(
                "DELETE FROM reservas_movimentos WHERE firebase_doc_id IS NOT NULL AND id NOT IN "
                "(SELECT MIN(id) FROM reservas_movimentos WHERE firebase_doc_id IS NOT NULL "
                "GROUP BY firebase_doc_id)")
            c.execute(
                "CREATE UNIQUE INDEX IF NOT EXISTS ux_reservas_mov_firebase "
                "ON reservas_movimentos(firebase_doc_id) WHERE firebase_doc_id IS NOT NULL")
        except Exception as ex:
            print("Falha ao remover duplicados de reservas_movimentos:", ex)
        # reservas_fila_decisoes só existia pra sustentar o modelo de
        # fila antigo (idempotência de importação) — sem objeto nenhum
        # sob o modelo novo (o próprio movId gerado no Firestore já é a
        # chave de idempotência). DROP seguro mesmo que a tabela já não
        # exista (IF EXISTS).
        try: c.execute("DROP TABLE IF EXISTS reservas_fila_decisoes")
        except: pass
        self.conn.commit()
        # Migração: popular tabela pessoas a partir de participantes existentes
        self._migrar_pessoas(c)
        self.conn.commit()

    def _migrar_pessoas(self, c):
        """Cria registros em 'pessoas' para participantes que ainda não têm pessoa_id."""
        # Busca participantes sem pessoa_id e com telefone
        rows = c.execute(
            "SELECT id, nome, telefone, chave_pix FROM participantes "
            "WHERE pessoa_id IS NULL AND telefone IS NOT NULL AND telefone != ''").fetchall()
        for row in rows:
            tel = str(row[1] if len(row) > 1 else row["telefone"] if hasattr(row,"keys") else row[2]).strip()
            # Tenta pelo índice (sqlite3.Row)
            try:
                pid_part = row[0]; nome = row[1]; tel = row[2]; pix = row[3]
            except: continue
            if not tel: continue
            # Verifica se já existe pessoa com esse telefone
            ex = c.execute("SELECT id FROM pessoas WHERE telefone=?", (tel,)).fetchone()
            if ex:
                pessoa_id = ex[0]
            else:
                c.execute("INSERT INTO pessoas (nome,telefone,chave_pix) VALUES (?,?,?)",
                          (nome, tel, pix))
                pessoa_id = c.lastrowid
            c.execute("UPDATE participantes SET pessoa_id=? WHERE id=?",
                      (pessoa_id, pid_part))

    def execute(self, sql, params=()):
        c = self.conn.cursor()
        c.execute(sql, params)
        self.conn.commit()
        return c

    def fetchall(self, sql, params=()):
        c = self.conn.cursor()
        c.execute(sql, params)
        return c.fetchall()

    def fetchone(self, sql, params=()):
        c = self.conn.cursor()
        c.execute(sql, params)
        return c.fetchone()

    def close(self):
        self.conn.close()

# ─────────────────────────────────────────────
class BackupManager:
    def __init__(self):
        os.makedirs(BACKUP_DIR, exist_ok=True)

    def fazer_backup(self, auto=False):
        prefix = "auto" if auto else "manual"
        ts   = datetime.now().strftime("%Y%m%d_%H%M%S")
        dest = os.path.join(BACKUP_DIR, f"{prefix}_backup_{ts}.db")
        shutil.copy2(DB_FILE, dest)
        if auto: self._limpar_autos()
        return dest

    def _limpar_autos(self, manter=10):
        autos = sorted(f for f in os.listdir(BACKUP_DIR) if f.startswith("auto_"))
        while len(autos) > manter:
            os.remove(os.path.join(BACKUP_DIR, autos.pop(0)))

    def listar(self):
        if not os.path.exists(BACKUP_DIR): return []
        out = []
        for f in sorted(os.listdir(BACKUP_DIR), reverse=True):
            if not f.endswith(".db"): continue
            p    = os.path.join(BACKUP_DIR, f)
            size = os.path.getsize(p)/1024
            mt   = datetime.fromtimestamp(os.path.getmtime(p)).strftime("%d/%m/%Y %H:%M:%S")
            tipo = "Manual" if f.startswith("manual") else "Automático"
            out.append({"nome":f,"path":p,"tamanho":f"{size:.2f} KB","data":mt,"tipo":tipo})
        return out

    def restaurar(self, path):
        shutil.copy2(path, DB_FILE)

# ═══════════════════════════════════════════════════════════════
#  FIREBASE — Publicar bolão no site
# ═══════════════════════════════════════════════════════════════
FIREBASE_BASE = (
    "https://firestore.googleapis.com/v1/projects/mega-sena-sistema"
    "/databases/(default)/documents/participantes"
)
FIREBASE_RESERVAS = (
    "https://firestore.googleapis.com/v1/projects/mega-sena-sistema"
    "/databases/(default)/documents/reservas_participantes"
)

def _firestore_patch_url(doc_url, campos, exigir_existente=False):
    """Monta a URL de PATCH do Firestore com updateMask (escreve só os
    campos listados, em vez de sobrescrever o documento inteiro) e,
    opcionalmente, a precondição de que o documento já precisa existir.

    exigir_existente=True faz o Firestore recusar a escrita (em vez de
    criar um documento novo) quando o doc já foi excluído do outro lado
    — usado para bolões que têm firebase_doc_id salvo (já publicados
    antes), pra não "ressuscitar" um bolão que o admin apagou no site.
    """
    import urllib.parse as _up
    params = [("updateMask.fieldPaths", c) for c in campos]
    if exigir_existente:
        params.append(("currentDocument.exists", "true"))
    return doc_url + "?" + _up.urlencode(params)

# ─────────────────────────────────────────────
#  FIREBASE — Autenticação
#  As regras do Firestore passaram a exigir login para escrever
#  (cartoes, participantes, reservas_participantes etc.). Sem isso,
#  toda escrita cai em "HTTP 403: Forbidden".
#  A senha NÃO fica salva em lugar nenhum: o programa pergunta numa
#  caixinha na primeira sincronização de cada sessão e guarda só na
#  memória enquanto o programa estiver aberto.
# ─────────────────────────────────────────────
FIREBASE_API_KEY     = "AIzaSyC5qrS22TILW6GYcg-HAgQa44J-QEgNG3Q"
FIREBASE_ADMIN_EMAIL = "eltonluisoc@gmail.com"
_firebase_token_cache = {"id_token": None, "expira_em": 0, "senha": None}

def _firebase_pedir_senha():
    """Abre uma caixinha pedindo a senha do admin (mascarada com *).
    As sincronizações rodam em threads separadas (pra não travar a
    tela), e o Tkinter só pode mostrar janelas a partir da thread
    principal — por isso, se for chamada de outra thread, agenda a
    caixinha na thread principal via root.after() e espera a resposta."""
    import tkinter as _tk
    from tkinter import simpledialog as _sd
    import threading

    root = _tk._default_root
    if root is None:
        # Fallback raro: nenhuma janela Tk ainda existe
        root = _tk.Tk()
        root.withdraw()

    def _mostrar():
        return _sd.askstring(
            "Login Firebase",
            "Digite a senha do admin (" + FIREBASE_ADMIN_EMAIL + ") para sincronizar:",
            show="*", parent=root
        )

    if threading.current_thread() is threading.main_thread():
        return _mostrar()

    resultado = {}
    evento = threading.Event()

    def _mostrar_e_avisar():
        try:
            resultado["senha"] = _mostrar()
        finally:
            evento.set()

    root.after(0, _mostrar_e_avisar)
    evento.wait()
    return resultado.get("senha")

def _firebase_login():
    """Faz login no Firebase Auth e devolve o ID token, reaproveitando
    enquanto for válido (o token dura 1h). Pede a senha por caixinha na
    primeira vez; se a senha estiver errada, pede de novo na próxima
    tentativa."""
    import time, json, urllib.request, urllib.error
    agora = time.time()
    if _firebase_token_cache["id_token"] and agora < _firebase_token_cache["expira_em"]:
        return _firebase_token_cache["id_token"]

    senha = _firebase_token_cache.get("senha")
    if not senha:
        senha = _firebase_pedir_senha()
        if not senha:
            raise RuntimeError("Login cancelado: senha não informada.")
        _firebase_token_cache["senha"] = senha

    url = ("https://identitytoolkit.googleapis.com/v1/accounts:"
           "signInWithPassword?key=" + FIREBASE_API_KEY)
    corpo = json.dumps({
        "email": FIREBASE_ADMIN_EMAIL,
        "password": senha,
        "returnSecureToken": True,
    }).encode("utf-8")
    req = urllib.request.Request(url, data=corpo, method="POST",
          headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            dados = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        _firebase_token_cache["senha"] = None  # senha errada — pede de novo na próxima
        corpo_erro = e.read().decode("utf-8") if e.fp else ""
        # O Identity Toolkit devolve um código de erro específico no JSON
        # (ex.: INVALID_LOGIN_CREDENTIALS) — antes isso ia cru pro
        # messagebox ("Falha no login do Firebase: HTTP 400 — {...json...}"),
        # em vez de dizer claramente "senha errada".
        codigo_erro = ""
        try:
            codigo_erro = json.loads(corpo_erro).get("error", {}).get("message", "")
        except Exception:
            pass
        mensagens_amigaveis = {
            "INVALID_LOGIN_CREDENTIALS": "Senha incorreta.",
            "INVALID_PASSWORD": "Senha incorreta.",
            "EMAIL_NOT_FOUND": "E-mail do admin não encontrado no Firebase.",
            "USER_DISABLED": "Essa conta foi desativada no Firebase.",
            "TOO_MANY_ATTEMPTS_TRY_LATER": "Muitas tentativas com senha errada — "
                "aguarde um pouco antes de tentar de novo.",
        }
        msg = mensagens_amigaveis.get(codigo_erro)
        if not msg:
            msg = "Falha no login do Firebase (HTTP %s%s)." % (
                e.code, " — " + codigo_erro if codigo_erro else "")
        raise RuntimeError(msg)

    _firebase_token_cache["id_token"] = dados["idToken"]
    _firebase_token_cache["expira_em"] = agora + int(dados.get("expiresIn", "3600")) - 60
    return _firebase_token_cache["id_token"]

def _firebase_headers():
    """Cabeçalhos padrão (com login) para escritas no Firestore."""
    return {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "Authorization": "Bearer " + _firebase_login(),
    }

# ─────────────────────────────────────────────
#  FIREBASE STORAGE — Backup fora da máquina
#  Antes o backup (BackupManager) só existia localmente em backups/ —
#  se o computador quebrar/for perdido/roubado, anos de histórico
#  financeiro somem. Reaproveita o mesmo login do Firestore (mesmo
#  token, mesma conta admin) pra subir uma cópia do .db pro Storage.
# ─────────────────────────────────────────────
FIREBASE_STORAGE_BUCKET = "mega-sena-sistema.firebasestorage.app"

def enviar_backup_para_nuvem(caminho_arquivo):
    """Sobe um arquivo de backup (.db) pro Firebase Storage, na pasta
    backups/. Levanta exceção em caso de erro — quem chama decide como
    mostrar isso (status bar silenciosa no fechamento automático,
    messagebox no botão manual)."""
    import urllib.request, urllib.parse as _up
    nome = os.path.basename(caminho_arquivo)
    objeto = "backups/" + nome
    url = (f"https://firebasestorage.googleapis.com/v0/b/{FIREBASE_STORAGE_BUCKET}"
           f"/o?uploadType=media&name={_up.quote(objeto, safe='')}")
    with open(caminho_arquivo, "rb") as f:
        dados = f.read()
    req = urllib.request.Request(url, data=dados, method="POST", headers={
        "Content-Type": "application/octet-stream",
        "Authorization": "Bearer " + _firebase_login(),
    })
    with urllib.request.urlopen(req, timeout=60) as resp:
        return resp.status == 200

def listar_backups_nuvem():
    """Lista os backups já enviados ao Storage, mais recentes primeiro."""
    import urllib.request, json, urllib.parse as _up
    url = (f"https://firebasestorage.googleapis.com/v0/b/{FIREBASE_STORAGE_BUCKET}"
           f"/o?prefix={_up.quote('backups/', safe='')}")
    req = urllib.request.Request(url, method="GET",
          headers={"Authorization": "Bearer " + _firebase_login()})
    with urllib.request.urlopen(req, timeout=20) as resp:
        dados = json.loads(resp.read().decode("utf-8"))
    itens = dados.get("items", [])
    itens.sort(key=lambda i: i.get("timeCreated", ""), reverse=True)
    return itens

def _limpar_backups_nuvem(manter=10):
    """Apaga os backups mais antigos na nuvem além dos `manter` mais
    recentes — mesmo critério de retenção já usado localmente
    (BackupManager._limpar_autos), pra não crescer o Storage pra sempre."""
    import urllib.request, urllib.parse as _up
    itens = listar_backups_nuvem()
    for item in itens[manter:]:
        nome = item.get("name")
        if not nome: continue
        url = (f"https://firebasestorage.googleapis.com/v0/b/{FIREBASE_STORAGE_BUCKET}"
               f"/o/{_up.quote(nome, safe='')}")
        try:
            req = urllib.request.Request(url, method="DELETE",
                  headers={"Authorization": "Bearer " + _firebase_login()})
            urllib.request.urlopen(req, timeout=20)
        except Exception:
            pass  # não trava a limpeza inteira por causa de um item

def _calcular_grupos_duplicados(pessoas):
    """Lógica pura (sem UI/banco) de agrupamento de participantes
    duplicados — ver docstring de BolaoApp._unificar_duplicados pro
    raciocínio completo. `pessoas` é uma lista de dicts com pelo menos
    "id"/"nome"/"telefone". Devolve (grupos_seguros, grupos_conflito):
      grupos_seguros  = [(telefone_final, [pessoa, ...]), ...] — no
                         máximo 1 telefone real distinto por grupo,
                         seguro pra unificar em massa sem confirmação
                         individual.
      grupos_conflito = [[pessoa, ...], ...] — mesmo nome, 2+ telefones
                         reais diferentes; pode ser gente diferente,
                         fica de fora da unificação automática."""
    import unicodedata as _uc
    if len(pessoas) < 2:
        return [], []

    def norm_nome(n):
        s = _uc.normalize("NFD", n or "")
        s = "".join(c for c in s if _uc.category(c) != "Mn")
        return re.sub(r"\s+", " ", s).strip().upper()

    tel_de  = {p["id"]: re.sub(r"\D", "", p["telefone"] or "") for p in pessoas}
    nome_de = {p["id"]: norm_nome(p["nome"]) for p in pessoas}

    pai = {p["id"]: p["id"] for p in pessoas}
    def raiz(x):
        while pai[x] != x:
            pai[x] = pai[pai[x]]; x = pai[x]
        return x
    def unir(a, b):
        ra, rb = raiz(a), raiz(b)
        if ra != rb: pai[max(ra, rb)] = min(ra, rb)

    por_tel = {}
    for p in pessoas:
        if tel_de[p["id"]]: por_tel.setdefault(tel_de[p["id"]], []).append(p["id"])
    for ids in por_tel.values():
        for i in range(1, len(ids)): unir(ids[0], ids[i])

    por_nome = {}
    for p in pessoas:
        if nome_de[p["id"]]: por_nome.setdefault(nome_de[p["id"]], []).append(p["id"])
    for ids in por_nome.values():
        for i in range(len(ids)):
            for j in range(i+1, len(ids)):
                a, b = ids[i], ids[j]
                if not tel_de[a] or not tel_de[b]:
                    unir(a, b)

    componentes = {}
    for p in pessoas:
        componentes.setdefault(raiz(p["id"]), []).append(p)

    grupos_seguros, ids_em_seguro = [], set()
    for membros in componentes.values():
        if len(membros) < 2: continue
        telefones_reais = {tel_de[m["id"]] for m in membros if tel_de[m["id"]]}
        if len(telefones_reais) <= 1:
            grupos_seguros.append((next(iter(telefones_reais), ""), membros))
            ids_em_seguro.update(m["id"] for m in membros)

    grupos_conflito, vistos = [], set()
    for nome_norm, ids in por_nome.items():
        if len(ids) < 2: continue
        if all(i in ids_em_seguro for i in ids) and len({raiz(i) for i in ids}) == 1:
            continue  # já cobertos num grupo seguro, nada a avisar
        chave = tuple(sorted(ids))
        if chave in vistos: continue
        vistos.add(chave)
        grupos_conflito.append([p for p in pessoas if p["id"] in ids])

    return grupos_seguros, grupos_conflito

def _make_part_id(nome, telefone):
    import unicodedata, re as _re
    def norm(s):
        s = unicodedata.normalize("NFD", s)
        s = "".join(c for c in s if unicodedata.category(c) != "Mn")
        return _re.sub(r"[^a-zA-Z0-9]", "", s)
    partes = [norm(p) for p in nome.strip().split() if p]
    id_nome = (partes[0]+"_"+partes[-1]) if len(partes)>1 else (partes[0] if partes else "x")
    tel = _re.sub(r"\D","",telefone or "")
    return (id_nome+"_"+tel) if tel else id_nome

# ─────────────────────────────────────────────
#  RESERVAS — sincronização ao vivo (Rodada 118), sem fila de
#  pendências. Substitui o modelo antigo (reservas_movimentos_
#  pendentes + revisão manual + reconciliação) por gravação atômica
#  direta: todo depósito/saque é 1 commit só no Firestore, confirmado
#  antes de dizer "sucesso" — nunca mais um "disparei e torci" (causa
#  raiz real encontrada na investigação: _apagar_fila_em_lote nunca
#  checava se a exclusão da fila realmente funcionou).
# ─────────────────────────────────────────────
FIREBASE_RESERVAS_BASE = "projects/mega-sena-sistema/databases/(default)/documents"

def _rsv_commit_atomico(writes, timeout=20):
    """POST genérico pro endpoint :commit do Firestore com uma lista de
    writes (create/transform) — tudo atômico, tudo ou nada. Síncrono:
    levanta exceção com o status e corpo reais se a resposta não vier
    OK, nunca engole o erro (ver achado real: _apagar_fila_em_lote
    nunca fazia isso, e pendências ficavam presas pra sempre sem
    nenhum aviso)."""
    import urllib.request, urllib.error, json
    # Achado real (causa raiz de TODO o problema de pendências presas,
    # desde sempre): faltava "/documents" antes de ":commit" — a URL
    # oficial do endpoint Commit é .../databases/{db}/documents:commit,
    # não .../databases/{db}:commit. A versão errada batia no 404
    # genérico do Google (página "Error 404 (Not Found)!!1", nem chega
    # a ser um erro da API do Firestore) — por isso todo GET sempre
    # funcionou (usa /documents/{colecao}, caminho diferente) e todo
    # POST de commit/delete sempre falhou, silenciosamente, desde a
    # primeira vez que esse código existiu.
    url = ("https://firestore.googleapis.com/v1/projects/mega-sena-sistema"
           "/databases/(default)/documents:commit")
    corpo = json.dumps({"writes": writes}).encode("utf-8")
    req = urllib.request.Request(url, data=corpo, method="POST", headers=_firebase_headers())
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as ex:
        corpo_erro = ex.read().decode("utf-8", "replace")[:500] if ex.fp else ""
        raise RuntimeError(f"HTTP {ex.code}: {corpo_erro}") from ex

def _rsv_get_all_docs(path, page_size=300):
    """GET de uma coleção do Firestore seguindo `nextPageToken` até
    esgotar — usado por toda leitura de reservas que precisa do
    resultado COMPLETO.

    Achado real (08/11): a API REST do Firestore, sem `pageSize`
    explícito, corta a resposta de `listDocuments` num limite (~100
    documentos) sem avisar — nem erro, nem sinal nenhum, simplesmente
    devolve menos do que existe. Isso corrompeu o saldo do Cosme (106
    movimentos reais, só 100 eram lidos) toda vez que um lançamento
    dele passava pelo desktop: `_rsv_somar_ledger_pessoa` recalculava o
    saldo absoluto em cima de um ledger CORTADO. Com `pageSize`
    explícito (e seguindo `nextPageToken` se ainda sobrar mais que
    isso), a leitura fica sempre completa, não importa quantos
    movimentos a pessoa já tenha."""
    import urllib.request, json, urllib.parse as up
    documentos = []
    page_token = None
    while True:
        params = {"pageSize": page_size}
        if page_token:
            params["pageToken"] = page_token
        url = (f"https://firestore.googleapis.com/v1/{FIREBASE_RESERVAS_BASE}/{path}"
               f"?{up.urlencode(params)}")
        req = urllib.request.Request(url, method="GET", headers=_firebase_headers())
        with urllib.request.urlopen(req, timeout=20) as r:
            dados = json.loads(r.read().decode("utf-8"))
        documentos.extend(dados.get("documents", []))
        page_token = dados.get("nextPageToken")
        if not page_token:
            break
    return documentos

def _rsv_somar_ledger_pessoa(pessoa_doc_id):
    """Soma o ledger INTEIRO (reservas_participantes/{id}/movimentos) de
    uma pessoa, lendo direto do Firestore — usado por
    _rsv_registrar_movimento_firestore pra gravar saldoReserva como
    valor absoluto (recalculado), não mais um incremento acumulado que
    pode arrastar um erro antigo pra sempre (achado real 07/11)."""
    docs = _rsv_get_all_docs(f"reservas_participantes/{pessoa_doc_id}/movimentos")
    soma = 0.0
    for doc in docs:
        fields = doc.get("fields", {})
        tipo_mov = fields.get("tipo", {}).get("stringValue", "")
        valor_mov = float(fields.get("valor", {}).get("doubleValue")
                           or fields.get("valor", {}).get("integerValue") or 0)
        soma += valor_mov if tipo_mov == "deposito" else -valor_mov
    return soma

TIPOS_CREDITO_RESERVA = ("CRÉDITO", "CREDITO", "ENTRADA", "DEPOSITO", "DEPÓSITO")
_RSV_LIMITE_ALERTA_CACHE = {}


def _rsv_limite_alerta():
    """Limite do alerta de saldo baixo (config_geral/alertas, o mesmo do
    site). 1 leitura por sessão; sem config ou sem rede, 20."""
    if "v" in _RSV_LIMITE_ALERTA_CACHE:
        return _RSV_LIMITE_ALERTA_CACHE["v"]
    import urllib.request, json
    limite = 20.0
    try:
        url = f"https://firestore.googleapis.com/v1/{FIREBASE_RESERVAS_BASE}/config_geral/alertas"
        req = urllib.request.Request(url, method="GET", headers=_firebase_headers())
        with urllib.request.urlopen(req, timeout=15) as r:
            campo = json.loads(r.read().decode("utf-8")).get("fields", {}).get("limiteSaldoBaixo", {})
        v = float(campo.get("doubleValue") or campo.get("integerValue") or 0)
        if v > 0:
            limite = v
        _RSV_LIMITE_ALERTA_CACHE["v"] = limite
    except Exception as ex:
        print("Limite do alerta de saldo baixo não lido, usando 20:", ex)
    return limite


def _rsv_qualificam_alerta(conn, limite):
    """Pessoas que já depositaram mais que o limite alguma vez (pelo
    histórico local, que espelha o ledger) e ainda não tiveram a marca
    qualificaAlertaSaldoBaixo gravada no Firebase. [(id, firebase_doc_id)]

    Achado real (13/11): a marca só era gravada em depósitos feitos pelo
    site a partir de 06/11 — quem depositou antes, ou pelo desktop, nunca
    recebia o aviso de saldo baixo (caso da Erika, zerada sem aviso)."""
    marcadores = ",".join("?" * len(TIPOS_CREDITO_RESERVA))
    return conn.execute(f"""
        SELECT p.id, p.firebase_doc_id FROM reservas_pessoas p
        WHERE p.ativo = 1 AND COALESCE(p.firebase_doc_id, '') <> ''
          AND COALESCE(p.alerta_qualifica_ok, 0) = 0
          AND EXISTS (SELECT 1 FROM reservas_movimentos m
                      WHERE m.pessoa_id = p.id AND UPPER(m.tipo) IN ({marcadores})
                        AND m.valor > ?)
        ORDER BY p.id""", (*TIPOS_CREDITO_RESERVA, limite)).fetchall()


def _rsv_marcar_qualifica_alerta(pessoa_doc_id):
    """Grava só qualificaAlertaSaldoBaixo=true no doc da pessoa (sem mexer
    em saldo nem dataAtualizacao). Levanta exceção se falhar."""
    import urllib.request, json
    doc_url = (f"https://firestore.googleapis.com/v1/{FIREBASE_RESERVAS_BASE}"
               f"/reservas_participantes/{pessoa_doc_id}")
    url = _firestore_patch_url(doc_url, ["qualificaAlertaSaldoBaixo"], exigir_existente=True)
    corpo = json.dumps({"fields": {"qualificaAlertaSaldoBaixo": {"booleanValue": True}}}).encode("utf-8")
    req = urllib.request.Request(url, data=corpo, method="PATCH", headers=_firebase_headers())
    urllib.request.urlopen(req, timeout=15).close()


def _rsv_qualificar_alertas_pendentes():
    """Roda ao abrir (thread): grava a marca de quem falta. Cada pessoa só
    é gravada uma vez (alerta_qualifica_ok); falha tenta de novo na
    próxima abertura. Retorna quantas gravou."""
    conn = sqlite3.connect(DB_FILE)
    try:
        gravadas = 0
        for pid, doc_id in _rsv_qualificam_alerta(conn, _rsv_limite_alerta()):
            try:
                _rsv_marcar_qualifica_alerta(doc_id)
            except Exception as ex:
                print("Marca do alerta de saldo baixo não gravada:", doc_id, ex)
                continue
            conn.execute("UPDATE reservas_pessoas SET alerta_qualifica_ok = 1 WHERE id = ?", (pid,))
            conn.commit()
            gravadas += 1
        return gravadas
    finally:
        conn.close()


def _rsv_registrar_movimento_firestore(pessoa_doc_id, pessoa_nova, nome, telefone, chave_pix,
                                        tipo, valor, data_mov, descricao, loteria, concurso,
                                        origem="desktop"):
    """Grava um depósito/saque de reserva de forma atômica e IMEDIATA no
    Firestore — um commit só com o lançamento no ledger (reservas_
    participantes/{id}/movimentos/{movId}, append-only, nunca editado
    nem apagado), o incremento do saldo da pessoa, e o aviso do contador
    global (meta/reservas_version, que o laço de verificação em segundo
    plano fica de olho) — tudo ou nada. `movId` (UUID gerado aqui) serve
    de chave de idempotência: se esta chamada for repetida depois de uma
    falha de rede ambígua, a precondição "não pode existir ainda" faz a
    tentativa repetida não duplicar nada.

    IMPORTANTE: pressupõe que meta/reservas_version já existe (seedado
    uma vez na migração) — um 'transform' sozinho falha se o documento
    alvo não existir ainda; só a primeiríssima gravação de todas corre
    esse risco, e ela já foi coberta pela migração antes do corte.

    Síncrono — levanta exceção se a gravação não for confirmada; quem
    chama só pode dizer "sucesso" depois que isto retornar sem erro,
    nunca antes. Retorna o movId gravado.

    Achado real do usuário (07/11) — 3ª vez que o saldo cacheado
    divergia do ledger de verdade, sempre de um jeito diferente, sem
    causa 100% isolável: incrementar um contador é frágil por desenho —
    se algo der errado uma vez (nunca descobrimos exatamente o quê), o
    erro fica arrastado pra sempre. Trocado por recálculo absoluto: lê
    o ledger INTEIRO da pessoa antes de gravar e manda saldoReserva =
    soma certa, não mais um incremento — qualquer drift do passado se
    autocorrige sozinho no próximo lançamento, em vez de continuar
    arrastado. Essa leitura tem uma janela pequena de corrida com outra
    gravação concorrente da MESMA pessoa (não é uma transação de
    verdade como no site, que usa runTransaction) — aceitável no uso
    real deste app (1 admin, uso raro simultâneo), e mesmo que aconteça,
    a PRÓXIMA gravação dessa pessoa já corrige sozinha de novo."""
    import uuid
    pessoa_path = f"{FIREBASE_RESERVAS_BASE}/reservas_participantes/{pessoa_doc_id}"
    mov_id = uuid.uuid4().hex
    mov_path = f"{pessoa_path}/movimentos/{mov_id}"
    sentinel_path = f"{FIREBASE_RESERVAS_BASE}/meta/reservas_version"
    delta = valor if tipo == "deposito" else -valor

    saldo_atual = 0.0 if pessoa_nova else _rsv_somar_ledger_pessoa(pessoa_doc_id)
    novo_saldo = saldo_atual + delta

    writes = []
    if pessoa_nova:
        writes.append({
            "update": {
                "name": pessoa_path,
                "fields": {
                    "participanteId": {"stringValue": pessoa_doc_id},
                    "nome": {"stringValue": nome},
                    "telefone": {"stringValue": telefone or ""},
                    "chavePix": {"stringValue": chave_pix or ""},
                    "observacoes": {"stringValue": ""},
                    "ativo": {"booleanValue": True},
                    "saldoReserva": {"doubleValue": 0},
                    "admin": {"booleanValue": True},
                }
            },
            "updateTransforms": [{"fieldPath": "dataAtualizacao", "setToServerValue": "REQUEST_TIME"}],
            "currentDocument": {"exists": False},
        })

    writes.append({
        "update": {
            "name": mov_path,
            "fields": {
                "tipo": {"stringValue": tipo},
                "valor": {"doubleValue": valor},
                "data": {"stringValue": data_mov},
                "descricao": {"stringValue": descricao or ""},
                "loteria": {"stringValue": loteria or ""},
                "concurso": {"stringValue": concurso or ""},
                "origem": {"stringValue": origem},
            }
        },
        "updateTransforms": [{"fieldPath": "criadoEm", "setToServerValue": "REQUEST_TIME"}],
        "currentDocument": {"exists": False},
    })
    # Achado real (2º bug crítico pego durante a migração, antes de
    # qualquer dado real passar por aqui): um write "transform" sozinho
    # (sem "update" junto) NÃO é avaliado pelas regras de segurança do
    # Firestore do jeito esperado — sempre volta PERMISSION_DENIED,
    # mesmo com uma regra que deveria permitir. O padrão que REALMENTE
    # funciona (confirmado testando ao vivo) é "update" com fields/
    # updateMask vazios + "updateTransforms" junto no mesmo write —
    # exatamente o que o SDK oficial gera por baixo dos panos pra
    # FieldValue.increment(). Nunca mais usar "transform" sozinho nesse
    # arquivo.
    # saldoReserva vai como valor ABSOLUTO (update + updateMask comum),
    # não mais "increment" — ver o porquê no docstring da função. dataAtualizacao
    # continua em write separado (um só com "setToServerValue") — achado
    # real antigo: misturar transform com update de campo comum no MESMO
    # write também já deu PERMISSION_DENIED num caso real; separado
    # sempre funcionou. Mais writes no mesmo commit não tem custo/risco —
    # ainda é tudo atômico, tudo ou nada.
    campos_pessoa = {"saldoReserva": {"doubleValue": novo_saldo}}
    if tipo == "deposito" and valor > _rsv_limite_alerta():
        # mesma marca que o site grava (alerta de saldo baixo)
        campos_pessoa["qualificaAlertaSaldoBaixo"] = {"booleanValue": True}
    writes.append({
        "update": {"name": pessoa_path, "fields": campos_pessoa},
        "updateMask": {"fieldPaths": list(campos_pessoa)},
    })
    writes.append({
        "update": {"name": pessoa_path, "fields": {}},
        "updateMask": {"fieldPaths": []},
        "updateTransforms": [
            {"fieldPath": "dataAtualizacao", "setToServerValue": "REQUEST_TIME"},
        ],
    })
    writes.append({
        "update": {"name": sentinel_path, "fields": {}},
        "updateMask": {"fieldPaths": []},
        "updateTransforms": [
            {"fieldPath": "versao", "increment": {"integerValue": "1"}},
        ],
    })
    writes.append({
        "update": {"name": sentinel_path, "fields": {}},
        "updateMask": {"fieldPaths": []},
        "updateTransforms": [
            {"fieldPath": "atualizadoEm", "setToServerValue": "REQUEST_TIME"},
        ],
    })

    _rsv_commit_atomico(writes)
    return mov_id

def _rsv_buscar_versao_sentinela():
    """Busca só o contador global meta/reservas_version (1 leitura,
    barata) — usado pelo laço de verificação em segundo plano pra saber
    SE vale a pena buscar o resto (bem mais caro: todas as pessoas +
    todo o ledger de cada uma, ver _rsv_buscar_estado_atual)."""
    import urllib.request, json
    url = f"https://firestore.googleapis.com/v1/{FIREBASE_RESERVAS_BASE}/meta/reservas_version"
    req = urllib.request.Request(url, method="GET", headers=_firebase_headers())
    with urllib.request.urlopen(req, timeout=10) as r:
        dados = json.loads(r.read().decode("utf-8"))
    campo = dados.get("fields", {}).get("versao", {})
    return int(campo.get("integerValue", "0"))

def _rsv_buscar_estado_atual(local_timestamps=None):
    """Busca o estado de reservas no Firestore — SEMPRE todas as
    pessoas (N documentos, barato, não cresce com histórico), mas o
    ledger completo (`movimentos`, caro, ilimitado) só de quem de fato
    mudou desde a última sincronização.

    Solução definitiva (07/11) contra o estouro de cota do Firestore:
    antes, toda vez que o contador global mudava (ou seja, QUALQUER
    lançamento de QUALQUER pessoa, site ou desktop), este laço
    rebuscava o ledger INTEIRO de TODAS as pessoas — custo que cresce
    com o tamanho do sistema inteiro, não com o que de fato mudou.
    Agora compara o `dataAtualizacao` remoto de cada pessoa (gravado em
    toda gravação, já existia) com o último valor conhecido localmente
    (`local_timestamps`, vindo da coluna firebase_ts_ledger_completo) —
    só busca `movimentos` de quem o carimbo mudou. `local_timestamps`
    None ou vazio (1ª sincronização de sempre) busca tudo, igual antes.

    Síncrono, roda em thread de fundo. Retorna (pessoas: list[dict],
    movimentos_por_pessoa: dict[doc_id, list[dict]] — só contém as
    pessoas que de fato mudaram, versao_sentinela: int|None)."""
    import urllib.request, json
    local_timestamps = local_timestamps or {}

    def _get(path):
        url = f"https://firestore.googleapis.com/v1/{FIREBASE_RESERVAS_BASE}/{path}"
        req = urllib.request.Request(url, method="GET", headers=_firebase_headers())
        with urllib.request.urlopen(req, timeout=20) as r:
            return json.loads(r.read().decode("utf-8"))

    def campo(fields, nome, tipo, default=None):
        return fields.get(nome, {}).get(tipo, default)

    pessoas = []
    for doc in _rsv_get_all_docs("reservas_participantes"):
        fields = doc.get("fields", {})
        doc_id = doc.get("name", "").split("/")[-1]
        pessoas.append({
            "doc_id": doc_id,
            "nome": campo(fields, "nome", "stringValue", ""),
            "telefone": campo(fields, "telefone", "stringValue", ""),
            "chave_pix": campo(fields, "chavePix", "stringValue", ""),
            "observacoes": campo(fields, "observacoes", "stringValue", ""),
            "ativo": campo(fields, "ativo", "booleanValue", True),
            "saldo": float(campo(fields, "saldoReserva", "doubleValue")
                           or campo(fields, "saldoReserva", "integerValue") or 0),
            "data_atualizacao": campo(fields, "dataAtualizacao", "timestampValue", ""),
        })

    movimentos_por_pessoa = {}
    for p in pessoas:
        ts_local = local_timestamps.get(p["doc_id"])
        ts_remoto = p["data_atualizacao"]
        if ts_local and ts_remoto and ts_local == ts_remoto:
            continue  # essa pessoa não mudou desde a última vez — não rebusca o ledger dela
        docs_mov = _rsv_get_all_docs(f"reservas_participantes/{p['doc_id']}/movimentos")
        movs = []
        for doc in docs_mov:
            fields = doc.get("fields", {})
            mov_id = doc.get("name", "").split("/")[-1]
            movs.append({
                "mov_id": mov_id,
                "tipo": campo(fields, "tipo", "stringValue", "deposito"),
                "valor": float(campo(fields, "valor", "doubleValue")
                               or campo(fields, "valor", "integerValue") or 0),
                "data": campo(fields, "data", "stringValue", ""),
                "descricao": campo(fields, "descricao", "stringValue", ""),
                "loteria": campo(fields, "loteria", "stringValue", ""),
                "concurso": campo(fields, "concurso", "stringValue", ""),
                "criado_em": campo(fields, "criadoEm", "timestampValue", ""),
            })
        movs.sort(key=lambda m: m["criado_em"])
        movimentos_por_pessoa[p["doc_id"]] = movs

    versao = None
    try:
        dados_sentinela = _get("meta/reservas_version")
        versao = int(campo(dados_sentinela.get("fields", {}), "versao", "integerValue", "0"))
    except Exception:
        pass

    return pessoas, movimentos_por_pessoa, versao

def _rsv_comparar_saldos(pessoas, saldos_locais):
    """Compara, por pessoa ativa, o saldo do histórico local com o saldo
    que o site exibe (saldoReserva). Retorna (divergencias, total_local,
    total_site); a tolerância é menor que 1 centavo."""
    divergencias = []
    total_local = total_site = 0.0
    for p in pessoas:
        if not p.get("ativo", True):
            continue
        local = float(saldos_locais.get(p["doc_id"], 0) or 0)
        site = float(p.get("saldo") or 0)
        total_local += local
        total_site += site
        if round(local - site, 2) != 0:
            divergencias.append({"nome": p.get("nome", ""), "local": local, "site": site})
    return divergencias, round(total_local, 2), round(total_site, 2)

def _rsv_texto_divergencias(divergencias, limite=8):
    partes = [f"{d['nome']}: desktop {fmt_brl(d['local'])} / site {fmt_brl(d['site'])}"
              for d in divergencias[:limite]]
    resto = len(divergencias) - limite
    if resto > 0:
        partes.append(f"e mais {resto}")
    return "; ".join(partes)


# ─────────────────────────────────────────────
#  LANÇAMENTOS FEITOS NO SITE (v8.0)
#  Inscrições e pagamentos de parcela registrados no admin web ficam na
#  fila lancamentos_pendentes até o desktop importar. O desktop continua
#  sendo o dono dos bolões: o site nunca mexe na lista de participantes
#  publicada, porque a próxima publicação do desktop a sobrescreveria.
#  Estados do item: pendente (o site ainda pode cancelar), importando
#  (o desktop reservou o item; o site não cancela mais) e recusado (o
#  desktop achou um conflito; o site mostra e o admin cancela por lá).
# ─────────────────────────────────────────────
FIREBASE_FILA_LANCAMENTOS = (
    "https://firestore.googleapis.com/v1/projects/mega-sena-sistema"
    "/databases/(default)/documents/lancamentos_pendentes"
)


def _cotas_ocupadas(db, bid):
    """(cotas ocupadas, cotas totais) do bolão; db só precisa de fetchone/fetchall."""
    b = db.fetchone(
        "SELECT num_participantes, valor_total, adm_nome, adm_paga FROM boloes WHERE id=?", (bid,))
    if not b: return 0, 0
    vt        = float(b["valor_total"] or 0)
    max_cotas = int(b["num_participantes"] or 0)
    if vt <= 0: return 0, max_cotas
    adm_nome = (b["adm_nome"] or "").strip()
    adm_paga = b["adm_paga"] or 0
    adm_low  = adm_nome.lower()
    partic = db.fetchall(
        "SELECT nome, valor_esperado, is_adm FROM participantes "
        "WHERE bolao_id=? AND ativo=1", (bid,))
    cotas = 0; adm_cad = False
    for pt in partic:
        ve = float(pt["valor_esperado"] or 0)
        eh_adm = bool(pt["is_adm"]) or (adm_low and adm_low in pt["nome"].lower())
        if eh_adm:
            adm_cad = True
            if not adm_paga:
                cotas += 1; continue
        cotas += _cotas_de(ve, vt) if ve > 0 else 0
    adm_extra = 1 if (adm_nome and not adm_paga and not adm_cad) else 0
    total = round(cotas + adm_extra, 2)
    return (int(round(total)) if abs(total - round(total)) < 1e-9 else total), max_cotas


def _data_inicio_iso(texto):
    """'DD/MM/AAAA' ou 'AAAA-MM-DD' -> 'AAAA-MM-DD'; '' se não der pra ler."""
    for fmt in ("%d/%m/%Y", "%Y-%m-%d"):
        try:
            return datetime.strptime(str(texto or "").strip(), fmt).strftime("%Y-%m-%d")
        except ValueError:
            pass
    return ""


def _parcelas_vencidas(bolao_d, hoje=None):
    """(meses desde o início contando o atual, parcelas já vencidas, valor
    da parcela). O mês corrente ainda está em aberto e não conta. Data de
    início ilegível = trata como hoje (nada vencido), como sempre foi."""
    hoje = hoje or datetime.now()
    iso = _data_inicio_iso(bolao_d.get("data_inicio"))
    di = datetime.strptime(iso, "%Y-%m-%d") if iso else hoje
    meses_total = (hoje.year - di.year) * 12 + (hoje.month - di.month) + 1
    meses_vencidos = max(0, meses_total - 1)
    parc = bolao_d.get("valor_parcela", 0) or 0
    total = bolao_d.get("valor_total", 0) or 0
    n_parcelas_total = round(total / parc) if parc > 0 else 0
    return meses_total, min(meses_vencidos, n_parcelas_total), parc


def _situacao_atraso(pago, valor_esperado, cotas, parc_devidas, parc_val):
    """Mesma regra do site (admin.js _situacaoAtraso). Parcela da pessoa =
    valor da parcela x cotas. Retorna (em_atraso, parcelas_pagas, valor_em_atraso)."""
    por_parcela = (parc_val or 0) * max(1, cotas or 1)
    if por_parcela <= 0 or parc_devidas <= 0:
        return False, 0.0, 0.0
    # arredonda pra 1 casa "metade pra cima", igual ao Math.round do site
    pagas = math.floor((pago or 0) / por_parcela * 10 + 0.5) / 10
    if (valor_esperado or 0) - (pago or 0) <= 0.009 or pagas >= parc_devidas:
        return False, pagas, 0.0
    devido = min(parc_devidas * por_parcela, valor_esperado or 0)
    return True, pagas, round(max(0.0, devido - (pago or 0)), 2)


def _cotas_de(ve, vt):
    """Cotas da pessoa a partir do valor esperado; aceita fração (0,6 / 1,4)."""
    if vt and vt > 0 and ve and ve > 0:
        q = round(ve / vt, 2)
        return int(round(q)) if abs(q - round(q)) < 1e-9 else q
    return 1


def fmt_cotas(q):
    """1 -> '1'; 1.4 -> '1,4'; 0.33 -> '0,33'."""
    q = round(float(q or 0), 2)
    if abs(q - round(q)) < 1e-9:
        return str(int(round(q)))
    return f"{q:.2f}".rstrip("0").replace(".", ",")


def _mes_no_bolao(data_inicio, data):
    """Número do mês de `data` contado a partir do início do bolão (início = 1)."""
    di, dc = _data_inicio_iso(data_inicio), _data_inicio_iso(data)
    if not di or not dc:
        return 0
    return (int(dc[:4]) - int(di[:4])) * 12 + (int(dc[5:7]) - int(di[5:7])) + 1


def _cessoes_de(db, pid):
    """Cessões ativas em que o participante cedeu ou assumiu parcelas."""
    if not pid:
        return []
    return [dict(r) for r in db.fetchall(
        "SELECT * FROM cessoes_cota WHERE desfeita=0 AND "
        "(de_participante_id=? OR para_participante_id=?) ORDER BY id", (pid, pid))]


def _devido_ate_agora(bd, pid, ve, cessoes, hoje=None):
    """Quanto a pessoa já deveria ter pago até o mês passado, considerando as
    cessões. Parcela j de um bloco assumido vence quando j já venceu E a
    cessão é de um mês anterior ao atual. Mesma regra do site
    (admin.js _devidoComCessoes)."""
    meses_total, _, parc = _parcelas_vencidas(bd, hoje)
    vt = float(bd.get("valor_total") or 0)
    if parc <= 0 or vt <= 0:
        return 0.0
    n_total = int(round(vt / parc))
    m = max(0, meses_total - 1)
    k = min(m, n_total)
    cedido = sum(c["valor"] for c in cessoes if c["de_participante_id"] == pid)
    assumido = sum(c["valor"] for c in cessoes if c["para_participante_id"] == pid)
    unid = (ve + cedido - assumido) / vt * k
    for c in cessoes:
        bloco = c["cotas_cedidas"] * max(0, k - c["parcela_inicial"] + 1)
        if c["de_participante_id"] == pid:
            unid -= bloco
        if c["para_participante_id"] == pid and _mes_no_bolao(bd.get("data_inicio"), c["data_cessao"]) <= m:
            unid += bloco
    return round(max(0.0, unid * parc), 2)


def _situacao_atraso_valor(pago, ve, devido, parc):
    """Atraso pra quem tem cessão: compara em dinheiro. Tolerância de 5% de
    uma parcela (mesma folga do arredondamento de _situacao_atraso).
    Retorna (em_atraso, parcelas_pagas, parcelas_devidas, valor_em_atraso),
    parcelas contadas em parcelas de 1 cota."""
    un = lambda v: math.floor(v / parc * 10 + 0.5) / 10 if parc > 0 else 0.0
    if (ve or 0) - (pago or 0) <= 0.009 or devido - (pago or 0) <= 0.05 * (parc or 0):
        return False, un(pago or 0), un(devido), 0.0
    return True, un(pago or 0), un(devido), round(max(0.0, min(devido, ve or 0) - (pago or 0)), 2)


def _esp_parcela_status(db, bd, pid, ve, parc_esp, parc, n_cotas):
    """(parcelas esperadas, valor por parcela) pra _status_part. Sem cessão é
    o de sempre (parcela x cotas); com cessão, valores equivalentes ao que
    a pessoa realmente devia até agora."""
    ces = _cessoes_de(db, pid)
    if not ces:
        return parc_esp, parc * n_cotas
    devido = _devido_ate_agora(bd, pid, ve, ces)
    if devido <= 0.009:
        return 0, (parc or 1)
    esp = parc_esp or 1
    return esp, devido / esp


def _cessoes_publicacao(db, pid, bd):
    """Cessões da pessoa no formato publicado no site."""
    out = []
    for c in _cessoes_de(db, pid):
        sai = c["de_participante_id"] == pid
        outro = db.fetchone("SELECT nome FROM participantes WHERE id=?",
                            (c["para_participante_id"] if sai else c["de_participante_id"],))
        out.append({
            "tipo": "saida" if sai else "entrada",
            "cotas": float(c["cotas_cedidas"]),
            "parcelaInicial": int(c["parcela_inicial"]),
            "mesCessao": int(_mes_no_bolao(bd.get("data_inicio"), c["data_cessao"])),
            "valor": float(c["valor"]),
            "outro": outro["nome"] if outro else "",
            "data": _data_iso_para_br(c["data_cessao"]) if c["data_cessao"] else "",
        })
    return out


def _texto_cessao(db, c):
    de = db.fetchone("SELECT nome FROM participantes WHERE id=?", (c["de_participante_id"],))
    para = db.fetchone("SELECT nome FROM participantes WHERE id=?", (c["para_participante_id"],))
    fracao = c["cotas_cedidas"] * (c["parcelas_total"] - c["parcela_inicial"] + 1) / c["parcelas_total"]
    return (f"{de['nome'] if de else '?'} → {para['nome'] if para else '?'}: {fmt_cotas(fracao)} cota "
            f"(parcelas {c['parcela_inicial']} a {c['parcelas_total']}, {fmt_brl(c['valor'])}) "
            f"em {_data_iso_para_br(c['data_cessao'])}")


def _registrar_cessao(conn, bid, de_pid, para_pid, cotas_cedidas, parcela_inicial,
                      data_cessao_iso, observacoes="", novo=None):
    """Registra a cessão numa transação só: cria a pessoa nova (se `novo`),
    grava a cessão e ajusta o valor esperado das duas partes. Levanta
    ValueError com mensagem pro usuário se algo não fecha.
    novo = {"nome":..., "telefone":...} quando quem assume ainda não está no bolão."""
    conn.row_factory = __import__("sqlite3").Row
    b = conn.execute("SELECT * FROM boloes WHERE id=?", (bid,)).fetchone()
    if not b:
        raise ValueError("Bolão não encontrado.")
    vt = float(b["valor_total"] or 0); parc = float(b["valor_parcela"] or 0)
    if vt <= 0 or parc <= 0:
        raise ValueError("O bolão precisa ter valor da cota e valor da parcela.")
    n_total = int(round(vt / parc))
    if not (1 <= int(parcela_inicial) <= n_total):
        raise ValueError(f"A parcela inicial precisa estar entre 1 e {n_total}.")
    if cotas_cedidas <= 0:
        raise ValueError("Informe quantas cotas estão sendo cedidas.")
    if not _data_inicio_iso(data_cessao_iso):
        raise ValueError("Data da cessão inválida.")
    de = conn.execute("SELECT * FROM participantes WHERE id=? AND bolao_id=? AND ativo=1", (de_pid, bid)).fetchone()
    if not de:
        raise ValueError("Quem cede não está ativo neste bolão.")
    valor = round(cotas_cedidas * parc * (n_total - int(parcela_inicial) + 1), 2)
    if valor > float(de["valor_esperado"] or 0) + 0.009:
        raise ValueError(f"{de['nome']} só tem {fmt_brl(de['valor_esperado'])} esperado; "
                         f"não dá pra ceder {fmt_brl(valor)}.")
    with conn:
        c = conn.cursor()
        if novo:
            tel = _digitos(novo.get("telefone"))
            if not novo.get("nome", "").strip() or not (10 <= len(tel) <= 11):
                raise ValueError("Para pessoa nova, informe nome e telefone com DDD (10 ou 11 dígitos).")
            pessoa = next((r for r in c.execute("SELECT * FROM pessoas").fetchall() if _digitos(r["telefone"]) == tel), None)
            ja = next((r for r in c.execute(
                "SELECT id, nome, telefone, pessoa_id FROM participantes WHERE bolao_id=? AND ativo=1", (bid,)).fetchall()
                if _digitos(r["telefone"]) == tel or (pessoa and r["pessoa_id"] == pessoa["id"])), None)
            if ja:
                raise ValueError(f"{ja['nome']} já está neste bolão: escolha a pessoa na lista.")
            if pessoa is None:
                c.execute("INSERT INTO pessoas (nome,telefone,chave_pix) VALUES (?,?,'')", (novo["nome"].strip(), tel))
                pessoa_id = c.lastrowid; nome = novo["nome"].strip()
            else:
                pessoa_id = pessoa["id"]; nome = pessoa["nome"]
            c.execute("INSERT INTO participantes (bolao_id,pessoa_id,nome,telefone,chave_pix,valor_esperado,"
                      "observacoes,is_adm) VALUES (?,?,?,?,'',0,'Entrou assumindo parcelas de outra pessoa',0)",
                      (bid, pessoa_id, nome, tel))
            para_pid = c.lastrowid
        para = c.execute("SELECT * FROM participantes WHERE id=? AND bolao_id=? AND ativo=1", (para_pid, bid)).fetchone()
        if not para:
            raise ValueError("Quem assume não está ativo neste bolão.")
        if para_pid == de_pid:
            raise ValueError("Quem cede e quem assume precisam ser pessoas diferentes.")
        c.execute("INSERT INTO cessoes_cota (bolao_id,de_participante_id,para_participante_id,cotas_cedidas,"
                  "parcela_inicial,parcelas_total,valor_parcela,valor,data_cessao,observacoes,criado_em) "
                  "VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                  (bid, de_pid, para_pid, float(cotas_cedidas), int(parcela_inicial), n_total, parc, valor,
                   _data_inicio_iso(data_cessao_iso), observacoes or "", datetime.now().strftime("%d/%m/%Y %H:%M:%S")))
        cid = c.lastrowid
        c.execute("UPDATE participantes SET valor_esperado=ROUND(valor_esperado-?,2) WHERE id=?", (valor, de_pid))
        c.execute("UPDATE participantes SET valor_esperado=ROUND(valor_esperado+?,2) WHERE id=?", (valor, para_pid))
        c.execute("UPDATE boloes SET publicado_hash=NULL WHERE id=?", (bid,))
    return cid, para_pid, valor


def _desfazer_cessao(conn, cid):
    """Desfaz a cessão: devolve o valor esperado às duas partes. Pagamentos
    não são mexidos (o que alguém já pagou continua registrado)."""
    conn.row_factory = __import__("sqlite3").Row
    c0 = conn.execute("SELECT * FROM cessoes_cota WHERE id=?", (cid,)).fetchone()
    if not c0 or c0["desfeita"]:
        raise ValueError("Cessão não encontrada ou já desfeita.")
    with conn:
        conn.execute("UPDATE participantes SET valor_esperado=ROUND(valor_esperado+?,2) WHERE id=?",
                     (c0["valor"], c0["de_participante_id"]))
        conn.execute("UPDATE participantes SET valor_esperado=ROUND(MAX(0, valor_esperado-?),2) WHERE id=?",
                     (c0["valor"], c0["para_participante_id"]))
        conn.execute("UPDATE cessoes_cota SET desfeita=1, desfeita_em=? WHERE id=?",
                     (datetime.now().strftime("%d/%m/%Y %H:%M:%S"), cid))
        conn.execute("UPDATE boloes SET publicado_hash=NULL WHERE id=?", (c0["bolao_id"],))
    return dict(c0)


def _bolao_campos_extras(db, bid):
    """Dados que o site precisa pra inscrever alguém e calcular atrasos sem
    o desktop: cotas totais/ocupadas, parcela, data de início, nº de parcelas."""
    ocupadas, totais = _cotas_ocupadas(db, bid)
    b = db.fetchone("SELECT valor_parcela, valor_total, data_inicio FROM boloes WHERE id=?", (bid,))
    parcela = float(b["valor_parcela"] or 0) if b else 0.0
    total = float(b["valor_total"] or 0) if b else 0.0
    return {"cotasTotais": int(totais), "cotasOcupadas": int(ocupadas),
            "valorParcela": round(parcela, 2),
            "dataInicio": _data_inicio_iso(b["data_inicio"]) if b else "",
            "parcelasTotal": int(round(total / parcela)) if parcela > 0 else 0}


def _fila_ler_doc(doc):
    """Documento REST da fila -> dict simples. Aceita integerValue e
    doubleValue nos números (o site grava os dois conforme o valor)."""
    f = doc.get("fields", {})
    def s(nome):
        return (f.get(nome, {}).get("stringValue") or "").strip()
    def n(nome):
        v = f.get(nome, {})
        if "doubleValue" in v: return float(v["doubleValue"])
        if "integerValue" in v: return float(int(v["integerValue"]))
        return 0.0
    def i(nome):
        v = f.get(nome, {})
        if "integerValue" in v: return int(v["integerValue"])
        if "doubleValue" in v: return int(round(float(v["doubleValue"])))
        return None
    return {
        "doc_id": doc.get("name", "").split("/")[-1],
        "name": doc.get("name", ""),
        "update_time": doc.get("updateTime", ""),
        "tipo": s("tipo"), "status": s("status") or "pendente",
        "bolaoDocId": s("bolaoDocId"), "bolaoTitulo": s("bolaoTitulo"),
        "nome": s("nome"), "telefone": re.sub(r"\D", "", s("telefone")),
        "chavePix": s("chavePix"), "cotas": i("cotas") or 0,
        "participanteIdLocal": i("participanteIdLocal"),
        "valorPago": round(n("valorPago"), 2), "dataPagamento": s("dataPagamento"),
        "formaPagamento": s("formaPagamento"), "observacoes": s("observacoes"),
        "criadoEm": s("criadoEm"), "motivoRecusa": s("motivoRecusa"),
    }


def _digitos(s):
    return re.sub(r"\D", "", str(s or ""))


def _participantes_ativos(db, bid):
    return db.fetchall("SELECT id, nome, telefone, pessoa_id FROM participantes WHERE bolao_id=? AND ativo=1", (bid,))


def _fila_validar(db, item):
    """Confere um lançamento do site contra o banco local.
    Retorna (situacao, motivo, contexto); situacao é 'ok', 'ja_importado'
    ou 'conflito'. Conflito nunca é gravado sozinho: o admin decide."""
    tabela = "participantes" if item["tipo"] == "inscricao" else "pagamentos"
    if item["tipo"] not in ("inscricao", "pagamento"):
        return "conflito", f"tipo desconhecido ({item['tipo']!r})", {}
    if db.fetchone(f"SELECT id FROM {tabela} WHERE origem_doc_id=?", (item["doc_id"],)):
        return "ja_importado", "", {}

    b = db.fetchone("SELECT * FROM boloes WHERE firebase_doc_id=?", (item["bolaoDocId"],))
    if not b:
        return "conflito", f"bolão '{item['bolaoTitulo']}' não existe neste computador", {}
    if b["encerrado"]:
        return "conflito", f"bolão '{b['nome']}' está encerrado", {}
    bid = b["id"]; vt = float(b["valor_total"] or 0)
    ctx = {"bid": bid, "bolao_nome": b["nome"], "vt": vt}

    if item["valorPago"] < 0:
        return "conflito", "valor pago negativo", ctx

    if item["tipo"] == "pagamento":
        if item["valorPago"] <= 0:
            return "conflito", "pagamento sem valor", ctx
        pt = None
        if item["participanteIdLocal"]:
            pt = db.fetchone("SELECT id, nome FROM participantes WHERE id=? AND bolao_id=? AND ativo=1",
                             (item["participanteIdLocal"], bid))
        if not pt and item["telefone"]:
            achados = [r for r in _participantes_ativos(db, bid) if _digitos(r["telefone"]) == item["telefone"]]
            if len(achados) == 1:
                pt = achados[0]
        if not pt:
            return "conflito", f"{item['nome']} não foi encontrado(a) em '{b['nome']}'", ctx
        ctx["pid"] = pt["id"]; ctx["nome"] = pt["nome"]
        return "ok", "", ctx

    tel = item["telefone"]
    if not item["nome"]:
        return "conflito", "inscrição sem nome", ctx
    if len(tel) < 10 or len(tel) > 11:
        return "conflito", f"telefone '{tel}' inválido", ctx
    if vt <= 0:
        return "conflito", f"bolão '{b['nome']}' sem valor de cota", ctx
    if item["cotas"] < 1:
        return "conflito", "inscrição sem cotas", ctx
    # Telefones antigos estão gravados com formatação ("61-98408-2442"):
    # a comparação é sempre só pelos dígitos.
    pessoa = next((p for p in db.fetchall("SELECT * FROM pessoas ORDER BY id")
                   if _digitos(p["telefone"]) == tel), None)
    ja = next((r for r in _participantes_ativos(db, bid)
               if _digitos(r["telefone"]) == tel or (pessoa and r["pessoa_id"] == pessoa["id"])), None)
    if ja:
        return "conflito", f"{ja['nome']} já está inscrito(a) em '{b['nome']}'", ctx
    ocupadas, totais = _cotas_ocupadas(db, bid)
    if totais > 0 and ocupadas + item["cotas"] > totais:
        return "conflito", (f"'{b['nome']}' tem {totais - ocupadas} cota(s) livre(s) e a inscrição "
                            f"pede {item['cotas']}"), ctx
    ctx["pessoa_id"] = pessoa["id"] if pessoa else None
    ctx["nome"] = pessoa["nome"] if pessoa else item["nome"]
    return "ok", "", ctx


def _fila_obs_pagamento(item):
    forma = {"reserva": "pago com a reserva", "pix": "PIX", "dinheiro": "dinheiro"}.get(
        item["formaPagamento"], item["formaPagamento"])
    partes = ["Via site"] + ([forma] if forma else []) + ([item["observacoes"]] if item["observacoes"] else [])
    return " — ".join(partes)


def _fila_aplicar(conn, item, ctx):
    """Grava o lançamento no SQLite numa transação só (participante e
    pagamento juntos ou nada). origem_doc_id tem índice único: repetir
    a mesma importação não duplica."""
    data_pg = item["dataPagamento"] or date.today().strftime("%d/%m/%Y")
    try:
        mes_ref = datetime.strptime(data_pg, "%d/%m/%Y").strftime("%m/%Y")
    except ValueError:
        mes_ref = ""
    with conn:
        c = conn.cursor()
        if item["tipo"] == "inscricao":
            pessoa_id = ctx.get("pessoa_id")
            if pessoa_id is None:
                c.execute("INSERT INTO pessoas (nome,telefone,chave_pix) VALUES (?,?,?)",
                          (ctx["nome"], item["telefone"], item["chavePix"]))
                pessoa_id = c.lastrowid
            elif item["chavePix"]:
                c.execute("UPDATE pessoas SET chave_pix=? WHERE id=? AND (chave_pix IS NULL OR chave_pix='')",
                          (item["chavePix"], pessoa_id))
            pix = c.execute("SELECT chave_pix FROM pessoas WHERE id=?", (pessoa_id,)).fetchone()[0] or ""
            obs = "Inscrição via site" + (f" — {item['observacoes']}" if item["observacoes"] else "")
            c.execute(
                "INSERT INTO participantes (bolao_id,pessoa_id,nome,telefone,chave_pix,"
                "valor_esperado,observacoes,is_adm,origem_doc_id) VALUES (?,?,?,?,?,?,?,0,?)",
                (ctx["bid"], pessoa_id, ctx["nome"], item["telefone"], pix,
                 round(item["cotas"] * ctx["vt"], 2), obs, item["doc_id"]))
            pid = c.lastrowid
        else:
            pid = ctx["pid"]
        if item["valorPago"] > 0:
            c.execute(
                "INSERT INTO pagamentos (participante_id,bolao_id,mes_referencia,valor,"
                "data_pagamento,depositado,observacoes,origem_doc_id) VALUES (?,?,?,?,?,0,?,?)",
                (pid, ctx["bid"], mes_ref, item["valorPago"], data_pg,
                 _fila_obs_pagamento(item), item["doc_id"]))
    return pid


def _fila_listar():
    """Todos os itens da fila (paginado). Levanta exceção se falhar."""
    import urllib.request, urllib.parse, json
    docs, token = [], None
    while True:
        params = {"pageSize": "300"}
        if token: params["pageToken"] = token
        req = urllib.request.Request(FIREBASE_FILA_LANCAMENTOS + "?" + urllib.parse.urlencode(params),
                                     method="GET", headers=_firebase_headers())
        with urllib.request.urlopen(req, timeout=15) as r:
            dados = json.loads(r.read().decode("utf-8"))
        docs.extend(dados.get("documents", []))
        token = dados.get("nextPageToken")
        if not token:
            return docs


VERSAO_DESKTOP = "v9.6"

# v9.1: bolão da premiação escolhido no próprio formulário (padrão: nenhum).
PREM_SEM_BOLAO = "— Nenhum (só a loteria) —"


def _prem_itens_bolao(boloes):
    """Itens do combo de bolão da premiação: "Nenhum" + "Nome (ID: n)"."""
    return [PREM_SEM_BOLAO] + [f"{b['nome']} (ID: {b['id']})" for b in boloes]


def _caixa_saldos(conn):
    """v9.2: saldo da Caixa por loteria (entradas - saídas)."""
    s = {}
    for lot, tipo, v in conn.execute(
            "SELECT loteria, tipo, SUM(valor) FROM reserva_caixa GROUP BY loteria, tipo"):
        s[lot] = round(s.get(lot, 0) + (v or 0) * (1 if tipo == "ENTRADA" else -1), 2)
    return s


def _premios_pendentes_caixa(conn):
    """v9.2: premiações que ainda não foram decididas pra Caixa."""
    return conn.execute(
        "SELECT id, loteria, concurso, data_sorteio, valor_premio, descricao "
        "FROM premiacoes WHERE caixa_status='pendente' ORDER BY id").fetchall()


def _caixa_lancar_premio(conn, prem_id, usado=0.0, lot_usado=None, hoje=None):
    """v9.2: lança o prêmio na Caixa por Loteria numa transação só.
    usado > 0 = parte da Caixa (sobra de prêmio anterior) foi usada pra
    jogar esse concurso e ainda não tinha saído: grava a SAÍDA junto,
    pra o saldo ficar exato. Devolve False se já foi decidido antes."""
    hoje = (hoje or date.today()).strftime("%d/%m/%Y")
    with conn:
        r = conn.execute("SELECT loteria, concurso, valor_premio, caixa_status "
                         "FROM premiacoes WHERE id=?", (prem_id,)).fetchone()
        if not r or r[3] != "pendente":
            return False
        lot, conc, valor = r[0], (r[1] or "").strip(), r[2] or 0
        ref = f"{lot} {conc}".strip()
        sql = ("INSERT INTO reserva_caixa (bolao_id,loteria,tipo,valor,descricao,data_movimento,premiacao_id)"
               " VALUES (NULL,?,?,?,?,?,?)")
        if usado and usado > 0:
            conn.execute(sql, (lot_usado or lot, "SAÍDA", round(usado, 2),
                               f"Usado no jogo do prêmio {ref}", hoje, prem_id))
        conn.execute(sql, (lot, "ENTRADA", round(valor, 2), f"Prêmio {ref}", hoje, prem_id))
        conn.execute("UPDATE premiacoes SET caixa_status='lancado' WHERE id=?", (prem_id,))
    return True


CAIXA_STATUS_TXT = {"lancado": "✅ Na Caixa", "pendente": "⏳ Falta decidir",
                    "ignorado": "✖ Fora da Caixa", "antigo": "— antes da v9.2"}


def _caixa_desfazer_premio(conn, prem_id):
    """v9.3: desfaz o lançamento do prêmio na Caixa (apaga a entrada e a
    saída que ele criou) e volta a perguntar. Devolve quantos movimentos
    saíram da Caixa."""
    with conn:
        n = conn.execute("DELETE FROM reserva_caixa WHERE premiacao_id=?", (prem_id,)).rowcount
        conn.execute("UPDATE premiacoes SET caixa_status='pendente' WHERE id=?", (prem_id,))
    return n


def _premios_mesmo_concurso(conn, prem_id):
    """v9.3: outras premiações da mesma loteria e concurso (possível repetição)."""
    r = conn.execute("SELECT loteria, concurso FROM premiacoes WHERE id=?", (prem_id,)).fetchone()
    if not r or not (r[1] or "").strip():
        return []
    return conn.execute("SELECT id, valor_premio, data_registro FROM premiacoes "
                        "WHERE loteria=? AND concurso=? AND id<>? ORDER BY id",
                        (r[0], r[1].strip(), prem_id)).fetchall()


def _caixa_ignorar_premio(conn, prem_id):
    """v9.2: prêmio que não entra na Caixa (não pergunta mais)."""
    with conn:
        conn.execute("UPDATE premiacoes SET caixa_status='ignorado' "
                     "WHERE id=? AND caixa_status='pendente'", (prem_id,))


def _prem_bolao_id(item):
    """Item do combo -> id do bolão (None = sem bolão)."""
    m = re.search(r"\(ID: (\d+)\)$", item or "")
    return int(m.group(1)) if m else None


def _sem_acento(s):
    """Texto pra comparar em buscas: sem acento, minúsculo e sem espaço
    nas pontas. "JÉSSICA " -> "jessica"."""
    import unicodedata
    s = unicodedata.normalize("NFD", str(s or ""))
    return "".join(c for c in s if unicodedata.category(c) != "Mn").lower().strip()


def _sugestao_adm(db):
    """Nome, telefone e se paga do administrador no último bolão que tinha
    um configurado, pra já vir preenchido na criação do próximo."""
    b = db.fetchone("SELECT adm_nome, adm_paga FROM boloes"
                    " WHERE TRIM(COALESCE(adm_nome,''))<>'' ORDER BY id DESC LIMIT 1")
    if not b:
        return {"nome": "", "telefone": "", "paga": 0}
    nome = b["adm_nome"].strip()
    p = db.fetchone("SELECT ps.telefone FROM participantes pt JOIN pessoas ps ON ps.id=pt.pessoa_id"
                    " WHERE pt.is_adm=1 AND COALESCE(ps.telefone,'')<>'' ORDER BY pt.id DESC LIMIT 1")
    tel = p["telefone"] if p else ""
    if not tel:
        # só sugere pelo nome se não houver dúvida de quem é
        iguais = [r for r in db.fetchall("SELECT nome, telefone FROM pessoas")
                  if r["telefone"] and _sem_acento(r["nome"]) == _sem_acento(nome)]
        tel = iguais[0]["telefone"] if len(iguais) == 1 else ""
    return {"nome": nome, "telefone": tel, "paga": int(b["adm_paga"] or 0)}


def _num_site(v, inteiro=False):
    """Número vindo do Firestore (texto, int ou float); 0 se não der."""
    try:
        n = float(str(v).replace(",", ".")) if v not in (None, "") else 0.0
    except (TypeError, ValueError):
        return 0
    n = max(0.0, n)
    return int(n) if inteiro else round(n, 2)


def _adm_do_site(conn, it, total_cotas, vtot, vpar):
    """v9.5: participação do administrador escolhida na janela do site
    (admParticipa: nao | isento | paga). Nome e telefone vêm do último
    bolão com administrador (_sugestao_adm), como na criação aqui."""
    modo = (it.get("admParticipa") or "nao").strip()
    if modo not in ("isento", "paga"):
        return None

    class _Db:
        def fetchone(self, q, a=()):
            cur = conn.execute(q, a)
            r = cur.fetchone()
            return dict(zip([d[0] for d in cur.description], r)) if r else None

        def fetchall(self, q, a=()):
            cur = conn.execute(q, a)
            cols = [d[0] for d in cur.description]
            return [dict(zip(cols, r)) for r in cur.fetchall()]

    sug = _sugestao_adm(_Db())
    if not sug["nome"]:
        return None
    if modo == "isento" or not sug["telefone"] or vtot <= 0:
        # pagando sem telefone conhecido: entra como isento e avisa na descrição
        return {"nome": sug["nome"], "paga": 0, "faltou_pagante": modo == "paga"}
    cotas = max(1, _num_site(it.get("admCotas") or 1, inteiro=True))
    if total_cotas:
        cotas = min(cotas, total_cotas)
    esperado = round(cotas * vtot, 2)
    pago = {"parcela": round(cotas * vpar, 2), "tudo": esperado}.get(it.get("admPagou") or "nada", 0)
    return {"nome": sug["nome"], "paga": 1, "telefone": sug["telefone"], "cotas": cotas,
            "valor_pago": min(pago, esperado)}


def _boloes_site_para_local(conn, itens, hoje=None):
    """v9.4/v9.5: bolões criados no admin do site (campo criadoNoSite) entram
    sozinhos aqui, com tudo o que a janela do site pediu: total de cotas,
    valor por participante, parcela, data de início, descrição e a
    participação do administrador. Já ligado (mesmo firebase_doc_id):
    só completa o que aqui ainda está vazio (nunca sobrescreve o que foi
    digitado aqui). Mesmo nome sem ligação: só liga. Senão: cria o bolão
    (sem trocar o bolão ativo do topo). Retorna a lista de nomes criados."""
    hoje = hoje or date.today()
    criados = []
    with conn:
        c = conn.cursor()
        for it in itens:
            doc_id = (it.get("doc_id") or "").strip()
            titulo = (it.get("titulo") or "").strip()
            if not doc_id or not titulo:
                continue
            total_cotas = _num_site(it.get("cotasTotais"), inteiro=True)
            vtot = _num_site(it.get("valorPorCota"))
            vpar = _num_site(it.get("valorParcela")) or vtot
            di_iso = _data_inicio_iso(it.get("dataInicio"))
            data_inicio = (datetime.strptime(di_iso, "%Y-%m-%d").strftime("%d/%m/%Y")
                           if di_iso else hoje.strftime("%d/%m/%Y"))
            descricao = (it.get("descricao") or "").strip()

            ligado = c.execute("SELECT id, num_participantes, valor_total, valor_parcela, "
                               "COALESCE(descricao,'') FROM boloes WHERE firebase_doc_id=?",
                               (doc_id,)).fetchone()
            if ligado:
                bid, np_, vt_, vp_, desc_ = ligado
                if total_cotas and not (np_ or 0):
                    c.execute("UPDATE boloes SET num_participantes=? WHERE id=?", (total_cotas, bid))
                if vtot and not (vt_ or 0):
                    # v9.4 punha o valor da cota na parcela e deixava o total em 0
                    c.execute("UPDATE boloes SET valor_total=? WHERE id=?", (vtot, bid))
                    if not (vp_ or 0) or round(vp_ or 0, 2) == vtot:
                        c.execute("UPDATE boloes SET valor_parcela=? WHERE id=?", (vpar, bid))
                if descricao and desc_.strip() in ("", "Criado no admin do site"):
                    c.execute("UPDATE boloes SET descricao=? WHERE id=?", (descricao, bid))
                continue
            r = c.execute("SELECT id, COALESCE(firebase_doc_id,'') FROM boloes "
                          "WHERE LOWER(TRIM(nome))=LOWER(?) ORDER BY id DESC", (titulo,)).fetchone()
            if r:
                if not r[1]:
                    c.execute("UPDATE boloes SET firebase_doc_id=? WHERE id=?", (doc_id, r[0]))
                continue
            loteria = LOTERIA_WEB_PARA_DESKTOP.get(it.get("loteria") or "mega", "Mega-Sena")
            adm = _adm_do_site(conn, it, total_cotas, vtot, vpar)
            if adm and adm.get("faltou_pagante"):
                descricao = (descricao + "\n" if descricao else "") + \
                    "Administrador marcado como pagante no site: confira em Config. ADM."
            c.execute("INSERT INTO boloes (nome,loteria,data_inicio,num_participantes,valor_total,"
                      "valor_parcela,descricao,status,adm_nome,adm_paga,firebase_doc_id) "
                      "VALUES (?,?,?,?,?,?,?,'INATIVO',?,?,?)",
                      (titulo, loteria, data_inicio, total_cotas, vtot, vpar,
                       descricao or "Criado no admin do site",
                       adm["nome"] if adm else "", 1 if adm and adm["paga"] else 0, doc_id))
            bid = c.lastrowid
            if adm and adm["paga"]:
                ps = c.execute("SELECT id,nome,chave_pix FROM pessoas WHERE telefone=?",
                               (adm["telefone"],)).fetchone()
                if ps:
                    pessoa_id, nome, pix = ps[0], ps[1], ps[2] or ""
                else:
                    nome, pix = adm["nome"], ""
                    c.execute("INSERT INTO pessoas (nome,telefone,chave_pix) VALUES (?,?,'')",
                              (nome, adm["telefone"]))
                    pessoa_id = c.lastrowid
                c.execute("INSERT INTO participantes (bolao_id,pessoa_id,nome,telefone,chave_pix,"
                          "valor_esperado,observacoes,is_adm) VALUES (?,?,?,?,?,?,'',1)",
                          (bid, pessoa_id, nome, adm["telefone"], pix, round(adm["cotas"] * vtot, 2)))
                if adm["valor_pago"] > 0:
                    c.execute("INSERT INTO pagamentos (participante_id,bolao_id,mes_referencia,valor,"
                              "data_pagamento,depositado,observacoes) VALUES (?,?,?,?,?,0,?)",
                              (c.lastrowid, bid, hoje.strftime("%m/%Y"), adm["valor_pago"],
                               hoje.strftime("%d/%m/%Y"), "Pagamento do administrador na criação do bolão"))
            criados.append(titulo)
    return criados


def _valor_firestore(v):
    """Valor simples de um campo do Firestore REST (texto ou número)."""
    for k in ("stringValue", "integerValue", "doubleValue"):
        if k in v:
            return v[k]
    return None


def _listar_boloes_criados_no_site():
    """v9.4: lê do Firestore os bolões com criadoNoSite=true (só os campos
    necessários, paginado). Levanta exceção em erro de rede/login."""
    import urllib.request, urllib.parse, json
    itens, token = [], None
    campos = ["titulo", "loteria", "valorPorCota", "criadoNoSite", "cotasTotais", "valorParcela",
              "dataInicio", "descricao", "admParticipa", "admCotas", "admPagou"]
    while True:
        q = [("pageSize", "300")] + [("mask.fieldPaths", f) for f in campos]
        if token:
            q.append(("pageToken", token))
        req = urllib.request.Request(FIREBASE_BASE + "?" + urllib.parse.urlencode(q),
                                     method="GET", headers=_firebase_headers())
        with urllib.request.urlopen(req, timeout=15) as r:
            dados = json.loads(r.read().decode("utf-8"))
        for d in dados.get("documents", []):
            f = d.get("fields", {})
            if not f.get("criadoNoSite", {}).get("booleanValue"):
                continue
            v = f.get("valorPorCota", {})
            itens.append({
                "doc_id": d["name"].split("/")[-1],
                "titulo": f.get("titulo", {}).get("stringValue", ""),
                "loteria": f.get("loteria", {}).get("stringValue", "mega"),
                "valorPorCota": v.get("doubleValue", v.get("integerValue", 0)),
                # v9.5: o resto do que a janela do site pede
                **{k: _valor_firestore(f.get(k, {})) for k in
                   ("cotasTotais", "valorParcela", "dataInicio", "descricao",
                    "admParticipa", "admCotas", "admPagou")},
            })
        token = dados.get("nextPageToken")
        if not token:
            return itens


def _criar_bolao(conn, bolao, adm=None, hoje=None):
    """Cria o bolão, deixa ele como o ativo e registra a participação do
    administrador, numa transação só (se algo falhar, nada fica gravado).

    adm: None = não participa;
         {"nome", "paga": 0} = isento. Fica só na configuração do bolão,
           como sempre foi (as telas já mostram e contam 1 cota pra ele);
         {"nome", "paga": 1, "telefone", "cotas", "valor_pago"} = também
           entra como participante e, se valor_pago > 0, com o pagamento."""
    hoje = hoje or date.today()
    with conn:
        c = conn.cursor()
        c.execute("UPDATE boloes SET status='INATIVO'")
        c.execute("INSERT INTO boloes (nome,loteria,data_inicio,num_participantes,valor_total,"
                  "valor_parcela,descricao,status,adm_nome,adm_paga) VALUES (?,?,?,?,?,?,?,'ATIVO',?,?)",
                  (bolao["nome"], bolao["loteria"], bolao["data_inicio"], bolao["num_participantes"],
                   bolao["valor_total"], bolao["valor_parcela"], bolao["descricao"],
                   adm["nome"] if adm else "", 1 if adm and adm["paga"] else 0))
        bid = c.lastrowid
        if adm and adm["paga"]:
            ps = c.execute("SELECT id,nome,chave_pix FROM pessoas WHERE telefone=?",
                           (adm["telefone"],)).fetchone()
            if ps:
                pessoa_id, nome, pix = ps[0], ps[1], ps[2] or ""
            else:
                nome, pix = adm["nome"], ""
                c.execute("INSERT INTO pessoas (nome,telefone,chave_pix) VALUES (?,?,'')",
                          (nome, adm["telefone"]))
                pessoa_id = c.lastrowid
            c.execute("INSERT INTO participantes (bolao_id,pessoa_id,nome,telefone,chave_pix,"
                      "valor_esperado,observacoes,is_adm) VALUES (?,?,?,?,?,?,'',1)",
                      (bid, pessoa_id, nome, adm["telefone"], pix,
                       round(adm["cotas"] * bolao["valor_total"], 2)))
            if adm.get("valor_pago", 0) > 0:
                c.execute("INSERT INTO pagamentos (participante_id,bolao_id,mes_referencia,valor,"
                          "data_pagamento,depositado,observacoes) VALUES (?,?,?,?,?,0,?)",
                          (c.lastrowid, bid, hoje.strftime("%m/%Y"), adm["valor_pago"],
                           hoje.strftime("%d/%m/%Y"), "Pagamento do administrador na criação do bolão"))
    return bid


def _linha_adm_isento(bolao, adm_ja_listado):
    """Linha do administrador que não paga e não está cadastrado como
    participante (mesma regra do Início e da publicação no site), ou None.
    id=None: não existe cadastro, então não abre ficha nem pagamento."""
    nome = (bolao.get("adm_nome") or "").strip()
    if not nome or bolao.get("adm_paga") or adm_ja_listado:
        return None
    return {"id": None, "nome": nome, "telefone": "-", "cotas": 1, "pago": 0,
            "ve": 0, "saldo": 0, "status_label": "Não Paga", "tag": "quitado",
            "isento": True}


def _texto_total_participantes(dados):
    """"56 (55 pagam)" quando há alguém isento; senão só o total."""
    pagam = sum(1 for d in dados if not d.get("isento"))
    return str(len(dados)) if pagam == len(dados) else f"{len(dados)} ({pagam} pagam)"


def _saques_em_aberto(fetchone, bolao_id):
    """Soma dos saques emergenciais que ainda faltam repor. O que já foi
    devolvido (reposto=1) voltou pra conta e não desconta mais do saldo."""
    r = fetchone("SELECT SUM(valor) as t FROM saques_emergenciais"
                 " WHERE bolao_id=? AND COALESCE(reposto,0)=0", (bolao_id,))
    return (r["t"] if r else 0) or 0


FIREBASE_DESKTOP_STATUS = (
    "https://firestore.googleapis.com/v1/projects/mega-sena-sistema"
    "/databases/(default)/documents/meta/desktop_status"
)


def _agora_utc_iso():
    from datetime import timezone
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _desktop_status_gravar(campos):
    """Grava só os campos informados de meta/desktop_status (o site mostra
    se o desktop está aberto e quando sincronizou). Levanta exceção se falhar."""
    import urllib.request, urllib.parse, json
    def val(v):
        if isinstance(v, bool): return {"booleanValue": v}
        if isinstance(v, int): return {"integerValue": str(v)}
        return {"stringValue": str(v)}
    campos = dict(campos, versao=VERSAO_DESKTOP)
    params = [("updateMask.fieldPaths", k) for k in campos]
    corpo = json.dumps({"fields": {k: val(v) for k, v in campos.items()}}).encode("utf-8")
    req = urllib.request.Request(FIREBASE_DESKTOP_STATUS + "?" + urllib.parse.urlencode(params),
                                 data=corpo, method="PATCH", headers=_firebase_headers())
    urllib.request.urlopen(req, timeout=15).close()


def _fila_mudar_status(item, status, extras=None, exigir_versao=True):
    """Muda o status de um item da fila. Com exigir_versao, só grava se o
    documento ainda for exatamente o que foi lido (o site pode ter
    cancelado nesse meio tempo). Retorna True se gravou."""
    import urllib.request, urllib.error, urllib.parse, json
    campos = {"status": status}
    campos.update(extras or {})
    params = [("updateMask.fieldPaths", k) for k in campos]
    if exigir_versao and item.get("update_time"):
        params.append(("currentDocument.updateTime", item["update_time"]))
    else:
        params.append(("currentDocument.exists", "true"))
    corpo = json.dumps({"fields": {k: {"stringValue": str(v)} for k, v in campos.items()}}).encode("utf-8")
    url = f"{FIREBASE_FILA_LANCAMENTOS}/{item['doc_id']}?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, data=corpo, method="PATCH", headers=_firebase_headers())
    try:
        with urllib.request.urlopen(req, timeout=15):
            return True
    except urllib.error.HTTPError as ex:
        if ex.code in (400, 404, 409, 412):
            return False
        raise


def _rsv_criar_pessoa_firestore(doc_id, nome, telefone, chave_pix, observacoes):
    """Cria uma pessoa nova em reservas_participantes, saldo inicial
    zero — síncrono, levanta exceção se não confirmar. Create-only
    (currentDocument.exists=false): nunca sobrescreve uma pessoa que já
    exista com o mesmo doc_id (ex.: mesmo nome+telefone já cadastrados
    do outro lado)."""
    pessoa_path = f"{FIREBASE_RESERVAS_BASE}/reservas_participantes/{doc_id}"
    writes = [{
        "update": {
            "name": pessoa_path,
            "fields": {
                "participanteId": {"stringValue": doc_id},
                "nome": {"stringValue": nome},
                "telefone": {"stringValue": telefone or ""},
                "chavePix": {"stringValue": chave_pix or ""},
                "observacoes": {"stringValue": observacoes or ""},
                "ativo": {"booleanValue": True},
                "saldoReserva": {"doubleValue": 0},
                "admin": {"booleanValue": True},
            }
        },
        "updateTransforms": [{"fieldPath": "dataAtualizacao", "setToServerValue": "REQUEST_TIME"}],
        "currentDocument": {"exists": False},
    }]
    _rsv_commit_atomico(writes)

def _rsv_atualizar_pessoa_firestore(doc_id, nome, telefone, chave_pix, observacoes):
    """Atualiza os dados cadastrais (não-financeiros) de uma pessoa já
    existente — PATCH parcial (updateMask), exige que o documento já
    exista (currentDocument.exists=true — nunca recria do zero por
    engano se o doc_id não bater mais). Síncrono, levanta exceção se
    não confirmar."""
    import urllib.request, urllib.error, json
    from datetime import datetime as _dt
    doc_url = (f"https://firestore.googleapis.com/v1/{FIREBASE_RESERVAS_BASE}"
               f"/reservas_participantes/{doc_id}")
    url = _firestore_patch_url(doc_url, ["nome", "telefone", "chavePix", "observacoes", "dataAtualizacao"],
                                exigir_existente=True)
    ts = _dt.utcnow().strftime("%Y-%m-%dT%H:%M:%S.000Z")
    corpo = json.dumps({"fields": {
        "nome": {"stringValue": nome},
        "telefone": {"stringValue": telefone or ""},
        "chavePix": {"stringValue": chave_pix or ""},
        "observacoes": {"stringValue": observacoes or ""},
        "dataAtualizacao": {"timestampValue": ts},
    }}).encode("utf-8")
    req = urllib.request.Request(url, data=corpo, method="PATCH", headers=_firebase_headers())
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            resp.read()
    except urllib.error.HTTPError as ex:
        corpo_erro = ex.read().decode("utf-8", "replace")[:500] if ex.fp else ""
        raise RuntimeError(f"HTTP {ex.code}: {corpo_erro}") from ex

# ─────────────────────────────────────────────
#  [IMPORTAR EXTRATO — REMOVIDA DE NOVO NA RODADA 59]
#  Reconstruída na Rodada 57 (extração position-aware, validada contra
#  um PDF real do Nubank, funcionava) — usuário decidiu que não quer
#  esse módulo, sem dar outro motivo além de não querer. Removidas as
#  funções módulo-level _extrato_normalizar_nome, _extrair_creditos_
#  pix_extrato, _extrato_match_participante, a aba "📥 Importar
#  Extrato" (self.tab_ext) e os métodos _build_ext/_ext_*. Também
#  revertido em SistemaBoloes.spec o hiddenimports/excludes do
#  pdfplumber (a lib só existia no build por causa dessa aba).
# ─────────────────────────────────────────────

# Critério ÚNICO usado em todo lugar do arquivo pra decidir se um
# reservas_movimentos.tipo conta como crédito ou débito no saldo.
# Antes cada função tinha o seu próprio critério (algumas comparação
# exata só com "CRÉDITO"/"DÉBITO", outras aceitando variantes antigas
# tipo "ENTRADA"/"DEPOSITO", uma delas com "SAIDA" que as outras não
# tinham) — hoje todo lançamento é sempre gravado como exatamente
# "CRÉDITO"/"DÉBITO", então na prática não fazia diferença, mas um
# registro legado/importado fora desse padrão faria o saldo da mesma
# pessoa divergir dependendo de qual tela você estava olhando.
TIPOS_CREDITO_RESERVA = ("CRÉDITO", "CREDITO", "ENTRADA", "DEPOSITO", "DEPÓSITO")
TIPOS_DEBITO_RESERVA  = ("DÉBITO", "DEBITO", "SAQUE", "USO", "SAIDA")

def _eh_credito_reserva(tipo):
    return (tipo or "").upper() in TIPOS_CREDITO_RESERVA

def _sql_in_tipos(tipos):
    """Monta a cláusula SQL "IN ('A','B',...)" a partir de uma tupla de
    strings fixas do próprio código (nunca entrada do usuário)."""
    return "(" + ",".join("'%s'" % t for t in tipos) + ")"

def _tipo_fb(tipo_db):
    t = (tipo_db or "").upper()
    if t in TIPOS_CREDITO_RESERVA: return "deposito"
    if t in ("DEBITO","DÉBITO","USO"): return "uso"
    return "saque"

def _data_br_para_iso(dt_br):
    """'DD/MM/AAAA' (padrão de entrada do desktop) -> 'AAAA-MM-DD'
    (formato do campo `data` do ledger no Firestore, igual ao que o
    site já usa via dataLocalISO()). Se não bater o formato esperado,
    devolve a string original sem tentar adivinhar — mais seguro que
    inventar uma data errada."""
    m = re.match(r"^(\d{2})/(\d{2})/(\d{4})$", (dt_br or "").strip())
    if not m: return dt_br
    d, mth, a = m.groups()
    return f"{a}-{mth}-{d}"

def _data_iso_para_br(dt_iso):
    """Inverso de _data_br_para_iso — usado ao puxar o ledger do
    Firestore de volta pro SQLite local (padrão DD/MM/AAAA)."""
    m = re.match(r"^(\d{4})-(\d{2})-(\d{2})$", (dt_iso or "").strip())
    if not m: return dt_iso
    a, mth, d = m.groups()
    return f"{d}/{mth}/{a}"

# Mapeamento explícito: nome do bolão → ID fixo no Firebase
# Edite aqui se precisar adicionar novos bolões
FIREBASE_BOLAO_IDS = {
    "mega da virada 2026":              "bolao_mega_da_virada_2026",
    "mega da virada amigos 2026":       "bolao_mega_da_virada_amigos_2026",
    "lotofacil da independencia":       "bolao_lotofacil_da_independencia",
    "quina de sao joao 2026":           "bolao_quina_de_sao_joao_2026",
    "quina de sao joao 2026 ii":        "bolao_quina_de_sao_joao_2026_ii",
    "mega-sena 30 anos":                "bolao_mega_sena_30_anos",
    "mega sena 30 anos":                "bolao_mega_sena_30_anos",
}
# As chaves são sempre comparadas sem acento (ver _norm() em
# _bolao_doc_id() abaixo), então uma variante acentuada aqui nunca seria
# encontrada — não precisa duplicar "independencia"/"independência".



def _bolao_doc_id(titulo):
    """Retorna o ID fixo do Firebase para o bolão.
    Primeiro tenta o mapeamento explícito; se não achar, gera pelo slug."""
    import unicodedata, re as _re
    def _norm(s):
        s = unicodedata.normalize("NFD", s.lower())
        return "".join(c for c in s if unicodedata.category(c) != "Mn").strip()
    chave = _norm(titulo)
    if chave in FIREBASE_BOLAO_IDS:
        return FIREBASE_BOLAO_IDS[chave]
    # Fallback: slug sem artigos curtos
    s = unicodedata.normalize("NFD", titulo)
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    s = _re.sub(r"[^a-zA-Z0-9]+", "_", s).strip("_").lower()
    return "bolao_" + s


def _firebase_listar_docs():
    """Lista todos os documentos da coleção participantes."""
    import urllib.request, urllib.error, json
    try:
        req = urllib.request.Request(FIREBASE_BASE, method="GET",
              headers={"Accept":"application/json"})
        with urllib.request.urlopen(req, timeout=10) as r:
            dados = json.loads(r.read().decode("utf-8"))
            return dados.get("documents", [])
    except:
        return []

def _firebase_buscar_doc_por_titulo(titulo):
    """Busca o name do documento que tem o título informado. Retorna None se não achar."""
    docs = _firebase_listar_docs()
    for doc in docs:
        fields = doc.get("fields", {})
        t = fields.get("titulo", {}).get("stringValue", "")
        if t.strip().lower() == titulo.strip().lower():
            return doc.get("name", "")  # ex: "projects/.../documents/participantes/bolao_abc"
    return None

def _cotas_num(q):
    q = float(q or 1)
    return int(round(q)) if abs(q - round(q)) < 1e-9 else round(q, 2)


def _participante_firestore(p):
    """Um participante no formato REST do documento do bolão."""
    campos = {
        "nome":            {"stringValue": str(p.get("nome",""))},
        "telefone":        {"stringValue": re.sub(r"\D", "", str(p.get("telefone") or ""))},
        "valorPago":       {"doubleValue": float(p.get("valorPago",0))},
        "situacao":        {"stringValue": str(p.get("situacao","em_andamento"))},
        "quantidadeCotas": _firestore_python_para_valor(_cotas_num(p.get("quantidadeCotas", 1))),
        "dataCadastro":    {"stringValue": str(p.get("dataCadastro",""))},
        "historicoPagamentos": _firestore_python_para_valor(p.get("historicoPagamentos") or []),
    }
    # v8.3: valor esperado exato (cota fracionada) e cessões da pessoa
    if p.get("valorEsperado") is not None:
        campos["valorEsperado"] = {"doubleValue": float(p["valorEsperado"])}
    if p.get("cessoes"):
        campos["cessoes"] = _firestore_python_para_valor(p["cessoes"])
    # v8.0: id local, pra o site apontar exatamente quem pagou a parcela
    if p.get("id"):
        campos["idLocal"] = {"integerValue": str(int(p["id"]))}
    return {"mapValue": {"fields": campos}}


def _extras_firestore(extras):
    if not extras:
        return {}
    return {
        "cotasTotais":   {"integerValue": str(int(extras["cotasTotais"]))},
        "cotasOcupadas": {"integerValue": str(int(extras["cotasOcupadas"]))},
        "valorParcela":  {"doubleValue": float(extras["valorParcela"])},
        "dataInicio":    {"stringValue": str(extras.get("dataInicio") or "")},
        "parcelasTotal": {"integerValue": str(int(extras.get("parcelasTotal") or 0))},
    }


def enviar_bolao_para_site(titulo, loteria, valor_cota,
                           data_limite, participantes, doc_id_fixo=None, extras=None):
    """
    Envia dados do bolão para o Firebase Firestore.

    doc_id_fixo: ID do documento já salvo localmente (ver coluna
    firebase_doc_id na tabela boloes). Quando informado, é sempre esse
    ID que é usado — mesmo que o título tenha mudado desde a última
    publicação. Sem isso, renomear um bolão gerava um ID novo (calculado
    a partir do título) e criava um documento duplicado no Firebase em
    vez de atualizar o existente.
    """
    import urllib.request, urllib.error, json
    from datetime import datetime as _dt

    # Monta o documento Firestore
    valores_part = [_participante_firestore(p) for p in participantes]

    documento = {
        "fields": {
            "titulo":      {"stringValue": titulo},
            "loteria":     {"stringValue": loteria},
            "valorPorCota":{"doubleValue": round(float(valor_cota), 2)},
            "dataLimite":  {"stringValue": data_limite},
            "admin":       {"booleanValue": True},
            "participantes": {
                "arrayValue": {"values": valores_part}
            }
        }
    }
    documento["fields"].update(_extras_firestore(extras))
    corpo = json.dumps(documento, ensure_ascii=False).encode("utf-8")
    headers = _firebase_headers()

    campos_doc = list(documento["fields"].keys())
    try:
        doc_id = doc_id_fixo or _bolao_doc_id(titulo)
        # Quando já existe um doc_id_fixo salvo, o bolão foi publicado
        # antes: exige que o documento ainda exista, pra não recriar um
        # bolão que o admin excluiu do site.
        url = _firestore_patch_url(f"{FIREBASE_BASE}/{doc_id}", campos_doc,
                                    exigir_existente=bool(doc_id_fixo))
        print(f"[Firebase] PATCH → {doc_id}")

        req = urllib.request.Request(url, data=corpo, method="PATCH", headers=headers)
        with urllib.request.urlopen(req, timeout=15) as resp:
            status = resp.status
            print(f"[Firebase] Status: {status}")
            if status == 200:
                print("✅ Bolão publicado com sucesso!")
                return {"sucesso": True, "status": status, "erro": None, "doc_id": doc_id}
            else:
                return {"sucesso": False, "status": status,
                        "erro": f"Status inesperado: {status}", "doc_id": doc_id}

    except urllib.error.HTTPError as e:
        corpo_erro = ""
        try: corpo_erro = e.read().decode("utf-8")
        except: pass
        if doc_id_fixo and e.code in (400, 404, 409) and "FAILED_PRECONDITION" in corpo_erro:
            erro = "Bolão foi excluído no site — não será recriado automaticamente."
            print(f"⚠️ {erro}")
            return {"sucesso": False, "status": e.code, "erro": erro,
                    "doc_id": doc_id_fixo, "excluido_no_site": True}
        erro = f"HTTP {e.code}: {e.reason} — {corpo_erro[:300]}"
        print(f"❌ {erro}")
        return {"sucesso": False, "status": e.code, "erro": erro, "doc_id": ""}

    except urllib.error.URLError as e:
        erro = f"Sem conexão: {e.reason}"
        print(f"❌ {erro}")
        return {"sucesso": False, "status": 0, "erro": erro, "doc_id": ""}

    except Exception as e:
        erro = f"Erro inesperado: {str(e)}"
        print(f"❌ {erro}")
        return {"sucesso": False, "status": 0, "erro": erro, "doc_id": ""}


# ─────────────────────────────────────────────
#  BUSCA_PARTICIPANTE (Rodada 60) — mitigação GRATUITA da exposição
#  pública da coleção "participantes" (achada na Rodada 56, cuja
#  correção "de verdade" via Cloud Function exige o plano pago Blaze,
#  que o usuário recusou). Sem custo, sem servidor próprio: Firestore
#  Security Rules já separam a permissão de "pegar 1 documento pelo ID"
#  (get) da de "listar/baixar a coleção inteira" (list) — são regras
#  DIFERENTES. Criando 1 documento por TELEFONE (não por bolão), dá pra
#  liberar get() pro público (a pessoa busca só o próprio telefone) e
#  bloquear list() de vez (ninguém baixa todo mundo de uma vez, nem
#  pelo console do navegador). Ver firestore.rules.
# ─────────────────────────────────────────────
FIREBASE_BUSCA_PARTICIPANTE = (
    "https://firestore.googleapis.com/v1/projects/mega-sena-sistema"
    "/databases/(default)/documents/busca_participante"
)

def _firestore_valor_para_python(v):
    """Decodifica UM valor do formato REST do Firestore (mapValue/
    arrayValue/stringValue/...) pra um valor Python simples. Só cobre
    os tipos que este projeto realmente grava (não é um decoder geral)."""
    if not isinstance(v, dict):
        return v
    if "stringValue" in v: return v["stringValue"]
    if "doubleValue" in v: return v["doubleValue"]
    if "integerValue" in v: return int(v["integerValue"])
    if "booleanValue" in v: return v["booleanValue"]
    if "arrayValue" in v:
        return [_firestore_valor_para_python(x) for x in v["arrayValue"].get("values", [])]
    if "mapValue" in v:
        return {k: _firestore_valor_para_python(x) for k, x in v["mapValue"].get("fields", {}).items()}
    return None

def _firestore_python_para_valor(v):
    """Inverso de _firestore_valor_para_python — Python simples pro
    formato REST do Firestore."""
    if isinstance(v, bool): return {"booleanValue": v}
    if isinstance(v, int): return {"integerValue": str(v)}
    if isinstance(v, float): return {"doubleValue": v}
    if isinstance(v, str): return {"stringValue": v}
    if isinstance(v, list):
        return {"arrayValue": {"values": [_firestore_python_para_valor(x) for x in v]}}
    if isinstance(v, dict):
        return {"mapValue": {"fields": {k: _firestore_python_para_valor(x) for k, x in v.items()}}}
    return {"nullValue": None}

def _hash_busca_participante(bolao_doc_id, p):
    """Fingerprint curto dos campos que realmente vão pro Firestore em
    busca_participante pra ESTE bolão — usado só pra decidir se vale a
    pena gastar 1 GET+1 PATCH com essa pessoa de novo (ver
    atualizar_busca_participante). Não é segurança, é cache."""
    import hashlib
    bruto = "|".join([
        bolao_doc_id, str(p.get("nome") or ""),
        str(p.get("situacao") or ""), str(p.get("quantidadeCotas") or 1),
        str(p.get("valorPago") or 0),
    ])
    return hashlib.sha1(bruto.encode("utf-8")).hexdigest()[:16]

def atualizar_busca_participante(bolao_doc_id, titulo, loteria, valor_cota, data_limite,
                                  participantes, ler_hash_fn=None, salvar_hash_fn=None,
                                  progresso_fn=None):
    """Atualiza busca_participante/{telefone} pra cada participante da
    lista — um documento por PESSOA (chave = telefone só dígitos), com
    a lista de bolões que ela participa. Remove/substitui a entrada
    antiga do MESMO bolão antes de adicionar a nova, pra não duplicar em
    republicações/edições. Devolve a lista de nomes que falharam (vazia
    se tudo OK).

    ler_hash_fn(participante_id)/salvar_hash_fn(participante_id, hash):
    acesso opcional a um "fingerprint" salvo no SQLite local do que foi
    mandado da última vez pra ESTE bolão (ver _hash_busca_participante).
    Achado real do usuário (Rodada 71): sem isso, esta função fazia 1 GET
    + 1 PATCH no Firestore pra CADA participante, TODA vez que o
    programa fechava (a sincronização automática passou a chamar esta
    função na Rodada 70) — com bolões de 40+ pessoas, isso sozinho virou
    minutos de espera visível, mesmo quando ninguém tinha mudado nada
    desde o fechamento anterior. Com as funções informadas, participantes
    cujo fingerprint não mudou são pulados sem nenhuma chamada de rede.

    progresso_fn(indice, total, pulou): chamado a cada participante
    processado (sincronizado ou pulado) — mesmo achado do usuário: essa
    etapa era TOTALMENTE silenciosa na tela de fechamento, sem nenhum
    jeito de saber se estava travada ou só sendo lenta."""
    import urllib.request, urllib.error, json
    erros = []
    total = len(participantes)
    for i, p in enumerate(participantes):
        tel = re.sub(r"\D", "", p.get("telefone") or "")
        if not tel:
            if progresso_fn:
                try: progresso_fn(i + 1, total, True)
                except Exception: pass
            continue  # sem telefone não tem como essa pessoa ser encontrada por essa busca
        pid = p.get("id")
        novo_hash = _hash_busca_participante(bolao_doc_id, p)
        if ler_hash_fn is not None and pid is not None:
            try:
                if ler_hash_fn(pid) == novo_hash:
                    if progresso_fn:
                        try: progresso_fn(i + 1, total, True)
                        except Exception: pass
                    continue  # nada mudou pra essa pessoa nesse bolão desde o ultimo sync
            except Exception:
                pass  # qualquer erro na leitura do cache => sincroniza normal, por seguranca
        doc_url = f"{FIREBASE_BUSCA_PARTICIPANTE}/{tel}"
        try:
            atual = {}
            req = urllib.request.Request(doc_url, method="GET", headers=_firebase_headers())
            try:
                with urllib.request.urlopen(req, timeout=15) as resp:
                    atual = json.loads(resp.read().decode("utf-8")).get("fields", {})
            except urllib.error.HTTPError as e:
                if e.code != 404:
                    raise

            boloes_atuais = _firestore_valor_para_python(atual["boloes"]) if "boloes" in atual else []
            if not isinstance(boloes_atuais, list):
                boloes_atuais = []
            boloes_atuais = [b for b in boloes_atuais if isinstance(b, dict) and b.get("bolaoId") != bolao_doc_id]
            boloes_atuais.append({
                "bolaoId": bolao_doc_id, "titulo": titulo, "loteria": loteria,
                "valorPorCota": round(float(valor_cota), 2), "dataLimite": data_limite or "",
                "situacao": p.get("situacao") or "em_andamento",
                "quantidadeCotas": _cotas_num(p.get("quantidadeCotas") or 1),
                "valorPago": float(p.get("valorPago") or 0),
            })

            doc = {"fields": {
                "nome": {"stringValue": p.get("nome") or ""},
                "boloes": _firestore_python_para_valor(boloes_atuais),
            }}
            corpo = json.dumps(doc, ensure_ascii=False).encode("utf-8")
            url_patch = _firestore_patch_url(doc_url, ["nome", "boloes"])
            req2 = urllib.request.Request(url_patch, data=corpo, method="PATCH", headers=_firebase_headers())
            with urllib.request.urlopen(req2, timeout=15) as resp2:
                if resp2.status != 200:
                    erros.append(p.get("nome") or tel)
                elif salvar_hash_fn is not None and pid is not None:
                    try: salvar_hash_fn(pid, novo_hash)
                    except Exception: pass  # cache nao e critico, so IO de rede acima
        except Exception as ex:
            print(f"[busca_participante] erro em {p.get('nome')}: {ex}")
            erros.append(p.get("nome") or tel)
        if progresso_fn:
            try: progresso_fn(i + 1, total, False)
            except Exception: pass
    return erros


def remover_bolao_do_site(titulo, doc_id_fixo=None):
    """Remove o documento do bolão do Firebase.

    doc_id_fixo: ID salvo localmente (firebase_doc_id) — usado direto
    quando disponível. Sem ele, cai no fallback de buscar pelo título
    atual, que falha se o bolão foi renomeado desde a última publicação
    (o Firestore ainda tem o título antigo)."""
    import urllib.request, urllib.error

    try:
        if doc_id_fixo:
            doc_id = doc_id_fixo
        else:
            doc_name = _firebase_buscar_doc_por_titulo(titulo)
            if not doc_name:
                return {"sucesso": False, "erro": f"Bolão '{titulo}' não encontrado no site."}
            doc_id = doc_name.split("/")[-1]
        # URL completa para DELETE no Firestore REST API
        url = (
            f"https://firestore.googleapis.com/v1/projects/mega-sena-sistema"
            f"/databases/(default)/documents/participantes/{doc_id}"
        )
        req = urllib.request.Request(url, method="DELETE",
              headers=_firebase_headers())
        with urllib.request.urlopen(req, timeout=10) as resp:
            print(f"[Firebase] Documento {doc_id} removido. Status: {resp.status}")
            return {"sucesso": True, "doc_id": doc_id}

    except urllib.error.HTTPError as e:
        erro = f"HTTP {e.code}: {e.reason}"
        return {"sucesso": False, "erro": erro}
    except Exception as e:
        return {"sucesso": False, "erro": str(e)}


# ─── Exemplo de teste (mude False → True para testar isoladamente) ──
if False:
    r = enviar_bolao_para_site(
        titulo       = "Bolão Mega-Sena Junho 2026",
        loteria      = "mega",
        valor_cota   = 500,
        data_limite  = "2026-06-20",
        participantes= [
            {"nome": "João Silva",  "valorPago": 500, "situacao": "quitado"},
            {"nome": "Maria Souza", "valorPago": 0,   "situacao": "em_andamento"},
        ]
    )
    print("Resultado:", r)


# ═══════════════════════════════════════════════════════════════
#  APLICAÇÃO
# ═══════════════════════════════════════════════════════════════
class BolaoApp:
    def __init__(self, root):
        self.root = root
        self.root.title("Sistema de Gestão de Bolões PRO v8.4")
        self.root.geometry("1300x800")
        self.root.minsize(1050, 680)
        self.root.configure(bg=CORES["header_bg"])
        # Ícone próprio (mesma arte do PWA/site) — sem isso o Windows usa
        # o ícone padrão do Tk (a penas), que o usuário reportou como
        # ruim. Não pode travar o app se o arquivo não existir por algum
        # motivo (ex.: alguém rodando o .py direto sem o .ico ao lado).
        try:
            self.root.iconbitmap(_resource_path("app_icon.ico"))
        except Exception:
            pass

        self.db  = Database()
        self.bkp = BackupManager()
        self.bid  = tk.IntVar(value=0)

        self._build_header()
        self._build_status_bar()
        self._build_tabs()
        self._load_boloes_combo()
        self.root.protocol("WM_DELETE_WINDOW", self._on_close)

        # Pede a senha do Firebase logo na entrada (em vez de só no
        # fechamento): a senha fica em memoria pro resto da sessao e o
        # fechamento sincroniza direto, sem popup de senha no meio do caminho.
        self.root.after(400, self._login_inicial)

    def _status(self, texto, cor="#90caf9"):
        """Atualiza a barra de status no rodapé da janela principal — o
        usuário pediu pra ver o que o sistema está fazendo ao abrir, em vez
        de tudo acontecer em silêncio (erros iam parar num print() que não
        aparece no .exe empacotado sem console)."""
        try:
            self._status_lbl.configure(text=texto, fg=cor)
            self.root.update_idletasks()
        except Exception:
            pass

    def _log(self, acao, detalhes):
        """Registra uma ação destrutiva/irreversível no log de auditoria
        (excluir, unificar) — antes não existia nenhum rastro depois da
        caixinha de confirmação, sem jeito de saber depois "quando/o que
        mudou" pra resolver uma dúvida com participante ou desfazer um
        engano. Nunca deve travar a ação principal por causa de uma
        falha em gravar o log — por isso o try/except aqui dentro, não
        em cada chamador."""
        try:
            self.db.execute(
                "INSERT INTO log_auditoria (data_hora, acao, detalhes) VALUES (?,?,?)",
                (datetime.now().strftime("%d/%m/%Y %H:%M:%S"), acao, detalhes))
        except Exception:
            pass

    def _login_inicial(self):
        """Autentica no Firebase assim que a janela principal abre."""
        self._status("🔄 Conectando ao Firebase...")
        try:
            _firebase_login()
        except Exception as ex:
            self._status("❌ Não entrou no Firebase — sincronização adiada", cor="#ff6b6b")
            messagebox.showwarning("Login Firebase",
                "Não foi possível entrar no Firebase agora:\n\n" + str(ex) +
                "\n\nVocê pode continuar usando o sistema normalmente; a "
                "sincronização com o site vai pedir a senha novamente mais tarde.")
            return
        # Premiações continua no modelo de fila (fora do escopo da
        # sincronização ao vivo — ver _importar_premiacoes_pendentes_web).
        self._importar_premiacoes_pendentes_web()
        # v9.4: bolões criados no admin do site entram aqui sozinhos
        self._importar_boloes_do_site()
        # Reservas: sincronização ao vivo (Rodada 118) — sem fila, sem
        # cooldown, sem botão manual. O laço em segundo plano cuida de
        # tudo sozinho a partir daqui.
        self._rsv_sync_loop_iniciar()
        # Inscrições e parcelas lançadas no admin web (v8.0)
        self._fila_loop_iniciar()
        # v8.5: marca de alerta de saldo baixo de quem já depositou antes
        import threading as _th
        _th.Thread(target=lambda: print("Alerta de saldo baixo: marca gravada para",
                                        _rsv_qualificar_alertas_pendentes(), "pessoa(s)"),
                   daemon=True).start()
        # Achado real do usuário: a barra de status geral (rodapé) ficava
        # presa em "Conectando ao Firebase..." pra sempre depois de um
        # login bem-sucedido — nada daqui pra baixo atualizava mais ela
        # (o indicador de verdade da sincronização de reservas é outro,
        # só da aba Reservas, _pub_status_rsv). Sem isso, parecia
        # travado mesmo com tudo funcionando normalmente por trás.
        self._status("✅ Conectado ao Firebase")
        self.root.after(4000, lambda: self._status(""))

    def _rsv_sync_loop_iniciar(self):
        """Inicia o laço de verificação em segundo plano das reservas —
        roda sozinho enquanto o app estiver aberto, sem precisar clicar
        em nada. Acorda a cada ~7s (e também na hora de qualquer
        gravação local bem-sucedida, e ao focar a janela de novo),
        confere só o contador global (meta/reservas_version — leitura
        barata) e, se mudou desde a última vez, busca o estado completo
        (todas as pessoas + o ledger de cada uma) e reconcilia o SQLite
        local, que agora é só um espelho, nunca mais a fonte de
        verdade. Pedido do usuário: "atualize automaticamente... não
        quero interação pra atualização"."""
        import threading
        self._rsv_sync_stop = threading.Event()
        self._rsv_sync_poke = threading.Event()
        self._rsv_sync_ultima_versao = None
        self._rsv_reconferindo = False
        self._rsv_ultima_divergencia = ""
        # Carimbo de dataAtualizacao remoto já conhecido de cada pessoa
        # (solução definitiva 07/11 contra estouro de cota) — permite ao
        # laço de fundo (thread separada) saber quem NÃO mudou sem
        # precisar tocar no SQLite por lá (sqlite3/Tkinter só na thread
        # principal). Só esse dict é lido/escrito pelas 2 threads; é um
        # dict simples de strings, leitura/escrita atômica o bastante
        # pra esse uso (mesmo padrão já aceito em _rsv_sync_ultima_versao).
        self._rsv_local_data_atualizacao = {
            row["firebase_doc_id"]: row["firebase_ts_ledger_completo"]
            for row in self.db.fetchall(
                "SELECT firebase_doc_id, firebase_ts_ledger_completo FROM reservas_pessoas "
                "WHERE firebase_doc_id IS NOT NULL")
        }

        def _loop():
            while not self._rsv_sync_stop.is_set():
                self._rsv_sync_poke.wait(timeout=20)
                self._rsv_sync_poke.clear()
                if self._rsv_sync_stop.is_set():
                    break
                try:
                    self._rsv_sync_verificar_e_puxar()
                except Exception as ex:
                    erro_txt = str(ex)[:300]
                    self.root.after(0, lambda e=erro_txt: (
                        self._log("Falha no laço de sincronização de reservas", e),
                        self._rsv_status_erro()))

        threading.Thread(target=_loop, daemon=True).start()
        self._rsv_sync_poke.set()  # primeira checagem imediata, sem esperar os 7s
        self.root.bind("<FocusIn>", lambda e: self._rsv_sync_poke_agora())

    def _rsv_sync_poke_agora(self):
        """Acorda o laço de sincronização na hora — chamado depois de
        qualquer gravação local bem-sucedida (ou ao focar a janela de
        novo), pra não esperar até 7 segundos pra refletir o que acabou
        de mudar."""
        try:
            self._rsv_sync_poke.set()
        except Exception:
            pass

    def _rsv_sync_verificar_e_puxar(self):
        """Roda na thread de fundo. Primeiro só o contador (1 leitura
        barata); se não mudou desde a última vez, não gasta mais nada.
        Se mudou, busca o estado completo e manda reconciliar na thread
        principal (sqlite3/Tkinter só podem ser mexidos lá)."""
        versao = _rsv_buscar_versao_sentinela()
        if versao == self._rsv_sync_ultima_versao:
            self.root.after(0, self._rsv_status_sincronizado)
            return
        pessoas, movimentos_por_pessoa, _ = _rsv_buscar_estado_atual(self._rsv_local_data_atualizacao)
        self._rsv_sync_ultima_versao = versao
        self.root.after(0, lambda: self._rsv_reconciliar(pessoas, movimentos_por_pessoa))

    def _rsv_reconciliar(self, pessoas, movimentos_por_pessoa):
        """Roda na thread principal — reconcilia o SQLite local (espelho)
        com o que o Firestore devolveu agora. Nunca mexe numa linha
        local que ainda não tem firebase_doc_id (lançamento local recém
        confirmado que este ciclo específico pode não ter pego ainda —
        evita apagar/sobrescrever algo que acabou de ser gravado)."""
        doc_ids_pessoas_remotas = set()
        for p in pessoas:
            doc_ids_pessoas_remotas.add(p["doc_id"])
            existente = self.db.fetchone(
                "SELECT id FROM reservas_pessoas WHERE firebase_doc_id=?", (p["doc_id"],))
            if existente:
                self.db.execute(
                    "UPDATE reservas_pessoas SET nome=?,telefone=?,chave_pix=?,observacoes=?,ativo=?,"
                    "firebase_ts_ledger_completo=? WHERE id=?",
                    (p["nome"], p["telefone"], p["chave_pix"], p["observacoes"],
                     1 if p["ativo"] else 0, p["data_atualizacao"], existente["id"]))
                pid_local = existente["id"]
            else:
                self.db.execute(
                    "INSERT INTO reservas_pessoas "
                    "(nome,telefone,chave_pix,observacoes,ativo,firebase_doc_id,firebase_ts_ledger_completo) "
                    "VALUES (?,?,?,?,?,?,?)",
                    (p["nome"], p["telefone"], p["chave_pix"], p["observacoes"],
                     1 if p["ativo"] else 0, p["doc_id"], p["data_atualizacao"]))
                pid_local = self.db.fetchone("SELECT last_insert_rowid() as id")["id"]

            self._rsv_local_data_atualizacao[p["doc_id"]] = p["data_atualizacao"]

            # Reconciliação incremental (07/11): se essa pessoa não mudou
            # desde a última sincronização, _rsv_buscar_estado_atual nem
            # rebuscou o ledger dela — não há nada aqui pra comparar ou
            # apagar, o espelho local já está correto do ciclo anterior.
            if p["doc_id"] not in movimentos_por_pessoa:
                continue

            movs_remotos = movimentos_por_pessoa.get(p["doc_id"], [])
            mov_ids_remotos = set()
            for m in movs_remotos:
                mov_ids_remotos.add(m["mov_id"])
                ja_tem = self.db.fetchone(
                    "SELECT id FROM reservas_movimentos WHERE firebase_doc_id=?", (m["mov_id"],))
                if ja_tem:
                    continue  # ledger é imutável — só falta inserir o que ainda não tem
                tipo_db = "CRÉDITO" if m["tipo"] == "deposito" else "DÉBITO"
                self.db.execute(
                    "INSERT INTO reservas_movimentos "
                    "(pessoa_id, tipo, valor, data_mov, loteria, concurso, descricao, firebase_doc_id) "
                    "VALUES (?,?,?,?,?,?,?,?)",
                    (pid_local, tipo_db, m["valor"], _data_iso_para_br(m["data"]),
                     m["loteria"], m["concurso"], m["descricao"], m["mov_id"]))

            # Raríssimo (edição manual direta no Firestore/console): um
            # movimento local que tinha firebase_doc_id e já não existe
            # mais remoto.
            locais_com_doc = self.db.fetchall(
                "SELECT id, firebase_doc_id FROM reservas_movimentos "
                "WHERE pessoa_id=? AND firebase_doc_id IS NOT NULL", (pid_local,))
            for row in locais_com_doc:
                if row["firebase_doc_id"] not in mov_ids_remotos:
                    self.db.execute("DELETE FROM reservas_movimentos WHERE id=?", (row["id"],))

        locais_pessoas = self.db.fetchall(
            "SELECT id, firebase_doc_id FROM reservas_pessoas WHERE firebase_doc_id IS NOT NULL")
        for row in locais_pessoas:
            if row["firebase_doc_id"] not in doc_ids_pessoas_remotas:
                self.db.execute("UPDATE reservas_pessoas SET ativo=0 WHERE id=?", (row["id"],))

        self._rsv_load()
        self._rsv_status_sincronizado()
        self._rsv_conferir_saldos(pessoas)

    def _rsv_conferir_saldos(self, pessoas):
        """Compara cada saldo local com o do site usando dados já lidos.
        Uma divergência dispara 1 releitura antes de alertar, porque uma
        gravação em andamento pode separar os dois valores por instantes."""
        saldos_locais = {d["doc_id"]: d["saldo"] for d in self._rsv_dados}
        divergencias, total_local, total_site = _rsv_comparar_saldos(pessoas, saldos_locais)

        if not divergencias:
            self._rsv_reconferindo = False
            self._rsv_ultima_divergencia = ""
            self._rsv_alerta_hdr.pack_forget()
            self._rsv_conf_banner.pack_forget()
            from datetime import datetime as _dt
            self._rsv_conf_lbl.configure(
                text=f"✅ Saldos conferidos com o site: {fmt_brl(total_local)} às {_dt.now():%H:%M}",
                fg="#7ee2b0")
            return

        if not self._rsv_reconferindo:
            self._rsv_reconferindo = True
            self._rsv_sync_ultima_versao = None
            self._rsv_conf_lbl.configure(text="⏳ Conferindo saldos de novo...", fg="#ffd27a")
            return

        texto = _rsv_texto_divergencias(divergencias)
        if texto != self._rsv_ultima_divergencia:
            self._rsv_ultima_divergencia = texto
            self._log("Divergência de saldo de reserva", texto)
        self._rsv_conf_lbl.configure(
            text=f"🔴 Totais: desktop {fmt_brl(total_local)} / site {fmt_brl(total_site)}", fg="#ff9d97")
        self._rsv_conf_banner.configure(
            text=f"⚠ SALDO DIVERGENTE ({len(divergencias)}): {texto}. Confira antes de novos lançamentos.")
        self._rsv_conf_banner.pack(fill="x", after=self._rsv_barra_status)
        self._rsv_alerta_hdr.pack(side="left", padx=8)

    def _rsv_status_sincronizado(self):
        try:
            self._pub_status_rsv.configure(text="🟢 Sincronizado", fg="#1D9E75")
        except Exception:
            pass

    def _rsv_status_erro(self):
        try:
            self._pub_status_rsv.configure(text="🔴 Sem conexão com o site", fg="#ff6b6b")
        except Exception:
            pass

    def _apagar_fila_em_lote(self, colecao, doc_ids):
        """Apaga de uma fila de pendências (ex.: reservas_movimentos_
        pendentes, premiacoes_pendentes) todos os itens já confirmados no
        SQLite local, num commit em lote só por grupo de até 500 (limite
        do Firestore) — em vez de 1 DELETE por item. Generalizada a
        partir de _apagar_fila_reservas_em_lote (achado real do usuário,
        "reservas do site está ocupado" ao atualizar: apagar em rajada, 1
        request por item, é exatamente o padrão que o Firestore
        rate-limita numa coleção pequena/pouco usada) — mesma lógica
        serve pra qualquer fila desse tipo, só muda o nome da coleção.
        Roda em background: o que já foi importado no SQLite não depende
        disto terminar — se falhar mesmo com retry, os itens ficam na
        fila e saem na próxima vez que o app abrir (idempotência por
        origem_doc_id já garante que não duplica).

        NÃO é thread daemon de propósito (única exceção no arquivo —
        todas as outras threads de fundo são daemon=True): se o usuário
        fechar o app logo depois de abrir, uma thread daemon seria morta
        no meio do retry sem terminar o apagar, deixando os MESMOS itens
        na fila pra tentar de novo (e, por tabela, pra contar nos
        "importados" de novo) na próxima abertura, indefinidamente.
        Thread normal garante que o processo só encerra de vez depois
        dela terminar (a janela já fecha na hora — só o processo em si
        fica uns instantes a mais vivo em segundo plano).

        Achado real do usuário: "continua apresentando 68 movimentos de
        pendência no web... que inclusive já foram importados" — até
        aqui, QUALQUER erro na exclusão (menos 429) era engolido pelo
        "except Exception: break" sem deixar rastro nenhum, em lugar
        nenhum. Sem isso, não dava pra saber SE estava falhando, nem
        por quê. Agora grava o erro real (status HTTP + corpo da
        resposta) em log_auditoria, pra investigar com evidência em vez
        de palpite. Só segue usada por premiacoes_pendentes agora — a
        fila de reservas foi substituída pela sincronização ao vivo
        (Rodada 118, ver _rsv_sync_loop_iniciar)."""
        import threading

        def _run():
            import urllib.request, urllib.error, json, time as _time
            # Causa raiz real de TODO o problema de pendências presas:
            # faltava "/documents" antes de ":commit" — ver comentário
            # completo em _rsv_commit_atomico, que tem o mesmo achado.
            url = ("https://firestore.googleapis.com/v1/projects/mega-sena-sistema"
                   "/databases/(default)/documents:commit")
            base = (f"projects/mega-sena-sistema/databases/(default)/documents"
                    f"/{colecao}/")
            grupos = [doc_ids[i:i + 500] for i in range(0, len(doc_ids), 500)]
            esperas = [2, 5, 10, 20, 30]
            erro_detalhe = None
            for grupo in grupos:
                corpo = json.dumps({"writes": [
                    {"delete": base + did} for did in grupo
                ]}).encode("utf-8")
                for tentativa in range(len(esperas) + 1):
                    try:
                        req = urllib.request.Request(
                            url, data=corpo, method="POST", headers=_firebase_headers())
                        urllib.request.urlopen(req, timeout=20)
                        erro_detalhe = None
                        break
                    except urllib.error.HTTPError as ex:
                        corpo_erro = ex.read().decode("utf-8", "replace")[:300] if ex.fp else ""
                        erro_detalhe = f"HTTP {ex.code}: {corpo_erro}"
                        if ex.code == 429 and tentativa < len(esperas):
                            _time.sleep(esperas[tentativa])
                            continue
                        break
                    except Exception as ex:
                        erro_detalhe = str(ex)[:300]
                        break
            if erro_detalhe:
                msg = f"Apagar {len(doc_ids)} item(ns) de {colecao}: {erro_detalhe}"
                self.root.after(0, lambda: self._log("Falha ao limpar fila do site", msg))

        threading.Thread(target=_run, daemon=False).start()

    def _importar_boloes_do_site(self):
        """v9.4: traz os bolões criados no admin do site (em segundo plano)."""
        import threading
        def _run():
            try:
                itens = _listar_boloes_criados_no_site()
            except Exception as ex:
                print("Bolões do site não lidos:", ex)
                return
            def _fim():
                try:
                    criados = _boloes_site_para_local(self.db.conn, itens)
                except Exception as ex:
                    print("Bolões do site não gravados:", ex)
                    return
                if criados:
                    try: self._load_boloes_combo()
                    except Exception: pass
                    self._status("🆕 Bolão criado no site: " + ", ".join(criados), cor="#1D9E75")
                    messagebox.showinfo("Bolões criados no site",
                        "Estes bolões foram criados no admin do site e já estão aqui:\n\n• "
                        + "\n• ".join(criados)
                        + "\n\nComplete o valor da cota e os participantes quando quiser.")
            self.root.after(0, _fim)
        threading.Thread(target=_run, daemon=True).start()

    def _importar_premiacoes_pendentes_web(self):
        """Importa premiações registradas no admin do site (fila
        premiacoes_pendentes) pra tabela local `premiacoes` — mesmo
        padrão de _importar_movimentos_pendentes_web (reservas), só que
        pra prêmios ganhos. Pedido do usuário: "quando ganhar algum
        prêmio em um concurso quero informar no admin... e quero também
        que por meio do admin o sistema desktop atualize a premiação na
        aba gestão premiações".

        Fila de volume bem mais baixo que a de reservas (só quando o
        bolão ganha algo, não a cada depósito) — retry mais curto é
        suficiente, nenhum histórico de rate-limit nela até aqui."""
        import threading
        if getattr(self, "_prem_import_em_andamento", False):
            return
        self._prem_import_em_andamento = True

        def _run():
            import urllib.request, urllib.error, json, time as _time
            url = ("https://firestore.googleapis.com/v1/projects/mega-sena-sistema"
                   "/databases/(default)/documents/premiacoes_pendentes")
            dados = None
            erro_final = None
            esperas = [2, 5, 10]
            for tentativa in range(len(esperas) + 1):
                try:
                    req = urllib.request.Request(url, method="GET", headers=_firebase_headers())
                    with urllib.request.urlopen(req, timeout=15) as r:
                        dados = json.loads(r.read().decode("utf-8"))
                    break
                except urllib.error.HTTPError as ex:
                    erro_final = ex
                    if ex.code == 429 and tentativa < len(esperas):
                        _time.sleep(esperas[tentativa])
                        continue
                    break
                except Exception as ex:
                    erro_final = ex
                    break
            def _fim():
                self._concluir_import_premiacoes(dados, erro_final)
                self._caixa_perguntar_pendentes()  # v9.2
            self.root.after(0, _fim)

        threading.Thread(target=_run, daemon=True).start()

    def _concluir_import_premiacoes(self, dados, erro_final):
        """Roda na thread principal — grava premiações novas vindas da
        fila do site na tabela local `premiacoes`. NÃO tenta mais casar
        com nenhum bolão local (bolao_id fica NULL pra toda premiação
        vinda do site) — achado real do usuário: "lancei a premiação no
        site vinculada a um bolão 25,00... ao abrir o desktop deu erro
        pois esse bolão não está cadastrado... não quero que no desktop
        fique vinculado a um bolão específico... a premiação deve ser
        incluída no tipo de loteria... quero saber quanto ganhamos em
        cada loteria... quando vier do site não precisa registrar a
        informação de qual bolão." Duas versões anteriores já tinham
        tentado casar por firebase_doc_id e depois por nome — essa era a
        causa raiz de verdade: o site nunca deveria depender de achar um
        bolão igual no desktop pra começo de conversa. O cadastro manual
        direto no desktop (_reg_prem, vinculado ao bolão ativo) continua
        funcionando exatamente como sempre — essa mudança é só no
        caminho que vem da fila do site. Mesma lógica de idempotência
        (origem_doc_id) e de só contar/avisar o que é NOVO de verdade
        (achado real da Rodada 101, aplicado aqui desde o início)."""
        self._prem_import_em_andamento = False

        if dados is None:
            # Fila rara e de baixo volume — um erro aqui não merece
            # incomodar o usuário com popup; ele vê no "🔄 Verificar
            # prêmios do site" (Gestão → Premiações) se quiser conferir.
            print("Erro ao verificar premiações do site:", erro_final)
            return

        docs = dados.get("documents", [])
        if not docs:
            return

        def campo(fields, nome, tipo, default=None):
            return fields.get(nome, {}).get(tipo, default)

        importados = 0; erros = 0
        erros_detalhe = []
        doc_ids_para_apagar = []
        detalhes = []

        for doc in docs:
            desc_erro = "?"
            try:
                fields = doc.get("fields", {})
                doc_id = doc.get("name", "").split("/")[-1]
                loteria_web    = campo(fields, "loteria", "stringValue", "mega") or "mega"
                desc_erro = LOTERIA_WEB_PARA_DESKTOP.get(loteria_web, loteria_web)
                concurso       = campo(fields, "concurso", "stringValue", "") or ""
                data_web       = campo(fields, "dataSorteio", "stringValue", "") or ""
                valor = float(campo(fields, "valorPremio", "doubleValue")
                               or campo(fields, "valorPremio", "integerValue") or 0)
                descricao      = campo(fields, "descricao", "stringValue", "") or ""
                criado_em_web  = campo(fields, "criadoEm", "stringValue", "") or ""

                if valor <= 0:
                    raise ValueError(f"valor inválido (valor={valor!r})")

                loteria = LOTERIA_WEB_PARA_DESKTOP.get(loteria_web, loteria_web.capitalize())

                # "AAAA-MM-DD" (input date do site) -> "DD/MM/AAAA"
                data_sorteio = data_web
                if len(data_web) == 10 and data_web[4:5] == "-":
                    a, m, d = data_web.split("-")
                    data_sorteio = f"{d}/{m}/{a}"

                desc_final = (descricao + " (via site)").strip() if descricao else "Via site"

                # Idempotência — mesmo princípio de reservas_movimentos.
                ja_importado = self.db.fetchone(
                    "SELECT id FROM premiacoes WHERE origem_doc_id=?", (doc_id,))
                if not ja_importado:
                    # bolao_id NULL de propósito — premiação vinda do site
                    # entra só por loteria, sem vínculo com nenhum bolão
                    # local (ver docstring da função). _load_prem() já
                    # trata bolao_id NULL com LEFT JOIN, mostra "-".
                    self.db.execute(
                        "INSERT INTO premiacoes "
                        "(bolao_id, loteria, concurso, data_sorteio, valor_premio, descricao, data_registro, origem_doc_id, caixa_status) "
                        "VALUES (NULL,?,?,?,?,?,?,?,'pendente')",
                        (loteria, concurso, data_sorteio, valor, desc_final,
                         datetime.now().strftime("%d/%m/%Y %H:%M"), doc_id))
                    # Só conta/avisa quem é NOVO de verdade (ver
                    # _concluir_import_pendentes — não repete o bug da
                    # Rodada 101 aqui desde o início).
                    importados += 1
                    detalhes.append((loteria, concurso, valor, fmt_hora_web(criado_em_web)))

                doc_ids_para_apagar.append(doc_id)
            except Exception as ex:
                erros += 1
                erros_detalhe.append(f"  • {desc_erro}: {str(ex)[:100]}")

        if doc_ids_para_apagar:
            self._apagar_fila_em_lote("premiacoes_pendentes", doc_ids_para_apagar)

        if importados == 0 and erros == 0:
            return

        partes = []
        if importados > 0:
            total = sum(v for _l, _c, v, _h in detalhes)
            partes.append(f"🏆 {importados} premiação(ões) importada(s) do site (total {fmt_brl(total)}):")
            for lot, conc, v, hora in detalhes:
                quando = f" — registrado às {hora}" if hora else ""
                conc_txt = f" concurso {conc}" if conc else ""
                partes.append(f"  • {lot}{conc_txt}: {fmt_brl(v)}{quando}")
        if erros:
            partes.append(f"⚠ {erros} premiação(ões) da fila NÃO foram importadas:")
            partes.extend(erros_detalhe)
            partes.append("\nEsses itens continuam na fila — corrija e tente de novo.")

        if erros and importados == 0:
            messagebox.showerror("Erro ao sincronizar premiações", "\n".join(partes))
        elif erros:
            messagebox.showwarning("Premiações sincronizadas com pendências", "\n".join(partes))
        else:
            messagebox.showinfo("Premiações sincronizadas", "\n".join(partes))

        if importados > 0:
            try: self._load_prem()
            except Exception: pass

    # ── LANÇAMENTOS FEITOS NO SITE (v8.0) ───────────────────────
    #  Fluxo de cada ciclo (a cada 60s e ao abrir):
    #   1. lê a fila (thread) e pré-valida cada item (thread principal);
    #   2. reserva no Firestore os itens válidos (status importando, só se
    #      o documento não mudou: se o site cancelou, a reserva falha);
    #   3. valida de novo e grava no SQLite um por um (o 2º item do mesmo
    #      bolão já enxerga as cotas ocupadas pelo 1º);
    #   4. apaga da fila o que foi gravado e republica os bolões afetados.
    #  Conflito nunca é gravado: volta pra pendente e aparece numa janela
    #  pro admin recusar ou decidir depois.
    def _fila_loop_iniciar(self):
        import threading
        self._fila_poke = threading.Event()
        self._fila_ocupado = False
        self._fila_conflitos = {}
        self._fila_conflitos_vistos = set()
        self._fila_janela = None
        self._fila_ultimo_erro = ""

        import time as _t
        status = {"enviado_em": 0.0, "conflitos": None, "primeiro": True}

        def _status_se_preciso():
            n = len(self._fila_conflitos)
            if not status["primeiro"] and n == status["conflitos"] and _t.time() - status["enviado_em"] < 600:
                return
            campos = {"aberto": True, "ultimaVerificacao": _agora_utc_iso(), "conflitos": n}
            if status["primeiro"]:
                campos["abertoEm"] = campos["ultimaVerificacao"]
            try:
                _desktop_status_gravar(campos)
                status.update(enviado_em=_t.time(), conflitos=n, primeiro=False)
            except Exception as ex:
                print("Status do desktop não gravado:", ex)

        def _loop():
            while True:
                if not self._fila_ocupado:
                    try:
                        itens = [_fila_ler_doc(d) for d in _fila_listar()]
                        self.root.after(0, lambda it=itens: self._fila_processar(it))
                    except Exception as ex:
                        msg = str(ex)[:300]
                        self.root.after(0, lambda m=msg: self._fila_erro(m))
                _status_se_preciso()
                self._fila_poke.wait(timeout=60)
                self._fila_poke.clear()

        threading.Thread(target=_loop, daemon=True).start()

    def _fila_erro(self, msg):
        self._status("⚠ Não consegui ler os lançamentos do site (nova tentativa em 1 min)", cor="#f39c12")
        if msg != self._fila_ultimo_erro:
            self._fila_ultimo_erro = msg
            self._log("Falha ao ler lançamentos do site", msg)

    def _fila_processar(self, itens):
        if self._fila_ocupado:
            return
        self._fila_ultimo_erro = ""
        itens = sorted((i for i in itens if i["status"] != "recusado"), key=lambda i: i["criadoEm"])
        presentes = {i["doc_id"] for i in itens}
        self._fila_conflitos = {k: v for k, v in self._fila_conflitos.items() if k in presentes}

        candidatos, apagar = [], []
        for it in itens:
            sit, motivo, _ = _fila_validar(self.db, it)
            if sit == "ja_importado":
                apagar.append(it["doc_id"])
            elif sit == "conflito":
                self._fila_conflitos[it["doc_id"]] = (it, motivo)
            else:
                self._fila_conflitos.pop(it["doc_id"], None)
                candidatos.append(it)

        if apagar:
            self._apagar_fila_em_lote("lancamentos_pendentes", apagar)
        if not candidatos:
            self._fila_mostrar_conflitos()
            return

        self._fila_ocupado = True
        import threading

        def _reservar():
            reservados, erro = [], ""
            agora = datetime.now().isoformat(timespec="seconds")
            for it in candidatos:
                try:
                    if it["status"] == "importando" or _fila_mudar_status(it, "importando", {"importadoEm": agora}):
                        reservados.append(it)
                except Exception as ex:
                    erro = str(ex)[:300]
            self.root.after(0, lambda: self._fila_gravar(reservados, erro))

        threading.Thread(target=_reservar, daemon=True).start()

    def _fila_gravar(self, reservados, erro_reserva):
        if erro_reserva:
            self._log("Falha ao reservar lançamento do site", erro_reserva)
        gravados, apagar, devolver, falhas = [], [], [], []
        for it in reservados:
            sit, motivo, ctx = _fila_validar(self.db, it)
            if sit == "ja_importado":
                apagar.append(it["doc_id"]); continue
            if sit == "conflito":
                devolver.append(it); self._fila_conflitos[it["doc_id"]] = (it, motivo); continue
            try:
                _fila_aplicar(self.db.conn, it, ctx)
            except Exception as ex:
                if _fila_validar(self.db, it)[0] == "ja_importado":
                    apagar.append(it["doc_id"]); continue
                # Fica como "importando" na fila: o próximo ciclo tenta de novo
                falhas.append(f"{it['nome']}: {ex}")
                continue
            gravados.append((it, ctx))
            apagar.append(it["doc_id"])
            if it["tipo"] == "inscricao":
                desc = (f"Inscrição de {ctx['nome']} em {ctx['bolao_nome']}: {it['cotas']} cota(s), "
                        f"pago {fmt_brl(it['valorPago'])} ({it['formaPagamento'] or '-'})")
            else:
                desc = (f"Pagamento de {ctx['nome']} em {ctx['bolao_nome']}: {fmt_brl(it['valorPago'])} "
                        f"({it['formaPagamento'] or '-'})")
            self._log("Importado do site", f"{desc} — item {it['doc_id']}, registrado {it['criadoEm']}")
        for f in falhas:
            self._log("Falha ao importar lançamento do site", f)

        bids = sorted({ctx["bid"] for _, ctx in gravados})
        publicar = [d for d in (self._dados_publicacao_bolao(b) for b in bids) if d]
        for b in bids:
            self.db.execute("UPDATE boloes SET publicado_hash=NULL WHERE id=?", (b,))

        if gravados:
            try: self._refresh_all()
            except Exception: pass
            self._status(f"📥 {len(gravados)} lançamento(s) do site importado(s) às "
                         f"{datetime.now().strftime('%H:%M')}", cor="#1D9E75")

        import threading

        def _depois():
            for it in devolver:
                try: _fila_mudar_status(it, "pendente", exigir_versao=False)
                except Exception: pass
            if gravados:
                try: _desktop_status_gravar({"aberto": True, "ultimaImportacao": _agora_utc_iso(),
                                             "ultimaVerificacao": _agora_utc_iso()})
                except Exception as ex: print("Status do desktop não gravado:", ex)
            erros_pub = []
            for d in publicar:
                try:
                    r = enviar_bolao_para_site(
                        titulo=d["titulo"], loteria=d["loteria"], valor_cota=d["valorPorCota"],
                        data_limite=d["dataLimite"], participantes=d["participantes"],
                        doc_id_fixo=d["_firebase_doc_id"], extras=d["_extras"])
                    if not r.get("sucesso"):
                        erros_pub.append(f"{d['titulo']}: {r.get('erro')}"); continue
                    conn = sqlite3.connect(DB_FILE)
                    try:
                        def _ler(pid):
                            row = conn.execute("SELECT busca_sync_hash FROM participantes WHERE id=?", (pid,)).fetchone()
                            return row[0] if row else None
                        def _salvar(pid, h):
                            conn.execute("UPDATE participantes SET busca_sync_hash=? WHERE id=?", (h, pid))
                            conn.commit()
                        atualizar_busca_participante(
                            r["doc_id"], d["titulo"], d["loteria"], d["valorPorCota"], d["dataLimite"],
                            d["participantes"], ler_hash_fn=_ler, salvar_hash_fn=_salvar)
                    finally:
                        conn.close()
                except Exception as ex:
                    erros_pub.append(f"{d['titulo']}: {ex}")
            self.root.after(0, lambda: self._fila_concluir(erros_pub))

        if apagar:
            self._apagar_fila_em_lote("lancamentos_pendentes", apagar)
        threading.Thread(target=_depois, daemon=True).start()

        if gravados:
            linhas = []
            for it, ctx in gravados:
                quando = fmt_hora_web(it["criadoEm"])
                if it["tipo"] == "inscricao":
                    linhas.append(f"  • Inscrição: {ctx['nome']} em {ctx['bolao_nome']} — {it['cotas']} cota(s), "
                                  f"pago {fmt_brl(it['valorPago'])}" + (f" ({quando})" if quando else ""))
                else:
                    linhas.append(f"  • Parcela: {ctx['nome']} em {ctx['bolao_nome']} — {fmt_brl(it['valorPago'])}"
                                  + (f" ({quando})" if quando else ""))
            texto = f"{len(gravados)} lançamento(s) feito(s) no site foram gravados aqui:\n\n" + "\n".join(linhas)
            if falhas:
                texto += "\n\n⚠ Não gravados (nova tentativa em 1 min):\n  " + "\n  ".join(falhas)
            messagebox.showinfo("Lançamentos do site importados", texto)
        elif falhas:
            messagebox.showwarning("Lançamentos do site",
                "Não consegui gravar:\n  " + "\n  ".join(falhas) + "\n\nNova tentativa em 1 minuto.")
        self._fila_mostrar_conflitos()

    def _fila_concluir(self, erros_pub):
        self._fila_ocupado = False
        if erros_pub:
            self._log("Falha ao republicar bolão após importar do site", "; ".join(erros_pub))
            self._status("⚠ Importado, mas o site ainda não mostra (republica ao fechar o programa)",
                         cor="#f39c12")

    def _fila_mostrar_conflitos(self):
        """Janela com os lançamentos do site que não puderam ser gravados.
        Abre sozinha só quando aparece um conflito novo."""
        n = len(self._fila_conflitos)
        if n:
            self._status(f"⚠ {n} lançamento(s) do site aguardando sua decisão", cor="#f39c12")
        novos = set(self._fila_conflitos) - self._fila_conflitos_vistos
        janela_aberta = self._fila_janela is not None and self._fila_janela.winfo_exists()
        if not novos and not janela_aberta:
            return
        self._fila_conflitos_vistos |= set(self._fila_conflitos)
        if janela_aberta:
            win = self._fila_janela
            for w in win.winfo_children(): w.destroy()
        else:
            win = tk.Toplevel(self.root)
            win.title("Lançamentos do site com conflito")
            win.configure(bg=CORES["bg_section"])
            win.geometry("720x420")
            self._fila_janela = win
        if not self._fila_conflitos:
            win.destroy(); self._fila_janela = None
            return

        tk.Label(win, text="Estes lançamentos feitos no site NÃO foram gravados:",
                 bg=CORES["bg_section"], fg="white", font=("Arial",11,"bold")
                 ).pack(anchor="w", padx=16, pady=(14,2))
        tk.Label(win, text="Corrija aqui (ex.: aumente as cotas do bolão) e eles entram sozinhos no "
                           "próximo minuto, ou recuse. Item recusado aparece no site para você cancelar.",
                 bg=CORES["bg_section"], fg="#aad4f5", font=("Arial",9), wraplength=680, justify="left"
                 ).pack(anchor="w", padx=16, pady=(0,10))
        corpo = tk.Frame(win, bg=CORES["bg_section"]); corpo.pack(fill="both", expand=True, padx=16)
        for doc_id, (it, motivo) in list(self._fila_conflitos.items()):
            linha = tk.Frame(corpo, bg="#22324a", pady=6, padx=8); linha.pack(fill="x", pady=3)
            tipo = "Inscrição" if it["tipo"] == "inscricao" else "Parcela"
            txt = (f"{tipo}: {it['nome']} — {it['bolaoTitulo']} — {fmt_brl(it['valorPago'])}"
                   + (" (pago com a reserva)" if it["formaPagamento"] == "reserva" else "")
                   + f"\nMotivo: {motivo}")
            tk.Label(linha, text=txt, bg="#22324a", fg="white", font=("Arial",9),
                     justify="left", anchor="w").pack(side="left", fill="x", expand=True)
            btn(linha, "Recusar", CORES["btn_vermelho"],
                lambda i=it, m=motivo: self._fila_recusar(i, m), width=10).pack(side="right")
        btn(win, "Decidir depois", CORES["btn_cinza"], win.destroy, width=16).pack(pady=10)

    def _fila_recusar(self, item, motivo):
        aviso = ""
        if item["formaPagamento"] == "reserva":
            aviso = (f"\n\nO valor de {fmt_brl(item['valorPago'])} já saiu da reserva de {item['nome']}. "
                     "Ao cancelar o item no site, ele volta para a reserva.")
        if not messagebox.askyesno("Recusar lançamento do site",
                f"Recusar {item['nome']} — {item['bolaoTitulo']}?\nMotivo: {motivo}{aviso}"):
            return
        import threading

        def _run():
            try:
                ok = _fila_mudar_status(item, "recusado", {
                    "motivoRecusa": motivo,
                    "recusadoEm": datetime.now().isoformat(timespec="seconds")}, exigir_versao=False)
                erro = "" if ok else "o item não está mais na fila (talvez já cancelado no site)"
            except Exception as ex:
                erro = str(ex)[:200]
            self.root.after(0, lambda: _fim(erro))

        def _fim(erro):
            if erro:
                messagebox.showwarning("Recusar", "Não recusou: " + erro)
            else:
                self._log("Lançamento do site recusado", f"{item['nome']} — {item['bolaoTitulo']}: {motivo}")
            self._fila_conflitos.pop(item["doc_id"], None)
            self._fila_mostrar_conflitos()

        threading.Thread(target=_run, daemon=True).start()

    # ── HEADER ──────────────────────────────────────────────────
    def _build_header(self):
        hdr = tk.Frame(self.root, bg=CORES["header_bg"], pady=10)
        hdr.pack(fill="x")
        tk.Label(hdr, text="🎰  SISTEMA DE GESTÃO DE BOLÕES PRO v8.4",
                 bg=CORES["header_bg"], fg="white",
                 font=("Arial",15,"bold")).pack(side="left", padx=18)
        self._rsv_alerta_hdr = tk.Label(hdr, text="⚠ Saldo divergente: veja a aba Reservas",
                                        bg="#b3261e", fg="white", font=("Arial",10,"bold"), padx=10, pady=3)
        right = tk.Frame(hdr, bg=CORES["header_bg"])
        right.pack(side="right", padx=18)
        tk.Label(right, text="Bolão Ativo:", bg=CORES["header_bg"],
                 fg="#aad4f5", font=("Arial",9,"bold")).pack(side="left")
        self.cb_bolao = ttk.Combobox(right, width=34, state="readonly", font=("Arial",9))
        self.cb_bolao.pack(side="left", padx=6)
        self.cb_bolao.bind("<<ComboboxSelected>>", self._on_bolao_sel)
        btn(right,"⚙ Gerenciar Bolões",CORES["btn_azul"],self._gerenciar_boloes,width=18).pack(side="left",padx=4)
        btn(right,"+ Novo Bolão",CORES["btn_verde"],self._novo_bolao,width=14).pack(side="left",padx=4)

    # ── BARRA DE STATUS (rodapé) ───────────────────────────────────
    def _build_status_bar(self):
        """Faixa discreta no rodapé pra mostrar o que o sistema está
        fazendo ao abrir (login, sincronização) — pedido explícito do
        usuário depois de uma sincronização de reservas ter falhado em
        silêncio, sem nenhum aviso visível."""
        barra = tk.Frame(self.root, bg="#0d1b2a", height=24)
        barra.pack(fill="x", side="bottom")
        barra.pack_propagate(False)
        self._status_lbl = tk.Label(barra, text="", bg="#0d1b2a", fg="#90caf9",
                                     font=("Arial",8), anchor="w")
        self._status_lbl.pack(side="left", fill="both", expand=True, padx=10)

    # ── TABS ────────────────────────────────────────────────────
    def _build_tabs(self):
        style = ttk.Style()
        style.theme_use("clam")
        style.configure("Inner.TNotebook", background=CORES["bg_frame"])
        style.configure("Inner.TNotebook.Tab",
                        padding=[14,5], font=("Arial",9,"bold"),
                        background="#c8d8e8", foreground="#333")
        style.map("Inner.TNotebook.Tab",
                  background=[("selected","#e67e22")],
                  foreground=[("selected","white")])

        self.nb = ttk.Notebook(self.root)
        self.nb.pack(fill="both", expand=True, padx=6, pady=4)

        # ── 4 guias reorganizadas (Rodada 83: Participantes + Financeiro
        # fundidas numa só — pedido do usuário: as duas ficavam confusas,
        # com cadastro e perfil financeiro de cada pessoa espalhados em
        # telas separadas, cada uma com busca própria. Rodada 86: a aba
        # renomeada pra "Financeiro" — pedido do usuário — já que as 6
        # seções que ela abriga (Participantes, Depósitos, Relatório,
        # Reservas, Histórico, Pessoas) são todas sobre dinheiro/pessoas
        # do bolão, não só cadastro) ─────────────────────────────────
        for attr, label in [
            ("tab_grp_inicio", "🏠 Inicio"),
            ("tab_grp_part",   "💰 Financeiro"),
            ("tab_grp_gestao", "🏆 Gestao"),
            ("tab_grp_sys",    "⚙ Sistema"),
        ]:
            frame = tk.Frame(self.nb, bg=CORES["bg_frame"])
            setattr(self, attr, frame); self.nb.add(frame, text=label)

        # ── Inicio ────────────────────────────────────────────────────
        # Layout mestre-detalhe fixo (proposta do modelo Fable pra
        # navegabilidade, aprovada pelo usuário): antes eram 2 sub-abas
        # (Notebook) — trocar de bolão exigia entrar na aba "Bolão
        # Selecionado" primeiro, escondendo o seletor sempre que se
        # estava vendo a Visão Geral. Agora é um PanedWindow: a lista de
        # bolões fica numa coluna à ESQUERDA, sempre visível, e o
        # conteúdo à direita troca entre "Visão Geral" e "Bolão
        # Selecionado" com tkraise() (2 frames empilhados na mesma área —
        # a técnica clássica de "notebook sem abas" do Tkinter), sem
        # nunca esconder a lista. Ver _build_inicio_lista/_mostrar_inicio_modo.
        pw_inicio = tk.PanedWindow(self.tab_grp_inicio, orient="horizontal",
                                    bg="#0d1b2a", sashwidth=5, bd=0, sashrelief="flat")
        pw_inicio.pack(fill="both", expand=True, padx=4, pady=4)

        self.tab_inicio_lista = tk.Frame(pw_inicio, bg="#1a2a3a")
        pw_inicio.add(self.tab_inicio_lista, minsize=190, width=220)

        _inicio_content = tk.Frame(pw_inicio, bg=CORES["bg_frame"])
        pw_inicio.add(_inicio_content, minsize=420)

        self.tab_dash  = tk.Frame(_inicio_content, bg=CORES["bg_frame"])
        self.tab_bolao = tk.Frame(_inicio_content, bg="#1a2a3a")
        for _f in (self.tab_dash, self.tab_bolao):
            _f.place(relx=0, rely=0, relwidth=1, relheight=1)
        self._inicio_modo_atual = "geral"

        # ── Participantes + Financeiro fundidos (Rodada 83) — mesma
        # técnica "notebook sem abas" já usada em Gestão
        # (_build_gestao_unificada): seletor segmentado fixo no topo, 6
        # seções empilhadas na mesma área via tkraise(). A seção "Perfil
        # do Participante" é NOVA — funde a lista de cadastro (antes aba
        # própria "👥 Participantes") com a tela de pagamentos (antes
        # sub-aba "💳 Pagamentos" de Financeiro) num layout mestre-detalhe:
        # selecionar o nome na lista já mostra tudo (cadastro, status,
        # saldo, histórico, registrar pagamento), sem trocar de tela nem
        # buscar de novo. As outras 5 seções são ferramentas do
        # bolão/fundo inteiro (não de uma pessoa só) e continuam
        # EXATAMENTE como eram — só o contêiner ao redor mudou. ────────
        self._build_part_fin_unificado()

        # ── Gestao: Caixa/Premios/Lançamentos — antes 3 sub-abas de um
        # notebook interno, virou 1 tela só com resumo sempre visível e
        # um seletor pra trocar de seção (ver _build_gestao_unificada) —
        # pedido explícito do usuário ("essas três abas poderiam ser
        # uma só... a tela precisa ser de boa usabilidade").
        self._build_gestao_unificada()

        # ── Sistema: Backup + Site ────────────────────────────────────
        nb_sys = ttk.Notebook(self.tab_grp_sys, style="Inner.TNotebook")
        nb_sys.pack(fill="both", expand=True, padx=4, pady=4)
        self.tab_bkp = tk.Frame(nb_sys, bg=CORES["bg_frame"])
        self.tab_pub = tk.Frame(nb_sys, bg=CORES["bg_frame"])
        self.tab_log = tk.Frame(nb_sys, bg=CORES["bg_frame"])
        nb_sys.add(self.tab_bkp, text="💾 Backup / Restore")
        nb_sys.add(self.tab_pub, text="🌐 Site / Publicar")
        nb_sys.add(self.tab_log, text="📜 Log de Alterações")

        # ── Constrói o conteúdo de todas as abas ────────────────
        self._build_inicio_lista()
        self._build_dashboard()
        self._build_bolao_sel()
        self.tab_dash.tkraise()
        self._build_financeiro()
        self._build_rel()
        self._build_dep()
        self._build_historico()
        self._build_prem()
        self._build_res()
        self._build_lanc()
        self._mostrar_gestao_secao("prem")  # seção padrão ao abrir + botão em destaque
        self._build_reservas()
        self._build_pessoas()
        self._mostrar_part_fin_secao("perfil")  # seção padrão ao abrir + botão em destaque
        self._build_publicar()
        self._build_bkp()
        self._build_log()

        # Auto-atualiza SEMPRE que qualquer aba/sub-aba é aberta — pedido
        # explícito do usuário: nenhuma tela pode ficar desatualizada
        # depois de uma ação em outra (ex.: registrar um pagamento e ver
        # o valor velho em Depósitos). Usa _refresh_dados_visiveis(), não
        # _refresh_all() — essa última também limpa formulários/seleções
        # em aberto, o que ia apagar o que o usuário estivesse digitando
        # só por ter clicado em outra aba e voltado.
        # nb_inicio saiu da lista: "Início" não usa mais Notebook interno
        # (virou PanedWindow) — sua atualização é feita explicitamente em
        # _ir_para_visao_geral()/_selecionar_bolao_via_cartao(), disparada
        # pelo clique na lista da esquerda, não por um evento de troca de
        # aba que não existe mais ali. nb_gestao saiu da lista — virou
        # seletor próprio (_build_gestao_unificada), atualizado direto em
        # _mostrar_gestao_secao(). nb_part/nb_fin saíram pelo mesmo
        # motivo (Rodada 83) — viraram seletor próprio
        # (_build_part_fin_unificado), atualizado direto em
        # _mostrar_part_fin_secao().
        def _on_qualquer_troca_de_aba(event):
            self.root.after(50, self._refresh_dados_visiveis)
        for _nb in (self.nb, nb_sys):
            _nb.bind("<<NotebookTabChanged>>", _on_qualquer_troca_de_aba)

    def _build_part_fin_unificado(self):
        """Participantes + Financeiro fundidos (Rodada 83) — pedido do
        usuário: as duas abas ficavam confusas, com cadastro e perfil
        financeiro da mesma pessoa espalhados em telas separadas, cada
        uma com busca própria. Mesma técnica "notebook sem abas" já usada
        em Gestão (_build_gestao_unificada): seletor segmentado fixo no
        topo + 6 seções empilhadas na mesma área via tkraise(). Só a
        seção "Participantes" é a mais nova (_build_financeiro, redesenho
        do zero na Rodada 86 — ver docstring dela); as outras 5
        (self.tab_dep/tab_rel/tab_rsv/tab_hist/tab_pessoas) continuam
        existindo exatamente como antes — _build_dep/_build_rel/
        _build_historico/_build_reservas/_build_pessoas não precisaram
        mudar nada, só o contêiner ao redor delas mudou."""
        p = self.tab_grp_part

        hdr = tk.Frame(p, bg=CORES["bg_frame"], pady=10)
        hdr.pack(fill="x", padx=16)
        tk.Label(hdr, text="💰 FINANCEIRO", bg=CORES["bg_frame"],
                 fg=CORES["fg_title"], font=("Arial",13,"bold")).pack(side="left")

        sel_row = tk.Frame(p, bg=CORES["bg_frame"]); sel_row.pack(fill="x", padx=16, pady=(0,6))
        self._part_fin_sel_btns = {}
        secoes = [("perfil", "👥 Participantes"),
                  ("dep",     "🏦 Depositos"),
                  ("rel",     "📊 Relatorio"),
                  ("rsv",     "💰 Reservas Pessoais"),
                  ("hist",    "📋 Historico Geral"),
                  ("pessoas", "🔗 Pessoas / Unificar")]
        for chave, label in secoes:
            # Achado na revisão de design: a cor de "seção ativa" aqui era
            # laranja — a mesma cor que, em TODA outra tela do app (lista
            # de participantes, cards de status), significa "pendente/
            # alerta". Um botão de navegação não devia emprestar a cor de
            # um aviso financeiro. Usa o mesmo azul que já é o destaque
            # único do app (seleção de linha na treeview, ações
            # primárias) — 1 cor de "ativo/selecionado" em todo lugar.
            b = tk.Button(sel_row, text=label, font=("Arial",9,"bold"),
                          bg="#e5e5ea", fg="#1d1d1f",
                          relief="flat", bd=0, padx=12, pady=8, cursor="hand2",
                          activebackground="#2196F3", activeforeground="white",
                          command=lambda c=chave: self._mostrar_part_fin_secao(c))
            b.pack(side="left", padx=(0,4))
            self._part_fin_sel_btns[chave] = b

        part_fin_container = tk.Frame(p, bg=CORES["bg_frame"])
        part_fin_container.pack(fill="both", expand=True, padx=4, pady=(0,4))
        self.tab_perfil  = tk.Frame(part_fin_container, bg=CORES["bg_frame"])
        self.tab_dep     = tk.Frame(part_fin_container, bg=CORES["bg_frame"])
        self.tab_rel     = tk.Frame(part_fin_container, bg=CORES["bg_frame"])
        self.tab_rsv     = tk.Frame(part_fin_container, bg=CORES["bg_frame"])
        self.tab_hist    = tk.Frame(part_fin_container, bg=CORES["bg_frame"])
        self.tab_pessoas = tk.Frame(part_fin_container, bg=CORES["bg_frame"])
        for f in (self.tab_perfil, self.tab_dep, self.tab_rel,
                  self.tab_rsv, self.tab_hist, self.tab_pessoas):
            f.place(relx=0, rely=0, relwidth=1, relheight=1)

        self._part_fin_secao_atual = "perfil"

    def _mostrar_part_fin_secao(self, secao):
        """Troca qual seção de Participantes/Financeiro aparece —
        chamada pelos botões do seletor segmentado. Recarrega os dados da
        seção escolhida (não vivem mais num ttk.Notebook com evento de
        troca de aba pra disparar isso sozinho)."""
        self._part_fin_secao_atual = secao
        frame = {"perfil": self.tab_perfil, "dep": self.tab_dep, "rel": self.tab_rel,
                 "rsv": self.tab_rsv, "hist": self.tab_hist,
                 "pessoas": self.tab_pessoas}[secao]
        frame.tkraise()
        for chave, b in self._part_fin_sel_btns.items():
            ativo = chave == secao
            b.configure(bg=("#2196F3" if ativo else "#e5e5ea"),
                        fg=("white" if ativo else "#1d1d1f"))
        if secao == "perfil": self._financeiro_lista_load()
        elif secao == "dep": self._dep_refresh()
        elif secao == "rel": self._gerar_rel()
        elif secao == "rsv": self._rsv_load()
        elif secao == "hist": self._hist_load()
        elif secao == "pessoas": self._pessoas_load()

    # ════════════════════════════════════════════════════════════
    #  HELPERS CENTRALIZADOS — status e cotas
    # ════════════════════════════════════════════════════════════
    def _get_cotas_ocupadas(self, bid):
        return _cotas_ocupadas(self.db, bid)

    def _status_part_adm(self, pt_d, pago, ve, parc_esp, parc, adm_paga):
        """
        ADM isento → QUITADO, pago_exib=None (card sintético mostra valor_total do bolão).
        ADM que paga → tratamento normal.
        """
        if pt_d.get("is_adm") and not adm_paga:
            # None = card vai mostrar valor_total do bolão (cota completa)
            return "QUITADO", "quitado", None, 0
        saldo  = max(0, ve - pago)
        st, tag = self._status_part(pago, ve, parc_esp, parc)
        status  = st.replace("✅ ","").replace("⚠ ","").replace("🟦 ","")
        return status, tag, pago, saldo

    # ════════════════════════════════════════════════════════════
    #  ABA CADASTRAR — Novo Participante
    # ════════════════════════════════════════════════════════════
    def _abrir_popup_novo_participante(self):
        """Popup de cadastro de participante — antes era a aba própria
        "➕ Novo Participante", ocupando espaço full-time na navegação
        por uma ação ocasional (mesmo padrão já usado em "Registrar
        Lançamento"). Recria os mesmos atributos self._cv/self._cv_is_adm/
        self._imp_* de sempre, então _cadastrar/_cadastrar_e_pagar/
        _cad_adm_toggle/_calcular_valor_cotas/_preencher_valor_cad/
        _imp_buscar/_imp_importar continuam funcionando sem nenhuma
        mudança neles.

        Import de bolão anterior vem ANTES do formulário manual — é o
        caminho mais frequente (a maioria dos participantes já jogou
        algum bolão antes), então não faz sentido escondê-lo embaixo.
        Janela mais larga que antes (720 em vez de 640) porque a linha
        de busca+botões da importação estava cortando fora da tela.

        Altura calculada a partir da tela (não mais fixa em 800px) e
        janela centralizada — 800px fixo não cabia inteiro num notebook
        comum (1366x768 com escala), cortando o rodapé/botões; a rolagem
        por mouse continua existindo como reforço pra telas bem pequenas
        ou com fonte grande."""
        win = tk.Toplevel(self.root)
        win.title("Incluir Participante")
        win_w = 720
        win_h = min(800, int(win.winfo_screenheight() * 0.85))
        sw, sh = win.winfo_screenwidth(), win.winfo_screenheight()
        win.geometry(f"{win_w}x{win_h}+{(sw-win_w)//2}+{max(0,(sh-win_h)//2)}")
        win.configure(bg=CORES["bg_frame"])
        win.grab_set(); win.lift(); win.focus_force()

        canvas = tk.Canvas(win, bg=CORES["bg_frame"], highlightthickness=0)
        sb = ttk.Scrollbar(win, orient="vertical", command=canvas.yview)
        canvas.configure(yscrollcommand=sb.set)
        sb.pack(side="right", fill="y")
        canvas.pack(side="left", fill="both", expand=True)
        p = tk.Frame(canvas, bg=CORES["bg_frame"])
        canvas_window = canvas.create_window((0, 0), window=p, anchor="nw")
        canvas.bind("<Configure>", lambda e: canvas.itemconfig(canvas_window, width=e.width))
        p.bind("<Configure>", lambda e: canvas.configure(scrollregion=canvas.bbox("all")))

        def _scroll(e): canvas.yview_scroll(int(-1*(e.delta/120)), "units")
        canvas.bind("<Enter>", lambda e: canvas.bind_all("<MouseWheel>", _scroll))
        canvas.bind("<Leave>", lambda e: canvas.unbind_all("<MouseWheel>"))

        outer = tk.Frame(p, bg=CORES["bg_frame"])
        outer.pack(fill="both", expand=True, padx=30, pady=20)

        # ── Seção: Importar membro de bolão anterior (primeiro, de
        # propósito — ver docstring) ──────────────────────────────
        sec2 = section(outer, "📋 IMPORTAR MEMBRO DE BOLÃO ANTERIOR", pady=12)
        sec2.pack(fill="x")

        tk.Label(sec2,
                 text="Selecione um participante já cadastrado em outro bolão para importá-lo automaticamente.",
                 bg=CORES["bg_section"], fg="#555", font=("Arial",8,"italic")).pack(anchor="w", pady=(0,6))

        imp_row = tk.Frame(sec2, bg=CORES["bg_section"]); imp_row.pack(fill="x", pady=4)

        tk.Label(imp_row, text="Buscar membro:", bg=CORES["bg_section"],
                 fg=CORES["fg_label"], font=("Arial",9,"bold")).pack(side="left", padx=(0,6))

        self._imp_entry_var = tk.StringVar()
        self._imp_entry = tk.Entry(imp_row, textvariable=self._imp_entry_var,
                                   width=26, font=("Arial",9), relief="solid", bd=1)
        self._imp_entry.pack(side="left", padx=(0,8), fill="x", expand=True)
        # Busca ao vivo, mesmo padrão já usado na lista de participantes
        # (_financeiro_filtrar) — sem precisar clicar em "Buscar" nem
        # apertar Enter a cada tentativa.
        self._imp_entry_var.trace_add("write", lambda *a: self._imp_buscar())

        btn(imp_row, "⬇ Importar", CORES["btn_verde"],
            self._imp_importar, width=12).pack(side="left", padx=4)

        # Tabela de resultados da busca — nome diferente do extrato
        cols_imp = {"Nome":220, "Telefone":140, "PIX":200, "Bolão de origem":200}
        fr_imp, self._imp_busca_tree = make_tree(sec2, cols_imp, height=5)
        fr_imp.pack(fill="x", pady=(6,0))
        # Duplo-clique já importa, sem precisar clicar em "Importar Selecionado" depois
        self._imp_busca_tree.bind("<Double-1>", lambda e: self._imp_importar())

        self._imp_status_lbl = tk.Label(sec2,
            text="Após importar, ajuste o valor de cotas/valor esperado no formulário abaixo se necessário.",
            bg=CORES["bg_section"], fg="#888", font=("Arial",8,"italic"))
        self._imp_status_lbl.pack(anchor="w", pady=(4,0))

        sec = section(outer, "CADASTRAR NOVO PARTICIPANTE", pady=16)
        sec.pack(fill="x", pady=(14,0))
        sec.columnconfigure(1, weight=1)

        self._cv = {}

        # Nome
        tk.Label(sec, text="Nome Completo:*", bg=CORES["bg_section"], fg=CORES["fg_label"],
                 font=("Arial",9,"bold")).grid(row=0, column=0, sticky="w", padx=(0,12), pady=8)
        self._cv["nome"] = entry(sec, width=45)
        self._cv["nome"].grid(row=0, column=1, sticky="ew", pady=8)

        # Telefone
        tk.Label(sec, text="Telefone (WhatsApp):", bg=CORES["bg_section"], fg=CORES["fg_label"],
                 font=("Arial",9,"bold")).grid(row=1, column=0, sticky="w", padx=(0,12), pady=8)
        self._cv["tel"] = entry(sec, width=45)
        self._cv["tel"].grid(row=1, column=1, sticky="ew", pady=8)

        # Chave PIX
        tk.Label(sec, text="Chave PIX:", bg=CORES["bg_section"], fg=CORES["fg_label"],
                 font=("Arial",9,"bold")).grid(row=2, column=0, sticky="w", padx=(0,12), pady=8)
        self._cv["pix"] = entry(sec, width=45)
        self._cv["pix"].grid(row=2, column=1, sticky="ew", pady=8)

        # Enter avança pro próximo campo em vez de precisar clicar com o
        # mouse — some com boa parte dos cliques do preenchimento manual.
        self._cv["nome"].bind("<Return>", lambda e: self._cv["tel"].focus_set())
        self._cv["tel"].bind("<Return>",  lambda e: self._cv["pix"].focus_set())
        self._cv["pix"].bind("<Return>",  lambda e: self._cv["cotas"].focus_set())

        # Nº de Cotas + cálculo automático
        tk.Label(sec, text="Nº de Cotas:", bg=CORES["bg_section"], fg=CORES["fg_label"],
                 font=("Arial",9,"bold")).grid(row=3, column=0, sticky="w", padx=(0,12), pady=8)
        cotas_frame = tk.Frame(sec, bg=CORES["bg_section"])
        cotas_frame.grid(row=3, column=1, sticky="w", pady=8)

        self._cv["cotas"] = entry(cotas_frame, width=6)
        self._cv["cotas"].insert(0, "1")
        self._cv["cotas"].pack(side="left")

        tk.Label(cotas_frame, text="  ×  parcela do bolão  =  valor esperado calculado automaticamente",
                 bg=CORES["bg_section"], fg="#888",
                 font=("Arial",8,"italic")).pack(side="left")

        btn(cotas_frame, "🔢 Calcular", CORES["btn_azul"],
            self._calcular_valor_cotas, width=12).pack(side="left", padx=8)

        # Ao sair do campo cotas, recalcula automaticamente sem messagebox
        # (e também o Pagamento Já Recebido, se ainda estiver seguindo
        # um modo automático — ver _cad_cotas_recalcular).
        self._cv["cotas"].bind("<FocusOut>", lambda e: self._cad_cotas_recalcular())
        self._cv["cotas"].bind("<Return>",
            lambda e: (self._cad_cotas_recalcular(), self._cv["valor"].focus_set()))

        # Valor Total Esperado
        tk.Label(sec, text="Valor Total Esperado (R$):", bg=CORES["bg_section"], fg=CORES["fg_label"],
                 font=("Arial",9,"bold")).grid(row=4, column=0, sticky="w", padx=(0,12), pady=8)
        val_frame = tk.Frame(sec, bg=CORES["bg_section"])
        val_frame.grid(row=4, column=1, sticky="w", pady=8)
        self._cv["valor"] = entry(val_frame, width=16)
        self._cv["valor"].insert(0, "0,00")
        self._cv["valor"].pack(side="left")
        tk.Label(val_frame,
                 text="  (ou informe manualmente — campo livre)",
                 bg=CORES["bg_section"], fg="#888",
                 font=("Arial",8,"italic")).pack(side="left")
        # Achado real do usuário (Rodada 69): editar este campo na mão
        # DEPOIS de clicar "Integral" deixava o Pagamento Já Recebido
        # desatualizado — _cad_cotas_recalcular só reagia a mudança nas
        # Cotas, mas "Valor Esperado" é um campo livre, editável direto,
        # sem passar por Cotas nenhuma. Mesmo cuidado de manter em dia
        # só quando ainda em modo automático.
        self._cv["valor"].bind("<FocusOut>", lambda e: self._cad_valor_esperado_mudou())
        self._cv["valor"].bind("<Return>",
            lambda e: (self._cad_valor_esperado_mudou(), self._cv["valor_pago"].focus_set()))

        # Pagamento Já Recebido — usado só pelo botão CADASTRAR + PAGAR.
        # Achado real do usuário: "Cadastrar + Pagar" sempre registrava
        # exatamente 1 parcela, fixo no código — quem já tinha recebido
        # o valor INTEGRAL do participante (ou qualquer outro valor)
        # tinha que cadastrar sem pagar e corrigir depois na aba
        # Pagamentos, com risco real de esquecer. Agora o valor fica
        # visível e editável ANTES de cadastrar, com atalhos pros dois
        # casos mais comuns.
        tk.Label(sec, text="Pagamento Já Recebido (R$):", bg=CORES["bg_section"], fg=CORES["fg_label"],
                 font=("Arial",9,"bold")).grid(row=5, column=0, sticky="w", padx=(0,12), pady=8)
        pag_frame = tk.Frame(sec, bg=CORES["bg_section"])
        pag_frame.grid(row=5, column=1, sticky="w", pady=8)
        self._cv["valor_pago"] = entry(pag_frame, width=16)
        self._cv["valor_pago"].pack(side="left")
        # Digitar direto aqui sai dos modos automáticos — ver
        # _cad_pago_editado_manual/_cad_cotas_recalcular.
        self._cv["valor_pago"].bind("<KeyRelease>", self._cad_pago_editado_manual)
        btn(pag_frame, "1 Parcela", CORES["btn_azul"],
            self._cad_preencher_pago_parcela, width=10).pack(side="left", padx=(8,3))
        btn(pag_frame, "Integral", CORES["btn_verde"],
            self._cad_preencher_pago_integral, width=10).pack(side="left")
        # Achado real (revisão de UX, Rodada 70): nada na tela indicava
        # qual modo ("1 Parcela"/"Integral"/editado na mão) estava ativo
        # pro campo acima — só dava pra adivinhar olhando o número e
        # tentando lembrar se bate com parcela×cotas ou com o total.
        # Atualizado em _cad_preencher_pago_parcela/_integral/
        # _cad_pago_editado_manual e no zeramento do ADM isento.
        self._cad_modo_pago_lbl = tk.Label(pag_frame, text="", bg=CORES["bg_section"],
                 fg="#999", font=("Arial",8,"bold"))
        self._cad_modo_pago_lbl.pack(side="left", padx=(8,0))
        tk.Label(pag_frame, text="  (usado só pelo botão CADASTRAR + PAGAR)",
                 bg=CORES["bg_section"], fg="#888",
                 font=("Arial",8,"italic")).pack(side="left", padx=(6,0))

        # Observações
        tk.Label(sec, text="Observações:", bg=CORES["bg_section"], fg=CORES["fg_label"],
                 font=("Arial",9,"bold")).grid(row=6, column=0, sticky="nw", padx=(0,12), pady=8)
        self._cv["obs"] = tk.Text(sec, height=2, relief="solid", bd=1, font=("Arial",9))
        self._cv["obs"].grid(row=6, column=1, sticky="ew", pady=8)

        # Checkbox ADM
        self._cv_is_adm = tk.IntVar(value=0)
        adm_frame = tk.Frame(sec, bg=CORES["bg_section"])
        adm_frame.grid(row=7, column=0, columnspan=2, sticky="w", pady=(4,8))

        chk = tk.Checkbutton(
            adm_frame, text="👑  Sou o Administrador deste bolão",
            variable=self._cv_is_adm,
            bg=CORES["bg_section"], fg=CORES["fg_label"],
            font=("Arial",9,"bold"), activebackground=CORES["bg_section"],
            command=self._cad_adm_toggle)
        chk.pack(side="left")

        self._cad_adm_lbl = tk.Label(
            adm_frame,
            text="",
            bg=CORES["bg_section"], fg="#888", font=("Arial",8,"italic"))
        self._cad_adm_lbl.pack(side="left", padx=8)

        bf = tk.Frame(sec, bg=CORES["bg_section"])
        bf.grid(row=8, column=0, columnspan=2, sticky="w", pady=(6,6))
        btn(bf, "✔ CADASTRAR", CORES["btn_verde"],
            self._cadastrar, width=18).pack(side="left")
        # Achado real (revisão de UX, Rodada 70): os dois botões ficavam
        # colados (padx=8) com o mesmo tamanho/altura — "CADASTRAR + PAGAR"
        # grava um pagamento de verdade no banco (efeito colateral
        # financeiro, não reversível com Ctrl+Z), então merece mais
        # distância do clique simples pra reduzir risco de mirar errado.
        btn(bf, "💳 CADASTRAR + PAGAR", CORES["btn_azul"],
            self._cadastrar_e_pagar, width=22).pack(side="left", padx=(28,8))
        # "Cadastrar" limpa o formulário e continua aberto de propósito
        # (cadastrar vários participantes seguidos sem reabrir o popup)
        # — por isso precisa de um jeito explícito de fechar quando
        # terminar, já que virou popup em vez de aba fixa.
        btn(bf, "Fechar", CORES["btn_cinza"], win.destroy, width=10).pack(side="left", padx=8)

        # Resultado do cadastro aparece aqui, sem messagebox — cadastrar
        # vários participantes seguidos não pode exigir clicar OK a cada
        # um (o popup fica aberto de propósito pra isso, ver comentário
        # acima do botão Fechar).
        self._cad_status_lbl = tk.Label(sec, text="", bg=CORES["bg_section"],
            font=("Arial",9,"bold"), wraplength=560, justify="left")
        self._cad_status_lbl.grid(row=9, column=0, columnspan=2, sticky="w", pady=(2,4))

        tk.Label(sec, text="* campo obrigatório", bg=CORES["bg_section"],
                 fg="#999", font=("Arial",8,"italic")).grid(
            row=10, column=0, columnspan=2, sticky="w", pady=(0,4))

        # Valor esperado já vem calculado pra 1 cota (bolão ativo) assim
        # que o popup abre — antes ficava fixo em "0,00" até o campo
        # Cotas perder o foco, e quem preenchia só Nome+Telefone com o
        # mouse (sem passar pelo campo Cotas) cadastrava valor_esperado=0
        # sem perceber, o que a tela de status mostra como "quitado".
        self._preencher_valor_cad()
        self._cad_preencher_pago_parcela()
        # Foco inicial na busca de importação — é o caminho mais usado
        # (ver docstring), então a primeira tecla digitada já filtra a
        # lista em vez de exigir um clique pra começar.
        self._imp_entry.focus_set()

    def _cad_preencher_pago_parcela(self):
        """Preenche 'Pagamento Já Recebido' com 1 parcela do bolão × nº
        de cotas do participante — o padrão de sempre, agora um valor
        explícito e editável em vez de fixo dentro de
        _cadastrar_e_pagar. Multiplica por cotas — achado ao implementar:
        sem isso, um participante com 2+ cotas ficaria com sugestão de
        só 1 cota, o mesmo tipo de bug já corrigido em todo canto do
        sistema na Rodada 44 (auditoria matemática da reserva).

        Marca _cad_pago_modo="parcela" — ver _cad_cotas_recalcular pra
        entender por que isso importa (bug real da Rodada 68: mudar as
        cotas DEPOIS de preencher o pagamento deixava esse campo com um
        valor desatualizado)."""
        try:
            bid = self.bid.get()
            if not bid: return
            b = self.db.fetchone("SELECT valor_parcela FROM boloes WHERE id=?", (bid,))
            parc = float(b["valor_parcela"] or 0) if b else 0
            try:
                n_cotas = int(self._cv["cotas"].get().strip() or "1")
                if n_cotas < 1: n_cotas = 1
            except Exception:
                n_cotas = 1
            valor = parc * n_cotas
            self._cv["valor_pago"].delete(0, "end")
            self._cv["valor_pago"].insert(0, f"{valor:.2f}".replace(".", ","))
            self._cad_pago_modo = "parcela"
            self._cad_atualizar_modo_pago_lbl()
        except Exception:
            pass

    def _cad_preencher_pago_integral(self):
        """Preenche 'Pagamento Já Recebido' com o Valor Total Esperado
        inteiro — pra quando o participante já pagou tudo de uma vez.
        Achado real do usuário: antes só dava pra registrar 1 parcela no
        cadastro rápido; um pagamento integral exigia corrigir depois na
        aba Pagamentos, com risco real de esquecer.

        Marca _cad_pago_modo="integral" — ver _cad_cotas_recalcular."""
        try:
            valor_esp = to_float(self._cv["valor"].get())
            self._cv["valor_pago"].delete(0, "end")
            self._cv["valor_pago"].insert(0, f"{valor_esp:.2f}".replace(".", ","))
            self._cad_pago_modo = "integral"
            self._cad_atualizar_modo_pago_lbl()
        except Exception:
            pass

    def _cad_pago_editado_manual(self, e=None):
        """O usuário digitou direto no campo 'Pagamento Já Recebido' —
        sai dos modos automáticos "1 Parcela"/"Integral" pra não
        sobrescrever o que ele escreveu na próxima vez que mudar as
        cotas (ver _cad_cotas_recalcular)."""
        self._cad_pago_modo = None
        self._cad_atualizar_modo_pago_lbl()

    def _cad_atualizar_modo_pago_lbl(self):
        """Atualiza o indicador de modo ao lado de 'Pagamento Já
        Recebido' (achado real, revisão de UX Rodada 70: não havia
        nenhum jeito de saber, só olhando a tela, se esse valor ainda
        estava seguindo "1 Parcela"/"Integral" automaticamente ou se foi
        editado na mão)."""
        try:
            modo = getattr(self, "_cad_pago_modo", None)
            textos = {"parcela": "● modo: 1 parcela", "integral": "● modo: integral"}
            self._cad_modo_pago_lbl.configure(
                text=textos.get(modo, "● modo: editado manualmente"))
        except Exception:
            pass

    def _cad_valor_esperado_mudou(self):
        """Valor Total Esperado mudou (é um campo livre, editável direto
        — ver rótulo "ou informe manualmente"). Se o Pagamento Já
        Recebido ainda estiver em modo "integral", refaz o cálculo pra
        acompanhar. Bug real reportado pelo usuário (Rodada 69): clicou
        "Integral" e DEPOIS editou o Valor Esperado na mão — como essa
        edição não passa pelo campo Cotas, _cad_cotas_recalcular nunca
        era chamado, e o pagamento ficava travado no valor antigo."""
        if getattr(self, "_cad_pago_modo", None) == "integral":
            self._cad_preencher_pago_integral()

    def _cad_cotas_recalcular(self):
        """Chamado quando o campo Cotas muda (perde o foco ou Enter) ou
        quando "🔢 Calcular" é clicado. Recalcula o Valor Esperado como
        sempre, e — bug real reportado pelo usuário (Rodada 68): cadastrou
        um participante marcando "Integral", mas o valor registrado saiu
        errado porque ele tinha ajustado as cotas DEPOIS de clicar em
        Integral/1 Parcela, e esse campo não acompanhava — recalcula
        TAMBÉM o Pagamento Já Recebido, mas só se ele ainda estiver
        seguindo um dos modos automáticos (não foi editado manualmente,
        ver _cad_pago_editado_manual)."""
        self._preencher_valor_cad()
        modo = getattr(self, "_cad_pago_modo", None)
        if modo == "parcela":
            self._cad_preencher_pago_parcela()
        elif modo == "integral":
            self._cad_preencher_pago_integral()

    def _cadastrar_e_pagar(self):
        """Cadastra e já registra o primeiro pagamento (hoje, mês
        corrente) numa tacada só — sem abrir uma segunda janela pedindo
        pra confirmar o pagamento nem mostrar uma mensagem intermediária
        de "cadastrado" no meio do caminho. O VALOR pago vem do campo
        "Pagamento Já Recebido" (editável, com atalhos "1 Parcela" e
        "Integral") — antes vinha fixo em 1 parcela sem jeito de mudar
        antes de cadastrar, obrigando corrigir depois quando o
        participante tinha pago o valor integral (achado real do
        usuário: "preciso informar antes de cadastrar e pagar... é
        importante pra evitar ter que revisar depois").

        CAUSA RAIZ real do bug reportado 3x (Leandro Magnani, e de novo
        com Fabrício Ataíde pagando 75,00 e registrando 25,00): o valor
        tinha que ser lido ANTES de chamar _cadastrar(), não depois —
        _cadastrar() SEMPRE limpa o formulário inteiro no final (inclusive
        'Pagamento Já Recebido') e repreenche com o padrão de 1 parcela
        pra deixar pronto pro próximo cadastro, mesmo quando chamado aqui
        com silencioso=True. Lendo o valor só depois desse reset, o
        _cadastrar_e_pagar sempre pegava o valor de 1 parcela recém-
        recalculado (ex.: 25,00), nunca o que o usuário realmente
        informou/escolheu (ex.: 75,00 via botão Integral) — um bug
        presente em TODO cadastro+pagamento com valor diferente de 1
        parcela, não só numa mudança de cotas/valor depois do clique
        (as causas já corrigidas nas Rodadas 68/69, que eram reais mas
        não eram esta).

        Achado real (revisão de UX, Rodada 70): nenhum lugar do sistema
        comparava o Pagamento Já Recebido com o Valor Total Esperado —
        um valor digitado MUITO maior que o esperado (o tipo de erro de
        digitação que já causou os 3 bugs anteriores, ex. um dígito a
        mais) era gravado direto, sem nenhum sinal. Pergunta só quando
        passa claramente do esperado (não cada centavo de diferença)."""
        valor_pago = to_float(self._cv["valor_pago"].get())
        valor_esp_preview = to_float(self._cv["valor"].get())
        if valor_pago > 0 and valor_esp_preview > 0 and valor_pago > valor_esp_preview * 1.05:
            if not messagebox.askyesno("Confirmar valor pago",
                    f"Pagamento de {fmt_brl(valor_pago)} é maior que o Valor "
                    f"Total Esperado ({fmt_brl(valor_esp_preview)}).\n\n"
                    f"Confirma esse valor mesmo assim?"):
                return
        resultado = self._cadastrar(retornar_pid=True, silencioso=True)
        if not resultado:
            return
        pid, nome, bolao_nome = resultado

        # Resultado no label do popup, não em messagebox — cadastrar
        # vários participantes seguidos não pode exigir um clique OK a
        # cada um (mesmo motivo do label em _cadastrar).
        if valor_pago <= 0:
            try:
                self._cad_status_lbl.configure(
                    text=f"✅ {nome} cadastrado em {bolao_nome}! ⚠ Informe um valor em "
                         f"'Pagamento Já Recebido' pra registrar o pagamento — ou registre "
                         f"depois na aba Pagamentos.",
                    fg="#e67e22")
            except Exception: pass
            return

        hoje = date.today()
        mes_ref = f"{hoje.month:02d}/{hoje.year}"
        self.db.execute("""
            INSERT INTO pagamentos
            (participante_id,bolao_id,mes_referencia,valor,
             data_pagamento,depositado,observacoes)
            VALUES (?,?,?,?,?,0,'Cadastro + pagamento simultâneo')
        """, (pid, self.bid.get(), mes_ref, valor_pago, hoje.strftime("%d/%m/%Y")))
        self._refresh_all()

        try:
            self._cad_status_lbl.configure(
                text=f"✅ {nome} cadastrado e pago em {bolao_nome} — "
                     f"{fmt_brl(valor_pago)} ({mes_ref}).",
                fg="#1D9E75")
        except Exception: pass

    def _cad_adm_toggle(self):
        """Ao marcar como ADM: verifica se bolão tem isento configurado e zera valor."""
        bid = self.bid.get()
        if not self._cv_is_adm.get():
            # Desmarcou — restaura valor normal. Achado real (revisão de
            # UX, Rodada 70): o ramo ADM isento força Cotas="0"; sem
            # restaurar aqui, o campo ficava em "0" pra sempre depois de
            # desmarcar, e _cadastrar rejeitaria "Número de cotas
            # inválido!" no próximo cadastro (mesmo já não sendo ADM).
            self._cad_adm_lbl.configure(text="")
            if self._cv["cotas"].get().strip() == "0":
                self._cv["cotas"].delete(0, "end")
                self._cv["cotas"].insert(0, "1")
            self._preencher_valor_cad()
            return

        if not bid:
            self._cad_adm_lbl.configure(text="Selecione um bolão primeiro.")
            self._cv_is_adm.set(0); return

        b = self.db.fetchone(
            "SELECT adm_paga, adm_nome FROM boloes WHERE id=?", (bid,))
        if not b:
            self._cv_is_adm.set(0); return

        adm_paga = b["adm_paga"] or 0
        adm_nome = (b["adm_nome"] or "").strip()

        if not adm_paga:
            # Bolão configurado como ADM isento → zera valor
            self._cv["valor"].delete(0, "end")
            self._cv["valor"].insert(0, "0,00")
            self._cv["cotas"].delete(0, "end")
            self._cv["cotas"].insert(0, "0")
            # Achado real (revisão de UX, Rodada 70): este zeramento não
            # tocava em 'Pagamento Já Recebido' — se o modo "1 Parcela"/
            # "Integral" já estivesse ativo antes de marcar ADM isento
            # (ex.: o popup já preenche "1 Parcela" sozinho ao abrir),
            # esse campo ficava com um valor residual não-zero, e
            # CADASTRAR + PAGAR registraria um pagamento indevido pra
            # alguém que a tela descreve como isento. _cad_pago_modo=None
            # também evita que um recálculo automático subsequente
            # (_cad_cotas_recalcular etc.) reescreva um valor não-zero
            # aqui — ver guarda em _preencher_valor_cad.
            self._cv["valor_pago"].delete(0, "end")
            self._cv["valor_pago"].insert(0, "0,00")
            self._cad_pago_modo = None
            self._cad_atualizar_modo_pago_lbl()
            self._cad_adm_lbl.configure(
                text="✅ ADM isento neste bolão — valor e pagamento zerados automaticamente.",
                fg="#1D9E75")
            # Preenche nome se campo vazio e ADM configurado
            if adm_nome and not self._cv["nome"].get().strip():
                self._cv["nome"].insert(0, adm_nome)
        else:
            # ADM paga normalmente
            self._preencher_valor_cad()
            self._cad_adm_lbl.configure(
                text="ℹ ADM participa pagando — valor normal aplicado.",
                fg="#2196F3")

    def _calcular_valor_cotas(self):
        """Lê o valor total do bolão ativo, multiplica pelo nº de cotas e preenche o campo."""
        bid = self.bid.get()
        if not bid:
            messagebox.showwarning("Atenção","Selecione um bolão primeiro!"); return
        b = self.db.fetchone("SELECT valor_total, valor_parcela FROM boloes WHERE id=?",(bid,))
        if not b:
            messagebox.showwarning("Atenção","Bolão não encontrado!"); return
        try:
            n_cotas = int(self._cv["cotas"].get().strip())
            if n_cotas < 1: raise ValueError
        except:
            messagebox.showwarning("Atenção","Informe um número de cotas válido (mínimo 1)!"); return
        val_total_part = b["valor_total"] or 0
        if val_total_part <= 0:
            messagebox.showwarning("Atenção",
                "O bolão não tem valor total definido.\n"
                "Edite o bolão e informe o valor total por participante."); return
        valor_calc = n_cotas * val_total_part
        self._cv["valor"].delete(0,"end")
        self._cv["valor"].insert(0, f"{valor_calc:.2f}".replace(".",","))
        # Mantém "Pagamento Já Recebido" em dia com o novo Valor Esperado
        # se ainda estiver num modo automático — mesmo motivo de
        # _cad_cotas_recalcular.
        modo = getattr(self, "_cad_pago_modo", None)
        if modo == "parcela":
            self._cad_preencher_pago_parcela()
        elif modo == "integral":
            self._cad_preencher_pago_integral()

    def _preencher_valor_cad(self):
        """Preenche o valor esperado com base no bolão ativo e nº de cotas."""
        try:
            bid = self.bid.get()
            if not bid: return
            # Achado real (revisão de UX, Rodada 70): sem esta guarda, um
            # recálculo disparado DEPOIS de marcar ADM isento (ex.: sair
            # do campo Cotas mesmo sem mudar nada, ou importar outro
            # membro) tratava Cotas="0" como "1 na prática" (ver abaixo,
            # "n_cotas<1 → 1") e reescrevia Valor Esperado com um valor
            # cheio — desfazendo o zeramento intencional em silêncio.
            if getattr(self, "_cv_is_adm", None) and self._cv_is_adm.get():
                b_adm = self.db.fetchone("SELECT adm_paga FROM boloes WHERE id=?", (bid,))
                if b_adm and not (b_adm["adm_paga"] or 0):
                    return
            b = self.db.fetchone("SELECT valor_total FROM boloes WHERE id=?", (bid,))
            if not b: return
            vt = float(b["valor_total"] or 0)
            if vt <= 0: return
            try:
                n_cotas = int(self._cv["cotas"].get().strip() or "1")
                if n_cotas < 1: n_cotas = 1
            except:
                n_cotas = 1
            valor_calc = n_cotas * vt
            self._cv["valor"].delete(0, "end")
            self._cv["valor"].insert(0, f"{valor_calc:.2f}".replace(".", ","))
        except Exception:
            pass  # silencioso — campo ainda pode não existir na inicialização

    def _cadastrar(self, retornar_pid=False, silencioso=False):
        bid = self.bid.get()
        if not bid: messagebox.showwarning("Atenção","Selecione um bolão!"); return
        nome = self._cv["nome"].get().strip()
        if not nome: messagebox.showwarning("Atenção","Informe o nome!"); return
        tel  = self._cv["tel"].get().strip()
        if not tel: messagebox.showwarning("Atenção","Informe o telefone!"); return
        # Só dígitos — achado real: telefone digitado com formatações
        # diferentes ("(61) 99999-9999" vs "61999999999") pra mesma
        # pessoa criava uma linha NOVA em "pessoas" a cada formatação
        # diferente (o UNIQUE em pessoas.telefone não pega, porque são
        # strings diferentes), fragmentando a mesma pessoa em vários
        # registros — é a causa raiz de "participante aparece 2-3 vezes"
        # ao buscar/importar de outro bolão.
        tel = re.sub(r"\D", "", tel)
        if not tel: messagebox.showwarning("Atenção","Telefone inválido!"); return
        # Achado real (revisão de UX, Rodada 70): sem mínimo de dígitos,
        # um telefone incompleto digitado errado (ex. "999999", 6
        # dígitos) era aceito de boa — e depois nunca aparece na busca
        # por telefone do site, que exige 10-11 dígitos (DDD+número).
        if len(tel) < 10 or len(tel) > 11:
            messagebox.showwarning("Atenção",
                f"Telefone '{tel}' tem {len(tel)} dígito(s) — "
                "informe DDD + número (10 ou 11 dígitos).")
            return

        # Lido aqui (não só lá na frente, perto do INSERT) porque a
        # validação de cotas logo abaixo precisa saber se é o ADM isento
        # — ver comentário na validação.
        is_adm = getattr(self, "_cv_is_adm", tk.IntVar(value=0)).get()

        n_cotas_str = self._cv["cotas"].get().strip() or "1"
        try:
            n_cotas = int(n_cotas_str)
            # Achado real (revisão de UX, Rodada 70): ADM isento zera o
            # campo Cotas pra "0" (_cad_adm_toggle) de propósito — mas
            # essa validação rejeitava QUALQUER cotas<1 incondicionalmente,
            # então cadastrar o ADM isento sempre batia em "Número de
            # cotas inválido!" e travava, 100% das vezes. 0 cotas só é
            # válido quando é o próprio ADM marcado como isento.
            cotas_minima = 0 if is_adm else 1
            if n_cotas < cotas_minima: raise ValueError
        except:
            messagebox.showwarning("Atenção","Número de cotas inválido!"); return

        valor_esp  = to_float(self._cv["valor"].get())
        b = self.db.fetchone(
            "SELECT valor_parcela, valor_total, nome, num_participantes FROM boloes WHERE id=?",(bid,))
        parc       = b["valor_parcela"]     if b else 0
        bolao_nome = b["nome"]              if b else "-"
        max_cotas  = b["num_participantes"] if b else 0

        # ── Verificar limite de cotas do bolão ───────────────────
        # Achado real (revisão de UX, Rodada 70): essa checagem ficava
        # DEPOIS de criar a pessoa nova em "pessoas" (bloco abaixo) — se
        # o limite estourasse, o INSERT em "participantes" era abortado,
        # mas a pessoa já tinha sido criada, ficando órfã (sem nenhum
        # participante apontando pra ela). Movida pra ANTES de mexer em
        # "pessoas": não depende de pessoa_id, só de bid/n_cotas.
        cotas_ocupadas, max_cotas = self._get_cotas_ocupadas(bid)
        if max_cotas > 0:
            cotas_livres = max_cotas - cotas_ocupadas
            if n_cotas > cotas_livres:
                messagebox.showwarning("Limite Atingido",
                    f"O bolão tem {max_cotas} cotas no total.\n"
                    f"Cotas ocupadas: {cotas_ocupadas}\n"
                    f"Cotas livres:   {cotas_livres}\n\n"
                    f"Você está tentando adicionar {n_cotas} cota(s).\n\n"
                    f"Para adicionar mais, edite o bolão em\n"
                    f"'Gerenciar Bolões → Editar' e aumente o número de cotas.")
                return

        # Achado real (revisão de UX, Rodada 70): não existia nenhuma
        # trava contra cadastrar um SEGUNDO administrador no mesmo
        # bolão — um clique errado no checkbox ADM criava dois
        # participantes com is_adm=1 sem aviso nenhum.
        if is_adm:
            outro_adm = self.db.fetchone(
                "SELECT nome FROM participantes WHERE bolao_id=? AND is_adm=1 AND ativo=1",
                (bid,))
            if outro_adm:
                if not messagebox.askyesno("Administrador já definido",
                        f"'{outro_adm['nome']}' já está marcado como "
                        f"administrador deste bolão.\n\n"
                        f"Marcar '{nome}' também como administrador?"):
                    return

        # ── Verifica se telefone já existe na tabela pessoas ─────
        pessoa_existente = self.db.fetchone(
            "SELECT * FROM pessoas WHERE telefone=?", (tel,))

        if pessoa_existente:
            # Verifica se já está cadastrado NESTE bolão
            ja_neste = self.db.fetchone(
                "SELECT id FROM participantes WHERE pessoa_id=? AND bolao_id=? AND ativo=1",
                (pessoa_existente["id"], bid))
            if ja_neste:
                messagebox.showwarning("Participante já cadastrado",
                    f"'{pessoa_existente['nome']}' (tel: {tel})\n"
                    f"já está cadastrado neste bolão!")
                return
            # Pergunta se quer usar os dados existentes
            resp = messagebox.askyesno("Participante encontrado",
                f"Telefone {tel} já cadastrado:\n\n"
                f"Nome: {pessoa_existente['nome']}\n"
                f"PIX:  {pessoa_existente['chave_pix'] or '—'}\n\n"
                f"Usar esses dados para o cadastro?")
            if resp:
                nome = pessoa_existente["nome"]
                pix  = pessoa_existente["chave_pix"] or self._cv["pix"].get().strip()
                self._cv["nome"].delete(0,"end"); self._cv["nome"].insert(0, nome)
            else:
                pix = self._cv["pix"].get().strip()
            pessoa_id = pessoa_existente["id"]
            # Atualiza PIX se novo
            if pix and not pessoa_existente["chave_pix"]:
                self.db.execute("UPDATE pessoas SET chave_pix=? WHERE id=?",
                                (pix, pessoa_id))
        else:
            # Cria nova pessoa
            pix = self._cv["pix"].get().strip()
            self.db.execute(
                "INSERT INTO pessoas (nome,telefone,chave_pix) VALUES (?,?,?)",
                (nome, tel, pix))
            pessoa_id = self.db.fetchone("SELECT last_insert_rowid() as id")["id"]

        self.db.execute(
            "INSERT INTO participantes (bolao_id,pessoa_id,nome,telefone,chave_pix,"
            "valor_esperado,observacoes,is_adm) VALUES (?,?,?,?,?,?,?,?)",
            (bid, pessoa_id, nome, tel, pix,
             valor_esp, self._cv["obs"].get("1.0","end").strip(), is_adm))

        pid_novo = self.db.fetchone("SELECT last_insert_rowid() as id")["id"]

        # Resumo no label do popup — pulado quando silencioso (chamado
        # por _cadastrar_e_pagar, que mostra UM resumo só no final, já
        # juntando cadastro + pagamento). Era messagebox antes: cadastrar
        # vários participantes seguidos (o popup fica aberto de propósito
        # pra isso) não pode exigir clicar OK a cada um.
        if not silencioso:
            resumo = f"✅ {nome} cadastrado em {bolao_nome} — {n_cotas} cota(s), {fmt_brl(valor_esp)}"
            if is_adm:
                resumo += "  👑 Administrador"
            if parc and parc > 0:
                try:
                    total_parc = round(valor_esp / parc) if parc > 0 else 0
                    if total_parc > 0:
                        resumo += f"  ({total_parc}x de {fmt_brl(parc)})"
                except: pass
            try:
                self._cad_status_lbl.configure(text=resumo, fg="#1D9E75")
            except Exception: pass

        for k,w in self._cv.items():
            (w.delete("1.0","end") if isinstance(w,tk.Text) else w.delete(0,"end"))
        self._cv["cotas"].insert(0,"1")
        # Limpa checkbox ADM e label
        try:
            self._cv_is_adm.set(0)
            self._cad_adm_lbl.configure(text="", fg="#888")
        except: pass
        self._refresh_all()
        self._preencher_valor_cad()
        self._cad_preencher_pago_parcela()
        if retornar_pid:
            return pid_novo, nome, bolao_nome

    def _imp_buscar(self):
        """Busca participantes em TODOS os bolões pelo nome digitado — ao
        vivo, a cada tecla (trace no _imp_entry_var), mesmo padrão já
        usado na lista de participantes (_financeiro_filtrar). Por isso
        nada aqui pode ser messagebox — apareceria a cada tecla digitada."""
        bid_atual = self.bid.get()
        termo = _sem_acento(self._imp_entry_var.get())
        self._imp_busca_tree.delete(*self._imp_busca_tree.get_children())

        if len(termo) < 2:
            self._imp_status_lbl.configure(
                text="Digite ao menos 2 letras do nome para buscar.", fg="#888")
            return

        rows = self.db.fetchall("""
            SELECT DISTINCT p.id, p.nome, p.telefone, p.chave_pix, p.pessoa_id,
                   b.nome as bolao_nome,
                   ps.nome as pessoa_nome, ps.telefone as pessoa_telefone
            FROM participantes p
            JOIN boloes b ON p.bolao_id = b.id
            LEFT JOIN pessoas ps ON ps.id = p.pessoa_id
            WHERE p.ativo = 1
              AND p.bolao_id != ?
            ORDER BY p.nome, b.nome
        """, (bid_atual or 0,))
        # v9.0: filtra em Python — o LOWER/LIKE do SQLite diferencia acento
        rows = [r for r in rows if termo in _sem_acento(r["nome"])
                or termo in _sem_acento(r["pessoa_nome"])]

        if not rows:
            self._imp_status_lbl.configure(
                text="Nenhum participante encontrado com esse nome.", fg="#888")
            return

        self._imp_status_lbl.configure(
            text="Após importar, ajuste o valor de cotas/valor esperado no formulário abaixo se necessário.",
            fg="#888")

        vistos = set()
        for r in rows:
            # Dedup por pessoa_id (o vínculo REAL, já corrigido pela
            # unificação de duplicados) em vez de nome+telefone da
            # própria linha de "participantes". Achado real: telefone
            # em "participantes" é uma CÓPIA denormalizada por linha —
            # ao unificar dois cadastros de "pessoas", só a linha
            # REAPONTADA na unificação tem essa cópia atualizada; uma
            # linha de participação num bolão MAIS ANTIGO, que já
            # apontava pro principal antes da unificação, nunca é
            # tocada e guarda a cópia velha (às vezes sem telefone) pra
            # sempre — por isso a mesma pessoa continuava aparecendo
            # duplicada aqui mesmo depois de "unificar" com sucesso.
            # Mostra o nome/telefone de "pessoas" (fonte atual, já
            # corrigida) quando existe o vínculo, não a cópia da linha.
            nome_exibir = r["pessoa_nome"] or r["nome"]
            tel_exibir  = r["pessoa_telefone"] or r["telefone"]
            if r["pessoa_id"]:
                chave = ("pid", r["pessoa_id"])
            else:
                tel_norm = re.sub(r"\D", "", tel_exibir or "")
                chave = ("nometel", nome_exibir.strip().lower(), tel_norm)
            if chave not in vistos:
                vistos.add(chave)
                self._imp_busca_tree.insert("","end", iid=str(r["id"]), values=(
                    nome_exibir, tel_exibir or "-",
                    r["chave_pix"] or "-", r["bolao_nome"]))

    def _imp_importar(self):
        """Importa o membro selecionado na tabela de busca para o formulário de cadastro."""
        sel = self._imp_busca_tree.selection()
        if not sel:
            messagebox.showwarning("Atenção","Selecione um participante na lista!"); return

        pid_orig = int(sel[0])
        pt = self.db.fetchone("SELECT * FROM participantes WHERE id=?", (pid_orig,))
        if not pt: return

        # Achado real (revisão de UX, Rodada 70): _imp_buscar já prefere
        # nome/telefone de "pessoas" (fonte corrigida pela unificação de
        # duplicados) na HORA DE MOSTRAR a lista — mas este import usava
        # direto a cópia denormalizada de "participantes", sem passar
        # pelo mesmo JOIN. Resultado: o admin via um nome/telefone já
        # corrigido na lista, clicava Importar, e o formulário vinha
        # preenchido com o dado ANTIGO (pré-unificação) da linha
        # original, não com o que estava sendo exibido. PIX segue vindo
        # de "participantes" mesmo (tabela "pessoas" não tem PIX mais
        # atual que essa cópia garantidamente).
        pessoa = self.db.fetchone("SELECT nome, telefone FROM pessoas WHERE id=?",
                                   (pt["pessoa_id"],)) if pt["pessoa_id"] else None
        nome_imp = (pessoa["nome"] if pessoa and pessoa["nome"] else pt["nome"])
        tel_imp  = (pessoa["telefone"] if pessoa and pessoa["telefone"] else pt["telefone"])

        # Preenche o formulário principal com os dados do membro selecionado
        for k, w in self._cv.items():
            if isinstance(w, tk.Text):
                w.delete("1.0","end")
            else:
                w.delete(0,"end")

        self._cv["nome"].insert(0, nome_imp)
        self._cv["tel"].insert(0,  tel_imp or "")
        self._cv["pix"].insert(0,  pt["chave_pix"] or "")
        self._cv["cotas"].insert(0, "1")
        if pt["observacoes"]:
            self._cv["obs"].insert("1.0", pt["observacoes"])

        # Calcula o valor esperado (1 cota x valor do bolão ativo) em vez
        # de deixar "0,00" fixo — mesma lógica usada ao digitar cotas.
        self._preencher_valor_cad()
        # O loop acima limpa TODOS os campos de self._cv, inclusive
        # "valor_pago" — sem recalcular aqui, cadastrar+pagar logo após
        # importar registraria R$ 0,00 (achado ao implementar o campo).
        self._cad_preencher_pago_parcela()

        # Limpa a tabela de busca — apenas a da aba Cadastrar
        self._imp_busca_tree.delete(*self._imp_busca_tree.get_children())
        self._imp_entry_var.set("")

        self._imp_status_lbl.configure(
            text=f"✅ '{pt['nome']}' importado — confira cotas/valor/pagamento acima e clique em CADASTRAR.",
            fg="#1D9E75")

    def _abrir_popup_editar_participante(self, participante_id=None):
        """Popup de edição de participante — antes era a aba própria
        "✏ Editar Participante". Achado na revisão de design (5 agentes,
        pedido do usuário): os 2 pontos que abrem este popup hoje
        (duplo-clique na lista, botão "✏ Editar Cadastro" no painel de
        detalhe) SEMPRE sabem o participante — mas o popup recriava uma
        combobox com TODOS os participantes de novo e "re-selecionava"
        via regex no texto, like um segundo seletor duplicando a lista
        mestre que o usuário já usou pra chegar até aqui. Agora, quando
        participante_id é informado, pula a combobox inteiramente — só
        um rótulo com o nome + formulário já carregado. A combobox só
        volta a aparecer no caso órfão (chamado sem id nenhum), que não
        tem nenhum chamador hoje mas é mantido como caminho de segurança."""
        win = tk.Toplevel(self.root)
        win.title("Editar Participante")
        win.geometry("560x400")
        win.configure(bg=CORES["bg_frame"])
        win.grab_set(); win.lift(); win.focus_force()
        p = win

        self._cad_edit_pid = participante_id
        top = tk.Frame(p, bg=CORES["bg_frame"]); top.pack(fill="x", padx=20, pady=12)

        if participante_id is None:
            tk.Label(top, text="Participante:", bg=CORES["bg_frame"],
                     fg=CORES["fg_label"], font=("Arial",9,"bold")).pack(side="left")
            self.cad_edit_cb = ttk.Combobox(top, width=42, state="readonly", font=("Arial",10))
            self.cad_edit_cb.pack(side="left", padx=8)
            self.cad_edit_cb.bind("<<ComboboxSelected>>", self._cad_edit_sel)
            bid = self.bid.get()
            todos = self.db.fetchall(
                "SELECT * FROM participantes WHERE bolao_id=? AND ativo=1 ORDER BY nome", (bid,))
            self.cad_edit_cb["values"] = [f"{dict(pt)['nome']} (ID: {dict(pt)['id']})" for pt in todos]
        else:
            pt0 = self.db.fetchone("SELECT nome FROM participantes WHERE id=?", (participante_id,))
            tk.Label(top, text="✏ Editando: " + (pt0["nome"] if pt0 else "—"),
                     bg=CORES["bg_frame"], fg=CORES["fg_title"],
                     font=("Arial",11,"bold")).pack(side="left")

        self._cad_edit_form_frame = tk.Frame(p, bg=CORES["bg_frame"])
        self._cad_edit_form_frame.pack(fill="x", padx=20)
        # Formulário preenchido ao selecionar
        self._cad_edit_vars = {}
        fields = [("Nome Completo:*","nome"),("Telefone:","telefone"),
                  ("Chave PIX:","chave_pix"),("Valor Esperado (R$):","valor_esperado"),
                  ("Observações:","observacoes")]
        sec_e = section(self._cad_edit_form_frame, "EDITAR DADOS DO PARTICIPANTE")
        sec_e.pack(fill="x", pady=8); sec_e.columnconfigure(1, weight=1)
        for i,(lbl,key) in enumerate(fields):
            tk.Label(sec_e, text=lbl, bg=CORES["bg_section"], fg=CORES["fg_label"],
                     font=("Arial",9,"bold")).grid(row=i,column=0,sticky="w",padx=(0,12),pady=6)
            w = entry(sec_e, width=45); w.grid(row=i, column=1, sticky="ew", pady=6)
            self._cad_edit_vars[key] = w
        bf = tk.Frame(sec_e, bg=CORES["bg_section"]); bf.grid(row=6,column=0,columnspan=2,sticky="w",pady=8)
        btn(bf,"💾 SALVAR ALTERAÇÕES",CORES["btn_verde"],self._cad_edit_salvar,width=22).pack(side="left",padx=4)
        btn(bf,"Fechar",CORES["btn_cinza"],win.destroy,width=10).pack(side="left",padx=4)

        if participante_id is not None:
            self._cad_edit_carregar(participante_id)

    def _cad_edit_carregar(self, pid):
        pt = self.db.fetchone("SELECT * FROM participantes WHERE id=?", (pid,))
        if not pt: return
        for key, w in self._cad_edit_vars.items():
            w.delete(0,"end")
            val = pt[key] if pt[key] is not None else ""
            if key == "valor_esperado":
                try: val = f"{float(val):.2f}".replace(".",",")
                except: val = "0,00"
            w.insert(0, str(val))

    def _cad_edit_sel(self, e=None):
        sel = self.cad_edit_cb.get()
        if not sel: return
        import re as _re
        m = _re.search(r"\(ID: (\d+)\)", sel)
        if not m: return
        self._cad_edit_pid = int(m.group(1))
        self._cad_edit_carregar(self._cad_edit_pid)

    def _cad_edit_salvar(self):
        pid = getattr(self, "_cad_edit_pid", None)
        if not pid: messagebox.showwarning("Atenção","Selecione um participante!"); return
        nome = self._cad_edit_vars["nome"].get().strip()
        if not nome: messagebox.showwarning("Atenção","Nome é obrigatório!"); return
        # Só dígitos — mesmo achado de _cadastrar: telefone salvo com
        # formatações diferentes pra mesma pessoa fragmenta ela em vários
        # registros de "pessoas" ao longo do tempo.
        tel = re.sub(r"\D", "", self._cad_edit_vars["telefone"].get() or "")
        pix = self._cad_edit_vars["chave_pix"].get().strip()
        self.db.execute(
            "UPDATE participantes SET nome=?,telefone=?,chave_pix=?,valor_esperado=?,observacoes=? WHERE id=?",
            (nome, tel, pix,
             to_float(self._cad_edit_vars["valor_esperado"].get()),
             self._cad_edit_vars["observacoes"].get(), pid))
        # Propaga pro registro em "pessoas" ligado a este participante —
        # sem isso, editar aqui só corrigia a cópia deste bolão, e a
        # busca/importação de outro bolão continuava mostrando os dados
        # antigos (ou até uma pessoa "diferente", se o telefone tivesse
        # sido só reformatado, não corrigido de fato).
        pt = self.db.fetchone("SELECT pessoa_id FROM participantes WHERE id=?", (pid,))
        aviso_extra = ""
        if pt and pt["pessoa_id"]:
            try:
                self.db.execute(
                    "UPDATE pessoas SET nome=?, telefone=?, chave_pix=? WHERE id=?",
                    (nome, tel, pix, pt["pessoa_id"]))
            except sqlite3.IntegrityError:
                # Esse telefone (já sem formatação) já pertence a outro
                # registro em "pessoas" — provavelmente a mesma pessoa
                # duplicada. Não trava a edição do participante por isso;
                # só avisa que a limpeza real precisa da ferramenta de
                # unificar duplicados.
                aviso_extra = ("\n\n⚠ Esse telefone já pertence a outra pessoa "
                    "cadastrada — use '🧹 Unificar Duplicados' na lista de "
                    "participantes pra juntar os dois registros.")
        messagebox.showinfo("Salvo","Participante atualizado!" + aviso_extra)
        self._refresh_all()

    # ════════════════════════════════════════════════════════════
    #  ABA CADASTRAR — Lista / Remover
    # ════════════════════════════════════════════════════════════
    def _build_financeiro(self):
        """Seção "Participantes" da aba Financeiro — redesenho do zero
        (Rodada 86), a pedido do usuário: o layout lista+detalhe fixo
        (Rodada 83/84) virou uma lista rolável de linhas em ACORDEÃO,
        largura cheia. Dois problemas resolvidos de uma vez: (1) não
        existia nenhum resumo financeiro agregado nessa tela — agora tem,
        sempre visível no topo; (2) a divisão fixa em 2 colunas desperdiçava
        espaço pra quem só queria ver a lista, e forçava rolagem dupla
        (lista estreita + painel). Cada participante expande no próprio
        lugar — mesmo conteúdo completo de antes (cards, observações,
        registrar pagamento, histórico), só desenhado dentro da própria
        linha em vez de um painel fixo ao lado (ver
        _financeiro_construir_detalhe, que reaproveita _pag_info sem
        mudar a lógica dela, só ONDE ela desenha). Só 1 linha fica aberta
        por vez (acordeão) — é isso que permite continuar reaproveitando
        os widgets de formulário ÚNICOS que já existiam (self.pag_val
        etc.), sem precisar de uma instância por participante."""
        p = self.tab_perfil

        # ── Resumo financeiro (NOVO — não existia antes nesta tela) ──
        kpi_row = tk.Frame(p, bg=CORES["bg_frame"]); kpi_row.pack(fill="x", padx=16, pady=(12,8))
        self._fin_kpi_labels = {}
        for chave, titulo, cor in [
            ("total",       "👥 PARTICIPANTES",     "#2196F3"),
            ("arrecadado",  "💰 TOTAL ARRECADADO",  "#1D9E75"),
            ("pendente",    "⏳ TOTAL PENDENTE",    "#e67e22"),
            ("status",      "📊 QUITADOS·EM DIA·PENDENTES", "#8e44ad"),
        ]:
            c = tk.Frame(kpi_row, bg=cor, padx=14, pady=10)
            c.pack(side="left", fill="both", expand=True, padx=4)
            tk.Label(c, text=titulo, bg=cor, fg="white", font=("Arial",8,"bold")).pack(anchor="w")
            lv = tk.Label(c, text="—", bg=cor, fg="white", font=("Arial",14,"bold"))
            lv.pack(anchor="w", pady=(2,0))
            self._fin_kpi_labels[chave] = lv

        # ── Barra de ações e filtros ──────────────────────────────────
        top = tk.Frame(p, bg=CORES["bg_frame"]); top.pack(fill="x", padx=16, pady=(0,6))
        btn(top,"➕ Incluir Participante",CORES["btn_azul"],
            self._abrir_popup_novo_participante,width=20).pack(side="left",padx=(0,8))
        btn_secundario(top,"🧹 Unificar","#6e6e73",self._unificar_duplicados,width=10).pack(side="left",padx=2)

        tk.Label(top, text="🔎", bg=CORES["bg_frame"], fg=CORES["fg_label"],
                 font=("Arial",9,"bold")).pack(side="left", padx=(16,2))
        self._fin_busca_var = tk.StringVar()
        e_busca = entry(top, width=20, textvariable=self._fin_busca_var)
        e_busca.pack(side="left", padx=(0,8))
        self._fin_busca_var.trace_add("write", lambda *a: self._financeiro_filtrar())

        self._fin_filtro_status = "todos"
        self._fin_filtro_btns = {}
        for chave, label in [("todos","Todos"),("quitado","✅ Quitados"),
                              ("emdia","🟦 Em Dia"),("pendente","⚠ Pendentes")]:
            b = tk.Button(top, text=label, font=("Arial",8,"bold"),
                          relief="flat", bd=0, padx=10, pady=5, cursor="hand2",
                          command=lambda c=chave: self._financeiro_set_filtro(c))
            b.pack(side="left", padx=2)
            self._fin_filtro_btns[chave] = b
        self._financeiro_atualizar_botoes_filtro()

        # ── Lista rolável de participantes (acordeão) — mesma técnica
        # Canvas+Frame+Scrollbar já usada em _build_inicio_lista e
        # _build_dashboard, mouse-wheel ligado só com o cursor em cima. ──
        sec = section(p, "PARTICIPANTES DO BOLÃO ATIVO")
        sec.pack(fill="both", expand=True, padx=16, pady=(0,12))
        canvas = tk.Canvas(sec, bg=CORES["bg_frame"], highlightthickness=0)
        sb = ttk.Scrollbar(sec, orient="vertical", command=canvas.yview)
        canvas.configure(yscrollcommand=sb.set)
        sb.pack(side="right", fill="y")
        canvas.pack(side="left", fill="both", expand=True)
        self._fin_lista_frame = tk.Frame(canvas, bg=CORES["bg_frame"])
        canvas_window = canvas.create_window((0,0), window=self._fin_lista_frame, anchor="nw")
        canvas.bind("<Configure>", lambda e: canvas.itemconfig(canvas_window, width=e.width))
        self._fin_lista_frame.bind(
            "<Configure>", lambda e: canvas.configure(scrollregion=canvas.bbox("all")))
        def _scroll(e): canvas.yview_scroll(int(-1*(e.delta/120)), "units")
        canvas.bind("<Enter>", lambda e: canvas.bind_all("<MouseWheel>", _scroll))
        canvas.bind("<Leave>", lambda e: canvas.unbind_all("<MouseWheel>"))

        self._fin_dados_full = []
        self._fin_linha_containers = {}
        self._fin_linha_chevrons = {}
        self._pag_pid_atual = None

    def _financeiro_set_filtro(self, chave):
        self._fin_filtro_status = chave
        self._financeiro_atualizar_botoes_filtro()
        self._financeiro_filtrar()

    def _financeiro_atualizar_botoes_filtro(self):
        for chave, b in self._fin_filtro_btns.items():
            ativo = chave == self._fin_filtro_status
            b.configure(bg=("#2196F3" if ativo else "#e5e5ea"),
                        fg=("white" if ativo else "#1d1d1f"))

    def _financeiro_lista_load(self):
        """Recalcula os dados de TODOS os participantes do bolão ativo
        (status de 3 estados via _status_part_adm/_n_cotas_participante —
        mesmos helpers centrais do Dashboard/Relatório, corrigido na
        Rodada 84) e os KPIs agregados do topo, depois reconstrói a lista
        (_financeiro_filtrar cuida de aplicar busca/filtro e preservar
        qual linha estava expandida)."""
        bid = self.bid.get()
        self._fin_dados_full = []
        if not bid:
            self._financeiro_atualizar_kpis()
            self._financeiro_filtrar()
            return
        b   = self.db.fetchone("SELECT * FROM boloes WHERE id=?", (bid,))
        bd  = dict(b) if b else {}
        vt  = float(bd.get("valor_total",0) or 0)
        adm_paga       = bd.get("adm_paga", 0)
        adm_nome_lower = (bd.get("adm_nome","") or "").strip().lower()
        _,parc_esp,parc = self._calc_parcela_atual(bd)
        parts = self.db.fetchall(
            "SELECT * FROM participantes WHERE bolao_id=? AND ativo=1 ORDER BY nome",(bid,))
        adm_ja_listado = False
        for pt in parts:
            pt_d = dict(pt)
            pago_row = self.db.fetchone(
                "SELECT SUM(valor) as t FROM pagamentos WHERE participante_id=? AND bolao_id=?",
                (pt_d["id"], bid))
            pago   = pago_row["t"] or 0
            ve     = pt_d["valor_esperado"] or 0
            cotas  = self._n_cotas_participante(ve, vt)
            eh_adm = bool(pt_d.get("is_adm")) or (
                adm_nome_lower and adm_nome_lower in pt_d["nome"].lower())
            status_raw, tag, _pago_f, saldo_f = self._status_part_adm(
                {"is_adm": eh_adm}, pago, ve,
                *_esp_parcela_status(self.db, bd, pt_d["id"], ve, parc_esp, parc, cotas), adm_paga)
            saldo = saldo_f if saldo_f is not None else max(0, ve - pago)
            adm_ja_listado = adm_ja_listado or bool(eh_adm)
            self._fin_dados_full.append({
                "isento": bool(eh_adm) and not adm_paga,
                "id": pt_d["id"], "nome": pt_d["nome"], "telefone": pt_d["telefone"] or "-",
                "cotas": cotas, "pago": pago, "ve": ve, "saldo": saldo,
                "status_label": status_raw.title(), "tag": tag,
            })
        # v8.9: o administrador isento também participa do bolão
        linha_adm = _linha_adm_isento(bd, adm_ja_listado)
        if linha_adm:
            self._fin_dados_full.insert(0, linha_adm)
        self._financeiro_atualizar_kpis()
        self._financeiro_filtrar()

    def _financeiro_atualizar_kpis(self):
        dados = self._fin_dados_full
        total_arrecadado = sum(d["pago"] for d in dados)
        total_pendente   = sum(d["saldo"] for d in dados)
        n_quitado  = sum(1 for d in dados if d["tag"] == "quitado")
        n_emdia    = sum(1 for d in dados if d["tag"] == "emdia")
        n_pendente = sum(1 for d in dados if d["tag"] == "pendente")
        self._fin_kpi_labels["total"].configure(text=_texto_total_participantes(dados))
        self._fin_kpi_labels["arrecadado"].configure(text=fmt_brl(total_arrecadado))
        self._fin_kpi_labels["pendente"].configure(text=fmt_brl(total_pendente))
        self._fin_kpi_labels["status"].configure(text=f"✅{n_quitado}  🟦{n_emdia}  ⚠{n_pendente}")

    def _financeiro_filtrar(self):
        """Reconstrói a lista rolável a partir de _fin_dados_full,
        aplicando busca + filtro de status — chamada tanto pela digitação
        na busca/clique nos filtros quanto por _financeiro_lista_load
        (dado novo). Preserva qual participante estava com a linha
        expandida (por id), igual _filtrar_cad_lista fazia com a seleção
        da treeview antiga."""
        termo = _sem_acento(self._fin_busca_var.get()) if hasattr(self, "_fin_busca_var") else ""
        pid_aberto = getattr(self, "_pag_pid_atual", None)
        for w in self._fin_lista_frame.winfo_children():
            w.destroy()
        self._fin_linha_containers = {}
        self._fin_linha_chevrons = {}
        self._pag_pid_atual = None
        algum = False
        for d in getattr(self, "_fin_dados_full", []):
            if termo and termo not in _sem_acento(d["nome"]):
                continue
            if self._fin_filtro_status != "todos" and d["tag"] != self._fin_filtro_status:
                continue
            self._financeiro_criar_linha(self._fin_lista_frame, d)
            algum = True
        if not algum:
            tk.Label(self._fin_lista_frame, text="Nenhum participante encontrado.",
                     bg=CORES["bg_frame"], fg="#888", font=("Arial",9,"italic")).pack(pady=20)
        if pid_aberto and pid_aberto in self._fin_linha_containers:
            self._financeiro_expandir_linha(pid_aberto)

    def _financeiro_criar_linha(self, parent, dados):
        """Desenha 1 linha da lista (estado colapsado): nome, status,
        saldo resumido, atalho de pagamento rápido (reaproveita o popup
        já existente _abrir_popup_registrar_pagamento, sem precisar
        expandir a linha — ação mais usada ao alcance de 1 clique) e um
        chevron. Clicar em qualquer parte da linha (fora do atalho)
        chama _financeiro_toggle_linha."""
        pid = dados["id"]
        cor_st   = {"quitado":"#1D9E75","emdia":"#2196F3","pendente":"#e67e22"}[dados["tag"]]
        icone_st = {"quitado":"✅","emdia":"🟦","pendente":"⚠"}[dados["tag"]]

        linha = tk.Frame(parent, bg="#ffffff", highlightbackground="#e5e5ea", highlightthickness=1)
        linha.pack(fill="x", pady=3, padx=2)

        header = tk.Frame(linha, bg="#ffffff", cursor="hand2")
        header.pack(fill="x", padx=14, pady=10)

        esq = tk.Frame(header, bg="#ffffff"); esq.pack(side="left", fill="x", expand=True)
        tk.Label(esq, text=dados["nome"], bg="#ffffff", fg="#1d1d1f",
                 font=("Arial",10,"bold")).pack(anchor="w")
        cotas_txt = f"{fmt_cotas(dados['cotas'])} cota" + ("s" if dados["cotas"] > 1 else "")
        detalhe = ("Administrador · não paga" if pid is None
                   else f"Saldo {fmt_brl(dados['saldo'])}")
        tk.Label(esq, text=f"{cotas_txt} · {detalhe}",
                 bg="#ffffff", fg="#6e6e73", font=("Arial",8)).pack(anchor="w")

        dir_ = tk.Frame(header, bg="#ffffff"); dir_.pack(side="right")
        badge = tk.Frame(dir_, bg=cor_st, padx=10, pady=4)
        badge.pack(side="left", padx=(0,8))
        tk.Label(badge, text=f"{icone_st} {dados['status_label']}", bg=cor_st, fg="white",
                 font=("Arial",8,"bold")).pack()
        if pid is None:  # administrador isento: sem ficha e sem pagamento
            header.configure(cursor="")
            return
        btn_atalho = tk.Button(dir_, text="💳", font=("Arial",12), relief="flat", bd=0,
                                bg="#ffffff", fg="#2196F3", activebackground="#e5e5ea",
                                cursor="hand2",
                                command=lambda: self._financeiro_pagamento_rapido(pid, dados))
        btn_atalho.pack(side="left", padx=4)
        chevron = tk.Label(dir_, text="▸", bg="#ffffff", fg="#6e6e73", font=("Arial",11,"bold"))
        chevron.pack(side="left", padx=(6,0))
        self._fin_linha_chevrons[pid] = chevron

        def _ligar_clique(widget):
            widget.bind("<Button-1>", lambda e: self._financeiro_toggle_linha(pid))
            for filho in widget.winfo_children():
                if filho is not btn_atalho:
                    _ligar_clique(filho)
        _ligar_clique(header)

        detalhe_container = tk.Frame(linha, bg=CORES["bg_frame"])
        self._fin_linha_containers[pid] = detalhe_container

    def _financeiro_toggle_linha(self, pid):
        if self._pag_pid_atual == pid:
            self._financeiro_colapsar_linha(pid)
        else:
            self._financeiro_expandir_linha(pid)

    def _financeiro_expandir_linha(self, pid):
        if self._pag_pid_atual is not None and self._pag_pid_atual != pid:
            self._financeiro_colapsar_linha(self._pag_pid_atual)
        container = self._fin_linha_containers.get(pid)
        if container is None:
            return
        self._pag_pid_atual = pid
        container.pack(fill="x", padx=14, pady=(0,12))
        self._financeiro_construir_detalhe(container, pid)
        chevron = self._fin_linha_chevrons.get(pid)
        if chevron: chevron.configure(text="▾")

    def _financeiro_colapsar_linha(self, pid):
        container = self._fin_linha_containers.get(pid)
        if container is not None:
            for w in container.winfo_children():
                w.destroy()
            container.pack_forget()
        chevron = self._fin_linha_chevrons.get(pid)
        if chevron: chevron.configure(text="▸")
        if self._pag_pid_atual == pid:
            self._pag_pid_atual = None

    def _financeiro_pagamento_rapido(self, pid, dados):
        """Atalho "💳" na linha colapsada — abre o popup de registro
        rápido já usado em todo o sistema (Dashboard, etc.), sem precisar
        expandir a linha primeiro."""
        self._abrir_popup_registrar_pagamento(
            pid, self.bid.get(), valor_sugerido=dados.get("saldo", 0), nome_exibicao=dados["nome"])

    def _financeiro_remover(self, pid):
        """Equivalente ao antigo _cad_remover, agora recebendo o id
        direto (botão dentro da linha expandida) em vez de ler seleção de
        uma Treeview que não existe mais."""
        pt = self.db.fetchone("SELECT * FROM participantes WHERE id=?", (pid,))
        if not pt: return
        dep = self.db.fetchone(
            "SELECT COUNT(*) as n FROM pagamentos WHERE participante_id=? AND depositado=1",(pid,))
        if dep["n"] > 0:
            messagebox.showerror("Operação Bloqueada",
                f"Não é possível remover '{pt['nome']}'.\n\n"
                f"Este participante possui {dep['n']} pagamento(s) já depositado(s).\n\n"
                f"Para remover, primeiro corrija os depósitos na aba Depósitos.")
            return
        if messagebox.askyesno("Confirmar",
            f"Remover '{pt['nome']}' do bolão?\n\nEsta ação não pode ser desfeita."):
            self.db.execute("UPDATE participantes SET ativo=0 WHERE id=?", (pid,))
            self._log("Remover participante",
                f"{pt['nome']} (tel: {pt['telefone'] or '-'}, ID {pid})")
            messagebox.showinfo("Removido","Participante removido.")
            self._refresh_all()

    def _sincronizar_telefones_participantes(self):
        """Sincroniza a cópia denormalizada participantes.telefone (uma
        por linha, uma por bolão) com pessoas.telefone (a fonte atual) —
        idempotente, roda sempre que "Unificar Duplicados" é aberto
        (Rodada 61), pra corrigir de uma vez qualquer resíduo deixado
        por uma unificação feita ANTES dessa correção existir. Nunca
        apaga um telefone: só copia quando a pessoa TEM telefone."""
        self.db.execute("""
            UPDATE participantes
            SET telefone = (SELECT telefone FROM pessoas WHERE pessoas.id = participantes.pessoa_id)
            WHERE pessoa_id IN (SELECT id FROM pessoas WHERE telefone IS NOT NULL AND telefone != '')
        """)

    def _unificar_duplicados(self):
        """Detecta e junta registros de 'pessoas' que são a MESMA pessoa
        real. Achado (Rodada 59): agrupar só por telefone (como era
        antes) deixava passar o caso mais comum — um dos dois cadastros
        sem telefone nenhum (ex.: importado antes do telefone virar
        campo confiável), que nunca comparava com o registro "certo" da
        mesma pessoa e continuava aparecendo duplicado pra sempre.
        Lógica de agrupamento em _calcular_grupos_duplicados() (módulo-
        level, testada em test/test_bolao_pro_v3.py) — aqui só cuida da
        tela e da gravação.

        Sempre roda _sincronizar_telefones_participantes() primeiro,
        independente de achar duplicata NOVA ou não (Rodada 61) — sem
        isso, uma pessoa já unificada ANTES da correção da Rodada 61
        (que passou a atualizar TODAS as linhas de participantes do
        principal, não só as reapontadas na hora) continuava com cópias
        de telefone desatualizadas escondidas em bolões mais antigos, e
        nunca mais apareceria aqui pra corrigir (pessoas já não tem mais
        duplicata nenhuma pra encontrar)."""
        self._sincronizar_telefones_participantes()
        pessoas = [dict(p) for p in self.db.fetchall("SELECT * FROM pessoas ORDER BY id")]
        if len(pessoas) < 2:
            messagebox.showinfo("Tudo certo", "Menos de 2 participantes cadastrados — nada pra unificar.")
            return

        grupos_seguros, grupos_conflito = _calcular_grupos_duplicados(pessoas)

        if not grupos_seguros and not grupos_conflito:
            messagebox.showinfo("Tudo certo",
                "Nenhum participante duplicado encontrado (cópias de telefone "
                "também foram conferidas e sincronizadas agora).")
            return

        win = tk.Toplevel(self.root)
        win.title("Unificar Participantes Duplicados")
        win.geometry("680x560")
        win.configure(bg=CORES["bg_section"])
        win.grab_set(); win.lift(); win.focus_force()

        tk.Label(win, text="🧹 PARTICIPANTES DUPLICADOS ENCONTRADOS",
                 bg=CORES["bg_section"], fg=CORES["fg_title"],
                 font=("Arial",12,"bold")).pack(pady=(14,4))

        if grupos_seguros:
            tk.Label(win,
                     text=f"{len(grupos_seguros)} grupo(s) prontos pra unificar automaticamente\n"
                          "(mesmo telefone, ou mesmo nome com um dos dois sem telefone).\n"
                          "O mais antigo de cada grupo vira o principal — os outros são apagados\n"
                          "e todo participante ligado a eles passa a apontar pro principal.",
                     bg=CORES["bg_section"], fg="#666", font=("Arial",9), justify="left").pack(pady=(0,6))

            fr = tk.Frame(win, bg=CORES["bg_section"], padx=16); fr.pack(fill="both", expand=True)
            fr_t, tv = make_tree(fr, {"Telefone":110,"Registros":500}, height=8)
            fr_t.pack(fill="both", expand=True)
            for tel, grp in grupos_seguros:
                nomes = "; ".join(f"{g['nome']} (ID {g['id']})" for g in grp)
                tv.insert("","end", values=(tel or "(sem telefone)", nomes))

        if grupos_conflito:
            tk.Label(win,
                     text=f"⚠ {len(grupos_conflito)} grupo(s) com o MESMO NOME mas telefones reais "
                          "diferentes — podem ser pessoas diferentes, então NÃO foram unificados "
                          "sozinhos. Confira e una manualmente na lista de Participantes se for o caso.",
                     bg=CORES["bg_section"], fg="#b8860b", font=("Arial",9,"bold"),
                     wraplength=620, justify="left").pack(pady=(10,6))

            frc = tk.Frame(win, bg=CORES["bg_section"], padx=16); frc.pack(fill="both", expand=True)
            frc_t, tvc = make_tree(frc, {"Nome":150,"Registros":460}, height=6)
            frc_t.pack(fill="both", expand=True)
            for grp in grupos_conflito:
                detalhe = "; ".join(f"ID {g['id']} — tel {g['telefone'] or '(sem)'}" for g in grp)
                tvc.insert("","end", values=(grp[0]["nome"], detalhe))

        def _confirmar_unificacao():
            if not grupos_seguros:
                messagebox.showinfo("Nada pra unificar",
                    "Só há grupos em conflito (telefones diferentes) — revise manualmente.")
                return
            if not messagebox.askyesno("Confirmar unificação",
                f"Unificar {len(grupos_seguros)} grupo(s) de participantes duplicados?\n\n"
                "Isso não apaga nenhum pagamento nem histórico — só junta os "
                "cadastros que são a mesma pessoa."):
                return
            grupos_unificados = 0
            registros_removidos = 0
            for tel_final, membros in grupos_seguros:
                grp_ordenado = sorted(membros, key=lambda g: g["id"])
                principal = grp_ordenado[0]
                outros = grp_ordenado[1:]
                for dup in outros:
                    if tel_final:
                        self.db.execute(
                            "UPDATE participantes SET pessoa_id=?, telefone=? WHERE pessoa_id=?",
                            (principal["id"], tel_final, dup["id"]))
                    else:
                        self.db.execute(
                            "UPDATE participantes SET pessoa_id=? WHERE pessoa_id=?",
                            (principal["id"], dup["id"]))
                    self.db.execute("DELETE FROM pessoas WHERE id=?", (dup["id"],))
                    self._log("Unificar participante duplicado",
                        f"{dup['nome']} (ID {dup['id']}) juntado em "
                        f"{principal['nome']} (ID {principal['id']})"
                        + (f", tel {tel_final}" if tel_final else " (sem telefone em comum)"))
                    registros_removidos += 1
                if tel_final:
                    self.db.execute("UPDATE pessoas SET telefone=? WHERE id=?",
                                     (tel_final, principal["id"]))
                    # Sem isso, as linhas de "participantes" do PRINCIPAL
                    # que já existiam ANTES desta unificação (bolões mais
                    # antigos) ficavam com a cópia de telefone velha pra
                    # sempre — só as linhas dos duplicados reapontados
                    # aqui em cima eram corrigidas. Achado real: a mesma
                    # pessoa continuava aparecendo "duplicada" em telas
                    # que leem o telefone direto de "participantes" (ex.:
                    # Importar Membro de Bolão Anterior), mesmo depois de
                    # uma unificação bem-sucedida.
                    self.db.execute("UPDATE participantes SET telefone=? WHERE pessoa_id=?",
                                     (tel_final, principal["id"]))
                grupos_unificados += 1
            win.destroy()
            messagebox.showinfo("Unificado",
                f"✅ {grupos_unificados} grupo(s) unificado(s) — "
                f"{registros_removidos} registro(s) duplicado(s) removido(s).")
            self._refresh_all()

        bf = tk.Frame(win, bg=CORES["bg_section"]); bf.pack(pady=12)
        btn(bf, "🧹 Unificar Todos os Seguros", CORES["btn_roxo"], _confirmar_unificacao, width=24).pack(side="left", padx=4)
        btn(bf, "Fechar", CORES["btn_cinza"], win.destroy, width=10).pack(side="left", padx=4)

    # ════════════════════════════════════════════════════════════
    #  ABA 2 — REGISTRAR PAGAMENTOS
    # ════════════════════════════════════════════════════════════
    def _financeiro_construir_detalhe(self, parent, pid):
        """Conteúdo completo de 1 participante (Rodada 86) — desenhado
        dentro do container de detalhe da linha expandida no acordeão,
        não mais num painel fixo (era _build_pag, construído 1x só; agora
        é reconstruído a cada expansão e destruído ao colapsar, porque só
        1 linha fica aberta por vez). self._pag_pid_atual já foi setado
        por _financeiro_expandir_linha antes de chamar isto. No fim,
        chama self._pag_info() (inalterada) pra popular os cards/
        histórico/sugestão de valor com os dados reais do pid."""
        p = parent
        self._pag_pid_atual = pid

        acoes = tk.Frame(p, bg=CORES["bg_frame"]); acoes.pack(fill="x", pady=(0,6))
        btn_secundario(acoes, "✏ Editar Cadastro", "#2196F3",
            lambda: self._abrir_popup_editar_participante(
                participante_id=self._pag_pid_atual), width=16).pack(side="left", padx=2)
        btn_secundario(acoes, "🧾 Recibo", "#6e6e73",
            self._emitir_recibo, width=11).pack(side="left", padx=2)
        btn_secundario(acoes, "🗑 Remover", "#e74c3c",
            lambda: self._financeiro_remover(pid), width=10).pack(side="left", padx=2)

        # ── Informações do participante — cards visuais ──────────
        self._sec_pag_info = tk.Frame(p, bg=CORES["bg_frame"])
        self._sec_pag_info.pack(fill="x", padx=20, pady=6)
        self._pag_cards_frame = tk.Frame(self._sec_pag_info, bg=CORES["bg_frame"])
        self._pag_cards_frame.pack(fill="x")
        # Achado da revisão de usabilidade: observações costumam guardar
        # acordos de pagamento ("paga parcelado", "combinou dia 10") bem
        # relevantes na hora de registrar um valor — texto cinza-itálico
        # minúsculo escondia isso entre os cards e o formulário. Ganhou
        # moldura leve pra pesar mais, do mesmo jeito que os cards abaixo.
        _obs_box = tk.Frame(self._sec_pag_info, bg="#ffffff",
                             highlightbackground="#e5e5ea", highlightthickness=1)
        _obs_box.pack(fill="x", pady=(8,0))
        self._pag_obs_lbl = tk.Label(_obs_box, text="", bg="#ffffff",
                                      fg=CORES["fg_label"], font=("Arial",9), anchor="w",
                                      wraplength=760, justify="left", padx=12, pady=8)
        self._pag_obs_lbl.pack(fill="x")

        # ── Formulário de pagamento — tudo numa linha, Enter avança
        # de campo em campo até registrar (mesmo padrão já usado no
        # cadastro de participante e nos popups de edição). ─────────
        sec3 = section(p, "REGISTRAR PAGAMENTO")
        sec3.pack(fill="x", padx=20, pady=6)

        r1 = tk.Frame(sec3, bg=CORES["bg_section"]); r1.pack(fill="x", pady=4)
        tk.Label(r1, text="Mês Ref.:", bg=CORES["bg_section"],
                 font=("Arial",9,"bold"), fg=CORES["fg_label"]).pack(side="left")
        self.pag_mes = ttk.Combobox(r1, values=MESES, width=6, state="readonly")
        self.pag_mes.set(MESES[date.today().month-1]); self.pag_mes.pack(side="left", padx=(4,2))
        # Achado da revisão de usabilidade: Enter nos campos Valor/Data/Obs
        # já avançava pro próximo campo, mas Mês/Ano (lançamento
        # retroativo) ficavam fora dessa cadeia, obrigando a soltar o
        # teclado pra clicar na combobox — baixo impacto (caso raro), mas
        # fácil de corrigir.
        self.pag_mes.bind("<Return>", lambda e: self.pag_ano.focus_set())
        tk.Label(r1, text="/", bg=CORES["bg_section"],
                 font=("Arial",10,"bold")).pack(side="left")
        self.pag_ano = ttk.Combobox(r1, values=[str(y) for y in range(2020,2036)],
                                    width=6, state="readonly")
        self.pag_ano.set(str(date.today().year)); self.pag_ano.pack(side="left", padx=(2,16))
        self.pag_ano.bind("<Return>", lambda e: self.pag_val.focus_set())

        tk.Label(r1, text="Valor (R$):", bg=CORES["bg_section"],
                 font=("Arial",9,"bold"), fg=CORES["fg_label"]).pack(side="left")
        self.pag_val = entry(r1, width=12); self.pag_val.pack(side="left", padx=(4,16))
        self.pag_val.bind("<FocusIn>", lambda e: self.pag_val.selection_range(0,"end"))
        self.pag_val.bind("<Return>", lambda e: self.pag_dt.focus_set())

        tk.Label(r1, text="Data:", bg=CORES["bg_section"],
                 font=("Arial",9,"bold"), fg=CORES["fg_label"]).pack(side="left")
        self.pag_dt = entry(r1, width=12)
        self.pag_dt.insert(0, date.today().strftime("%d/%m/%Y"))
        self.pag_dt.pack(side="left", padx=4)
        self.pag_dt.bind("<Return>", lambda e: self.pag_obs.focus_set())

        r2 = tk.Frame(sec3, bg=CORES["bg_section"]); r2.pack(fill="x", pady=4)
        tk.Label(r2, text="Obs.:", bg=CORES["bg_section"],
                 font=("Arial",9,"bold"), fg=CORES["fg_label"]).pack(side="left")
        self.pag_obs = entry(r2, width=50); self.pag_obs.pack(side="left", padx=8, fill="x", expand=True)
        self.pag_obs.bind("<Return>", lambda e: self._registrar_pag())

        bf = tk.Frame(sec3, bg=CORES["bg_section"]); bf.pack(fill="x", pady=8)
        btn(bf, "💳 Registrar Pagamento", CORES["btn_azul"],
            self._registrar_pag, width=22).pack(side="left")
        btn(bf, "🔀 Ceder parcelas restantes", CORES["btn_laranja"],
            self._abrir_cessao, width=26).pack(side="left", padx=8)
        btn(bf, "↩ Cessões deste participante", CORES["btn_cinza"],
            self._listar_cessoes_participante, width=26).pack(side="left")

        # ── Histórico de pagamentos deste participante — antes era a
        # aba separada "Visualizar / Recibo", que só existia por causa de
        # como o código cresceu (fundida na revisão multiagente: mesmo
        # participante, mesma tela, sem precisar de um mecanismo de
        # sincronização entre duas abas pra fingir que eram uma coisa só).
        sec4 = section(p, "HISTÓRICO DE PAGAMENTOS DESTE PARTICIPANTE")
        sec4.pack(fill="both", expand=True, padx=20, pady=(6,10))
        cols_hist = {"ID Pag.":70,"Mês Ref.":100,"Data Pag.":130,"Valor (R$)":120,"Depositado":110,"Obs.":200}
        fr_hist, self.pag_hist_tree = make_tree(sec4, cols_hist, height=8)
        fr_hist.pack(fill="both", expand=True)

        self._pag_info()

    def _pag_info(self, e=None):
        """Popula os cards/obs/histórico/sugestão de valor do
        participante self._pag_pid_atual. Rodada 86: chamada sempre com
        um pid válido (só é invocada de dentro de uma linha expandida no
        acordeão — ver _financeiro_construir_detalhe), mas mantém os
        retornos antecipados por segurança (ex.: participante removido
        entre a expansão da linha e o registro de um pagamento)."""
        pid = getattr(self, "_pag_pid_atual", None)
        # Limpa cards anteriores
        for w in self._pag_cards_frame.winfo_children():
            w.destroy()
        if not pid:
            self._pag_obs_lbl.configure(text="")
            try: self.pag_hist_tree.delete(*self.pag_hist_tree.get_children())
            except Exception: pass
            return
        bid = self.bid.get()
        pt  = self.db.fetchone("SELECT * FROM participantes WHERE id=?",(pid,))
        if not pt:
            return
        pgs   = self.db.fetchall(
            "SELECT * FROM pagamentos WHERE participante_id=? AND bolao_id=? ORDER BY id",(pid,bid))
        pago  = sum(x["valor"] for x in pgs)
        ve    = pt["valor_esperado"] or 0
        saldo = max(0, ve - pago)

        # Status de 3 estados (Quitado/Em Dia/Pendente) usando os MESMOS
        # helpers centrais do Dashboard/Relatório (_n_cotas_participante/
        # _status_part_adm) — achado da revisão de design: antes era um
        # cálculo binário próprio (só Quitado/Pendente), escondendo quem
        # estava "Em Dia" sob o mesmo laranja de quem estava atrasado de
        # verdade, e divergindo do status do ADM isento mostrado em
        # outras telas.
        bd       = dict(self.db.fetchone("SELECT * FROM boloes WHERE id=?", (bid,)) or {})
        vt       = float(bd.get("valor_total") or 0)
        adm_paga = bd.get("adm_paga", 0)
        adm_nome_lower = (bd.get("adm_nome","") or "").strip().lower()
        n_cotas_pt = self._n_cotas_participante(ve, vt)
        eh_adm   = bool(pt["is_adm"]) or (
            adm_nome_lower and adm_nome_lower in (pt["nome"] or "").lower())
        _, parc_esp, parc = self._calc_parcela_atual(bd)
        status_raw, status_tag, _pago_f, _saldo_f = self._status_part_adm(
            {"is_adm": eh_adm}, pago, ve,
            *_esp_parcela_status(self.db, bd, pid, ve, parc_esp, parc, n_cotas_pt), adm_paga)
        quitado = status_tag == "quitado"

        # ── Linha 1: info do participante ─────────────────────────
        r1 = tk.Frame(self._pag_cards_frame, bg=CORES["bg_frame"])
        r1.pack(fill="x", pady=(0,8))

        # Card nome/contato — cabeçalho do perfil, único card com cor
        # sólida de propósito (identidade visual da pessoa selecionada;
        # o resto da tela é neutro, seguindo o padrão "1 cor de destaque"
        # em vez do "dashboard arco-íris" anterior).
        c_nome = tk.Frame(r1, bg="#1e3348", padx=16, pady=12, relief="flat")
        c_nome.pack(side="left", fill="both", expand=True, padx=(0,8))
        tk.Label(c_nome, text="👤  "+pt["nome"], bg="#1e3348", fg="white",
                 font=("Arial",11,"bold")).pack(anchor="w")
        tel = pt["telefone"] or "—"; pix = pt["chave_pix"] or "—"
        tk.Label(c_nome, text=f"📱 {tel}   |   PIX: {pix}", bg="#1e3348",
                 fg="#aad4f5", font=("Arial",8)).pack(anchor="w", pady=(2,0))

        # Card status — mesma cor/tag da lista mestre à esquerda
        # (quitado=verde, em dia=azul, pendente=laranja), pra nunca
        # divergir entre as duas colunas da mesma tela.
        cor_st  = {"quitado":"#1D9E75","emdia":"#2196F3","pendente":"#e67e22"}[status_tag]
        icone_st = {"quitado":"✅","emdia":"🟦","pendente":"⚠"}[status_tag]
        c_st = tk.Frame(r1, bg=cor_st, padx=12, pady=6, width=120)
        c_st.pack(side="right", fill="y", padx=(8,0))
        c_st.pack_propagate(False)
        tk.Label(c_st, text=f"{icone_st} {status_raw.upper()}", bg=cor_st, fg="white",
                 font=("Arial",9,"bold")).pack(expand=True)

        # ── Linha 2: cards financeiros — fundo neutro branco com borda
        # fina, só o VALOR do saldo ganha cor (vermelho se falta pagar,
        # verde se quitado); achado da revisão de design: 4 cores
        # saturadas diferentes aqui competiam entre si e com o card de
        # status, sem nenhuma carregar significado além de "decoração".
        r2 = tk.Frame(self._pag_cards_frame, bg=CORES["bg_frame"])
        r2.pack(fill="x")
        cor_saldo = "#e74c3c" if saldo>0 else "#1D9E75"
        for titulo, valor, cor_valor in [
            ("VALOR ESPERADO", fmt_brl(ve),      "#1d1d1f"),
            ("TOTAL PAGO",     fmt_brl(pago),     "#1d1d1f"),
            ("SALDO RESTANTE", fmt_brl(saldo),    cor_saldo),
            ("PAGAMENTOS",     str(len(pgs)),     "#1d1d1f"),
        ]:
            c = tk.Frame(r2, bg="#ffffff", highlightbackground="#e5e5ea",
                         highlightthickness=1, padx=14, pady=10)
            c.pack(side="left", fill="both", expand=True, padx=4)
            tk.Label(c, text=titulo, bg="#ffffff", fg="#6e6e73",
                     font=("Arial",7,"bold")).pack(anchor="w")
            tk.Label(c, text=valor, bg="#ffffff", fg=cor_valor,
                     font=("Arial",13,"bold")).pack(anchor="w", pady=(2,0))

        self._pag_obs_lbl.configure(text="📝 " + (pt["observacoes"] or "Sem observações"))

        self.pag_hist_tree.delete(*self.pag_hist_tree.get_children())
        for pgx in pgs:
            dep = "✅ Sim" if pgx["depositado"] else "❌ Não"
            self.pag_hist_tree.insert("","end", iid=str(pgx["id"]), values=(
                pgx["id"], pgx["mes_referencia"], pgx["data_pagamento"],
                fmt_brl(pgx["valor"]), dep, pgx["observacoes"] or "-"))

        # Sugere o valor da parcela (× cotas) em vez de deixar em branco
        # — achado real de UX: o campo sempre nascia vazio, obrigando
        # digitar/lembrar o valor toda vez, mesmo sendo quase sempre o
        # mesmo (a parcela normal do bolão). Não sugere além do saldo
        # restante (pagamento final, menor que a parcela cheia) nem se
        # já estiver quitado.
        self.pag_val.delete(0,"end")
        sugestao = parc * n_cotas_pt
        if not quitado and sugestao > 0:
            self.pag_val.insert(0, f"{min(sugestao, saldo):.2f}".replace(".", ","))
        self.pag_val.focus_set()

    def _confirmar_pagamento_isento(self, pid, bid):
        """Se o participante é o ADM isento deste bolão, avisa antes de
        registrar um pagamento (não bloqueia — pode ser contribuição
        voluntária intencional). Retorna True se pode prosseguir, False
        se o usuário cancelou. Centralizado aqui porque mais de um ponto
        do sistema registra pagamento (formulário principal em
        Financeiro, e o popup rápido de clique/duplo-clique — ver
        _abrir_popup_registrar_pagamento) — sem isso, era fácil um novo
        ponto de clique esquecer esse aviso."""
        pt_check = self.db.fetchone("SELECT * FROM participantes WHERE id=?", (pid,))
        b_check  = self.db.fetchone("SELECT adm_paga, adm_nome FROM boloes WHERE id=?", (bid,))
        if not (pt_check and b_check and not (b_check["adm_paga"] or 0)):
            return True
        adm_nome_low = (b_check["adm_nome"] or "").strip().lower()
        eh_adm_check = bool(pt_check["is_adm"]) or (
            adm_nome_low and adm_nome_low in (pt_check["nome"] or "").lower())
        if not eh_adm_check:
            return True
        # É o ADM isento — pagamento real fica "escondido" nos totais
        # (o ADM isento não entra em Total Esperado/Arrecadado, mas um
        # pagamento registrado pra ele ENTRA na soma de "pagamentos",
        # inflando a aba Depósitos mesmo assim).
        return messagebox.askyesno("Participante isento",
            f"'{pt_check['nome']}' está configurado como ADM ISENTO neste "
            f"bolão (não paga). Registrar um pagamento mesmo assim vai "
            f"aparecer no 'Total Recebido' da aba Depósitos.\n\n"
            f"Tem certeza que quer registrar?")

    def _abrir_popup_registrar_pagamento(self, participante_id, bolao_id,
                                          valor_sugerido=0, nome_exibicao=None):
        """Popup rápido de registro de pagamento — o mesmo usado por
        qualquer lugar do sistema onde clicar/duplo-clicar num
        participante deve abrir direto o registro, sem precisar ir pra
        aba Financeiro e buscar o nome de novo. Único ponto (fora do
        formulário principal, _registrar_pag) que faz esse INSERT —
        centralizado aqui pra sempre respeitar a mesma checagem de
        "participante isento"."""
        pt = self.db.fetchone("SELECT nome FROM participantes WHERE id=?", (participante_id,))
        if not pt: return
        nome_p = nome_exibicao or pt["nome"]

        from datetime import date as _d2
        win = tk.Toplevel(self.root); win.title("Registrar Pagamento")
        win.geometry("400x220"); win.configure(bg=CORES["bg_section"])
        win.grab_set(); win.lift()
        tk.Label(win, text="Registrar pagamento — " + nome_p,
                 bg=CORES["bg_section"], fg="white",
                 font=("Arial",10,"bold")).pack(pady=(14,8), padx=16, anchor="w")
        r_ = tk.Frame(win, bg=CORES["bg_section"]); r_.pack(fill="x", padx=16, pady=4)
        tk.Label(r_, text="Valor (R$):", bg=CORES["bg_section"],
                 fg=CORES["fg_label"], font=("Arial",9,"bold")).pack(side="left")
        e_val = entry(r_, width=14); e_val.pack(side="left", padx=8)
        e_val.insert(0, "{:.2f}".format(valor_sugerido or 0).replace(".",","))
        tk.Label(r_, text="Data:", bg=CORES["bg_section"],
                 fg=CORES["fg_label"], font=("Arial",9,"bold")).pack(side="left")
        e_dt = entry(r_, width=12); e_dt.pack(side="left", padx=4)
        e_dt.insert(0, _d2.today().strftime("%d/%m/%Y"))
        r2_ = tk.Frame(win, bg=CORES["bg_section"]); r2_.pack(fill="x", padx=16, pady=4)
        tk.Label(r2_, text="Obs.:", bg=CORES["bg_section"],
                 fg=CORES["fg_label"], font=("Arial",9,"bold")).pack(side="left")
        e_obs = entry(r2_, width=32); e_obs.pack(side="left", padx=8)
        def _confirmar():
            from datetime import datetime as _dt3
            try: v_pg = float(e_val.get().replace(",","."))
            except Exception: messagebox.showerror("Erro","Valor inválido"); return
            if v_pg <= 0: messagebox.showerror("Erro","Informe um valor válido"); return
            if not self._confirmar_pagamento_isento(participante_id, bolao_id):
                return
            dt_raw = e_dt.get().strip()
            try: mes_ref = _dt3.strptime(dt_raw,"%d/%m/%Y").strftime("%m/%Y")
            except Exception: mes_ref = ""
            self.db.execute(
                "INSERT INTO pagamentos (participante_id,bolao_id,mes_referencia,"
                "valor,data_pagamento,depositado,observacoes) VALUES (?,?,?,?,?,0,?)",
                (participante_id, bolao_id, mes_ref, v_pg, dt_raw,
                 e_obs.get() or "Registrado via painel"))
            win.destroy(); self._refresh_all()
            messagebox.showinfo("OK", "Pagamento de " + nome_p + " registrado!")
        bf_ = tk.Frame(win, bg=CORES["bg_section"]); bf_.pack(pady=12)
        btn(bf_, "Registrar", CORES["btn_verde"], _confirmar, width=14).pack(side="left", padx=6)
        btn(bf_, "Cancelar",  CORES["btn_cinza"], win.destroy, width=10).pack(side="left", padx=6)

    # ── CESSÃO DE PARCELAS (v8.3) ───────────────────────────────
    def _abrir_cessao(self):
        """Quem desiste fica com a fração que pagou; outra pessoa (do bolão
        ou nova) assume as parcelas restantes. Prévia exata antes de gravar."""
        pid = getattr(self, "_pag_pid_atual", None)
        bid = self.bid.get()
        if not pid or not bid:
            messagebox.showwarning("Atenção", "Selecione o participante que vai ceder."); return
        de = self.db.fetchone("SELECT * FROM participantes WHERE id=? AND ativo=1", (pid,))
        brow = self.db.fetchone("SELECT * FROM boloes WHERE id=?", (bid,))
        if not de or not brow: return
        b = dict(brow)
        vt = float(b.get("valor_total") or 0); parc = float(b.get("valor_parcela") or 0)
        if vt <= 0 or parc <= 0:
            messagebox.showwarning("Atenção", "O bolão precisa ter valor da cota e da parcela."); return
        n_total = int(round(vt / parc))
        ve_de = float(de["valor_esperado"] or 0)
        cotas_de = _cotas_de(ve_de, vt)
        pago_de = self.db.fetchone("SELECT COALESCE(SUM(valor),0) t FROM pagamentos WHERE participante_id=?", (pid,))["t"]
        pagas = pago_de / (parc * cotas_de) if cotas_de else 0
        s_padrao = min(n_total, int(pagas + 1e-6) + 1)
        outros = self.db.fetchall("SELECT id, nome, valor_esperado FROM participantes "
                                  "WHERE bolao_id=? AND ativo=1 AND id<>? ORDER BY nome", (bid, pid))
        NOVA = "➕ Pessoa nova (ainda não está no bolão)"
        opcoes = [f"{r['nome']} — {fmt_cotas(_cotas_de(r['valor_esperado'] or 0, vt))} cota (ID: {r['id']})" for r in outros] + [NOVA]

        win = tk.Toplevel(self.root); win.title("Ceder parcelas restantes")
        win.configure(bg=CORES["bg_section"]); win.geometry("640x560"); win.grab_set(); win.lift()
        tk.Label(win, text=f"🔀 Ceder parcelas restantes — {de['nome']}", bg=CORES["bg_section"],
                 fg="white", font=("Arial",11,"bold")).pack(anchor="w", padx=16, pady=(14,2))
        tk.Label(win, text=(f"{b['nome']}: cota de {fmt_brl(vt)} em {n_total} parcelas de {fmt_brl(parc)}.\n"
                            f"{de['nome']} tem {fmt_cotas(cotas_de)} cota(s) e pagou {fmt_brl(pago_de)} "
                            f"({fmt_cotas(round(pagas, 2))} parcela(s))."),
                 bg=CORES["bg_section"], fg="#aad4f5", font=("Arial",9), justify="left").pack(anchor="w", padx=16)

        frm = tk.Frame(win, bg=CORES["bg_section"]); frm.pack(fill="x", padx=16, pady=10)
        def linha(rot):
            r = tk.Frame(frm, bg=CORES["bg_section"]); r.pack(fill="x", pady=3)
            tk.Label(r, text=rot, width=20, anchor="w", bg=CORES["bg_section"], fg=CORES["fg_label"],
                     font=("Arial",9,"bold")).pack(side="left")
            return r
        cb = ttk.Combobox(linha("Quem assume:"), values=opcoes, state="readonly", width=52)
        cb.pack(side="left")
        r_novo = linha("Pessoa nova:")
        e_nome = entry(r_novo, width=26); e_nome.pack(side="left")
        tk.Label(r_novo, text=" Tel.:", bg=CORES["bg_section"], fg=CORES["fg_label"]).pack(side="left")
        e_tel = entry(r_novo, width=14); e_tel.pack(side="left")
        e_cotas = entry(linha("Cotas cedidas:"), width=8); e_cotas.insert(0, fmt_cotas(cotas_de))
        e_cotas.pack(side="left")
        e_ini = entry(linha("A partir da parcela:"), width=8); e_ini.insert(0, str(s_padrao)); e_ini.pack(side="left")
        e_dt = entry(linha("Data da cessão:"), width=12); e_dt.insert(0, date.today().strftime("%d/%m/%Y")); e_dt.pack(side="left")
        e_obs = entry(linha("Observação:"), width=52); e_obs.pack(side="left")

        prev = tk.Label(win, text="", bg="#22324a", fg="white", font=("Arial",9), justify="left",
                        anchor="w", padx=12, pady=10, wraplength=590)
        prev.pack(fill="x", padx=16, pady=6)

        def ler():
            try:
                cotas_c = float(e_cotas.get().replace(",", "."))
                ini = int(e_ini.get())
            except ValueError:
                return None, "Cotas cedidas e parcela inicial precisam ser números."
            if not (1 <= ini <= n_total):
                return None, f"A parcela inicial precisa estar entre 1 e {n_total}."
            if cotas_c <= 0:
                return None, "Cotas cedidas precisa ser maior que zero."
            sel = cb.get()
            if not sel:
                return None, "Escolha quem assume."
            novo = None; para = None
            if sel == NOVA:
                novo = {"nome": e_nome.get().strip(), "telefone": e_tel.get()}
            else:
                para = int(re.search(r"\(ID: (\d+)\)$", sel).group(1))
            valor = round(cotas_c * parc * (n_total - ini + 1), 2)
            return {"cotas": cotas_c, "ini": ini, "para": para, "novo": novo, "valor": valor}, ""

        def atualizar(*_):
            d, erro = ler()
            estado = "normal" if cb.get() == NOVA else "disabled"
            e_nome.configure(state=estado); e_tel.configure(state=estado)
            if not d:
                prev.configure(text=erro, fg="#ffb4a8"); return
            fracao = d["cotas"] * (n_total - d["ini"] + 1) / n_total
            ve_de_novo = ve_de - d["valor"]
            saldo_de = ve_de_novo - pago_de
            if d["para"]:
                r = next(x for x in outros if x["id"] == d["para"])
                nome_para = r["nome"]; ve_para = float(r["valor_esperado"] or 0)
            else:
                nome_para = d["novo"]["nome"] or "Pessoa nova"; ve_para = 0.0
            mes_txt = ""
            mc = _mes_no_bolao(b.get("data_inicio"), _data_inicio_iso(e_dt.get()))
            if mc:
                di = datetime.strptime(_data_inicio_iso(b.get("data_inicio")), "%Y-%m-%d")
                mm = di.month - 1 + mc  # mês seguinte à cessão (0-based a partir de jan do início)
                mes_txt = f"{mm % 12 + 1:02d}/{di.year + mm // 12}"
            txt = (f"• {de['nome']}: {fmt_cotas(cotas_de)} → {fmt_cotas(_cotas_de(ve_de_novo, vt) if ve_de_novo > 0 else 0)} cota "
                   f"(esperado {fmt_brl(ve_de)} → {fmt_brl(ve_de_novo)}). ")
            txt += ("Fica quitado(a)." if abs(saldo_de) < 0.01 else
                    (f"Ainda deve {fmt_brl(saldo_de)}." if saldo_de > 0 else f"Pagou {fmt_brl(-saldo_de)} a mais (crédito)."))
            txt += (f"\n• {nome_para}: {fmt_cotas(_cotas_de(ve_para, vt) if ve_para > 0 else 0)} → "
                    f"{fmt_cotas(_cotas_de(ve_para + d['valor'], vt))} cota (+{fmt_cotas(fracao)}), "
                    f"assume {n_total - d['ini'] + 1} parcela(s) de {fmt_brl(parc * d['cotas'])} = {fmt_brl(d['valor'])}.")
            if mes_txt:
                txt += f"\n• As parcelas assumidas contam como vencidas a partir de {mes_txt} (nunca antes da cessão)."
            prev.configure(text=txt, fg="white")
            return txt

        for w in (e_cotas, e_ini, e_dt, e_nome, e_tel):
            w.bind("<KeyRelease>", atualizar)
        cb.bind("<<ComboboxSelected>>", atualizar)
        atualizar()

        def confirmar():
            d, erro = ler()
            if not d:
                messagebox.showwarning("Cessão", erro, parent=win); return
            resumo = atualizar()
            if not messagebox.askyesno("Confirmar cessão", (resumo or "") + "\n\nGravar esta cessão?", parent=win):
                return
            try:
                cid, para_pid, valor = _registrar_cessao(
                    self.db.conn, bid, pid, d["para"], d["cotas"], d["ini"],
                    _data_inicio_iso(e_dt.get()), e_obs.get().strip(), novo=d["novo"])
            except ValueError as ex:
                messagebox.showwarning("Cessão", str(ex), parent=win); return
            c = dict(self.db.fetchone("SELECT * FROM cessoes_cota WHERE id=?", (cid,)))
            self._log("Cessão de cota", f"{b['nome']}: {_texto_cessao(self.db, c)}")
            win.destroy()
            self._refresh_all()
            messagebox.showinfo("Cessão registrada", _texto_cessao(self.db, c) +
                                "\n\nO site é atualizado quando o programa fechar.")

        bf = tk.Frame(win, bg=CORES["bg_section"]); bf.pack(pady=8)
        btn(bf, "✅ Gravar cessão", CORES["btn_verde"], confirmar, width=18).pack(side="left", padx=6)
        btn(bf, "Cancelar", CORES["btn_cinza"], win.destroy, width=12).pack(side="left", padx=6)

    def _listar_cessoes_participante(self):
        pid = getattr(self, "_pag_pid_atual", None)
        if not pid:
            messagebox.showwarning("Atenção", "Selecione um participante."); return
        ces = _cessoes_de(self.db, pid)
        if not ces:
            messagebox.showinfo("Cessões", "Este participante não tem cessões ativas."); return
        win = tk.Toplevel(self.root); win.title("Cessões do participante")
        win.configure(bg=CORES["bg_section"]); win.geometry("680x320"); win.grab_set()
        for c in ces:
            fr = tk.Frame(win, bg="#22324a", padx=10, pady=8); fr.pack(fill="x", padx=12, pady=4)
            tk.Label(fr, text=_texto_cessao(self.db, c), bg="#22324a", fg="white", font=("Arial",9),
                     wraplength=500, justify="left").pack(side="left", fill="x", expand=True)
            def desfazer(c=c):
                if not messagebox.askyesno("Desfazer cessão",
                        _texto_cessao(self.db, c) + "\n\nDesfazer? Os valores esperados voltam ao que eram; "
                        "pagamentos já registrados não são alterados.", parent=win):
                    return
                try:
                    _desfazer_cessao(self.db.conn, c["id"])
                except ValueError as ex:
                    messagebox.showwarning("Desfazer", str(ex), parent=win); return
                self._log("Cessão desfeita", _texto_cessao(self.db, c))
                win.destroy(); self._refresh_all()
            btn(fr, "↩ Desfazer", CORES["btn_vermelho"], desfazer, width=12).pack(side="right")
        btn(win, "Fechar", CORES["btn_cinza"], win.destroy, width=12).pack(pady=8)

    def _registrar_pag(self):
        pid = getattr(self, "_pag_pid_atual", None)
        if not pid: messagebox.showwarning("Atenção","Selecione um participante!"); return
        bid = self.bid.get()
        v   = to_float(self.pag_val.get())
        if v<=0: messagebox.showwarning("Atenção","Informe um valor válido!"); return

        if not self._confirmar_pagamento_isento(pid, bid):
            return

        self.db.execute(
            "INSERT INTO pagamentos (participante_id,bolao_id,mes_referencia,valor,data_pagamento,observacoes)"
            " VALUES (?,?,?,?,?,?)",
            (pid,bid,f"{self.pag_mes.get()}/{self.pag_ano.get()}",v,
             self.pag_dt.get().strip(),self.pag_obs.get().strip()))
        messagebox.showinfo("Sucesso",f"Pagamento de {fmt_brl(v)} registrado!")
        # Sem isso, Dashboard/Relatorio/Cards ficavam com os valores de
        # antes do pagamento ate o usuario trocar de bolao manualmente
        # (o auto-refresh ao trocar de aba nao cobre ficar na mesma aba).
        try: self._dash_load()
        except Exception: pass
        # Rodada 86: 1 chamada só recalcula os KPIs do topo e reconstrói
        # a linha deste participante com os dados frescos (a linha
        # continua expandida — _financeiro_filtrar preserva isso por id)
        # — antes eram 2 chamadas separadas (_pag_info + _cad_lista_load)
        # porque a lista e o painel de detalhe eram 2 áreas diferentes da
        # tela; agora o detalhe vive DENTRO da própria linha, então
        # reconstruir a lista já cobre os dois.
        try: self._financeiro_lista_load()
        except Exception: pass

    # ════════════════════════════════════════════════════════════
    #  ABA 3 — RELATÓRIO
    # ════════════════════════════════════════════════════════════
    def _build_rel(self):
        p = self.tab_rel
        bf = tk.Frame(p,bg=CORES["bg_frame"]); bf.pack(fill="x",padx=20,pady=10)
        btn(bf,"🔄 Atualizar",CORES["btn_azul"],self._gerar_rel,width=18).pack(side="left",padx=4)
        btn(bf,"📊 Exportar Excel",CORES["btn_verde"],self._exportar_excel,width=20).pack(side="left",padx=4)
        btn(bf,"🖼 Cards Visuais",CORES["btn_roxo"],self._cards_visuais,width=20).pack(side="left",padx=4)
        btn(bf,"📄 Relatório Completo",CORES["btn_teal"],self._rel_completo_janela,width=22).pack(side="left",padx=4)
        btn(bf,"📲 WhatsApp",CORES["btn_laranja"],self._rel_whatsapp,width=14).pack(side="left",padx=4)

        self._rel_resumo = section(p,"RESUMO DO BOLÃO")
        self._rel_resumo.pack(fill="x",padx=20,pady=(0,4))
        self._rel_resumo_lbl = tk.Label(self._rel_resumo,text="",bg=CORES["bg_section"],
                                         fg=CORES["fg_label"],font=("Arial",9),justify="left")
        self._rel_resumo_lbl.pack(anchor="w")
        # Legenda fixa para evitar confusão
        tk.Label(self._rel_resumo,
                 text="ℹ  Esperado = soma dos valores esperados de cada participante cadastrado  |  "
                      "Arrecadado = total já recebido em pagamentos  |  "
                      "Pendente = diferença ainda a receber",
                 bg=CORES["bg_section"], fg="#888", font=("Arial",8,"italic"),
                 justify="left").pack(anchor="w", pady=(0,4))

        st = section(p,"PARTICIPANTES")
        st.pack(fill="both",expand=True,padx=20,pady=(0,10))
        cols = {"ID":60,"Nome":220,"Telefone":130,"Valor Esp.":120,
                "Total Pago":120,"Saldo":110,"Status":120,"Parc.":60}
        fr,self.rel_tree = make_tree(st,cols,height=18)
        fr.pack(fill="both",expand=True)
        self.rel_tree.tag_configure("quitado",  background="#d5f5e3")
        self.rel_tree.tag_configure("pendente", background="#fde8d8")
        self.rel_tree.tag_configure("emdia",    background="#d6eaf8")

    def _get_bolao_info(self):
        bid = self.bid.get()
        if not bid: return None,[]
        b = self.db.fetchone("SELECT * FROM boloes WHERE id=?",(bid,))
        p = self.db.fetchall(
            "SELECT * FROM participantes WHERE bolao_id=? AND ativo=1 ORDER BY nome",(bid,))
        return dict(b) if b else None, p

    def _calc_parcela_atual(self, bolao_d):
        """Calcula parcelas esperadas até o fim do mês ANTERIOR (mês atual está em aberto)."""
        return _parcelas_vencidas(bolao_d)

    def _n_cotas_participante(self, valor_esperado, valor_total_bolao):
        return _cotas_de(valor_esperado or 0, valor_total_bolao or 0)

    def _n_cotas_participante_antigo(self, valor_esperado, valor_total_bolao):
        """Quantas cotas uma pessoa tem, a partir do valor esperado dela e
        do valor_total (preço de 1 cota) do bolão. Usar SEMPRE que for
        comparar quanto a pessoa já pagou contra parcelas — do contrário
        quem tem 2+ cotas aparece "em dia"/"quitado" cedo demais (achado
        real: já existia certo no Dashboard, mas Relatório, relatório-texto
        e exportação Excel comparavam contra a parcela "flat", sem
        multiplicar pelas cotas — mesma pessoa, mesmo dado, status
        diferente em cada tela)."""
        ve = valor_esperado or 0
        vt = valor_total_bolao or 0
        return max(1, round(ve/vt)) if vt > 0 and ve > 0 else 1

    def _status_part(self, pago, val_esp, parc_esp, parc):
        saldo = val_esp - pago
        if saldo <= 0:
            return "✅ QUITADO","quitado"
        n_pago = round(pago/parc,1) if parc>0 else 0
        if n_pago >= parc_esp:
            return "🟦 EM DIA","emdia"
        return "⚠ PENDENTE","pendente"

    def _gerar_rel(self):
        bid = self.bid.get()
        if not bid: return
        self.rel_tree.delete(*self.rel_tree.get_children())
        b, partic = self._get_bolao_info()
        if not b: return
        _, parc_esp, parc = self._calc_parcela_atual(b)
        vt = float(b.get("valor_total") or 0)
        te = tp = ts = 0

        # ADM invisível no relatório
        adm_paga = b.get("adm_paga",0)
        adm_nome = b.get("adm_nome","").strip().lower()

        for pt in partic:
            pt_d = dict(pt)
            # Se ADM não paga, mostra como quitado sem destacar. Checa a
            # flag OU o nome batendo com adm_nome — mesmo critério usado
            # no Dashboard/Cards/publicação pro Firebase; usar só a flag
            # aqui fazia o Relatório cobrar do ADM quando ele foi
            # cadastrado sem marcar "is_adm", divergindo dos outros lugares.
            eh_adm_r = bool(pt_d.get("is_adm")) or (adm_nome and adm_nome in pt_d["nome"].lower())
            if eh_adm_r and not adm_paga:
                self.rel_tree.insert("","end",tags=("quitado",),values=(
                    pt_d["id"],pt_d["nome"],pt_d["telefone"] or "-",
                    fmt_brl(0), fmt_brl(0),
                    fmt_brl(0),"✅ QUITADO (isento)","-"))
                # Não soma em te/tp: ADM isento não deve nunca dinheiro nem
                # entra no "arrecadado" — somar aqui inflava os dois totais
                # igualmente (o "esperado" ficava maior que o que precisa
                # ser cobrado de verdade, e o "arrecadado" incluía dinheiro
                # que nunca entrou de fato).
                continue
            pgs  = self.db.fetchall(
                "SELECT * FROM pagamentos WHERE participante_id=? AND bolao_id=?",
                (pt_d["id"],bid))
            pago = sum(x["valor"] for x in pgs)
            saldo= (pt_d["valor_esperado"] or 0) - pago
            te  += pt_d["valor_esperado"] or 0
            tp  += pago
            ts  += max(0,saldo)
            n_cotas = self._n_cotas_participante(pt_d["valor_esperado"] or 0, vt)
            status,tag = self._status_part(pago,pt_d["valor_esperado"] or 0,
                *_esp_parcela_status(self.db, b, pt_d["id"], pt_d["valor_esperado"] or 0, parc_esp, parc, n_cotas))
            n_pago = round(pago/parc,1) if parc>0 else 0
            n_tot  = round((pt_d["valor_esperado"] or 0)/parc,0) if parc>0 else 0
            nome_rel = pt_d["nome"] + (f"  ({fmt_cotas(n_cotas)} cota)" if n_cotas != int(n_cotas) else "")
            self.rel_tree.insert("","end",tags=(tag,),values=(
                pt_d["id"],nome_rel,pt_d["telefone"] or "-",
                fmt_brl(pt_d["valor_esperado"]),fmt_brl(pago),
                fmt_brl(max(0,saldo)),status,f"{n_pago}/{int(n_tot)}"))

        # Contagem correta:
        # - n_pessoas = todos cadastrados + ADM se não estiver cadastrado
        # - n_pagantes = exclui ADM isento (não paga)
        adm_nome_lower_r = b.get("adm_nome","").strip().lower()
        adm_cadastrado   = any(
            adm_nome_lower_r and adm_nome_lower_r in dict(pt)["nome"].lower()
            for pt in partic
        ) if adm_nome_lower_r else False
        adm_no_bolao     = bool(b.get("adm_nome","").strip())

        n_cadastrados = len(partic)
        n_pessoas     = n_cadastrados + (1 if adm_no_bolao and not adm_cadastrado else 0)
        n_pagantes    = n_pessoas - (1 if not adm_paga and adm_no_bolao else 0)

        cotas_ocup_r, max_cotas_r = self._get_cotas_ocupadas(bid)
        vagas_r = max(0, max_cotas_r - cotas_ocup_r)
        # Vagas explícitas, não só a fração — antes só dava pra saber
        # quanto ainda pode vender do bolão fazendo a conta de cabeça
        # (achado real do usuário, pedido explícito).
        vagas_txt = "✅ Lotado" if (max_cotas_r > 0 and vagas_r == 0) else \
            (f"🟢 {vagas_r} vaga{'s' if vagas_r != 1 else ''}" if max_cotas_r > 0 else "—")

        self._rel_resumo_lbl.configure(text=(
            f"Bolão: {b['nome']}  |  Loteria: {b.get('loteria','Mega-Sena')}  |  "
            f"Total no bolão: {n_pessoas}  |  Pagantes: {n_pagantes}  |  "
            f"Cotas: {cotas_ocup_r}/{max_cotas_r}  |  Vagas: {vagas_txt}  |  "
            f"💰 Esperado: {fmt_brl(te)}  |  "
            f"✅ Arrecadado: {fmt_brl(tp)}  |  "
            f"⚠ Pendente: {fmt_brl(ts)}"
            + "".join(f"\n🔀 Cessão: {t}" for t in self._textos_cessoes(bid))
        ))

    def _textos_cessoes(self, bid):
        rows = self.db.fetchall("SELECT * FROM cessoes_cota WHERE bolao_id=? AND desfeita=0 ORDER BY id", (bid,))
        return [_texto_cessao(self.db, dict(r)) for r in rows]

    # ─── Relatório completo estilo texto ────────────────────────
    def _rel_whatsapp(self):
        """Gera relatório resumido formatado para WhatsApp."""
        b, partic = self._get_bolao_info()
        if not b: messagebox.showwarning("Atenção","Selecione um bolão!"); return

        bid       = self.bid.get()
        adm_paga  = b.get("adm_paga", 0)
        adm_nome  = (b.get("adm_nome","") or "").strip()
        adm_low   = adm_nome.lower()
        vt        = float(b.get("valor_total",0) or 0)
        pix_chave = "61998507770"  # fixo conforme solicitado

        # Cotas
        cotas_ocup, max_cotas = self._get_cotas_ocupadas(bid)
        vagas_livres = max(0, max_cotas - cotas_ocup)
        fechado = vagas_livres == 0

        # Monta lista de confirmados (quitados + em dia)
        _,parc_esp,parc = self._calc_parcela_atual(b)
        confirmados = []
        for pt in partic:
            pt_d = dict(pt)
            pago_row = self.db.fetchone(
                "SELECT SUM(valor) as t FROM pagamentos WHERE participante_id=? AND bolao_id=?",
                (pt_d["id"], bid))
            pago  = pago_row["t"] or 0
            ve    = pt_d["valor_esperado"] or 0
            eh_adm = bool(pt_d.get("is_adm")) or (adm_low and adm_low in pt_d["nome"].lower())
            if eh_adm and not adm_paga:
                confirmados.append(pt_d["nome"])
            else:
                saldo = max(0, ve - pago)
                n_cotas = self._n_cotas_participante(ve, vt)
                if saldo <= 0 or pago >= parc*n_cotas:
                    confirmados.append(pt_d["nome"] + (f" ({fmt_cotas(n_cotas)} cota)" if n_cotas != int(n_cotas) else ""))

        # ADM não cadastrado mas confirmado
        if adm_nome and not adm_paga:
            adm_ja = any(adm_low in n.lower() for n in confirmados)
            if not adm_ja:
                confirmados.append(adm_nome)

        confirmados.sort()

        # Monta mensagem
        linhas = []
        if fechado:
            linhas.append("🔒 *BOLÃO FECHADO*")
            linhas.append("")
        linhas += [
            f"📋 *{b['nome'].upper()}*",
            f"💰 Valor da Cota: {fmt_brl(vt)}",
            f"📱 PIX: {pix_chave}",
            "",
            f"✅ Confirmados ({len(confirmados)}):",
            "",
        ]
        for i, nome in enumerate(confirmados, 1):
            linhas.append(f"{i:2d}. {nome}")
        linhas += [
            "",
            "Ao realizar o PIX, sua vaga está garantida.",
            "Não é necessário enviar comprovante —",
            "confirmo pelo extrato bancário. 🎯",
            "",
        ]
        if fechado:
            linhas.append("🔒 *BOLÃO FECHADO — VAGAS ESGOTADAS*")
        else:
            linhas.append(f"🎫 Vagas disponíveis: {vagas_livres} de {max_cotas}")
        linhas += [
            "",
            f"_Gestão: {adm_nome or 'Elton Luis'}_",
            f"📅 {datetime.now().strftime('%d/%m/%Y às %H:%M')}",
        ]
        mensagem = "\n".join(linhas)

        # Janela de exibição e cópia
        win = tk.Toplevel(self.root); win.title("Relatório WhatsApp")
        win.geometry("520px" if False else "520x620")
        win.configure(bg=CORES["bg_section"]); win.grab_set(); win.lift()
        tk.Label(win, text="📲 RELATÓRIO PARA WHATSAPP",
                 bg=CORES["bg_section"], fg=CORES["fg_title"],
                 font=("Arial",11,"bold")).pack(pady=10)
        txt = tk.Text(win, font=("Arial",10), wrap="word", padx=10, pady=8)
        txt.pack(fill="both", expand=True, padx=16, pady=(0,8))
        txt.insert("1.0", mensagem)

        def copiar():
            win.clipboard_clear(); win.clipboard_append(mensagem)
            messagebox.showinfo("Copiado!","Mensagem copiada! Cole no WhatsApp.")

        bf2 = tk.Frame(win, bg=CORES["bg_section"]); bf2.pack(pady=8)
        btn(bf2,"📋 COPIAR",CORES["btn_verde"],copiar,width=16).pack(side="left",padx=4)
        btn(bf2,"✖ Fechar",CORES["btn_cinza"],win.destroy,width=10).pack(side="left",padx=4)

    def _rel_completo_janela(self):
        bid = self.bid.get()
        if not bid: messagebox.showwarning("Atenção","Selecione um bolão!"); return
        b, partic = self._get_bolao_info()
        if not b: return
        txt = self._montar_rel_completo(b, partic)
        win = tk.Toplevel(self.root)
        win.title(f"Relatório Completo — {b['nome']}")
        win.geometry("900x700")
        win.configure(bg=CORES["bg_section"])
        tk.Label(win,text=f"RELATÓRIO COMPLETO — {b['nome'].upper()}",
                 bg=CORES["bg_section"],fg=CORES["fg_title"],
                 font=("Arial",12,"bold")).pack(pady=8)
        frm = tk.Frame(win,bg=CORES["bg_section"]); frm.pack(fill="both",expand=True,padx=10,pady=4)
        sb  = tk.Scrollbar(frm)
        sb.pack(side="right",fill="y")
        tx  = tk.Text(frm,yscrollcommand=sb.set,font=("Courier",9),
                      bg="#1e2a35",fg="#e0e0e0",relief="flat")
        tx.pack(fill="both",expand=True)
        sb.configure(command=tx.yview)
        tx.insert("1.0",txt)
        tx.configure(state="disabled")
        bf = tk.Frame(win,bg=CORES["bg_section"]); bf.pack(pady=8)
        def salvar():
            path = filedialog.asksaveasfilename(defaultextension=".txt",
                filetypes=[("Texto","*.txt")],initialfile=f"relatorio_{bid}.txt")
            if path:
                with open(path,"w",encoding="utf-8") as f: f.write(txt)
                messagebox.showinfo("Salvo",f"Arquivo salvo em:\n{path}")
        btn(bf,"💾 Salvar TXT",CORES["btn_verde"],salvar,width=18).pack(side="left",padx=6)
        btn(bf,"❌ Fechar",CORES["btn_cinza"],win.destroy,width=12).pack(side="left")

    def _montar_rel_completo(self, b, partic):
        bid = self.bid.get()
        sep = "="*70
        now = datetime.now().strftime("%d/%m/%Y %H:%M")
        mes_ref = MESES[date.today().month-1]+"/"+str(date.today().year)

        adm_paga      = b.get("adm_paga",0)
        adm_nome_str  = b.get("adm_nome","").strip()
        adm_nome_low  = adm_nome_str.lower()
        adm_cadastrado = any(
            adm_nome_low and adm_nome_low in dict(pt)["nome"].lower()
            for pt in partic
        ) if adm_nome_low else False

        n_cadastrados = len(partic)
        n_pessoas     = n_cadastrados + (1 if adm_nome_str and not adm_cadastrado else 0)
        n_pagantes    = n_pessoas - (1 if not adm_paga and adm_nome_str else 0)
        cotas_ocup_r, n_total = self._get_cotas_ocupadas(bid)

        _,parc_esp,parc = self._calc_parcela_atual(b)
        vt = float(b.get("valor_total") or 0)

        # Totais depósitos
        tot_rec = self.db.fetchone("SELECT SUM(valor) as t FROM pagamentos WHERE bolao_id=?",(bid,))
        tot_dep = self.db.fetchone("SELECT SUM(valor) as t FROM pagamentos WHERE bolao_id=? AND depositado=1",(bid,))
        tr = tot_rec["t"] or 0
        td = tot_dep["t"] or 0
        pend_dep = tr - td
        n_pend   = self.db.fetchone("SELECT COUNT(*) as n FROM pagamentos WHERE bolao_id=? AND depositado=0",(bid,))["n"]

        ult_deps = self.db.fetchall("""
            SELECT pg.data_deposito, pt.nome, pg.valor
            FROM pagamentos pg JOIN participantes pt ON pg.participante_id=pt.id
            WHERE pg.bolao_id=? AND pg.depositado=1
            ORDER BY pg.data_deposito DESC LIMIT 10
        """,(bid,))

        # Estatísticas pagamentos
        all_pgs = self.db.fetchall("SELECT valor FROM pagamentos WHERE bolao_id=?",(bid,))
        vals    = [x["valor"] for x in all_pgs]
        tot_pags= len(vals)
        media   = sum(vals)/tot_pags if vals else 0
        menor   = min(vals) if vals else 0
        maior   = max(vals) if vals else 0

        # Dados participantes
        dados_pt = []
        quitados = em_dia = pendentes_cnt = 0
        te = tp = ts = 0
        for pt in partic:
            pt_d = dict(pt)
            pgs  = self.db.fetchall(
                "SELECT * FROM pagamentos WHERE participante_id=? AND bolao_id=?",(pt_d["id"],bid))
            pago = sum(x["valor"] for x in pgs)
            ve   = pt_d["valor_esperado"] or 0
            saldo= ve - pago
            te  += ve; tp += pago; ts += max(0,saldo)
            if pt_d.get("is_adm") and not adm_paga:
                status="QUITADO"; quitados+=1; pago_show=ve; saldo_show=0
                n_p=round(ve/parc,1) if parc>0 else 0
            else:
                n_p   = round(pago/parc,1) if parc>0 else 0
                n_tot = round(ve/parc,0)   if parc>0 else 0
                n_cotas = self._n_cotas_participante(ve, vt)
                st,_  = self._status_part(pago,ve,*_esp_parcela_status(self.db, b, pt_d["id"], ve, parc_esp, parc, n_cotas))
                status= st.replace("✅ ","").replace("⚠ ","").replace("🟦 ","")
                if status=="QUITADO": quitados+=1
                elif status=="EM DIA": em_dia+=1
                else: pendentes_cnt+=1
                pago_show=pago; saldo_show=max(0,saldo); n_tot=round(ve/parc,0) if parc>0 else 0
            q_pt = self._n_cotas_participante(ve, vt)
            nome_pt = pt_d["nome"] + (f" ({fmt_cotas(q_pt)})" if q_pt != int(q_pt) else "")
            dados_pt.append((nome_pt,n_p,n_tot,pago_show,ve,saldo_show,status))

        linhas = []
        def A(s=""): linhas.append(s)
        A(sep)
        A(f"{'BOLÃO '+b['nome'].upper():^70}")
        A(sep)
        A(f"Relatório Administrativo - {mes_ref}")
        A(f"Gerado em: {now}")
        A(f"Loteria: {b.get('loteria','Mega-Sena')}   |   Descrição: {b.get('descricao') or '-'}")
        A(sep)
        A("INFORMAÇÕES DO BOLÃO:")
        A(f"• Cotas máximas do bolão: {n_total}")
        A(f"• Cotas ocupadas:         {cotas_ocup_r}")
        A(f"• Total de pessoas:       {n_pessoas}  (pagantes: {n_pagantes})")
        A(f"• Valor total por cota:   {fmt_brl(b.get('valor_total',0))}")
        A(f"• Valor de cada parcela:  {fmt_brl(parc)}")
        A(sep)
        A("CONTROLE DE DEPÓSITOS NO FUNDO:")
        A(sep)
        A(f"💰 Total Recebido dos Participantes:  {fmt_brl(tr):>14}")
        A(f"✅ Total Já Depositado no Fundo:       {fmt_brl(td):>14}")
        A(f"⚠  Pendente de Depósito:               {fmt_brl(pend_dep):>14}  ({n_pend} pagamentos)")
        A(f"📊 Progresso de Depósitos: {(td/tr*100 if tr>0 else 0):.1f}%")
        if ult_deps:
            A("ÚLTIMOS DEPÓSITOS:")
            for d in ult_deps:
                A(f"  • {d['data_deposito'] or '-'} - {d['nome']}: {fmt_brl(d['valor'])}")
        A(sep)
        A("TOTAIS FINANCEIROS:")
        A(sep)
        A(f"• TOTAL ARRECADADO: {fmt_brl(tp):>14}")
        A(f"• TOTAL ESPERADO:   {fmt_brl(te):>14}")
        A(f"• PERCENTUAL:       {(tp/te*100 if te>0 else 0):>12.1f}%")
        A("ESTATÍSTICAS DE VALORES:")
        A(f"• Valor médio por pagamento: {fmt_brl(media)}")
        A(f"• Menor pagamento:           {fmt_brl(menor)}")
        A(f"• Maior pagamento:           {fmt_brl(maior)}")
        A(f"• Total de pagamentos:       {tot_pags}")
        A("ESTATÍSTICAS DE PAGAMENTO:")
        A(f"• Participantes quitados:    {quitados}")
        A(f"• Participantes em dia:      {em_dia}")
        A(f"• Participantes pendentes:   {pendentes_cnt}")
        A(sep)
        A("DETALHAMENTO COMPLETO DOS PARTICIPANTES:")
        A(sep)
        hdr = f"{'NOME':<26}{'PROGRESSO':<12}{'TOTAL PAGO':<14}{'VALOR ESP.':<14}{'SALDO':<14}{'STATUS'}"
        A(hdr)
        A("-"*70)
        for nome,np,nt,pago,ve,saldo,status in sorted(dados_pt,key=lambda x:x[0]):
            prog = f"{np}/{int(nt)}"
            A(f"{nome:<26}{prog:<12}{fmt_brl(pago):<14}{fmt_brl(ve):<14}{fmt_brl(saldo):<14}{status}")
        A(sep)
        cessoes_txt = self._textos_cessoes(bid)
        if cessoes_txt:
            A("CESSÕES DE COTA (quem desistiu ficou com a fração paga):")
            for t in cessoes_txt:
                A(f"• {t}")
            A(sep)
        A("OBSERVAÇÕES ADMINISTRATIVAS:")
        A(f"• {n_pend} pagamento(s) aguardando depósito no valor total de {fmt_brl(pend_dep)}")
        A(f"• Valor da parcela deste bolão: {fmt_brl(parc)}")
        A("RECOMENDAÇÕES:")
        A("1. Deposite regularmente os valores recebidos")
        A("2. Mantenha o controle atualizado na aba 'Depósitos'")
        A("3. Faça backup regular do sistema")
        return "\n".join(linhas)

    # ─── Exportar Excel ──────────────────────────────────────────
    def _exportar_excel(self):
        bid = self.bid.get()
        if not bid: messagebox.showwarning("Atenção","Selecione um bolão!"); return
        try:
            from openpyxl import Workbook
            from openpyxl.styles import Font,PatternFill,Alignment,Border,Side
            from openpyxl.utils import get_column_letter
        except ImportError:
            messagebox.showerror("Erro","Execute: pip install openpyxl"); return
        path = filedialog.asksaveasfilename(defaultextension=".xlsx",
                filetypes=[("Excel","*.xlsx")],initialfile=f"relatorio_{bid}.xlsx")
        if not path: return
        b, partic = self._get_bolao_info()
        if not b: return
        _,parc_esp,parc = self._calc_parcela_atual(b)
        vt = float(b.get("valor_total") or 0)
        adm_paga = b.get("adm_paga",0)

        wb = Workbook(); ws = wb.active; ws.title = "Relatório"
        thin = "thin"
        brd = Border(left=Side(style=thin),right=Side(style=thin),
                     top=Side(style=thin),bottom=Side(style=thin))
        ctr = Alignment(horizontal="center",vertical="center")
        esq = Alignment(horizontal="left",vertical="center")

        def hdr_cell(r,c,val,fg="FFFFFF",bg="1A2A3A",bold=True,sz=10):
            cell = ws.cell(r,c,val)
            cell.font=Font(bold=bold,size=sz,color=fg)
            cell.fill=PatternFill("solid",fgColor=bg)
            cell.alignment=ctr; cell.border=brd; return cell

        ws.merge_cells("A1:H1")
        hdr_cell(1,1,f"RELATÓRIO — {b['nome'].upper()}",sz=13)
        ws.row_dimensions[1].height=28
        ws.merge_cells("A2:H2")
        hdr_cell(2,1,f"Loteria: {b.get('loteria','')}  |  Gerado: {datetime.now().strftime('%d/%m/%Y %H:%M')}",
                 bg="2C3E50",sz=9,bold=False)
        ws.row_dimensions[2].height=16
        ws.append([])
        hdrs=["#","Nome","Telefone","Valor Esperado","Total Pago","Saldo","Status","Parcelas"]
        ws.append(hdrs)
        for c,h in enumerate(hdrs,1):
            hdr_cell(4,c,h,bg="2980B9")
        ws.row_dimensions[4].height=20

        te=tp=ts=0
        for i,pt in enumerate(partic,1):
            pt_d=dict(pt)
            pgs=self.db.fetchall("SELECT * FROM pagamentos WHERE participante_id=? AND bolao_id=?",
                                 (pt_d["id"],bid))
            pago=sum(x["valor"] for x in pgs)
            ve=pt_d["valor_esperado"] or 0
            if pt_d.get("is_adm") and not adm_paga:
                saldo=0;pago=ve;status="✅ Quitado";bg="D5F5E3"
            else:
                saldo=max(0,ve-pago)
                n_cotas=self._n_cotas_participante(ve, vt)
                st,_=self._status_part(pago,ve,*_esp_parcela_status(self.db, b, pt_d["id"], ve, parc_esp, parc, n_cotas))
                status=st;bg=("D5F5E3" if "QUITADO" in st else ("D6EAF8" if "DIA" in st else "FDE8D8"))
            te+=ve;tp+=pago;ts+=saldo
            n_p=round(pago/parc,1) if parc>0 else 0
            n_t=round(ve/parc,0) if parc>0 else 0
            q_x = self._n_cotas_participante(ve, vt)
            nome_x = pt_d["nome"] + (f" ({fmt_cotas(q_x)} cota)" if q_x != int(q_x) else "")
            ws.append([i,nome_x,pt_d["telefone"] or "-",ve,pago,saldo,status,f"{n_p}/{int(n_t)}"])
            r=ws.max_row
            for c in range(1,9):
                cell=ws.cell(r,c)
                cell.fill=PatternFill("solid",fgColor=bg)
                cell.border=brd
                cell.alignment=esq if c==2 else ctr
                if c in(4,5,6): cell.number_format='R$ #,##0.00'
            ws.row_dimensions[r].height=20

        tr=ws.max_row+1
        for c,v in enumerate(["-","TOTAL","-",te,tp,ts,f"✅{sum(1 for _,__,___,p,ve,s,st,_ in [] for _ in []) }","-"],1):
            pass
        ws.cell(tr,2,"TOTAIS").font=Font(bold=True)
        ws.cell(tr,4,te);ws.cell(tr,5,tp);ws.cell(tr,6,ts)
        for c in range(1,9):
            cell=ws.cell(tr,c)
            cell.fill=PatternFill("solid",fgColor="D6EAF8")
            cell.font=Font(bold=True); cell.border=brd; cell.alignment=ctr
            if c in(4,5,6): cell.number_format='R$ #,##0.00'
        ws.row_dimensions[tr].height=22

        for i,w in enumerate([5,35,18,18,16,16,18,12],1):
            ws.column_dimensions[get_column_letter(i)].width=w
        wb.save(path)
        messagebox.showinfo("Excel Gerado!",f"Salvo em:\n{path}")

    # ─── Cards visuais ───────────────────────────────────────────
    def _cards_visuais(self):
        bid = self.bid.get()
        if not bid: messagebox.showwarning("Atenção","Selecione um bolão!"); return
        b, partic = self._get_bolao_info()
        if not b: return
        _,parc_esp,parc = self._calc_parcela_atual(b)
        vt = float(b.get("valor_total") or 0)
        adm_paga = b.get("adm_paga",0)

        # Janela maximizada para aproveitar toda a tela
        win = tk.Toplevel(self.root)
        win.title(f"Painel de Situação — {b['nome']}")
        win.state("zoomed")          # maximiza no Windows
        win.configure(bg="#1a2a3a")

        # ── Cabeçalho ──────────────────────────────────────────
        hdr = tk.Frame(win, bg="#1a2a3a", pady=8)
        hdr.pack(fill="x", padx=16)
        tk.Label(hdr, text=f"🎰  {b['nome'].upper()}  —  {b.get('loteria','Mega-Sena')}",
                 bg="#1a2a3a", fg="white",
                 font=("Arial",14,"bold")).pack(side="left")
        tk.Label(hdr, text=datetime.now().strftime("%d/%m/%Y %H:%M"),
                 bg="#1a2a3a", fg="#aad4f5",
                 font=("Arial",10)).pack(side="right")

        # ── Coleta dados ────────────────────────────────────────
        dados = []
        q = p_ = em = 0
        adm_nome_lower = b.get("adm_nome","").strip().lower()
        adm_nome_real  = b.get("adm_nome","").strip()
        adm_ja_listado = False  # controle para não duplicar

        for pt in partic:
            pt_d = dict(pt)
            pgs  = self.db.fetchall(
                "SELECT * FROM pagamentos WHERE participante_id=? AND bolao_id=?",
                (pt_d["id"], bid))
            pago = sum(x["valor"] for x in pgs)
            ve   = pt_d["valor_esperado"] or 0

            # Detecta ADM por flag OU por nome configurado
            eh_adm = bool(pt_d.get("is_adm")) or (
                adm_nome_lower and adm_nome_lower in pt_d["nome"].lower())

            if eh_adm:
                adm_ja_listado = True

            n_cotas = self._n_cotas_participante(ve, vt)
            status, tag, pago_f, saldo_f = self._status_part_adm(
                {"is_adm": eh_adm}, pago, ve,
                *_esp_parcela_status(self.db, b, pt_d["id"], ve, parc_esp, parc, n_cotas), adm_paga)

            if   "QUITADO" in status: q  += 1
            elif "EM DIA"  in status: em += 1
            else:                     p_ += 1
            dados.append((pt_d["nome"], ve, pago_f, saldo_f, status))

        # Se ADM tem nome configurado mas não está cadastrado como participante
        # → adiciona card sintético para ele aparecer sempre
        if adm_nome_real and not adm_ja_listado:
            if not adm_paga:
                # ADM isento: card verde quitado sem valor
                dados.append((adm_nome_real, 0, None, 0, "QUITADO"))
                q += 1
            # ADM que paga mas não está cadastrado → não adiciona (situação incomum)

        total = len(dados)  # total de pessoas cadastradas
        cotas_ocup_c, max_cotas_c = self._get_cotas_ocupadas(bid)

        # ── Barra de resumo colorida ────────────────────────────
        bar = tk.Frame(win, bg="#243447", pady=6)
        bar.pack(fill="x", padx=16, pady=(0,6))
        resumo_txt = (
            f"  ✅ Quitados: {q}   |   🟦 Em dia: {em}   |   "
            f"⚠ Pendentes: {p_}   |   👥 Pessoas: {total}   |   "
            f"🎫 Cotas: {cotas_ocup_c}/{max_cotas_c}   |   "
            f"📊 {(q/total*100 if total else 0):.0f}% quitado"
        )
        tk.Label(bar, text=resumo_txt, bg="#243447", fg="white",
                 font=("Arial",10,"bold")).pack(side="left")

        # Legenda de cores
        leg = tk.Frame(bar, bg="#243447"); leg.pack(side="right", padx=10)
        for cor, txt in [("#1e7e44","Quitado"),("#1a5276","Em dia"),("#a93226","Pendente"),("#2c3e50","Vago")]:
            tk.Frame(leg, bg=cor, width=14, height=14).pack(side="left", padx=(6,2))
            tk.Label(leg, text=txt, bg="#243447", fg="white",
                     font=("Arial",8)).pack(side="left", padx=(0,8))

        # ── Canvas com scroll ───────────────────────────────────
        canvas = tk.Canvas(win, bg="#1a2a3a", highlightthickness=0)
        sb = ttk.Scrollbar(win, orient="vertical", command=canvas.yview)
        canvas.configure(yscrollcommand=sb.set)
        sb.pack(side="right", fill="y")
        canvas.pack(fill="both", expand=True, padx=16, pady=(0,10))

        inner = tk.Frame(canvas, bg="#1a2a3a")
        canvas.create_window((0,0), window=inner, anchor="nw")

        # ── 10 cards por linha ──────────────────────────────────
        NCOLS   = 10
        C_W     = 118   # largura do card
        C_H     = 76    # altura do card
        PAD_X   = 4
        PAD_Y   = 4

        dados_ord = sorted(dados, key=lambda x: x[0])  # ordem alfabética

        for idx, (nome, ve, pago, saldo, status) in enumerate(dados_ord):
            row_ = idx // NCOLS
            col_ = idx  % NCOLS

            # Cor por status
            if   "QUITADO" in status: bg_c="#1e7e44"; fg_stat="#afffca"; ic="✅"
            elif "EM DIA"  in status: bg_c="#1a5276"; fg_stat="#aed6f1"; ic="🟦"
            else:                     bg_c="#8b1a1a"; fg_stat="#ffe082"; ic="⚠"

            card = tk.Frame(inner, bg=bg_c, width=C_W, height=C_H,
                            relief="flat", bd=0)
            card.grid(row=row_, column=col_,
                      padx=PAD_X, pady=PAD_Y, sticky="nsew")
            card.grid_propagate(False)

            # Nome — trunca se necessário, fonte menor para caber
            n_max = 15
            nn = nome if len(nome) <= n_max else nome[:n_max-1]+"…"
            tk.Label(card, text=nn, bg=bg_c, fg="white",
                     font=("Arial",8,"bold"), anchor="w",
                     wraplength=C_W-8).pack(fill="x", padx=4, pady=(4,0))

            # Valor pago — ADM isento mostra valor TOTAL da cota (não a parcela, não conta no somatório)
            if pago is not None:
                tk.Label(card, text=f"Pago: {fmt_brl(pago)}", bg=bg_c,
                         fg="#c8f7dc" if "QUITADO" in status else "#cde",
                         font=("Arial",7), anchor="w").pack(fill="x", padx=4)
            else:
                # ADM isento: exibe o valor total de uma cota (não a parcela)
                vt_card = b.get("valor_total", 0) or 0
                tk.Label(card,
                         text=fmt_brl(vt_card),
                         bg=bg_c, fg="#c8f7dc",
                         font=("Arial",7), anchor="w").pack(fill="x", padx=4)

            # Status + saldo se pendente
            if "QUITADO" in status:
                st_txt = f"{ic} QUITADO"
            elif "EM DIA" in status:
                st_txt = f"{ic} EM DIA"
            else:
                st_txt = f"{ic} {fmt_brl(saldo)}"
            tk.Label(card, text=st_txt, bg=bg_c, fg=fg_stat,
                     font=("Arial",8,"bold"), anchor="w").pack(fill="x", padx=4, pady=(1,4))

        # ── Slots vazios — cotas que ainda não foram vendidas ────
        # Até aqui o grid mostra 1 card por PESSOA cadastrada, mas o
        # bolão tem uma capacidade total de cotas (max_cotas_c) — sem
        # os slots vazios não dá pra visualizar de cara quanto ainda
        # falta vender (pedido explícito do usuário, que via os
        # cards de gente mas nenhum indicativo de vaga aberta).
        vagas_c = max(0, max_cotas_c - cotas_ocup_c)
        idx_base = len(dados_ord)
        for i in range(vagas_c):
            idx  = idx_base + i
            row_ = idx // NCOLS
            col_ = idx  % NCOLS
            card = tk.Frame(inner, bg="#2c3e50", width=C_W, height=C_H,
                            relief="flat", bd=1,
                            highlightbackground="#4a5f75", highlightthickness=1)
            card.grid(row=row_, column=col_, padx=PAD_X, pady=PAD_Y, sticky="nsew")
            card.grid_propagate(False)
            tk.Label(card, text="➕", bg="#2c3e50", fg="#7d93ad",
                     font=("Arial",16)).pack(pady=(10,0))
            tk.Label(card, text="VAGO", bg="#2c3e50", fg="#7d93ad",
                     font=("Arial",8,"bold")).pack()

        # Separadores visuais de linha (linha tracejada entre grupos de 10)
        inner.update_idletasks()
        canvas.configure(scrollregion=canvas.bbox("all"))

        # Scroll com mouse
        def _scroll(e):
            canvas.yview_scroll(int(-1*(e.delta/120)), "units")
        canvas.bind("<MouseWheel>", _scroll)
        win.bind("<MouseWheel>", _scroll)

        # Botão de fechar acessível
        tk.Button(win, text="✕  Fechar", bg="#c0392b", fg="white",
                  font=("Arial",9,"bold"), relief="flat", padx=16, pady=4,
                  command=win.destroy, cursor="hand2").pack(pady=(0,8))

    # ════════════════════════════════════════════════════════════
    #  ABA — HISTÓRICO DE PAGAMENTOS
    # ════════════════════════════════════════════════════════════
    def _build_historico(self):
        p = self.tab_hist

        # ── Barra de controles ──────────────────────────────────
        top = tk.Frame(p, bg=CORES["bg_frame"])
        top.pack(fill="x", padx=20, pady=(10,4))

        btn(top, "🔄 Atualizar", CORES["btn_azul"],
            self._hist_load, width=14).pack(side="left", padx=4)
        btn(top, "📊 Exportar Excel", CORES["btn_verde"],
            self._hist_exportar, width=18).pack(side="left", padx=4)
        btn(top, "🗑 Excluir Selecionado", CORES["btn_vermelho"],
            self._hist_excluir, width=20).pack(side="left", padx=4)
        btn(top, "🧹 Pagamentos Órfãos", CORES["btn_cinza"],
            self._sinc_limpar_orfaos, width=20).pack(side="left", padx=4)

        tk.Label(top, text="  Ordenar por:", bg=CORES["bg_frame"],
                 fg=CORES["fg_label"], font=("Arial",9,"bold")).pack(side="left", padx=(12,4))
        self._hist_ordem = ttk.Combobox(top, width=16, state="readonly", font=("Arial",9),
                                         values=["Data Pagamento ↑","Data Pagamento ↓",
                                                 "Participante A-Z","Valor ↓","Depositado"])
        self._hist_ordem.set("Data Pagamento ↑")
        self._hist_ordem.pack(side="left", padx=4)
        self._hist_ordem.bind("<<ComboboxSelected>>", lambda e: self._hist_load())

        tk.Label(top, text="  Status:", bg=CORES["bg_frame"],
                 fg=CORES["fg_label"], font=("Arial",9,"bold")).pack(side="left", padx=(12,4))
        self._hist_filtro = ttk.Combobox(top, width=14, state="readonly", font=("Arial",9),
                                          values=["Todos","Depositados","Não Depositados"])
        self._hist_filtro.set("Todos")
        self._hist_filtro.pack(side="left", padx=4)
        self._hist_filtro.bind("<<ComboboxSelected>>", lambda e: self._hist_load())

        # Busca por nome
        tk.Label(top, text="  Buscar:", bg=CORES["bg_frame"],
                 fg=CORES["fg_label"], font=("Arial",9,"bold")).pack(side="left", padx=(12,4))
        self._hist_busca_var = tk.StringVar()
        self._hist_busca = tk.Entry(top, textvariable=self._hist_busca_var,
                                     width=18, font=("Arial",9), relief="solid", bd=1)
        self._hist_busca.pack(side="left", padx=4)
        self._hist_busca_var.trace_add("write", lambda *a: self._hist_load())

        btn(top, "✖", CORES["btn_cinza"],
            lambda: (self._hist_busca_var.set(""), self._hist_load()),
            width=3).pack(side="left", padx=2)

        # ── Cards de resumo ──────────────────────────────────────
        krow = tk.Frame(p, bg=CORES["bg_frame"]); krow.pack(fill="x", padx=20, pady=(4,6))
        self._hist_cards = {}
        for attr, titulo, cor in [
            ("h_total",   "Registros",         "#2196F3"),
            ("h_valor",   "Valor Total",        "#8e44ad"),
            ("h_dep",     "✅ Depositados",     "#1D9E75"),
            ("h_ndep",    "⏳ Pendentes dep.",  "#e67e22"),
        ]:
            c = tk.Frame(krow, bg=cor, padx=10, pady=6)
            c.pack(side="left", fill="both", expand=True, padx=3)
            tk.Label(c, text=titulo, bg=cor, fg="white",
                     font=("Arial",7,"bold")).pack(anchor="w")
            lv = tk.Label(c, text="—", bg=cor, fg="white", font=("Arial",11,"bold"))
            lv.pack(anchor="w")
            self._hist_cards[attr] = lv

        # ── Tabela principal ─────────────────────────────────────
        sec = section(p, "HISTÓRICO DE PAGAMENTOS")
        sec.pack(fill="both", expand=True, padx=20, pady=(0,10))

        cols = {
            "#":             40,
            "Data Pagamento":110,
            "Participante":  200,
            "Mês Ref.":       90,
            "Valor (R$)":    110,
            "Depositado":     90,
            "Data Depósito": 110,
            "Observações":   180,
        }
        fr, self.hist_tree = make_tree(sec, cols, height=24)
        fr.pack(fill="both", expand=True)
        self.hist_tree.tag_configure("dep",  background="#d5f5e3")
        self.hist_tree.tag_configure("ndep", background="#fde8d8")
        self.hist_tree.bind("<Double-1>", self._hist_editar_duplo)

    def _hist_load(self):
        bid = self.bid.get()
        self.hist_tree.delete(*self.hist_tree.get_children())
        if not bid:
            for k in self._hist_cards: self._hist_cards[k].configure(text="—")
            return

        # ── Filtro de status ─────────────────────────────────────
        filtro_val = self._hist_filtro.get()
        where_dep = ""
        if filtro_val == "Depositados":       where_dep = "AND pg.depositado = 1"
        elif filtro_val == "Não Depositados": where_dep = "AND pg.depositado = 0"

        # ── Filtro de busca por nome ─────────────────────────────
        busca = _sem_acento(self._hist_busca_var.get())

        # Busca sem ORDER BY — ordenamos em Python para garantir datas DD/MM/YYYY corretas
        rows = self.db.fetchall(f"""
            SELECT pg.id, pg.data_pagamento, pt.nome, pg.mes_referencia,
                   pg.valor, pg.depositado, pg.data_deposito, pg.observacoes
            FROM pagamentos pg
            JOIN participantes pt ON pg.participante_id = pt.id
            WHERE pg.bolao_id = ? {where_dep}
        """, (bid,))
        if busca:
            rows = [r for r in rows if busca in _sem_acento(r["nome"])]

        # ── Converte data DD/MM/YYYY → tuple (YYYY,MM,DD) para ordenação correta ─
        def data_key(d):
            """Converte DD/MM/YYYY ou YYYY-MM-DD para tuple ordenável. Null vai para o fim."""
            if not d or d == "-":
                return (9999, 99, 99)
            d = str(d).strip()
            try:
                if "/" in d:           # DD/MM/YYYY
                    p = d.split("/")
                    return (int(p[2]), int(p[1]), int(p[0]))
                elif "-" in d:         # YYYY-MM-DD
                    p = d.split("-")
                    return (int(p[0]), int(p[1]), int(p[2]))
            except:
                pass
            return (9999, 99, 99)

        # ── Ordenação escolhida pelo usuário ─────────────────────
        ordem_sel = self._hist_ordem.get()
        rows = list(rows)

        if ordem_sel == "Data Pagamento ↑":
            rows.sort(key=lambda r: (data_key(r["data_pagamento"]), r["id"]))
        elif ordem_sel == "Data Pagamento ↓":
            rows.sort(key=lambda r: (data_key(r["data_pagamento"]), r["id"]), reverse=True)
        elif ordem_sel == "Participante A-Z":
            rows.sort(key=lambda r: (r["nome"].lower(), data_key(r["data_pagamento"])))
        elif ordem_sel == "Valor ↓":
            rows.sort(key=lambda r: (-r["valor"], data_key(r["data_pagamento"])))
        elif ordem_sel == "Depositado":
            rows.sort(key=lambda r: (r["depositado"], data_key(r["data_pagamento"])))
        else:
            # Padrão: data crescente
            rows.sort(key=lambda r: (data_key(r["data_pagamento"]), r["id"]))

        # ── Cards de resumo ──────────────────────────────────────
        total_val  = sum(r["valor"] for r in rows)
        total_dep  = sum(r["valor"] for r in rows if r["depositado"])
        total_ndep = total_val - total_dep
        n_dep      = sum(1 for r in rows if r["depositado"])
        n_ndep     = len(rows) - n_dep

        self._hist_cards["h_total"].configure(text=str(len(rows)))
        self._hist_cards["h_valor"].configure(text=fmt_brl(total_val))
        self._hist_cards["h_dep"].configure(  text=f"{n_dep}  ({fmt_brl(total_dep)})")
        self._hist_cards["h_ndep"].configure( text=f"{n_ndep}  ({fmt_brl(total_ndep)})")

        # ── Linhas da tabela ─────────────────────────────────────
        for i, r in enumerate(rows, 1):
            dep = "✅ Sim" if r["depositado"] else "⏳ Não"
            tag = "dep" if r["depositado"] else "ndep"
            self.hist_tree.insert("", "end", iid=str(r["id"]), tags=(tag,), values=(
                i,
                r["data_pagamento"]  or "-",
                r["nome"],
                r["mes_referencia"]  or "-",
                fmt_brl(r["valor"]),
                dep,
                r["data_deposito"]   or "-",
                r["observacoes"]     or "-",
            ))

    def _hist_editar_duplo(self, e=None):
        """Clique duplo no histórico abre o form de edição do pagamento."""
        sel = self.hist_tree.selection()
        if not sel: return
        pid_pag = int(sel[0])
        pg = self.db.fetchone("SELECT * FROM pagamentos WHERE id=?", (pid_pag,))
        if not pg: return

        win = tk.Toplevel(self.root)
        win.title(f"Editar Pagamento ID {pid_pag}")
        win.geometry("460x380")
        win.configure(bg=CORES["bg_section"])
        win.grab_set()
        tk.Label(win, text=f"EDITAR PAGAMENTO  (ID: {pid_pag})",
                 bg=CORES["bg_section"], fg=CORES["fg_title"],
                 font=("Arial",12,"bold")).pack(pady=10)
        form = tk.Frame(win, bg=CORES["bg_section"], padx=24)
        form.pack(fill="both", expand=True)
        form.columnconfigure(0, weight=1)
        fields = [("Mês Referência:","mes_referencia"),
                  ("Data Pagamento (DD/MM/AAAA):","data_pagamento"),
                  ("Valor (R$):","valor"),
                  ("Observações:","observacoes")]
        vars_ = {}
        for i, (lbl, key) in enumerate(fields):
            tk.Label(form, text=lbl, bg=CORES["bg_section"], fg=CORES["fg_label"],
                     font=("Arial",9,"bold")).grid(row=i*2, column=0, sticky="w", pady=(8,0))
            w = entry(form, width=40)
            val = pg[key] if pg[key] is not None else ""
            if key == "valor":
                val = f"{float(val or 0):.2f}".replace(".", ",")
            w.insert(0, str(val))
            w.grid(row=i*2+1, column=0, sticky="ew")
            vars_[key] = w
        dep_var = tk.IntVar(value=int(pg["depositado"] or 0))
        dep_f = tk.Frame(form, bg=CORES["bg_section"])
        dep_f.grid(row=8, column=0, sticky="w", pady=8)
        tk.Label(dep_f, text="Depositado:", bg=CORES["bg_section"],
                 font=("Arial",9,"bold"), fg=CORES["fg_label"]).pack(side="left")
        tk.Radiobutton(dep_f, text="✅ Sim", variable=dep_var, value=1,
                       bg=CORES["bg_section"]).pack(side="left", padx=8)
        tk.Radiobutton(dep_f, text="⏳ Não", variable=dep_var, value=0,
                       bg=CORES["bg_section"]).pack(side="left")
        def salvar():
            novo_val = to_float(vars_["valor"].get())
            if novo_val <= 0:
                messagebox.showwarning("Atenção", "Valor inválido!"); return
            dep = dep_var.get()
            dd  = pg["data_deposito"]
            if dep and not dd:
                dd = date.today().strftime("%d/%m/%Y")
            elif not dep:
                dd = None
            self.db.execute(
                "UPDATE pagamentos SET mes_referencia=?,data_pagamento=?,valor=?,"
                "observacoes=?,depositado=?,data_deposito=? WHERE id=?",
                (vars_["mes_referencia"].get(), vars_["data_pagamento"].get(),
                 novo_val, vars_["observacoes"].get(),
                 dep, dd, pid_pag))
            messagebox.showinfo("Atualizado", f"Pagamento ID {pid_pag} atualizado!")
            win.destroy()
            self._hist_load()
        btn(form, "💾 SALVAR ALTERAÇÕES", CORES["btn_verde"], salvar, width=22).grid(
            row=9, column=0, pady=14, sticky="e")

    def _hist_excluir(self):
        """Exclui o pagamento selecionado no Histórico (mesma trava de
        segurança que a antiga aba Editar: não deixa excluir se já
        depositado, senão desconta do fundo sem ninguém perceber)."""
        sel = self.hist_tree.selection()
        if not sel:
            messagebox.showwarning("Atenção", "Selecione um pagamento na lista!"); return
        pid_pag = int(sel[0])
        pg = self.db.fetchone("SELECT * FROM pagamentos WHERE id=?", (pid_pag,))
        if not pg: return
        if pg["depositado"]:
            messagebox.showerror("Operação Bloqueada",
                "Este pagamento já foi depositado e não pode ser excluído.\n\n"
                "Para excluir, primeiro dê duplo-clique nele e marque "
                "'Depositado: Não'.")
            return
        if messagebox.askyesno("Confirmar", "Excluir este pagamento?"):
            pt_pg = self.db.fetchone("SELECT nome FROM participantes WHERE id=?", (pg["participante_id"],))
            self.db.execute("DELETE FROM pagamentos WHERE id=?", (pid_pag,))
            self._log("Excluir pagamento",
                f"{pt_pg['nome'] if pt_pg else '?'} — {fmt_brl(pg['valor'])} "
                f"({pg['mes_referencia'] or '-'}, {pg['data_pagamento'] or '-'})")
            messagebox.showinfo("Excluído", "Pagamento excluído.")
            self._hist_load()

    def _hist_exportar(self):
        bid = self.bid.get()
        if not bid: messagebox.showwarning("Atenção","Selecione um bolão!"); return
        try:
            from openpyxl import Workbook
            from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
            from openpyxl.utils import get_column_letter
        except ImportError:
            messagebox.showerror("Erro","Execute: pip install openpyxl"); return
        path = filedialog.asksaveasfilename(
            defaultextension=".xlsx",
            filetypes=[("Excel","*.xlsx")],
            initialfile=f"historico_pagamentos_{bid}.xlsx")
        if not path: return

        rows = self.db.fetchall("""
            SELECT pg.id, pg.data_pagamento, pt.nome, pg.mes_referencia,
                   pg.valor, pg.depositado, pg.data_deposito, pg.observacoes
            FROM pagamentos pg
            JOIN participantes pt ON pg.participante_id = pt.id
            WHERE pg.bolao_id = ?
            ORDER BY pg.data_pagamento, pg.id
        """, (bid,))

        wb = Workbook(); ws = wb.active; ws.title = "Histórico"
        thin = "thin"
        brd = Border(left=Side(style=thin), right=Side(style=thin),
                     top=Side(style=thin),  bottom=Side(style=thin))
        ctr = Alignment(horizontal="center", vertical="center")

        # Cabeçalho
        headers = ["#","Data Pagamento","Participante","Mês Ref.",
                   "Valor (R$)","Depositado","Data Depósito","Observações"]
        ws.append(headers)
        for c in range(1, len(headers)+1):
            cell = ws.cell(1, c)
            cell.font  = Font(bold=True, color="FFFFFF")
            cell.fill  = PatternFill("solid", fgColor="1A2A3A")
            cell.alignment = ctr
            cell.border = brd
        ws.row_dimensions[1].height = 20

        for i, r in enumerate(rows, 1):
            dep = "Sim" if r["depositado"] else "Não"
            bg  = "D5F5E3" if r["depositado"] else "FDE8D8"
            ws.append([i, r["data_pagamento"] or "", r["nome"],
                       r["mes_referencia"] or "", r["valor"],
                       dep, r["data_deposito"] or "", r["observacoes"] or ""])
            row_idx = ws.max_row
            for c in range(1, len(headers)+1):
                cell = ws.cell(row_idx, c)
                cell.fill   = PatternFill("solid", fgColor=bg)
                cell.border = brd
                cell.alignment = ctr
            ws.cell(row_idx, 5).number_format = 'R$ #,##0.00'

        # Linha de total
        tot_row = ws.max_row + 1
        ws.cell(tot_row, 2, "TOTAL").font = Font(bold=True)
        ws.cell(tot_row, 5, sum(r["valor"] for r in rows))
        ws.cell(tot_row, 5).number_format = 'R$ #,##0.00'
        ws.cell(tot_row, 5).font = Font(bold=True)

        for i, w in enumerate([5,16,28,12,14,12,14,30], 1):
            ws.column_dimensions[get_column_letter(i)].width = w

        wb.save(path)
        messagebox.showinfo("Exportado", f"Histórico salvo em:\n{path}")

    # ════════════════════════════════════════════════════════════
    #  INÍCIO — COLUNA ESQUERDA FIXA (lista de bolões + Visão Geral)
    # ════════════════════════════════════════════════════════════
    def _build_inicio_lista(self):
        """Coluna esquerda fixa de 'Início' — o ÚNICO lugar que TROCA de
        bolão (o combo do cabeçalho continua funcionando, mas só
        reflete/atalha essa mesma seleção). Fica sempre visível, ao
        contrário da antiga aba 'Bolão Selecionado', que escondia o
        seletor sempre que se estava vendo a Visão Geral."""
        p = self.tab_inicio_lista

        hdr = tk.Frame(p, bg="#0d1b2a", pady=10)
        hdr.pack(fill="x")
        tk.Label(hdr, text="🎲  BOLÕES", bg="#0d1b2a", fg="#667788",
                 font=("Arial",8,"bold")).pack(anchor="w", padx=14)

        self._inicio_item_geral = tk.Frame(p, bg="#4f46e5", padx=14, pady=10, cursor="hand2")
        self._inicio_item_geral.pack(fill="x")
        lbl_geral = tk.Label(self._inicio_item_geral, text="📊  Visão Geral",
                              bg="#4f46e5", fg="white", font=("Arial",10,"bold"), anchor="w")
        lbl_geral.pack(fill="x")
        for w in (self._inicio_item_geral, lbl_geral):
            w.bind("<Button-1>", lambda e: self._ir_para_visao_geral())

        tk.Frame(p, bg="#334455", height=1).pack(fill="x", pady=(8,6))
        tk.Label(p, text="MEUS BOLÕES", bg="#1a2a3a", fg="#667788",
                 font=("Arial",7,"bold")).pack(anchor="w", padx=14, pady=(0,4))

        # Lista rolável — mesma técnica de canvas+scroll já usada no
        # resto do sistema (liga/desliga o scroll do mouse via
        # Enter/Leave, porque bind() direto no canvas só dispara sobre
        # a área vazia dele).
        canvas = tk.Canvas(p, bg="#1a2a3a", highlightthickness=0)
        sb = ttk.Scrollbar(p, orient="vertical", command=canvas.yview)
        canvas.configure(yscrollcommand=sb.set)
        sb.pack(side="right", fill="y")
        canvas.pack(side="left", fill="both", expand=True)
        self._sel_bolao_frame = tk.Frame(canvas, bg="#1a2a3a")
        canvas_window = canvas.create_window((0,0), window=self._sel_bolao_frame, anchor="nw")
        canvas.bind("<Configure>", lambda e: canvas.itemconfig(canvas_window, width=e.width))
        self._sel_bolao_frame.bind(
            "<Configure>", lambda e: canvas.configure(scrollregion=canvas.bbox("all")))
        def _scroll(e):
            canvas.yview_scroll(int(-1*(e.delta/120)), "units")
        canvas.bind("<Enter>", lambda e: canvas.bind_all("<MouseWheel>", _scroll))
        canvas.bind("<Leave>", lambda e: canvas.unbind_all("<MouseWheel>"))

    def _mostrar_inicio_modo(self, modo):
        """Troca qual frame aparece na coluna direita de Início — 'geral'
        (Visão Geral) ou 'bolao' (Bolão Selecionado) — usando tkraise()
        em vez de Notebook (2 frames empilhados na mesma área: a técnica
        clássica de "notebook sem abas" do Tkinter). Só troca o que está
        visível; não decide sozinho quando recarregar dados — cada
        chamador (clique na lista) já cuida disso do jeito adequado."""
        self._inicio_modo_atual = modo
        if modo == "bolao":
            self.tab_bolao.tkraise()
        else:
            self.tab_dash.tkraise()
        try: self._atualizar_cartoes_bolao()
        except Exception: pass

    def _ir_para_visao_geral(self):
        self._mostrar_inicio_modo("geral")
        self._refresh_dados_visiveis()

    # ════════════════════════════════════════════════════════════
    #  ABA DASHBOARD
    # ════════════════════════════════════════════════════════════
    def _build_dashboard(self):
        p = self.tab_dash
        p.configure(bg="#1a2a3a")

        # Reestruturado a pedido do usuário: visão geral (todos os bolões)
        # primeiro, depois um seletor de bolão fácil de enxergar, depois o
        # resumo+detalhe do bolão escolhido. Tela única com rolagem.
        canvas = tk.Canvas(p, bg="#1a2a3a", highlightthickness=0)
        sb = ttk.Scrollbar(p, orient="vertical", command=canvas.yview)
        canvas.configure(yscrollcommand=sb.set)
        sb.pack(side="right", fill="y")
        canvas.pack(side="left", fill="both", expand=True)
        p = tk.Frame(canvas, bg="#1a2a3a")
        canvas_window = canvas.create_window((0, 0), window=p, anchor="nw")
        # Sincroniza largura E altura do frame interno com a área visível
        # do canvas — sem isso, "p" só tinha a altura natural do próprio
        # conteúdo, então numa janela maior que o conteúdo (aba ficou mais
        # curta depois que "Bolão Selecionado" virou aba própria) sobrava
        # uma faixa de canvas em branco embaixo, sem nada. Esticando "p"
        # até a altura do canvas, as tabelas com expand=True (mid1/mid2,
        # abaixo) passam a crescer e ocupar essa sobra em vez de deixá-la
        # vazia. Quando o conteúdo é mais alto que a janela, continua
        # valendo o tamanho natural (rolagem normal).
        def _sync_canvas_size(e):
            canvas.itemconfig(canvas_window, width=e.width,
                               height=max(e.height, p.winfo_reqheight()))
        canvas.bind("<Configure>", _sync_canvas_size)
        # Recalcula a área de rolagem sempre que "p" mudar de tamanho —
        # antes era calculada só uma vez, na montagem da tela; se a janela
        # fosse redimensionada/maximizada depois, a área de rolagem ficava
        # desatualizada e o conteúdo desalinhava (o "vazio" no topo).
        p.bind("<Configure>", lambda e: canvas.configure(scrollregion=canvas.bbox("all")))

        # ══════════════ PARTE 1 — VISÃO GERAL (TODOS OS BOLÕES) ═════════
        hdr = tk.Frame(p, bg="#1a2a3a", pady=10)
        hdr.pack(fill="x", padx=20)
        tk.Label(hdr, text="📊  Visão Geral",
                 bg="#1a2a3a", fg="white", font=("Arial",16,"bold")).pack(side="left")
        self._dash_hora_lbl = tk.Label(hdr, text="",
                 bg="#1a2a3a", fg="#556677", font=("Arial",9))
        self._dash_hora_lbl.pack(side="right", padx=4)
        btn(hdr, "🔄", CORES["btn_azul"], self._recarregar_visao_geral, width=4).pack(side="right", padx=4)

        # ── KPIs gerais — 8 cards, paleta própria (não repete nenhuma cor
        # dos KPIs do bolão selecionado, lá embaixo) ─────────────────────
        kpi_bar = tk.Frame(p, bg="#1a2a3a")
        kpi_bar.pack(fill="x", padx=20, pady=(0,8))
        self._adm_kpis = {}
        kpi_defs = [
            ("geral_boloes",   "BOLÕES ATIVOS",          "#78716c", "0"),
            ("geral_arrec",    "ARRECADADO (GERAL)",     "#65a30d", "R$ 0,00"),
            ("geral_pend_dep", "PENDENTE DEPÓSITO",      "#9333ea", "R$ 0,00"),
            ("geral_atrasados","PARTICIPANTES ATRASADOS","#ca8a04", "0"),
            ("adm_total",      "TOTAL GANHO (ADM)",      "#4f46e5", "R$ 0,00"),
            ("prem_ano",       "🏆 PREMIAÇÃO ANO",        "#f39c12", "R$ 0,00"),
            ("adm_sacado",     "TOTAL SACADO",           "#db2777", "R$ 0,00"),
            ("adm_saldo",      "SALDO DISPONÍVEL",       "#0891b2", "R$ 0,00"),
        ]
        for attr, titulo, cor, default in kpi_defs:
            card = tk.Frame(kpi_bar, bg=cor, padx=10, pady=8)
            card.pack(side="left", fill="both", expand=True, padx=3)
            tk.Label(card, text=titulo, bg=cor, fg="#f0f0f0",
                     font=("Arial",7,"bold")).pack(anchor="w")
            val_lbl = tk.Label(card, text=default, bg=cor, fg="white",
                               font=("Arial",13,"bold"))
            val_lbl.pack(anchor="w")
            self._adm_kpis[attr] = val_lbl
            # "Premiação Ano" é clicável — mostra o total ganho na
            # LOTERIA (tabela premiacoes, o que o bolão realmente ganhou
            # jogando), não o ganho do organizador (taxa_adm, outra
            # coisa) — achado real: o card mostrava a fonte errada.
            # Clicar abre o detalhe por loteria, já que o card só tem
            # espaço pro total.
            if attr == "prem_ano":
                for w in (card, val_lbl):
                    w.configure(cursor="hand2")
                    w.bind("<Button-1>", lambda e: self._mostrar_premiacao_ano_detalhe())

        # ── Depósitos Pendentes | Participantes Atrasados ────────
        mid1 = tk.Frame(p, bg="#1a2a3a")
        mid1.pack(fill="both", expand=True, padx=20, pady=(0,8))
        mid1.columnconfigure(0, weight=3); mid1.columnconfigure(1, weight=2)
        mid1.rowconfigure(0, weight=1)

        sec_dep_pend = tk.LabelFrame(mid1, text="  DEPÓSITOS PENDENTES  ",
            bg="#243447", fg="#ffcc88", font=("Arial",9,"bold"), bd=1, padx=6, pady=4)
        sec_dep_pend.grid(row=0, column=0, sticky="nsew", padx=(0,4))
        fr_dp, self.adm_tree_dep = make_tree(sec_dep_pend,
            {"ID":42,"Participante":150,"Data Pag.":86,"Valor":86,"Bolao":120}, height=8)
        fr_dp.pack(fill="both", expand=True)
        self.adm_tree_dep.tag_configure("row1", background="#fff8e8")
        self.adm_tree_dep.tag_configure("row2", background="#ffffff")
        self._adm_dep_total_lbl = tk.Label(sec_dep_pend, text="", bg="#243447",
                                            fg="#ffcc88", font=("Arial",8,"bold"))
        self._adm_dep_total_lbl.pack(anchor="e", pady=(2,0))

        sec_atr = tk.LabelFrame(mid1, text="  PARTICIPANTES ATRASADOS  ",
            bg="#243447", fg="#ffcc88", font=("Arial",9,"bold"), bd=1, padx=6, pady=4)
        sec_atr.grid(row=0, column=1, sticky="nsew")
        # "Faltam" (não "Devidas"): antes mostrava o total de parcelas
        # esperadas desde o início do bolão (um número cumulativo, ex.: 8),
        # não quanto realmente falta (ex.: pagou 7 de 8 esperadas → falta
        # só 1) — confundia porque a coluna "Saldo" ao lado já mostrava o
        # valor certo, e os dois números pareciam contraditórios.
        fr_a, self.adm_tree_atr = make_tree(sec_atr,
            {"Participante":120,"Bolao":110,"Pagas":46,"Faltam":52,"Saldo":86}, height=8)
        fr_a.pack(fill="both", expand=True)
        self.adm_tree_atr.tag_configure("atr1", background="#fde8d8")
        self.adm_tree_atr.tag_configure("atr2", background="#f9c0b0")
        self._adm_atr_lbl = tk.Label(sec_atr, text="", bg="#243447",
                                      fg="#ffcc88", font=("Arial",8,"bold"))
        self._adm_atr_lbl.pack(anchor="e", pady=(2,0))

        # ── Últimos Pagamentos (geral) — "Histórico de Lançamentos"
        # (taxa_adm) mudou pra aba própria dentro de Gestão (_build_lanc)
        # — não fazia sentido repetir a mesma lista editável em dois
        # lugares; o Dashboard mostra só o resumo do ano (KPI acima),
        # quem quiser mexer nos lançamentos vai em Gestão.
        mid2 = tk.Frame(p, bg="#1a2a3a")
        mid2.pack(fill="both", expand=True, padx=20, pady=(0,14))

        sec_ult_geral = tk.LabelFrame(mid2, text="  ÚLTIMOS PAGAMENTOS (GERAL)  ",
            bg="#243447", fg="white", font=("Arial",9,"bold"), bd=1, padx=6, pady=4)
        sec_ult_geral.pack(fill="both", expand=True)
        cols_ug = {"Participante":150,"Bolão":140,"Data":86,"Valor":86}
        fr_ug, self.geral_tree_ult = make_tree(sec_ult_geral, cols_ug, height=8)
        fr_ug.pack(fill="both", expand=True)
        self.geral_tree_ult.tag_configure("linha", background="#f8f8f8")

        # Região de rolagem — precisa ser calculada depois que TODO o
        # conteúdo já foi montado
        p.update_idletasks()
        canvas.configure(scrollregion=canvas.bbox("all"))

        # bind() direto no canvas só dispara quando o mouse está sobre a
        # área vazia dele — como a tela é preenchida por labels/treeviews,
        # isso quase nunca acontecia na prática. O jeito certo é ligar o
        # scroll globalmente (bind_all) só enquanto o mouse estiver sobre
        # a área do canvas (Enter/Leave), cobrindo o mouse em cima de
        # qualquer widget filho também.
        def _scroll(e):
            canvas.yview_scroll(int(-1*(e.delta/120)), "units")
        def _ligar_scroll(e):
            canvas.bind_all("<MouseWheel>", _scroll)
        def _desligar_scroll(e):
            canvas.unbind_all("<MouseWheel>")
        canvas.bind("<Enter>", _ligar_scroll)
        canvas.bind("<Leave>", _desligar_scroll)

    def _build_bolao_sel(self):
        """Conteúdo do modo "🎯 Bolão Selecionado" da coluna direita de
        Início — resumo, depois detalhe de UM bolão por vez. O seletor
        (antes um cabeçalho de cartões aqui dentro) agora mora na coluna
        esquerda fixa (_build_inicio_lista), sempre visível — ver
        _mostrar_inicio_modo."""
        p = self.tab_bolao
        p.configure(bg="#1a2a3a")

        canvas = tk.Canvas(p, bg="#1a2a3a", highlightthickness=0)
        sb = ttk.Scrollbar(p, orient="vertical", command=canvas.yview)
        canvas.configure(yscrollcommand=sb.set)
        sb.pack(side="right", fill="y")
        canvas.pack(side="left", fill="both", expand=True)
        p = tk.Frame(canvas, bg="#1a2a3a")
        canvas_window = canvas.create_window((0, 0), window=p, anchor="nw")
        canvas.bind("<Configure>", lambda e: canvas.itemconfig(canvas_window, width=e.width))
        # Recalcula a área de rolagem sempre que "p" mudar de tamanho (ver
        # comentário equivalente em _build_dashboard).
        p.bind("<Configure>", lambda e: canvas.configure(scrollregion=canvas.bbox("all")))

        hdr3 = tk.Frame(p, bg="#1a2a3a", pady=10)
        hdr3.pack(fill="x", padx=20)
        self._dash_bolao_lbl = tk.Label(hdr3, text="",
                 bg="#1a2a3a", fg="white", font=("Arial",13,"bold"))
        self._dash_bolao_lbl.pack(side="left")
        btn(hdr3, "🔄", CORES["btn_azul"], self._recarregar_visao_geral, width=4).pack(side="right")
        # Encerrar/Reativar saíram de aqui (Rodada 97) — viviam soltos em
        # 2 cabeçalhos diferentes (este e a Visão Geral), sempre os dois
        # visíveis juntos sem refletir o estado real do bolão. Agora é
        # uma ação só, num único lugar: "⚙ Gerenciar Bolões" (botão fixo
        # no topo, em qualquer tela) — ver _gerenciar_boloes.

        # ── Resumo — 6 cards compactos deste bolão ────────────────
        kpi_row = tk.Frame(p, bg="#1a2a3a")
        kpi_row.pack(fill="x", padx=20, pady=(6,6))
        kpi_defs2 = [
            ("dash_participantes", "Cotas Ocupadas", "#2196F3"),
            ("dash_quitados",      "Quitados",       "#1D9E75"),
            ("dash_pendentes",     "Pendentes",      "#e67e22"),
            ("dash_arrecadado",    "Arrecadado",     "#8e44ad"),
            ("dash_pendente_val",  "A Receber",      "#e74c3c"),
            ("dash_depositos",     "Depositado",     "#16a085"),
        ]
        self._dash_kpis = {}
        for attr, titulo, cor in kpi_defs2:
            card = tk.Frame(kpi_row, bg=cor, padx=12, pady=8, relief="flat")
            card.pack(side="left", fill="both", expand=True, padx=3)
            tk.Label(card, text=titulo, bg=cor, fg="white",
                     font=("Arial",7,"bold")).pack(anchor="w")
            lbl_v = tk.Label(card, text="—", bg=cor, fg="white",
                             font=("Arial",15,"bold"))
            lbl_v.pack(anchor="w", pady=(2,0))
            # "Cotas Ocupadas" ganha uma segunda linha com as VAGAS que
            # sobram — antes só dava pra saber isso fazendo a conta de
            # cabeça a partir da fração (12/20); pedido explícito do
            # usuário pra deixar isso visível de cara, já que representa
            # quanto ainda dá pra vender do bolão.
            if attr == "dash_participantes":
                lbl_vagas = tk.Label(card, text="", bg=cor, fg="#eaffea",
                                      font=("Arial",8,"bold"))
                lbl_vagas.pack(anchor="w")
                self._dash_kpi_vagas_lbl = lbl_vagas
            self._dash_kpis[attr] = lbl_v

        # ── Barra de progresso ───────────────────────────────────
        prog_fr = tk.Frame(p, bg="#1e3348", padx=16, pady=8)
        prog_fr.pack(fill="x", padx=20, pady=(0,6))
        top_pr = tk.Frame(prog_fr, bg="#1e3348"); top_pr.pack(fill="x")
        tk.Label(top_pr, text="Progresso de Arrecadação",
                 bg="#1e3348", fg="white", font=("Arial",9,"bold")).pack(side="left")
        self._dash_pct_lbl = tk.Label(top_pr, text="",
                 bg="#1e3348", fg="#aad4f5", font=("Arial",9,"bold"))
        self._dash_pct_lbl.pack(side="right")
        self._dash_prog = ttk.Progressbar(prog_fr, mode="determinate", maximum=100)
        self._dash_prog.pack(fill="x", pady=(4,0))

        # ── Detalhe: 3 colunas ────────────────────────────────────
        main = tk.Frame(p, bg="#1a2a3a")
        main.pack(fill="both", expand=True, padx=20, pady=(0,6))
        main.columnconfigure(0, weight=2)
        main.columnconfigure(1, weight=2)
        main.columnconfigure(2, weight=1)
        main.rowconfigure(0, weight=1)

        # ── Coluna esquerda: situação dos participantes ──────────
        # Fundida com a antiga seção "Pendências deste Bolão" (que ficava
        # abaixo, ocupando a largura toda) — as duas mostravam a mesma
        # informação por participante (pago/saldo/status) em duas tabelas
        # e duas consultas separadas; a única coisa que só existia em
        # "Pendências" era a coluna Cotas e o resumo de rodapé, agora
        # incorporados aqui. Bônus: corrigiu um bug real — o status desta
        # tabela não multiplicava a parcela por n_cotas (feito só do lado
        # de "Pendências"), então um participante com 2+ cotas podia
        # aparecer "EM DIA" cedo demais.
        sec_sit = tk.LabelFrame(main, text="  Situação dos Participantes  ",
                                bg="#243447", fg="white",
                                font=("Arial",9,"bold"), bd=1, padx=6, pady=6)
        sec_sit.grid(row=0, column=0, sticky="nsew", padx=(0,4))
        sec_sit.rowconfigure(0, weight=0); sec_sit.rowconfigure(1, weight=1)
        sec_sit.rowconfigure(2, weight=0); sec_sit.rowconfigure(3, weight=0)
        sec_sit.columnconfigure(0, weight=1)

        # Busca por nome — faltava em toda árvore do sistema (achado da
        # revisão multiagente: inviável rolar manualmente uma lista de
        # 50+ participantes procurando um nome).
        busca_fr = tk.Frame(sec_sit, bg="#243447")
        busca_fr.grid(row=0, column=0, sticky="ew", pady=(0,4))
        tk.Label(busca_fr, text="🔍", bg="#243447", fg="#8899aa",
                 font=("Arial",9)).pack(side="left")
        self._dash_sit_busca_var = tk.StringVar()
        busca_entry = entry(busca_fr, width=1, textvariable=self._dash_sit_busca_var)
        busca_entry.pack(side="left", fill="x", expand=True, padx=(4,0))
        self._dash_sit_busca_var.trace_add(
            "write", lambda *a: self._filtrar_situacao_participantes())

        cols_s = {"Nome":170, "Cotas":50, "Pago":95, "Saldo":95, "Status":85}
        fr_s, self._dash_tree_sit = make_tree(sec_sit, cols_s, height=12)
        fr_s.grid(row=1, column=0, sticky="nsew")
        self._dash_tree_sit.tag_configure("quitado",  background="#d5f5e3")
        self._dash_tree_sit.tag_configure("emdia",    background="#d9edf7")
        self._dash_tree_sit.tag_configure("pendente", background="#fde8d8")
        # Duplo clique registra pagamento direto — mesmo popup rápido já
        # usado antes só em "Pendências deste Bolão" (_abrir_popup_
        # registrar_pagamento). Funciona pra qualquer status (pendente ou
        # já quitado, pra permitir adiantar um pagamento extra).
        self._dash_tree_sit.bind("<Double-1>", self._dash_sit_dblclick)
        tk.Label(sec_sit, text="💡 Duplo clique num participante para registrar pagamento",
                 bg="#243447", fg="#667788", font=("Arial",7)
                 ).grid(row=2, column=0, sticky="w", pady=(3,0))
        self._dash_sit_rodape_lbl = tk.Label(sec_sit, text="",
                 bg="#243447", fg="#8899aa", font=("Arial",7))
        self._dash_sit_rodape_lbl.grid(row=3, column=0, sticky="w", pady=(1,0))

        # ── Coluna central: últimos pagamentos ───────────────────
        sec_ult = tk.LabelFrame(main, text="  Últimos Pagamentos Recebidos  ",
                                bg="#243447", fg="white",
                                font=("Arial",9,"bold"), bd=1, padx=6, pady=6)
        sec_ult.grid(row=0, column=1, sticky="nsew", padx=4)
        sec_ult.rowconfigure(0, weight=1); sec_ult.columnconfigure(0, weight=1)
        cols_u = {"Participante":190, "Data":100, "Valor":100}
        fr_u, self._dash_tree_ult = make_tree(sec_ult, cols_u, height=10)
        fr_u.grid(row=0, column=0, sticky="nsew")
        self._dash_tree_ult.tag_configure("linha", background="#f8f8f8")

        # ── Coluna direita: resumo financeiro + premiações ───────
        col3 = tk.Frame(main, bg="#1a2a3a")
        col3.grid(row=0, column=2, sticky="nsew", padx=(4,0))
        col3.columnconfigure(0, weight=1)
        col3.rowconfigure(0, weight=1)
        col3.rowconfigure(1, weight=1)
        col3.rowconfigure(2, weight=1)

        # Bloco financeiro
        sec_fin = tk.LabelFrame(col3, text="  Financeiro  ",
                                bg="#243447", fg="white",
                                font=("Arial",9,"bold"), bd=1, padx=10, pady=8)
        sec_fin.grid(row=0, column=0, sticky="nsew", pady=(0,4))

        # Só os 2 números que NÃO aparecem no resumo acima (Arrecadado,
        # Depositado e A Receber já estão lá — repetir aqui era a mesma
        # informação duas vezes, em dois estilos visuais diferentes).
        self._dash_fin_labels = {}
        fin_items = [
            ("fin_esp",  "Total Esperado", "#aad4f5"),
            ("fin_pct",  "% Arrecadado",   "#aad4f5"),
        ]
        for attr, lbl_txt, cor in fin_items:
            row_f = tk.Frame(sec_fin, bg="#243447"); row_f.pack(fill="x", pady=2)
            tk.Label(row_f, text=lbl_txt, bg="#243447", fg="#8899aa",
                     font=("Arial",8)).pack(side="left")
            lv = tk.Label(row_f, text="—", bg="#243447", fg=cor,
                          font=("Arial",9,"bold"))
            lv.pack(side="right")
            self._dash_fin_labels[attr] = lv

        # Bloco Situação do Fundo
        sec_fundo = tk.LabelFrame(col3, text="  🏦 Situação do Fundo  ",
                                  bg="#243447", fg="white",
                                  font=("Arial",9,"bold"), bd=1, padx=10, pady=8)
        sec_fundo.grid(row=1, column=0, sticky="nsew", pady=4)

        self._dash_fundo_labels = {}
        fundo_items = [
            ("fundo_dep",   "Total Depositado",  "#afffca"),
            ("fundo_saques","Saques a Repor",    "#ffaaaa"),
            ("fundo_saldo", "Saldo na Conta",    "#ffd700"),
            ("fundo_pend",  "Pendente Depósito", "#ffcc88"),
        ]
        for attr, lbl_txt, cor in fundo_items:
            row_f = tk.Frame(sec_fundo, bg="#243447"); row_f.pack(fill="x", pady=2)
            tk.Label(row_f, text=lbl_txt, bg="#243447", fg="#8899aa",
                     font=("Arial",8)).pack(side="left")
            lv = tk.Label(row_f, text="—", bg="#243447", fg=cor,
                          font=("Arial",9,"bold"))
            lv.pack(side="right")
            self._dash_fundo_labels[attr] = lv

        # Bloco Informações do Bolão
        sec_info = tk.LabelFrame(col3, text="  📋 Informações do Bolão  ",
                                  bg="#243447", fg="white",
                                  font=("Arial",9,"bold"), bd=1, padx=10, pady=8)
        sec_info.grid(row=2, column=0, sticky="nsew", pady=(4,0))

        self._dash_info_labels = {}
        info_items = [
            ("info_lot",   "Loteria",           "#aad4f5"),
            ("info_inicio","Início",            "#aad4f5"),
            ("info_parc",  "Valor da Parcela",  "#afffca"),
            ("info_nparc", "Total de Parcelas", "#aad4f5"),
            ("info_atual", "Parcela Atual",     "#ffd700"),
            ("info_cotas", "Cotas",             "#aad4f5"),
        ]
        for attr, lbl_txt, cor in info_items:
            row_i = tk.Frame(sec_info, bg="#243447"); row_i.pack(fill="x", pady=2)
            tk.Label(row_i, text=lbl_txt, bg="#243447", fg="#8899aa",
                     font=("Arial",8)).pack(side="left")
            lv = tk.Label(row_i, text="—", bg="#243447", fg=cor,
                          font=("Arial",9,"bold"))
            lv.pack(side="right")
            self._dash_info_labels[attr] = lv

        # ── Rodapé ───────────────────────────────────────────────
        rod = tk.Frame(p, bg="#151f2b", pady=5)
        rod.pack(fill="x", padx=20, pady=(0,8))
        self._dash_footer = tk.Label(rod, text="",
                 bg="#151f2b", fg="#445566", font=("Arial",8))
        self._dash_footer.pack(anchor="w", padx=8)

        # Região de rolagem — precisa ser calculada depois que TODO o
        # conteúdo já foi montado
        p.update_idletasks()
        canvas.configure(scrollregion=canvas.bbox("all"))

        # bind() direto no canvas só dispara quando o mouse está sobre a
        # área vazia dele — como a tela é preenchida por labels/treeviews,
        # isso quase nunca acontecia na prática. O jeito certo é ligar o
        # scroll globalmente (bind_all) só enquanto o mouse estiver sobre
        # a área do canvas (Enter/Leave), cobrindo o mouse em cima de
        # qualquer widget filho também.
        def _scroll(e):
            canvas.yview_scroll(int(-1*(e.delta/120)), "units")
        def _ligar_scroll(e):
            canvas.bind_all("<MouseWheel>", _scroll)
        def _desligar_scroll(e):
            canvas.unbind_all("<MouseWheel>")
        canvas.bind("<Enter>", _ligar_scroll)
        canvas.bind("<Leave>", _desligar_scroll)

        self._atualizar_cartoes_bolao()

    def _recarregar_visao_geral(self):
        """Botão de atualizar manual — recarrega os dois blocos da tela."""
        self._adm_load()
        self._dash_load()

    def _atualizar_cartoes_bolao(self):
        """Redesenha a lista de seleção de bolão na coluna esquerda fixa
        de Início (antes era uma grade de cartões dentro da aba "Bolão
        Selecionado" — agora é uma lista vertical, sempre visível, e o
        item "Visão Geral" acima dela também é realçado/apagado daqui,
        conforme o modo atual). Cada item mostra um badge de status
        (✅ em dia / ⚠ N atrasado(s)) calculado por _adm_load."""
        frame = self._sel_bolao_frame
        for w in frame.winfo_children():
            w.destroy()
        rows_b = self.db.fetchall("SELECT * FROM boloes WHERE encerrado=0 ORDER BY nome")
        bid_atual = self.bid.get()
        modo_atual = getattr(self, "_inicio_modo_atual", "geral")
        contagem = getattr(self, "_atrasados_count_por_bolao", {})

        # Realça "Visão Geral" só quando é o modo ativo — apaga quando um
        # bolão específico está selecionado, pra não parecer que os dois
        # estão "ativos" ao mesmo tempo.
        try:
            geral_ativo = (modo_atual == "geral")
            cor_geral = "#4f46e5" if geral_ativo else "#243447"
            fg_geral  = "white" if geral_ativo else "#aad4f5"
            self._inicio_item_geral.configure(bg=cor_geral)
            for child in self._inicio_item_geral.winfo_children():
                child.configure(bg=cor_geral, fg=fg_geral)
        except Exception:
            pass

        for b in rows_b:
            bd = dict(b)
            selecionado = (modo_atual == "bolao") and (bd["id"] == bid_atual)
            cor_bg = "#4f46e5" if selecionado else "#243447"
            cor_fg = "white" if selecionado else "#aad4f5"

            n_atr_bolao = contagem.get(bd["nome"])
            if n_atr_bolao is None:
                badge_txt, badge_fg = "", cor_fg
            elif n_atr_bolao == 0:
                badge_txt = "✅ em dia"
                badge_fg  = "#c8ffe0" if selecionado else "#7ee2a8"
            else:
                badge_txt = f"⚠ {n_atr_bolao} atrasado(s)"
                badge_fg  = "#ffe0c0" if selecionado else "#ffb066"

            card = tk.Frame(frame, bg=cor_bg, padx=14, pady=8, cursor="hand2")
            card.pack(fill="x")
            lbl_nome = tk.Label(card, text=bd["nome"], bg=cor_bg, fg=cor_fg,
                                 font=("Arial",9,"bold"), anchor="w",
                                 wraplength=180, justify="left")
            lbl_nome.pack(fill="x")
            lbl_badge = tk.Label(card, text=badge_txt, bg=cor_bg, fg=badge_fg,
                                  font=("Arial",7,"bold"), anchor="w")
            lbl_badge.pack(fill="x")
            tk.Frame(frame, bg="#0d1b2a", height=1).pack(fill="x")
            for w2 in (card, lbl_nome, lbl_badge):
                w2.bind("<Button-1>", lambda e, i=bd["id"]: self._selecionar_bolao_via_cartao(i))
        if not rows_b:
            tk.Label(frame, text="Nenhum bolão ativo.\nCadastre em '+ Novo Bolão'.",
                     bg="#1a2a3a", fg="#8899aa", font=("Arial",8,"italic"),
                     justify="left", wraplength=180).pack(fill="x", padx=10, pady=10)

    def _selecionar_bolao_via_cartao(self, bid):
        self._selecionar_bolao_por_id(bid)  # já faz _refresh_all()
        self._mostrar_inicio_modo("bolao")

    def _abrir_ganhos_por_loteria(self):
        """Janela com o resumo de ganhos por loteria (taxa_adm) — tirado
        da tela principal a pedido do usuário: informação de consulta
        ocasional, não precisa competir por espaço todo dia."""
        win = tk.Toplevel(self.root)
        win.title("Ganhos por Loteria")
        win.geometry("420x360")
        win.configure(bg=CORES["bg_section"])
        win.grab_set(); win.lift(); win.focus_force()

        tk.Label(win, text="📊 GANHOS POR LOTERIA", bg=CORES["bg_section"],
                 fg=CORES["fg_title"], font=("Arial",12,"bold")).pack(pady=(14,8))

        fr = tk.Frame(win, bg=CORES["bg_section"], padx=16); fr.pack(fill="both", expand=True)
        cols = {"Loteria":140,"Lançamentos":90,"Total Ganho":120}
        fr_t, tree = make_tree(fr, cols, height=10)
        fr_t.pack(fill="both", expand=True)
        tree.tag_configure("pos", background="#d5f5e3")

        from collections import defaultdict
        todos = self.db.fetchall("SELECT * FROM taxa_adm WHERE tipo='GANHO'")
        por_lot = defaultdict(lambda: {"g": 0.0, "n": 0})
        for r in todos:
            lot = r["loteria"] or "Mega-Sena"
            por_lot[lot]["g"] += r["valor_ganho"]
            por_lot[lot]["n"] += 1
        for lot in sorted(por_lot.keys()):
            d = por_lot[lot]
            tree.insert("","end", tags=("pos",), values=(lot, d["n"], fmt_brl(d["g"])))
        if not por_lot:
            tk.Label(win, text="Nenhum ganho registrado ainda.", bg=CORES["bg_section"],
                     fg="#888", font=("Arial",9,"italic")).pack(pady=8)

        btn(win, "Fechar", CORES["btn_cinza"], win.destroy, width=12).pack(pady=12)

    def _mostrar_premiacao_ano_detalhe(self):
        """Detalhe por loteria do card "🏆 PREMIAÇÃO ANO" do Dashboard —
        o card só tem espaço pro total, isso mostra a quebra por loteria
        (tabela premiacoes, o que o bolão ganhou jogando, filtrado pro
        ano corrente)."""
        ano_atual = str(datetime.now().year)
        rows = self.db.fetchall("SELECT * FROM premiacoes")
        rows_ano = [r for r in rows if (r["data_sorteio"] or "").strip()[-4:] == ano_atual]

        win = tk.Toplevel(self.root)
        win.title(f"Premiação {ano_atual} por Loteria")
        win.geometry("420x360")
        win.configure(bg=CORES["bg_section"])
        win.grab_set(); win.lift(); win.focus_force()

        tk.Label(win, text=f"🏆 PREMIAÇÃO {ano_atual} POR LOTERIA", bg=CORES["bg_section"],
                 fg=CORES["fg_title"], font=("Arial",12,"bold")).pack(pady=(14,8))

        fr = tk.Frame(win, bg=CORES["bg_section"], padx=16); fr.pack(fill="both", expand=True)
        cols = {"Loteria":140,"Prêmios":90,"Total Ganho":120}
        fr_t, tree = make_tree(fr, cols, height=10)
        fr_t.pack(fill="both", expand=True)
        tree.tag_configure("pos", background="#d5f5e3")

        from collections import defaultdict
        por_lot = defaultdict(lambda: {"g": 0.0, "n": 0})
        for r in rows_ano:
            lot = r["loteria"] or "Mega-Sena"
            por_lot[lot]["g"] += r["valor_premio"]
            por_lot[lot]["n"] += 1
        for lot in sorted(por_lot.keys()):
            d = por_lot[lot]
            tree.insert("","end", tags=("pos",), values=(lot, d["n"], fmt_brl(d["g"])))
        if not por_lot:
            tk.Label(win, text=f"Nenhuma premiação registrada em {ano_atual} ainda.",
                     bg=CORES["bg_section"], fg="#888", font=("Arial",9,"italic")).pack(pady=8)

        btn(win, "Fechar", CORES["btn_cinza"], win.destroy, width=12).pack(pady=12)

    def _abrir_registrar_lancamento(self):
        """Janela pra registrar um GANHO/SAQUE do organizador — tirada da
        tela principal (ação, não informação) a pedido do usuário."""
        win = tk.Toplevel(self.root)
        win.title("Registrar Lançamento")
        win.geometry("440x600")
        win.configure(bg=CORES["bg_section"])
        win.grab_set(); win.lift(); win.focus_force()

        tk.Label(win, text="➕ REGISTRAR LANÇAMENTO", bg=CORES["bg_section"],
                 fg=CORES["fg_title"], font=("Arial",12,"bold")).pack(pady=(14,8))

        fr = tk.Frame(win, bg=CORES["bg_section"], padx=20); fr.pack(fill="both", expand=True)
        def lbl_f(text):
            tk.Label(fr, text=text, bg=CORES["bg_section"], fg=CORES["fg_label"],
                     font=("Arial",9,"bold"), anchor="w").pack(fill="x", pady=(8,0))

        lbl_f("Tipo:")
        self.adm_tipo = ttk.Combobox(fr,
            values=["GANHO (taxa organizacao)","SAQUE (retirada)"],
            state="readonly", font=("Arial",9))
        self.adm_tipo.set("GANHO (taxa organizacao)"); self.adm_tipo.pack(fill="x")

        self._adm_bolao_frame = tk.Frame(fr, bg=CORES["bg_section"])
        self._adm_bolao_frame.pack(fill="x")
        tk.Label(self._adm_bolao_frame, text="Bolão:", bg=CORES["bg_section"],
                 fg=CORES["fg_label"], font=("Arial",9,"bold"), anchor="w").pack(fill="x", pady=(8,0))
        self.adm_cb_bolao = ttk.Combobox(self._adm_bolao_frame, state="readonly", font=("Arial",9))
        self.adm_cb_bolao.pack(fill="x")
        rows_b = self.db.fetchall("SELECT * FROM boloes WHERE encerrado=0 ORDER BY id")
        items_b = [f"{dict(b)['nome']} (ID: {dict(b)['id']})" for b in rows_b]
        items_b.append("-- Outros (bolão independente) --")
        self.adm_cb_bolao["values"] = items_b
        bid_atual = self.bid.get()
        selecionado = False
        for item in items_b:
            m = re.search(r"\(ID: (\d+)\)", item)
            if m and int(m.group(1)) == bid_atual:
                self.adm_cb_bolao.set(item); selecionado = True; break
        if not selecionado and items_b:
            self.adm_cb_bolao.set(items_b[0])

        self._adm_lot_frame = tk.Frame(fr, bg=CORES["bg_section"])
        self._adm_lot_frame.pack(fill="x")
        tk.Label(self._adm_lot_frame, text="Loteria:", bg=CORES["bg_section"],
                 fg=CORES["fg_label"], font=("Arial",9,"bold"), anchor="w").pack(fill="x", pady=(8,0))
        self.adm_lot = ttk.Combobox(self._adm_lot_frame, values=LOTERIAS, state="readonly", font=("Arial",9))
        self.adm_lot.set("Mega-Sena"); self.adm_lot.pack(fill="x")
        tk.Label(self._adm_lot_frame, text="Concurso:", bg=CORES["bg_section"],
                 fg=CORES["fg_label"], font=("Arial",9,"bold"), anchor="w").pack(fill="x", pady=(8,0))
        self.adm_conc = entry(self._adm_lot_frame, width=40); self.adm_conc.pack(fill="x")

        lbl_f("Valor (R$):")
        self.adm_val = entry(fr, width=40); self.adm_val.pack(fill="x")
        lbl_f("Data:")
        self.adm_dt = entry(fr, width=40)
        self.adm_dt.insert(0, date.today().strftime("%d/%m/%Y")); self.adm_dt.pack(fill="x")
        lbl_f("Descrição:")
        self.adm_desc = entry(fr, width=40); self.adm_desc.pack(fill="x")

        def _on_tipo_change(e=None):
            if "SAQUE" in self.adm_tipo.get():
                self._adm_bolao_frame.pack_forget(); self._adm_lot_frame.pack_forget()
            else:
                self._adm_bolao_frame.pack(fill="x", after=self.adm_tipo)
                self._adm_lot_frame.pack(fill="x", after=self._adm_bolao_frame)
        self.adm_tipo.bind("<<ComboboxSelected>>", _on_tipo_change)

        btn(win, "💾 SALVAR", CORES["btn_verde"], self._adm_registrar, width=20).pack(pady=14)

    def _dash_load(self):
        bid = self.bid.get()
        self._dash_hora_lbl.configure(
            text=f"Atualizado: {datetime.now().strftime('%d/%m/%Y %H:%M')}")
        try: self._atualizar_cartoes_bolao()
        except Exception: pass

        if not bid:
            self._dash_bolao_lbl.configure(text="Nenhum bolão selecionado")
            try:
                self._dash_sit_dados_full = []
                self._filtrar_situacao_participantes()
                self._dash_sit_rodape_lbl.configure(text="")
            except Exception: pass
            return

        b = self.db.fetchone("SELECT * FROM boloes WHERE id=?", (bid,))
        if not b: return
        bd = dict(b)
        self._dash_bolao_lbl.configure(
            text=f"🎯  {bd['nome']}  —  {bd.get('loteria','Mega-Sena')}")

        partic   = self.db.fetchall(
            "SELECT * FROM participantes WHERE bolao_id=? AND ativo=1 ORDER BY nome", (bid,))
        adm_paga = bd.get("adm_paga", 0)
        adm_nome_lower = bd.get("adm_nome","").strip().lower()
        adm_nome_real  = bd.get("adm_nome","").strip()
        adm_ja_listado = False
        _,parc_esp_d,parc_d = self._calc_parcela_atual(bd)
        vt = float(bd.get("valor_total") or 0)

        total_esp = total_pago = total_saldo = 0
        quitados = pendentes_n = 0
        dados_sit = []

        for pt in partic:
            pt_d = dict(pt)
            row  = self.db.fetchone(
                "SELECT SUM(valor) as t FROM pagamentos WHERE participante_id=? AND bolao_id=?",
                (pt_d["id"], bid))
            pago = row["t"] or 0
            ve   = pt_d["valor_esperado"] or 0
            # Cotas desta pessoa — precisa multiplicar a parcela abaixo,
            # senão quem tem 2+ cotas aparece "em dia" cedo demais.
            n_cotas = self._n_cotas_participante(ve, vt)

            # Detecta ADM por flag OU por nome
            eh_adm = bool(pt_d.get("is_adm")) or (
                adm_nome_lower and adm_nome_lower in pt_d["nome"].lower())
            if eh_adm:
                adm_ja_listado = True

            status_txt, tag, pago_f, saldo_f = self._status_part_adm(
                {"is_adm": eh_adm}, pago, ve,
                *_esp_parcela_status(self.db, bd, pt_d["id"], ve, parc_esp_d, parc_d, n_cotas), adm_paga)

            # ADM isento não entra em NENHUM total financeiro (nem esperado,
            # nem arrecadado, nem pendente) — ele não paga, então o
            # "esperado" real do bolão é só a soma de quem paga de verdade.
            # Antes "Total Esperado" vinha de um SUM(valor_esperado) cru que
            # somava até o ADM isento (o campo só é zerado automaticamente
            # se ele foi cadastrado DEPOIS do bolão já estar marcado como
            # isento; se o bolão virou isento depois, o valor antigo ficava
            # salvo e inflava o total).
            if not (eh_adm and not adm_paga):
                total_esp += ve
            total_pago  += (pago_f if pago_f is not None else 0)
            total_saldo += saldo_f
            if saldo_f <= 0: quitados    += 1
            else:            pendentes_n += 1
            if "QUITADO" in status_txt:   st_show = "✅ Quitado"
            elif "EM DIA" in status_txt:  st_show = "🟦 Em Dia"
            else:                         st_show = "⚠ Pendente"
            pago_show = pago_f if pago_f is not None else 0
            dados_sit.append((pt_d["nome"], n_cotas, pago_show, saldo_f, st_show, tag, pt_d["id"]))

        # ADM configurado mas não cadastrado como participante → adiciona
        # linha sintética só pra exibição (não entra em nenhum total).
        # id=None marca que essa linha não tem duplo-clique de pagamento
        # (não existe registro em "participantes" pra vincular).
        if adm_nome_real and not adm_ja_listado and not adm_paga:
            quitados += 1
            dados_sit.append((adm_nome_real, 1, 0, 0, "✅ Quitado", "quitado", None))

        # ── KPIs ────────────────────────────────────────────────
        # Cotas totais = soma das cotas individuais (quem tem 2 cotas conta 2)
        cotas_ocup, max_cotas = self._get_cotas_ocupadas(bid)
        self._dash_kpis["dash_participantes"].configure(
            text=f"{cotas_ocup}/{max_cotas}")
        try:
            vagas = max(0, max_cotas - cotas_ocup)
            if max_cotas <= 0:
                self._dash_kpi_vagas_lbl.configure(text="")
            elif vagas == 0:
                self._dash_kpi_vagas_lbl.configure(text="✅ Lotado", fg="#eaffea")
            else:
                # Fica mais chamativo quando sobram poucas vagas — sinal
                # útil pro organizador saber que precisa recrutar gente.
                cor_vagas = "#ffe4b3" if vagas <= max(1, round(max_cotas*0.2)) else "#eaffea"
                self._dash_kpi_vagas_lbl.configure(
                    text=f"{vagas} vaga{'s' if vagas != 1 else ''} livre{'s' if vagas != 1 else ''}",
                    fg=cor_vagas)
        except Exception:
            pass
        self._dash_kpis["dash_quitados"].configure(text=str(quitados))
        self._dash_kpis["dash_pendentes"].configure(text=str(pendentes_n))
        self._dash_kpis["dash_arrecadado"].configure(text=fmt_brl(total_pago))
        self._dash_kpis["dash_pendente_val"].configure(text=fmt_brl(total_saldo))

        tot_dep_row = self.db.fetchone(
            "SELECT SUM(valor) as t FROM pagamentos WHERE bolao_id=? AND depositado=1", (bid,))
        tot_dep = tot_dep_row["t"] or 0
        self._dash_kpis["dash_depositos"].configure(text=fmt_brl(tot_dep))

        # ── Barra progresso ──────────────────────────────────────
        pct = (total_pago / total_esp * 100) if total_esp > 0 else 0
        self._dash_prog["value"] = pct
        self._dash_pct_lbl.configure(
            text=f"{pct:.1f}%  —  {fmt_brl(total_pago)} de {fmt_brl(total_esp)}")

        # ── Situação participantes — guarda a lista completa (pra busca
        # por nome refiltrar sem precisar reconsultar o banco a cada
        # tecla) e desenha via _filtrar_situacao_participantes(), que
        # também é chamada direto pela busca.
        self._dash_sit_dados_full = sorted(dados_sit, key=lambda x: x[0])
        self._filtrar_situacao_participantes()

        # Resumo de rodapé — antes só existia na extinta "Pendências
        # deste Bolão" (contagem por "tag" de status, não pelo saldo
        # total usado nos KPIs acima — ver comentário na criação de
        # sec_sit sobre a diferença entre os dois critérios).
        n_pend_tag = sum(1 for d in dados_sit if d[5] == "pendente")
        n_ok_tag   = len(dados_sit) - n_pend_tag
        self._dash_sit_rodape_lbl.configure(text=(
            f"{n_pend_tag} pendente(s)  |  {n_ok_tag} em dia/quitado(s)  |  "
            f"Parcelas esperadas: {parc_esp_d}"))

        # ── Últimos 20 pagamentos ────────────────────────────────
        self._dash_tree_ult.delete(*self._dash_tree_ult.get_children())
        ults = self.db.fetchall("""
            SELECT pt.nome, pg.data_pagamento, pg.valor
            FROM pagamentos pg
            JOIN participantes pt ON pg.participante_id = pt.id
            WHERE pg.bolao_id = ?
            ORDER BY pg.id DESC LIMIT 20
        """, (bid,))
        for i, r in enumerate(ults):
            tag = "linha" if i % 2 == 0 else ""
            self._dash_tree_ult.insert("","end", tags=(tag,), values=(
                r["nome"], r["data_pagamento"] or "-", fmt_brl(r["valor"])))

        # ── Bloco financeiro ─────────────────────────────────────
        pend_dep = total_pago - tot_dep
        self._dash_fin_labels["fin_esp"].configure(text=fmt_brl(total_esp))
        self._dash_fin_labels["fin_pct"].configure(text=f"{pct:.1f}%")

        # ── Bloco Situação do Fundo ──────────────────────────────
        td_row = self.db.fetchone(
            "SELECT SUM(valor) as t FROM pagamentos WHERE bolao_id=? AND depositado=1", (bid,))
        tot_dep_fundo = td_row["t"] or 0
        tot_saques = _saques_em_aberto(self.db.fetchone, bid)
        saldo_conta = tot_dep_fundo - tot_saques
        pend_dep_val = total_pago - tot_dep_fundo

        self._dash_fundo_labels["fundo_dep"].configure(text=fmt_brl(tot_dep_fundo))
        self._dash_fundo_labels["fundo_saques"].configure(
            text=fmt_brl(tot_saques) if tot_saques > 0 else "—")
        self._dash_fundo_labels["fundo_saldo"].configure(
            text=fmt_brl(max(0, saldo_conta)))
        self._dash_fundo_labels["fundo_pend"].configure(
            text=fmt_brl(pend_dep_val) if pend_dep_val > 0 else "✅ Em dia")

        # ── Bloco Informações do Bolão ───────────────────────────
        try:
            di = datetime.strptime(bd.get("data_inicio",""), "%Y-%m-%d")
            inicio_fmt = di.strftime("%d/%m/%Y")
        except:
            inicio_fmt = bd.get("data_inicio","—") or "—"

        parc_val = bd.get("valor_parcela", 0) or 0
        tot_val  = bd.get("valor_total", 0) or 0
        n_parc_total = round(tot_val / parc_val) if parc_val > 0 else 0
        _, parc_atual_n, _ = self._calc_parcela_atual(bd)
        cotas_ocup_d, max_cotas_d = self._get_cotas_ocupadas(bid)

        self._dash_info_labels["info_lot"].configure(
            text=bd.get("loteria","Mega-Sena") or "—")
        self._dash_info_labels["info_inicio"].configure(text=inicio_fmt)
        self._dash_info_labels["info_parc"].configure(text=fmt_brl(parc_val))
        self._dash_info_labels["info_nparc"].configure(text=str(n_parc_total))
        self._dash_info_labels["info_atual"].configure(
            text=f"{parc_atual_n}/{n_parc_total}")
        self._dash_info_labels["info_cotas"].configure(
            text=f"{cotas_ocup_d}/{max_cotas_d}")

        # ── Rodapé ───────────────────────────────────────────────
        self._dash_footer.configure(text=(
            f"Bolão: {bd['nome']}  |  Loteria: {bd.get('loteria','—')}  |  "
            f"Valor da parcela: {fmt_brl(parc_val)}  |  "
            f"Cotas: {cotas_ocup_d}/{max_cotas_d}  |  "
            f"Atualizado: {datetime.now().strftime('%d/%m/%Y %H:%M')}"
        ))

    def _filtrar_situacao_participantes(self):
        """Redesenha 'Situação dos Participantes' a partir da lista já
        carregada (_dash_sit_dados_full), filtrando por nome — chamada
        tanto pelo carregamento normal (_dash_load) quanto a cada tecla
        digitada na busca, sem precisar reconsultar o banco."""
        termo = getattr(self, "_dash_sit_busca_var", None)
        termo = (_sem_acento(termo.get()) if termo else "")
        dados = getattr(self, "_dash_sit_dados_full", [])
        self._dash_tree_sit.delete(*self._dash_tree_sit.get_children())
        for nome, n_cotas, pago, saldo, status, tag, pid_row in dados:
            if termo and termo not in _sem_acento(nome):
                continue
            kwargs = {"iid": f"p{pid_row}"} if pid_row is not None else {}
            self._dash_tree_sit.insert("","end", tags=(tag,), values=(
                nome, f"{fmt_cotas(n_cotas)}x", fmt_brl(pago), fmt_brl(saldo), status), **kwargs)

    def _dash_sit_dblclick(self, event):
        """Duplo clique numa linha de 'Situação dos Participantes' — abre
        o popup rápido de registro de pagamento. Funciona pra qualquer
        status (pendente ou já quitado, permitindo adiantar um
        pagamento extra) — só não faz nada na linha sintética do ADM
        configurado mas não cadastrado (sem participante_id real)."""
        sel = self._dash_tree_sit.selection()
        if not sel: return
        iid = sel[0]
        if not iid.startswith("p"): return
        try: pid_row = int(iid[1:])
        except ValueError: return
        bid_ = self.bid.get()
        if not bid_: return
        vals = self._dash_tree_sit.item(iid, "values")
        nome_p = vals[0] if vals else ""
        saldo_str = str(vals[3]).replace("R$","").replace(".","").replace(",",".").strip() if vals else "0"
        try: saldo_v = float(saldo_str)
        except Exception: saldo_v = 0
        self._abrir_popup_registrar_pagamento(pid_row, bid_, valor_sugerido=saldo_v,
                                               nome_exibicao=nome_p)

    # ════════════════════════════════════════════════════════════
    #  RECIBO DE QUITAÇÃO (imagem PNG)
    # ════════════════════════════════════════════════════════════
    def _emitir_recibo(self):
        try:
            pid = getattr(self, "_pag_pid_atual", None)
            if not pid:
                messagebox.showwarning("Atencao","Selecione um participante!"); return
            bid = self.bid.get()
            pt  = dict(self.db.fetchone("SELECT * FROM participantes WHERE id=?", (pid,)) or {})
            pgs = self.db.fetchall(
                "SELECT * FROM pagamentos WHERE participante_id=? AND bolao_id=? ORDER BY id",
                (pid, bid))
            b     = dict(self.db.fetchone("SELECT * FROM boloes WHERE id=?", (bid,)) or {})
            pago  = sum(float(x["valor"] or 0) for x in pgs)
            ve    = float(pt["valor_esperado"] or 0)
            saldo = max(0, ve - pago)
            quitado = saldo <= 0
            bd = dict(b)
            import tempfile, webbrowser
    
            # Achado real do usuário: o recibo do participante mostrava se
            # cada pagamento já tinha sido DEPOSITADO — informação interna
            # de controle do organizador (fluxo próprio, aba Depósitos),
            # sem nenhuma utilidade pro participante que recebe o recibo.
            # Removida a coluna inteira (não só escondida) — Observação
            # ganhou o espaço que sobrou (truncamento de 40 → 60 caracteres).
            rows_pag = ""
            for i, pg in enumerate([dict(x) for x in pgs]):
                bg = "#f0fff8" if i%2==0 else "#ffffff"
                obs = pg.get("observacoes","") or ""
                rows_pag += f"""<tr style="background:{bg}">
                  <td class="tc">{i+1}</td>
                  <td>{pg["data_pagamento"] or "-"}</td>
                  <td style="color:#555">{pg["mes_referencia"] or "-"}</td>
                  <td class="money" style="color:#1D9E75">{fmt_brl(float(pg["valor"] or 0))}</td>
                  <td style="color:#777;font-size:11px">{obs[:60] if obs else "-"}</td>
                </tr>"""
    
            cor_st = "#1D9E75" if quitado else "#e74c3c"
            ic_st  = "✅ QUITADO" if quitado else "⚠️ EM ANDAMENTO"
            n_rec  = "REC-"+datetime.now().strftime("%Y")+f"-{pid:04d}"
            ini    = "".join(w[0].upper() for w in (pt["nome"] or "?").split()[:2])
            loteria = bd.get("loteria") or "—"
            concurso = bd.get("concurso") or bd.get("num_concurso") or "—"
    
            html = f"""<!DOCTYPE html><html><head><meta charset="UTF-8">
    <title>Recibo {n_rec}</title>
    <style>
    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800&display=swap');
    *{{margin:0;padding:0;box-sizing:border-box}}
    body{{font-family:'Inter',Arial,sans-serif;background:#0f2027;background:linear-gradient(135deg,#0f2027,#203a43,#2c5364);min-height:100vh;display:flex;align-items:flex-start;justify-content:center;padding:30px 16px}}
    .wrap{{width:100%;max-width:780px}}
    .card{{background:white;border-radius:20px;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.4)}}
    /* HEADER */
    .hdr{{background:linear-gradient(135deg,#1b5e20,#2e7d32,#388e3c);padding:0;position:relative;overflow:hidden}}
    .hdr-bg{{position:absolute;inset:0;opacity:.1;background:repeating-linear-gradient(45deg,transparent,transparent 20px,rgba(255,255,255,.3) 20px,rgba(255,255,255,.3) 21px)}}
    .hdr-inner{{position:relative;z-index:1;padding:28px 36px;display:flex;justify-content:space-between;align-items:center}}
    .hdr-left .badge{{background:rgba(255,255,255,.15);backdrop-filter:blur(4px);border:1px solid rgba(255,255,255,.25);color:#c8f7dc;font-size:10px;font-weight:700;letter-spacing:2px;text-transform:uppercase;padding:4px 12px;border-radius:20px;display:inline-block;margin-bottom:10px}}
    .hdr-left h1{{color:white;font-size:24px;font-weight:800;line-height:1.2}}
    .hdr-left .sub{{color:#a5d6a7;font-size:12px;margin-top:6px}}
    .hdr-right{{text-align:right}}
    .hdr-right .rec-num{{background:rgba(255,255,255,.15);backdrop-filter:blur(4px);border:1px solid rgba(255,255,255,.3);border-radius:12px;padding:12px 18px}}
    .hdr-right .rec-label{{color:#a5d6a7;font-size:9px;text-transform:uppercase;letter-spacing:1.5px}}
    .hdr-right .rec-val{{color:white;font-size:16px;font-weight:800;margin-top:2px}}
    /* PARTICIPANTE */
    .part{{background:linear-gradient(135deg,#f9fffe,#e8f5e9);padding:20px 36px;display:flex;align-items:center;gap:16px;border-bottom:2px solid #e8f5e9}}
    .avatar{{width:56px;height:56px;border-radius:50%;background:linear-gradient(135deg,#1b5e20,#43a047);color:white;font-size:18px;font-weight:800;display:flex;align-items:center;justify-content:center;flex-shrink:0;box-shadow:0 4px 14px rgba(27,94,32,.35)}}
    .part-info h2{{font-size:17px;font-weight:700;color:#1a1a1a}}
    .part-info .tags{{display:flex;gap:8px;margin-top:6px;flex-wrap:wrap}}
    .tag{{background:#e8f5e9;color:#2e7d32;font-size:11px;font-weight:600;padding:3px 10px;border-radius:20px;border:1px solid #c8e6c9}}
    .tag.blue{{background:#e3f2fd;color:#1565c0;border-color:#bbdefb}}
    /* KPIs */
    .kpis{{display:grid;grid-template-columns:repeat(3,1fr);gap:0;border-bottom:1px solid #f0f0f0}}
    .kpi{{padding:18px 24px;border-right:1px solid #f0f0f0;position:relative;overflow:hidden}}
    .kpi:last-child{{border-right:none}}
    .kpi::before{{content:'';position:absolute;bottom:-20px;right:-20px;width:80px;height:80px;border-radius:50%;opacity:.06}}
    .kpi.k1::before{{background:#1565c0}}
    .kpi.k2::before{{background:#1D9E75}}
    .kpi.k3::before{{background:#e74c3c}}
    .kpi label{{font-size:10px;color:#999;text-transform:uppercase;letter-spacing:1px;font-weight:600}}
    .kpi .kval{{font-size:20px;font-weight:800;margin-top:6px}}
    .kpi.k1 .kval{{color:#1565c0}}
    .kpi.k2 .kval{{color:#1D9E75}}
    .kpi.k3 .kval{{color:{"#1D9E75" if quitado else "#e74c3c"}}}
    /* STATUS */
    .status-bar{{margin:0 36px 20px;border-radius:12px;background:{"linear-gradient(135deg,#e8f5e9,#c8e6c9)" if quitado else "linear-gradient(135deg,#fde8d8,#ffccbc)"};border:2px solid {cor_st};padding:14px 20px;display:flex;justify-content:space-between;align-items:center}}
    .status-bar .st-txt{{font-size:18px;font-weight:800;color:{cor_st}}}
    .status-bar .st-date{{font-size:11px;color:#888}}
    /* TABELA */
    .sec{{padding:0 36px 24px}}
    .sec-title{{font-size:10px;color:#999;font-weight:700;text-transform:uppercase;letter-spacing:1.5px;padding:16px 0 10px}}
    table{{width:100%;border-collapse:collapse;font-size:13px}}
    thead tr{{background:linear-gradient(135deg,#1b5e20,#388e3c)}}
    thead th{{color:white;padding:10px 12px;text-align:left;font-size:11px;font-weight:600;letter-spacing:.5px}}
    tbody tr:hover{{background:#f0fff4!important}}
    td{{padding:9px 12px;border-bottom:1px solid #f5f5f5;vertical-align:middle}}
    .tc{{text-align:center;color:#999;font-weight:600}}
    .money{{font-weight:700}}
    /* FOOTER */
    .footer{{background:linear-gradient(135deg,#1b5e20,#2e7d32);padding:14px 36px;display:flex;justify-content:space-between;align-items:center}}
    .footer span{{color:#a5d6a7;font-size:11px}}
    .footer .brand{{color:white;font-weight:700;font-size:12px}}
    @media print{{
      body{{background:white;padding:0}}
      .card{{box-shadow:none;border-radius:0;max-width:100%}}
      .hdr,.hdr-bg,.status-bar,.kpi::before,thead tr,.footer{{-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}}
    }}
    </style></head><body>
    <div class="wrap"><div class="card">
      <div class="hdr">
        <div class="hdr-bg"></div>
        <div class="hdr-inner">
          <div class="hdr-left">
            <span class="badge">Recibo de Pagamento</span>
            <h1>Sistema de Gestão<br>de Bolões</h1>
            <p class="sub">📅 {datetime.now().strftime("%d/%m/%Y  às  %H:%M")}</p>
          </div>
          <div class="hdr-right">
            <div class="rec-num">
              <div class="rec-label">Número do Recibo</div>
              <div class="rec-val">{n_rec}</div>
            </div>
          </div>
        </div>
      </div>
      <div class="part">
        <div class="avatar">{ini}</div>
        <div class="part-info">
          <h2>{pt['nome']}</h2>
          <div class="tags">
            <span class="tag">🎯 {bd.get('nome','')}</span>
            <span class="tag blue">🎰 {loteria}</span>
            <span class="tag blue">🔢 Concurso {concurso}</span>
          </div>
        </div>
      </div>
      <div class="kpis">
        <div class="kpi k1"><label>Valor da Cota</label><div class="kval">{fmt_brl(ve)}</div></div>
        <div class="kpi k2"><label>Total Pago</label><div class="kval">{fmt_brl(pago)}</div></div>
        <div class="kpi k3"><label>Saldo Devedor</label><div class="kval">{fmt_brl(saldo)}</div></div>
      </div>
      <div style="height:16px"></div>
      <div class="status-bar">
        <span class="st-txt">{ic_st}</span>
        <span class="st-date">Emitido em {datetime.now().strftime("%d/%m/%Y")}</span>
      </div>
      <div class="sec">
        <div class="sec-title">Histórico de Pagamentos</div>
        <table>
          <thead><tr><th>#</th><th>Data</th><th>Mês Ref.</th><th>Valor</th><th>Observação</th></tr></thead>
          <tbody>{rows_pag}</tbody>
        </table>
      </div>
      <div class="footer">
        <span>Sistema de Gestão de Bolões v8.4</span>
        <span class="brand">✨ Desenvolvido por Elton Luis</span>
      </div>
    </div></div>
    
    </body></html>"""
    
            import os as _os2
            nome_sugerido = (pt.get("nome","recibo") or "recibo").replace(" ","_")
            path_html = filedialog.asksaveasfilename(
                defaultextension=".html",
                filetypes=[("HTML","*.html"),("Todos","*.*")],
                initialfile=nome_sugerido+"_"+datetime.now().strftime("%Y%m%d_%H%M")+".html")
            if not path_html: return
            with open(path_html,"w",encoding="utf-8") as _f2: _f2.write(html)
            webbrowser.open("file:///" + _os2.path.abspath(path_html).replace("\\", "/"))
    
        except Exception as _ex_rec:
            import traceback
            messagebox.showerror("Erro no Recibo",
                "Erro ao gerar recibo:\n\n" + str(_ex_rec) +
                "\n\n" + traceback.format_exc()[-400:])

    # ════════════════════════════════════════════════════════════
    #  ABA 4 — VISUALIZAR / EDITAR DADOS
    # ════════════════════════════════════════════════════════════
    #  ABA IMPORTAR EXTRATO NUBANK
    # ════════════════════════════════════════════════════════════

    # ════════════════════════════════════════════════════════════
    #  [_build_vis / _vis_limpar / _vis_sel — REMOVIDAS]
    #  Era a aba "🔍 Visualizar / Recibo" — fundida em "💳 Pagamentos"
    #  (_build_pag) na revisão multiagente: mesmo participante, mesmos
    #  dados (a aba de Registrar já tinha cards com tudo que "Dados do
    #  Participante" mostrava em texto), só faltava o histórico e o
    #  botão de recibo, agora dentro de _pag_info/_build_pag. Isso
    #  elimina de vez o StringVar _pag_part_sync, que só existia pra
    #  fingir que as duas abas eram uma coisa só.
    # ════════════════════════════════════════════════════════════

    # ════════════════════════════════════════════════════════════
    #  [_editar_part / _form_part / _remover_part — REMOVIDAS]
    #  Código morto confirmado na revisão multiagente: um segundo
    #  formulário de editar/remover participante, idêntico em campos ao
    #  de "Editar Participante" (_cad_edit_salvar), mas sem nenhum botão
    #  que o chamasse em lugar nenhum do sistema (grep confirmou zero
    #  chamadas). Editar/remover participante já é coberto pela aba
    #  "Participantes".
    # ════════════════════════════════════════════════════════════

    # ════════════════════════════════════════════════════════════
    #  [ANTIGA ABA 5 — EDITAR PAGAMENTOS — REMOVIDA]
    #  Era redundante com "📋 Histórico": busca por nome já cobria
    #  "selecionar participante", e duplo-clique já editava. Histórico
    #  ganhou um botão "🗑 Excluir Selecionado" (ver _hist_excluir) pra
    #  fechar a única diferença real que havia entre as duas abas.
    # ════════════════════════════════════════════════════════════

    # ════════════════════════════════════════════════════════════
    #  ABA 6 — CONTROLE DE DEPÓSITOS
    # ════════════════════════════════════════════════════════════
    def _build_dep(self):
        p = self.tab_dep

        # ── Resumo financeiro do fundo ───────────────────────────
        sr = section(p,"RESUMO DO FUNDO"); sr.pack(fill="x",padx=20,pady=(16,6))

        krow = tk.Frame(sr, bg=CORES["bg_section"]); krow.pack(fill="x", pady=(4,8))
        self._dep_cards = {}
        card_defs = [
            ("dep_recebido",  "💰 Total Recebido",       "#2196F3"),
            ("dep_depositado","✅ Total Depositado",      "#1D9E75"),
            ("dep_pendente",  "⏳ Pendente de Depósito", "#e67e22"),
            ("dep_sacado",    "💸 Saques a Repor",        "#e74c3c"),
            ("dep_saldo",     "🏦 Saldo Real na Conta",  "#8e44ad"),
        ]
        for attr, titulo, cor in card_defs:
            c = tk.Frame(krow, bg=cor, padx=12, pady=8)
            c.pack(side="left", fill="both", expand=True, padx=4)
            tk.Label(c, text=titulo, bg=cor, fg="white",
                     font=("Arial",8,"bold")).pack(anchor="w")
            lv = tk.Label(c, text="R$ 0,00", bg=cor, fg="white",
                          font=("Arial",13,"bold"))
            lv.pack(anchor="w", pady=(2,0))
            self._dep_cards[attr] = lv

        self._dep_bar = ttk.Progressbar(sr, mode="determinate", maximum=100)
        self._dep_bar.pack(fill="x", pady=(0,4))
        self._dep_bar_lbl = tk.Label(sr, text="", bg=CORES["bg_section"],
                                      font=("Arial",8), fg="#666")
        self._dep_bar_lbl.pack(anchor="e")

        # ── Botões de controle ───────────────────────────────────
        sc = section(p,"CONTROLE DE DEPÓSITOS"); sc.pack(fill="x",padx=20,pady=(0,4))
        row = tk.Frame(sc, bg=CORES["bg_section"]); row.pack(pady=4)
        btn(row,"🔄 Atualizar",CORES["btn_azul"],self._dep_refresh,width=14).pack(side="left",padx=4)
        btn(row,"✅ Depositar Selecionados",CORES["btn_verde"],self._dep_sel,width=22).pack(side="left",padx=4)
        btn(row,"💰 Depositar Todos Pendentes",CORES["btn_teal"],self._dep_todos,width=24).pack(side="left",padx=4)
        btn(row,"📋 Ver Histórico",CORES["btn_roxo"],self._dep_historico,width=16).pack(side="left",padx=4)

        # ── Tabela de pendentes — expande para ocupar todo o espaço disponível ──
        st = section(p,"PAGAMENTOS PENDENTES DE DEPÓSITO")
        st.pack(fill="both", expand=True, padx=20, pady=(0,4))
        cols = {"ID":70,"Participante":210,"Mês Ref.":100,"Data Pag.":130,"Valor (R$)":130}
        fr, self.dep_tree = make_tree(st, cols, height=18)
        fr.pack(fill="both", expand=True)
        self.dep_tree.configure(selectmode="extended")

        # ── Saques Emergenciais — compacto, colapsável, no rodapé ──
        # v8.7: achado real do usuário — ao expandir, o formulário ficava
        # cortado fora da janela: a tabela acima (expand=True, 18 linhas)
        # foi empacotada antes e o Tkinter corta o que vem por último.
        # Agora a seção é empacotada no RODAPÉ e ANTES da tabela
        # (before=st), então tem prioridade de espaço e a tabela encolhe.
        self._saq_expandido = tk.BooleanVar(value=False)
        self._saq_wrap = tk.Frame(p, bg=CORES["bg_section"])
        self._saq_wrap.pack(side="bottom", fill="x", padx=20, pady=(2,6), before=st)

        saq_hdr = tk.Frame(self._saq_wrap, bg="#2c3e50", pady=4)
        saq_hdr.pack(fill="x")

        self._saq_toggle_btn = tk.Button(
            saq_hdr, text="▶  💸 SAQUES EMERGENCIAIS  (clique para expandir)",
            bg="#2c3e50", fg="#aad4f5", font=("Arial",9,"bold"),
            relief="flat", cursor="hand2", anchor="w",
            command=self._saq_toggle)
        self._saq_toggle_btn.pack(fill="x", padx=8)

        # Frame colapsável — começa oculto
        self._saq_body = tk.Frame(self._saq_wrap, bg=CORES["bg_section"])
        # Não faz pack ainda — aparece só ao expandir

        # Formulário interno
        form_row = tk.Frame(self._saq_body, bg=CORES["bg_section"])
        form_row.pack(fill="x", padx=10, pady=6)

        tk.Label(form_row, text="Valor (R$):", bg=CORES["bg_section"],
                 font=("Arial",9,"bold"), fg=CORES["fg_label"]).pack(side="left", padx=(0,4))
        self._saq_val = entry(form_row, width=12); self._saq_val.pack(side="left", padx=(0,10))

        tk.Label(form_row, text="Data:", bg=CORES["bg_section"],
                 font=("Arial",9,"bold"), fg=CORES["fg_label"]).pack(side="left", padx=(0,4))
        self._saq_dt = entry(form_row, width=12)
        self._saq_dt.insert(0, date.today().strftime("%d/%m/%Y"))
        self._saq_dt.pack(side="left", padx=(0,10))

        tk.Label(form_row, text="Motivo:", bg=CORES["bg_section"],
                 font=("Arial",9,"bold"), fg=CORES["fg_label"]).pack(side="left", padx=(0,4))
        self._saq_motivo = entry(form_row, width=28); self._saq_motivo.pack(side="left", padx=(0,8))

        btn(form_row, "💸 Registrar Saque", CORES["btn_vermelho"],
            self._saq_registrar, width=18).pack(side="left", padx=4)

        # Tabela de saques — compacta, 4 linhas
        cols_s = {"ID":45,"Data":100,"Valor":110,"Motivo":230,"Reposto":80,"Data Reposição":120}
        fr_s, self.saq_tree = make_tree(self._saq_body, cols_s, height=4)
        fr_s.pack(fill="x", padx=10, pady=(4,0))
        self.saq_tree.tag_configure("reposto",  background="#d5f5e3")
        self.saq_tree.tag_configure("pendente", background="#fde8d8")

        bf_s = tk.Frame(self._saq_body, bg=CORES["bg_section"]); bf_s.pack(fill="x", padx=10, pady=4)
        btn(bf_s,"✅ Marcar Reposto", CORES["btn_verde"],
            self._saq_repor, width=18).pack(side="left", padx=4)
        btn(bf_s,"🗑 Excluir", CORES["btn_vermelho"],
            self._saq_excluir, width=12).pack(side="left", padx=4)

    def _saq_toggle(self):
        """Expande ou colapsa a seção de saques emergenciais."""
        if self._saq_expandido.get():
            self._saq_body.pack_forget()
            self._saq_expandido.set(False)
            self._saq_toggle_btn.configure(
                text="▶  💸 SAQUES EMERGENCIAIS  (clique para expandir)")
        else:
            self._saq_body.pack(fill="x", pady=(0,4))
            self._saq_expandido.set(True)
            self._saq_toggle_btn.configure(
                text="▼  💸 SAQUES EMERGENCIAIS  (clique para recolher)")

    def _dep_refresh(self):
        bid = self.bid.get()
        if not bid: return

        # Totais de pagamentos
        tr_row = self.db.fetchone("SELECT SUM(valor) as t FROM pagamentos WHERE bolao_id=?",(bid,))
        td_row = self.db.fetchone("SELECT SUM(valor) as t FROM pagamentos WHERE bolao_id=? AND depositado=1",(bid,))
        tr = tr_row["t"] or 0
        td = td_row["t"] or 0
        pend = tr - td
        pct  = (td/tr*100) if tr>0 else 0

        # Saques emergenciais
        total_sacado = _saques_em_aberto(self.db.fetchone, bid)
        saldo_real   = td - total_sacado

        # Atualiza cards
        self._dep_cards["dep_recebido"].configure(text=fmt_brl(tr))
        self._dep_cards["dep_depositado"].configure(text=fmt_brl(td))
        self._dep_cards["dep_pendente"].configure(text=fmt_brl(pend))
        self._dep_cards["dep_sacado"].configure(text=fmt_brl(total_sacado))
        self._dep_cards["dep_saldo"].configure(
            text=fmt_brl(saldo_real),
            fg="#ffe082" if saldo_real < td * 0.9 else "white")

        self._dep_bar["value"] = pct
        self._dep_bar_lbl.configure(
            text=f"{pct:.1f}% depositado  |  Pendente de depósito: {fmt_brl(pend)}")

        # Pendentes de depósito
        rows = self.db.fetchall("""
            SELECT pg.id,pt.nome,pg.mes_referencia,pg.data_pagamento,pg.valor
            FROM pagamentos pg JOIN participantes pt ON pg.participante_id=pt.id
            WHERE pg.bolao_id=? AND pg.depositado=0 ORDER BY pg.id
        """,(bid,))
        self.dep_tree.delete(*self.dep_tree.get_children())
        for r in rows:
            self.dep_tree.insert("","end",iid=str(r["id"]),values=(
                r["id"],r["nome"],r["mes_referencia"],r["data_pagamento"],fmt_brl(r["valor"])))

        # Saques emergenciais
        saques = self.db.fetchall(
            "SELECT * FROM saques_emergenciais WHERE bolao_id=? ORDER BY id DESC",(bid,))
        self.saq_tree.delete(*self.saq_tree.get_children())
        for s in saques:
            rep_txt  = "✅ Sim" if s["reposto"] else "⏳ Não"
            rep_data = s["data_reposicao"] or "-"
            tag = "reposto" if s["reposto"] else "pendente"
            self.saq_tree.insert("","end", iid=str(s["id"]), tags=(tag,), values=(
                s["id"], s["data_saque"], fmt_brl(s["valor"]),
                s["motivo"] or "-", rep_txt, rep_data))

    def _saq_registrar(self):
        bid = self.bid.get()
        if not bid: messagebox.showwarning("Atenção","Selecione um bolão!"); return
        v = to_float(self._saq_val.get())
        if v <= 0: messagebox.showwarning("Atenção","Informe o valor do saque!"); return
        motivo = self._saq_motivo.get().strip()
        if not motivo: messagebox.showwarning("Atenção","Informe o motivo do saque!"); return
        dt = self._saq_dt.get().strip() or date.today().strftime("%d/%m/%Y")

        # Verifica saldo disponível
        td_row = self.db.fetchone(
            "SELECT SUM(valor) as t FROM pagamentos WHERE bolao_id=? AND depositado=1",(bid,))
        saldo = (td_row["t"] or 0) - _saques_em_aberto(self.db.fetchone, bid)

        if v > saldo:
            messagebox.showwarning("Saldo Insuficiente",
                f"Saldo disponível na conta: {fmt_brl(saldo)}\n"
                f"Valor do saque: {fmt_brl(v)}\n\n"
                f"Não é possível sacar mais do que o saldo disponível.")
            return

        if not messagebox.askyesno("Confirmar Saque",
            f"⚠ REGISTRAR SAQUE EMERGENCIAL\n\n"
            f"Valor:  {fmt_brl(v)}\n"
            f"Data:   {dt}\n"
            f"Motivo: {motivo}\n\n"
            f"Saldo após o saque: {fmt_brl(saldo - v)}"):
            return

        self.db.execute(
            "INSERT INTO saques_emergenciais (bolao_id,valor,data_saque,motivo,reposto)"
            " VALUES (?,?,?,?,0)",
            (bid, v, dt, motivo))

        messagebox.showinfo("Saque Registrado",
            f"Saque de {fmt_brl(v)} registrado.\n"
            f"Saldo real na conta: {fmt_brl(saldo - v)}")
        self._saq_val.delete(0,"end")
        self._saq_motivo.delete(0,"end")
        self._saq_dt.delete(0,"end")
        self._saq_dt.insert(0, date.today().strftime("%d/%m/%Y"))
        self._dep_refresh()

    def _saq_repor(self):
        sel = self.saq_tree.selection()
        if not sel: messagebox.showwarning("Atenção","Selecione um saque!"); return
        sid = int(sel[0])
        s   = self.db.fetchone("SELECT * FROM saques_emergenciais WHERE id=?",(sid,))
        if s["reposto"]:
            messagebox.showinfo("Info","Este saque já foi marcado como reposto."); return
        if messagebox.askyesno("Confirmar Reposição",
            f"Marcar o saque de {fmt_brl(s['valor'])} ({s['data_saque']}) como REPOSTO?\n\n"
            f"Isso indica que o valor foi devolvido à conta do bolão."):
            self.db.execute(
                "UPDATE saques_emergenciais SET reposto=1, data_reposicao=? WHERE id=?",
                (date.today().strftime("%d/%m/%Y"), sid))
            messagebox.showinfo("Reposto","Saque marcado como reposto!")
            self._dep_refresh()

    def _saq_excluir(self):
        sel = self.saq_tree.selection()
        if not sel: messagebox.showwarning("Atenção","Selecione um saque!"); return
        sid = int(sel[0])
        s   = self.db.fetchone("SELECT * FROM saques_emergenciais WHERE id=?",(sid,))
        if messagebox.askyesno("Confirmar",
            f"Excluir registro do saque de {fmt_brl(s['valor'])} em {s['data_saque']}?"):
            self.db.execute("DELETE FROM saques_emergenciais WHERE id=?",(sid,))
            self._dep_refresh()

    def _dep_sel(self):
        sel=self.dep_tree.selection()
        if not sel: messagebox.showwarning("Atenção","Selecione pagamentos!"); return
        # Calcula valor total dos selecionados
        valor_total=0.0
        nomes_vals=[]
        for iid in sel:
            vals=self.dep_tree.item(iid,"values")
            # vals: (ID, Participante, MesRef, DataPag, Valor)
            v_str=vals[4]  # "R$ 1.234,56"
            v=float(v_str.replace("R$","").replace(".","").replace(",",".").strip())
            valor_total+=v
            nomes_vals.append(f"  • {vals[1]} — {vals[3]} — {v_str}")
        det="\n".join(nomes_vals[:10])+("\n  ..." if len(nomes_vals)>10 else "")
        if not messagebox.askyesno("Confirmar Depósito",
            f"Depositar {len(sel)} pagamento(s)?\n\n"
            f"VALOR TOTAL A DEPOSITAR: {fmt_brl(valor_total)}\n\n{det}"):
            return
        dd=date.today().strftime("%d/%m/%Y")
        for iid in sel:
            self.db.execute("UPDATE pagamentos SET depositado=1,data_deposito=? WHERE id=?",(dd,int(iid)))
        messagebox.showinfo("Sucesso",f"{len(sel)} pagamento(s) depositados!\nTotal: {fmt_brl(valor_total)}")
        self._dep_refresh()

    def _dep_todos(self):
        bid=self.bid.get()
        if not bid: return
        row=self.db.fetchone("SELECT SUM(valor) as t,COUNT(*) as n FROM pagamentos WHERE bolao_id=? AND depositado=0",(bid,))
        vt=row["t"] or 0; n=row["n"] or 0
        if n==0: messagebox.showinfo("Info","Não há pagamentos pendentes de depósito."); return
        if not messagebox.askyesno("Confirmar",
            f"Depositar TODOS os {n} pagamentos pendentes?\n\nVALOR TOTAL: {fmt_brl(vt)}"):
            return
        dd=date.today().strftime("%d/%m/%Y")
        self.db.execute("UPDATE pagamentos SET depositado=1,data_deposito=? WHERE bolao_id=? AND depositado=0",
                        (dd,bid))
        messagebox.showinfo("Sucesso",f"Todos depositados! Total: {fmt_brl(vt)}")
        self._dep_refresh()

    def _dep_historico(self):
        bid=self.bid.get()
        if not bid: return
        win=tk.Toplevel(self.root); win.title("Histórico de Depósitos")
        win.geometry("920x520"); win.configure(bg=CORES["bg_section"])
        tk.Label(win,text="HISTÓRICO COMPLETO DE DEPÓSITOS",bg=CORES["bg_section"],
                 fg=CORES["fg_title"],font=("Arial",12,"bold")).pack(pady=10)
        cols={"ID":60,"Participante":200,"Mês Ref.":100,"Data Pag.":130,
              "Valor":120,"Depositado":100,"Data Depósito":130}
        fr,tree=make_tree(win,cols,height=18); fr.pack(fill="both",expand=True,padx=10,pady=8)
        todos=self.db.fetchall("""
            SELECT pg.id,pt.nome,pg.mes_referencia,pg.data_pagamento,pg.valor,pg.depositado,pg.data_deposito
            FROM pagamentos pg JOIN participantes pt ON pg.participante_id=pt.id
            WHERE pg.bolao_id=? ORDER BY pg.id
        """,(bid,))
        for r in todos:
            dep="✅ Sim" if r["depositado"] else "❌ Não"
            tree.insert("","end",values=(r["id"],r["nome"],r["mes_referencia"],
                r["data_pagamento"],fmt_brl(r["valor"]),dep,r["data_deposito"] or "-"))

    # ════════════════════════════════════════════════════════════
    #  GESTÃO — CONTAINER UNIFICADO (Premiações + Caixa por Loteria +
    #  Lançamentos numa tela só, trocadas por seletor em vez de
    #  sub-abas — pedido explícito do usuário)
    # ════════════════════════════════════════════════════════════
    def _build_gestao_unificada(self):
        """Antes eram 3 sub-abas de um ttk.Notebook interno (Caixa por
        Loteria / Premiações / Lançamentos) — sobreposição de conceitos
        parecidos (movimentações de dinheiro ligadas ao bolão) espalhada
        em telas separadas, cada uma exigindo um clique de navegação só
        pra ver um resumo. Virou uma tela só: resumo geral sempre
        visível no topo (não importa qual seção está aberta) + um
        seletor segmentado (3 botões) trocando qual seção aparece
        embaixo, via tkraise() — mesma técnica "notebook sem abas" já
        usada em Início > Visão Geral / Bolão Selecionado
        (_build_inicio_lista/_mostrar_inicio_modo). self.tab_res/
        self.tab_prem/self.tab_lanc continuam existindo exatamente como
        antes — _build_res/_build_prem/_build_lanc não precisaram mudar
        nada, só o contêiner ao redor deles mudou."""
        p = self.tab_grp_gestao

        hdr = tk.Frame(p, bg=CORES["bg_frame"], pady=10)
        hdr.pack(fill="x", padx=16)
        tk.Label(hdr, text="💼 GESTÃO FINANCEIRA DO BOLÃO", bg=CORES["bg_frame"],
                 fg=CORES["fg_title"], font=("Arial",13,"bold")).pack(side="left")

        # ── Resumo geral — soma as 3 seções, sempre visível não importa
        # qual esteja aberta embaixo (achado real: card de "premiação do
        # ano" do Dashboard mostrava a fonte errada — aqui não tem essa
        # ambiguidade, cada card já diz exatamente do que é). ─────────
        kpi_row = tk.Frame(p, bg=CORES["bg_frame"]); kpi_row.pack(fill="x", padx=16, pady=(0,10))
        self._gestao_kpis = {}
        kpi_defs = [
            ("gp_premiacao_ano", "🏆 PREMIAÇÃO ESTE ANO (bolão)",      "#f39c12"),
            ("gp_caixa_saldo",   "💼 SALDO CAIXA (TODAS LOTERIAS)",    "#16a085"),
            ("gp_organizador",   "📋 SALDO DO ORGANIZADOR",            "#4f46e5"),
        ]
        for attr, titulo, cor in kpi_defs:
            card = tk.Frame(kpi_row, bg=cor, padx=12, pady=8)
            card.pack(side="left", fill="both", expand=True, padx=4)
            tk.Label(card, text=titulo, bg=cor, fg="#f0f0f0",
                     font=("Arial",8,"bold")).pack(anchor="w")
            val_lbl = tk.Label(card, text="R$ 0,00", bg=cor, fg="white", font=("Arial",16,"bold"))
            val_lbl.pack(anchor="w")
            self._gestao_kpis[attr] = val_lbl

        # ── Seletor segmentado — troca a seção visível embaixo ───────
        sel_row = tk.Frame(p, bg=CORES["bg_frame"]); sel_row.pack(fill="x", padx=16, pady=(0,6))
        self._gestao_sel_btns = {}
        secoes = [("prem", "🏆 Premiações"), ("res", "💼 Caixa por Loteria"),
                  ("lanc", "📋 Lançamentos do Organizador")]
        for chave, label in secoes:
            b = tk.Button(sel_row, text=label, font=("Arial",9,"bold"),
                          relief="flat", bd=0, padx=16, pady=8, cursor="hand2",
                          activebackground="#e67e22", activeforeground="white",
                          command=lambda c=chave: self._mostrar_gestao_secao(c))
            b.pack(side="left", padx=(0,4))
            self._gestao_sel_btns[chave] = b

        # ── As 3 seções, empilhadas na mesma área (tkraise) ──────────
        gestao_container = tk.Frame(p, bg=CORES["bg_frame"])
        gestao_container.pack(fill="both", expand=True, padx=4, pady=(0,4))
        self.tab_res      = tk.Frame(gestao_container, bg=CORES["bg_frame"])
        self.tab_prem     = tk.Frame(gestao_container, bg=CORES["bg_frame"])
        self.tab_lanc     = tk.Frame(gestao_container, bg=CORES["bg_frame"])
        self.tab_caixa_pr = self.tab_grp_gestao  # alias para compat
        for f in (self.tab_res, self.tab_prem, self.tab_lanc):
            f.place(relx=0, rely=0, relwidth=1, relheight=1)

        self._gestao_secao_atual = "prem"

    def _mostrar_gestao_secao(self, secao):
        """Troca qual seção de Gestão aparece — chamada pelos botões do
        seletor segmentado. Recarrega os dados da seção escolhida (não
        vivem mais num ttk.Notebook com evento de troca de aba pra
        disparar isso sozinho)."""
        self._gestao_secao_atual = secao
        frame = {"prem": self.tab_prem, "res": self.tab_res, "lanc": self.tab_lanc}[secao]
        frame.tkraise()
        for chave, b in self._gestao_sel_btns.items():
            ativo = chave == secao
            b.configure(bg=("#e67e22" if ativo else "#c8d8e8"),
                        fg=("white" if ativo else "#333333"))
        if secao == "prem": self._load_prem()
        elif secao == "res": self._load_res()
        elif secao == "lanc": self._adm_load()

    # ════════════════════════════════════════════════════════════
    #  ABA 7 — PREMIAÇÕES  (independente da reserva)
    # ════════════════════════════════════════════════════════════
    def _build_prem(self):
        p = self.tab_prem
        tk.Label(p,text="🏆 REGISTRO DE PREMIAÇÕES",bg=CORES["bg_frame"],
                 fg=CORES["fg_title"],font=("Arial",12,"bold")).pack(pady=(14,4))
        tk.Label(p,text="Registre cada prêmio ganho pelo bolão. Isso não afeta automaticamente a reserva.",
                 bg=CORES["bg_frame"],fg="#555",font=("Arial",9)).pack()

        sec=section(p,"REGISTRAR NOVA PREMIAÇÃO"); sec.pack(fill="x",padx=20,pady=10)

        # v9.1: o bolão da premiação é escolhido AQUI, e começa em
        # "Nenhum". Antes ia sempre o bolão aberto no topo da janela, e
        # prêmios de Lotofácil/Mega ficaram gravados como "Mega da Virada"
        # (achado real de 23/12/2026, ids 17 a 24). O bolão é só etiqueta:
        # nenhum total usa ele.
        r0=tk.Frame(sec,bg=CORES["bg_section"]); r0.pack(fill="x",pady=(0,4))
        tk.Label(r0,text="Bolão:",bg=CORES["bg_section"],font=("Arial",9,"bold"),
                 fg=CORES["fg_label"]).pack(side="left",padx=4)
        self.prem_bolao_cb=ttk.Combobox(r0,values=[PREM_SEM_BOLAO],width=40,state="readonly",font=("Arial",9))
        self.prem_bolao_cb.set(PREM_SEM_BOLAO); self.prem_bolao_cb.pack(side="left",padx=4)
        tk.Label(r0,text="(opcional — deixe \"Nenhum\" se o prêmio não é de um bolão específico)",
                 bg=CORES["bg_section"],fg="#777",font=("Arial",8,"italic")).pack(side="left",padx=4)

        r1=tk.Frame(sec,bg=CORES["bg_section"]); r1.pack(fill="x",pady=4)
        # Loteria
        tk.Label(r1,text="Loteria:",bg=CORES["bg_section"],font=("Arial",9,"bold"),
                 fg=CORES["fg_label"]).pack(side="left",padx=4)
        self.prem_lot=ttk.Combobox(r1,values=LOTERIAS,width=14,state="readonly",font=("Arial",9))
        self.prem_lot.set("Mega-Sena"); self.prem_lot.pack(side="left",padx=4)
        # Nº Concurso — só dígitos (mesmo achado das Reservas: campo livre
        # deixava salvar lixo tipo "3057-942,25" sem barrar nada).
        tk.Label(r1,text="Nº Concurso:",bg=CORES["bg_section"],font=("Arial",9,"bold"),
                 fg=CORES["fg_label"]).pack(side="left",padx=4)
        self.prem_conc = entry_numerico(r1, width=10); self.prem_conc.pack(side="left",padx=4)
        tk.Label(r1,text="Data Sorteio:",bg=CORES["bg_section"],font=("Arial",9,"bold"),
                 fg=CORES["fg_label"]).pack(side="left",padx=4)
        self.prem_dt = entry(r1, width=12)
        self.prem_dt.insert(0,date.today().strftime("%d/%m/%Y")); self.prem_dt.pack(side="left",padx=4)
        tk.Label(r1,text="Valor Ganho (R$):",bg=CORES["bg_section"],font=("Arial",9,"bold"),
                 fg=CORES["fg_label"]).pack(side="left",padx=4)
        self.prem_val = entry(r1, width=14); self.prem_val.pack(side="left",padx=4)

        r2=tk.Frame(sec,bg=CORES["bg_section"]); r2.pack(fill="x",pady=4)
        tk.Label(r2,text="Descrição:",bg=CORES["bg_section"],font=("Arial",9,"bold"),
                 fg=CORES["fg_label"]).pack(side="left",padx=4)
        self.prem_desc=entry(r2,width=55); self.prem_desc.pack(side="left",padx=4,fill="x",expand=True)

        bf=tk.Frame(sec,bg=CORES["bg_section"]); bf.pack(fill="x",pady=8)
        btn(bf,"🏆 Registrar Premiação",CORES["btn_dourado"],self._reg_prem,width=22).pack(side="left",padx=4)
        # Verificação manual, sem precisar fechar/abrir o app — pedido
        # do usuário: registrar no admin web e o desktop buscar daqui
        # (ver _importar_premiacoes_pendentes_web, que também roda
        # automático ao abrir o programa).
        btn(bf,"🔄 Verificar Prêmios do Site",CORES["btn_azul"],
            self._importar_premiacoes_pendentes_web,width=24).pack(side="left",padx=4)

        sh=section(p,"RESUMO POR LOTERIA"); sh.pack(fill="x",padx=20,pady=(0,6))

        # Cabeçalho de totais geral
        self._prem_tot_lbl=tk.Label(sh,text="",bg=CORES["bg_section"],
                                     font=("Arial",11,"bold"),fg="#1a2a3a")
        self._prem_tot_lbl.pack(anchor="w",pady=(4,2))

        # Tabela resumo por loteria — sem "Último Concurso": o número do
        # concurso não ajuda em nada aqui, a data já diz se é recente.
        cols_r={"Loteria":160,"Qtd Prêmios":100,"Total Ganho":150,"Última Data":130}
        fr_r,self.prem_tree_sum=make_tree(sh,cols_r,height=5)
        fr_r.pack(fill="x")
        self.prem_tree_sum.tag_configure("lot_row",background="#fef9e7")

        sh2=section(p,"HISTÓRICO DETALHADO DE PREMIAÇÕES — mais recentes primeiro")
        sh2.pack(fill="both",expand=True,padx=20,pady=(4,4))
        cols={"ID":45,"Bolão":160,"Loteria":110,"Concurso":90,"Data Sorteio":100,
              "Valor Prêmio":120,"Descrição":220,"Data Registro":140,"Caixa":130}
        fr,self.prem_tree=make_tree(sh2,cols,height=10)
        fr.pack(fill="both",expand=True)
        self.prem_tree.tag_configure("prem_mega",background="#fde8d8")
        self.prem_tree.tag_configure("prem_loto",background="#d5f5e3")
        self.prem_tree.tag_configure("prem_quin",background="#d6eaf8")
        self.prem_tree.tag_configure("prem_outx",background="#fef9e7")
        # Duplo-clique já abre pra editar — mesmo padrão usado nas
        # listas de participantes/reservas deste sistema.
        self.prem_tree.bind("<Double-1>", lambda e: self._editar_prem())

        tk.Label(p,text="💡 Duplo clique numa premiação pra editar os dados.",
                 bg=CORES["bg_frame"],fg=CORES["fg_label"],font=("Arial",8,"italic")).pack(
                 anchor="w",padx=20,pady=(0,4))

        bf2=tk.Frame(p,bg=CORES["bg_frame"]); bf2.pack(fill="x",padx=20,pady=(0,14))
        btn(bf2,"✏ Editar Selecionada",CORES["btn_laranja"],self._editar_prem,width=22).pack(side="left",padx=4)
        btn(bf2,"🗑 Excluir Selecionada",CORES["btn_vermelho"],self._del_prem,width=22).pack(side="left",padx=4)
        # v9.3: corrigir a Caixa de um prêmio com 1 clique
        btn(bf2,"💰 Lançar na Caixa",CORES["btn_verde"],self._prem_lancar_caixa,width=18).pack(side="left",padx=4)
        btn(bf2,"↩ Desfazer da Caixa",CORES["btn_azul"],self._prem_desfazer_caixa,width=18).pack(side="left",padx=4)

    def _reg_prem(self):
        bid=_prem_bolao_id(self.prem_bolao_cb.get())
        v=to_float(self.prem_val.get())
        if v<=0: messagebox.showwarning("Atenção","Informe o valor do prêmio!"); return
        lot=self.prem_lot.get()
        self.db.execute(
            "INSERT INTO premiacoes (bolao_id,loteria,concurso,data_sorteio,valor_premio,descricao,data_registro,caixa_status)"
            " VALUES (?,?,?,?,?,?,?,'pendente')",
            (bid,lot,self.prem_conc.get().strip(),self.prem_dt.get().strip(),v,
             self.prem_desc.get().strip(),datetime.now().strftime("%d/%m/%Y %H:%M")))
        messagebox.showinfo("Sucesso",f"Premiação de {fmt_brl(v)} ({lot}) registrada!")
        for w in [self.prem_conc,self.prem_val,self.prem_desc]:
            w.delete(0,"end")
        self.prem_bolao_cb.set(PREM_SEM_BOLAO)
        self.prem_dt.delete(0,"end"); self.prem_dt.insert(0,date.today().strftime("%d/%m/%Y"))
        self._load_prem()
        self._caixa_perguntar_pendentes()  # v9.2

    def _load_prem(self):
        self.prem_tree.delete(*self.prem_tree.get_children())
        self.prem_tree_sum.delete(*self.prem_tree_sum.get_children())

        # v9.1: lista de bolões do campo "Bolão" (abertos primeiro).
        atual = self.prem_bolao_cb.get()
        itens = _prem_itens_bolao(self.db.fetchall(
            "SELECT id, nome FROM boloes ORDER BY encerrado, nome"))
        self.prem_bolao_cb.configure(values=itens)
        self.prem_bolao_cb.set(atual if atual in itens else PREM_SEM_BOLAO)

        # Carrega TODAS as premiações (todos os bolões) — aba é geral.
        # Ordenação corrigida: data_sorteio é texto "DD/MM/AAAA" — ordenar
        # essa string direto (mesmo com DESC) não dá ordem cronológica
        # real, porque o DIA vem primeiro no texto (ex.: "05/01/2026"
        # ficava lexicograficamente ANTES de "20/12/2025", mesmo sendo
        # uma data bem mais recente). Reconverte pra "AAAAMMDD" antes de
        # comparar. Achado real: usuário reportou que os registros não
        # apareciam na ordem em que ocorreram.
        data_chave = ("substr(p.data_sorteio,7,4) || substr(p.data_sorteio,4,2) "
                      "|| substr(p.data_sorteio,1,2)")
        rows = self.db.fetchall(f"""
            SELECT p.*, b.nome as bolao_nome
            FROM premiacoes p
            LEFT JOIN boloes b ON p.bolao_id = b.id
            ORDER BY {data_chave} DESC, p.id DESC
        """)

        # ── Totais gerais ──────────────────────────────────────
        total_geral = sum(r["valor_premio"] for r in rows)
        n_total     = len(rows)
        self._prem_tot_lbl.configure(
            text=f"🏆 Total de prêmios ganhos: {fmt_brl(total_geral)}   |   "
                 f"Premiações registradas: {n_total}   |   "
                 f"Loterias diferentes: {len(set((r['loteria'] or 'Mega-Sena') for r in rows))}"
        )

        # ── Resumo por loteria — sem "Último Concurso" (o número não
        # ajuda em nada; a data já diz se é recente) ─────────────
        from collections import defaultdict
        por_lot = defaultdict(lambda: {"total":0.0,"qtd":0,"ultima_data":""})
        for r in rows:  # já em ordem cronológica decrescente real
            lot = r["loteria"] or "Mega-Sena"
            por_lot[lot]["total"] += r["valor_premio"]
            por_lot[lot]["qtd"]   += 1
            if not por_lot[lot]["ultima_data"]:  # pega o mais recente (primeiro do loop desc)
                por_lot[lot]["ultima_data"] = r["data_sorteio"] or "-"

        for lot in sorted(por_lot.keys()):
            d=por_lot[lot]
            self.prem_tree_sum.insert("","end",tags=("lot_row",),values=(
                lot, d["qtd"], fmt_brl(d["total"]), d["ultima_data"]))

        # ── Histórico detalhado — SEM iid para evitar conflitos ──
        tag_map = {
            "Mega-Sena":"prem_mega","Lotofácil":"prem_loto",
            "Quina":"prem_quin",
        }
        for r in rows:
            lot = r["loteria"] or "Mega-Sena"
            tag = tag_map.get(lot,"prem_outx")
            # Não usa iid — deixa o Treeview gerar automaticamente
            self.prem_tree.insert("","end",tags=(tag,),values=(
                r["id"],
                r["bolao_nome"]  or "-",
                lot,
                r["concurso"]    or "-",
                r["data_sorteio"]or "-",
                fmt_brl(r["valor_premio"]),
                r["descricao"]   or "-",
                r["data_registro"]or "-",
                CAIXA_STATUS_TXT.get(r["caixa_status"] or "antigo", "-")))

    def _prem_selecionada(self):
        sel = self.prem_tree.selection()
        if not sel:
            messagebox.showwarning("Atenção", "Selecione uma premiação na lista detalhada!"); return None
        pid = int(self.prem_tree.item(sel[0], "values")[0])
        return self.db.fetchone("SELECT * FROM premiacoes WHERE id=?", (pid,))

    def _prem_lancar_caixa(self):
        """v9.3: abre a pergunta da Caixa pra esta premiação agora."""
        if getattr(self, "_caixa_dialogo_aberto", False): return
        r = self._prem_selecionada()
        if not r: return
        st = r["caixa_status"] or "antigo"
        if st == "lancado":
            messagebox.showinfo("Caixa", "Este prêmio já está na Caixa.\n"
                                "Para corrigir, use \"↩ Desfazer da Caixa\"."); return
        if st == "antigo" and not messagebox.askyesno("Caixa",
                "Este prêmio é de antes da v9.2. Talvez ele já tenha sido lançado à mão "
                "na Caixa por Loteria.\n\nConfira o histórico da Caixa. Lançar mesmo assim?"):
            return
        self.db.execute("UPDATE premiacoes SET caixa_status='pendente' WHERE id=?", (r["id"],))
        getattr(self, "_caixa_adiados", set()).discard(r["id"])
        self._load_prem()
        self._caixa_dialogo_premio(self.db.fetchone(
            "SELECT id, loteria, concurso, data_sorteio, valor_premio, descricao FROM premiacoes WHERE id=?",
            (r["id"],)))

    def _prem_desfazer_caixa(self):
        """v9.3: tira da Caixa o que este prêmio lançou e pergunta de novo."""
        r = self._prem_selecionada()
        if not r: return
        if (r["caixa_status"] or "antigo") not in ("lancado", "ignorado"):
            messagebox.showinfo("Caixa", "Este prêmio não foi lançado na Caixa por aqui."); return
        n = self.db.fetchone("SELECT COUNT(*) AS n FROM reserva_caixa WHERE premiacao_id=?", (r["id"],))["n"]
        if not messagebox.askyesno("Desfazer da Caixa",
                f"Tirar da Caixa os {n} movimento(s) deste prêmio e perguntar de novo?"):
            return
        _caixa_desfazer_premio(self.db.conn, r["id"])
        self._log("Desfazer prêmio da Caixa", f"Premiação {r['id']} — {n} movimento(s)")
        getattr(self, "_caixa_adiados", set()).discard(r["id"])
        self._load_prem()
        try: self._load_res()
        except Exception: pass
        self._caixa_perguntar_pendentes()

    def _del_prem(self):
        sel=self.prem_tree.selection()
        if not sel: messagebox.showwarning("Atenção","Selecione uma premiação na lista detalhada!"); return
        item_vals = self.prem_tree.item(sel[0],"values")
        if not item_vals: return
        prem_id = int(item_vals[0])
        loteria  = item_vals[2]
        valor    = item_vals[5]
        if messagebox.askyesno("Confirmar",
            f"Excluir premiação ID {prem_id}?\nLoteria: {loteria}  |  Valor: {valor}"):
            n_cx = self.db.fetchone("SELECT COUNT(*) AS n FROM reserva_caixa WHERE premiacao_id=?",
                                    (prem_id,))["n"]
            if n_cx and messagebox.askyesno("Caixa por Loteria",
                    f"Este prêmio já entrou na Caixa ({n_cx} movimento(s)).\n"
                    "Tirar também da Caixa?"):
                self.db.execute("DELETE FROM reserva_caixa WHERE premiacao_id=?", (prem_id,))
            self.db.execute("DELETE FROM premiacoes WHERE id=?",(prem_id,))
            self._log("Excluir premiação", f"ID {prem_id} — {loteria} — {valor}")
            self._load_prem()

    def _editar_prem(self):
        """Corrige uma premiação já registrada (ex.: valor, concurso ou
        até o bolão errado) sem precisar excluir e recadastrar — pedido
        explícito do usuário ("tenho que poder editar se lancei
        errado"), que antes não existia nesta tela (só dava pra excluir).
        Bolão também é editável — achado real: ficava fixo no que estava
        ativo no momento do cadastro, sem jeito de corrigir se o bolão
        ativo errado tivesse sido selecionado ao registrar."""
        sel = self.prem_tree.selection()
        if not sel:
            messagebox.showwarning("Atenção","Selecione uma premiação na lista detalhada!"); return
        prem_id = int(self.prem_tree.item(sel[0],"values")[0])
        r = self.db.fetchone("SELECT * FROM premiacoes WHERE id=?", (prem_id,))
        if not r:
            messagebox.showerror("Erro","Premiação não encontrada."); return

        # Todos os bolões (inclusive encerrados) — uma premiação antiga
        # pode muito bem pertencer a um bolão que já foi encerrado desde.
        boloes = self.db.fetchall("SELECT id, nome FROM boloes ORDER BY nome")
        itens_bolao = _prem_itens_bolao(boloes)

        win = tk.Toplevel(self.root)
        win.title(f"Editar Premiação #{prem_id}")
        win.geometry("460x400")
        win.configure(bg=CORES["bg_section"])
        win.grab_set(); win.lift(); win.focus_force()

        tk.Label(win, text=f"EDITAR PREMIAÇÃO #{prem_id}", bg=CORES["bg_section"],
                 fg=CORES["fg_title"], font=("Arial",11,"bold")).pack(pady=12)

        form = tk.Frame(win, bg=CORES["bg_section"], padx=24); form.pack(fill="x")

        tk.Label(form, text="Bolão:", bg=CORES["bg_section"], fg=CORES["fg_label"],
                 font=("Arial",9,"bold")).grid(row=0, column=0, sticky="w", pady=6)
        bolao_cb = ttk.Combobox(form, values=itens_bolao, width=34, state="readonly", font=("Arial",9))
        bolao_cb.set(PREM_SEM_BOLAO)
        for item in itens_bolao:
            if r["bolao_id"] is not None and _prem_bolao_id(item) == r["bolao_id"]:
                bolao_cb.set(item); break
        bolao_cb.grid(row=0, column=1, sticky="w", pady=6)

        tk.Label(form, text="Loteria:", bg=CORES["bg_section"], fg=CORES["fg_label"],
                 font=("Arial",9,"bold")).grid(row=1, column=0, sticky="w", pady=6)
        lot_cb = ttk.Combobox(form, values=LOTERIAS, width=16, state="readonly", font=("Arial",9))
        lot_cb.set(r["loteria"] or "Mega-Sena")
        lot_cb.grid(row=1, column=1, sticky="w", pady=6)

        tk.Label(form, text="Nº Concurso:", bg=CORES["bg_section"], fg=CORES["fg_label"],
                 font=("Arial",9,"bold")).grid(row=2, column=0, sticky="w", pady=6)
        conc_e = entry_numerico(form, width=16)
        conc_e.insert(0, re.sub(r"\D", "", r["concurso"] or ""))
        conc_e.grid(row=2, column=1, sticky="w", pady=6)

        tk.Label(form, text="Data Sorteio:", bg=CORES["bg_section"], fg=CORES["fg_label"],
                 font=("Arial",9,"bold")).grid(row=3, column=0, sticky="w", pady=6)
        dt_e = entry(form, width=16)
        dt_e.insert(0, r["data_sorteio"] or "")
        dt_e.grid(row=3, column=1, sticky="w", pady=6)

        tk.Label(form, text="Valor (R$):", bg=CORES["bg_section"], fg=CORES["fg_label"],
                 font=("Arial",9,"bold")).grid(row=4, column=0, sticky="w", pady=6)
        val_e = entry(form, width=16)
        val_e.insert(0, fmt_brl(r["valor_premio"]).replace("R$","").strip())
        val_e.grid(row=4, column=1, sticky="w", pady=6)

        tk.Label(form, text="Descrição:", bg=CORES["bg_section"], fg=CORES["fg_label"],
                 font=("Arial",9,"bold")).grid(row=5, column=0, sticky="nw", pady=6)
        desc_e = entry(form, width=30)
        desc_e.insert(0, r["descricao"] or "")
        desc_e.grid(row=5, column=1, sticky="w", pady=6)

        def _salvar():
            v = to_float(val_e.get())
            if v <= 0:
                messagebox.showwarning("Atenção","Informe um valor válido!"); return
            bolao_id = _prem_bolao_id(bolao_cb.get())  # None = sem bolão
            self.db.execute(
                "UPDATE premiacoes SET bolao_id=?, loteria=?, concurso=?, data_sorteio=?, "
                "valor_premio=?, descricao=? WHERE id=?",
                (bolao_id, lot_cb.get(), conc_e.get().strip(), dt_e.get().strip(),
                 v, desc_e.get().strip(), prem_id))
            # v9.2: a entrada na Caixa feita por este prêmio acompanha
            self.db.execute("UPDATE reserva_caixa SET valor=?, loteria=? "
                            "WHERE premiacao_id=? AND tipo='ENTRADA'", (round(v, 2), lot_cb.get(), prem_id))
            win.destroy()
            self._load_prem()
            messagebox.showinfo("Salvo","Premiação atualizada!")

        btn(win, "💾 Salvar", CORES["btn_verde"], _salvar, width=16).pack(pady=14)

    # ════════════════════════════════════════════════════════════
    #  ABA 8 — RESERVA / CAIXA  (por loteria, independente)
    # ════════════════════════════════════════════════════════════
    def _build_res(self):
        p = self.tab_res
        tk.Label(p,text="RESERVA / CAIXA POR LOTERIA",bg=CORES["bg_frame"],
                 fg=CORES["fg_title"],font=("Arial",12,"bold")).pack(pady=(14,4))
        tk.Label(p,text="Controle independente de reserva por loteria. Adicione incrementos ou saques conforme desejar.",
                 bg=CORES["bg_frame"],fg="#555",font=("Arial",9)).pack()

        # Card destaque — saldo total
        card_tot = tk.Frame(p, bg="#27ae60", padx=24, pady=14, relief="flat")
        card_tot.pack(fill="x", padx=20, pady=(10,4))
        tk.Label(card_tot, text="SALDO TOTAL DA RESERVA",
                 bg="#27ae60", fg="white", font=("Arial",9,"bold")).pack(anchor="w")
        self._res_saldo_destaque = tk.Label(card_tot, text="R$ 0,00",
                 bg="#27ae60", fg="white", font=("Arial",28,"bold"))
        self._res_saldo_destaque.pack(anchor="w")

        # Resumo geral
        sr=section(p,"SALDO POR LOTERIA"); sr.pack(fill="x",padx=20,pady=(4,10))
        cols_r={"Loteria":160,"Entradas":140,"Saídas":140,"Saldo Atual":150,"Movimentos":100}
        fr,self.res_tree_sum=make_tree(sr,cols_r,height=6); fr.pack(fill="both",expand=True)
        self.res_tree_sum.tag_configure("pos",background="#d5f5e3")
        self.res_tree_sum.tag_configure("neg",background="#fde8d8")
        self._res_total_lbl=tk.Label(sr,text="",bg=CORES["bg_section"],
                                      font=("Arial",10,"bold"),fg=CORES["fg_title"])
        self._res_total_lbl.pack(anchor="w",pady=4)

        # Lançar movimento
        sm=section(p,"LANÇAR MOVIMENTO DE RESERVA"); sm.pack(fill="x",padx=20,pady=8)
        r1=tk.Frame(sm,bg=CORES["bg_section"]); r1.pack(fill="x",pady=4)
        tk.Label(r1,text="Loteria:",bg=CORES["bg_section"],font=("Arial",9,"bold"),
                 fg=CORES["fg_label"]).pack(side="left",padx=4)
        self.res_lot=ttk.Combobox(r1,values=LOTERIAS,width=16,state="readonly",font=("Arial",9))
        self.res_lot.set("Mega-Sena"); self.res_lot.pack(side="left",padx=4)

        tk.Label(r1,text="Tipo:",bg=CORES["bg_section"],font=("Arial",9,"bold"),
                 fg=CORES["fg_label"]).pack(side="left",padx=8)
        self.res_tipo=ttk.Combobox(r1,values=["ENTRADA (incremento)","SAÍDA (uso da reserva)"],
                                    width=24,state="readonly",font=("Arial",9))
        # Mesmo achado do usuário que motivou o padrão DÉBITO em Reservas
        # Pessoais (ver self._rsv_tipo): já aconteceu de lançar uma SAÍDA
        # como ENTRADA por descuido, porque o padrão vinha em ENTRADA.
        self.res_tipo.set("SAÍDA (uso da reserva)"); self.res_tipo.pack(side="left",padx=4)

        r2=tk.Frame(sm,bg=CORES["bg_section"]); r2.pack(fill="x",pady=4)
        tk.Label(r2,text="Valor (R$):",bg=CORES["bg_section"],font=("Arial",9,"bold"),
                 fg=CORES["fg_label"]).pack(side="left",padx=4)
        self.res_val=entry(r2,width=16); self.res_val.pack(side="left",padx=4)
        tk.Label(r2,text="Data:",bg=CORES["bg_section"],font=("Arial",9,"bold"),
                 fg=CORES["fg_label"]).pack(side="left",padx=8)
        self.res_dt=entry(r2,width=14)
        self.res_dt.insert(0,date.today().strftime("%d/%m/%Y"))
        self.res_dt.pack(side="left",padx=4)

        r3=tk.Frame(sm,bg=CORES["bg_section"]); r3.pack(fill="x",pady=4)
        tk.Label(r3,text="Descrição:",bg=CORES["bg_section"],font=("Arial",9,"bold"),
                 fg=CORES["fg_label"]).pack(side="left",padx=4)
        self.res_desc=entry(r3,width=52); self.res_desc.pack(side="left",padx=4)

        bf=tk.Frame(sm,bg=CORES["bg_section"]); bf.pack(fill="x",pady=8)
        btn(bf,"💾 REGISTRAR MOVIMENTO",CORES["btn_verde"],self._reg_mov_res,width=26).pack(side="right",padx=4)

        # Histórico de movimentos
        sh=section(p,"HISTÓRICO DE MOVIMENTOS DA RESERVA")
        sh.pack(fill="both",expand=True,padx=20,pady=(0,10))
        cols_h={"ID":50,"Loteria":120,"Tipo":100,"Valor":110,"Descrição":220,"Data":120,"Bolão":160}
        fr2,self.res_tree_hist=make_tree(sh,cols_h,height=8); fr2.pack(fill="both",expand=True)
        self.res_tree_hist.tag_configure("entrada",background="#d5f5e3")
        self.res_tree_hist.tag_configure("saida",  background="#fde8d8")
        # Duplo-clique já abre pra editar — mesmo padrão usado nas outras
        # listas de lançamento deste sistema (Reservas, Premiações).
        self.res_tree_hist.bind("<Double-1>", lambda e: self._editar_mov_res())

        tk.Label(p,text="💡 Duplo clique num movimento pra editar os dados.",
                 bg=CORES["bg_frame"],fg=CORES["fg_label"],font=("Arial",8,"italic")).pack(
                 anchor="w",padx=20,pady=(0,4))

        bf2=tk.Frame(p,bg=CORES["bg_frame"]); bf2.pack(fill="x",padx=20,pady=(0,10))
        btn(bf2,"✏ Editar Movimento",CORES["btn_laranja"],self._editar_mov_res,width=22).pack(side="left",padx=4)
        btn(bf2,"🗑 Excluir Movimento",CORES["btn_vermelho"],self._del_mov_res,width=22).pack(side="left",padx=4)
        btn(bf2,"🔄 Atualizar",CORES["btn_azul"],self._load_res,width=16).pack(side="left",padx=4)

    # ════════════════════════════════════════════════════════════
    #  ABA — LANÇAMENTOS (taxa_adm — ganhos/saques do organizador)
    # ════════════════════════════════════════════════════════════
    def _build_lanc(self):
        """Antes vivia embutida no Dashboard ("HISTÓRICO DE LANÇAMENTOS",
        dentro de "Últimos Pagamentos | Histórico de Lançamentos") — pedido
        explícito do usuário pra mover pra Gestão (junto de Premiações e
        Caixa por Loteria, que são o mesmo tipo de tela) e deixar só um
        resumo do ano no Dashboard. self.adm_tree_hist e os métodos
        _adm_editar/_adm_excluir/_abrir_ganhos_por_loteria/
        _abrir_registrar_lancamento continuam os mesmos — só o lugar onde
        a lista é desenhada mudou."""
        p = self.tab_lanc
        tk.Label(p,text="📋 LANÇAMENTOS (GANHOS/SAQUES DO ORGANIZADOR)",bg=CORES["bg_frame"],
                 fg=CORES["fg_title"],font=("Arial",12,"bold")).pack(pady=(14,4))
        tk.Label(p,text="Ganhos recebidos e saques feitos pelo organizador — controle independente da reserva do bolão.",
                 bg=CORES["bg_frame"],fg="#555",font=("Arial",9)).pack()

        top_hist = tk.Frame(p, bg=CORES["bg_frame"]); top_hist.pack(fill="x", padx=20, pady=10)
        btn(top_hist, "📊 Ganhos por Loteria", CORES["btn_roxo"],
            self._abrir_ganhos_por_loteria, width=20).pack(side="left", padx=4)
        btn(top_hist, "➕ Novo Lançamento", CORES["btn_verde"],
            self._abrir_registrar_lancamento, width=18).pack(side="left", padx=4)

        sec_hist = section(p, "HISTÓRICO COMPLETO"); sec_hist.pack(fill="both", expand=True, padx=20, pady=(0,4))
        cols_h = {"ID":45,"Bolao":150,"Loteria":100,"Concurso":80,
                  "Valor":110,"Tipo":80,"Descricao":220,"Data":110}
        fr_h, self.adm_tree_hist = make_tree(sec_hist, cols_h, height=14)
        fr_h.pack(fill="both", expand=True)
        self.adm_tree_hist.tag_configure("ganho", background="#d5f5e3")
        self.adm_tree_hist.tag_configure("saque", background="#fde8d8")
        self.adm_tree_hist.bind("<Double-1>", lambda e: self._adm_editar())

        tk.Label(p,text="💡 Duplo clique num lançamento pra editar os dados.",
                 bg=CORES["bg_frame"],fg=CORES["fg_label"],font=("Arial",8,"italic")).pack(
                 anchor="w",padx=20,pady=(0,4))

        bh = tk.Frame(p, bg=CORES["bg_frame"]); bh.pack(fill="x", padx=20, pady=(0,14))
        btn(bh, "✏ Editar",  CORES["btn_laranja"], self._adm_editar,  width=16).pack(side="left", padx=4)
        btn(bh, "🗑 Excluir", CORES["btn_vermelho"], self._adm_excluir, width=16).pack(side="left", padx=4)

    # ── v9.2: prêmio novo -> Caixa por Loteria ──────────────────
    def _caixa_perguntar_pendentes(self):
        """Pergunta, um por vez, o que fazer com cada prêmio novo na Caixa.
        "Agora não" volta a perguntar na próxima vez que o programa abrir."""
        if getattr(self, "_caixa_dialogo_aberto", False):
            return
        adiados = getattr(self, "_caixa_adiados", None)
        if adiados is None:
            adiados = self._caixa_adiados = set()
        pend = [r for r in _premios_pendentes_caixa(self.db.conn) if r["id"] not in adiados]
        if pend:
            self._caixa_dialogo_premio(pend[0])

    def _caixa_dialogo_premio(self, r):
        self._caixa_dialogo_aberto = True
        conn = self.db.conn
        bg = CORES["bg_section"]
        lot, conc, valor = r["loteria"], (r["concurso"] or "").strip(), r["valor_premio"] or 0
        ref = f"{lot} {conc}".strip()
        saldos = _caixa_saldos(conn)

        win = tk.Toplevel(self.root)
        win.title("Prêmio novo — Caixa por Loteria")
        win.configure(bg=bg); win.resizable(False, False)
        win.grab_set(); win.lift(); win.focus_force()

        tk.Label(win, text="🏆 PRÊMIO NOVO PARA A CAIXA", bg=bg, fg=CORES["fg_title"],
                 font=("Arial",12,"bold")).pack(anchor="w", padx=24, pady=(16,2))
        tk.Label(win, text=f"{ref}  ·  sorteio {r['data_sorteio'] or '-'}", bg=bg, fg="#333",
                 font=("Arial",10)).pack(anchor="w", padx=24)
        tk.Label(win, text=fmt_brl(valor), bg=bg, fg="#27ae60",
                 font=("Arial",22,"bold")).pack(anchor="w", padx=24)
        tk.Label(win, text=f"Caixa da {lot} hoje: {fmt_brl(saldos.get(lot, 0))}", bg=bg, fg="#555",
                 font=("Arial",9)).pack(anchor="w", padx=24, pady=(0,12))
        # v9.3: mesmo concurso já registrado = provável prêmio repetido
        rep = _premios_mesmo_concurso(conn, r["id"])
        if rep:
            tk.Label(win, text="⚠ Já existe premiação deste concurso: "
                     + "; ".join(f"#{x[0]} {fmt_brl(x[1])} ({x[2] or '-'})" for x in rep)
                     + ".\nSe for o mesmo prêmio, escolha \"Não lançar este prêmio\" e exclua o repetido.",
                     bg="#fff4e0", fg="#8a4b00", font=("Arial",9,"bold"), justify="left",
                     padx=8, pady=6).pack(fill="x", padx=24, pady=(0,10))

        tk.Label(win, text="Para jogar esse concurso, você usou dinheiro da Caixa\n"
                           "(sobra de prêmio anterior) que ainda não foi lançado como saída?",
                 bg=bg, fg="#1a2a3a", font=("Arial",10,"bold"), justify="left").pack(anchor="w", padx=24)
        usou = tk.IntVar(value=0)
        fr = tk.Frame(win, bg=bg); fr.pack(anchor="w", padx=24, pady=(6,0))
        tk.Radiobutton(fr, text="Não — só entra o prêmio", variable=usou, value=0, bg=bg,
                       font=("Arial",10), command=lambda: atualizar()).pack(anchor="w")
        tk.Radiobutton(fr, text="Sim, usei:", variable=usou, value=1, bg=bg,
                       font=("Arial",10), command=lambda: atualizar()).pack(anchor="w")
        fr2 = tk.Frame(win, bg=bg); fr2.pack(anchor="w", padx=50, pady=(2,0))
        tk.Label(fr2, text="R$", bg=bg, font=("Arial",10)).pack(side="left")
        val_e = entry(fr2, width=12); val_e.pack(side="left", padx=4)
        tk.Label(fr2, text="da Caixa de", bg=bg, font=("Arial",10)).pack(side="left", padx=(6,4))
        lot_cb = ttk.Combobox(fr2, values=LOTERIAS, width=14, state="readonly", font=("Arial",9))
        lot_cb.set(lot); lot_cb.pack(side="left")
        tk.Label(win, text="Se essa saída já foi lançada na Caixa, marque \"Não\".", bg=bg, fg="#888",
                 font=("Arial",8,"italic")).pack(anchor="w", padx=50)

        prev = tk.Label(win, text="", bg="#eef7f0", fg="#1a2a3a", font=("Arial",10,"bold"),
                        justify="left", padx=10, pady=8)
        prev.pack(fill="x", padx=24, pady=(12,4))

        def usado():
            return to_float(val_e.get()) if usou.get() == 1 else 0

        def atualizar(*_):
            sim = usou.get() == 1
            val_e.configure(state="normal" if sim else "disabled")
            lot_cb.configure(state="readonly" if sim else "disabled")
            u, lu = usado(), lot_cb.get() or lot
            novo = dict(saldos)
            novo[lot] = round(novo.get(lot, 0) + valor, 2)
            if u > 0:
                novo[lu] = round(novo.get(lu, 0) - u, 2)
            linhas = [f"Depois: Caixa da {lot} = {fmt_brl(novo[lot])}"]
            if u > 0 and lu != lot:
                linhas.append(f"            Caixa da {lu} = {fmt_brl(novo[lu])}")
            prev.configure(text="\n".join(linhas))

        val_e.bind("<KeyRelease>", atualizar)
        lot_cb.bind("<<ComboboxSelected>>", atualizar)
        atualizar()

        def fechar():
            try: win.grab_release()
            except Exception: pass
            win.destroy()
            self._caixa_dialogo_aberto = False
            try: self._load_res()
            except Exception: pass
            self.root.after(150, self._caixa_perguntar_pendentes)

        def lancar():
            u, lu = usado(), lot_cb.get() or lot
            if usou.get() == 1 and u <= 0:
                messagebox.showwarning("Atenção", "Informe quanto da Caixa foi usado (ou marque \"Não\").",
                                       parent=win); return
            if u > 0 and u > saldos.get(lu, 0) + 0.005:
                if not messagebox.askyesno("Atenção",
                        f"A Caixa da {lu} tem {fmt_brl(saldos.get(lu, 0))}.\n"
                        f"Usar {fmt_brl(u)} deixa ela negativa. Lançar assim mesmo?", parent=win):
                    return
            if _caixa_lancar_premio(conn, r["id"], u, lu):
                self._log("Prêmio na Caixa",
                          f"Premiação {r['id']} — {ref} — {fmt_brl(valor)}"
                          + (f" (usado {fmt_brl(u)} da Caixa de {lu})" if u > 0 else ""))
            fechar()

        def depois():
            self._caixa_adiados.add(r["id"])
            fechar()

        def nao_lancar():
            if messagebox.askyesno("Confirmar", f"Este prêmio ({ref}, {fmt_brl(valor)}) não vai entrar na Caixa "
                                   "e o programa não pergunta mais. Confirma?", parent=win):
                _caixa_ignorar_premio(conn, r["id"])
                fechar()

        bf = tk.Frame(win, bg=bg); bf.pack(fill="x", padx=24, pady=(10,16))
        btn(bf, "✅ Lançar na Caixa", CORES["btn_verde"], lancar, width=18).pack(side="left")
        btn(bf, "Agora não", CORES["btn_azul"], depois, width=12).pack(side="left", padx=6)
        btn(bf, "Não lançar este prêmio", CORES["btn_vermelho"], nao_lancar, width=20).pack(side="left")
        win.protocol("WM_DELETE_WINDOW", depois)

    def _reg_mov_res(self):
        # v9.2: a Caixa é por loteria; o movimento não herda mais o bolão
        # aberto no topo da janela (mesmo defeito corrigido nas premiações).
        bid=None
        v=to_float(self.res_val.get())
        if v<=0: messagebox.showwarning("Atenção","Informe um valor!"); return
        lot=self.res_lot.get()
        tipo_full=self.res_tipo.get()
        tipo="ENTRADA" if "ENTRADA" in tipo_full else "SAÍDA"
        desc=self.res_desc.get().strip()
        dt=self.res_dt.get().strip() or date.today().strftime("%d/%m/%Y")
        self.db.execute(
            "INSERT INTO reserva_caixa (bolao_id,loteria,tipo,valor,descricao,data_movimento)"
            " VALUES (?,?,?,?,?,?)",
            (bid,lot,tipo,v,desc,dt))
        messagebox.showinfo("Sucesso",
            f"{'Entrada' if tipo=='ENTRADA' else 'Saída'} de {fmt_brl(v)} registrada na reserva de {lot}!")
        self.res_val.delete(0,"end")
        self.res_desc.delete(0,"end")
        self._load_res()

    def _saldo_loteria(self, bid, lot):
        """Saldo de uma loteria dentro de um bolão específico."""
        ent = self.db.fetchone(
            "SELECT SUM(valor) as t FROM reserva_caixa WHERE bolao_id=? AND loteria=? AND tipo='ENTRADA'",
            (bid, lot))
        sai = self.db.fetchone(
            "SELECT SUM(valor) as t FROM reserva_caixa WHERE bolao_id=? AND loteria=? AND tipo='SAÍDA'",
            (bid, lot))
        return (ent["t"] or 0) - (sai["t"] or 0)

    def _load_res(self):
        self.res_tree_sum.delete(*self.res_tree_sum.get_children())
        self.res_tree_hist.delete(*self.res_tree_hist.get_children())

        # Resumo por loteria — TODOS os bolões
        lots = self.db.fetchall(
            "SELECT DISTINCT loteria FROM reserva_caixa ORDER BY loteria")
        total_geral = 0
        for row in lots:
            lot = row["loteria"]
            ent = self.db.fetchone(
                "SELECT SUM(valor) as t FROM reserva_caixa WHERE loteria=? AND tipo='ENTRADA'", (lot,))
            sai = self.db.fetchone(
                "SELECT SUM(valor) as t FROM reserva_caixa WHERE loteria=? AND tipo='SAÍDA'", (lot,))
            n   = self.db.fetchone(
                "SELECT COUNT(*) as n FROM reserva_caixa WHERE loteria=?", (lot,))
            e = ent["t"] or 0; s = sai["t"] or 0; saldo = e - s
            total_geral += saldo
            tag = "pos" if saldo >= 0 else "neg"
            self.res_tree_sum.insert("","end", tags=(tag,), values=(
                lot, fmt_brl(e), fmt_brl(s), fmt_brl(saldo), n["n"]))

        self._res_total_lbl.configure(
            text="SALDO TOTAL (todas as loterias): " + fmt_brl(total_geral))
        cor = "#27ae60" if total_geral >= 0 else "#e74c3c"
        try:
            self._res_saldo_destaque.configure(text=fmt_brl(total_geral), bg=cor)
            for w in self._res_saldo_destaque.master.winfo_children():
                try: w.configure(bg=cor)
                except: pass
            self._res_saldo_destaque.master.configure(bg=cor)
        except Exception:
            pass
        try: self._gestao_kpis["gp_caixa_saldo"].configure(text=fmt_brl(total_geral))
        except Exception: pass

        # Histórico completo — TODOS os bolões com nome do bolão
        hist = self.db.fetchall("""
            SELECT r.*, b.nome as bolao_nome
            FROM reserva_caixa r
            LEFT JOIN boloes b ON r.bolao_id = b.id
            ORDER BY r.id DESC
        """)
        for r in hist:
            tag   = "entrada" if r["tipo"] == "ENTRADA" else "saida"
            sinal = "➕" if r["tipo"] == "ENTRADA" else "➖"
            bolao_txt = r["bolao_nome"] or "-"
            self.res_tree_hist.insert("","end", tags=(tag,), iid=str(r["id"]), values=(
                r["id"], r["loteria"], sinal+" "+r["tipo"],
                fmt_brl(r["valor"]), r["descricao"] or "-",
                r["data_movimento"], bolao_txt))

    def _del_mov_res(self):
        sel=self.res_tree_hist.selection()
        if not sel: messagebox.showwarning("Atenção","Selecione um movimento!"); return
        mid = int(sel[0])
        if messagebox.askyesno("Confirmar","Excluir este movimento da reserva?"):
            r = self.db.fetchone("SELECT * FROM reserva_caixa WHERE id=?", (mid,))
            self.db.execute("DELETE FROM reserva_caixa WHERE id=?",(mid,))
            if r:
                self._log("Excluir movimento Caixa por Loteria",
                    f"ID {mid} — {r['loteria']} — {r['tipo']} — {fmt_brl(r['valor'])}")
            self._load_res()

    def _editar_mov_res(self):
        """Corrige um movimento de reserva por loteria já registrado (ex.:
        valor, tipo ou loteria digitados errado) sem precisar excluir e
        recadastrar do zero — antes só dava pra excluir. Mesmo padrão já
        usado em Reservas Pessoais (_rsv_editar_mov) e Premiações
        (_editar_prem)."""
        sel = self.res_tree_hist.selection()
        if not sel:
            messagebox.showwarning("Atenção","Selecione um movimento na lista!"); return
        mid = int(sel[0])
        r = self.db.fetchone("SELECT * FROM reserva_caixa WHERE id=?", (mid,))
        if not r:
            messagebox.showerror("Erro","Movimento não encontrado."); return

        win = tk.Toplevel(self.root)
        win.title(f"Editar Movimento #{mid}")
        win.geometry("440x360")
        win.configure(bg=CORES["bg_section"])
        win.grab_set(); win.lift(); win.focus_force()

        tk.Label(win, text=f"EDITAR MOVIMENTO #{mid}", bg=CORES["bg_section"],
                 fg=CORES["fg_title"], font=("Arial",11,"bold")).pack(pady=12)

        form = tk.Frame(win, bg=CORES["bg_section"], padx=24); form.pack(fill="x")

        tk.Label(form, text="Loteria:", bg=CORES["bg_section"], fg=CORES["fg_label"],
                 font=("Arial",9,"bold")).grid(row=0, column=0, sticky="w", pady=6)
        lot_cb = ttk.Combobox(form, values=LOTERIAS, width=16, state="readonly", font=("Arial",9))
        lot_cb.set(r["loteria"] or "Mega-Sena")
        lot_cb.grid(row=0, column=1, sticky="w", pady=6)

        tk.Label(form, text="Tipo:", bg=CORES["bg_section"], fg=CORES["fg_label"],
                 font=("Arial",9,"bold")).grid(row=1, column=0, sticky="w", pady=6)
        tipo_cb = ttk.Combobox(form, values=["ENTRADA (incremento)","SAÍDA (uso da reserva)"],
                                width=24, state="readonly", font=("Arial",9))
        tipo_cb.set("ENTRADA (incremento)" if r["tipo"] == "ENTRADA" else "SAÍDA (uso da reserva)")
        tipo_cb.grid(row=1, column=1, sticky="w", pady=6)

        tk.Label(form, text="Valor (R$):", bg=CORES["bg_section"], fg=CORES["fg_label"],
                 font=("Arial",9,"bold")).grid(row=2, column=0, sticky="w", pady=6)
        val_e = entry(form, width=16)
        val_e.insert(0, fmt_brl(r["valor"]).replace("R$","").strip())
        val_e.grid(row=2, column=1, sticky="w", pady=6)

        tk.Label(form, text="Data:", bg=CORES["bg_section"], fg=CORES["fg_label"],
                 font=("Arial",9,"bold")).grid(row=3, column=0, sticky="w", pady=6)
        dt_e = entry(form, width=16)
        dt_e.insert(0, r["data_movimento"] or "")
        dt_e.grid(row=3, column=1, sticky="w", pady=6)

        tk.Label(form, text="Descrição:", bg=CORES["bg_section"], fg=CORES["fg_label"],
                 font=("Arial",9,"bold")).grid(row=4, column=0, sticky="nw", pady=6)
        desc_e = entry(form, width=30)
        desc_e.insert(0, r["descricao"] or "")
        desc_e.grid(row=4, column=1, sticky="w", pady=6)

        def _salvar():
            v = to_float(val_e.get())
            if v <= 0:
                messagebox.showwarning("Atenção","Informe um valor válido!"); return
            tipo = "ENTRADA" if "ENTRADA" in tipo_cb.get() else "SAÍDA"
            self.db.execute(
                "UPDATE reserva_caixa SET loteria=?, tipo=?, valor=?, descricao=?, data_movimento=? "
                "WHERE id=?",
                (lot_cb.get(), tipo, v, desc_e.get().strip(), dt_e.get().strip(), mid))
            win.destroy()
            self._load_res()
            messagebox.showinfo("Salvo","Movimento atualizado!")

        btn(win, "💾 Salvar", CORES["btn_verde"], _salvar, width=16).pack(pady=14)

    # ════════════════════════════════════════════════════════════
    #  ABA — ADMINISTRAÇÃO (taxa de organização)
    # ════════════════════════════════════════════════════════════
    # [ABA "PENDÊNCIAS POR BOLÃO" — VIROU SEÇÃO DE "BOLÃO SELECIONADO",
    #  DEPOIS FUNDIDA EM "SITUAÇÃO DOS PARTICIPANTES"]
    # A pedido do usuário: a aba separada obrigava escolher o bolão duas
    # vezes (uma nos cartões de "Bolão Selecionado", outra nas sub-abas
    # daqui) usando duas formas diferentes de seleção. Virou seção dentro
    # de _build_bolao_sel(), e depois foi fundida de vez em "Situação dos
    # Participantes" (mesma info por participante, duas tabelas e duas
    # consultas — ver comentário na criação de sec_sit). Os botões
    # Encerrar/Reativar Bolão, que moravam aqui no cabeçalho (hdr3),
    # saíram na Rodada 97 pra um único lugar — ver _gerenciar_boloes.

    def _adm_registrar(self):
        tipo_full = self.adm_tipo.get()
        tipo = "GANHO" if "GANHO" in tipo_full else "SAQUE"

        # SAQUE: bolão não é obrigatório — desconta do saldo geral
        if tipo == "GANHO":
            sel_b = self.adm_cb_bolao.get()
            if not sel_b:
                messagebox.showwarning("Atenção", "Selecione o bolão para o GANHO!"); return
            m = re.search(r"\(ID: (\d+)\)", sel_b)
            if m:
                bid_adm = int(m.group(1))
            elif "Outros" in sel_b or "independente" in sel_b:
                bid_adm = 0
            else:
                messagebox.showwarning("Atenção", "Selecione um bolão válido!"); return
        else:
            bid_adm = 0  # saque sem vínculo com bolão específico

        v = to_float(self.adm_val.get())
        if v <= 0:
            messagebox.showwarning("Atenção", "Informe um valor!"); return

        # Verificar saldo total disponível para saque
        if tipo == "SAQUE":
            g_all = self.db.fetchone("SELECT SUM(valor_ganho) as t FROM taxa_adm WHERE tipo='GANHO'")
            s_all = self.db.fetchone("SELECT SUM(valor_sacado) as t FROM taxa_adm WHERE tipo='SAQUE'")
            saldo_disp = (g_all["t"] or 0) - (s_all["t"] or 0)
            if v > saldo_disp:
                messagebox.showwarning("Atenção",
                    f"Saldo insuficiente!\nDisponível: {fmt_brl(saldo_disp)}"); return

        lot   = self.adm_lot.get()
        conc  = self.adm_conc.get().strip()
        desc  = self.adm_desc.get().strip()
        dt    = self.adm_dt.get().strip() or date.today().strftime("%d/%m/%Y")
        vg    = v if tipo == "GANHO" else 0
        vs    = v if tipo == "SAQUE" else 0

        self.db.execute(
            "INSERT INTO taxa_adm (bolao_id,loteria,concurso,valor_ganho,valor_sacado,"
            "descricao,data_registro,tipo) VALUES (?,?,?,?,?,?,?,?)",
            (bid_adm, lot, conc, vg, vs, desc, dt, tipo))

        emoji = "💵" if tipo == "GANHO" else "💸"
        messagebox.showinfo("Registrado",
            f"{emoji} {tipo} de {fmt_brl(v)} registrado!\nLoteria: {lot}  |  Concurso: {conc or '-'}")
        for w in [self.adm_val, self.adm_conc, self.adm_desc]:
            w.delete(0, "end")
        self.adm_dt.delete(0, "end")
        self.adm_dt.insert(0, date.today().strftime("%d/%m/%Y"))
        self._adm_load()


    def _adm_load(self):
        # O combo de bolões do popup "Registrar Lançamento" e a tabela de
        # ganhos por loteria do popup próprio são montados só quando os
        # respectivos popups abrem (ver _abrir_registrar_lancamento /
        # _abrir_ganhos_por_loteria) — não existem mais nessa tela.

        # Todos os lançamentos — COALESCE exibe "Outros" quando bolao_id=0
        todos = self.db.fetchall("""
            SELECT t.*,
                   COALESCE(b.nome, '📦 Outros (independente)') as bolao_nome
            FROM taxa_adm t
            LEFT JOIN boloes b ON t.bolao_id = b.id AND t.bolao_id > 0
            ORDER BY t.id DESC
        """)

        total_ganho  = sum(r["valor_ganho"]  for r in todos)
        total_sacado = sum(r["valor_sacado"] for r in todos)
        saldo_geral  = total_ganho - total_sacado

        self._adm_kpis["adm_total"].configure(text=fmt_brl(total_ganho))
        self._adm_kpis["adm_sacado"].configure(text=fmt_brl(total_sacado))
        self._adm_kpis["adm_saldo"].configure(text=fmt_brl(saldo_geral))
        try: self._gestao_kpis["gp_organizador"].configure(text=fmt_brl(saldo_geral))
        except Exception: pass

        # Premiação do ano — achado real do usuário: esse card mostrava
        # o ganho do ORGANIZADOR (taxa_adm, aba Lançamentos — outra
        # coisa), quando o pedido era o que o bolão ganhou jogando na
        # loteria (tabela premiacoes, mesma fonte da aba Premiações).
        # data_sorteio é texto "DD/MM/AAAA" — o ano são os 4 últimos
        # caracteres, mesma convenção usada em _load_prem.
        ano_atual = str(datetime.now().year)
        premios_ano = self.db.fetchall("SELECT * FROM premiacoes")
        total_premiacao_ano = sum(
            r["valor_premio"] for r in premios_ano
            if (r["data_sorteio"] or "").strip()[-4:] == ano_atual)
        self._adm_kpis["prem_ano"].configure(text=fmt_brl(total_premiacao_ano))
        try: self._gestao_kpis["gp_premiacao_ano"].configure(text=fmt_brl(total_premiacao_ano))
        except Exception: pass

        # ── KPIs gerais (todos os bolões) ─────────────────────────
        n_boloes_ativos = self.db.fetchone(
            "SELECT COUNT(*) as t FROM boloes WHERE encerrado=0")["t"] or 0
        self._adm_kpis["geral_boloes"].configure(text=str(n_boloes_ativos))

        arrec_geral_row = self.db.fetchone("SELECT SUM(valor) as t FROM pagamentos")
        arrec_geral = arrec_geral_row["t"] or 0
        self._adm_kpis["geral_arrec"].configure(text=fmt_brl(arrec_geral))

        # ── Participantes atrasados — TODOS os bolões ────────────
        self.adm_tree_atr.delete(*self.adm_tree_atr.get_children())
        atrasados = []

        todos_boloes = self.db.fetchall("SELECT * FROM boloes")
        for bol in todos_boloes:
            bd_loop = dict(bol)
            _, parc_devidas, parc_val = self._calc_parcela_atual(bd_loop)
            if parc_devidas <= 0: continue
            if parc_val <= 0: continue

            partic_bol = self.db.fetchall(
                "SELECT * FROM participantes WHERE bolao_id=? AND ativo=1",
                (bol["id"],))
            adm_nome_low = (bd_loop.get("adm_nome","") or "").strip().lower()
            adm_paga     = bd_loop.get("adm_paga", 0)

            for pt in partic_bol:
                pt_d = dict(pt)
                eh_adm = bool(pt_d.get("is_adm")) or (
                    adm_nome_low and adm_nome_low in pt_d["nome"].lower())
                if eh_adm and not adm_paga: continue

                pago_row = self.db.fetchone(
                    "SELECT SUM(valor) as t FROM pagamentos "
                    "WHERE participante_id=? AND bolao_id=?",
                    (pt_d["id"], bol["id"]))
                pago = pago_row["t"] or 0

                # v8.2: considera as cotas (mesma regra do site)
                ve_pt = float(pt_d.get("valor_esperado") or 0)
                cotas_pt = self._n_cotas_participante(ve_pt, float(bd_loop.get("valor_total") or 0))
                ces_pt = _cessoes_de(self.db, pt_d["id"])
                if ces_pt:
                    em_atraso, n_pagas, parc_devidas_pt, saldo_dev = _situacao_atraso_valor(
                        pago, ve_pt, _devido_ate_agora(bd_loop, pt_d["id"], ve_pt, ces_pt), parc_val)
                else:
                    em_atraso, n_pagas, saldo_dev = _situacao_atraso(
                        pago, ve_pt, cotas_pt, parc_devidas, parc_val)
                    parc_devidas_pt = parc_devidas
                if em_atraso:
                    atrasados.append({
                        "nome":      pt_d["nome"],
                        "bolao":     bd_loop["nome"],
                        "pagas":     f"{n_pagas:g}",
                        "devidas":   parc_devidas_pt,
                        "saldo":     saldo_dev,
                        "gravidade": round(parc_devidas_pt - n_pagas, 1),
                    })

        # Ordena: mais atrasados primeiro
        atrasados.sort(key=lambda x: (-x["gravidade"], x["bolao"], x["nome"]))
        for a in atrasados:
            tag = "atr2" if a["gravidade"] >= 2 else "atr1"
            # Mostra "gravidade" (quanto REALMENTE falta), não "devidas"
            # (o acumulado esperado até hoje) — ver comentário na criação
            # da coluna "Faltam" em _build_dashboard.
            self.adm_tree_atr.insert("","end", tags=(tag,), values=(
                a["nome"], a["bolao"],
                a["pagas"], f"{a['gravidade']:g}", fmt_brl(a["saldo"])))

        n_atr = len(atrasados)
        self._adm_atr_lbl.configure(
            text=f"{'⚠' if n_atr else '✅'} "
                 f"{n_atr} participante(s) com parcelas em atraso")
        self._adm_kpis["geral_atrasados"].configure(
            text=f"{'✅' if n_atr == 0 else '⚠'} {n_atr}")

        # Contagem de atrasados por bolão — alimenta o badge dos cartões
        # de seleção (_atualizar_cartoes_bolao), pra dar uma pista do
        # status de cada bolão sem precisar clicar nele.
        self._atrasados_count_por_bolao = {bol["nome"]: 0 for bol in todos_boloes}
        for a in atrasados:
            self._atrasados_count_por_bolao[a["bolao"]] = \
                self._atrasados_count_por_bolao.get(a["bolao"], 0) + 1

        # ── Depósitos pendentes — todos os bolões ativos ─────────
        self.adm_tree_dep.delete(*self.adm_tree_dep.get_children())
        pend_rows = self.db.fetchall("""
            SELECT pg.id, pt.nome, pg.data_pagamento, pg.valor, b.nome as bolao_nome
            FROM pagamentos pg
            JOIN participantes pt ON pg.participante_id = pt.id
            JOIN boloes b ON pg.bolao_id = b.id
            WHERE pg.depositado = 0
            ORDER BY pg.id DESC
        """)
        total_pend = 0
        for i, r in enumerate(pend_rows):
            tag = "row1" if i % 2 == 0 else "row2"
            total_pend += r["valor"]
            self.adm_tree_dep.insert("","end", tags=(tag,), values=(
                r["id"], r["nome"],
                r["data_pagamento"] or "-",
                fmt_brl(r["valor"]),
                r["bolao_nome"] or "-"))
        self._adm_dep_total_lbl.configure(
            text=f"Total pendente: {fmt_brl(total_pend)}  ({len(pend_rows)} pagamentos)")
        self._adm_kpis["geral_pend_dep"].configure(
            text=f"{'✅' if total_pend == 0 else '⚠'} {fmt_brl(total_pend)}")

        # Atualiza os cartões de seleção de bolão com os badges recém-
        # calculados acima (contagem de atrasados por bolão).
        try: self._atualizar_cartoes_bolao()
        except Exception: pass

        # ── Últimos pagamentos — TODOS os bolões ─────────────────
        self.geral_tree_ult.delete(*self.geral_tree_ult.get_children())
        ults_geral = self.db.fetchall("""
            SELECT pt.nome, pg.data_pagamento, pg.valor, b.nome as bolao_nome
            FROM pagamentos pg
            JOIN participantes pt ON pg.participante_id = pt.id
            JOIN boloes b ON pg.bolao_id = b.id
            ORDER BY pg.id DESC LIMIT 20
        """)
        for i, r in enumerate(ults_geral):
            tag = "linha" if i % 2 == 0 else ""
            self.geral_tree_ult.insert("","end", tags=(tag,), values=(
                r["nome"], r["bolao_nome"] or "-",
                r["data_pagamento"] or "-", fmt_brl(r["valor"])))

        # Histórico completo
        self.adm_tree_hist.delete(*self.adm_tree_hist.get_children())
        for r in todos:
            tag = "ganho" if r["tipo"] == "GANHO" else "saque"
            val = r["valor_ganho"] if r["tipo"] == "GANHO" else r["valor_sacado"]
            self.adm_tree_hist.insert("","end", values=(
                r["id"], r["bolao_nome"] or "-", r["loteria"] or "-",
                r["concurso"] or "-", fmt_brl(val),
                r["tipo"], r["descricao"] or "-", r["data_registro"] or "-"),
                tags=(tag,))

    # Encerrar/Reativar Bolão (ex-_adm_encerrar_bolao/_adm_reativar_bolao)
    # saíram de aqui na Rodada 97 — a ação virou única, dentro de
    # _gerenciar_boloes, com um botão só que troca de nome/cor conforme
    # o bolão selecionado já está encerrado ou não.

    def _adm_editar(self):
        sel = self.adm_tree_hist.selection()
        if not sel:
            messagebox.showwarning("Atenção","Selecione um lançamento no histórico!"); return
        vals = self.adm_tree_hist.item(sel[0],"values")
        if not vals: return
        rid = int(vals[0])
        reg = self.db.fetchone("SELECT * FROM taxa_adm WHERE id=?",(rid,))
        if not reg: return

        win = tk.Toplevel(self.root)
        win.title(f"Editar Lançamento ADM — ID {rid}")
        win.geometry("520x400")
        win.configure(bg="#243447")
        win.grab_set()

        tk.Label(win, text=f"✏  EDITAR LANÇAMENTO  (ID: {rid})",
                 bg="#243447", fg="white",
                 font=("Arial",12,"bold")).pack(pady=14)

        form = tk.Frame(win, bg="#243447", padx=28); form.pack(fill="both", expand=True)
        form.columnconfigure(1, weight=1)

        def lbl_e(r, texto):
            tk.Label(form, text=texto, bg="#243447", fg="#aad4f5",
                     font=("Arial",9,"bold")).grid(row=r, column=0, sticky="w", pady=7, padx=(0,12))

        def ent_e(r, val="", w=32):
            e = entry(form, width=w)
            if val: e.insert(0,str(val))
            e.grid(row=r, column=1, sticky="ew", pady=7)
            return e

        lbl_e(0,"Loteria:")
        lot_var = tk.StringVar(value=reg["loteria"] or "Mega-Sena")
        lot_cb  = ttk.Combobox(form, textvariable=lot_var, values=LOTERIAS,
                                state="readonly", width=18, font=("Arial",9))
        lot_cb.grid(row=0, column=1, sticky="w", pady=7)

        lbl_e(1,"Nº Concurso:")
        conc_e = ent_e(1, reg["concurso"] or "")

        # Valor — exibe ganho ou sacado conforme tipo
        val_atual = reg["valor_ganho"] if reg["tipo"]=="GANHO" else reg["valor_sacado"]
        lbl_e(2, f"Valor (R$)  [{reg['tipo']}]:")
        val_e  = ent_e(2, f"{val_atual:.2f}".replace(".",","))

        lbl_e(3,"Data:")
        dt_e   = ent_e(3, reg["data_registro"] or "")

        lbl_e(4,"Descrição:")
        desc_e = ent_e(4, reg["descricao"] or "")

        def salvar():
            v    = to_float(val_e.get())
            lot  = lot_var.get()
            conc = conc_e.get().strip()
            dt   = dt_e.get().strip()
            desc = desc_e.get().strip()
            vg   = v if reg["tipo"]=="GANHO" else 0
            vs   = v if reg["tipo"]=="SAQUE" else 0
            self.db.execute(
                "UPDATE taxa_adm SET loteria=?,concurso=?,valor_ganho=?,valor_sacado=?,"
                "data_registro=?,descricao=? WHERE id=?",
                (lot, conc, vg, vs, dt, desc, rid))
            messagebox.showinfo("Atualizado", f"Lançamento ID {rid} atualizado!")
            win.destroy()
            self._adm_load()

        bf = tk.Frame(form, bg="#243447")
        bf.grid(row=5, column=0, columnspan=2, sticky="e", pady=16)
        btn(bf,"💾 SALVAR ALTERAÇÕES", CORES["btn_verde"], salvar, width=22).pack(side="left",padx=6)
        btn(bf,"❌ Cancelar", CORES["btn_cinza"], win.destroy, width=12).pack(side="left")

    def _adm_excluir(self):
        sel = self.adm_tree_hist.selection()
        if not sel:
            messagebox.showwarning("Atenção", "Selecione um lançamento no histórico!"); return
        vals = self.adm_tree_hist.item(sel[0], "values")
        if not vals: return
        rid  = int(vals[0])
        tipo = vals[5]; val = vals[4]
        if messagebox.askyesno("Confirmar",
            f"Excluir lançamento ID {rid}?\nTipo: {tipo}  |  Valor: {val}"):
            self.db.execute("DELETE FROM taxa_adm WHERE id=?", (rid,))
            self._log("Excluir lançamento (organizador)", f"ID {rid} — {tipo} — {val}")
            self._adm_load()

    # ════════════════════════════════════════════════════════════
    #  ABA — BACKUP / RESTORE
    # ════════════════════════════════════════════════════════════
    #  ABA RESERVAS PESSOAIS
    # ════════════════════════════════════════════════════════════
    def _build_reservas(self):
        p = self.tab_rsv
        # Barra de status no topo — modelo novo (Rodada 118):
        # sincronização ao vivo, sem fila nem botão manual nenhum. Todo
        # lançamento (web ou desktop) já grava direto no Firestore;
        # este indicador só mostra se o laço de verificação em segundo
        # plano está em dia ou não (ver _rsv_sync_loop_iniciar).
        bsf = tk.Frame(p, bg="#1a3a5a", padx=12, pady=6)
        bsf.pack(fill="x")
        from tkinter import ttk as _ttk2
        self._pub_status_rsv = tk.Label(bsf, text="🔄 Sincronizando...", bg="#1a3a5a",
            fg="#aad4f5", font=("Arial",9,"bold"))
        self._pub_status_rsv.pack(side="left", padx=4)
        self._rsv_barra_status = bsf
        self._rsv_conf_lbl = tk.Label(bsf, text="", bg="#1a3a5a", fg="#aad4f5", font=("Arial",9,"bold"))
        self._rsv_conf_lbl.pack(side="left", padx=16)
        self._rsv_conf_banner = tk.Label(p, text="", bg="#b3261e", fg="white", font=("Arial",10,"bold"),
                                         wraplength=1150, justify="left", anchor="w", padx=12, pady=8)

        # ── Cards de totais ──────────────────────────────────────
        krow = tk.Frame(p, bg=CORES["bg_frame"]); krow.pack(fill="x", padx=20, pady=(14,6))
        self._rsv_cards = {}
        for attr, titulo, cor in [
            ("rsv_pessoas", "👥 Participantes",    "#2196F3"),
            ("rsv_total",   "💰 Total em Reserva", "#1D9E75"),
            ("rsv_credito", "⬆ Total Créditos",   "#8e44ad"),
            ("rsv_debito",  "⬇ Total Débitos",    "#e74c3c"),
        ]:
            c = tk.Frame(krow, bg=cor, padx=14, pady=10)
            c.pack(side="left", fill="both", expand=True, padx=4)
            tk.Label(c, text=titulo, bg=cor, fg="white",
                     font=("Arial",8,"bold")).pack(anchor="w")
            lv = tk.Label(c, text="—", bg=cor, fg="white", font=("Arial",14,"bold"))
            lv.pack(anchor="w", pady=(2,0))
            self._rsv_cards[attr] = lv

        # ── Área principal: 2 colunas ────────────────────────────
        main = tk.Frame(p, bg=CORES["bg_frame"])
        main.pack(fill="both", expand=True, padx=20, pady=(0,8))
        main.columnconfigure(0, weight=1); main.columnconfigure(1, weight=2)
        main.rowconfigure(0, weight=1)

        # ── Coluna esquerda: saldos + cadastro de pessoa ─────────
        col1 = tk.Frame(main, bg=CORES["bg_frame"])
        col1.grid(row=0, column=0, sticky="nsew", padx=(0,6))
        col1.rowconfigure(0, weight=1)

        sec_sal = tk.LabelFrame(col1, text="  💳 SALDO POR PESSOA  ",
                                bg="#243447", fg="white",
                                font=("Arial",9,"bold"), bd=1, padx=8, pady=6)
        sec_sal.pack(fill="both", expand=True)

        cols_s = {"Nome":180, "Saldo":110, "Últ. Mov.":100}
        fr_s, self._rsv_tree_sal = make_tree(sec_sal, cols_s, height=14)
        fr_s.pack(fill="both", expand=True)
        self._rsv_tree_sal.tag_configure("positivo", background="#d5f5e3")
        self._rsv_tree_sal.tag_configure("zerado",   background="#fde8d8")
        self._rsv_tree_sal.bind("<<TreeviewSelect>>", self._rsv_sel_pessoa)
        # Ordenacao por clique no cabecalho
        self._rsv_sort_col = "Saldo"
        self._rsv_sort_asc = False  # default: maior saldo primeiro
        for col in ("Nome", "Saldo", "Últ. Mov."):
            self._rsv_tree_sal.heading(col, text=col,
                command=lambda c=col: self._rsv_sort(c))

        # Botões de gestão de pessoas
        bf_p = tk.Frame(sec_sal, bg="#243447"); bf_p.pack(fill="x", pady=4)
        btn(bf_p, "➕ Nova Pessoa", CORES["btn_verde"],
            self._rsv_nova_pessoa, width=16).pack(side="left", padx=4)
        btn(bf_p, "✏ Editar",      CORES["btn_laranja"],
            self._rsv_editar_pessoa, width=10).pack(side="left", padx=4)
        btn(bf_p, "🧾 Recibo",     CORES["btn_roxo"],
            self._rsv_emitir_recibo, width=10).pack(side="left", padx=4)
        btn(bf_p, "🔄 Atualizar",  CORES["btn_azul"],
            self._rsv_load, width=10).pack(side="left", padx=4)

        # ── Coluna direita: movimentações ────────────────────────
        col2 = tk.Frame(main, bg=CORES["bg_frame"])
        col2.grid(row=0, column=1, sticky="nsew", padx=(6,0))
        col2.rowconfigure(1, weight=1)

        # Formulário de lançamento
        sec_form = tk.LabelFrame(col2, text="  ➕ REGISTRAR MOVIMENTAÇÃO  ",
                                 bg="#243447", fg="white",
                                 font=("Arial",9,"bold"), bd=1, padx=10, pady=8)
        sec_form.pack(fill="x", pady=(0,6))

        r0 = tk.Frame(sec_form, bg="#243447"); r0.pack(fill="x", pady=3)
        tk.Label(r0, text="Pessoa:", bg="#243447", fg="#aad4f5",
                 font=("Arial",9,"bold")).pack(side="left")
        self._rsv_cb_pessoa = ttk.Combobox(r0, width=28, state="readonly", font=("Arial",9))
        self._rsv_cb_pessoa.pack(side="left", padx=8)

        tk.Label(r0, text="Tipo:", bg="#243447", fg="#aad4f5",
                 font=("Arial",9,"bold")).pack(side="left", padx=(8,4))
        self._rsv_tipo = ttk.Combobox(r0, width=14, state="readonly", font=("Arial",9),
                                       values=["CRÉDITO (entrada)", "DÉBITO (uso)"])
        # Achado real do usuário: já aconteceu de lançar um débito/saque
        # como crédito por descuido, porque o padrão vinha em CRÉDITO —
        # erro silencioso (nada trava um crédito indevido, só aumenta o
        # saldo da pessoa sem avisar nada de errado). DÉBITO como padrão
        # é a opção mais "seca" de reverter se for engano — crédito
        # indevido pode já ter sido até sacado quando alguém percebe.
        self._rsv_tipo.set("DÉBITO (uso)")
        self._rsv_tipo.pack(side="left")

        r1 = tk.Frame(sec_form, bg="#243447"); r1.pack(fill="x", pady=3)
        tk.Label(r1, text="Valor (R$):", bg="#243447", fg="#aad4f5",
                 font=("Arial",9,"bold")).pack(side="left")
        self._rsv_val = entry(r1, width=12); self._rsv_val.pack(side="left", padx=8)

        tk.Label(r1, text="Data:", bg="#243447", fg="#aad4f5",
                 font=("Arial",9,"bold")).pack(side="left")
        self._rsv_dt = entry(r1, width=12)
        self._rsv_dt.insert(0, date.today().strftime("%d/%m/%Y"))
        self._rsv_dt.pack(side="left", padx=8)

        # Campos extras — visíveis só para DÉBITO
        self._rsv_debito_frame = tk.Frame(sec_form, bg="#243447")
        self._rsv_debito_frame.pack(fill="x", pady=3)

        tk.Label(self._rsv_debito_frame, text="Loteria:", bg="#243447", fg="#aad4f5",
                 font=("Arial",9,"bold")).pack(side="left")
        self._rsv_lot = ttk.Combobox(self._rsv_debito_frame, values=LOTERIAS, width=14,
                                      state="readonly", font=("Arial",9))
        self._rsv_lot.set("Mega-Sena")
        self._rsv_lot.pack(side="left", padx=8)

        tk.Label(self._rsv_debito_frame, text="Concurso:", bg="#243447", fg="#aad4f5",
                 font=("Arial",9,"bold")).pack(side="left")
        self._rsv_conc = entry_numerico(self._rsv_debito_frame, width=10)
        self._rsv_conc.pack(side="left", padx=8)

        tk.Label(self._rsv_debito_frame, text="Descrição:", bg="#243447", fg="#aad4f5",
                 font=("Arial",9,"bold")).pack(side="left")
        self._rsv_desc = entry(self._rsv_debito_frame, width=22)
        self._rsv_desc.pack(side="left", padx=8)

        # Visível desde o início — padrão agora é DÉBITO (ver comentário
        # acima de self._rsv_tipo.set).

        def _on_rsv_tipo(e=None):
            if "DÉBITO" in self._rsv_tipo.get():
                self._rsv_debito_frame.pack(fill="x", pady=3)
            else:
                self._rsv_debito_frame.pack_forget()
        self._rsv_tipo.bind("<<ComboboxSelected>>", _on_rsv_tipo)

        bf_f = tk.Frame(sec_form, bg="#243447"); bf_f.pack(fill="x", pady=6)
        btn(bf_f, "💳 REGISTRAR", CORES["btn_verde"],
            self._rsv_registrar, width=18).pack(side="left", padx=4)
        btn(bf_f, "📦 Lançamento em Lote", CORES["btn_roxo"],
            self._abrir_popup_lote_reserva, width=20).pack(side="left", padx=4)
        # Modelo novo (sincronização ao vivo): um lançamento já gravado
        # no Firestore não pode mais ser editado nem apagado (ledger
        # append-only, por desenho — ver _rsv_estornar_mov). "Editar
        # Selecionado" saiu; "Excluir" virou "Estornar".
        btn(bf_f, "↩ Estornar Selecionado", CORES["btn_vermelho"],
            self._rsv_estornar_mov, width=22).pack(side="left", padx=4)

        # Tabela de histórico da pessoa selecionada
        sec_hist = tk.LabelFrame(col2, text="  📋 HISTÓRICO DA PESSOA SELECIONADA  ",
                                  bg="#243447", fg="white",
                                  font=("Arial",9,"bold"), bd=1, padx=8, pady=6)
        sec_hist.pack(fill="both", expand=True)

        self._rsv_nome_lbl = tk.Label(sec_hist, text="← Selecione uma pessoa na lista",
                                       bg="#243447", fg="#aad4f5",
                                       font=("Arial",9,"italic"))
        self._rsv_nome_lbl.pack(anchor="w", pady=(0,4))

        cols_h = {"ID":45, "Tipo":100, "Valor":110,
                  "Data":100, "Loteria":110, "Concurso":90, "Descrição":180}
        fr_h, self._rsv_tree_hist = make_tree(sec_hist, cols_h, height=10)
        fr_h.pack(fill="both", expand=True)
        self._rsv_tree_hist.tag_configure("credito", background="#d5f5e3")
        self._rsv_tree_hist.tag_configure("debito",  background="#fde8d8")

        # Saldo da pessoa selecionada
        self._rsv_saldo_lbl = tk.Label(sec_hist, text="",
                                        bg="#243447", fg="#ffd700",
                                        font=("Arial",10,"bold"))
        self._rsv_saldo_lbl.pack(anchor="e", pady=(4,0))

    def _rsv_load(self):
        """Recarrega saldos e popula combo de pessoas."""
        pessoas = self.db.fetchall(
            "SELECT * FROM reservas_pessoas WHERE ativo=1 ORDER BY nome")

        nomes_combo = []
        total_cred = total_deb = 0
        self._rsv_dados = []  # guarda dados para reordenar sem re-consultar BD
        for ps in pessoas:
            pid = ps["id"]
            cred = self.db.fetchone(
                "SELECT COALESCE(SUM(valor),0) as t FROM reservas_movimentos "
                "WHERE pessoa_id=? AND UPPER(tipo) IN " + _sql_in_tipos(TIPOS_CREDITO_RESERVA),
                (pid,))["t"] or 0
            deb  = self.db.fetchone(
                "SELECT COALESCE(SUM(valor),0) as t FROM reservas_movimentos "
                "WHERE pessoa_id=? AND UPPER(tipo) IN " + _sql_in_tipos(TIPOS_DEBITO_RESERVA),
                (pid,))["t"] or 0
            saldo = float(cred) - float(deb)
            total_cred += float(cred); total_deb += float(deb)
            ult = self.db.fetchone(
                "SELECT data_mov FROM reservas_movimentos "
                "WHERE pessoa_id=? ORDER BY id DESC LIMIT 1", (pid,))
            ult_dt = ult["data_mov"] if ult else "-"
            self._rsv_dados.append({
                "pid": pid, "nome": ps["nome"], "saldo": saldo, "ult": ult_dt,
                "doc_id": ps["firebase_doc_id"]
            })
            nomes_combo.append(f"{ps['nome']} (ID: {pid})")

        self._rsv_cb_pessoa["values"] = nomes_combo
        total_rsv = total_cred - total_deb
        self._rsv_cards["rsv_pessoas"].configure(text=str(len(pessoas)))
        self._rsv_cards["rsv_total"].configure(text=fmt_brl(total_rsv))
        self._rsv_cards["rsv_credito"].configure(text=fmt_brl(total_cred))
        self._rsv_cards["rsv_debito"].configure(text=fmt_brl(total_deb))
        self._rsv_renderizar()

    def _rsv_sort(self, col):
        """Ordena a lista ao clicar no cabecalho."""
        if self._rsv_sort_col == col:
            self._rsv_sort_asc = not self._rsv_sort_asc
        else:
            self._rsv_sort_col = col
            self._rsv_sort_asc = col == "Nome"  # Nome: A→Z; Saldo: maior primeiro
        self._rsv_renderizar()

    def _rsv_renderizar(self):
        """Renderiza a tree com a ordenacao atual."""
        col  = getattr(self, "_rsv_sort_col", "Saldo")
        asc  = getattr(self, "_rsv_sort_asc", False)
        dados = getattr(self, "_rsv_dados", [])

        if col == "Nome":
            dados_ord = sorted(dados, key=lambda x: x["nome"].lower(), reverse=not asc)
        elif col == "Saldo":
            dados_ord = sorted(dados, key=lambda x: (x["saldo"], x["nome"].lower()), reverse=not asc)
        else:  # Últ. Mov.
            dados_ord = sorted(dados, key=lambda x: (x["ult"], x["nome"].lower()), reverse=not asc)

        # Atualiza icone no cabecalho
        for c_ in ("Nome", "Saldo", "Últ. Mov."):
            ic = (" ▲" if asc else " ▼") if c_ == col else ""
            self._rsv_tree_sal.heading(c_, text=c_+ic,
                command=lambda c2=c_: self._rsv_sort(c2))

        sel_atual = self._rsv_tree_sal.selection()
        self._rsv_tree_sal.delete(*self._rsv_tree_sal.get_children())
        for row in dados_ord:
            tag = "positivo" if row["saldo"] > 0 else "zerado"
            self._rsv_tree_sal.insert("","end", iid=str(row["pid"]), tags=(tag,),
                values=(row["nome"], fmt_brl(row["saldo"]), row["ult"]))
        # Restaura selecao
        if sel_atual:
            try: self._rsv_tree_sal.selection_set(sel_atual)
            except: pass

    def _rsv_sel_pessoa(self, e=None):
        """Ao clicar numa pessoa, carrega histórico dela."""
        sel = self._rsv_tree_sal.selection()
        if not sel: return
        pid = int(sel[0])
        ps  = self.db.fetchone("SELECT * FROM reservas_pessoas WHERE id=?", (pid,))
        if not ps: return

        # Atualiza combo para pessoa selecionada
        self._rsv_cb_pessoa.set(f"{ps['nome']} (ID: {pid})")

        # Carrega histórico
        self._rsv_tree_hist.delete(*self._rsv_tree_hist.get_children())
        movs = self.db.fetchall(
            "SELECT * FROM reservas_movimentos WHERE pessoa_id=? ORDER BY id DESC", (pid,))
        cred = deb = 0
        for m in movs:
            eh_cred = _eh_credito_reserva(m["tipo"])
            tag = "credito" if eh_cred else "debito"
            sinal = "⬆ CRÉDITO" if eh_cred else "⬇ DÉBITO"
            if eh_cred: cred += m["valor"]
            else:       deb  += m["valor"]
            self._rsv_tree_hist.insert("","end", iid=str(m["id"]), tags=(tag,), values=(
                m["id"], sinal, fmt_brl(m["valor"]),
                m["data_mov"] or "-", m["loteria"] or "-",
                m["concurso"] or "-", m["descricao"] or "-"))

        saldo = cred - deb
        cor_s = "#afffca" if saldo > 0 else "#ffaaaa"
        self._rsv_nome_lbl.configure(text=f"📋 {ps['nome']}")
        self._rsv_saldo_lbl.configure(
            text=f"Saldo: {fmt_brl(saldo)}  |  "
                 f"Créditos: {fmt_brl(cred)}  |  Débitos: {fmt_brl(deb)}",
            fg=cor_s)

    def _rsv_push_movimento(self, pessoa_doc_id, pessoa_local_id, pessoa_nova,
                             nome, telefone, chave_pix, tipo, valor, data_mov,
                             descricao, loteria, concurso, on_sucesso=None):
        """Helper compartilhado por todo lançamento de reserva feito no
        desktop (registrar, lote, estorno) — grava no Firestore de
        forma atômica e SÓ DEPOIS mostra sucesso (nunca antes, nunca
        "torcendo"). Roda em thread de fundo (chamada de rede), volta
        pra thread principal via root.after pra mexer no SQLite/Tkinter.
        `tipo` aqui já deve estar no vocabulário do Firestore
        ("deposito"/"saque"), não "CRÉDITO"/"DÉBITO"."""
        import threading
        self._status(f"⏳ Gravando lançamento de {nome}...")

        def _run():
            try:
                mov_id = _rsv_registrar_movimento_firestore(
                    pessoa_doc_id=pessoa_doc_id, pessoa_nova=pessoa_nova,
                    nome=nome, telefone=telefone, chave_pix=chave_pix,
                    tipo=tipo, valor=valor, data_mov=data_mov,
                    descricao=descricao, loteria=loteria, concurso=concurso,
                    origem="desktop")
            except Exception as ex:
                erro_txt = f"{type(ex).__name__}: {ex}"
                self.root.after(0, lambda: (
                    self._status(""),
                    messagebox.showerror("Não gravou",
                        f"O lançamento NÃO foi gravado — nada mudou no saldo:\n\n{erro_txt}")))
                return

            def _ok():
                self._status("")
                pid_local = pessoa_local_id
                if pessoa_nova:
                    self.db.execute(
                        "INSERT INTO reservas_pessoas (nome,telefone,chave_pix,observacoes,firebase_doc_id) "
                        "VALUES (?,?,?,?,?)", (nome, telefone, chave_pix, "", pessoa_doc_id))
                    pid_local = self.db.fetchone("SELECT last_insert_rowid() as id")["id"]
                tipo_db = "CRÉDITO" if tipo == "deposito" else "DÉBITO"
                self.db.execute(
                    "INSERT OR IGNORE INTO reservas_movimentos "
                    "(pessoa_id, tipo, valor, data_mov, loteria, concurso, descricao, firebase_doc_id) "
                    "VALUES (?,?,?,?,?,?,?,?)",
                    (pid_local, tipo_db, valor, data_mov, loteria, concurso, descricao, mov_id))
                self._rsv_load()
                self._rsv_sync_poke_agora()
                if on_sucesso:
                    on_sucesso()
                # Achado real do usuário: popup de sucesso a cada lançamento
                # atrapalhava (exige clique pra fechar, toda vez). Confirmação
                # fica só na barra de status, some sozinha — erro continua
                # com popup de verdade (acima), porque aí precisa parar e
                # avisar.
                self._status("✅ Lançamento registrado — já está valendo no saldo!")
                self.root.after(2500, lambda: self._status(""))
            self.root.after(0, _ok)

        threading.Thread(target=_run, daemon=True).start()

    def _rsv_registrar(self):
        sel_p = self._rsv_cb_pessoa.get()
        if not sel_p:
            messagebox.showwarning("Atenção","Selecione uma pessoa!"); return
        m = re.search(r"\(ID: (\d+)\)", sel_p)
        if not m:
            messagebox.showwarning("Atenção","Selecione uma pessoa válida!"); return
        pid = int(m.group(1))
        ps = self.db.fetchone("SELECT * FROM reservas_pessoas WHERE id=?", (pid,))
        if not ps:
            messagebox.showerror("Erro", "Pessoa não encontrada."); return
        if not ps["firebase_doc_id"]:
            messagebox.showwarning("Atenção",
                "Esta pessoa ainda não tem vínculo com o site (aguarde a "
                "sincronização automática terminar e tente de novo)."); return

        v = to_float(self._rsv_val.get())
        if v <= 0:
            messagebox.showwarning("Atenção","Informe um valor válido!"); return

        tipo_full = self._rsv_tipo.get()
        tipo_db = "CRÉDITO" if "CRÉDITO" in tipo_full else "DÉBITO"
        tipo_fs = "deposito" if tipo_db == "CRÉDITO" else "saque"

        if tipo_db == "DÉBITO":
            cred = self.db.fetchone(
                "SELECT SUM(valor) as t FROM reservas_movimentos "
                "WHERE pessoa_id=? AND UPPER(tipo) IN " + _sql_in_tipos(TIPOS_CREDITO_RESERVA),
                (pid,))["t"] or 0
            deb  = self.db.fetchone(
                "SELECT SUM(valor) as t FROM reservas_movimentos "
                "WHERE pessoa_id=? AND UPPER(tipo) IN " + _sql_in_tipos(TIPOS_DEBITO_RESERVA),
                (pid,))["t"] or 0
            saldo = cred - deb
            if v > saldo:
                if not messagebox.askyesno("Saldo Insuficiente",
                    f"Saldo disponível: {fmt_brl(saldo)}\n"
                    f"Débito: {fmt_brl(v)}\n\n"
                    f"Saldo ficará negativo. Deseja continuar?"):
                    return

        dt_br = self._rsv_dt.get().strip() or date.today().strftime("%d/%m/%Y")
        dt_iso = _data_br_para_iso(dt_br)
        lot  = self._rsv_lot.get()  if tipo_db == "DÉBITO" else ""
        conc = self._rsv_conc.get().strip() if tipo_db == "DÉBITO" else ""
        desc = self._rsv_desc.get().strip() if tipo_db == "DÉBITO" else ""

        def _depois():
            # Achado real do usuário: deixar a mesma pessoa selecionada
            # depois de registrar atrapalhava — limpa tudo (combo,
            # seleção na lista, histórico) pra evitar registrar de novo
            # pra mesma pessoa sem querer.
            self._rsv_val.delete(0,"end")
            self._rsv_dt.delete(0,"end")
            self._rsv_dt.insert(0, date.today().strftime("%d/%m/%Y"))
            self._rsv_conc.delete(0,"end")
            self._rsv_desc.delete(0,"end")
            self._rsv_cb_pessoa.set("")
            self._rsv_tree_sal.selection_remove(*self._rsv_tree_sal.selection())
            self._rsv_tree_hist.delete(*self._rsv_tree_hist.get_children())
            self._rsv_nome_lbl.configure(text="← Selecione uma pessoa na lista")
            self._rsv_saldo_lbl.configure(text="")

        self._rsv_push_movimento(
            pessoa_doc_id=ps["firebase_doc_id"], pessoa_local_id=pid, pessoa_nova=False,
            nome=ps["nome"], telefone=ps["telefone"], chave_pix=ps["chave_pix"],
            tipo=tipo_fs, valor=v, data_mov=dt_iso, descricao=desc,
            loteria=lot, concurso=conc, on_sucesso=_depois)

    def _abrir_popup_lote_reserva(self):
        """Lançamento em lote de reserva — mesmo Tipo/Valor/Data (e, se
        DÉBITO, Loteria/Concurso/Descrição) pra várias pessoas de uma vez,
        em vez de repetir _rsv_registrar pessoa por pessoa. Já existia no
        site (admin.js, "📦 LANÇAMENTO EM LOTE"); isso replica o mesmo
        padrão aqui — 1 INSERT em reservas_movimentos por pessoa marcada,
        todos com os mesmos valores compartilhados."""
        win = tk.Toplevel(self.root)
        win.title("Lançamento em Lote — Reservas Pessoais")
        win.geometry("620x680")
        win.configure(bg=CORES["bg_frame"])
        win.grab_set(); win.lift(); win.focus_force()

        # ── Campos compartilhados (topo, fixo) ───────────────────
        sec_form = tk.LabelFrame(win, text="  DADOS DO LANÇAMENTO (aplicados a todos os marcados)  ",
                                  bg="#243447", fg="white",
                                  font=("Arial",9,"bold"), bd=1, padx=10, pady=8)
        sec_form.pack(fill="x", padx=16, pady=(16,8))

        r0 = tk.Frame(sec_form, bg="#243447"); r0.pack(fill="x", pady=3)
        tk.Label(r0, text="Tipo:", bg="#243447", fg="#aad4f5",
                 font=("Arial",9,"bold")).pack(side="left")
        tipo_cb = ttk.Combobox(r0, width=16, state="readonly", font=("Arial",9),
                                values=["CRÉDITO (entrada)", "DÉBITO (uso)"])
        # Mesmo padrão do formulário de 1 pessoa (ver _rsv_tipo acima) —
        # DÉBITO como padrão, pra não arriscar lançar um débito como
        # crédito por descuido. Em lote o risco é ainda maior (afeta
        # várias pessoas de uma vez se passar batido).
        tipo_cb.set("DÉBITO (uso)")
        tipo_cb.pack(side="left", padx=8)

        tk.Label(r0, text="Valor por pessoa (R$):", bg="#243447", fg="#aad4f5",
                 font=("Arial",9,"bold")).pack(side="left", padx=(8,0))
        val_entry = entry(r0, width=12); val_entry.pack(side="left", padx=8)

        r1 = tk.Frame(sec_form, bg="#243447"); r1.pack(fill="x", pady=3)
        tk.Label(r1, text="Data:", bg="#243447", fg="#aad4f5",
                 font=("Arial",9,"bold")).pack(side="left")
        dt_entry = entry(r1, width=12)
        dt_entry.insert(0, date.today().strftime("%d/%m/%Y"))
        dt_entry.pack(side="left", padx=8)

        debito_frame = tk.Frame(sec_form, bg="#243447")
        debito_frame.pack(fill="x", pady=3)
        tk.Label(debito_frame, text="Loteria:", bg="#243447", fg="#aad4f5",
                 font=("Arial",9,"bold")).pack(side="left")
        lot_cb = ttk.Combobox(debito_frame, values=LOTERIAS, width=14,
                               state="readonly", font=("Arial",9))
        lot_cb.set("Mega-Sena")
        lot_cb.pack(side="left", padx=8)
        tk.Label(debito_frame, text="Concurso:", bg="#243447", fg="#aad4f5",
                 font=("Arial",9,"bold")).pack(side="left")
        conc_entry = entry_numerico(debito_frame, width=10)
        conc_entry.pack(side="left", padx=8)
        tk.Label(debito_frame, text="Descrição:", bg="#243447", fg="#aad4f5",
                 font=("Arial",9,"bold")).pack(side="left")
        desc_entry = entry(debito_frame, width=18)
        desc_entry.pack(side="left", padx=8)
        # Visível desde o início — padrão agora é DÉBITO, igual ao form de 1

        def _on_tipo(e=None):
            if "DÉBITO" in tipo_cb.get():
                debito_frame.pack(fill="x", pady=3)
            else:
                debito_frame.pack_forget()
        tipo_cb.bind("<<ComboboxSelected>>", _on_tipo)

        # ── Rodapé (fixo, embaixo) — empacotado ANTES da lista de
        # pessoas pra sobrar espaço pra ela no meio sem empurrar os
        # botões pra fora da tela ────────────────────────────────────
        rodape = tk.Frame(win, bg=CORES["bg_frame"])
        rodape.pack(side="bottom", fill="x", padx=16, pady=12)
        contador_lbl = tk.Label(rodape, text="0 pessoa(s) selecionada(s)",
                                 bg=CORES["bg_frame"], fg="#aad4f5",
                                 font=("Arial",9,"bold"))
        contador_lbl.pack(anchor="w", pady=(0,6))
        bf_rodape = tk.Frame(rodape, bg=CORES["bg_frame"])
        bf_rodape.pack(fill="x")
        btnConfirmar = btn(bf_rodape, "💳 Registrar para os marcados", CORES["btn_verde"],
            lambda: _confirmar(), width=26)
        btnConfirmar.pack(side="left", padx=4)
        btn(bf_rodape, "Fechar", CORES["btn_cinza"], win.destroy, width=10).pack(side="left", padx=4)

        # ── Lista de pessoas (meio, rolável) ─────────────────────
        sec_lista = tk.LabelFrame(win, text="  PESSOAS  ",
                                   bg="#243447", fg="white",
                                   font=("Arial",9,"bold"), bd=1, padx=8, pady=6)
        sec_lista.pack(fill="both", expand=True, padx=16, pady=(0,8))

        top_lista = tk.Frame(sec_lista, bg="#243447"); top_lista.pack(fill="x", pady=(0,6))
        tk.Label(top_lista, text="🔍", bg="#243447", fg="#8899aa",
                 font=("Arial",9)).pack(side="left")
        busca_var = tk.StringVar()
        busca_entry = entry(top_lista, width=1, textvariable=busca_var)
        busca_entry.pack(side="left", fill="x", expand=True, padx=(4,8))
        btn(top_lista, "Marcar visíveis", CORES["btn_azul"],
            lambda: _marcar(True), width=14).pack(side="left", padx=2)
        btn(top_lista, "Desmarcar todos", CORES["btn_cinza"],
            lambda: _marcar(False), width=14).pack(side="left", padx=2)

        canvas = tk.Canvas(sec_lista, bg="#1a2a3a", highlightthickness=0)
        sb = ttk.Scrollbar(sec_lista, orient="vertical", command=canvas.yview)
        canvas.configure(yscrollcommand=sb.set)
        sb.pack(side="right", fill="y")
        canvas.pack(side="left", fill="both", expand=True)
        lista_frame = tk.Frame(canvas, bg="#1a2a3a")
        canvas_window = canvas.create_window((0, 0), window=lista_frame, anchor="nw")
        canvas.bind("<Configure>", lambda e: canvas.itemconfig(canvas_window, width=e.width))
        lista_frame.bind("<Configure>", lambda e: canvas.configure(scrollregion=canvas.bbox("all")))

        def _scroll(e): canvas.yview_scroll(int(-1*(e.delta/120)), "units")
        canvas.bind("<Enter>", lambda e: canvas.bind_all("<MouseWheel>", _scroll))
        canvas.bind("<Leave>", lambda e: canvas.unbind_all("<MouseWheel>"))

        # Pessoas + saldo atual, carregados uma vez (evita reconsultar o
        # banco a cada tecla da busca — mesmo padrão já usado em outras
        # listas com filtro deste sistema).
        pessoas = self.db.fetchall("SELECT * FROM reservas_pessoas WHERE ativo=1 ORDER BY nome")
        dados_pessoas = []
        for ps in pessoas:
            pid_ = ps["id"]
            cred = self.db.fetchone(
                "SELECT SUM(valor) as t FROM reservas_movimentos WHERE pessoa_id=? AND UPPER(tipo) IN "
                + _sql_in_tipos(TIPOS_CREDITO_RESERVA), (pid_,))["t"] or 0
            deb = self.db.fetchone(
                "SELECT SUM(valor) as t FROM reservas_movimentos WHERE pessoa_id=? AND UPPER(tipo) IN "
                + _sql_in_tipos(TIPOS_DEBITO_RESERVA), (pid_,))["t"] or 0
            dados_pessoas.append({
                "pid": pid_, "nome": ps["nome"], "telefone": ps["telefone"],
                "chave_pix": ps["chave_pix"], "firebase_doc_id": ps["firebase_doc_id"],
                "saldo": float(cred) - float(deb)})

        vars_checkbox = {d["pid"]: tk.IntVar(value=0) for d in dados_pessoas}
        linhas_visiveis = []  # pids atualmente filtrados (pra "marcar visíveis")

        def _atualizar_contador():
            n = sum(1 for v in vars_checkbox.values() if v.get())
            contador_lbl.configure(text=f"{n} pessoa(s) selecionada(s)")

        def _renderizar(*_a):
            for w in lista_frame.winfo_children():
                w.destroy()
            linhas_visiveis.clear()
            termo = _sem_acento(busca_var.get())
            for d in dados_pessoas:
                if termo and termo not in _sem_acento(d["nome"]):
                    continue
                linhas_visiveis.append(d["pid"])
                row = tk.Frame(lista_frame, bg="#1a2a3a")
                row.pack(fill="x", padx=4, pady=2)
                cor_saldo = "#afffca" if d["saldo"] > 0 else "#ffaaaa"
                tk.Checkbutton(
                    row, text=f"{d['nome']}  —  saldo {fmt_brl(d['saldo'])}",
                    variable=vars_checkbox[d["pid"]],
                    bg="#1a2a3a", fg=cor_saldo, selectcolor="#243447",
                    activebackground="#1a2a3a", font=("Arial",9),
                    command=_atualizar_contador
                ).pack(anchor="w")

        def _marcar(valor):
            for pid_ in linhas_visiveis:
                vars_checkbox[pid_].set(1 if valor else 0)
            _atualizar_contador()

        busca_var.trace_add("write", _renderizar)
        _renderizar()

        def _confirmar():
            tipo_full = tipo_cb.get()
            tipo_db = "CRÉDITO" if "CRÉDITO" in tipo_full else "DÉBITO"
            tipo_fs = "deposito" if tipo_db == "CRÉDITO" else "saque"

            v = to_float(val_entry.get())
            if v <= 0:
                messagebox.showwarning("Atenção", "Informe um valor por pessoa válido!"); return

            selecionados = [pid_ for pid_, var in vars_checkbox.items() if var.get()]
            if not selecionados:
                messagebox.showwarning("Atenção", "Marque ao menos uma pessoa!"); return

            dt_iso = _data_br_para_iso(dt_entry.get().strip() or date.today().strftime("%d/%m/%Y"))
            lot = lot_cb.get() if tipo_db == "DÉBITO" else ""
            conc = conc_entry.get().strip() if tipo_db == "DÉBITO" else ""
            desc = desc_entry.get().strip() if tipo_db == "DÉBITO" else ""

            por_pid = {d["pid"]: d for d in dados_pessoas}
            if tipo_db == "DÉBITO":
                insuficientes = [
                    f"{por_pid[pid_]['nome']} (saldo {fmt_brl(por_pid[pid_]['saldo'])})"
                    for pid_ in selecionados if v > por_pid[pid_]["saldo"]
                ]
                if insuficientes:
                    texto = "\n".join(insuficientes[:12])
                    if len(insuficientes) > 12:
                        texto += f"\n… e mais {len(insuficientes)-12}"
                    if not messagebox.askyesno("Saldo Insuficiente",
                        f"{len(insuficientes)} pessoa(s) vão ficar com saldo negativo:\n\n"
                        f"{texto}\n\nContinuar mesmo assim (pra todo mundo do lote)?"):
                        return

            sem_vinculo = [por_pid[pid_]["nome"] for pid_ in selecionados if not por_pid[pid_]["firebase_doc_id"]]
            if sem_vinculo:
                messagebox.showwarning("Atenção",
                    "Estas pessoas ainda não têm vínculo com o site (aguarde a "
                    "sincronização terminar): " + ", ".join(sem_vinculo))
                return

            btnConfirmar.config(state="disabled")
            import threading

            def _run():
                sucesso = []
                falhas = []
                for i, pid_ in enumerate(selecionados):
                    d = por_pid[pid_]
                    self.root.after(0, lambda i=i: self._status(
                        f"⏳ Gravando {i+1}/{len(selecionados)}..."))
                    try:
                        mov_id = _rsv_registrar_movimento_firestore(
                            pessoa_doc_id=d["firebase_doc_id"], pessoa_nova=False,
                            nome=d["nome"], telefone=d["telefone"], chave_pix=d["chave_pix"],
                            tipo=tipo_fs, valor=v, data_mov=dt_iso, descricao=desc,
                            loteria=lot, concurso=conc, origem="desktop")
                        sucesso.append((pid_, mov_id))
                    except Exception as ex:
                        falhas.append(f"{d['nome']}: {type(ex).__name__}: {ex}")

                def _ui():
                    self._status("")
                    for pid_, mov_id in sucesso:
                        self.db.execute(
                            "INSERT OR IGNORE INTO reservas_movimentos "
                            "(pessoa_id, tipo, valor, data_mov, loteria, concurso, descricao, firebase_doc_id) "
                            "VALUES (?,?,?,?,?,?,?,?)",
                            (pid_, tipo_db, v, dt_iso, lot, conc, desc, mov_id))
                    if sucesso:
                        self._rsv_load()
                        self._rsv_sync_poke_agora()
                    msg = f"✅ {len(sucesso)} de {len(selecionados)} lançamento(s) de {fmt_brl(v)} gravado(s)."
                    if falhas:
                        msg += "\n\n❌ Falharam (NADA foi gravado pra estes):\n" + "\n".join(falhas)
                        messagebox.showwarning("Lançamento em Lote", msg)
                    else:
                        messagebox.showinfo("Lançamento em Lote", msg)
                    btnConfirmar.config(state="normal")
                    if not falhas:
                        win.destroy()
                self.root.after(0, _ui)

            threading.Thread(target=_run, daemon=True).start()

    def _rsv_estornar_mov(self):
        """Substitui a antiga exclusão/edição de lançamento. No modelo
        novo (ledger ao vivo), um movimento já gravado no Firestore
        NUNCA pode ser editado nem apagado — nem pelo admin (regra do
        Firestore: allow update, delete: if false) — pra não editar o
        passado silenciosamente. Um engano vira um ESTORNO: um
        lançamento novo, do tipo oposto, mesmo valor, deixando rastro
        claro de que algo foi corrigido (em vez de desaparecer)."""
        sel = self._rsv_tree_hist.selection()
        if not sel:
            messagebox.showwarning("Atenção","Selecione um lançamento!"); return
        mid = int(sel[0])
        m   = self.db.fetchone("SELECT * FROM reservas_movimentos WHERE id=?", (mid,))
        if not m:
            messagebox.showerror("Erro", "Lançamento não encontrado."); return
        if not m["firebase_doc_id"]:
            messagebox.showwarning("Atenção",
                "Este lançamento ainda não foi sincronizado com o site — "
                "aguarde a sincronização automática antes de estornar."); return

        ps_m = self.db.fetchone("SELECT * FROM reservas_pessoas WHERE id=?", (m["pessoa_id"],))
        if not ps_m or not ps_m["firebase_doc_id"]:
            messagebox.showerror("Erro", "Pessoa sem vínculo com o site — não dá pra estornar."); return

        tipo_oposto = "saque" if (m["tipo"] or "").upper() in TIPOS_CREDITO_RESERVA else "deposito"
        if not messagebox.askyesno("Confirmar estorno",
            f"Lançar um estorno de {fmt_brl(m['valor'])} para {ps_m['nome']} "
            f"(desfaz o lançamento de {m['data_mov']})?"):
            return

        self._rsv_push_movimento(
            pessoa_doc_id=ps_m["firebase_doc_id"], pessoa_local_id=ps_m["id"], pessoa_nova=False,
            nome=ps_m["nome"], telefone=ps_m["telefone"], chave_pix=ps_m["chave_pix"],
            tipo=tipo_oposto, valor=m["valor"], data_mov=date.today().strftime("%Y-%m-%d"),
            descricao=f"Estorno do lançamento #{mid} ({m['data_mov']})",
            loteria="", concurso="",
            on_sucesso=lambda: self._log("Estorno de reserva pessoal",
                f"{ps_m['nome']} — estorno de {fmt_brl(m['valor'])} do lançamento #{mid}"))

    def _rsv_nova_pessoa(self):
        win = tk.Toplevel(self.root); win.title("Nova Pessoa — Reservas")
        win.geometry("420x300"); win.configure(bg=CORES["bg_section"]); win.grab_set()
        tk.Label(win, text="CADASTRAR PESSOA PARA RESERVA",
                 bg=CORES["bg_section"], fg=CORES["fg_title"],
                 font=("Arial",11,"bold")).pack(pady=12)
        form = tk.Frame(win, bg=CORES["bg_section"], padx=24); form.pack(fill="x")
        fields = [("Nome*:", "nome"), ("Telefone:", "tel"),
                  ("Chave PIX:", "pix"), ("Observações:", "obs")]
        vars_ = {}
        for i, (lbl, key) in enumerate(fields):
            tk.Label(form, text=lbl, bg=CORES["bg_section"], fg=CORES["fg_label"],
                     font=("Arial",9,"bold")).grid(row=i*2, column=0, sticky="w", pady=(6,0))
            w = entry(form, width=44); w.grid(row=i*2+1, column=0, sticky="ew")
            vars_[key] = w
        form.columnconfigure(0, weight=1)
        btn_salvar = btn(form, "💾 SALVAR", CORES["btn_verde"], lambda: salvar(), width=18)
        def salvar():
            nome = vars_["nome"].get().strip()
            if not nome:
                messagebox.showwarning("Atenção","Nome é obrigatório!"); return
            telefone = re.sub(r"\D", "", vars_["tel"].get() or "")
            chave_pix = vars_["pix"].get().strip()
            observacoes = vars_["obs"].get().strip()
            doc_id = _make_part_id(nome, telefone)

            btn_salvar.config(state="disabled")
            import threading

            def _run():
                try:
                    _rsv_criar_pessoa_firestore(doc_id, nome, telefone, chave_pix, observacoes)
                except Exception as ex:
                    erro_txt = f"{type(ex).__name__}: {ex}"
                    self.root.after(0, lambda: (
                        btn_salvar.config(state="normal"),
                        messagebox.showerror("Não gravou",
                            f"'{nome}' NÃO foi cadastrado:\n\n{erro_txt}")))
                    return

                def _ok():
                    self.db.execute(
                        "INSERT INTO reservas_pessoas (nome,telefone,chave_pix,observacoes,firebase_doc_id) "
                        "VALUES (?,?,?,?,?)", (nome, telefone, chave_pix, observacoes, doc_id))
                    messagebox.showinfo("Cadastrado", f"'{nome}' cadastrado!")
                    win.destroy(); self._rsv_load(); self._rsv_sync_poke_agora()
                self.root.after(0, _ok)

            threading.Thread(target=_run, daemon=True).start()
        btn_salvar.grid(row=10, column=0, pady=14, sticky="e")

    def _rsv_editar_pessoa(self):
        sel = self._rsv_tree_sal.selection()
        if not sel:
            messagebox.showwarning("Atenção","Selecione uma pessoa!"); return
        pid = int(sel[0])
        ps  = self.db.fetchone("SELECT * FROM reservas_pessoas WHERE id=?", (pid,))
        win = tk.Toplevel(self.root); win.title("Editar Pessoa")
        win.geometry("420x300"); win.configure(bg=CORES["bg_section"]); win.grab_set()
        tk.Label(win, text="EDITAR PESSOA",
                 bg=CORES["bg_section"], fg=CORES["fg_title"],
                 font=("Arial",11,"bold")).pack(pady=12)
        form = tk.Frame(win, bg=CORES["bg_section"], padx=24); form.pack(fill="x")
        fields = [("Nome*:", "nome"), ("Telefone:", "telefone"),
                  ("Chave PIX:", "chave_pix"), ("Observações:", "observacoes")]
        vars_ = {}
        for i, (lbl, key) in enumerate(fields):
            tk.Label(form, text=lbl, bg=CORES["bg_section"], fg=CORES["fg_label"],
                     font=("Arial",9,"bold")).grid(row=i*2, column=0, sticky="w", pady=(6,0))
            w = entry(form, width=44)
            w.insert(0, ps[key] or "")
            w.grid(row=i*2+1, column=0, sticky="ew")
            vars_[key] = w
        form.columnconfigure(0, weight=1)
        btn_salvar = btn(form, "💾 SALVAR", CORES["btn_verde"], lambda: salvar(), width=18)
        def salvar():
            nome = vars_["nome"].get().strip()
            if not nome:
                messagebox.showwarning("Atenção","Nome é obrigatório!"); return
            telefone = re.sub(r"\D", "", vars_["telefone"].get() or "")
            chave_pix = vars_["chave_pix"].get().strip()
            observacoes = vars_["observacoes"].get().strip()
            doc_id = ps["firebase_doc_id"] or _make_part_id(nome, telefone)

            btn_salvar.config(state="disabled")
            import threading

            def _run():
                try:
                    _rsv_atualizar_pessoa_firestore(doc_id, nome, telefone, chave_pix, observacoes)
                except Exception as ex:
                    erro_txt = f"{type(ex).__name__}: {ex}"
                    self.root.after(0, lambda: (
                        btn_salvar.config(state="normal"),
                        messagebox.showerror("Não gravou",
                            f"A edição de '{nome}' NÃO foi gravada:\n\n{erro_txt}")))
                    return

                def _ok():
                    self.db.execute(
                        "UPDATE reservas_pessoas SET nome=?,telefone=?,chave_pix=?,observacoes=?,"
                        "firebase_doc_id=? WHERE id=?",
                        (nome, telefone, chave_pix, observacoes, doc_id, pid))
                    win.destroy(); self._rsv_load(); self._rsv_sync_poke_agora()
                self.root.after(0, _ok)

            threading.Thread(target=_run, daemon=True).start()
        btn_salvar.grid(row=10, column=0, pady=14, sticky="e")
    def _rsv_emitir_recibo(self):
        try:
            sel = self._rsv_tree_sal.selection()
            if not sel:
                messagebox.showwarning("Atencao","Selecione uma pessoa!"); return
            pid = int(sel[0])
            ps_d = dict(self.db.fetchone("SELECT * FROM reservas_pessoas WHERE id=?", (pid,)) or {})
            if not ps_d: return
            movs = self.db.fetchall(
                "SELECT * FROM reservas_movimentos WHERE pessoa_id=? ORDER BY id ASC", (pid,))
            cred = sum(float(m["valor"] or 0) for m in movs
                       if (m["tipo"] or "").upper() in
                       ("CREDITO","CRÉDITO","ENTRADA","DEPOSITO","DEPÓSITO"))
            deb  = sum(float(m["valor"] or 0) for m in movs
                       if (m["tipo"] or "").upper() in ("DEBITO","DÉBITO","SAQUE","USO"))
            saldo = cred - deb
            import tempfile, webbrowser
    
            rows_mov = ""
            saldo_acum = 0.0
            for i, m in enumerate([dict(x) for x in movs]):
                tipo_up = (m["tipo"] or "").upper()
                eh_c = tipo_up in ("CREDITO","CRÉDITO","ENTRADA","DEPOSITO","DEPÓSITO")
                val  = float(m["valor"] or 0)
                saldo_ant = saldo_acum
                saldo_acum = saldo_acum + val if eh_c else saldo_acum - val
                cor_t = "#1D9E75" if eh_c else "#e74c3c"
                bg    = "#f0faf5" if i%2==0 else "#ffffff"
                ic    = "⬆" if eh_c else "⬇"
                sinal = "CRÉDITO" if eh_c else "DÉBITO"
                lot   = (m["loteria"] or "")+((" #"+str(m["concurso"])) if m["concurso"] else "")
                desc  = m.get("descricao") or m.get("observacoes") or ""
                rows_mov += f"""<tr style="background:{bg}">
                  <td><span style="color:{cor_t};font-weight:700">{ic} {sinal}</span></td>
                  <td>{m["data_mov"] or "-"}</td>
                  <td style="color:#555">{lot or "-"}</td>
                  <td style="color:#666;font-size:11px">{desc[:35] if desc else "-"}</td>
                  <td class="money" style="color:{cor_t}">{fmt_brl(val)}</td>
                  <td class="money" style="color:{'#1D9E75' if saldo_acum>=0 else '#e74c3c'}">{fmt_brl(saldo_acum)}</td>
                </tr>"""
    
            cor_s = "#1D9E75" if saldo>=0 else "#e74c3c"
            n_ext = "RSV-"+datetime.now().strftime("%Y")+f"-{pid:04d}"
            ini   = "".join(w[0].upper() for w in (ps_d["nome"] or "?").split()[:2])
    
            html = f"""<!DOCTYPE html><html><head><meta charset="UTF-8">
    <title>Extrato {n_ext}</title>
    <style>
    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800&display=swap');
    *{{margin:0;padding:0;box-sizing:border-box}}
    body{{font-family:'Inter',Arial,sans-serif;background:linear-gradient(135deg,#0d1b2a,#1a2f4a,#0d2137);min-height:100vh;display:flex;align-items:flex-start;justify-content:center;padding:30px 16px}}
    .wrap{{width:100%;max-width:820px}}
    .card{{background:white;border-radius:20px;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.4)}}
    .hdr{{background:linear-gradient(135deg,#0d2137,#1a3a6e,#1565c0);padding:0;position:relative;overflow:hidden}}
    .hdr-bg{{position:absolute;inset:0;opacity:.1;background:repeating-linear-gradient(45deg,transparent,transparent 20px,rgba(255,255,255,.3) 20px,rgba(255,255,255,.3) 21px)}}
    .hdr-inner{{position:relative;z-index:1;padding:28px 36px;display:flex;justify-content:space-between;align-items:center}}
    .hdr-left .badge{{background:rgba(255,255,255,.15);border:1px solid rgba(255,255,255,.25);color:#90caf9;font-size:10px;font-weight:700;letter-spacing:2px;text-transform:uppercase;padding:4px 12px;border-radius:20px;display:inline-block;margin-bottom:10px}}
    .hdr-left h1{{color:white;font-size:24px;font-weight:800}}
    .hdr-left .sub{{color:#90caf9;font-size:12px;margin-top:6px}}
    .hdr-right .rec-num{{background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.25);border-radius:12px;padding:12px 18px;text-align:right}}
    .hdr-right .rec-label{{color:#90caf9;font-size:9px;text-transform:uppercase;letter-spacing:1.5px}}
    .hdr-right .rec-val{{color:white;font-size:16px;font-weight:800;margin-top:2px}}
    .part{{background:linear-gradient(135deg,#f8fbff,#e3f2fd);padding:20px 36px;display:flex;align-items:center;gap:16px;border-bottom:2px solid #e3f2fd}}
    .avatar{{width:56px;height:56px;border-radius:50%;background:linear-gradient(135deg,#0d2137,#1976d2);color:white;font-size:18px;font-weight:800;display:flex;align-items:center;justify-content:center;flex-shrink:0;box-shadow:0 4px 14px rgba(13,33,55,.35)}}
    .part-info h2{{font-size:17px;font-weight:700;color:#1a1a1a}}
    .part-info .tags{{display:flex;gap:8px;margin-top:6px;flex-wrap:wrap}}
    .tag{{background:#e3f2fd;color:#1565c0;font-size:11px;font-weight:600;padding:3px 10px;border-radius:20px;border:1px solid #bbdefb}}
    .saldo-hero{{background:linear-gradient(135deg,{"#e8f5e9,#c8e6c9" if saldo>=0 else "#fde8d8,#ffccbc"});border:2px solid {cor_s};border-radius:0;padding:20px 36px;display:flex;justify-content:space-between;align-items:center}}
    .saldo-hero .sh-label{{font-size:12px;color:#555;font-weight:600;text-transform:uppercase;letter-spacing:1px}}
    .saldo-hero .sh-val{{font-size:32px;font-weight:800;color:{cor_s}}}
    .kpis{{display:grid;grid-template-columns:repeat(2,1fr);gap:0;border-bottom:1px solid #f0f0f0}}
    .kpi{{padding:16px 24px;border-right:1px solid #f0f0f0}}
    .kpi:last-child{{border-right:none}}
    .kpi label{{font-size:10px;color:#999;text-transform:uppercase;letter-spacing:1px;font-weight:600}}
    .kpi .kval{{font-size:20px;font-weight:800;margin-top:4px}}
    .kpi.k1 .kval{{color:#1D9E75}}
    .kpi.k2 .kval{{color:#e74c3c}}
    .sec{{padding:0 36px 24px}}
    .sec-title{{font-size:10px;color:#999;font-weight:700;text-transform:uppercase;letter-spacing:1.5px;padding:16px 0 10px}}
    table{{width:100%;border-collapse:collapse;font-size:13px}}
    thead tr{{background:linear-gradient(135deg,#0d2137,#1565c0)}}
    thead th{{color:white;padding:10px 12px;text-align:left;font-size:11px;font-weight:600;letter-spacing:.5px}}
    tbody tr:hover{{background:#f0f4ff!important}}
    td{{padding:9px 12px;border-bottom:1px solid #f5f5f5;vertical-align:middle}}
    .money{{font-weight:700}}
    .footer{{background:linear-gradient(135deg,#0d2137,#1a3a6e);padding:14px 36px;display:flex;justify-content:space-between;align-items:center}}
    .footer span{{color:#90caf9;font-size:11px}}
    .footer .brand{{color:white;font-weight:700;font-size:12px}}
    @media print{{
      body{{background:white;padding:0}}
      .card{{box-shadow:none;border-radius:0;max-width:100%}}
      .hdr,.saldo-hero,.kpi,thead tr,.footer{{-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}}
    }}
    </style></head><body>
    <div class="wrap"><div class="card">
      <div class="hdr">
        <div class="hdr-bg"></div>
        <div class="hdr-inner">
          <div class="hdr-left">
            <span class="badge">Extrato de Reserva Pessoal</span>
            <h1>Sistema de Gestão<br>de Bolões</h1>
            <p class="sub">📅 {datetime.now().strftime("%d/%m/%Y  às  %H:%M")}</p>
          </div>
          <div class="hdr-right">
            <div class="rec-num">
              <div class="rec-label">Número do Extrato</div>
              <div class="rec-val">{n_ext}</div>
            </div>
          </div>
        </div>
      </div>
      <div class="part">
        <div class="avatar">{ini}</div>
        <div class="part-info">
          <h2>{ps_d['nome']}</h2>
          <div class="tags">
            <span class="tag">📱 {ps_d['telefone'] or 'Sem telefone'}</span>
            <span class="tag">🔑 PIX: {ps_d['chave_pix'] or 'Não informado'}</span>
          </div>
        </div>
      </div>
      <div class="saldo-hero">
        <div><div class="sh-label">💰 Saldo Disponível</div></div>
        <div class="sh-val">{fmt_brl(saldo)}</div>
      </div>
      <div class="kpis">
        <div class="kpi k1"><label>Total de Créditos</label><div class="kval">{fmt_brl(cred)}</div></div>
        <div class="kpi k2"><label>Total de Débitos</label><div class="kval">{fmt_brl(deb)}</div></div>
      </div>
      <div class="sec">
        <div class="sec-title">Histórico de Movimentações</div>
        <table>
          <thead><tr><th>Tipo</th><th>Data</th><th>Loteria/Concurso</th><th>Descrição</th><th>Valor</th><th>Saldo Acumulado</th></tr></thead>
          <tbody>{rows_mov}</tbody>
        </table>
      </div>
      <div class="footer">
        <span>Sistema de Gestão de Bolões v8.4</span>
        <span class="brand">✨ Desenvolvido por Elton Luis</span>
      </div>
    </div></div>
    
    </body></html>"""
    
            import os as _os3
            nome_sugerido2 = (ps_d.get("nome","reserva") or "reserva").replace(" ","_")
            path_rsv = filedialog.asksaveasfilename(
                defaultextension=".html",
                filetypes=[("HTML","*.html"),("Todos","*.*")],
                initialfile=nome_sugerido2+"_"+datetime.now().strftime("%Y%m%d_%H%M")+".html")
            if not path_rsv: return
            with open(path_rsv,"w",encoding="utf-8") as _f3: _f3.write(html)
            webbrowser.open("file:///" + _os3.path.abspath(path_rsv).replace("\\", "/"))
    
        except Exception as _ex_rsv:
            import traceback
            messagebox.showerror("Erro no Extrato",
                "Erro ao gerar extrato:\n\n" + str(_ex_rsv) +
                "\n\n" + traceback.format_exc()[-400:])

    # ════════════════════════════════════════════════════════════
    # ════════════════════════════════════════════════════════════
    #  PUBLICAR NO SITE — Firebase Firestore
    # ════════════════════════════════════════════════════════════

    # ════════════════════════════════════════════════════════════
    #  ABA PESSOAS — Cadastro Global
    # ════════════════════════════════════════════════════════════
    def _build_pessoas(self):
        p = self.tab_pessoas

        # ── Barra de ações ───────────────────────────────────────
        top = tk.Frame(p, bg=CORES["bg_frame"]); top.pack(fill="x", padx=20, pady=10)
        btn(top, "🔄 Atualizar", CORES["btn_azul"],
            self._pessoas_load, width=14).pack(side="left", padx=4)
        btn(top, "🔗 Unificar Selecionados", CORES["btn_laranja"],
            self._pessoas_unificar, width=22).pack(side="left", padx=4)
        btn(top, "✏ Editar Pessoa", CORES["btn_verde"],
            self._pessoas_editar, width=16).pack(side="left", padx=4)

        tk.Label(top, text="  Buscar:", bg=CORES["bg_frame"],
                 fg=CORES["fg_label"], font=("Arial",9,"bold")).pack(side="left", padx=(12,4))
        self._pessoas_busca = tk.StringVar()
        tk.Entry(top, textvariable=self._pessoas_busca, width=22,
                 font=("Arial",9), relief="solid", bd=1).pack(side="left")
        self._pessoas_busca.trace_add("write", lambda *a: self._pessoas_load())

        # ── Cards de resumo ──────────────────────────────────────
        krow = tk.Frame(p, bg=CORES["bg_frame"]); krow.pack(fill="x", padx=20, pady=(0,6))
        self._pessoas_cards = {}
        for attr, titulo, cor in [
            ("p_total",  "Total de Pessoas",    "#2196F3"),
            ("p_boloes", "Participações",        "#1D9E75"),
            ("p_dup",    "Possíveis Duplicatas", "#e67e22"),
        ]:
            c = tk.Frame(krow, bg=cor, padx=14, pady=8)
            c.pack(side="left", fill="both", expand=True, padx=4)
            tk.Label(c, text=titulo, bg=cor, fg="white",
                     font=("Arial",8,"bold")).pack(anchor="w")
            lv = tk.Label(c, text="—", bg=cor, fg="white", font=("Arial",14,"bold"))
            lv.pack(anchor="w"); self._pessoas_cards[attr] = lv

        # ── Área principal: lista + detalhes ─────────────────────
        mid = tk.Frame(p, bg=CORES["bg_frame"])
        mid.pack(fill="both", expand=True, padx=20, pady=(0,8))
        mid.columnconfigure(0, weight=2); mid.columnconfigure(1, weight=1)
        mid.rowconfigure(0, weight=1)

        # Lista de pessoas
        sec_l = tk.LabelFrame(mid, text="  👥 CADASTRO GLOBAL DE PESSOAS  ",
                               bg="#243447", fg="white",
                               font=("Arial",9,"bold"), bd=1, padx=6, pady=6)
        sec_l.grid(row=0, column=0, sticky="nsew", padx=(0,4))
        cols_p = {"ID":45, "Nome":220, "Telefone":130, "PIX":160, "Bolões":60}
        fr_p, self._pessoas_tree = make_tree(sec_l, cols_p, height=20)
        fr_p.pack(fill="both", expand=True)
        self._pessoas_tree.tag_configure("dup", background="#fff3cd")
        self._pessoas_tree.bind("<<TreeviewSelect>>", self._pessoas_sel)

        # Detalhes da pessoa selecionada
        sec_d = tk.LabelFrame(mid, text="  📋 PARTICIPAÇÕES  ",
                               bg="#243447", fg="white",
                               font=("Arial",9,"bold"), bd=1, padx=6, pady=6)
        sec_d.grid(row=0, column=1, sticky="nsew", padx=(4,0))
        self._pessoas_det_lbl = tk.Label(sec_d, text="← Selecione uma pessoa",
                                          bg="#243447", fg="#aad4f5",
                                          font=("Arial",9,"italic"))
        self._pessoas_det_lbl.pack(anchor="w", pady=(0,4))
        cols_d = {"Bolão":160, "Status":90, "Pago":90}
        fr_d, self._pessoas_det_tree = make_tree(sec_d, cols_d, height=10)
        fr_d.pack(fill="both", expand=True)

        # Painel de possíveis duplicatas
        sec_dup = tk.LabelFrame(mid, text="  ⚠ POSSÍVEIS DUPLICATAS  ",
                                 bg="#243447", fg="#ffcc88",
                                 font=("Arial",9,"bold"), bd=1, padx=6, pady=6)
        sec_dup.grid(row=1, column=0, columnspan=2, sticky="nsew", pady=(4,0))
        mid.rowconfigure(1, weight=0)
        cols_dup = {"ID A":45, "Nome A":200, "Tel A":120,
                    "ID B":45, "Nome B":200, "Tel B":120, "Similaridade":100}
        fr_dup, self._dup_tree = make_tree(sec_dup, cols_dup, height=4)
        fr_dup.pack(fill="both", expand=True)
        self._dup_tree.tag_configure("dup", background="#fff3cd")
        tk.Label(sec_dup,
                 text="Selecione uma linha e clique em '🔗 Unificar Selecionados' para fundir.",
                 bg="#243447", fg="#888", font=("Arial",8,"italic")).pack(anchor="w", pady=(4,0))

    def _pessoas_load(self):
        self._pessoas_tree.delete(*self._pessoas_tree.get_children())
        busca = _sem_acento(self._pessoas_busca.get())

        rows = self.db.fetchall("""
            SELECT p.id, p.nome, p.telefone, p.chave_pix,
                   COUNT(pt.id) as n_boloes
            FROM pessoas p
            LEFT JOIN participantes pt ON pt.pessoa_id=p.id AND pt.ativo=1
            GROUP BY p.id ORDER BY p.nome
        """)

        # Filtra em Python (evita SQL injection e simplifica)
        if busca:
            rows = [r for r in rows if busca in _sem_acento(r["nome"]) or
                    busca in (r["telefone"] or "").lower()]

        total      = len(rows)
        total_part = sum(r["n_boloes"] for r in rows)

        for r in rows:
            tag = "dup" if r["n_boloes"] == 0 else ""
            self._pessoas_tree.insert("","end", iid=str(r["id"]), tags=(tag,), values=(
                r["id"], r["nome"], r["telefone"] or "—",
                r["chave_pix"] or "—", r["n_boloes"]))

        # Detecta possíveis duplicatas por nome similar
        self._dup_tree.delete(*self._dup_tree.get_children())
        import unicodedata
        def norm(s):
            return "".join(c for c in unicodedata.normalize("NFD",s.lower())
                           if unicodedata.category(c)!="Mn")
        dups = []
        lista = list(rows)
        for i in range(len(lista)):
            for j in range(i+1, len(lista)):
                a = lista[i]; b = lista[j]
                na = set(norm(a["nome"]).split())
                nb = set(norm(b["nome"]).split())
                if not na or not nb: continue
                sim = len(na & nb) / max(len(na), len(nb))
                if sim >= 0.7 and a["telefone"] != b["telefone"]:
                    dups.append((a, b, sim))
        dups.sort(key=lambda x: -x[2])
        for a, b, sim in dups[:20]:
            self._dup_tree.insert("","end", tags=("dup",), values=(
                a["id"], a["nome"], a["telefone"] or "—",
                b["id"], b["nome"], b["telefone"] or "—",
                f"{sim*100:.0f}%"))

        self._pessoas_cards["p_total"].configure(text=str(total))
        self._pessoas_cards["p_boloes"].configure(text=str(total_part))
        self._pessoas_cards["p_dup"].configure(text=str(len(dups)))

    def _pessoas_sel(self, e=None):
        sel = self._pessoas_tree.selection()
        if not sel: return
        pid = int(sel[0])
        ps  = self.db.fetchone("SELECT * FROM pessoas WHERE id=?", (pid,))
        if not ps: return
        self._pessoas_det_lbl.configure(
            text=f"👤 {ps['nome']}  |  📱 {ps['telefone'] or '—'}  |  PIX: {ps['chave_pix'] or '—'}")
        self._pessoas_det_tree.delete(*self._pessoas_det_tree.get_children())
        parts = self.db.fetchall("""
            SELECT b.nome as bolao, pt.valor_esperado,
                   COALESCE((SELECT SUM(pg.valor) FROM pagamentos pg
                              WHERE pg.participante_id=pt.id), 0) as pago
            FROM participantes pt
            JOIN boloes b ON pt.bolao_id=b.id
            WHERE pt.pessoa_id=? AND pt.ativo=1
            ORDER BY b.nome
        """, (pid,))
        for r in parts:
            saldo = max(0, (r["valor_esperado"] or 0) - r["pago"])
            status = "✅ Quitado" if saldo<=0 else "⚠ Pendente"
            self._pessoas_det_tree.insert("","end", values=(
                r["bolao"], status, fmt_brl(r["pago"])))

    def _pessoas_unificar(self):
        """Unifica dois registros — mantém o de menor ID, migra dados do outro."""
        import re as _re
        # Verifica seleção na tabela de duplicatas primeiro
        sel_dup = self._dup_tree.selection()
        if sel_dup:
            vals = self._dup_tree.item(sel_dup[0], "values")
            id_a, id_b = int(vals[0]), int(vals[3])
        else:
            # Tenta na lista principal (precisa de 2 selecionados)
            sel = self._pessoas_tree.selection()
            if len(sel) < 2:
                messagebox.showwarning("Atenção",
                    "Selecione 2 pessoas na lista OU uma linha na tabela de duplicatas!"); return
            id_a, id_b = int(sel[0]), int(sel[1])

        pa = self.db.fetchone("SELECT * FROM pessoas WHERE id=?", (id_a,))
        pb = self.db.fetchone("SELECT * FROM pessoas WHERE id=?", (id_b,))
        if not pa or not pb: return

        if not messagebox.askyesno("Confirmar Unificação",
            f"Unificar em UMA pessoa?\n\n"
            f"A: {pa['nome']} ({pa['telefone']})\n"
            f"B: {pb['nome']} ({pb['telefone']})\n\n"
            f"Registro A mantido. Dados de B migrados para A.\n"
            f"Esta ação não pode ser desfeita!"): return

        # Migra participantes de B para A
        self.db.execute(
            "UPDATE participantes SET pessoa_id=? WHERE pessoa_id=?", (id_a, id_b))
        # Remove B
        self.db.execute("DELETE FROM pessoas WHERE id=?", (id_b,))
        messagebox.showinfo("Unificado",
            f"Registros unificados!\n'{pb['nome']}' fundido em '{pa['nome']}'.")
        self._pessoas_load()
        self._refresh_all()

    def _pessoas_editar(self):
        sel = self._pessoas_tree.selection()
        if not sel: messagebox.showwarning("Atenção","Selecione uma pessoa!"); return
        pid = int(sel[0])
        ps  = self.db.fetchone("SELECT * FROM pessoas WHERE id=?", (pid,))

        win = tk.Toplevel(self.root); win.title("Editar Pessoa")
        win.geometry("440x260"); win.configure(bg=CORES["bg_section"]); win.grab_set(); win.lift()
        tk.Label(win, text="EDITAR DADOS DA PESSOA",
                 bg=CORES["bg_section"], fg=CORES["fg_title"],
                 font=("Arial",11,"bold")).pack(pady=10)
        form = tk.Frame(win, bg=CORES["bg_section"], padx=24); form.pack(fill="x")
        fields = [("Nome:","nome"),("Telefone:","telefone"),("PIX:","chave_pix")]
        vars_ = {}
        for i,(lbl,key) in enumerate(fields):
            tk.Label(form, text=lbl, bg=CORES["bg_section"], fg=CORES["fg_label"],
                     font=("Arial",9,"bold")).grid(row=i*2, column=0, sticky="w", pady=(6,0))
            w = entry(form, width=40); w.insert(0, ps[key] or "")
            w.grid(row=i*2+1, column=0, sticky="ew"); vars_[key] = w
        form.columnconfigure(0, weight=1)
        def salvar():
            self.db.execute(
                "UPDATE pessoas SET nome=?,telefone=?,chave_pix=? WHERE id=?",
                (vars_["nome"].get(), vars_["telefone"].get(),
                 vars_["chave_pix"].get(), pid))
            # Atualiza também participantes vinculados
            self.db.execute(
                "UPDATE participantes SET nome=?,telefone=?,chave_pix=? WHERE pessoa_id=?",
                (vars_["nome"].get(), vars_["telefone"].get(),
                 vars_["chave_pix"].get(), pid))
            win.destroy()
            self._pessoas_load(); self._refresh_all()
        btn(form,"💾 SALVAR",CORES["btn_verde"],salvar,width=18).grid(
            row=8, column=0, pady=12, sticky="e")


    def _build_publicar(self):
        # Era um notebook com 2 sub-abas ("Publicar no Site" e a extinta
        # "Sincronizar Participantes" — nunca funcionava, nada escrevia na
        # fila que ela lia). Só sobrou "Publicar", então empacota direto
        # sem o notebook interno — não faz sentido uma aba só dentro de
        # outro nível de abas.
        p = self.tab_pub
        outer = tk.Frame(p, bg=CORES["bg_frame"])
        outer.pack(fill="both", expand=True, padx=20, pady=(16,6))
        sec = section(outer, "🌐 PUBLICAR BOLÃO NO SITE")
        sec.pack(fill="x")
        tk.Label(sec, text="Site: https://boloesselecionados.github.io/",
                 bg=CORES["bg_section"], fg="#aad4f5",
                 font=("Arial",9,"italic")).pack(anchor="w", pady=(0,8))
        r1 = tk.Frame(sec, bg=CORES["bg_section"]); r1.pack(fill="x", pady=4)
        tk.Label(r1, text="Bolão:", bg=CORES["bg_section"],
                 fg=CORES["fg_label"], font=("Arial",9,"bold")).pack(side="left")
        self._pub_cb = ttk.Combobox(r1, width=40, state="readonly", font=("Arial",9))
        self._pub_cb.pack(side="left", padx=8)
        # Loteria inferida automaticamente do nome do bolão — sem campo manual
        bf = tk.Frame(sec, bg=CORES["bg_section"]); bf.pack(fill="x", pady=10)
        btn(bf, "👁 Pré-visualizar",  CORES["btn_azul"],    self._pub_preview, width=18).pack(side="left", padx=4)
        btn(bf, "🌐 PUBLICAR NO SITE",CORES["btn_verde"],   self._pub_enviar,  width=22).pack(side="left", padx=4)
        btn(bf, "🗑 REMOVER DO SITE", CORES["btn_vermelho"],self._pub_remover, width=20).pack(side="left", padx=4)
        self._pub_status = tk.Label(sec, text="", bg=CORES["bg_section"],
                                     fg="#1D9E75", font=("Arial",10,"bold"))
        self._pub_status.pack(anchor="w", pady=4)

        # Sincronização em lote de busca_participante (Rodada 60) — roda
        # uma vez sobre TODOS os bolões já publicados, pra popular a
        # coleção nova sem precisar republicar cada bolão manualmente.
        sec_busca = section(outer, "🔍 BUSCA POR TELEFONE DO SITE")
        sec_busca.pack(fill="x", pady=(10,0))
        tk.Label(sec_busca,
                 text="Mantém a coleção que permite ao site buscar UM participante pelo "
                      "telefone sem baixar a lista inteira de todo mundo (mitigação de "
                      "segurança da Rodada 60). Já roda sozinha ao publicar um bolão — use "
                      "o botão abaixo só pra sincronizar de uma vez os bolões já publicados "
                      "antes dessa mudança, ou se desconfiar que algo ficou desatualizado.",
                 bg=CORES["bg_section"], fg="#666", font=("Arial",8,"italic"),
                 wraplength=760, justify="left").pack(anchor="w", pady=(0,6))
        btn(sec_busca, "🔄 Sincronizar Busca por Telefone (todos os bolões)",
            CORES["btn_roxo"], self._pub_sincronizar_busca_telefone, width=42).pack(anchor="w")
        sec2 = section(outer, "PRÉ-VISUALIZAÇÃO")
        sec2.pack(fill="both", expand=True, pady=(12,0))
        self._pub_txt = tk.Text(sec2, font=("Courier",9), wrap="word",
                                 bg="#1a2a3a", fg="#aad4f5", relief="flat", padx=8, pady=8)
        vsb = ttk.Scrollbar(sec2, orient="vertical", command=self._pub_txt.yview)
        self._pub_txt.configure(yscrollcommand=vsb.set)
        vsb.pack(side="right", fill="y"); self._pub_txt.pack(fill="both", expand=True)

    def _montar_lista_part_firestore(self, bid, vt, bd):
        """Monta a lista de participantes no formato usado pro Firestore
        (nome/telefone/valorPago/situacao/quantidadeCotas/dataCadastro/
        historicoPagamentos) — extraído de _pub_montar_dados_impl pra ser
        reaproveitado também pela sincronização em lote de busca_participante
        (Rodada 60, _pub_sincronizar_busca_telefone), sem duplicar a lógica.

        historicoPagamentos (Rodada 82): pedido do usuário — o admin web
        só mostrava o valorPago TOTAL por participante, sem nenhum
        detalhe de QUANDO cada parcela foi paga. Cada pagamento
        individual (tabela "pagamentos" local) vira um item
        {valor, data, mesReferencia} nesse array, pra aparecer detalhado
        na tela de Participantes do admin web."""
        partic = self.db.fetchall(
            "SELECT * FROM participantes WHERE bolao_id=? AND ativo=1 ORDER BY nome", (bid,))
        adm_nome     = bd.get("adm_nome","").strip()
        adm_paga     = bd.get("adm_paga", 0)
        adm_nome_low = adm_nome.lower()
        pag_rows = self.db.fetchall(
            "SELECT participante_id, SUM(valor) as total_pago, MIN(data_pagamento) as dt_cad "
            "FROM pagamentos WHERE bolao_id=? GROUP BY participante_id", (bid,))
        pag_map = {r["participante_id"]: r for r in pag_rows}
        # Itemizado, por participante — ORDER BY data_pagamento garante
        # que o histórico já chega ordenado cronologicamente no site,
        # sem precisar ordenar de novo em JS. data_pagamento é texto
        # "DD/MM/AAAA" — "ORDER BY data_pagamento" direto ordenaria pelo
        # DIA primeiro (string), não por ano/mês (achado real testando:
        # "10/01/2026" viria antes de "05/12/2025" mesmo sendo depois de
        # verdade). substr() remonta "AAAAMMDD" só pra ordenar certo.
        itens_rows = self.db.fetchall(
            "SELECT participante_id, valor, data_pagamento, mes_referencia "
            "FROM pagamentos WHERE bolao_id=? "
            "ORDER BY substr(data_pagamento,7,4) || substr(data_pagamento,4,2) || substr(data_pagamento,1,2), id",
            (bid,))
        itens_map = {}
        for r in itens_rows:
            itens_map.setdefault(r["participante_id"], []).append({
                "valor": float(r["valor"] or 0),
                "data": r["data_pagamento"] or "",
                "mesReferencia": r["mes_referencia"] or "",
            })
        adm_cadastrado = False; lista_part = []
        for pt in partic:
            pt_d = dict(pt); pid = pt_d["id"]
            pr   = pag_map.get(pid)
            pago = float(pr["total_pago"] or 0) if pr else 0.0
            dt_cad = pr["dt_cad"] if pr and pr["dt_cad"] else ""
            ve   = float(pt_d["valor_esperado"] or 0)
            eh_adm = bool(pt_d.get("is_adm")) or (adm_nome_low and adm_nome_low in pt_d["nome"].lower())
            if eh_adm: adm_cadastrado = True
            if eh_adm and not adm_paga:
                n_cotas=1; situacao="quitado"; valorPago=0
            else:
                n_cotas  = _cotas_de(ve, vt)
                saldo    = max(0, ve-pago)
                situacao = "quitado" if saldo<=0 else "em_andamento"
                valorPago= int(round(pago))
            tel_digits = re.sub(r"\D", "", str(pt_d.get("telefone") or ""))
            # "id" (participante_id) não vai pro documento do Firestore —
            # é usado só localmente pelo cache de fingerprint em
            # atualizar_busca_participante (ver Rodada 71).
            lista_part.append({"id":pid,"nome":pt_d["nome"],"telefone":tel_digits,
                "valorPago":valorPago,"situacao":situacao,
                "quantidadeCotas":n_cotas,"dataCadastro":dt_cad,
                "historicoPagamentos":itens_map.get(pid, []),
                "valorEsperado": None if (eh_adm and not adm_paga) else round(ve, 2),
                "cessoes": _cessoes_publicacao(self.db, pid, bd)})
        if adm_nome and not adm_paga and not adm_cadastrado:
            lista_part.append({"id":None,"nome":adm_nome,"telefone":"","valorPago":0,
                "situacao":"quitado","quantidadeCotas":1,"dataCadastro":"",
                "historicoPagamentos":[]})
        return lista_part

    def _ler_busca_hash(self, pid):
        """ler_hash_fn pra atualizar_busca_participante (ver Rodada 71),
        usando self.db — sqlite3.Row não tem .get(), por isso o helper
        em vez de um lambda inline."""
        r = self.db.fetchone("SELECT busca_sync_hash FROM participantes WHERE id=?", (pid,))
        return r["busca_sync_hash"] if r else None

    def _salvar_busca_hash(self, pid, h):
        """salvar_hash_fn correspondente a _ler_busca_hash."""
        self.db.execute("UPDATE participantes SET busca_sync_hash=? WHERE id=?", (h, pid))

    def _pub_montar_dados(self):
        try:
            return self._pub_montar_dados_impl()
        except Exception as ex:
            import traceback; traceback.print_exc()
            messagebox.showerror("Erro interno", "Erro ao montar dados do bolao:\n" + str(ex))
            return None

    def _pub_montar_dados_impl(self):
        import re as _re
        sel = self._pub_cb.get()
        if not sel:
            messagebox.showwarning("Atenção","Selecione um bolão!"); return None
        m2 = _re.search(r"\(ID:\s*(\d+)\)", sel)
        if not m2:
            messagebox.showwarning("Atenção","Selecione um bolão válido!"); return None
        bid = int(m2.group(1))
        b   = self.db.fetchone("SELECT * FROM boloes WHERE id=?", (bid,))
        if not b: return None
        bd  = dict(b)
        vt  = float(bd.get("valor_total", 0) or 0)
        if vt <= 0:
            # Mesma trava que a sincronizacao automatica do fechamento ja
            # tem (pula bolao sem valor de cota) - faltava aqui, entao
            # dava pra publicar manualmente um bolao com valorPorCota=0.
            messagebox.showwarning("Atenção",
                "Este bolão não tem valor de cota configurado. Edite o bolão e "
                "informe o valor antes de publicar.")
            return None
        return self._dados_publicacao_bolao(bid)

    def _dados_publicacao_bolao(self, bid):
        """Dados prontos pra enviar_bolao_para_site (sem diálogos), ou None
        se o bolão não existe ou não tem valor de cota."""
        b = self.db.fetchone("SELECT * FROM boloes WHERE id=?", (bid,))
        if not b: return None
        bd = dict(b)
        vt = float(bd.get("valor_total", 0) or 0)
        if vt <= 0: return None
        lista_part = self._montar_lista_part_firestore(bid, vt, bd)
        # Loteria inferida do nome do bolão
        nome_lower = bd["nome"].lower()
        if "lotofacil" in nome_lower or "lotofácil" in nome_lower:
            loteria = "lotofacil"
        elif _eh_dia_de_sorte(bd):
            loteria = "diadesorte"
        elif _eh_dupla_sena(bd):
            loteria = "duplasena"
        elif "milionaria" in nome_lower or "milionária" in nome_lower:
            loteria = "maismilionaria"
        elif "mega" in nome_lower:
            loteria = "mega"
        elif "quina" in nome_lower:
            loteria = "quina"
        elif "lotomania" in nome_lower:
            loteria = "lotomania"
        else:
            loteria = "mega"
        # Data limite: usa data do concurso do bolão ou vazia
        data_limite = bd.get("data_concurso") or ""
        if data_limite:
            try:
                from datetime import datetime as _dt2
                if "/" in data_limite:
                    data_limite = _dt2.strptime(data_limite, "%d/%m/%Y").strftime("%Y-%m-%d")
            except: pass
        return {"titulo":bd["nome"],"loteria":loteria,"valorPorCota":round(vt, 2),
                "dataLimite":data_limite,"participantes":lista_part,
                "_bolao_id":bid,"_extras":_bolao_campos_extras(self.db, bid),"_firebase_doc_id":bd.get("firebase_doc_id") or None}

    def _pub_preview(self):
        dados = self._pub_montar_dados()
        if not dados: return
        import json
        # Mostra com data formatada para leitura humana
        exibir = dict(dados)
        exibir["dataLimite"] = dados.get("dataLimiteFmt", dados["dataLimite"])
        exibir.pop("dataLimiteFmt", None)
        doc_id = _bolao_doc_id(dados["titulo"])
        preview_header = (
            "ID Firebase: " + doc_id + "\n"
            "URL: " + FIREBASE_BASE + "/" + doc_id + "\n"
            + "=" * 60 + "\n"
        )
        self._pub_txt.configure(state="normal")
        self._pub_txt.delete("1.0","end")
        self._pub_txt.insert("1.0", preview_header + json.dumps(exibir, ensure_ascii=False, indent=2))
        self._pub_txt.configure(state="disabled")

    def _pub_enviar(self):
        dados = self._pub_montar_dados()
        if not dados: return
        self.db.execute("UPDATE boloes SET publicado_hash=NULL WHERE id=?", (dados["_bolao_id"],))
        self._pub_status.configure(text="⏳ Publicando no Firebase...", fg="#aad4f5")
        self.root.update_idletasks()
        def _executar():
            try:
                resultado = enviar_bolao_para_site(
                    titulo=dados["titulo"], loteria=dados["loteria"],
                    valor_cota=dados["valorPorCota"], data_limite=dados["dataLimite"],
                    participantes=dados["participantes"],
                    doc_id_fixo=dados.get("_firebase_doc_id"),
                    extras=dados.get("_extras"))
                # Primeira publicação deste bolão: guarda o ID gerado pra
                # sempre reaproveitar dele em diante, mesmo se o nome mudar
                if resultado.get("sucesso") and not dados.get("_firebase_doc_id") and resultado.get("doc_id"):
                    self.db.execute(
                        "UPDATE boloes SET firebase_doc_id=? WHERE id=?",
                        (resultado["doc_id"], dados["_bolao_id"]))
                # Mantém busca_participante em dia (Rodada 60) — sem isso
                # o participante desse bolão não aparece na consulta por
                # telefone do site, que não lê mais "participantes" inteira.
                if resultado.get("sucesso") and resultado.get("doc_id"):
                    erros_busca = atualizar_busca_participante(
                        resultado["doc_id"], dados["titulo"], dados["loteria"],
                        dados["valorPorCota"], dados["dataLimite"], dados["participantes"],
                        ler_hash_fn=self._ler_busca_hash, salvar_hash_fn=self._salvar_busca_hash)
                    resultado["erros_busca_participante"] = erros_busca
            except Exception as ex:
                resultado = {"sucesso":False,"erro":str(ex),"status":0,"doc_id":""}
            if resultado.get("excluido_no_site"):
                # Bolão foi excluído no site: em vez de recriar o documento,
                # reflete isso localmente encerrando o bolão.
                try:
                    self.db.execute(
                        "UPDATE boloes SET encerrado=1 WHERE id=?", (dados["_bolao_id"],))
                except Exception: pass
            def _ui():
                if resultado.get("sucesso"):
                    erros_busca = resultado.get("erros_busca_participante") or []
                    if erros_busca:
                        self._pub_status.configure(
                            text=f"⚠️ Publicado, mas {len(erros_busca)} participante(s) "
                                 "não atualizaram na busca por telefone.", fg="#f39c12")
                    else:
                        self._pub_status.configure(
                            text="✅ Publicado com sucesso!", fg="#1D9E75")
                elif resultado.get("excluido_no_site"):
                    self._pub_status.configure(
                        text="⚠️ Bolão foi excluído no site — marcado como encerrado aqui.",
                        fg="#f39c12")
                    messagebox.showwarning("Bolão excluído no site",
                        "Este bolão foi excluído no site e NÃO será recriado "
                        "automaticamente.\n\nEle foi marcado como encerrado neste "
                        "programa para não tentar publicá-lo de novo.")
                else:
                    erro = resultado.get("erro") or "Erro desconhecido"
                    http_s = resultado.get("status",0)
                    if http_s == 403:
                        dica = "\n\nFirebase 403: verifique regras Firestore."
                    elif http_s == 0:
                        dica = "\n\nVerifique sua conexao."
                    else:
                        dica = ""
                    self._pub_status.configure(
                        text="\u274c Erro HTTP "+str(http_s)+": "+erro[:80], fg="#e74c3c")
                    messagebox.showerror("Erro ao publicar",
                        "Nao foi possivel publicar.\n\n"+erro+dica)
            self.root.after(0, _ui)
        import threading; threading.Thread(target=_executar, daemon=True).start()

    def _pub_sincronizar_busca_telefone(self):
        """Roda atualizar_busca_participante() pra TODOS os bolões já
        publicados (que têm firebase_doc_id), usando os dados atuais do
        banco local — é o backfill de uma vez só pra popular a coleção
        busca_participante com o que já existia antes da Rodada 60,
        sem depender de republicar bolão por bolão manualmente."""
        boloes = self.db.fetchall(
            "SELECT * FROM boloes WHERE firebase_doc_id IS NOT NULL AND firebase_doc_id != ''")
        if not boloes:
            messagebox.showinfo("Nada a sincronizar",
                "Nenhum bolão publicado ainda (nenhum tem firebase_doc_id salvo).")
            return
        if not messagebox.askyesno("Sincronizar Busca por Telefone",
            f"Isso vai atualizar a busca por telefone do site pra "
            f"{len(boloes)} bolão(ões) já publicados, usando os dados atuais "
            "do banco local. Pode demorar um pouco. Continuar?"):
            return
        self._pub_status.configure(text=f"⏳ Sincronizando {len(boloes)} bolão(ões)...", fg="#aad4f5")
        self.root.update_idletasks()

        def _executar():
            total_erros = []
            for b in boloes:
                bd = dict(b)
                bid = bd["id"]
                vt = float(bd.get("valor_total", 0) or 0)
                if vt <= 0:
                    continue  # mesma trava do _pub_montar_dados_impl
                lista_part = self._montar_lista_part_firestore(bid, vt, bd)
                nome_lower = (bd.get("nome") or "").lower()
                if "lotofacil" in nome_lower or "lotofácil" in nome_lower:
                    loteria = "lotofacil"
                elif _eh_dia_de_sorte(bd):
                    loteria = "diadesorte"
                elif _eh_dupla_sena(bd):
                    loteria = "duplasena"
                elif "milionaria" in nome_lower or "milionária" in nome_lower:
                    loteria = "maismilionaria"
                elif "quina" in nome_lower:
                    loteria = "quina"
                else:
                    loteria = "mega"
                data_limite = bd.get("data_concurso") or ""
                try:
                    if data_limite and "/" in data_limite:
                        data_limite = datetime.strptime(data_limite, "%d/%m/%Y").strftime("%Y-%m-%d")
                except Exception:
                    pass
                try:
                    erros = atualizar_busca_participante(
                        bd["firebase_doc_id"], bd["nome"], loteria, vt, data_limite, lista_part,
                        ler_hash_fn=self._ler_busca_hash, salvar_hash_fn=self._salvar_busca_hash)
                    total_erros.extend(erros)
                except Exception as ex:
                    total_erros.append(f"{bd.get('nome')}: {ex}")

            def _ui():
                if total_erros:
                    self._pub_status.configure(
                        text=f"⚠️ Sincronizado com {len(total_erros)} erro(s)", fg="#f39c12")
                    messagebox.showwarning("Sincronizado com pendências",
                        f"{len(boloes)} bolão(ões) processados, mas houve erro em "
                        f"{len(total_erros)} participante(s):\n\n" +
                        "\n".join(str(e) for e in total_erros[:20]))
                else:
                    self._pub_status.configure(
                        text="✅ Busca por telefone sincronizada!", fg="#1D9E75")
                    messagebox.showinfo("Sincronizado",
                        f"✅ {len(boloes)} bolão(ões) sincronizados com sucesso!")
            self.root.after(0, _ui)
        threading.Thread(target=_executar, daemon=True).start()

    def _pub_remover(self):
        dados = self._pub_montar_dados()
        if not dados: return
        if not messagebox.askyesno("Confirmar",
            f"Remover o bolão '{dados['titulo']}' do site?\n\n"
            f"O documento será excluído do Firebase."):
            return
        self._pub_status.configure(text="⏳ Removendo...", fg="#aad4f5")
        self.root.update()
        resultado = remover_bolao_do_site(dados["titulo"], doc_id_fixo=dados.get("_firebase_doc_id"))
        if resultado["sucesso"]:
            try:
                self.db.execute(
                    "UPDATE boloes SET encerrado=1 WHERE id=?", (dados["_bolao_id"],))
            except Exception: pass
            self._pub_status.configure(
                text="✅ Bolão removido do site com sucesso!", fg="#1D9E75")
        else:
            self._pub_status.configure(
                text=f"❌ Erro: {resultado['erro']}", fg="#e74c3c")
            messagebox.showerror("Erro ao remover", resultado["erro"])


    # ════════════════════════════════════════════════════════════
    #  [SINCRONIZAÇÃO — Firebase participantes_pendentes — REMOVIDA]
    #  Nada mais escreve na coleção participantes_pendentes desde que o
    #  site parou de usar esse fluxo — a fila nunca recebia nada, então
    #  "Sincronizar Participantes" nunca tinha o que mostrar. A limpeza
    #  de pagamentos órfãos (_sinc_limpar_orfaos, logo abaixo) é
    #  independente disso e continua — só mudou de lugar na tela
    #  (agora é um botão em "📋 Histórico").
    # ════════════════════════════════════════════════════════════
    def _sinc_limpar_orfaos(self):
        orfaos = self.db.fetchall("""
            SELECT pg.id as pag_id, pg.participante_id, pg.bolao_id,
                   pg.valor, pg.data_pagamento, pg.mes_referencia, pg.depositado,
                   COALESCE(pt.nome,'(removido)') as nome_part,
                   pt.ativo as part_ativo, b.nome as bolao_nome
            FROM pagamentos pg
            LEFT JOIN participantes pt ON pg.participante_id=pt.id
            LEFT JOIN boloes b ON pg.bolao_id=b.id
            WHERE pt.id IS NULL OR pt.ativo=0
            ORDER BY pg.data_pagamento DESC""")
        if not orfaos:
            messagebox.showinfo("Pagamentos Orfaos","Nenhum pagamento orfao encontrado."); return
        win = tk.Toplevel(self.root)
        win.title("Diagnostico de Pagamentos Orfaos")
        win.geometry("920x540"); win.configure(bg=CORES["bg_frame"])
        win.grab_set(); win.lift()
        hdr = tk.Frame(win, bg="#1a3a5a", padx=12, pady=8); hdr.pack(fill="x")
        tk.Label(hdr, text=str(len(orfaos))+" pagamento(s) vinculados a participantes inativos/removidos",
                 bg="#1a3a5a", fg="white", font=("Arial",10,"bold")).pack(anchor="w")
        tk.Label(hdr, text="Amarelo=inativo (regularizavel)  |  Laranja=removido do banco",
                 bg="#1a3a5a", fg="#aad4f5", font=("Arial",8)).pack(anchor="w")
        fr_t = tk.Frame(win, bg=CORES["bg_frame"]); fr_t.pack(fill="both",expand=True,padx=12,pady=8)
        cols_o = {"Participante":210,"Bolao":160,"Data":90,"Mes":80,"Valor":90,"Dep.":70,"Situacao":160}
        tv = ttk.Treeview(fr_t, columns=list(cols_o.keys()), show="headings",
                          selectmode="extended", height=13)
        for col,w in cols_o.items():
            tv.heading(col,text=col); tv.column(col,width=w,minwidth=w)
        vsb = ttk.Scrollbar(fr_t,orient="vertical",command=tv.yview)
        tv.configure(yscrollcommand=vsb.set); vsb.pack(side="right",fill="y"); tv.pack(fill="both",expand=True)
        tv.tag_configure("removido",background="#fde8d8")
        tv.tag_configure("inativo", background="#fff9c4")
        for o in orfaos:
            tag = "removido" if o["part_ativo"] is None else "inativo"
            sit = "REMOVIDO" if o["part_ativo"] is None else "Inativo"
            dep = "Sim" if o["depositado"] else "Nao"
            vf  = "R$ "+"{:.2f}".format(float(o["valor"] or 0)).replace(".",",")
            tv.insert("","end",iid=str(o["pag_id"]),tags=(tag,),values=(
                o["nome_part"],o["bolao_nome"] or "—",
                o["data_pagamento"] or "—",o["mes_referencia"] or "—",vf,dep,sit))
        bf = tk.Frame(win,bg=CORES["bg_frame"]); bf.pack(fill="x",padx=12,pady=6)
        def sel_todos(): tv.selection_set(tv.get_children())
        def des_todos(): tv.selection_remove(tv.get_children())
        def regularizar():
            sel = tv.selection()
            if len(sel)!=1:
                messagebox.showwarning("Atencao","Selecione exatamente 1 pagamento."); return
            pag_id = int(sel[0])
            pag = self.db.fetchone("SELECT * FROM pagamentos WHERE id=?", (pag_id,))
            if not pag: return
            pt_in = self.db.fetchone("SELECT nome FROM participantes WHERE id=?", (pag["participante_id"],))
            nome_in = (pt_in["nome"] if pt_in else "").strip()
            ativos = self.db.fetchall(
                "SELECT id,nome FROM participantes WHERE bolao_id=? AND ativo=1 ORDER BY nome",
                (pag["bolao_id"],))
            if not ativos:
                messagebox.showwarning("Sem ativos","Nenhum participante ativo neste bolao."); return
            w2 = tk.Toplevel(win); w2.title("Regularizar"); w2.geometry("480x220")
            w2.configure(bg=CORES["bg_section"]); w2.grab_set(); w2.lift()
            tk.Label(w2,text="Vincular pagamento ao participante ATIVO:",
                     bg=CORES["bg_section"],fg=CORES["fg_label"],
                     font=("Arial",9,"bold")).pack(pady=(14,4),padx=16,anchor="w")
            vf2 = "R$ "+"{:.2f}".format(float(pag["valor"] or 0)).replace(".",",")
            tk.Label(w2,text="Pagamento: "+(pag["data_pagamento"] or "")+" — "+vf2+
                     " | Atual: "+(nome_in or "removido"),
                     bg=CORES["bg_section"],fg="#888",font=("Arial",8),wraplength=440).pack(padx=16,anchor="w")
            tk.Label(w2,text="Vincular a:",bg=CORES["bg_section"],
                     fg=CORES["fg_label"],font=("Arial",9,"bold")).pack(pady=(8,2),padx=16,anchor="w")
            import unicodedata as _ud, re as _re3
            def norm2(s):
                s=_ud.normalize("NFD",s)
                return "".join(ch for ch in s if _ud.category(ch)!="Mn").lower()
            nomes_at = [r["nome"]+" (ID: "+str(r["id"])+")" for r in ativos]
            cb2 = ttk.Combobox(w2,values=nomes_at,width=46,font=("Arial",9),state="readonly")
            cb2.pack(padx=16,pady=4)
            if nome_in:
                melhor = max(ativos,key=lambda r:len(set(norm2(nome_in).split())&set(norm2(r["nome"]).split())),default=None)
                if melhor: cb2.set(melhor["nome"]+" (ID: "+str(melhor["id"])+")")
            def confirmar():
                m3 = _re3.search(r"\(ID: (\d+)\)",cb2.get())
                if not m3: messagebox.showwarning("Atencao","Selecione um participante!"); return
                self.db.execute("UPDATE pagamentos SET participante_id=? WHERE id=?",(int(m3.group(1)),pag_id))
                messagebox.showinfo("OK","Pagamento regularizado!")
                w2.destroy(); win.destroy(); self._refresh_all(); self._sinc_limpar_orfaos()
            bf2 = tk.Frame(w2,bg=CORES["bg_section"]); bf2.pack(pady=10)
            btn(bf2,"Vincular",CORES["btn_verde"],confirmar,width=14).pack(side="left",padx=6)
            btn(bf2,"Cancelar",CORES["btn_cinza"],w2.destroy,width=10).pack(side="left",padx=6)
        def excluir_sel():
            sel = tv.selection()
            if not sel: messagebox.showwarning("Atencao","Selecione ao menos um!"); return
            total = sum(float(tv.item(s,"values")[4].replace("R$ ","").replace(",",".")) for s in sel)
            if messagebox.askyesno("Confirmar",
                str(len(sel))+" pagamento(s) serao excluidos.\nTotal: R$ "+
                "{:.2f}".format(total)+"\n\nEsta acao nao pode ser desfeita."):
                for pid2 in sel:
                    self.db.execute("DELETE FROM pagamentos WHERE id=?",(int(pid2),))
                messagebox.showinfo("Concluido",str(len(sel))+" pagamento(s) excluido(s).")
                win.destroy(); self._refresh_all()
        btn(bf,"Selecionar Todos",CORES["btn_cinza"],sel_todos,width=16).pack(side="left",padx=4)
        btn(bf,"Desmarcar Todos",CORES["btn_cinza"],des_todos,width=16).pack(side="left",padx=4)
        btn(bf,"Regularizar (1 sel.)",CORES["btn_verde"],regularizar,width=20).pack(side="left",padx=4)
        btn(bf,"Excluir Selecionados",CORES["btn_vermelho"],excluir_sel,width=20).pack(side="left",padx=4)
        btn(bf,"Fechar",CORES["btn_azul"],win.destroy,width=10).pack(side="right",padx=4)

    def _build_bkp(self):
        p = self.tab_bkp
        sa=section(p,"AÇÕES PRINCIPAIS"); sa.pack(fill="x",padx=20,pady=(16,8))
        row=tk.Frame(sa,bg=CORES["bg_section"]); row.pack(pady=6)
        btn(row,"💾 Backup Manual",CORES["btn_verde"],self._bkp_manual,width=20).pack(side="left",padx=6)
        btn(row,"📋 Listar Backups",CORES["btn_azul"],self._bkp_listar,width=18).pack(side="left",padx=6)
        btn(row,"📂 Importar Backup",CORES["btn_roxo"],self._bkp_importar,width=18).pack(side="left",padx=6)

        sl=section(p,"BACKUPS DISPONÍVEIS"); sl.pack(fill="both",expand=True,padx=20,pady=8)
        cols={"Nome":300,"Tipo":100,"Data/Hora":160,"Tamanho":100}
        fr,self.bkp_tree=make_tree(sl,cols,height=12); fr.pack(fill="both",expand=True)

        bf=tk.Frame(p,bg=CORES["bg_frame"]); bf.pack(fill="x",padx=20,pady=8)
        btn(bf,"♻ Restaurar Backup",CORES["btn_laranja"],self._bkp_restaurar,width=22).pack(side="left",padx=4)
        btn(bf,"🗑 Excluir Backup",CORES["btn_vermelho"],self._bkp_excluir,width=20).pack(side="left",padx=4)

        # ── Backup fora da máquina — antes só existia local; se o
        # computador quebrar/for perdido, o histórico financeiro some
        # junto. Sobe pro Firebase Storage (mesmo projeto/login já usado
        # em todo o resto do sistema). Também roda sozinho ao fechar o
        # app (ver _on_close, "Etapa 3/3"); aqui é o jeito manual, sob
        # demanda, sem precisar fechar o sistema pra isso. ───────────
        sn = section(p,"☁ BACKUP NA NUVEM"); sn.pack(fill="both",expand=True,padx=20,pady=8)
        rown = tk.Frame(sn,bg=CORES["bg_section"]); rown.pack(fill="x",pady=(0,6))
        btn(rown,"☁ Enviar Backup Agora",CORES["btn_teal"],self._bkp_nuvem_enviar,width=20).pack(side="left",padx=(0,6))
        btn(rown,"🔄 Atualizar Lista",CORES["btn_azul"],self._bkp_nuvem_listar,width=16).pack(side="left",padx=6)
        self._bkp_nuvem_status = tk.Label(rown, text="", bg=CORES["bg_section"],
            fg="#888", font=("Arial",8,"italic"))
        self._bkp_nuvem_status.pack(side="left", padx=8)
        cols_n = {"Nome":260,"Enviado em":180,"Tamanho":110}
        frn, self.bkp_nuvem_tree = make_tree(sn, cols_n, height=6)
        frn.pack(fill="both", expand=True)

        si=section(p,"INFO DO SISTEMA"); si.pack(fill="x",padx=20,pady=(0,16))
        self._bkp_info=tk.Label(si,text="",bg=CORES["bg_section"],fg=CORES["fg_label"],
                                 font=("Arial",9),justify="left")
        self._bkp_info.pack(anchor="w")
        self._bkp_listar()

    def _bkp_atualizar_info(self):
        bkps=self.bkp.listar()
        db_size=os.path.getsize(DB_FILE)/1024/1024 if os.path.exists(DB_FILE) else 0
        db_mtime=""
        if os.path.exists(DB_FILE):
            db_mtime=datetime.fromtimestamp(os.path.getmtime(DB_FILE)).strftime("%d/%m/%Y %H:%M")
        tot_kb=sum(os.path.getsize(b["path"]) for b in bkps)/1024
        self._bkp_info.configure(text=(
            f"Backups manuais: {sum(1 for b in bkps if b['tipo']=='Manual')}   |   "
            f"Automáticos: {sum(1 for b in bkps if b['tipo']=='Automático')}   |   "
            f"Total: {len(bkps)}   |   Espaço: {tot_kb:.2f} KB\n"
            f"BD atual: {db_size:.2f} MB   |   Última modificação: {db_mtime}\n"
            f"⚠ Faça backups regulares!"))

    def _bkp_listar(self):
        self.bkp_tree.delete(*self.bkp_tree.get_children())
        for b in self.bkp.listar():
            self.bkp_tree.insert("","end",iid=b["path"],values=(b["nome"],b["tipo"],b["data"],b["tamanho"]))
        self._bkp_atualizar_info()

    def _bkp_manual(self):
        dest=self.bkp.fazer_backup(auto=False)
        messagebox.showinfo("Backup Feito",f"Salvo em:\n{dest}"); self._bkp_listar()

    def _bkp_importar(self):
        path=filedialog.askopenfilename(title="Selecionar backup",
             filetypes=[("SQLite DB","*.db"),("Todos","*.*")])
        if not path: return
        dest=os.path.join(BACKUP_DIR,f"importado_{os.path.basename(path)}")
        shutil.copy2(path,dest)
        messagebox.showinfo("Importado","Backup importado!"); self._bkp_listar()

    def _bkp_restaurar(self):
        sel=self.bkp_tree.selection()
        if not sel: messagebox.showwarning("Atenção","Selecione um backup!"); return
        if messagebox.askyesno("Confirmar",
            "Restaurar este backup?\nOS DADOS ATUAIS SERÃO SUBSTITUÍDOS.\nO sistema será encerrado."):
            self.bkp.fazer_backup(auto=False)
            self.bkp.restaurar(sel[0])
            messagebox.showinfo("Restaurado","Reinicie o sistema."); self.root.destroy()

    def _bkp_excluir(self):
        sel=self.bkp_tree.selection()
        if not sel: messagebox.showwarning("Atenção","Selecione um backup!"); return
        if messagebox.askyesno("Confirmar","Excluir este backup?"):
            os.remove(sel[0]); self._bkp_listar()

    def _bkp_nuvem_enviar(self):
        """Faz um backup local novo (garante que a cópia enviada está
        atualizada) e sobe pro Firebase Storage, em background pra não
        travar a janela."""
        import threading
        self._bkp_nuvem_status.configure(text="⏳ Enviando...", fg="#aad4f5")
        def _run():
            try:
                dest = self.bkp.fazer_backup(auto=False)
                enviar_backup_para_nuvem(dest)
                _limpar_backups_nuvem()
                def _ok():
                    self._bkp_nuvem_status.configure(text="✅ Backup enviado!", fg="#1D9E75")
                    self._bkp_listar()
                    self._bkp_nuvem_listar()
                self.root.after(0, _ok)
            except Exception as ex:
                msg = str(ex)[:90]
                self.root.after(0, lambda: self._bkp_nuvem_status.configure(
                    text="❌ Erro: "+msg, fg="#ff6b6b"))
        threading.Thread(target=_run, daemon=True).start()

    def _bkp_nuvem_listar(self):
        """Lista os backups já enviados ao Firebase Storage."""
        import threading
        self._bkp_nuvem_status.configure(text="⏳ Consultando...", fg="#aad4f5")
        def _run():
            try:
                itens = listar_backups_nuvem()
                def _ok():
                    self.bkp_nuvem_tree.delete(*self.bkp_nuvem_tree.get_children())
                    for it in itens:
                        nome = (it.get("name") or "").replace("backups/", "", 1)
                        criado = (it.get("timeCreated") or "")[:19].replace("T", " ")
                        tam_kb = int(it.get("size") or 0) / 1024
                        self.bkp_nuvem_tree.insert("", "end", values=(
                            nome, criado, f"{tam_kb:.1f} KB"))
                    self._bkp_nuvem_status.configure(
                        text=f"{len(itens)} backup(s) na nuvem", fg="#888")
                self.root.after(0, _ok)
            except Exception as ex:
                msg = str(ex)[:90]
                self.root.after(0, lambda: self._bkp_nuvem_status.configure(
                    text="❌ Erro ao listar: "+msg, fg="#ff6b6b"))
        threading.Thread(target=_run, daemon=True).start()

    # ════════════════════════════════════════════════════════════
    #  LOG DE ALTERAÇÕES — auditoria das ações destrutivas
    #  (excluir participante/premiação/movimento/bolão, unificar
    #  duplicados — ver self._log()). Antes não existia nenhum rastro
    #  depois da caixinha de confirmação.
    # ════════════════════════════════════════════════════════════
    def _build_log(self):
        p = self.tab_log
        tk.Label(p,text="📜 LOG DE ALTERAÇÕES",bg=CORES["bg_frame"],
                 fg=CORES["fg_title"],font=("Arial",12,"bold")).pack(pady=(14,4))
        tk.Label(p,text="Registro de exclusões e unificações — ações que não têm como desfazer sozinhas.",
                 bg=CORES["bg_frame"],fg="#555",font=("Arial",9)).pack()

        top = tk.Frame(p, bg=CORES["bg_frame"]); top.pack(fill="x", padx=20, pady=10)
        btn(top, "🔄 Atualizar", CORES["btn_azul"], self._log_load, width=14).pack(side="left", padx=4)

        tk.Label(top, text="  Buscar:", bg=CORES["bg_frame"], fg=CORES["fg_label"],
                 font=("Arial",9,"bold")).pack(side="left", padx=(12,4))
        self._log_busca_var = tk.StringVar()
        e_busca = entry(top, width=30, textvariable=self._log_busca_var)
        e_busca.pack(side="left", padx=4)
        self._log_busca_var.trace_add("write", lambda *a: self._log_load())

        sec = section(p, "HISTÓRICO — MAIS RECENTES PRIMEIRO")
        sec.pack(fill="both", expand=True, padx=20, pady=(0,14))
        cols = {"Data/Hora":150,"Ação":260,"Detalhes":420}
        fr, self.log_tree = make_tree(sec, cols, height=18)
        fr.pack(fill="both", expand=True)
        self._log_load()

    def _log_load(self):
        termo = _sem_acento(self._log_busca_var.get()) if hasattr(self,"_log_busca_var") else ""
        self.log_tree.delete(*self.log_tree.get_children())
        rows = self.db.fetchall("SELECT * FROM log_auditoria ORDER BY id DESC LIMIT 500")
        for r in rows:
            if termo and termo not in _sem_acento(r["acao"]) and termo not in _sem_acento(r["detalhes"]):
                continue
            self.log_tree.insert("", "end", values=(
                r["data_hora"] or "-", r["acao"] or "-", r["detalhes"] or "-"))

    # ════════════════════════════════════════════════════════════
    #  GERENCIAR BOLÕES  ← CORRIGIDO
    # ════════════════════════════════════════════════════════════
    def _gerenciar_boloes(self):
        """Único lugar do sistema pra encerrar/reativar um bolão (Rodada
        97) — antes esses botões viviam soltos em 2 cabeçalhos diferentes
        (Visão Geral e Bolão Selecionado), sempre os dois visíveis juntos
        sem refletir o estado real do bolão selecionado (achado real do
        usuário: "vou em vários botões... encerrar e reativar ficam
        sempre disponíveis"). Aqui a coluna "Situação" mostra o estado
        de cada bolão objetivamente, e um botão SÓ troca de nome/cor
        conforme a seleção: "🔒 Encerrar" quando o bolão está ativo,
        "🔓 Reativar" quando já está encerrado — nunca os dois juntos."""
        win=tk.Toplevel(self.root)
        win.title("Gerenciar Bolões")
        win.geometry("1040x520")
        win.configure(bg=CORES["bg_section"])
        win.grab_set()

        tk.Label(win,text="GERENCIAMENTO DE BOLÕES",bg=CORES["bg_section"],
                 fg=CORES["fg_title"],font=("Arial",13,"bold")).pack(pady=10)

        cols={"ID":50,"Nome":200,"Loteria":110,"Início":90,
              "Part.":60,"Valor Total":110,"Parcela":100,"Situação":100,
              "Padrão":80,"ADM":110}
        fr,tree=make_tree(win,cols,height=14)
        fr.pack(fill="both",expand=True,padx=10,pady=4)
        tree.tag_configure("encerrado", foreground="#b91c1c")

        def carregar(manter_sel=None):
            tree.delete(*tree.get_children())
            rows=self.db.fetchall("SELECT * FROM boloes ORDER BY id")
            for b in rows:
                bd=dict(b)
                adm_info=(f"{bd.get('adm_nome','')} ({'Paga' if bd.get('adm_paga') else 'Não paga'})"
                          if bd.get("adm_nome") else "Não config.")
                situacao = "🔴 Encerrado" if bd.get("encerrado") else "🟢 Ativo"
                tree.insert("","end",iid=str(bd["id"]),values=(
                    bd["id"],bd["nome"],bd.get("loteria","Mega-Sena"),bd["data_inicio"],
                    bd["num_participantes"],fmt_brl(bd["valor_total"]),
                    fmt_brl(bd["valor_parcela"]),situacao,bd["status"],adm_info),
                    tags=("encerrado",) if bd.get("encerrado") else ())
            if manter_sel is not None and tree.exists(str(manter_sel)):
                tree.selection_set(str(manter_sel))
            _atualizar_botao_toggle()

        bf=tk.Frame(win,bg=CORES["bg_section"]); bf.pack(pady=10)

        def selecionar():
            sel=tree.selection()
            if not sel: messagebox.showwarning("Atenção","Selecione um bolão!"); return
            bid=int(sel[0])
            b=self.db.fetchone("SELECT encerrado FROM boloes WHERE id=?",(bid,))
            if b and b["encerrado"]:
                messagebox.showwarning("Bolão encerrado",
                    "Este bolão está encerrado — reative-o primeiro\n"
                    "(botão 🔓 Reativar aqui mesmo) pra poder selecioná-lo."); return
            self.db.execute("UPDATE boloes SET status='INATIVO'")
            self.db.execute("UPDATE boloes SET status='ATIVO' WHERE id=?",(bid,))
            self.bid.set(bid)
            self._load_boloes_combo(); self._refresh_all(); carregar(bid)

        def editar():
            sel=tree.selection()
            if not sel: messagebox.showwarning("Atenção","Selecione um bolão!"); return
            bid=int(sel[0])
            b=self.db.fetchone("SELECT * FROM boloes WHERE id=?",(bid,))
            win.destroy()
            self._form_bolao(dict(b))

        def alternar_encerrado():
            sel=tree.selection()
            if not sel: messagebox.showwarning("Atenção","Selecione um bolão!"); return
            bid=int(sel[0])
            b=self.db.fetchone("SELECT nome, encerrado FROM boloes WHERE id=?",(bid,))
            if not b: return
            vai_encerrar = not b["encerrado"]
            if vai_encerrar:
                ok = messagebox.askyesno("Encerrar Bolão",
                    "Encerrar o bolão '" + b["nome"] + "'?\n\n"
                    "Ele desaparecerá das listas de seleção.\n"
                    "Você pode reativá-lo aqui mesmo, a qualquer momento.")
            else:
                ok = messagebox.askyesno("Reativar Bolão",
                    "Reativar o bolão '" + b["nome"] + "'?\n\n"
                    "Ele voltará a aparecer em todas as listas de seleção.")
            if not ok: return
            self.db.execute("UPDATE boloes SET encerrado=? WHERE id=?",
                             (1 if vai_encerrar else 0, bid))
            carregar(bid)
            self._load_boloes_combo(); self._refresh_all()
            messagebox.showinfo(
                "Encerrado" if vai_encerrar else "Reativado",
                "Bolão '" + b["nome"] + "' " + ("encerrado." if vai_encerrar else "reativado."))

        def excluir():
            sel=tree.selection()
            if not sel: messagebox.showwarning("Atenção","Selecione um bolão!"); return
            bid=int(sel[0])
            b=self.db.fetchone("SELECT nome FROM boloes WHERE id=?",(bid,))
            if messagebox.askyesno("Confirmar",f"Excluir '{b['nome']}'? TUDO será apagado!"):
                n_pag = self.db.fetchone("SELECT COUNT(*) as n FROM pagamentos WHERE bolao_id=?",(bid,))["n"]
                n_part = self.db.fetchone("SELECT COUNT(*) as n FROM participantes WHERE bolao_id=?",(bid,))["n"]
                for tbl in ["pagamentos","participantes","premiacoes","reserva_caixa",
                            "saques_emergenciais","taxa_adm","boloes"]:
                    if tbl=="boloes":
                        self.db.execute("DELETE FROM boloes WHERE id=?",(bid,))
                    else:
                        self.db.execute(f"DELETE FROM {tbl} WHERE bolao_id=?",(bid,))
                self._log("Excluir BOLÃO (ação irreversível maior)",
                    f"{b['nome']} (ID {bid}) — {n_part} participante(s), {n_pag} pagamento(s) apagados junto")
                carregar(); self._load_boloes_combo()

        def config_adm():
            sel=tree.selection()
            if not sel: messagebox.showwarning("Atenção","Selecione um bolão!"); return
            bid=int(sel[0])
            b=self.db.fetchone("SELECT * FROM boloes WHERE id=?",(bid,))
            bd=dict(b)
            self._config_adm_win(bid,bd,lambda: carregar(bid))

        btn(bf,"🎯 Selecionar",CORES["btn_verde"],selecionar,width=14).pack(side="left",padx=4)
        btn(bf,"✏ Editar",CORES["btn_laranja"],editar,width=14).pack(side="left",padx=4)
        btn_toggle = btn(bf,"🔒 Encerrar",CORES["btn_vermelho"],alternar_encerrado,width=14)
        btn_toggle.pack(side="left",padx=4)
        btn(bf,"🗑 Excluir",CORES["btn_vermelho"],excluir,width=14).pack(side="left",padx=4)
        btn(bf,"👤 Config. ADM",CORES["btn_roxo"],config_adm,width=16).pack(side="left",padx=4)
        btn(bf,"❌ Fechar",CORES["btn_cinza"],win.destroy,width=12).pack(side="left",padx=4)

        def _atualizar_botao_toggle(event=None):
            sel=tree.selection()
            if not sel:
                btn_toggle.configure(text="🔒 Encerrar", bg=CORES["btn_vermelho"],
                                      activebackground=CORES["btn_vermelho"])
                return
            bid=int(sel[0])
            b=self.db.fetchone("SELECT encerrado FROM boloes WHERE id=?",(bid,))
            if not b: return
            if b["encerrado"]:
                btn_toggle.configure(text="🔓 Reativar", bg=CORES["btn_verde"],
                                      activebackground=CORES["btn_verde"])
            else:
                btn_toggle.configure(text="🔒 Encerrar", bg=CORES["btn_vermelho"],
                                      activebackground=CORES["btn_vermelho"])
        tree.bind("<<TreeviewSelect>>", _atualizar_botao_toggle)
        carregar()

    def _config_adm_win(self, bid, bd, on_save=None):
        """Configura o ADM do bolão: nome e se paga ou não."""
        win=tk.Toplevel(self.root)
        win.title("Configurar ADM do Bolão")
        win.geometry("460x280")
        win.configure(bg=CORES["bg_section"])
        win.grab_set()
        tk.Label(win,text="CONFIGURAÇÃO DO ADMINISTRADOR",bg=CORES["bg_section"],
                 fg=CORES["fg_title"],font=("Arial",12,"bold")).pack(pady=12)
        tk.Label(win,text="Esta configuração é interna. Não aparece explicitamente nos relatórios.",
                 bg=CORES["bg_section"],fg="#888",font=("Arial",8,"italic")).pack()

        form=tk.Frame(win,bg=CORES["bg_section"],padx=30); form.pack(fill="both",expand=True,pady=10)
        form.columnconfigure(0,weight=1)

        tk.Label(form,text="Nome do ADM (seu nome no bolão):",bg=CORES["bg_section"],
                 font=("Arial",9,"bold"),fg=CORES["fg_label"]).grid(row=0,column=0,sticky="w",pady=(8,0))
        adm_nome_e=entry(form,width=38)
        adm_nome_e.insert(0,bd.get("adm_nome",""))
        adm_nome_e.grid(row=1,column=0,sticky="ew")

        paga_var=tk.IntVar(value=int(bd.get("adm_paga",0)))
        tk.Label(form,text="O ADM participa pagando as parcelas?",bg=CORES["bg_section"],
                 font=("Arial",9,"bold"),fg=CORES["fg_label"]).grid(row=2,column=0,sticky="w",pady=(16,4))
        pf=tk.Frame(form,bg=CORES["bg_section"]); pf.grid(row=3,column=0,sticky="w")
        tk.Radiobutton(pf,text="✅ Sim, pago normalmente",variable=paga_var,value=1,
                       bg=CORES["bg_section"],font=("Arial",9)).pack(side="left",padx=8)
        tk.Radiobutton(pf,text="❌ Não, sou isento",variable=paga_var,value=0,
                       bg=CORES["bg_section"],font=("Arial",9)).pack(side="left")

        tk.Label(form,text="Obs: se 'Não pago', você aparece como Quitado nos relatórios\n"
                           "e o nº de pagantes é calculado sem você.",
                 bg=CORES["bg_section"],fg="#888",font=("Arial",8,"italic")).grid(
            row=4,column=0,sticky="w",pady=4)

        def salvar():
            nome=adm_nome_e.get().strip()
            paga=paga_var.get()
            self.db.execute("UPDATE boloes SET adm_nome=?,adm_paga=? WHERE id=?",
                            (nome,paga,bid))
            # Marcar participante com esse nome como is_adm
            if nome:
                self.db.execute("UPDATE participantes SET is_adm=0 WHERE bolao_id=?",(bid,))
                self.db.execute(
                    "UPDATE participantes SET is_adm=1 WHERE bolao_id=? AND LOWER(nome) LIKE LOWER(?)",
                    (bid,f"%{nome}%"))
            messagebox.showinfo("Salvo","Configuração ADM salva!")
            if on_save: on_save()
            win.destroy()

        btn(form,"💾 SALVAR",CORES["btn_verde"],salvar,width=16).grid(row=5,column=0,pady=14,sticky="e")

    # ════════════════════════════════════════════════════════════
    #  CRIAR / EDITAR BOLÃO
    # ════════════════════════════════════════════════════════════
    def _novo_bolao(self):
        self._form_bolao(None)

    def _form_bolao(self, bd):
        win=tk.Toplevel(self.root)
        win.title("Criar Novo Bolão" if not bd else "Editar Bolão")
        # v9.0: na criação, a coluna da direita é a participação do ADM
        win.geometry("540x560" if bd else "960x580")
        win.configure(bg=CORES["bg_section"])
        win.grab_set()

        tk.Label(win,text="CRIAR NOVO BOLÃO" if not bd else "EDITAR BOLÃO",
                 bg=CORES["bg_section"],fg=CORES["fg_title"],font=("Arial",13,"bold")).pack(pady=12)
        corpo=tk.Frame(win,bg=CORES["bg_section"]); corpo.pack(fill="both",expand=True)
        form=tk.Frame(corpo,bg=CORES["bg_section"],padx=30); form.pack(side="left",fill="both",expand=True)
        form.columnconfigure(0,weight=1)

        def rf(r,label,default=""):
            tk.Label(form,text=label,bg=CORES["bg_section"],fg=CORES["fg_label"],
                     font=("Arial",9,"bold")).grid(row=r,column=0,sticky="w",pady=(8,0))
            w=entry(form,width=52)
            if default: w.insert(0,str(default))
            w.grid(row=r+1,column=0,sticky="ew"); return w

        nome_e  = rf(0,"Nome do Bolão:",         bd["nome"]        if bd else "")
        tk.Label(form,text="Loteria:",bg=CORES["bg_section"],fg=CORES["fg_label"],
                 font=("Arial",9,"bold")).grid(row=2,column=0,sticky="w",pady=(8,0))
        lot_var=tk.StringVar(value=bd.get("loteria","Mega-Sena") if bd else "Mega-Sena")
        ttk.Combobox(form,textvariable=lot_var,values=LOTERIAS,state="readonly",
                     width=28,font=("Arial",9)).grid(row=3,column=0,sticky="w")
        data_e  = rf(4,"Data de Início (DD/MM/AAAA):", bd["data_inicio"] if bd else date.today().strftime("%d/%m/%Y"))
        npart_e = rf(6,"Número de Participantes (total de cotas):", bd["num_participantes"] if bd else "")
        vtot_e  = rf(8,"Valor Total por Participante (R$):",
                     f"{bd['valor_total']:.2f}".replace(".",",") if bd else "")
        vpar_e  = rf(10,"Valor de Cada Parcela (R$):",
                     f"{bd['valor_parcela']:.2f}".replace(".",",") if bd else "")
        tk.Label(form,text="Descrição/Observações:",bg=CORES["bg_section"],fg=CORES["fg_label"],
                 font=("Arial",9,"bold")).grid(row=12,column=0,sticky="w",pady=(8,0))
        desc_t=tk.Text(form,height=3,width=52,relief="solid",bd=1,font=("Arial",9))
        if bd and bd.get("descricao"): desc_t.insert("1.0",bd["descricao"])
        desc_t.grid(row=13,column=0,sticky="ew")

        ler_adm = None if bd else self._form_bolao_adm(corpo, npart_e, vtot_e, vpar_e)

        def salvar():
            nome=nome_e.get().strip()
            if not nome: messagebox.showwarning("Atenção","Informe o nome!"); return
            try:
                npart=int(npart_e.get())
                vtot=to_float(vtot_e.get())
                vpar=to_float(vpar_e.get())
            except:
                messagebox.showwarning("Atenção","Valores numéricos inválidos!"); return
            desc=desc_t.get("1.0","end").strip()
            lot=lot_var.get()
            di=data_e.get().strip()
            if bd:
                self.db.execute(
                    "UPDATE boloes SET nome=?,loteria=?,data_inicio=?,num_participantes=?,"
                    "valor_total=?,valor_parcela=?,descricao=? WHERE id=?",
                    (nome,lot,di,npart,vtot,vpar,desc,bd["id"]))
                messagebox.showinfo("Sucesso","Bolão atualizado!")
            else:
                ok, adm = ler_adm(npart, vtot)
                if not ok: return
                try:
                    new_id=_criar_bolao(self.db.conn, {
                        "nome":nome,"loteria":lot,"data_inicio":di,"num_participantes":npart,
                        "valor_total":vtot,"valor_parcela":vpar,"descricao":desc}, adm)
                except Exception as ex:
                    messagebox.showerror("Erro",f"O bolão não foi criado (nada foi gravado):\n{ex}"); return
                self.bid.set(new_id)
                if not adm:
                    resumo="Você não participa deste bolão."
                elif not adm["paga"]:
                    resumo=f"👑 {adm['nome']} participa como administrador isento."
                else:
                    resumo=f"👑 {adm['nome']} já está incluído: {adm['cotas']} cota(s), {fmt_brl(adm['cotas']*vtot)}.\n"
                    resumo+=(f"Pagamento registrado: {fmt_brl(adm['valor_pago'])}." if adm["valor_pago"]>0
                             else "Nenhum pagamento registrado ainda.")
                messagebox.showinfo("Sucesso","Novo bolão criado e ativado!\n\n"+resumo)
            win.destroy()
            self._load_boloes_combo()
            self._refresh_all()

        bf=tk.Frame(form,bg=CORES["bg_section"])
        bf.grid(row=20,column=0,sticky="e",pady=16)
        btn(bf,"💾 SALVAR BOLÃO",CORES["btn_verde"],salvar,width=18).pack(side="left",padx=6)
        btn(bf,"❌ CANCELAR",CORES["btn_cinza"],win.destroy,width=14).pack(side="left")

    def _form_bolao_adm(self, pai, npart_e, vtot_e, vpar_e):
        """v9.0: "Minha participação" na criação do bolão — antes era
        preciso criar, abrir Gerenciar Bolões > Config. ADM e, se pagasse,
        ainda se cadastrar como participante. Devolve ler(npart, vtot) ->
        (ok, adm) no formato de _criar_bolao; ok=False já avisou o erro."""
        bg=CORES["bg_section"]
        sug=_sugestao_adm(self.db)
        sec=section(pai,"👑 MINHA PARTICIPAÇÃO (ADMINISTRADOR)",pady=10)
        sec.pack(side="left",fill="both",expand=True,padx=(0,24),pady=(4,20))

        modo=tk.StringVar(value=("paga" if sug["paga"] else "isento") if sug["nome"] else "nao")
        for val,txt in (("isento","Participo sem pagar (isento)"),
                        ("paga","Participo pagando as parcelas"),
                        ("nao","Não participo deste bolão")):
            tk.Radiobutton(sec,text=txt,variable=modo,value=val,bg=bg,activebackground=bg,
                           font=("Arial",10)).pack(anchor="w",pady=1)

        def campo(frame,txt,valor="",width=34):
            tk.Label(frame,text=txt,bg=bg,fg=CORES["fg_label"],font=("Arial",9,"bold")).pack(anchor="w",pady=(8,0))
            w=entry(frame,width=width); w.insert(0,valor); w.pack(anchor="w"); return w

        f_nome=tk.Frame(sec,bg=bg)
        nome_e=campo(f_nome,"Meu nome no bolão:",sug["nome"])
        f_paga=tk.Frame(sec,bg=bg)
        tel_e=campo(f_paga,"Meu telefone (DDD + número):",sug["telefone"])
        cotas_e=campo(f_paga,"Minhas cotas:","1",width=6)
        tk.Label(f_paga,text="Já paguei:",bg=bg,fg=CORES["fg_label"],
                 font=("Arial",9,"bold")).pack(anchor="w",pady=(10,0))
        pago=tk.StringVar(value="nada")
        for val,txt in (("nada","Ainda não"),("parcela","1 parcela"),("tudo","Tudo (integral)")):
            tk.Radiobutton(f_paga,text=txt,variable=pago,value=val,bg=bg,activebackground=bg,
                           font=("Arial",9)).pack(anchor="w")
        resumo=tk.Label(sec,text="",bg=bg,fg="#1D9E75",font=("Arial",9,"bold"),
                        wraplength=360,justify="left")

        def valores():
            """(cotas, valor esperado, valor já pago) ou None se cotas inválidas."""
            try: n=int(cotas_e.get().strip())
            except ValueError: return None
            if n<1: return None
            esp=round(n*to_float(vtot_e.get()),2)
            vp={"nada":0,"parcela":round(n*to_float(vpar_e.get()),2),"tudo":esp}[pago.get()]
            return n,esp,vp

        def atualizar(*_):
            for w in (f_nome,f_paga,resumo): w.pack_forget()
            m=modo.get()
            if m!="nao": f_nome.pack(anchor="w")
            if m=="paga": f_paga.pack(anchor="w")
            resumo.pack(anchor="w",pady=(12,0))
            if m=="nao": t=""
            elif m=="isento": t="Conta como 1 cota do bolão, sem cobrança."
            else:
                v=valores()
                t=(f"Total: {fmt_brl(v[1])}  ·  Já pago: {fmt_brl(v[2])}" if v else "Informe quantas cotas.")
            resumo.configure(text=t)
        modo.trace_add("write",atualizar); pago.trace_add("write",atualizar)
        for w in (cotas_e,vtot_e,vpar_e): w.bind("<KeyRelease>",atualizar)
        atualizar()

        def ler(npart,vtot):
            def erro(msg):
                messagebox.showwarning("Minha participação",msg); return False,None
            m=modo.get()
            if m=="nao": return True,None
            nome=nome_e.get().strip()
            if not nome: return erro("Informe o seu nome no bolão.")
            if m=="isento": return True,{"nome":nome,"paga":0}
            tel=re.sub(r"\D","",tel_e.get())
            if len(tel) not in (10,11):
                return erro("Informe o seu telefone com DDD (10 ou 11 dígitos).")
            v=valores()
            if not v: return erro("Informe quantas cotas você tem (mínimo 1).")
            if vtot<=0: return erro("Informe o Valor Total por Participante para calcular a sua parte.")
            if npart>0 and v[0]>npart:
                return erro(f"O bolão tem {npart} cota(s) e você informou {v[0]}.")
            if pago.get()!="nada" and v[2]<=0:
                return erro("Informe o Valor de Cada Parcela para registrar o pagamento.")
            if v[2]>v[1]:
                return erro("A parcela está maior que o valor total. Confira os valores do bolão.")
            dono=self.db.fetchone("SELECT nome FROM pessoas WHERE telefone=?",(tel,))
            if dono and _sem_acento(nome) not in _sem_acento(dono["nome"]) \
                    and _sem_acento(dono["nome"]) not in _sem_acento(nome):
                if not messagebox.askyesno("Telefone já cadastrado",
                        f"Esse telefone está cadastrado como '{dono['nome']}'.\n\n"
                        f"Usar esse cadastro para você?"):
                    return False,None
            return True,{"nome":nome,"paga":1,"telefone":tel,"cotas":v[0],"valor_pago":v[2]}
        return ler

    # ════════════════════════════════════════════════════════════
    #  HELPERS GLOBAIS
    # ════════════════════════════════════════════════════════════
    def _load_boloes_combo(self):
        rows  = self.db.fetchall("SELECT * FROM boloes WHERE encerrado=0 ORDER BY id")
        items = [f"{dict(b)['nome']} (ID: {dict(b)['id']})" for b in rows]
        self.cb_bolao["values"] = items
        bid = self.bid.get()
        if not bid:
            ativo = self.db.fetchone("SELECT id FROM boloes WHERE status='ATIVO' ORDER BY id DESC")
            if ativo:
                bid = ativo["id"]
                self.bid.set(bid)
        if bid:
            for item in items:
                m = re.search(r"\(ID: (\d+)\)", item)
                if m and int(m.group(1)) == bid:
                    self.cb_bolao.set(item)
                    break
        # ← CORREÇÃO: popula combos de participantes ao iniciar
        # _load_prem e _load_res são gerais — sempre carregam
        self._load_prem()
        self._load_res()
        if bid:
            self._refresh_all()

    def _on_bolao_sel(self, e=None):
        sel=self.cb_bolao.get()
        if not sel: return
        m=re.search(r"\(ID: (\d+)\)",sel)
        if m:
            self._selecionar_bolao_por_id(int(m.group(1)))

    def _selecionar_bolao_por_id(self, bid):
        """Seleciona um bolão — usado tanto pelo combo do cabeçalho quanto
        pelos cartões clicáveis da Visão Geral. Atualiza bid, status no
        banco, e recarrega tudo que depende do bolão selecionado."""
        self.bid.set(bid)
        self.db.execute("UPDATE boloes SET status='INATIVO'")
        self.db.execute("UPDATE boloes SET status='ATIVO' WHERE id=?",(bid,))
        # mantém a combobox do cabeçalho sincronizada com a seleção
        try:
            for item in self.cb_bolao["values"]:
                m2 = re.search(r"\(ID: (\d+)\)", item)
                if m2 and int(m2.group(1)) == bid:
                    self.cb_bolao.set(item)
                    break
        except Exception:
            pass
        self._refresh_all()
        self._preencher_valor_cad()

    def _pub_carregar_boloes(self):
        boloes = self.db.fetchall(
            "SELECT id, nome FROM boloes WHERE encerrado=0 ORDER BY nome")
        vals = [b["nome"] + " (ID: " + str(b["id"]) + ")" for b in boloes]
        self._pub_cb["values"] = vals
        if vals and not self._pub_cb.get():
            self._pub_cb.current(0)

    def _refresh_all(self):
        bid = self.bid.get()
        # Todos os participantes ativos (para editar/visualizar)
        todos = self.db.fetchall(
            "SELECT * FROM participantes WHERE bolao_id=? AND ativo=1 ORDER BY nome",(bid,))
        items_todos = [f"{dict(p)['nome']} (ID: {dict(p)['id']})" for p in todos]

        try: self.cad_edit_cb["values"] = items_todos
        except: pass
        try: self.cad_edit_cb.set("")
        except: pass
        # Rodada 86: 1 chamada só recalcula KPIs + reconstrói a lista de
        # participantes (antes eram 2 — _pag_info pro painel fixo de
        # detalhe, _cad_lista_load pra lista — porque eram 2 áreas
        # diferentes da tela; agora o detalhe vive dentro da própria
        # linha). Colapsa a linha expandida de propósito (_refresh_all
        # roda depois de SALVAR algo em qualquer lugar do app, não só
        # aqui — mesmo comportamento de antes, que limpava a seleção).
        try:
            self._pag_pid_atual = None
            self._financeiro_lista_load()
        except: pass

        self._gerar_rel()
        self._dep_refresh()
        self._hist_load()
        self._load_prem()   # geral — mostra todos os bolões
        self._load_res()    # geral — mostra todos os bolões
        self._adm_load()
        self._dash_load()
        self._preencher_valor_cad()  # preenche valor esperado no cadastro
        self._rsv_load()
        try: self._pub_carregar_boloes()
        except: pass
        try: self._pessoas_load()
        except: pass
        try: self._log_load()
        except Exception: pass

    def _refresh_dados_visiveis(self):
        """Recarrega os DADOS mostrados nas telas (listas, tabelas,
        dashboard, opções dos combos) toda vez que o usuário abre
        qualquer aba — pedido explícito: nenhuma tela pode ficar
        desatualizada depois de uma ação feita em outra (ex.: registrar
        um pagamento numa aba e ver o valor velho em Depósitos).

        Diferente de _refresh_all() (que roda depois de SALVAR algo),
        aqui a gente só recarrega o que é EXIBIÇÃO — não mexe em nada que
        o usuário esteja digitando/selecionando numa tela (não limpa o
        combo de participante escolhido em Registrar/Visualizar, não
        reseta a busca de Editar Participante, não sobrescreve o campo
        Valor do formulário de Novo Participante). Trocar de aba nunca
        deve apagar o que a pessoa estava fazendo — só atualizar números."""
        bid = self.bid.get()
        todos = self.db.fetchall(
            "SELECT * FROM participantes WHERE bolao_id=? AND ativo=1 ORDER BY nome",(bid,))
        items_todos = [f"{dict(p)['nome']} (ID: {dict(p)['id']})" for p in todos]
        # Só atualiza a LISTA de opções dos combos — não mexe na seleção
        # atual do usuário (.set() fica intocado de propósito). A lista de
        # participantes do Financeiro (_financeiro_lista_load, logo
        # abaixo) já preserva qual linha está expandida por id, então
        # trocar de aba e voltar não fecha o que o usuário tinha aberto.
        try: self.cad_edit_cb["values"] = items_todos
        except Exception: pass
        try: self._financeiro_lista_load()
        except Exception: pass
        self._gerar_rel()
        self._dep_refresh()
        self._hist_load()
        self._load_prem()
        self._load_res()
        self._adm_load()
        self._dash_load()
        self._rsv_load()
        try: self._pub_carregar_boloes()
        except Exception: pass
        try: self._pessoas_load()
        except Exception: pass
        try: self._log_load()
        except Exception: pass

    def _on_close(self):
        """Fecha com tela de sincronizacao redesenhada."""
        import threading, sqlite3 as _sq_c, re as _re_c, time as _time, json
        import unicodedata as _uc
        import urllib.request, urllib.error

        _ultimo_backup_path = None
        try: _ultimo_backup_path = self.bkp.fazer_backup(auto=True)
        except Exception as ex: print("Backup erro:", ex)

        # ═══════════════════════════════════════════════════════════
        # JANELA DE SAÍDA — design premium
        # ═══════════════════════════════════════════════════════════
        win = tk.Toplevel(self.root)
        win.title("Encerrando o sistema")
        win.geometry("680x560")
        win.configure(bg="#0d1b2a")
        win.resizable(False, False)
        win.protocol("WM_DELETE_WINDOW", lambda: None)

        # Header com gradiente simulado
        hdr = tk.Frame(win, bg="#1a3a6e")
        hdr.pack(fill="x")
        tk.Label(hdr, text="  Sincronizando e encerrando o sistema",
                 bg="#1a3a6e", fg="white",
                 font=("Arial",13,"bold")).pack(anchor="w", padx=20, pady=(14,2))
        tk.Label(hdr, text="  Aguarde enquanto os dados sao enviados ao Firebase.",
                 bg="#1a3a6e", fg="#90caf9",
                 font=("Arial",9)).pack(anchor="w", padx=20, pady=(0,14))

        # Barra de progresso estilizada
        fr_prog = tk.Frame(win, bg="#0d1b2a")
        fr_prog.pack(fill="x", padx=24, pady=(14,4))
        tk.Label(fr_prog, text="Progresso geral", bg="#0d1b2a",
                 fg="#90caf9", font=("Arial",8,"bold")).pack(anchor="w")
        prog = ttk.Progressbar(fr_prog, length=630, mode="determinate",
                               style="Accent.Horizontal.TProgressbar")
        prog.pack(fill="x", pady=4)
        fr_prog_rodape = tk.Frame(fr_prog, bg="#0d1b2a")
        fr_prog_rodape.pack(fill="x")
        # Achado real do usuário: a sincronização podia levar "uns bons
        # minutos" sem nenhum jeito de saber se estava travada ou só
        # sendo lenta — só a % geral, que às vezes ficava parada num
        # mesmo número por muito tempo (ex.: um bolão grande sincronizando
        # a busca por telefone por baixo dos panos, ver _progresso_bp
        # acima). Cronômetro visível, atualizado a cada segundo, dá uma
        # noção de "ainda está rodando" mesmo quando a % não muda.
        tempo_lbl = tk.Label(fr_prog_rodape, text="⏱ 0s", bg="#0d1b2a",
                             fg="#90caf9", font=("Arial",9,"bold"))
        tempo_lbl.pack(side="left")
        pct_lbl = tk.Label(fr_prog_rodape, text="0%", bg="#0d1b2a",
                           fg="#1D9E75", font=("Arial",9,"bold"))
        pct_lbl.pack(side="right")

        _t_inicio_sync = _time.time()
        _tick_ativo = {"on": True}
        win.bind("<Destroy>", lambda e: _tick_ativo.update(on=False) if e.widget is win else None)
        def _tick_tempo():
            if not _tick_ativo["on"]:
                return
            try:
                decorrido = int(_time.time() - _t_inicio_sync)
                tempo_lbl.configure(text=f"⏱ {decorrido // 60}m {decorrido % 60:02d}s"
                                     if decorrido >= 60 else f"⏱ {decorrido}s")
                win.after(1000, _tick_tempo)
            except Exception:
                pass  # janela já pode ter sido destruída entre o after() e aqui
        win.after(1000, _tick_tempo)

        # Status atual
        status_lbl = tk.Label(win, text="Iniciando...",
                              bg="#0d1b2a", fg="#f39c12",
                              font=("Arial",10,"bold"))
        status_lbl.pack(pady=(0,6))

        # Log area com visual terminal
        fr_log = tk.Frame(win, bg="#050d15", relief="flat",
                          highlightbackground="#1a3a6e", highlightthickness=1)
        fr_log.pack(fill="both", expand=True, padx=24, pady=(0,10))
        vsb = tk.Scrollbar(fr_log, bg="#0d1b2a"); vsb.pack(side="right", fill="y")
        log_box = tk.Text(fr_log, bg="#050d15", fg="#c8e6ff",
                          font=("Consolas",9), relief="flat",
                          yscrollcommand=vsb.set, state="disabled",
                          padx=10, pady=8, spacing1=2)
        log_box.pack(fill="both", expand=True)
        vsb.configure(command=log_box.yview)
        log_box.tag_configure("ok",    foreground="#1D9E75")
        log_box.tag_configure("err",   foreground="#ff5252")
        log_box.tag_configure("warn",  foreground="#ffb74d")
        log_box.tag_configure("info",  foreground="#81d4fa")
        log_box.tag_configure("head",  foreground="#ffd54f", font=("Consolas",9,"bold"))
        log_box.tag_configure("muted", foreground="#37474f")
        log_box.tag_configure("name",  foreground="#e1f5fe", font=("Consolas",9,"bold"))
        log_box.tag_configure("dim",   foreground="#546e7a")

        # Footer
        footer = tk.Frame(win, bg="#1a3a6e", height=32)
        footer.pack(fill="x", side="bottom"); footer.pack_propagate(False)
        footer_lbl = tk.Label(footer, text="",
                              bg="#1a3a6e", fg="#90caf9", font=("Arial",9))
        footer_lbl.pack(side="left", padx=16, pady=6)
        btn_fechar_mesmo_assim = tk.Button(footer, text="Fechar mesmo assim",
            bg="#c0392b", fg="white", relief="flat", font=("Arial",9,"bold"),
            padx=10, activebackground="#a93226", activeforeground="white")
        # só aparece se a sincronização terminar com erro (ver _liberar_fechamento_manual)

        def log(msg, tag="info"):
            log_box.configure(state="normal")
            log_box.insert("end", msg+"\n", tag)
            log_box.see("end")
            log_box.configure(state="disabled")
            status_lbl.configure(text=msg[:90],
                fg={"ok":"#1D9E75","err":"#ff5252","warn":"#ffb74d",
                    "head":"#ffd54f"}.get(tag,"#81d4fa"))
            win.update_idletasks()

        def sp(v):
            prog["value"] = v
            pct_lbl.configure(text=str(int(v))+"%")
            win.update_idletasks()

        def _fechar_tudo():
            try: win.destroy()
            except: pass
            try: self.db.close()
            except: pass
            try: self.root.destroy()
            except: pass

        btn_fechar_mesmo_assim.configure(command=_fechar_tudo)

        def _liberar_fechamento_manual():
            """Chamada quando a sincronização termina com erro: não fecha
            sozinho (o usuário ficava sem saber que algo falhou), libera o
            X da janela e mostra um botão explícito de fechar."""
            win.protocol("WM_DELETE_WINDOW", _fechar_tudo)
            footer_lbl.configure(
                text="Sincronização com erro(s) — revise o log acima.")
            btn_fechar_mesmo_assim.pack(side="right", padx=16, pady=4)

        FIREBASE_BASE = ("https://firestore.googleapis.com/v1/projects/mega-sena-sistema"
                         "/databases/(default)/documents/participantes/")
        FIREBASE_IDS  = {
            "mega da virada 2026":"bolao_mega_da_virada_2026",
            "mega da virada amigos 2026":"bolao_mega_da_virada_amigos_2026",
            "lotofacil da independencia":"bolao_lotofacil_da_independencia",
            "quina de sao joao 2026":"bolao_quina_de_sao_joao_2026",
            "quina de sao joao 2026 ii":"bolao_quina_de_sao_joao_2026_ii",
            "mega-sena 30 anos":"bolao_mega_sena_30_anos",
        }

        def slug(s):
            s = _uc.normalize("NFD", s)
            s = "".join(c for c in s if _uc.category(c)!="Mn")
            return _re_c.sub(r"[^a-zA-Z0-9]+","_",s).strip("_").lower()

        def _run():
            try:
                _conn = _sq_c.connect(DB_FILE)
                _conn.row_factory = _sq_c.Row
                class _DB2:
                    def __init__(self,c): self.conn=c
                    def fetchall(self,s,p=()): return self.conn.execute(s,p).fetchall()
                    def fetchone(self,s,p=()): return self.conn.execute(s,p).fetchone()
                db2 = _DB2(_conn)
                from datetime import datetime as _dtnow
                ts_now = _dtnow.utcnow().strftime("%Y-%m-%dT%H:%M:%S.000Z")

                # Reservas pessoais NÃO sincronizam mais aqui — Rodada 118
                # (sincronização ao vivo): cada lançamento já grava direto
                # no Firestore na hora, e esta rotina antiga ainda tentava
                # reescrever o documento inteiro com um campo "historico"
                # que as regras novas proíbem de propósito (ver
                # firestore.rules, reservas_participantes) — sempre dava
                # 403 aqui, mostrando uma parede de erro vermelho no
                # fechamento sem motivo nenhum pra preocupar (achado real
                # do usuário). Removida de vez.

                # ═══ BOLÕES ══════════════════════════════════════════
                win.after(0, lambda: log("", "dim"))
                try:
                    _desktop_status_gravar({"aberto": False, "ultimaVerificacao": _agora_utc_iso(),
                                            "conflitos": len(getattr(self, "_fila_conflitos", {}) or {})})
                except Exception as ex_st:
                    print("Status do desktop não gravado:", ex_st)
                win.after(0, lambda: log("  BOLOES NO SITE", "head"))
                win.after(0, lambda: log("  "+"-"*50, "dim"))
                win.after(0, lambda: sp(2))
                win.after(0, lambda: footer_lbl.configure(text="Etapa 1/2 — Publicando boloes"))

                boloes = db2.fetchall(
                    "SELECT * FROM boloes WHERE encerrado=0 ORDER BY id")
                total_b = len(boloes)
                win.after(0, lambda n=total_b: log(
                    "  Total: "+str(n)+" bolao(oes) ativo(s)", "info"))

                ok_b = 0; err_b = []
                for idx_b, bol in enumerate(boloes):
                    bd = dict(bol); bid = bd["id"]
                    vt = float(bd.get("valor_total") or 0)
                    nome_b = bd["nome"]

                    win.after(0, lambda nm=nome_b, i=idx_b, t=total_b: log(
                        "  ["+str(i+1).zfill(2)+"/"+str(t).zfill(2)+"] "+nm, "name"))

                    if vt <= 0:
                        win.after(0, lambda: log("       sem valor de cota — pulado", "warn"))
                        continue

                    partic   = db2.fetchall(
                        "SELECT * FROM participantes WHERE bolao_id=? AND ativo=1 ORDER BY nome", (bid,))
                    adm_low  = (bd.get("adm_nome") or "").strip().lower()
                    adm_pg   = bd.get("adm_paga", 0)
                    pag_rows = db2.fetchall(
                        "SELECT participante_id, SUM(valor) as t, MIN(data_pagamento) as dt "
                        "FROM pagamentos WHERE bolao_id=? GROUP BY participante_id", (bid,))
                    pag_map  = {r["participante_id"]: r for r in pag_rows}
                    # historicoPagamentos (Rodada 82) — mesmo motivo do
                    # _montar_lista_part_firestore: este bloco é uma cópia
                    # paralela pra sincronização automática do fechamento,
                    # que não reaproveita aquela função (usa db2/_conn em
                    # vez de self.db).
                    # Mesmo cuidado de ordenação do bloco acima — ver
                    # comentário em _montar_lista_part_firestore.
                    itens_rows = db2.fetchall(
                        "SELECT participante_id, valor, data_pagamento, mes_referencia "
                        "FROM pagamentos WHERE bolao_id=? "
                        "ORDER BY substr(data_pagamento,7,4) || substr(data_pagamento,4,2) || substr(data_pagamento,1,2), id",
                        (bid,))
                    itens_map = {}
                    for r in itens_rows:
                        itens_map.setdefault(r["participante_id"], []).append({
                            "valor": float(r["valor"] or 0),
                            "data": r["data_pagamento"] or "",
                            "mesReferencia": r["mes_referencia"] or "",
                        })

                    adm_cad = False; lista = []
                    for pt in partic:
                        pt_d = dict(pt); pid3 = pt_d["id"]
                        pr   = pag_map.get(pid3)
                        pago = float(pr["t"] or 0) if pr else 0.0
                        dt_c = pr["dt"] if pr and pr["dt"] else ""
                        ve   = float(pt_d.get("valor_esperado") or 0)
                        eh_adm = bool(pt_d.get("is_adm")) or (
                            adm_low and adm_low in pt_d["nome"].lower())
                        if eh_adm: adm_cad = True
                        if eh_adm and not adm_pg:
                            n_c=1; sit="quitado"; vp=0
                        else:
                            n_c = _cotas_de(ve, vt)
                            sit = "quitado" if pago>=ve else "em_andamento"
                            vp  = int(round(pago))
                        tel3 = _re_c.sub(r"\D","",str(pt_d.get("telefone") or ""))
                        sit_ic = "Q" if sit=="quitado" else "A"
                        lista.append({"id":pid3,"nome":pt_d["nome"],"telefone":tel3,
                            "valorPago":vp,"situacao":sit,
                            "quantidadeCotas":n_c,"dataCadastro":dt_c,
                            "historicoPagamentos":itens_map.get(pid3, []),
                            "valorEsperado": None if (eh_adm and not adm_pg) else round(ve, 2),
                            "cessoes": _cessoes_publicacao(db2, pid3, bd)})
                        win.after(0, lambda nm=pt_d["nome"], s=sit_ic, v=vp: log(
                            "       ["+s+"] "+nm+" R$"+str(v), "dim"))

                    if adm_low and not adm_pg and not adm_cad:
                        lista.append({"id":None,"nome":bd.get("adm_nome",""),"telefone":"",
                            "valorPago":0,"situacao":"quitado","quantidadeCotas":1,"dataCadastro":"",
                            "historicoPagamentos":[]})

                    n_nome = nome_b.lower()
                    if "lotofacil" in n_nome or "lotofácil" in n_nome: lot="lotofacil"
                    elif _eh_dia_de_sorte(bd): lot="diadesorte"
                    elif _eh_dupla_sena(bd): lot="duplasena"
                    elif "milionaria" in n_nome or "milionária" in n_nome: lot="maismilionaria"
                    elif "quina" in n_nome: lot="quina"
                    elif "lotomania" in n_nome: lot="lotomania"
                    else: lot="mega"

                    # Reaproveita o ID salvo na primeira publicacao (se
                    # houver) em vez de recalcular do nome atual - renomear
                    # o bolao nao pode gerar um documento novo no Firebase
                    doc_id_salvo = bd.get("firebase_doc_id")
                    if doc_id_salvo:
                        doc_id_b = doc_id_salvo
                    else:
                        chave = slug(nome_b).replace("_"," ")
                        doc_id_b = FIREBASE_IDS.get(chave, "bolao_"+slug(nome_b))

                    valores_part = [_participante_firestore(p) for p in lista]

                    doc_b = {"fields":{
                        "titulo":{"stringValue":nome_b},"loteria":{"stringValue":lot},
                        "valorPorCota":{"doubleValue":round(vt, 2)},"dataLimite":{"stringValue":""},
                        "admin":{"booleanValue":True},
                        "participantes":{"arrayValue":{"values":valores_part}},
                    }}
                    doc_b["fields"].update(_extras_firestore(_bolao_campos_extras(db2, bid)))

                    corpo_b = json.dumps(doc_b, ensure_ascii=False).encode("utf-8")
                    import hashlib as _hl
                    hash_b = _hl.sha1(corpo_b + doc_id_b.encode("utf-8")).hexdigest()
                    if doc_id_salvo and hash_b == (bd.get("publicado_hash") or ""):
                        ok_b += 1
                        win.after(0, lambda: log("       sem mudança desde a última publicação — pulado", "dim"))
                        win.after(0, lambda p=int(2 + 85*(idx_b+1)/max(total_b,1)): sp(p))
                        continue
                    win.after(0, lambda did=doc_id_b: log(
                        "       enviando "+did+"...", "info"))
                    # Se já existe firebase_doc_id salvo, o bolão foi publicado
                    # antes: exige que o documento ainda exista no Firestore,
                    # pra não recriar um bolão que o admin excluiu no site.
                    url_b = _firestore_patch_url(FIREBASE_BASE+doc_id_b,
                        list(doc_b["fields"].keys()),
                        exigir_existente=bool(doc_id_salvo))
                    try:
                        req = urllib.request.Request(url_b, data=corpo_b,
                              method="PATCH", headers=_firebase_headers())
                        with urllib.request.urlopen(req, timeout=20) as resp:
                            if resp.status == 200:
                                ok_b += 1
                                _conn.execute("UPDATE boloes SET publicado_hash=? WHERE id=?", (hash_b, bid))
                                _conn.commit()
                                if not doc_id_salvo:
                                    _conn.execute(
                                        "UPDATE boloes SET firebase_doc_id=? WHERE id=?",
                                        (doc_id_b, bid))
                                    _conn.commit()
                                n_q   = sum(1 for x in lista if x["situacao"]=="quitado")
                                n_and = len(lista) - n_q
                                win.after(0, lambda nm=nome_b, q=n_q, a=n_and: log(
                                    "       publicado! "+str(q)+" quitados, "+str(a)+" em andamento", "ok"))
                                # Achado real (usuário buscou pelo telefone no
                                # site e não encontrou um participante que
                                # ESTAVA no bolão): esta sincronização
                                # automática do fechamento publica em
                                # "participantes" (card público do bolão) mas
                                # nunca chamava atualizar_busca_participante —
                                # só o botão manual "PUBLICAR NO SITE" da aba
                                # Publicar fazia isso (Rodada 60). Como o fluxo
                                # real do admin é fechar o programa (não clicar
                                # esse botão a cada participante novo), a
                                # coleção busca_participante ficou vazia pra
                                # TODOS os bolões — confirmado consultando o
                                # Firestore ao vivo antes de corrigir. Não
                                # bloqueia o fechamento se falhar (mesmo
                                # critério do fluxo manual): é um índice
                                # auxiliar de busca, não os dados em si.
                                try:
                                    _t0_bp = _time.time()
                                    _contador_bp = {"sinc": 0, "pulou": 0}
                                    def _ler_hash_conn(pid):
                                        row = _conn.execute(
                                            "SELECT busca_sync_hash FROM participantes WHERE id=?",
                                            (pid,)).fetchone()
                                        return row[0] if row else None
                                    def _salvar_hash_conn(pid, h):
                                        _conn.execute(
                                            "UPDATE participantes SET busca_sync_hash=? WHERE id=?",
                                            (h, pid))
                                        _conn.commit()
                                    def _progresso_bp(i, tot, pulou, nm=nome_b):
                                        _contador_bp["pulou" if pulou else "sinc"] += 1
                                        win.after(0, lambda: footer_lbl.configure(
                                            text=f"Etapa 1/2 — busca por telefone de '{nm}': "
                                                 f"{i}/{tot} ({_contador_bp['sinc']} atualizados, "
                                                 f"{_contador_bp['pulou']} sem mudança)"))
                                    atualizar_busca_participante(
                                        doc_id_b, nome_b, lot, vt, "", lista,
                                        ler_hash_fn=_ler_hash_conn, salvar_hash_fn=_salvar_hash_conn,
                                        progresso_fn=_progresso_bp)
                                    _dt_bp = _time.time() - _t0_bp
                                    win.after(0, lambda s=_contador_bp["sinc"], p=_contador_bp["pulou"],
                                                     d=_dt_bp: log(
                                        f"       busca por telefone: {s} atualizados, "
                                        f"{p} sem mudança ({d:.1f}s)", "dim"))
                                except Exception as ex_bp:
                                    win.after(0, lambda e=str(ex_bp)[:80]: log(
                                        "       (busca por telefone não atualizou: "+e+")", "warn"))
                            else:
                                err_b.append(nome_b)
                                win.after(0, lambda s=resp.status: log("       ERRO HTTP "+str(s), "err"))
                    except urllib.error.HTTPError as e:
                        corpo_erro_b = ""
                        try: corpo_erro_b = e.read().decode("utf-8")
                        except: pass
                        if doc_id_salvo and e.code in (400,404,409) and "FAILED_PRECONDITION" in corpo_erro_b:
                            _conn.execute("UPDATE boloes SET encerrado=1 WHERE id=?", (bid,))
                            _conn.commit()
                            win.after(0, lambda: log(
                                "       bolão foi excluído no site — marcado como encerrado aqui", "warn"))
                        else:
                            err_b.append(nome_b)
                            win.after(0, lambda e2=str(e)[:80]: log("       ERRO: "+e2, "err"))
                    except Exception as ex:
                        err_b.append(nome_b)
                        win.after(0, lambda e=str(ex)[:80]: log("       ERRO: "+e, "err"))

                    perc_b = int(2 + 85*(idx_b+1)/max(total_b,1))
                    win.after(0, lambda p=perc_b: sp(p))

                    if idx_b < total_b-1:
                        win.after(0, lambda: log("       aguardando 2s...", "muted"))
                        _time.sleep(2)

                _conn.close()

                # ═══ BACKUP NA NUVEM ════════════════════════════════
                # Antes o backup só existia localmente (backups/) — se o
                # computador quebrar/for perdido, some tudo. Sobe a cópia
                # que acabou de ser feita pro Firebase Storage. Falha
                # aqui NÃO bloqueia o fechamento (diferente de reservas/
                # bolões acima) — é uma rede de segurança extra, não o
                # sync principal; sem internet nessa hora, o backup local
                # continua existindo normalmente.
                win.after(0, lambda: log("", "dim"))
                win.after(0, lambda: log("  BACKUP NA NUVEM", "head"))
                win.after(0, lambda: log("  "+"-"*50, "dim"))
                win.after(0, lambda: footer_lbl.configure(text="Etapa 2/2 — Backup na nuvem"))
                if _ultimo_backup_path:
                    try:
                        enviar_backup_para_nuvem(_ultimo_backup_path)
                        _limpar_backups_nuvem()
                        win.after(0, lambda: log("  OK enviado — "+os.path.basename(_ultimo_backup_path), "ok"))
                    except Exception as ex_bkp:
                        win.after(0, lambda e=str(ex_bkp)[:90]: log(
                            "  Não deu pra enviar agora (fica só o backup local): "+e, "warn"))
                else:
                    win.after(0, lambda: log("  Backup local falhou antes — nada pra enviar.", "warn"))
                win.after(0, lambda: sp(100))
                win.after(0, lambda: log("", "dim"))
                houve_erro = bool(err_b)
                win.after(0, lambda o2=ok_b, e2=len(err_b): log(
                    "  CONCLUIDO — Boloes: "+str(o2)+" ok"
                    +(" | "+str(e2)+" erro(s)" if e2 else ""),
                    "ok" if not houve_erro else "warn"))

                if not houve_erro:
                    win.after(0, lambda: footer_lbl.configure(
                        text="Sincronizacao concluida! Fechando em 3 segundos..."))
                    win.after(0, lambda: status_lbl.configure(
                        text="Tudo pronto! Sistema encerrando...", fg="#1D9E75"))
                    # Contador regressivo visual
                    for i in range(3, 0, -1):
                        win.after(0, lambda n=i: footer_lbl.configure(
                            text="Fechando em "+str(n)+"s..."))
                        _time.sleep(1)
                    win.after(0, _fechar_tudo)
                else:
                    # Alguns itens não sincronizaram: não fecha sozinho, senão
                    # o usuário nunca fica sabendo que dados ficaram de fora.
                    win.after(0, lambda: log(
                        "  Alguns itens NAO foram sincronizados. Feche e tente "
                        "novamente mais tarde (confira sua internet/login).", "err"))
                    win.after(0, lambda: status_lbl.configure(
                        text="Sincronizacao incompleta — revise os erros acima", fg="#ff5252"))
                    win.after(0, _liberar_fechamento_manual)

            except Exception as ex:
                win.after(0, lambda e=str(ex): log("ERRO GERAL: "+e, "err"))
                win.after(0, lambda: status_lbl.configure(
                    text="Falha na sincronizacao — revise o erro acima", fg="#ff5252"))
                win.after(0, _liberar_fechamento_manual)

        # Centraliza
        win.update_idletasks()
        sw = self.root.winfo_screenwidth()
        sh = self.root.winfo_screenheight()
        win.geometry("720x640+"+str((sw-720)//2)+"+"+str((sh-640)//2))
        win.lift(); win.focus_force()
        threading.Thread(target=_run, daemon=True).start()

if __name__ == "__main__":
    root=tk.Tk()
    BolaoApp(root)
    root.mainloop()
