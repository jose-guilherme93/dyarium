# Arquitetura

## Principios

- Um unico binario Go (`diary`) com subcomandos.
- Nenhum estado em memoria que nao possa ser reconstruido a partir do banco e do diretorio
  de dados.
- Acesso a dados sempre atras de uma interface de repositorio.
- Operacoes pesadas (transcricao, analise, ffmpeg) sempre como subprocessos, isoladas do
  processo principal.
- Falhas de etapa opcional nunca quebram as etapas essenciais.

## Componentes

```
cmd/diary            Entrypoint: subcomandos serve e version.
internal/api         Servidor HTTP, roteamento, auth Bearer, SSE, go:embed do dashboard.
internal/ingest      Upload resumivel, validacao de integridade, criacao de entradas.
internal/jobs        Fila de jobs, leases, heartbeat, retries com backoff, agendador.
internal/transcribe  Orquestracao do whisper-cli: chunking, checkpoints, metricas de audio.
internal/analyze     Cliente de API compativel com OpenAI: sentimento, emocoes, pessoas, lugares, resumo.
internal/store       Repositorio: SQLite (WAL), migrations, interface de dados.
internal/mcpserver   Servidor MCP (Streamable HTTP): registro de sessoes de projetos enviado por agentes.
internal/crypto      AES-256-GCM: cifra/decifra em streaming, derivacao de chave.
internal/telegram    Modulo opcional (envio de audio pelo bot). Stub nesta versao.
web                  SPA React + Vite + TypeScript com BlockNote.
mobile/src/core      Nucleo puro compartilhado: schema e migracoes (`schema`), o SQL todo (`repo`),
                     as portas de plataforma (`port`), HLC, sync, backup, analise.
                     Nao importa expo, React Native, arquivo nem servico; o web importa daqui direto.
mobile/src/services  Borda do app: abre o SQLite (expo-sqlite), cifra, arquivos, audio, rede.
deploy               Dockerfile e compose de desenvolvimento.
```

Cada pacote `internal` expoe interfaces pequenas e concretiza as dependencias externas
(SQLite, ffmpeg, HTTP) na borda, para permitir testes com dublês.

## Servidor MCP

`internal/mcpserver` expoe `POST /mcp` em Streamable HTTP, montado fora do cache
de resposta e atras do mesmo `requireAuth` do resto da API. Na inicializacao ele
devolve instrucoes que entram no system prompt do agente: e o diario central dos
projetos do dono e, ao concluir trabalho relevante, o agente chama
`record_project_summary` sem pedir confirmacao.

A ferramenta guarda os projetos no caderno interno "Projetos" (`projetos-mcp`,
`kind = mcp`), criado pela migracao 0040. Cada projeto e uma **entry** desse
caderno: o titulo e o nome do projeto, procurado sem diferenciar maiusculas para
nao duplicar ao mudar a caixa. A entrada do projeto tem uma unica nota, e cada
chamada anexa um bloco de sessao a ela, com cabecalho
`## AAAA-MM-DD HH:MM · <computador>`. O computador vem do header
`X-Dyarium-Host`, sanitizado, e nunca decide permissao. Chamadas identicas nao
duplicam: o bloco carrega um marcador `<!-- mcp:<sha256-12> -->`.

O nivel de detalhe e uma preferencia da **entry do projeto** (`summary_detail`:
`concise` ou `full`), nao do caderno nem da chamada. Como e um campo da nota, ele
sincroniza entre app e web pelo mesmo mecanismo das entradas; as duas superficies
editam o mesmo valor. Mudar a preferencia so afeta resumos futuros daquele
projeto. O caderno do MCP e protegido contra exclusao e troca de tipo.

O protocolo nao tem gatilho de fim de sessao: quem decide quando chamar e o
modelo, guiado pelas instrucoes. Um hook no cliente pode chamar a mesma
ferramenta para garantir o disparo.

## Formato do corpo da nota

O corpo da nota e **markdown** (`notes.content_markdown`), o mesmo texto nos tres
lugares: app, dashboard e servidor. O JSON de blocos do BlockNote foi removido do
contrato: cada editor falava um formato e a traducao entre eles era onde as coisas
se perdiam (linha em branco entre paragrafos, numeracao, aninhamento, imagem com
referencia local).

Consequencias que valem registrar:

- **Ultima edicao vence, sem dialogo.** Titulo, data do evento e corpo tem versao
  propria, e a versao e um carimbo do **relogio hibrido logico** (fisico em ms,
  contador e no de quem emitiu). O app manda a versao que leu em `X-HLC`; o
  servidor avanca o proprio relogio ate ela antes de carimbar a gravacao, entao
  uma edicao feita depois de uma leitura vence a leitura mesmo com o relogio do
  aparelho atrasado. Nota limpa aceita qualquer versao nova; nota com edicao
  pendente so perde o campo que foi carimbado depois do carimbo local. O perdedor
  fica em `note_revisions`; o produto nao interrompe mais o usuario com um
  dialogo. Versoes antigas em RFC 3339 continuam validas.
- **O que o markdown nao sabe, o editor nao oferece.** Cor de texto, cor de fundo e
  sublinhado sairam do schema do editor: dariam para formatar algo que nao sobrevive
  a gravacao.
- **O que o app nao desenha, ele preserva.** Tabela, divisoria e mencao a outra
  nota entram no editor do celular como texto markdown editavel e voltam iguais
  ao salvar; o editor rico desenha o que tem comando nativo (enfase, listas,
  titulos, citacao, link, codigo e imagem).
- **Largura da imagem** viaja em `{w=50}` (percentual da largura da nota), que o
  markdown nao tem padrao para isso.
- **O corpo e uma lista de nos, nao um texto com anexos.** O documento e
  `[texto, imagem, texto, audio, texto, ...]`; texto e rich text, imagem e audio
  sao nos do documento. O markdown continua canonico, com marcadores explicitos:
  `![alt](local:...){w=50}` para imagem e `!audio[local:...]{d=12.5}` para audio.
  O parser/serializer fica em `mobile/src/core/noteDocument`, e puro e testado no
  nucleo. Inserir no cursor divide o no de texto na posicao exata; por isso a foto
  e o audio entram entre dois trechos, nao no fim. Remover uma midia junta os dois
  trechos de texto vizinhos. Nota antiga que ainda tem o audio da propria entrada
  em `filePath` ganha o no correspondente na primeira abertura; a pilha adicional
  criada no dashboard continua no topo, sem virar marcador no corpo. Liberar
  espaco local so apaga audio quando todos os nos ja tem anexo conhecido e a nota
  nao tem edicao pendente: sem isso, o arquivo local seria a unica copia.

## Abertura de nota e cache

Abrir uma nota e uma operacao de leitura local; a rede so revalida. O que sustenta
isso:

- **Cliente local-first.** O app le titulo, corpo, transcricao e pilha de audios do
  SQLite na hora. O dashboard pinta a ultima copia do IndexedDB (e da memoria) e
  revalida em background com `If-None-Match`. Reabrir a mesma nota nao espera rede.
- **Custo por identidade da nota.** A biblioteca reutiliza o objeto `Recording`
  quando a nota nao mudou e cria outro a cada edicao. Sobre isso ficam caches
  `WeakMap`: texto normalizado de busca e chaves de tag (`core/notebookFilter`),
  titulo de nota sem titulo (`core/title`), corpo com o audio legado ja migrado
  (`core/noteAudio`) e os fatos do Painel (`core/writing`). Digitar na busca,
  filtrar por tag, rolar a lista e reabrir a nota leem o valor ja calculado; a
  edicao invalida so aquela nota. As contagens do menu saem de uma conversao so
  (`core/noteStats`), e a lista de cadernos e resumida numa passada
  (`notebookStats`).
- **Revalidacao sem bloquear.** A resposta revalidada substitui a copia local
  quando chega; um evento SSE invalida apenas a entrada a que se refere, nunca a
  nota aberta por causa de outra nota.
- **Payload enxuto.** `GET /entries/{id}` carrega o texto da transcricao e nao os
  segmentos; a transcricao completa vem paginada por
  `GET /entries/{id}/segments`. JSON tem `ETag` e gzip, e responde `304` quando o
  cliente ja tem a versao.
- **Midia cacheavel e barata.** Anexos sao imutaveis por id
  (`Cache-Control: immutable` + `ETag`), `HEAD` nao decifra e `Range` decifra so o
  trecho pedido, pulando os registros AES-GCM anteriores. Imagens importadas sao
  reduzidas para 2048 px no maior lado (app e dashboard) antes de subir.
- **Editor unico.** O dashboard mantem no maximo o editor da nota atual. Ao
  desmontar, scroll, painel de propriedades, modo markdown, transcricoes
  expandidas e posicao do audio ficam num store em memoria por entrada e sao
  reaplicados na volta.
- **Editor por nos, nativo.** Cada no de texto tem o seu `EnrichedTextInput` e
  cada imagem/audio e um componente nativo no lugar. Negrito, italico, tachado,
  codigo, titulos, listas, citacao e links sao desenhados enquanto o usuario
  digita. A insercao no cursor chama `core/noteDocument`: o no de texto e dividido
  e o no novo entra entre as duas metades. O custo por tecla fica limitado ao no
  ativo, sem trocar de motor de edicao. **O texto da nota e um no so**: um
  editor por paragrafo fazia o campo ser desmontado e remontado a cada troca
  de paragrafo (com o custo e o lag do documento inteiro), e o Enter criava um
  editor novo. As midias que cortam o texto sao os unicos pontos de divisao.
  So uma nota gigante e cortada (8000 caracteres), em fronteira de palavra (ate
  no meio de uma linha, sem quebra nenhuma), e as partes voltam coladas no
  markdown - o texto do usuario nao muda. O texto de um no e o **conteudo** que
  o editor mostra; as quebras que fecham a linha antes de uma midia ficam no
  `breakAfter` do no, fora do conteudo (misturadas com ele, as quebras que o
  usuario digita no fim do texto sumiam). Toda midia deixa um trecho de texto
  (mesmo vazio) do lado direito: e o campo onde se digita abaixo de uma foto
  ou audio, inclusive depois de reabrir a nota. A insercao e a remocao mexem
  **na lista de nos**, sem reparsear o markdown: um id recalculado por um novo
  parse apontava para outro trecho e fazia a foto mudar de lugar (e o texto
  parecer perdido). A imagem e um no proprio: ocupa uma largura em percentual
  da nota, que viaja no markdown (`{w=50}`); um unico botao de informacao no
  canto abre o menu com os tres tamanhos e, por ultimo, remover a foto. Todo
  trecho de texto e o editor rico
  nativo, montado desde a abertura: nao ha estado de leitura, nem previa, nem
  remontagem no toque. Um editor por trecho e barato porque so as midias
  cortam o texto, e o toque, o cursor e o Enter sao os do Android. O
  titulo, a data e as tags aparecem no primeiro frame, e o corpo monta junto:
  nao ha esqueleto no lugar dele nem troca de etapa, e nada de carregamento
  cobre o texto depois que a nota abriu. O markdown continua sendo o
  formato salvo: o HTML vira markdown num debounce curto e no blur/saida. Fotos e
  audios entram na hora pelo arquivo local e sobem no sync ao sair da nota; a
  referencia `local:`/`attachment:` fica no markdown, sem caminho de aparelho.
