# dyarium mobile

App Android de captura do dyarium (React Native + Expo). E um app de **notas de
audio e de texto**: grava notas de voz com a tela bloqueada, escreve notas de
texto, guarda local, enfileira e envia para o servidor self-hosted.

## O que ele faz

- Tela inicial com as notas em **lista separada por ano** (mais novo no topo) e
  um **botao flutuante unico** no canto inferior direito. Ao toque, ele abre para
  cima as opcoes **Texto**, **Audio**, **Imagem** e **Link** (Texto e a mais perto
  do dedo): cada uma ja cria a nota e abre direto no modo certo (corpo pronto para
  escrever, gravacao, seletor de imagem ou campo de link). O campo de link ja vem
  preenchido com o link do clipboard, quando houver. Tambem ha as **Opcoes**
  (engrenagem) no topo. Notas de texto nao
  mostram player; as de audio mostram. Nota sincronizada aparece com um **icone de
  nuvem**. Cada card tem um menu de **tres pontinhos** (arquivar/apagar) e da para
  **arrastar para o lado** para apagar ou arquivar (configuravel nas Opcoes).
- **Tela da nota** (`/note/[id]`): a nota e uma **lista ordenada de nos**
  (texto, foto, audio), nao um texto com anexos. O texto da nota e **um editor
  rico so** (negrito, italico, tachado, codigo, titulos, listas, citacao e
  links): so as midias que cortam o texto dividem o editor. Cada foto e um
  componente nativo e cada gravacao e um card com player no lugar. Inserir no
  cursor divide o no de texto na posicao exata:
  a foto e o audio entram **entre dois trechos**, e o player de audio fica **no
  corpo**, nao acima dele. Foto e audio podem ser removidos do corpo pela propria
  midia, e o texto dos dois lados volta a ficar junto. A foto ocupa uma largura
  em percentual da nota (largura total, metade ou miniatura), que pode ser
  redimensionada depois; essa largura viaja no markdown. O markdown continua sendo o formato salvo
  (`![foto](ref){w=50}`, `!audio[ref]{d=12.5}`), com parser/serializer puro em
  `core/noteDocument`; o texto de um no e o **conteudo** que o editor mostra e o
  separador que fecha a linha antes da midia fica no `breakAfter` do no (o
  markdown volta igual, sem perder linha nem espaco). So uma nota gigante e
  cortada (8000 caracteres), em fronteira de palavra, e as partes voltam
  coladas. Todo trecho de texto e o **editor rico nativo**
  (`EnrichedTextInput`), montado desde a abertura: nao existe estado de leitura
  separado nem renderizador de previa. O toque, o cursor, a selecao, o Enter e
  a digitacao sao os do Android, e o texto aparece formatado (negrito, italico,
  tachado, codigo, titulos, listas, citacao e links) em todos os estados. Nenhum
  marcador de markdown e desenhado na tela; o unico asterisco que aparece e o
  que o usuario digitar de proposito. Um editor por trecho de texto e barato
  porque so as midias cortam o texto: uma nota sem foto nem audio tem um unico
  campo nativo.
  A leitura do HTML de um trecho e **uma por vez**: o editor nativo responde a um
  pedido por vez, e dois pedidos juntos fazem um falhar (e o texto escrito
  partir). Titulo, data e tags aparecem no primeiro frame, e o corpo monta
  junto: nao ha esqueleto no caminho. Se o corpo ainda nao mediu depois de
  100 ms, um indicador discreto aparece no lugar do texto e sai no primeiro
  layout, sem bloquear a abertura nem o fechamento da nota. Tem
  **autosave** (sem botao de salvar).
  O corpo e **100% nativo**: nao ha WebView no app. Isso elimina o cold start,
  a recarga do documento e o piscar da tela quando o texto muda.
  O HTML do trecho vai para o editor no formato interno dele
  (`<html>...</html>`): fora desse formato a biblioteca roda um parse de HTML5
  completo a cada medicao. So o trecho tocado paga esse custo; a leitura nao.
  Dentro desse formato o HTML segue o que a biblioteca devolve: uma quebra
  entre os blocos e a linha em branco e um `<br>` solto (um `<p><br></p>` seria
  lido como duas quebras e a linha em branco do markdown cresceria a cada
  gravacao).
  O editor tambem recebe `androidExperimentalSynchronousEvents`, que e a opcao
  da biblioteca para o campo nao piscar quando ele muda de tamanho a cada
  tecla.
  Para medir no aparelho, o log de desenvolvimento traz
  `[perf] typing` com `js_ms` (o que o app fez), `frame_ms` (o tempo ate o
  proximo quadro), `chars` (o tamanho do no editado) e `rich` (quantos editores
  nativos estao montados).
  O `react-native-enriched-html` vem **patchado**
  (`patches/react-native-enriched-html@1.1.1.patch`): no Android, ele
  despachava um evento de estado de estilo a cada tecla mesmo sem mudanca de
  estado (dezenas de mapas nativos por tecla, na thread de UI). Como o patch e
  de codigo nativo, **precisa de rebuild** do development build - reload do
  Metro nao traz o patch.
  A barra de acoes (negrito, italico, tachado, codigo, titulo, listas, citacao,
  link, foto e microfone) fica **grudada no topo do teclado** e nao monta/desmonta
  quando o teclado sobe. Ela tambem funciona com a nota aberta em leitura: sem
  editor em cena, o primeiro trecho monta e recebe a formatacao, e o teclado
  sobe nele. O titulo quebra linha, encolhe um pouco a fonte quando
  fica longo e Enter desce para o corpo. No topo, os **tres pontinhos** abrem
  **compartilhar** e a ficha de propriedades (criada em, origem, palavras,
  caracteres, tamanho e status), como no dashboard. Nota so de texto e enviada
  como conteudo textual; com audio, cada gravacao sobe como anexo e o texto vai
  junto. Com audio transcrito, o card mostra a **previa da transcricao** (tocar
  numa linha leva o audio para aquele trecho) e a onda do audio no lugar da
  barra: 88 barras altas, com a fala perto do topo e a pausa no traco minimo, a
  parte tocada na cor de destaque e tocar ou arrastar em qualquer ponto pula
  para ali (parado, ja toca dali). "Ver tudo" abre a transcricao completa, onde
  cada minutagem tambem e um alvo de toque. Ao sair, a nota e
  enviada (rascunho com conteudo) ou entra na fila de sync (edicao de nota ja
  enviada), sem depender de rede na hora.
- **Imagens e audios**: a foto entra **no cursor**, inclusive no meio de um
  paragrafo, em metade da largura por padrao; a gravacao entra como card de audio
  no mesmo lugar. O texto antes e depois continua onde estava, e toda midia
  deixa um campo de texto abaixo (mesmo vazio) para continuar digitando. A
  foto tem um unico botao de informacao no canto: ele abre os tres tamanhos e,
  por ultimo, "Remover foto". A foto e reduzida
  (maior lado ate 2048 px) e recomprimida em JPEG de alta qualidade antes de
  entrar na nota. Fica salva no aparelho e e exibida pelo proprio arquivo
  (`file://`) no editor, nunca por base64; sobe no sync e continua abrindo do
  aparelho depois, sem baixar de novo. O audio usa o mesmo caminho: arquivo local
  ate subir, depois `attachment:<id>` com cache local. Codigo inline e bloco de
  codigo sao editaveis; tabela e divisoria entram como texto e voltam iguais ao
  salvar.
- Grava em **AAC ADTS** (48 kHz mono ~128 kbps) em **um arquivo continuo**: a
  sessao inteira e um unico stream, sem parar e reabrir o microfone no meio (essa
  rotacao deixava um buraco de audio a cada minuto). Se o app morrer, o arquivo
  vivo do recorder e adotado como primeiro segmento na retomada. Segue com
  foreground service do `expo-audio` (continua gravando com a tela bloqueada). A tela de
  gravacao tem **pausar/retomar** e uma waveform **ao vivo**: o nivel do microfone
  (dB) e amostrado ~28 vezes por segundo, o desenho e um unico `Path` SVG refeito
  a cada amostra e o movimento anda a 60 fps na thread de UI (Reanimated
  `translateX`), sem render da tela por amostra. Silencio fica no traco minimo e
  fala sobe ate o topo da area em qualquer aparelho: a altura usa a faixa que a
  propria gravacao observa (ruido de fundo no piso, pico da fala no topo), sem
  barras vazias ou aleatorias.