- **Editor rico sempre montado, sem previa.** Todo trecho de texto e um
  `EnrichedTextInput` desde a abertura, e o texto aparece formatado em todos
  os estados. Nao existe renderizador de leitura: o que dividia a cena em
  "previa" e "campo" era caro (duas geometrias para o mesmo texto, cursor
  calculado por posicao de toque e `setSelection`) e podia mostrar o que o
  usuario nao pediu. O corpo nao monta dezenas de campos porque um trecho de
  texto so termina onde existe uma midia; a nota inteira e um campo quando nao
  ha foto nem audio.
- **Eventos sincronos no Android.** O editor muda de tamanho a cada tecla (o
  texto cresce) e, com o evento assincrono, a atualizacao chega depois do
  quadro: o campo pisca e a digitacao engasga. O `EnrichedTextInput` recebe
  `androidExperimentalSynchronousEvents`, que e a opcao da propria biblioteca
  para esse caso.
- **HTML no formato interno do editor.** `core/noteHtml` entrega ao editor
  rico o formato que ele reconhece como proprio (`<html>...</html>`). Fora desse
  formato, a biblioteca trata o conteudo como HTML externo e roda o
  normalizador (um parse de HTML5 completo, via Gumbo) no editor. No formato
  interno, o parse e o da propria biblioteca, e a ida e volta do markdown
  continua igual (`htmlToMarkdown` tira a casca).
- **O HTML segue o que a biblioteca devolve.** Dentro do formato interno, a
  biblioteca quebra o HTML em uma linha por tag e usa um `<br>` solto na linha
  em branco. O app entrega o mesmo formato (uma quebra entre os blocos e
  `<br>` na linha em branco) e a conversao tira essas quebras: elas sao
  formatacao do HTML, nao texto. Sem isso, cada linha em branco do markdown
  voltava dobrada a cada gravacao e o texto da nota crescia sozinho. Do mesmo
  jeito, a conversao tira **uma** quebra do fim (a da tag que fecha o texto) e
  nao todas: as que sobram sao as que o usuario digitou.
- **Teclado e cursor.** A janela usa `adjustNothing` (plugin
  `withKeyboardLayout`): o app reserva a altura do teclado na barra de acoes e
  **nao rola a nota**. Quem cuida do cursor e o Android; rolar para o "inicio
  do trecho" (medido pelo bloco, nao pelo cursor) fazia a nota pular para o
  topo a cada toque perto do teclado. Fechar a nota tira o foco do editor
  antes de desmontar a view: desmontar um campo com o teclado aberto travava
  a thread de UI na transicao (tela preta/ANR).
- **Teclado nos modais.** Como a janela nao encolhe, todo modal com campo de
  texto precisa reservar o teclado por conta propria. `FastModal` envolve o
  conteudo num `KeyboardAvoidingView` (behavior `padding`), entao o seletor de
  tags, o campo de link e os formularios sobem acima do teclado em vez de
  ficarem atras dele.
- **Folhas do rodape.** Quem sobe do rodape (`BottomSheet`) anima so
  `translateY` e a opacidade do fundo, no driver nativo: nenhuma medida de
  conteudo entra na entrada, entao a altura nao "corta" durante a animacao. O
  seletor de tags tem altura fixa para a lista e para a faixa de selecionadas:
  filtrar, receber o banco do servidor ou marcar a primeira tag nao muda o
  tamanho do cartao no meio da interacao. A folha da nota separa o transform
  (nativo) da altura animada (JS) em dois `Animated.View`, porque misturar os
  dois drivers no mesmo no obriga a entrada a rodar na thread de JS. O arrasto
  dessa folha e um gesto nativo do `react-native-gesture-handler` (com um
  `GestureHandlerRootView` proprio, ja que ela vive num `Modal`): o cabecalho
  sempre puxa a folha nos dois sentidos e o corpo inteiro arrasta quando esta
  recolhido. O `PanResponder` do JS perdia o toque para os botoes e para a
  rolagem, o que deixava a folha reagindo so numa faixa estreita. Expandida, o
  corpo rola e so puxa a folha para baixo quando a lista esta no topo. Abaixo do
  tamanho recolhido a folha acompanha o dedo e, ao soltar, fecha descendo (o
  inverso da entrada, com o fundo escurecido sumindo junto) ou volta para a
  posicao recolhida.
- **Toque nos botoes.** Todo alvo tocavel passa por `Press`, com o ripple
  recortado pela forma do alvo. O raio vem do proprio estilo quando declarado;
  quando nao, a forma sai da geometria medida (alvo quadrado pequeno vira
  circulo e o resto ganha um canto suave), entao telas novas ja entram certas
  sem configuracao. O ripple nativo do Android fica so para `borderless`,
  porque a mascara nativa e sempre retangular. No iOS, onde nao ha ripple, o
  alvo escurece enquanto esta pressionado.
- **Audio com onda e seek por trecho.** O audio da nota mostra uma onda
  desenhada por `AudioWaveform`: a parte tocada usa a cor de destaque e o resto
  fica no tom neutro; tocar ou arrastar em qualquer ponto pula para ali (parado,
  ja toca dali). A posicao do toque sai do `pageX` menos a origem medida da
  onda, e nao do `locationX`: o evento pode chegar com coordenadas relativas a
  uma barra filha, o que jogava o seek para o comeco. A altura das barras vem de
  `core/waveform` e depende **so da referencia do audio e do numero de barras**
  (o app nao decodifica PCM, entao a onda nao vem do sinal): a mesma referencia
  gera sempre a mesma onda, e a chegada da transcricao (segmentos) nao muda mais
  o desenho. A onda tem 88 barras e 48 dp de altura; o desenho e um SVG com dois
  `Path` (tocado e restante), entao um tick do player recalcula dois `d` em vez
  de ~88 views. A
  minutagem de cada trecho, na transcricao completa, e um alvo de toque. Todo
  seek passa pelo `playAt` do player unico: se a fonte ja e a atual o player so
  pula; se mudou, o `replace` aponta a fonte e o seek e pedido **depois** de ela
  ficar pronta, nunca no meio do buffering. Numa troca de fonte a espera olha o
  estado vivo do player (`isLoaded`), e nao o `currentStatus` em cache: este
  ainda e o retrato da fonte anterior por ate 250 ms e liberava o seek cedo
  demais. Depois do seek, uma conferencia de ~350 ms repete o pedido uma vez se
  a fonte terminou de preparar e jogou a posicao de volta ao zero. O motivo
  real do "sempre reinicia" era o formato: o AAC **ADTS** nao tem tabela de
  posicoes, o ExoPlayer o trata como fluxo nao buscavel e manda qualquer seek
  para o inicio. O patch em `mobile/patches/expo-audio@57.0.5.patch` liga a
  busca por taxa constante do ADTS (`AdtsExtractor`), que e exata para o audio
  CBR gravado pelo app; depois disso o seek cai no trecho pedido, inclusive num
  audio que ja terminou. O patch tambem remove o `publication` do
  `expo-module.config.json`: sem isso o Expo consome o AAR pre-construido do
  modulo e o Kotlin patcheado nem chega a ser compilado. **O patch so vale no
  cliente nativo compilado depois dele**; um development build antigo continua
  com o player nao buscavel, por mais que o JS mude (`adb` mostra o dex sem
  `setAdtsExtractorFlags`). Fora da troca de fonte, a fonte conta como pronta
  pelo status (`currentStatus.isLoaded`): a propriedade `isLoaded` e falsa
  quando o audio **terminou**, e um seek a partir do fim e valido.
- **Sincronizacao so com servidor proprio.** O icone de sync da home e a tela
  de fila existem apenas quando ha um servidor self-hosted configurado. Quem usa
  so o Drive nao ve o icone nem uma lista de notas "pendentes" que nunca teria
  para onde subir; a rota de sync, se aberta por engano, mostra o atalho para
  conectar o servidor.
- **Analise em segundo plano com estado persistente.** A passada continua no
  servico quando o usuario sai da nota; etapa, blocos lidos, estatisticas e o
  documento parcial ficam em `services/analysisRun`, e a nota hidrata tudo ao
  reabrir. A ficha mostra o andamento num cartao no topo (rotulo por etapa,
  medidor por bloco, tempo e tok/s), e a propria nota mostra uma faixa viva que
  abre a ficha. A previa da transcricao nunca encurta durante a revisao: o texto
  parcial so substitui o visivel quando tem pelo menos o mesmo tamanho; o final
  e gravado no fim da passada.
- **Card de audio sem lixeira e com transcricao sempre possivel.** O botao de
  play fica sempre no mesmo quadrado de 38 dp do topo e vira pause/play quando
  o audio esta no player; nao existe uma lixeira separada. Tocar na area do
  tempo remove o audio (com confirmacao); o player e a onda tem os proprios
  alvos. Qualquer audio sem transcricao mostra o botao de transcrever, mesmo
  numa nota que nasceu sem audio ou num anexo que chegou depois; o motor local
  transcreve o audio principal e o servidor enfileira todos os audios da
  entrada.
- **Onda da gravacao nasce no centro.** A tela de gravacao le o medidor do
  microfone (dB, uma amostra a cada 50 ms) e escreve o nivel numa fila
  compartilhada. A onda inteira e **um unico `Path` SVG**, redesenhado na thread
  de UI quando uma amostra entra; nao ha trabalho por quadro nem uma view por
  barra, e a tela nao re-renderiza a cada amostra. A onda nasce no centro e
  cresce **so para a esquerda**: a primeira amostra aparece no meio da area e
  cada seguinte caminha para a esquerda, com um gradiente que desbota a ponta
  antiga (`growingWavePath` em `components/liveWaveAnimation`, testado sem
  Reanimated). O lado direito fica vazio; a onda nunca cobre a tela inteira. O
  tempo fica num
  componente proprio e a tela de gravacao nao re-renderiza a cada meio segundo.
  O dB nao vira altura por uma escala fixa: cada aparelho mede em um nivel
  diferente (ha telefone em que a fala fica perto de -20 e outro em que mal
  passa de -45), e uma escala fixa deixava a fala do segundo com um terco da
  altura. A onda observa a propria gravacao: o piso e o ruido de fundo (desce na
  hora, sobe 0,5 dB/s) e o topo e o pico da fala (sobe na hora, cai 3 dB/s), com
  faixa entre 10 e 36 dB. Assim a fala chega ao topo em qualquer aparelho, o
  silencio fica no traco minimo e um ruido constante nao vira barra. O envelope
  de ataque imediato e queda de 36 dB/s suaviza a cauda entre as amostras.
- **Gravacao manda no aparelho.** `services/heavyWork` reserva o microfone:
  enquanto a tela de gravacao esta aberta, transcricao e analise em andamento
  sao paradas no ponto seguro (o checkpoint fica salvo) e nenhum trabalho pesado
  novo recebe a vez; ao parar a gravacao, a fila volta a andar. A tela de
  gravacao tambem entra como superficie interativa (`enterInteractiveView`),
  entao sincronizacao, upload e analise de fundo esperam por ela. Pausar fecha o
  segmento no `MediaRecorder` (`stop`), o que libera o microfone e o indicador
  de privacidade do Android; retomar reabre e comeca um segmento novo. Como a
  concatenacao e por copia de bytes ADTS e o tempo da pausa nao conta, o audio
  final continua continuo e sem buraco.