- O AAC ADTS nao tem tabela de posicoes: o patch em
  `patches/expo-audio@57.0.5.patch` liga a busca por taxa constante do
  `AdtsExtractor`, e e o que faz a minutagem pular para o trecho pedido em vez
  de reiniciar o audio. O mesmo patch remove o `publication` do
  `expo-module.config.json`, senao o Expo usa o AAR pre-construido e o Kotlin
  patcheado nao e compilado. O seek so e pedido depois de a fonte carregar
  (poll do status): buscar durante o buffering fazia a posicao voltar a 0. Ele e
  codigo nativo: exige um novo development build.
- Enfileira automaticamente ao parar; concatenacao so existe para sessoes
  interrompidas (um arquivo continuo nao tem emenda).
- Envia por upload resumivel e **idempotente** (`client_key` por gravacao).
- **Importa audios compartilhados** por outros apps (share sheet do Android): ate 50 por
  vez, com tela de revisao (titulo, **ano** e **ordem dia/mes** do lote, data em DD/MM/AAAA
  em 24h ou AM/PM, formato, duracao e playback) antes de enviar. O ano do lote cobre nomes
  sem ano; a ordem pode ser invertida. O audio original e preservado; reimportar o mesmo
  conteudo nao duplica a entrada (dedupe por SHA-256 no servidor).
- **Processamento explicito** (Opcoes > Processamento e folha do icone de IA na nota): tres
  interruptores — transcrever, analisar e **processar no servidor**. App e web sao pares com
  bancos proprios: o lado escolhido comeca o trabalho e o outro recebe pronto pelo sync,
  nunca reprocessando. Sem servidor as etapas travam no aparelho; sem modelo a nota fica
  pendente (nunca cai para o servidor sem escolha). Instalacao nova nasce com os tres
  desligados e o app nao cobra: a folha aparece uma vez, "ocultar" fica em `app_flags`
  (fora de backup) e o icone continua disponivel.
- **Transcricao no aparelho**: lista de modelos do whisper.cpp (Tiny, Base, Small, Medium,
  Large v3 Turbo) do mais leve ao mais preciso, com o **recomendado para a RAM do aparelho**
  e download sob demanda (nunca entram no build). Com um modelo baixado, a nota de audio e
  transcrita **offline** logo depois da gravacao, com o texto aparecendo por trecho
  ("Transcrevendo..." com a **porcentagem**, loading no card do audio e barra de progresso
  na notificacao). Usa no maximo 2 threads. Ao subir o audio o app avisa o servidor
  (`local_transcribe`, `local_analysis`) e, ao terminar, **empurra o texto**
  (`PUT /entries/{id}/transcript`), entao o servidor nao transcreve de novo e o dashboard
  mostra o texto. Precisa de development build (`whisper.rn` + um modulo nativo local que
  decodifica o AAC para WAV 16 kHz).
- **Transcricao como texto**: os trechos aparecem em italico e entre aspas, com a
  minutagem discreta na margem, entao a leitura flui como um texto escrito. Tocar no
  trecho abre o popup de edicao (nao ha mais icone de lapis na linha); segurar abre um
  menu ao lado do dedo com **Tarefa**, **Ideia** e **Citacao**. Tudo o que sai de uma
  mesma nota se acumula numa **unica** nota do caderno **Tarefas e ideias** (criado no
  primeiro uso), com uma tag por tipo para reconhecer depois; cada captura entra como um
  bloco com a origem e a minutagem, e o icone do tipo fica no trecho. O texto antigo do whisper fica num unico icone de IA
  no topo (ao lado da duracao total), e nao mais em cada linha.
- **Status de sincronizacao** no cabecalho (nuvem discreta): abre a tela de Sincronizacao com
  o que esta na fila/falhou e "Enviar agora". O envio continua em segundo plano
  (WorkManager) quando o app fica em segundo plano.
- **Contrato do sync da nota**: cada pendencia tem o seu flag (`noteDirty`,
  `notebookDirty`, `tagsDirty`, `archivedDirty`), entao um conflito de titulo nao
  deixa data, caderno, tags ou arquivamento presos no aparelho. O corpo sobe como
  markdown sem `base_version` (ultima gravacao vence, porque e uma pessoa so); o
  servidor guarda o texto substituido em revisoes para comparar/recuperar depois.
  Uma nota de texto so e considerada enviada depois do `POST /entries/{id}/notes`;
  o `noteDirty` e gravado antes, entao matar o app entre as duas chamadas nao perde
  o corpo. O pull percorre `next_cursor` ate o fim da biblioteca.
- **Painel** (nas Opcoes): duas partes. **Escrita** (local, sempre disponivel): **graficos** de
  palavras por semana, **palavras por dia (30 dias)** e **notas por semana** (barras; o de linha
  com SVG ja esta pronto, desligado ate o build — quando liga, toda serie vira linha),
  **constancia** (dias escritos vs nao escritos, com o percentual),
  **historico de escrita** (mapa de dias que escreveu e os que nao), **palavras por mes** com a
  **comparacao com o mes passado**, mapa **dia x hora** (quando escreve), **humor** dos textos
  (lexico local: tom, distribuicao e destaques), e **meta semanal** de palavras com aviso de
  "sequencia em risco". Alem de palavras, caracteres, frases, paragrafos, vocabulario (palavras
  unicas e riqueza), palavras por nota, palavras mais usadas e mais longas,
  perguntas/exclamacoes, links, imagens, listas, dias com nota, sequencia (streak), constancia
  (percentual, dias escritos e melhor sequencia em 30 dias), dia da semana
  e periodo em que mais escreve, palavras faladas nas transcricoes, e **insights** em frases.
  **Servidor** (quando configurado): resumo, humor (sentimento), emocoes, pessoas, lugares, tags e
  status, puxados do servidor.
- **Metricas no servidor** (`PUT /api/v1/metrics`): o app calcula o snapshot das metricas de
  escrita **offline** (o mesmo que o Painel mostra) e guarda esse documento **no aparelho**,
  sempre — fica pronto para enviar mesmo sem servidor. Havendo servidor configurado, ele envia
  ao abrir/voltar ao app, quando a lista de notas muda e de 15 em 15 minutos. O servidor guarda o
  ultimo snapshot de cada aparelho e o painel web desenha exatamente o que o celular calculou
  (contrato versionado em `docs/api.md`).
- **Lembretes de escrita** (notificacoes locais): avisam quando a **sequencia esta em risco**
  (nao escreveu hoje) ou quando a **meta semanal esta atrasada** no fim da semana (quinta em
  diante). Tambem comemoram **marcos** (palavras e novo recorde de sequencia), uma vez cada. Hora
  configuravel (padrao 20h) e um liga/desliga no Painel; a notificacao nao leva conteudo sensivel.
- **Busca local** e **pull-to-refresh** na lista; **compartilhar** o texto da nota;
  **notificacao** quando a transcricao fica pronta.
- **Armazenamento** (nas Opcoes): uso no aparelho e liberar espaco (remove o audio local de
  notas ja sincronizadas; o audio continua no servidor). Migracoes do banco versionadas e
  trava de fila para nao ter dois workers ao mesmo tempo.
- **Backup local** (nas Opcoes): escolhe uma pasta do aparelho e copia tudo para la — notas,
  audio, imagens, transcricao, **analises e o mapa** (entidades, aliases, vinculos, "sou eu",
  rejeicoes e posicoes) e **o que ja foi trocado com cada servidor** — num manifesto em ordem.
  Cada midia leva o **md5 do conteudo** no
  nome, entao reexecutar nao reescreve o que ja existe e nada e perdido; o manifesto e escrito
  por ultimo (um backup interrompido nao invalida o anterior). "Restaurar backup" **confere o
  md5 de cada arquivo** antes de entrar na nota e aborta se algo nao bate; notas com o mesmo id
  sao atualizadas e as demais ficam, e o que ja existe no aparelho nunca e sobrescrito.
  Restaurar **nao e editar**: a nota volta com a data real da ultima mudanca e nao entra na
  fila de envio; a primeira sincronizacao troca so o que falta, sem rebaixar transcricao ou
  analise que o aparelho ja tem. Ficha e mapa voltam da pasta, sem sincronizar: o app e um
  cliente independente. Backups
  v2 (manifesto antigo) continuam legiveis, mas trazem so as notas, porque o estado do
  conhecimento nunca esteve no arquivo. Nao depende do servidor nem de nuvem (sem cifra).
  Ao restaurar, cada nota volta **tambem no servidor**, antes de qualquer sincronizacao: o app
  desfaz a exclusao logica da entrada (`POST /entries/{id}/restore`) e, se o servidor ja nao a
  conhece mais, recria com o mesmo id e reenvia titulo/corpo. E o que impede a nota restaurada
  de ser apagada de novo pelo servidor.