- **O texto e editado no editor nativo.** Todo trecho de texto e o proprio
  `EnrichedTextInput` do app, montado desde a abertura: o toque, o cursor, a
  selecao, o Enter e a digitacao sao os do Android. Nao ha previa no meio do
  caminho, nem matematica de cursor, nem "condicoes" para o campo se comportar
  como um campo. O que o usuario ve em todos os estados e o campo de verdade,
  com o mesmo HTML que sera salvo. O editor e a nota nao trocam de aparencia
  depois de abertos: nenhum esqueleto, previa ou indicador entra na frente do
  texto enquanto algo carrega.
- **Uma leitura por trecho, por vez.** O editor nativo responde a um pedido de
  HTML por vez. Duas leituras do mesmo trecho ao mesmo tempo fazem uma delas
  falhar ("Component unmounted") - e o texto que o usuario escreveu nesse
  trecho ia embora. As leituras ficam em fila por trecho.
- **Um editor por trecho de texto, sempre montado.** So as midias cortam o
  texto, entao uma nota sem foto nem audio tem um unico campo nativo, e uma
  nota com tres audios tem quatro. Nao ha janela de visibilidade nem troca de
  campo no toque: como o texto da nota e um no so, o editor nao e remontado
  quando o cursor muda de linha; e o campo do Android que acompanha o cursor.
- **A nota so rola quando o cursor some.** A rolagem para o cursor e feita
  depois que o teclado abre e apenas se o cursor estiver fora da area visivel:
  antes, qualquer toque rolava o paragrafo inteiro para o topo da tela e o
  usuario perdia o texto que estava lendo.
- **Pausa do player fora do desmonte.** `player.pause()` do `expo-audio` e uma
  chamada sincrona que, no Android, termina em `AudioModule.runOnMain` ->
  `runBlocking(main)`. Executada durante o desmonte da nota, ela cai no dispatch
  de eventos do Fabric na thread principal e espera essa mesma thread: o app
  fica "nao responde" por 5 s (ANR reproduzido no emulador, com a pilha
  `EventBeatManager.tick -> AudioModule.runOnMain`). A pausa da saida e adiada
  para o proximo tick do JS (`usePauseOnUnmount`), onde `runOnMain` agenda na
  thread principal ja livre. Vale para qualquer chamada sincrona do
  `expo-audio` em cleanup de tela.
- **Diagnostico de digitacao.** O log de desenvolvimento separa o trabalho do
  app do quadro perdido: `[perf] typing` traz `js_ms` (o que o app fez),
  `frame_ms` (o tempo ate o proximo quadro), `chars` (o tamanho do no editado)
  e `rich` (quantos editores nativos estao montados). E o que distingue "o JS
  travou" de "a view nativa do editor e lenta".
  `[perf] note.rehydrate` marca o corpo remontando (que tira o editor do
  lugar).
- **Patch no editor rico.** `react-native-enriched-html` recalcula o estado de
  estilo do cursor a cada tecla e, no Android, emitia o evento de estado
  **mesmo quando o estado nao tinha mudado**: cada emissao monta um payload
  com todos os estilos, copia esse payload e despacha para o JS - dezenas de
  mapas nativos por tecla, na thread de UI. A comparacao que_exists no
  upstream ("nao emita se o payload for o mesmo") compara os *objetos* de
  mapa, que nunca sao iguais, entao nunca segurava o evento. O iOS da
  biblioteca ja faz o certo (so emite quando algo mudou); o Android nao.
  O mesmo arquivo tinha um segundo defeito: o span de paragrafo vazio
  (`EmptySpan`) era uma **classe local**, entao cada chamada criava uma classe
  nova e os spans anteriores nunca eram removidos - um span de paragrafo a
  mais a cada tecla, e o layout do texto ficava mais lento a cada tecla.
  O patch tambem faz o evento de **selecao** ser assincrono: o editor o
  despachava de forma sincrona (por causa de
  `androidExperimentalSynchronousEvents`), entao cada toque e cada tecla
  faziam a thread de UI esperar o JS - era o quadro perdido ao mover o cursor.
  `mobile/patches/react-native-enriched-html@1.1.1.patch` corrige os tres no
  Android. Como o patch e de codigo nativo, ele exige **rebuild** do
  development build (reload do Metro nao basta).
  Medido no aparelho antes do patch (nota de 11.852 chars, 56 nos): a tecla
  custava de 132 ms a 1.772 ms, crescendo a cada tecla, com `js_ms = 0` (o JS
  estava ocioso: o custo era todo nativo) e o corpo levando ~2 s para assentar.
- **Editor unico, 100% nativo.** O corpo da nota e uma lista de nos
  (`core/noteDocument`): texto rico, imagem e audio. Nao ha WebView no corpo:
  o texto rico vive em `EnrichedTextInput`, um campo nativo por no de texto, e a
  imagem e o audio sao componentes nativos no lugar. Isso elimina o cold start
  da WebView, o recarregamento do documento e o piscar da tela quando o texto
  muda. Todo trecho de texto e o campo rico, montado desde a abertura, com o
  texto formatado em todos os estados (negrito, titulo, lista, codigo, citacao,
  link): nao ha renderizador de leitura nem previa. O markdown continua sendo o
  formato salvo: o HTML vira markdown num debounce curto e no blur/saida, e
  nunca e mostrado. Fotos e audios entram na hora pelo arquivo local e sobem no
  sync ao sair da nota; a referencia `local:`/`attachment:` fica no markdown,
  sem caminho de aparelho.
- **Decisao: corpo nativo, sem WebView.** A alternativa era o texto rico numa
  WebView `contenteditable`, com o audio como card nativo entre os trechos. A
  alternativa foi descartada: ela nao servia ao requisito (texto rico, fotos e
  audios entre os trechos, markdown escondido e abertura rapida) e trazia cold
  start, recarga do documento e tremor na digitacao. O que existia da
  alternativa foi removido do app: `core/noteRuns`, `core/noteWebHtml`,
  `core/webviewBridge` e o seletor de editor em Opcoes nao existem mais.

## Temas e leitura

O app tem tres paletas: claro, escuro (cinza do Notion) e preto (AMOLED, o
padrao historico). A escolha fica em `Prefs`, no SecureStore; trocar de tema
atualiza a tela aberta sem recriar a navegacao nem o estado das notas.

- **Leitores da paleta ativa.** `colors` e `gradients` devolvem os valores da
  paleta selecionada. As telas e os componentes memoizados assinam `useTheme()`;
  os estilos estaticos usam `createThemedStyles`, que troca apenas as
  propriedades de cor da paleta base (AMOLED) pela ativa e memoriza a variante
  por tema. Layout, tamanhos, sombras e comportamento nao mudam.
- **Mesma nota, outra luz.** O editor e o HTML rico recebem a paleta atual
  (texto, links, codigo e citacao). O tema nao altera o markdown, o cursor nem
  o documento.
- **Ritmo de leitura do Notion.** O texto da nota usa 16 px, entrelinha 1,6 e
  espacamento de letras de 0,1 px (quando a plataforma do editor suporta), para
  o texto corrido nao ficar compacto.

## Importacao do Notion

O import do Notion roda **no navegador, no dashboard**, e nao cria contrato novo
de API. Ele le o export HTML (zip ou pasta), converte cada pagina em markdown e
usa os endpoints que ja existem: `POST /entries` (com id de cliente e
`recorded_at`), `POST /entries/{id}/attachments`, `PUT /entries/{id}/tags` e
`POST /entries/{id}/notes`.

Decisoes que sustentam isso:

- **Um documento ordenado, sem separacao de anexos.** O Notion desenha titulo,
  tabela de propriedades e corpo em sequencia. O dyarium so tem o corpo. O import
  monta a sequencia unica: descricao, conteudo util das propriedades (na ordem da
  tabela) e corpo. Imagem de propriedade (`Media`) e link de propriedade
  (`Post URL`) entram no topo, na ordem em que aparecem na tabela; imagens do
  corpo ficam exatamente no ponto do bloco. Isso preserva a posicao relativa sem
  inventar uma secao de anexos que o Notion nao tem.
- **Data original e data de importacao sao campos diferentes.** A propriedade
  escolhida na revisao (`Criado em`, `Data original` etc.) vira `recorded_at`, que
  e a data que a lista, a leitura e o calendario mostram. O import nao manda
  `created_at`: o servidor grava a hora da importacao, que aparece em Detalhes.
  O atributo `datetime` do `<time>` manda; o texto em pt-BR/en-US e o fallback.
  Data sem ano usa o ano da exportacao, nunca o ano da importacao.
- **Id deterministico.** O id da pagina do Notion (32 hex do `<article>` ou do
  nome do arquivo) vira o id da entrada. Reimportar o mesmo export nao duplica,
  nota existente nao e sobrescrita (so completada se estiver sem nota) e links
  entre paginas viram `[titulo](note:<id>)`.
- **Caderno Notion.** A tela oferece um clique para criar/reutilizar o caderno
  "Notion" e colocar todas as notas dele. O caderno e criado no inicio do
  processamento (para as notas ja nascerem dentro dele), mas so aparece na barra
  lateral quando a importacao termina; se nada for importado, o caderno vazio e
  removido. Notas ja existentes que estao em outro caderno sao movidas, sem
  sobrescrever o corpo.
- **Comentarios viram citacao.** Quando o export HTML inclui comentarios (a opcao
  "Include comments" do Notion), os comentarios de bloco entram como citacao na
  posicao do bloco e os de pagina no comeco da nota. A citacao leva o autor e o
  texto; o HTML gerado pelo Notion nao e documentado, entao a deteccao e por
  classes (`comment`, `comments`, `comment-thread`, `notion-comment`) e
  `data-comment-id`, e o `ul.toggle` com `span.user` que o export atual usa
  (summary "Comentarios da pagina"), sem confundir o token de sintaxe de codigo.
  Numa reimportacao, as notas existentes ganham so as citacoes que ainda nao
  estao nelas (o corpo atual e preservado e a versao do corpo protege contra
  edicao concorrente).
- **Sem rede externa.** Imagem externa (http) nao e baixada, arquivo/PDF/video
  anexado nao e importado e o HTML nunca e renderizado: o parser so produz
  markdown. Icone e capa, cores, colunas, synced blocks, sumario e propriedades de
  metadados ficam no relatorio de limitacoes.
- **Dependencia.** O unico pacote novo e `fflate` (MIT, cerca de 8 kB gzip),
  usado para ler o zip do Notion no navegador; a pasta descompactada usa so a API
  de arquivos do navegador.

## Worker opcional no navegador

O dashboard pode processar uma analise no computador do usuario, quando ele pede.
Nao e um quarto servico: e mais um worker da fila `jobs`, com presenca em memoria
(TTL de 60 s), lease de 120 s e heartbeat. O worker nao varre a fila: o botao
**Analisar** pede uma entrada especifica (`only_entry`) e o worker so a pega. Enquanto
esse pedido existe, o worker fica com `prefer_client` e os runners do servidor param de
reservar os jobs pesados (so `cleanup` continua); ao terminar, a preferencia cai e a VPS
volta a processar. Ligar o modo e ocioso nao enfileira, nao reserva e nao pausa nada.

O servidor nao muda de contrato: o navegador baixa o audio decifrado pelo endpoint
existente, sobe a transcricao por `PUT /entries/{id}/transcript` e a analise por
`PUT /entries/{id}/analysis` (com `origin: "browser"`). A fila, o lease e o retry sao
os mesmos; nao existe fila paralela. O nucleo de analise e importado de
`mobile/src/core`, entao app e navegador leem a nota com as mesmas regras.

Decisao: a presenca fica em memoria de proposito. Uma linha duravel poderia manter a
fila parada por uma aba que ja morreu; com TTL curto, o pior caso e o servidor esperar
um minuto e o lease expirar.

## Fluxo de dados

1. Cliente inicia um upload: `POST /uploads` com metadados e o SHA-256 esperado do arquivo.
   O app calcula o hash em pedacos de 1 MiB antes da primeira requisicao (o arquivo pode
   ter GiB), de modo que um audio local corrompido e recusado no `complete` em vez de
   virar uma entrada valida. O servidor reserva um `Upload` e responde com um id e o
   offset atual (0).
2. O cliente envia os bytes em partes: `PUT /uploads/{id}` com o header de offset. O servidor
   cifra o fluxo em streaming (AES-256-GCM) e grava o ciphertext no diretorio de dados.
   Nenhum byte em claro chega ao disco persistente.
3. O cliente retoma de onde parou: `GET /uploads/{id}` retorna o offset confirmado.
4. O cliente finaliza: `POST /uploads/{id}/complete`. O servidor valida tamanho, formato,
   duracao (via ffprobe, sobre um derivado temporario) e o SHA-256 do conteudo recebido.
   Em caso de sucesso, cria uma `Entry` e enfileira um job `transcribe`. Se o SHA-256 ja
   corresponde a uma `Entry` ativa, o servidor nao duplica: descarta o objeto recem-recebido
   e devolve a entrada existente (o audio e imutavel, entao o hash e a sua identidade).
   O mesmo vale para imagem: `POST /entries/{id}/attachments` aceita `X-Content-Sha256`;
   divergindo, o objeto cifrado e removido e a resposta e 422 `integrity`.
5. O worker pega o job, decifra para um diretorio temporario com permissao restrita, deriva
   a copia 16 kHz mono (e, opcionalmente, remove silencios), transcreve por trechos com
   checkpoint, grava `Transcript` e `Segment`, calcula metricas de audio e, se a analise
   estiver ligada, enfileira um job `analyze`.
6. O job `analyze` produz `Analysis` (sentimento, emocoes, pessoas, lugares, resumo).
7. A SPA consome a API REST e recebe atualizacoes por SSE.

## Maquina de estados da Entry

```
received -> validating -> stored -> queued -> transcribing -> transcribed
          -> (analyzing -> enriched) -> ready
```

- `received`: metadados registrados, upload em andamento.
- `validating`: `complete` recebido; validando formato, tamanho, duracao e SHA-256.
- `stored`: audio cifrado e integro; pronto para enfileirar.
- `queued`: job `transcribe` na fila.
- `transcribing`: worker processando.
- `transcribed`: transcricao e metricas gravadas.
- `analyzing`: job `analyze` em execucao (apenas se a analise estiver ligada).
- `enriched`: analise gravada.
- `ready`: estado terminal de sucesso (sem analise, transita direto de `transcribed`).

Estados laterais:
- `failed`: etapa essencial falhou apos esgotar as tentativas.
- `deleted`: entrada removida logicamente; dados removidos em job de limpeza.

Transicoes de estado sao persistidas com carimbo de tempo e registradas em eventos, para
auditoria e para o SSE.

## Maquina de estados do Job

```
queued -> leased -> running -> done
                          \-> failed -> (backoff) retrying -> leased ...
                                       \-> dead (apos max_attempts)
```

- `queued`: aguardando um worker.
- `leased`: reservado por um worker, com prazo (lease) e heartbeat.
- `running`: em execucao.
- `done`: concluido com sucesso.
- `failed`: falhou numa tentativa.
- `retrying`: aguardando o intervalo de backoff.
- `dead`: falhas esgotadas; requer intervencao manual.

Campos do job: tipo, payload, tentativas, max_attempts, `available_at` (para backoff),
`lease_expires_at` e o id do worker que detem o lease. Um job com lease expirado volta a
`queued` (recuperacao de worker morto).

## Revisao da transcricao

O whisper grava o texto cru em `segments.text` e nunca o sobrescreve. A revisao da IA e um
derivado por trecho (`transcript_revisions`), publicado **janela a janela**: cada janela
aceita e gravada e vira o evento `transcript.revised` antes da passada terminar. O leitor
(app ou dashboard) troca aquele trecho na hora; a analise so comeca quando a revisao
termina.

Tres estados precisam ser distinguiveis no payload e na tela, porque a diferenca entre eles
era invisivel antes:

- `revised_changed > 0`: a IA reescreveu algum trecho.
- `revised_changed == 0` e `revised_pending == 0`: a passada rodou e nao havia o que corrigir.
- `revised_rejected > 0`: parte dos trechos foi alcancada mas ficou sem revisao (resposta
  em formato inaceitavel ou trava de aceitacao). `revised_finished` continua verdadeiro.
- `revised_finished == false` (e `revised_pending > 0`) marca uma passada interrompida, que
  retoma de `revised_through`. O estado e gravado no servidor; sem ele, uma passada
  terminada com recusas parecia interminavel no app.

O mesmo vale para o aparelho: a revisao local grava o estado em `transcript_review` (contagem
de recusados, trecho alcancado e `finishedAt`) e so e considerada atual quando a passada
terminou. Uma passada interrompida retoma no boot; a compreensao ja medida e os indices
recusados continuam valendo. Uma revisao importada do servidor preserva o estado da passada,
para o chip nao ficar preso em "revisando" e para o aparelho nao refazer o trabalho.

Transcricao vinda do servidor e marcada com `transcriptOrigin: 'server'` e nunca e reenviada
como se tivesse sido transcrita no aparelho. Sem essa marca, cada abertura do app substituia
a linha em `transcripts`, criava uma notificacao falsa no sino e apagava a compreensao da
revisao. O esquema JSON pedido ao modelo local vem do chamador (`options.schema`); fixar o
schema da analise na chamada fazia toda janela da revisao voltar inutilizavel, em silencio.

Idempotencia: cada job deriva uma chave logica (por exemplo, `transcribe:{entry_id}` e
`analyze:{entry_id}`). A analise automatica e o clique manual usam a mesma chave: sem isso,
um clique durante a analise automatica abria uma segunda passada concorrente na nota. Um job ja concluido para a mesma chave nao e reexecutado, e
a gravacao dos resultados e feita em transacao, com upsert por chave natural.

## Analise por secao

A nota e lida em partes: cada titulo do texto escrito e a transcricao do audio viram uma
secao (`analysisInput` monta `TextSections` + a secao da fala). O pipeline analisa cada
secao com o texto inteiro dela e depois faz uma sintese da nota, que liga as leituras — por
isso `Result.Sections` existe ao lado de `summary`/`reading`. Uma secao maior que o limite
de uma chamada e dividida em janelas (entre paragrafos ou palavras), nunca truncada.

As secoes e as janelas independentes sao analisadas em paralelo, com concorrencia limitada
(`analyze_concurrency`; zero escolhe o padrao do runtime: uma chamada para llama.cpp, Ollama
ou o servidor OpenCode, tres para uma API hospedada). A ordem do merge nao muda, porque cada
chamada escreve no proprio indice. Um provedor que recusa o schema JSON estrito uma vez e
lembrado pelo resto da execucao: sem isso, cada janela gastava uma requisicao recusada antes
de cair no objeto JSON simples.

O que a analise entrega sao metricas: sentimento, emocoes, pessoas, lugares, temas,
momentos-chave e compreensao. A prosa e legenda disso, e o servidor a corta em codigo
(`limitProse`): resumo com uma frase e leitura com no maximo duas, em uma linha. Nao adianta
pedir pouco no prompt e aceitar um relatorio na resposta.

O orcamento de tokens de cada resposta vem do tamanho do texto (`answerBudget`), com o teto
do provedor como unico limite; `finish_reason: "length"` faz o cliente dobrar o teto e
tentar de novo. Modelos de raciocinio nao sao o padrao da interface: eles gastam o
orcamento pensando e sao marcados com "raciocínio" na lista de modelos.

## Notificacoes de processos concluidos

O sino da lista de notas le `GET /api/v1/activities`, que junta as transcricoes
gravadas e as execucoes de analise com `outcome: "ok"`. Nao e um estado efemero do
navegador: a lista sobrevive a fechar a aba e mostra o que terminou antes de ela abrir.
O navegador guarda apenas o instante da ultima leitura (para o selo de nao lidas), e cada
item abre a nota correspondente.

## Apagar audio

Remover o marcador do corpo e uma operacao do documento: o audio sai da nota e
continua no servidor. Apagar de verdade e o `DELETE /api/v1/attachments/{id}`,
oferecido no menu do player em qualquer audio (inclusive os que estao na pilha
do topo, sem marcador). A remocao leva a transcricao, os segmentos e a revisao
junto, e recalcula a duracao da entrada. Sem essa separacao, um audio removido do
corpo reaparecia na pilha do dashboard sem nenhuma forma de apagar.

## Modo escritor: livro = caderno, capitulo = entry

Um livro e um caderno com `kind = 'book'`; um capitulo e uma `Entry` com corpo
em markdown. Nao existe tabela de capitulos nem segunda entidade de conteudo: o
capitulo herda editor, autosave, versoes, lixeira, anexos, busca, sync e espelho
do app. A estrutura e plana (`chapter`, `part`, `front`, `back`) e uma parte e um
divisor na mesma lista, nao uma arvore.

A interface do livro so existe quando o caderno ativo e um livro. Fora dele, o
diario continua igual: "Todos os cadernos", Mapa, humor e Estatisticas usam
`exclude_books=1` no servidor. O app movel esconde livros no v1, mas continua
baixando o espelho para o futuro.

Decisoes de seguranca e integridade:

- ativar o modo escritor exige caderno sem nota viva; um caderno cheio oferece
  mover as notas para "Notas ao acaso", nunca apaga;
- desativar com capitulos exige conversao confirmada, que mantem os textos como
  notas e descarta apenas a estrutura;
- excluir um livro exige o titulo exato e manda os capitulos para a Lixeira com
  tombstones na mesma transacao, em vez de despeja-los no caderno padrao;
- o caderno padrao nunca vira livro;
- capitulo nao usa `archived`; o livro organiza por `chapter_status`.

Exportacao roda no navegador (DOCX com `fflate`, PDF pela impressao do
navegador, Markdown/TXT), sem renderizacao no servidor: a VPS e pequena e um
livro grande nao pode competir por RAM com o processamento. Imagens sao preto e
branco por padrao; `c=1` no markdown e a excecao de cor, respeitada no editor,
na leitura, no PDF e no DOCX.