- **Arquivadas** (nas Opcoes): lista as notas arquivadas **separadas por caderno**, com
  desarquivar em um toque. No caderno "Tarefas e ideias", o check ao lado da data da nota
  marca a captura como feita e a manda para la; desmarcar devolve.
- **Lixeira** (nas Opcoes): apagar e logico por **7 dias**. A nota e o audio ficam no
  aparelho nesse periodo e voltam inteiros pelo botao de restaurar; o servidor tem a mesma
  janela (`POST /entries/{id}/restore`). Passado o prazo, a limpeza do boot libera os
  arquivos e a linha. Rascunho vazio e descartado direto, sem passar pela lixeira.
- **Sincronizacao de exclusoes por lixeira**: o app so apaga uma nota local quando o servidor
  **confirma** que ela foi apagada (`GET /entries?deleted=1`) e a exclusao e mais nova que a
  ultima mudanca local. Uma entrada que simplesmente sumiu (servidor novo, banco restaurado)
  nunca apaga o aparelho; o que o servidor confirma entra na lixeira local pelo mesmo prazo.
- A biblioteca organiza as notas **por ano** (mais novo no topo), pela data do evento, para
  que notas antigas importadas apareçam no ano a que pertencem.
- **Notas somente texto** entram na mesma fila e sao enviadas como conteudo textual (o texto
  e tratado como se fosse a transcricao, marcado como nota de texto).
- Biblioteca local com estado, reproducao, retry e apagar.
- Tela de recuperacao para gravacao interrompida (Enviar / Descartar / Continuar).

## Rodar no celular (Tailscale)

O jeito mais rapido de iterar na interface e o Metro via Tailscale:

```
make mobile-dev
```

O alvo detecta o IP da tailnet e sobe o Metro apontando para ele
(`REACT_NATIVE_PACKAGER_HOSTNAME`). No celular, com o Tailscale ativo, abra o
**Expo Go** e conecte ao endereco informado (`http://<ip-da-tailnet>:8081`).

Limite: no Expo Go o **foreground service nao roda**, entao a gravacao para
quando a tela bloqueia. Para o comportamento completo, use um development build.

## Development build (grava com a tela bloqueada)

O app usa config plugins nativos (`enableBackgroundRecording`), que exigem um
build proprio:

```
npx eas-cli@latest login
npx eas-cli@latest build --profile development --platform android
```

Instale o APK gerado no aparelho. O `eas.json` ja traz o perfil `development`.

A compressao de imagem usa `expo-image-manipulator` (modulo nativo), entao um
**novo development build** e necessario para o app mais recente. Sem ele, o app
continua abrindo, mas anexa a foto original (sem reduzir).

## Servidor

Na tela inicial, toque em **Configurar** e informe a URL e o `DIARY_TOKEN`.
Sugestao: rode o dyarium nesta maquina (`make dev`) e use
`http://<ip-da-tailnet>:8080` como URL. O app valida `GET /healthz` e
`GET /api/v1/version` antes de salvar. O token fica no SecureStore.

## Comandos

```
pnpm install        # dependencias (respeite os tetos de RAM do AGENTS.md)
pnpm test           # Jest (nucleo puro: fila, uploader, concatenacao, titulo)
pnpm typecheck      # tsc --noEmit
pnpm lint           # eslint
npx expo-doctor     # diagnostico de dependencias/config
```

Pelo repositorio: `make mobile-dev`, `make mobile-test`, `make mobile-lint`.

O smoke de aparelho usa Maestro (`.maestro/smoke.yaml`): `make mobile-e2e`.
Instale o Maestro com `https://maestro.mobile.dev` (precisa de Java 17) na
maquina que tem o adb. Ele abre o app instalado, confere a home e o menu de nova
nota. Passe `APP_ID=com.dyarium.app.dev` para o development build. Sem Maestro
ou sem aparelho o alvo falha de proposito; o Jest nao substitui essa verificacao.

## Estrutura

```
src/core        nucleo puro e testavel (sem imports nativos)
src/services    integracoes nativas (audio, filesystem, sqlite, secure store)
src/state       providers (config, biblioteca, gravacao)
src/components  UI
src/app         rotas (expo-router)
src/theme       tokens de design
```

O nucleo em `src/core` e a parte confiavel e testada: a maquina de estados da
fila, o uploader resumivel, a concatenacao de segmentos e a formatacao do titulo.
As telas e os servicos nativos ficam finos por cima.