A folha do livro tem uma medida so, guardada no caderno (`page_size`,
`page_margin_mm`, `body_px`, `body_leading`, `body_font`) e usada pelo editor,
pela leitura, pelo PDF e pelo DOCX. As fontes de livro sao auto-hospedadas em
`web/public/fonts` (Newsreader, EB Garamond, Libre Baskerville, Libre Caslon
Text, Tinos, Gelasio, Literata e Crimson Pro) para o editor e o PDF usarem o
mesmo arquivo; o DOCX so pode citar o nome. O A4 nao e formato de livro: fica
para o manuscrito na exportacao. O formato padrao de um livro novo e 14 x 21 cm. O editor mostra folhas de verdade: a largura e a medida
real da pagina, cada folha com a margem do livro e um espaco de fundo entre uma e
outra, e o numero da pagina na margem da seguinte. A divisao nao recorta o
documento nem cria paragrafos novos: ela mede as linhas ja renderizadas (line
boxes e altura util da folha), marca a primeira linha que nao caberia e insere um
widget de decoracao do ProseMirror naquela posicao. O widget nao faz parte do
markdown, do autosave, das versoes nem da exportacao; some quando o capitulo
fecha. Dividir o corpo em editores por pagina quebraria cursor, selecao e undo
entre folhas, por isso a folha continua por baixo e a quebra e uma camada de
layout. O PDF usa a mesma fonte, medida e entrelinha, entao as folhas batem com
as paginas impressas; no DOCX a fonte cai para Georgia e uma linha pode mudar de
pagina. A4 nao cabe na largura util com a sidebar de 300 px aberta, entao a folha
encolhe ate caber; 6 x 9 cabe na medida real. Abaixo de 640 px a folha ocupa a
tela e a divisao passa a ser a da tela, nao a da pagina impressa.

A capa e uma imagem recortada no navegador na proporcao da folha e guardada em
`book_covers`, uma por livro, com tipo e versao (`updated_at`). A lista de
cadernos carrega so `has_cover` e a versao; a imagem vem por
`GET /notebooks/{id}/cover`, o que evita baixar capas de todos os livros a cada
refresh. O PDF recebe a capa como data URL na pagina `cover` sem margem, antes da
pagina de titulo. A previa de leitura usa a mesma imagem e a mesma medida da
folha; o fundo escuro e a barra fixa existem so para olhar a pagina, nao entram no
PDF.

O ritmo nao e derivado das revisoes: `writing_days` guarda o saldo liquido de
palavras por livro e por dia, somado na mesma transacao que grava o corpo. E o
unico jeito barato de bater o numero entre dispositivos e de sobreviver a
limpeza do navegador; o dia e a data do servidor. O plano do capitulo fica em
campos proprios (`chapter_beats`, `chapter_notes`) para nao sujar o corpo e nao
entrar na exportacao.

## Decisoes e justificativas

- SQLite em WAL: um arquivo unico, transacoes ACID, leitura concorrente. Adequado a um
  diario pessoal. O acesso fica atras de uma interface de repositorio para permitir Postgres.
- Migrations com runner proprio e `embed`: atende a preferencia por biblioteca padrao e evita
  dependencia externa; a tabela `schema_migrations` guarda a versao aplicada.
- whisper.cpp como subprocesso: isola memoria e falhas do processo Go; permite trocar de
  modelo por configuracao e medir o pico de RSS do processo filho.
- ffmpeg/ffprobe como subprocesso: ferramenta madura para duracao, loudness e deteccao de
  silencio, sem reimplementar decodificacao de audio.
- Cifra em streaming no PUT: evita qualquer janela de audio em claro no disco persistente.
- Derivados em diretorio temporario: mantem o original imutavel e simplifica a limpeza.
- Dedupe por SHA-256 no `complete`: como o audio nunca muda, o hash e a identidade do
  conteudo. Reimportar o mesmo arquivo (por exemplo, compartilhado duas vezes no app) nao
  cria entrada nem transcricao duplicadas; entradas removidas nao contam para o dedupe.
- Integridade conferida nas duas pontas: o app valida os segmentos AAC (tamanho e cabecalho
  ADTS) antes de concatenar e falha o fechamento em vez de marcar como gravado um audio
  truncado; e envia o SHA-256 do arquivo final no inicio do upload, para o servidor recusar
  o que chegou diferente do que foi gravado. Nenhum dos dois lado "conserta em silencio".
- Toda `Entry` tem titulo e dia: quando o cliente nao informa, o servidor deriva o titulo do
  nome original do arquivo (ou da data/hora) e usa a hora de criacao como `recorded_at`.
  Isso mantem a linha do tempo e o calendario do dashboard sempre preenchidos, inclusive
  para fontes como o Telegram.
- Chave mestra e token sem configuracao manual: no primeiro boot, se nao vierem do
  ambiente, a chave mestra e gerada e persistida em `/data/master.key` (0600) e a instancia
  entra em modo setup ate o operador definir o token em `/setup` (persistido em
  `/data/token`). Mantem o self-hosting simples sem abrir mao de override por ambiente.
- Analise por HTTP compativel com OpenAI: funciona com Ollama local, llama.cpp embutido ou
  qualquer provedor, e pode ser desligada sem afetar transcricao e metricas.
- Dois runtimes locais, escolhidos no dashboard: o Ollama e um servico do compose, sempre no
  ar mas sem carregar modelo ate uma analise; o llama.cpp e um `llama-server` dentro da
  imagem, iniciado sob demanda e liberado por inatividade. O segundo nao exige socket do
  Docker nem um container extra, e funciona so com a imagem e o volume de modelos.
- Um motor pesado por vez: antes de transcrever, o processo do llama.cpp e encerrado se
  estiver ocioso; assim whisper e modelo de linguagem nao disputam a RAM de uma VPS pequena.
- Frontend embutido via `go:embed`: um unico artefato para distribuir.
- SSE para atualizacoes: unidirecional, simples, funciona atras do proxy de desenvolvimento.
- Caderno obrigatorio por nota, com o padrao "Notas ao acaso" criado por migracao: separa
  trabalho, estudo e outros conjuntos sem permitir nota orfa. O app abre no ultimo caderno
  (preferencia local), o web usa a mesma ideia na sidebar. As notas sao ordenadas pela data
  real (`recorded_at`), nao pela data de importacao.
- Tags como eixo transversal (N:N) e cadernos como colecao (1:N): as duas coisas respondem
  perguntas diferentes. A cor pastel e deterministica a partir do nome, para a tag criada
  offline ja aparecer igual no servidor e no dashboard.
- Subnotas desativadas: a arvore `parent_id` nao e mais criada nem exibida; os dados
  existentes ficam no banco ate uma remocao futura. Cadernos e tags cobrem a organizacao
  que as subnotas tentavam resolver.
- Editor da nota: o corpo e uma lista ordenada de nos (`core/noteDocument`).
  Texto, imagem e audio sao o mesmo tipo de coisa: um no do documento. Cada no de
  texto tem o seu editor rico nativo; a insercao no cursor divide o no na posicao
  visivel exata, fechando e reabrindo enfase/codigo quando necessario. O HTML do
  no vira markdown no debounce (800 ms), no blur e no `flush`; `core/noteHtml`
  preserva enfase, listas, titulos, citacao, link e codigo. O audio guarda a
  referencia (`local:`/`attachment:`), a duracao no marcador e a transcricao no
  cache da pilha; o player e um card entre os paragrafos, nao um campo da nota.
- Abertura sem trabalho de fundo: enquanto a nota esta aberta, upload/rede e pulls esperam
  (`noteIsOpen`), a pilha de audios so revalida depois da transicao, o audio nao e
  decodificado ate o play/seek e a busca de anexos nao lista o diretorio inteiro (checa as
  extensoes conhecidas direto). A transcricao local usa no maximo 2 threads (o app continua
  respondendo), mostra a porcentagem no card do audio e na notificacao (barra de progresso)
  e o progresso so notifica quando o percentual inteiro muda. A analise local usa 2 threads
  (1 no modo de economia) e para quando a nota perde o foco: antes eram 4 threads rodando
  em segundo plano, e entrar/sair de qualquer tela custava dezenas de segundos.

- Autor da nota e um rotulo (`self`, `other`, `mixed` ou vazio), nao uma entidade: o
  diario e privado e de um dono so; "outros" cobre citacao, discurso e audio importado
  sem inventar uma pessoa. O autor efetivo e a escolha da nota ou o padrao da instancia
  (`all_notes_mine`), e so muda como a IA le a primeira pessoa. O nome do dono
  (`owner_name`) e a identidade do diario, usada no prompt e no centro do mapa.
- Mapa de relacoes derivado, nunca uma tabela paralela: `GET /graph` agrega `entities` e
  `entry_entities` (mencoes e co-ocorrencia por nota) e, no foco, as notas e seus links.
  Decisoes sao entidades `decision`, como temas e pessoas. Renomear guarda o nome antigo
  em `entity_aliases`, entao a proxima analise que ainda usar a grafia antiga cai na mesma
  entidade em vez de criar uma duplicata. Quando a pessoa e o proprio dono, "sou eu" apaga
  a entidade duplicada e guarda a grafia em `owner_aliases`; o centro do mapa e a unica
  representacao do diarista e a leitura resolve o nome para `owner_name`.
  A reescrita do texto troca **nome por nome**, nunca gramatica: pronomes, artigos e
  papeis genericos ("eu", "a gente", "pessoa") resolvem no mapa estruturado, mas nao
  entram na prosa. Sem isso, marcar a pessoa "eu" como "sou eu" transformava a citacao
  "eu fiz isso" em "Joseti fiz isso". Grafias com menos de tres letras tambem ficam
  fora da prosa ("li", "vi" e "ja" sao palavras), e continuam valendo no mapa.
  Cada edicao de entidade (renomear, mesclar, icone, "sou eu") guarda antes uma foto das
  linhas afetadas em `entity_edits`; o "Desfazer" do painel restaura entidade, aliases,
  vinculos e grafias do dono. Mesclar apaga a origem e soma contagens, entao o desfazer
  precisa da foto, nao de uma operacao inversa. So a edicao mais recente ainda de pe pode
  ser desfeita, e a restauracao carimba `updated_at` como agora para vencer copias antigas
  em outros clientes.
  O cliente desenha em canvas com forca local e tamanho relativo ao maior no da visao;
  o servidor nao manda layout nem posicao. O mapa inclui todas as notas, inclusive as de
  autor "outros": o diario e do dono, mesmo quando a fala e de outra pessoa.
- No aparelho o mapa e independente: o app reproduz as mesmas quatro tabelas
  (`entities`, `entity_aliases`, `entry_entities`, `owner_aliases`), deriva os vinculos
  ao salvar cada analise e calcula o layout localmente, sem chamar `GET /graph`. O desenho
  usa a mesma relaxacao de forcas do dashboard (repulsao, mola pelas ligacoes e ancora no
  dono) e o mesmo tamanho relativo por mencoes, entao as duas telas tem a mesma cara. O
  dono liga so as bolas mais mencionadas e sao elas que puxam o resto pela co-ocorrencia,
  o que da a teia em vez de um leque de raios; o
  resultado e deterministico. A relaxacao nao e pre-calculada: `graphSim` roda na thread de
  UI (`useFrameCallback`) e assenta em cerca de quatro segundos, devagar e sem parar de
  repente, como a simulacao do Obsidian; e **um** passo por quadro de 16,7 ms (tres num
  quadro longo), com o `alpha` caindo a 0,98 por passo. Dois passos por quadro custavam
  metade do orcamento de 60 fps so na fisica quando o mapa tem 120 bolas. A semente entra comprimida -- o mapa
  nasce menor e se abre --, senao as bolas ja nasciam no lugar final e a fisica parecia
  parada. O passo puro e testavel em Jest; o teto de trabalho por quadro tambem
  (`graphPerf.test.ts`).
- **Zoom e so a camera.** Bolas e ligacoes vivem sob a matriz da camera; um gesto de pinca
  muda uma matriz e nao reconstroi geometria nenhuma. Foi essa a causa do zoom a 5--10 fps: o fator de abertura reconstruia
  dezenas de caminhos do Skia por quadro, e os rotulos recalculavam posicao e opacidade por
  quadro. Ficou como no grafo do Obsidian, cujo zoom tambem e a camera: os nomes
  aparecem com um limiar (1,15x o encaixe), entao no encaixe o mapa e so bolas e ligacoes. O texto e desenhado em **pixels de tela, com fonte fixa**, e nao em unidades do
  grafo: escalar o texto pela camera muda o tamanho em pixels a cada quadro do zoom, o Skia
  perde o cache de glifos e re-rasteriza todos os nomes por quadro -- era o que derrubava o
  gesto para ~45 fps com os nomes na tela. A camada de nomes tem estado proprio, filha do
  canvas: trocar a lista re-renderiza so ela, nunca as bolas e as arestas.
- **Arrastar um no.** Dedo em cima de uma bola prende a bola sob o dedo (`dragNode`) e a
  fisica roda em volta dela com a temperatura elevada, entao a vizinhanca acompanha; soltar
  reaquece a simulacao e as ligadas se acomodam. Dedo no fundo move a camera, com folga de
  30% alem do desenho. Arrastar o dono move a ancora da simulacao e, ao soltar, a camera
  desliza ate ele -- o mesmo comportamento do mapa do dashboard web.
- A cena e desenhada em poucos nos do Skia na thread de UI -- um caminho por tipo e
  opacidade para as bolas e um `Points` em modo linha por tipo e faixa de peso para as
  arestas --; nenhum componente do React re-renderiza durante o movimento e nenhuma
  opacidade de grupo e animada (camada por quadro derrubava o mapa). As arestas eram
  `moveTo`/`lineTo` num `SkPath`: com 425 ligacoes davam 850 chamadas JSI por quadro e
  derrubavam a thread de UI para ~15 fps durante a fisica; um `Points` leva um array de
  pontos e uma chamada. Foi por isso que o tracejado da mencao saiu: `DashPathEffect`
  obriga o Skia a recontar o caminho no CPU a cada quadro, e o grafo do Obsidian nao
  traceja ligacoes. A camera vai ao Skia como array de numeros derivado das shared values,
  com a translacao do centro da tela explicita: o Skia nao tem origem no centro da view como
  o RN, e shared value solto dentro do array vira erro de JSI.
- **Quem mede o gesto e o aparelho.** Em desenvolvimento, `src/dev/frameMeter.ts` registra o
  intervalo entre quadros da thread de UI e imprime `[frame] ... p50 p95 max >16` a cada 120
  quadros no log do Metro. E o numero que vale para dizer se o gesto esta a 60 fps; tempo de
  render do React nao diz nada sobre o desenho. O controle e o pan: um pan nao reconstroi
  geometria nem recalcula nome nenhum, entao se o pan e o zoom medem parecido, o gargalo e
  rasterizacao do aparelho e nao o app. No emulador sem GPU (SwiftShader) isso ficou
  evidente: pan p95 183 ms e zoom p95 100 ms com p50 16,7 ms nos dois -- mesmo trabalho de
  app, mesmo custo de raster. Numa GPU de verdade a matriz da camera e gratuita.
- A lista de nomes e recalculada uma vez, 60 ms depois da ultima mudanca de zoom
  (`LabelLayer`): numa rajada de toques nos botoes, trocar a lista a cada toque
  re-renderizava o canvas no meio do gesto. O encaixe mostra o conjunto inteiro dentro da
  faixa acima da folha, com o que e periferico pequeno, e o arrasto nunca tira o desenho da
  area disponivel. Abrir uma bola troca a
  visao: ela, as relacoes dela e as notas que a citam passam a ser o desenho inteiro, com
  as arestas de nota mais finas e apagadas (o tracejado saiu: `DashPathEffect` recontava o
  caminho no CPU a cada quadro), como no foco do `GET /graph`. O tamanho de cada bola e
  relativo ao maior da visao e o dono fica sempre maior que a entidade aberta, para marcar
  de onde parte tudo; tocar no dono devolve o mapa inteiro. O dono e so a maior bola do
  desenho -- o dobro da segunda maior, **com a cor dela**, o mesmo preenchimento e o mesmo
  traco; o disco translucido a parte saiu. A colisao separa por posicao (metade da
  sobreposicao por passo, com teto de 2,5 unidades), nao so empurrando a velocidade: com a
  fisica fria varias bolas ficavam encostadas. A ligacao nao tem cor: usa a cor
  do texto do tema e a grossura mostra a proximidade, em tres faixas de peso. O encaixe
  aproveita a faixa inteira, entao as bolas quase se encostam, com o dono sempre maior. A
  folha tem tres alturas e
  a altura cheia rola todos os trechos da entidade.
  Para o desenho nao crescer sem limite, o app desenha no maximo 120 entidades (as mais
  mencionadas) e 120 notas no foco, como os limites do servidor; o painel de detalhe lista
  todas as notas e trechos. A tela da entidade carrega em tres camadas, na ordem em que se
  le: o humor sai direto das ligacoes que ja vieram no recorte, os trechos (texto e
  transcricao) so da entidade escolhida -- 15 na primeira pagina, mais 30 a cada "Ver mais"
  no fim da lista, porque uma nota pode render centenas de trechos -- e o grafo focado entra
  por ultimo, so quando o painel assenta. Cada camada reserva o lugar
  com um esqueleto estatico (sem shimmer: animacao de carregamento custa quadro) e nao
  desmonta a tela anterior. A previa do mapa dentro da tela da entidade e estatica
  (`interactive={false}`): semente sem compressao e sem animacao de camera, porque nao ha
  gesto para acompanhar e um segundo canvas animando custava quadro a toa. La o desenho nao
  e o mapa inteiro: `buildEntityPreview` deixa so a entidade e ate 25 relacoes dela, e
  `layoutRelationPreview` usa a mesma espiral do mapa geral -- angulo aureo e raio crescente,
  entao algumas bolas ficam mais para dentro e outras mais para fora. Os nomes aparecem sem
  zoom (`showLabels`) no mesmo sentido do no em relacao ao centro: bola de baixo, nome
  embaixo; de cima, nome em cima; da esquerda, a esquerda. Quando o nome encosta em outro
  ele anda mais para fora, no mesmo sentido, e na borda da tela desliza para dentro sem
  mudar de lado; o deslocamento vai junto para o desenho. Sem gesto para
  aproximar, o limiar de zoom do mapa interativo nunca seria cruzado; e o nome ao lado de
  uma bola boiava entre duas, sem dizer a qual pertencia. Abrir o mapa nao
  parseia payload de analise nem transcricao:
  so identificacao, caderno e chaves sao lidos; os trechos e o tom do Humor sao carregados
  sob demanda, e analises antigas sao derivadas em segundo plano, em lotes curtos, sem
  bloquear o primeiro gesto.
  Renomear, trocar icone e "sou eu" sao aplicados no SQLite local e enfileirados em
  `entity_outbox`; o pull empurra a fila e aplica o catalogo de `GET /entities`
  (`updated_at`, `aliases` e `owner_aliases`), entao as duas pontas convergem sem
  depender da rede para abrir o mapa.

## Ambientes independentes

O app e o servidor sao pares independentes: cada um tem banco proprio, chave
propria e funciona sozinho. A conexao e opcional e reconcilia conjuntos por id;
nao existe espelho nem autoridade de um lado. O contrato normativo (identidade,
uniao, tombstone permanente, versoes, anexos portateis e falha/retomada) esta em
`docs/sincronizacao.md`. A identidade do servidor e gerada no primeiro boot em
`/data/instance.id` e exposta em `GET /api/v1/version`; a URL nunca e identidade.

Cada etapa (transcricao e analise) tem o proprio lugar e nao troca sozinha
enquanto o ambiente escolhido existe. Quando o ultimo servidor e desconectado,
uma etapa que apontava para ele passa para o cliente (aparelho; sem modelo, o
provedor online com a chave local; sem nenhum, desligada). E uma acao explicita
de quem desconectou, nao um fallback silencioso. Sem servidor, uma nota local
nunca depende de `entryId` para transcrever no aparelho ou online.

O lugar de cada etapa (transcricao, analise) tambem nao depende do outro lado: ao
desconectar o ultimo servidor, uma etapa escolhida como `server` passa para o
cliente (aparelho com modelo instalado, senao online com a chave local, senao
desligada) e e persistida. Uma nota nunca fica presa esperando um ambiente que
deixou de existir.

## Limites e configuracoes relevantes

- Duracao maxima de audio: 50 minutos (configuravel por ambiente).
- Gravacao continua em AAC ADTS: o app nao para/reabre o microfone a cada
  minuto. A unica parada deliberada e a pausa do usuario, que precisa liberar o
  microfone (privacidade) e por isso fecha um segmento; retomar abre outro e a
  concatenacao emenda por bytes, sem o tempo pausado. Um app que morre no meio
  tem o arquivo vivo adotado na retomada.
- O app grava um audio por nota. Nota ja sincronizada (ou com audio local) nao aceita um
  segundo audio pelo celular; a pilha do servidor e somente leitura no app.
- Tamanho maximo de upload: configuravel por ambiente.
- Formatos aceitos: wav, mp3, m4a, ogg, flac, aac, adts (configuravel).
- Concorrencia de workers: padrao 1, dado o pico de memoria do whisper.
- Analise local no servidor: minimo realista de 2 GB de RAM para transcrever e analisar no
  mesmo host; em 1 GB, apenas transcricao com `tiny` e analise no aparelho ou hospedada.
- Corte de silencio na transcricao: booleano em `Settings`, desligado por padrao.

## Backup local

- O backup copia todas as notas (texto, transcricao, audio e imagens) para uma pasta
  escolhida pelo usuario (SAF), com manifesto e md5 por arquivo. A rotina automatica
  (desligado/diario/semanal/mensal) confere, ao abrir o app ou acordar o sistema, se o
  limite (00:00 local) ja passou; a hora exata nao e garantida pelo sistema operacional.
- O manifesto carrega `textSha256` (SHA-256 do texto da nota). Ao restaurar, o hash e
  conferido; divergencia aborta com `BackupError('corrupt')`. Backups antigos sem o campo
  seguem compativeis (o campo e opcional).
- Desde a versao 3, o manifesto carrega tambem o conhecimento local do aparelho: as
  analises guardadas, os blocos ja lidos da analise local, as entidades e aliases do
  mapa, os vinculos nota-entidade, as rejeicoes, os nomes "sou eu", as posicoes do mapa
  e o nome do dono. Restaurar um backup devolve a ficha e o mapa sem sincronizar nada:
  o app e um cliente independente e o que ele ja sabia tem de estar na pasta.
- O manifesto leva ainda os marcadores do que ja foi trocado com cada ambiente
  (`transcript_sync`, `analysis_sync` e as versoes por ambiente). Sem eles, o primeiro
  sync depois de uma restauracao acharia que nunca viu transcricao nem analise e baixaria
  tudo de novo — o oposto de trocar so o que falta.
- Restaurar **nao e editar**: o `updatedAt` da nota continua sendo o da ultima mudanca
  real, e so o carimbo do relogio hibrido e refeito (o que protege a nota de um tombstone
  antigo do servidor). Sem isso a reconciliacao veria a biblioteca inteira como alterada
  e reenviaria tudo.
- Manifestos v2 continuam legiveis. Eles nao tem esse bloco, porque ele nunca esteve no
  arquivo, e restauram apenas as notas.
- Nada do conhecimento restaurado sobrescreve o que ja existe no aparelho: restaurar
  duas vezes, ou depois de uma analise nova, mantem o trabalho mais recente.

## Cofre no Google Drive (web)

O web e um cliente local-first: o banco vive no navegador (wa-sqlite sobre OPFS) e o
Drive do proprio usuario e a copia que sobrevive a troca de aparelho. Nao existe banco
por usuario no backend, e o Worker nao ve conteudo de nota.

**Contexto seguro e obrigatorio.** O OPFS so existe em HTTPS ou localhost; o VFS de
IndexedDB nao substitui (ver `docs/local-first-spike.md`). Em `http` por IP o banco nao
abre e a tela diz para usar HTTPS/localhost em vez de mostrar `disk I/O error`. Para
testar em dev use o `tailscale serve` em `:8445` (HTTPS), nunca `http://<ip>:5173`.

**Login.** Fluxo de authorization code com PKCE: a aba vai ao Google, volta com um codigo
de uso unico e o Worker do site (`worker/auth.ts`) troca o codigo com o client secret. O
Worker guarda o refresh token cifrado com AES-GCM no D1 (`auth_session`), sob um id de sessao
opaco; o navegador recebe so um access token de cerca de uma hora e esse id, guardado em
`localStorage` (`dyarium.auth.session`). O id so serve para o Worker emitir token; nao e o
refresh do Google e e revogado no sair. O access token continua so na memoria e na sessao da
aba (`sessionStorage`, `dyarium.drive.session`). Escopo `openid email profile` +
`https://www.googleapis.com/auth/drive`: o Drive inteiro da conta, porque `drive.file` e por
client id e o cofre de um cliente ficaria invisivel ao outro. O client ID e publico
(`VITE_GOOGLE_CLIENT_ID`); o client secret e o `TOKEN_KEY` ficam como secrets do Worker.
Nada de token, refresh ou nota vai para log.

**Sessao sem janela.** Com o id de sessao, o site pede um token novo ao Worker
(`/auth/token`) em silencio, no carregamento e quando a hora vence: qualquer aba, depois de
fechar e abrir, sem tela do Google, por 90 dias deslizantes. Sem id de sessao o Worker
responde 401 e a primeira tela pede Google ou offline, como antes. O cofre local abre mesmo
sem sessao; o Drive fica `reconectar`. Sair (`/auth/logout`) revoga o refresh no Google,
apaga a linha e o id local. O Worker nunca le nota, audio ou transcricao: so guarda a
credencial.

**Primeiro acesso.** O Google e a acao principal da primeira tela; escolher uma pasta ou
seguir so naquele navegador sao caminhos secundarios, em link discreto. Quem entra com Google
ganha identidade e cofre no Drive na mesma passada.

**Identidade.** O perfil (`name`, `email`, `picture`) e so exibicao, nunca autorizacao: fica
no `localStorage` (`dyarium.account`) para a foto pintar antes de qualquer rede e e apagado
ao sair. A foto vive no canto (rodape da barra lateral, trilho recolhido e barra do celular)
com um ponto de estado — cheio: Drive conectado; anel: sessao vencida; tracejado: sem conta.
Tocar abre a folha da conta, com nome, e-mail, tamanho do cofre, ultima sincronizacao e as
duas acoes deste navegador: sincronizar e sair. Sair encerra a sessao, apaga o perfil, a
marca do Drive e revoga o token em melhor esforco. Nome e foto so mudam na conta Google; a
folha tem o link para la.

**Sessao sem janela.** O login interativo e so a primeira vez em cada navegador; depois o
Worker renova em silencio. Sem sessao no Worker, o app abre no cofre local (com perfil em
cache) e a linha do cofre mostra `reconectar`, que leva a pagina do Drive. A abertura
automatica nunca abre o Google sozinha: sem id de sessao, o primeiro acesso pede Google ou
offline.

**Aviso de perda.** Em webview de Instagram/WhatsApp/Telegram o armazenamento pode ser da
aba, e o Google recusa OAuth ali (`disallowed_useragent`). Nesse navegador a primeira tela
troca o botao do Google por `Abrir no navegador`, e a nota sem sessao do Drive mostra
`não salvo` com o texto pronto para copiar. O app pede `navigator.storage.persist()` no
primeiro uso; negado nao impede o cofre, mas a tela nao promete o que o navegador nao
garantiu.

**Layout.** A pasta `Dyarium/` na raiz do Drive e o cofre, sem subpasta por cofre:
se houver mais de uma `Dyarium` (sobra de um build antigo com `drive.file`), web e app
escolhem a que tem `key.txt`. O app remove a duplicata vazia; pasta com arquivo nunca e
apagada.

```
Dyarium/
  key.txt                    codigo de recuperacao (26 caracteres), claro
  manifest.json              caminho, id, kind, sha256 do conteudo, tamanho e data; claro
  backup.enc                 retrato v1, so as notas: o formato que app e web entendem
  state.enc                  retrato v2: notas ricas, cadernos, analises e ajustes
  notes/<AAAA-MM-DD>-<slug>.md
  books/<livro>/<NNN>-<capitulo>.md
  books/<livro>/capa.<ext>
  projects/<projeto>/<NNN>-<slug>.md
  attachments/<id>.<ext>
```

Desde a versao 5 do manifest, o texto, a imagem e o audio ficam em claro: o Drive abre a
nota e toca o audio sem chave. O unico segredo e a chave do provedor, que continua cifrada
dentro do `state.enc` (AES-256-GCM, envelope `iv||ciphertext`). O `.enc` por arquivo da
versao 4 ainda e lido, entao uma pasta antiga abre sem conversao; na primeira sincronizacao
o arquivo em claro e escrito e o `.enc` antigo entra em `deletes`. O `sha256` do manifest e
do conteudo em claro: e o que permite saber, entre uma sincronizacao e outra, o que nao
mudou, e o que confere, na restauracao, que o arquivo nao foi truncado.

**Dois retratos, um por cliente.** `backup.enc` e o contrato que app e web entendem (versao
1: notas com titulo, datas, caderno, tags e texto) e os dois o leem com validador estrito. O
estado completo vai em `state.enc` (versao 2: notas com transcricao e capitulo, cadernos,
analises e configuracoes), selado com a mesma chave. Restaurar prefere `state.enc` e cai para
`backup.enc` quando o cofre e antigo, sem erro. A separacao existe porque os dois clientes
escrevem na mesma pasta: um formato unico faria um cliente apagar o que nao conhece, e o
outro quebrar a restauracao. Pasta e `.zip` seguem a mesma divisao.

**Os dois clientes gravam o v2.** O app le `state.enc` quando existe e sobe a uniao por id:
nota e caderno com `updated_at` mais novo vencem, ids diferentes coexistem. Ele regrava as
notas ricas e os cadernos que entende e devolve intactas as analises e as configuracoes que
nao interpreta — ausencia nunca apaga. O `backup.enc` v1 continua sendo escrito com a mesma
uniao projetada, para uma versao antiga do app nao ficar de fora. No aparelho, o envio
automatico e debounced depois de uma edicao e roda tambem ao voltar ao primeiro plano; o
botao "sincronizar" faz o mesmo caminho.

**Primeiro plano nao baixa o cofre inteiro.** O auto-sync compara `modifiedTime` e tamanho de
`state.enc`, `backup.enc` e `manifest.json` com a assinatura do ultimo retrato lido. Se os
tres estao iguais, para na leitura dos metadados, sem aplicar e sem baixar corpo. A assinatura
e regravada depois de um envio. A uniao tambem nunca rebaixa transcricao: quando o lado mais
novo nao tem o texto ou os segmentos, os do outro lado entram; texto sem segmentos mantem os
segmentos locais, que sao o que a tela da nota mostra.

**Sair apaga o cache da conta.** O "sair" do Drive no app sobe o retrato completo, le de
volta e confere que toda nota e caderno locais chegaram; so entao apaga o SQLite, os audios,
as imagens e as capas em cache, e limpa a sessao e o perfil. Sem sessao e com dados
pendentes, ele recusa e pede para reconectar: expiracao de token nunca apaga nada. Sem
conta, o app abre vazio no modo local-first, sem tela de login.

**A chave nao aparece na interface.** O `key.txt` guarda o codigo de 26 caracteres que
deriva a chave, e ele existe para o login abrir o mesmo cofre em outro aparelho — nao para
o usuario anotar. Decisao de 23/11: quem tem a conta Google tem a prova de posse e a
responsabilidade sobre a senha dela; o app nao mostra mais o codigo em Configuracoes. A
consequencia aceita e que perder a conta Google (e as pastas ou zip com `key.txt`) significa
perder o cofre: nao existe segunda via fora do Drive.

**Sincronizacao.** `planVaultLayout` compara o banco com o manifest anterior e devolve so o
que mudou; `folderSync` agenda a gravacao depois de dois minutos de silencio (maximo de
quinze). O mesmo plano serve para a pasta do computador (File System Access) e para o Drive
(`DriveFolder`, em `web/src/local/driveFolder.ts`), porque as duas superficies expoem a mesma
interface de pastas e arquivos. Nada e reescrito quando nada mudou.

**Retrato acompanha o layout.** Depois de toda gravacao que escreve ou apaga arquivo,
`folderSync` chama o gancho registrado por `vaultCloud` e re-sela `key.txt`, `backup.enc` e
`state.enc` na mesma pasta. Sem isso o layout ficava novo e o retrato velho: a restauracao
em outro aparelho lia `state.enc` e nao via a nota recem-criada; pior, o plano seguinte
comparava o manifest do Drive com o banco local e apagava o arquivo que nao tinha restaurado.
Se o selo falhar, o cofre continua sujo e uma flag de snapshot pendente faz a proxima
sincronizacao re-selar mesmo sem mudanca de layout. Escrever o retrato a cada rajada custa
ler e selar o acervo uma vez por rajada, o mesmo custo do "salvar" manual.

**Outro aparelho.** Entrar com o Google num navegador novo le `key.txt`, adota o codigo,
baixa `state.enc` (ou `backup.enc`, no cofre antigo), decifra com a chave derivada e aplica
com `applySnapshot`, que nunca sobrescreve nota local mais nova que o retrato, nem analise
feita aqui, nem configuracao ja alterada. Cadernos voltam com nome, tipo e ordem. O cofre por
tipo serve para inspecao e para restauracao futura arquivo a arquivo; o retrato e o caminho
de restauracao completa, porque carrega titulo, datas, caderno e texto de cada nota.

**Anexo nao segura o login.** O retrato so tem metadado: o que o login guarda de cada anexo
(ou de cada capa) e id, nota dona, tipo, tamanho e o caminho do arquivo (`.md`, o audio em
claro ou o `.enc` antigo), sem baixar byte nenhum. A nota aberta ja mostra o player e a
imagem como pendentes; o audio ou a imagem desce quando o usuario toca nela
(`attachmentFetch`, em `web/src/local/attachmentFetch.ts`), guiado pelo `manifest.json` v5
(`entry_id`, `content_type` e o sha256 do conteudo; o v4 continua legivel), e o byte fica no IndexedDB como
qualquer anexo local. Um arquivo corrompido falha so naquele anexo, e a proxima abertura
tenta de novo. O metadado com caminho tambem e o que impede o sync de tratar "ainda nao
baixado" como "apagado": o plano preserva a entrada remota enquanto o registro local
existir, e so apaga quando o anexo (ou a nota dona) sai de verdade do banco. Capas seguem a
mesma regra de metadado; os bytes voltam no fim do segundo plano, porque sao poucos e
pequenos.

**Abrir o cofre: casca agora, cofre depois.** `openDriveVault` restaura quando ha `key.txt`,
aplica o retrato e le o resumo do `manifest.json`, e so entao devolve: a lista ja pode
aparecer. As opcoes sao explicitas — `attachments: "skip" | "all"` e
`sync: "background" | "now"`. O login (primeira tela, tela travada, pagina do cofre,
Configuracoes e menu da conta) usa `skip` + `background`: anexo nenhum desce e o sync
termina atras, como sinal discreto na pagina do cofre, sem overlay; uma falha ali vira uma
linha e nao derruba a tela. Cofre novo e a excecao, porque e o sync que cria `key.txt`.
Restaurar sem sincronizar deixava as notas locais fora do Drive, entao o sync continua
acontecendo em toda abertura; a restauracao manual das Configuracoes pede `all` e baixa os
bytes. O botao "sincronizar" e o sair seguem o caminho completo — o sair so apaga o cache
depois de conferir os tres snapshots e esperar o segundo plano.

**Sem conta e com conta.** Sem conta Google, o navegador e local-first: banco local, sem
Drive e sem login. Com conta, o Drive e o banco e o cache local e copia de trabalho: a marca
`localStorage["dyarium.drive"]` decide o modo. Entrar pela conta passa por um unico caminho
(`connectAccount`): abre o Drive, aplica o retrato mantendo a nota local mais nova, sobe a
uniao e grava a marca. O mesmo caminho vale para o primeiro acesso, Configuracoes, a pagina
do cofre e o menu da conta — nenhum deles sobe o local sem abrir o Drive.

**O cofre tem uma tela propria (25/11).** No web, a nuvem do trilho abre a pagina do Google
Drive: coluna de 420 px centrada no espaco, com contagem de notas, anexos e tamanho do cofre
local, audios e duracao, conta, pasta, ultimo envio e o bloco de backup (pasta e `.zip`). A
linha que ficava acima da lista saiu: quando a sessao vence ou um envio falha, o aviso e um
ponto no icone de nuvem mais a propria pagina, e nada ocupa a area de leitura. O importador
do Notion passa a viver so no `+`, junto com o texto e o audio. No app, o mesmo conteudo ja
vive na tela do Drive.

**Painel do dono (25/11).** O site hospedado manda um pulso anonimo para um
Worker separado (`worker/`, D1 `dyarium-admin`): id aleatorio de instalacao,
evento do dia, versao, navegador, contagem de notas/tamanho e, SO no login com
Google, o e-mail da conta. Nada de conteudo, token ou IP. O e-mail e o unico
dado pessoal e fica no D1 ate ser removido pelo `/admin`; a pagina
`/privacidade` diz apenas que o e-mail identifica a sessao e nao cita o painel. O painel
le `/admin-api/stats` com Bearer (segredo do
Worker); a chave fica so na sessao da aba. O Google nao entrega a lista de
usuarios ao dono: e o app que manda o e-mail quando a pessoa entra. O app mobile
ainda nao pulsa; quando pulsar, entra como `platform: "android"|"ios"`.

**Sessao e reconexao.** O token dura cerca de uma hora e nao sobrevive ao reload (nao ha
refresh token no navegador). O navegador guarda a marca e o ultimo resumo (bytes, notas),
nunca a credencial. Reload com a conta marcada e sem sessao viva **abre o cofre local**, sem
trava e sem pedido ao Google: o perfil em cache e o que mantem o usuario dentro, e a linha do
cofre mostra `reconectar`. So a acao explicita de reconectar (`connectAccount`, redirect de
pagina inteira) pede o token; nenhum gesto qualquer dispara login. Sem perfil em cache, a
primeira tela pede Google ou offline: o `Entrar com Google` faz o login interativo, pede o
consentimento de identidade uma vez e guarda o perfil, e `Sair desta conta` segue o fluxo de
saida que grava, confere e apaga o cache. Sem a marca, o navegador continua local-first e
nenhuma trava aparece. A foto vem do userinfo; o `scope` real do Google traz email/profile
como URLs de userinfo, e so um consentimento explicito e pedido quando eles
faltam de verdade.

**Sair da conta.** O sair grava o cofre inteiro e confere os tres snapshots no Drive; se a
gravacao falhar, nada e apagado e a folha oferece tentar de novo ou descartar explicitamente.
Depois apaga o cache local da conta (SQLite/OPFS, anexos e capas do IndexedDB; os modelos
ficam), limpa perfil e marca e recarrega no modo local-first vazio. O sair **nao revoga** a
concessao Google: revogar derrubaria a sessao do app, e web e app sao clientes independentes.
Expiracao de token nunca apaga nada; so o sair explicito apaga.

**App.** O cliente mobile nao depende do navegador para continuar logado: o refresh token
fica no `expo-secure-store` e a sessao e restaurada no boot. O login pede os mesmos
`openid email profile` + `https://www.googleapis.com/auth/drive`; a identidade e guardada ao
lado do refresh token (dado
de exibicao, nunca credencial) e aparece como avatar no canto do cabecalho, com o mesmo ponto
de estado do web. A tela `/perfil` mostra nome, e-mail, tamanho do cofre, ultimo envio e as
acoes sincronizar/conectar, trocar de conta e sair. O Drive sobe sozinho: ao voltar para o
primeiro plano, se a sessao esta viva e o ultimo envio tem mais de dez minutos, o app abre o
cofre em silencio (restaura o que veio e empurra o que mudou). Sem sessao, nada e tentado.
O login nao espera o cofre inteiro: `openDriveVault` le chave, backup e `state.enc`, aplica
notas e cadernos e volta; anexo nenhum e baixado e o envio do retrato segue no auto-sync
(o resumo atualiza quando ele termina). Audio e imagem de uma nota chegam sob demanda
(`ensureAttachmentFromDrive`), quando o usuario toca no audio ou abre a imagem, e a falha de
um anexo fica so naquela nota — a proxima abertura tenta de novo. O "sincronizar" explicito
faz o caminho completo (aplica e espera o envio); o "sair" continua esperando o envio
conferido antes de apagar o cache.

**Custo.** O acervo ocupa a cota do Drive de cada usuario (15 GB no plano gratuito); o app
nao paga armazenamento e nao cobra nada.

## Casca e navegacao

A interface dos dois clientes segue `docs/design`: Schibsted Grotesk (exceto leitura longa,
em Newsreader), a paleta do sistema em claro e escuro, densidade de 26 no web e toque de 44
no app. No web, o trilho de 34 fica **sempre** visivel e a sidebar de 238 abre ao lado dele;
abaixo de 900 o trilho sai e a barra do celular leva a gaveta com as mesmas acoes. A conta
mora no pe do trilho, num menu ancorado (camada de folha, hairline, sem veu nem sombra) com
os estados conectado, sessao vencida e sem conta.

**Abas de notas.** Aba não nasce de clique: toda nota aberta pela lista, mapa, calendário,
busca, Notion ou por um link interno chega em visão única, e um clique normal fecha as abas
que houvessem. A única ação que cria aba é **Abrir em nova aba**, no menu da nota: sem abas,
a nota que estava aberta (quando for outra) vira a primeira e a escolhida a segunda; com
abas, a escolhida entra no fim, ou só é ativada se já for aba — nunca duplica. A barra de 34
só aparece com **duas ou mais** abas: com uma, é só o editor. Fechar a ativa ativa a vizinha
da direita (senão a da esquerda); sobrando uma, a barra sai e a nota fica; fechando a última,
o editor volta ao início. Nota apagada/arquivada fecha a aba dela. As abas e a ativa ficam em
`localStorage["dyarium.tabs"]`; ids que não existem mais caem fora quando a lista chega.
Livro e caderno de projetos abrem na própria superfície, sem aba.

**App.** O cabecalho da home tem duas linhas: o caderno (nome inteiro) e, abaixo, as seis
acoes mais o avatar no canto. O FAB de nova nota e o circulo de 44 previsto no sistema; o
perfil segue a mesma linguagem do menu do web e a linha destrutiva so aparece quando ha conta.

**Shell Capacitor offline-first (14/12).** O APK (`shell/`) empacota o build web
(`web/dist`) nos assets e carrega o app localmente; nao existe `server.url` remoto.
`DYARIUM_URL` entra no build so para a origem do OAuth/App Link, e o retorno do login
reaplica a query na URL local do WebView. No APK o cofre e sempre local-first (sem token de
servidor Go), a abertura mostra o logo do Dyarium sobre a superficie do tema e cai direto na
tela inicial com as notas; a conta Google e renovada e sincronizada atras, sem travar a
tela. O historico interno de telas (pilha de snapshots de view/nota/caderno/abas) e o mesmo
para o botao/seta de voltar e para o back do Android: cada toque volta a sessao anterior ate
a home; overlay fecha antes, teclado aberto fecha antes de navegar, e so a home libera a
saida do app. A navegacao usa View Transitions (com fallback por transformacao no painel):
abrir empurra a tela atual para a esquerda e a nova entra da direita; voltar faz o inverso.
O teclado virtual so abre em campo de texto tocado pela pessoa: fechar folha/dialogo devolve
foco ao gatilho (botao), nunca a um campo usado antes, e inputs nao recebem `autoFocus`.
`syncService.ts` roda em segundo plano (online/visivel/resume/periodico local, 5 min) com
fila unica e backoff, empurra mudancas locais e puxa o Drive por assinatura de metadados
(`key.txt`/`state.enc`/`backup.enc`/`manifest.json`), atualizando a lista quando aplica
retrato remoto; `folderSync` nao martela a rede offline e espera o evento `online`.
