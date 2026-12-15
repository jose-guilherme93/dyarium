# Consistencia do app Capacitor (shell)

Auditoria do cliente Android do shell (`shell/android`) e do web embarcado
(`web/src`) com um objetivo: o dyarium parecer um app nativo. Metodo: leitura de
codigo. Nada aqui foi medido no aparelho; cada item marcado como corrigido
compila, mas ainda pede a conferencia visual no emulador.

Legenda: **W** = web dentro do WebView, **N** = camada nativa.

## O que ja esta certo

- `viewport-fit=cover`, `interactive-widget=resizes-content`,
  `overscroll-behavior: none`, tap highlight transparente e
  `touch-action: manipulation` (`web/index.html`, `web/src/index.css`).
- Areas seguras usadas em dezenas de pontos, layout de telefone em
  `web/src/ui/mobile.css`, folha inferior para dialogos, View Transitions na
  navegacao (`web/src/ui/navigate.ts`).
- Service worker desligado no APK (`web/src/main.tsx`), assets locais offline,
  barras do sistema sincronizadas com o tema via `SystemBars`
  (`web/src/ui/theme.ts`), OAuth no Custom Tab com retorno por App Link.
- `assets/public` gerado e ignorado pelo git; o build sempre roda
  `pnpm build` + `cap sync`.

## Alta severidade

### W1. Hover preso no toque

270 regras `:hover` no CSS e so 4 dentro de `@media (hover: none)`. No WebView o
toque aplica o hover e ele fica ate tocar em outro lugar: a linha de nota
"acende" e continua acesa. E o sinal mais forte de "isso e um site".
Fix: hover so vale com `@media (hover: hover)`.

### W2. Long press seleciona o cromo do app

So 8 regras `user-select` no projeto. Segurar um botao, rotulo ou barra mostra
as alcas de selecao e a barra Copiar/Compartilhar do Android.
Fix: `user-select: none` no cromo, mantendo selecao no conteudo e no editor.

### W3. Campo de texto com zoom ao focar

Corrigido antes desta auditoria: em telefone (`<= 900px`) `mobile.css` ja troca
`body` para 16px e os campos para 16px, que e o minimo para o WebView nao dar
zoom no foco. No desktop os campos herdam 13px, mas la nao ha zoom de toque.
Fica so a conferencia visual no aparelho.

### N1. Gravacao sem servico em primeiro plano

`RecordingService.onStartCommand` chama `startForegroundWithNotification()`; se
o `startForeground` falhar, o catch faz `stopSelf()` mas nao retorna, e o wake
lock e a gravacao comecam sem servico em primeiro plano.

### N2. Auto-update nunca dispara pelo caminho do repositorio

`versionCode`/`versionName` sao defaults fixos no `build.gradle` (5 / 0.3.0) e
nada no `build.sh` passa `DYARIUM_VC`/`DYARIUM_VN`. O `publish.sh` publica o
mesmo versionCode que o app instalado ja tem, e o updater descarta
`remote <= local`. O shell ficava em 0.3.0 enquanto `version.txt` esta em
0.27.0: dois esquemas de versao independentes do release-please.

### N3. Notificacao reconstruida a cada 16KB de download

`showProgress` roda dentro do loop de leitura do APK: ~1900
`Notification.Builder` + `notify()` num APK de 30 MB. Fix: notificar so quando o
percentual muda.

## Media severidade

### W4. `100vh` restantes no app

`App.css` (popovers) e `ReadingView.tsx` (largura de leitura). Com teclado
aberto o viewport dinamico corta. Trocar por `100dvh` onde e overlay.

### W5. Flash do tema claro ao abrir

O tema so e aplicado quando o React monta; `index.html` nao tem script inline
antes da pintura, e o `backgroundColor` do WebView e fixo claro. Em tema
Escuro/Preto abre claro e pisca.

### W6. Area segura fora do contrato do Capacitor 8

52 usos de `env(safe-area-inset-*)` e zero de `var(--safe-area-inset-*)`. O
`SystemBars` do Capacitor injeta `--safe-area-inset-*`, com 0 quando ele mesmo
ja preencheu nativamente e valor real quando passa edge-to-edge (WebView 140+).
`env()` so funciona no segundo caso.

### W7. Tipografia de telefone pequena demais

Rotulos de 10 a 11.5px em varias telas. Material usa 12sp minimo em rotulo e
14-16sp em corpo. Decisao de design, mas mede-se no aparelho.

### W8. Nenhum feedback tatico

Sem `@capacitor/haptics` e sem `navigator.vibrate`. Gravar, apagar, confirmar e
toque longo nao respondem no tato como app nativo.

### N4. Notificacao de gravacao sem acao

Sem `contentIntent` (tocar nao abre o app) e sem acao Parar. Se o app sair dos
recentes, a gravacao continua sem controle.

### N5. Permissao de notificacao bloqueia gravar

O alias `record` inclui `POST_NOTIFICATIONS`; `getPermissionState` so retorna
GRANTED com todas concedidas, entao negar notificacao rejeita a gravacao mesmo
com microfone liberado.

### N6. Threads bloqueadas no bridge

`stop()` dorme em loop ate 3s na thread do bridge; `onDestroy` do servico da
`join(2500)` na main thread. Fix: resolver a chamada quando o servico terminar.

### N7. Erros engolidos

`catch (Exception ignored)` na escrita do WAV, no patch do cabecalho e no
`stopForeground`. O web recebe `path` vazio e mostra erro generico. Fere a regra
do repositorio de nao silenciar erro.

### N8. Retorno de OAuth sem revalidar host

`handleAuthReturn` confia no intent-filter, mas a activity e `exported` e um
intent explicito de outro app chega com qualquer `https://...?code=`. O `state`
protege a troca, mas a revalidacao do host e uma linha.

### N9. Sem predictive back

Manifesto sem `android:enableOnBackInvokedCallback` e callback sem
`handleOnBackStarted/Progress`. No Android 13+ o gesto nao mostra a previa.

### N10. Thread do medidor vaza

`meterThread` so para com `stopMeter`; o plugin nao tem `handleOnDestroy`.

### N11. O nativo mente no User-Agent para esconder o aviso do web

`MainActivity` remove `; wv)` do UA porque o web trata WebView como
armazenamento nao duravel. O certo e o web reconhecer `isNativeApp()`.

## Baixa severidade

- N12. `sha256` opcional na instalacao do update; o `publish.sh` sempre gera,
  entao exigir.
- N13. Estado estatico mutavel em `RecordingService` sem sincronizacao.
- N14. `AudioRecord.read <= 0` faz spin silencioso, sem tratar
  `ERROR_DEAD_OBJECT`.
- N15. `SystemBars` sem `initialViewportFitValueHint: "cover"`: shift de layout
  ate a pagina commitar.
- N16. `minifyEnabled false` sem R8.
- N17. `shell/www/index.html` e placeholder morto.
- N18. `Notification.Builder(context, canal)` exige API 26 e o app declara
  minSdk 24: em Android 7.x a gravacao e o update quebravam. Corrigido na
  migracao para Kotlin (`Notifications.kt`).
- W9. 20+ `<select>` nativos abriam o dropdown do sistema enquanto o resto do
  app usa folhas/menus desenhados. Corrigido: `ui/Select.tsx` vira folha no
  telefone (no desktop segue o `<select>` nativo) e os 14 selects migraram,
  com o gatilho herdando a classe e o estilo de cada contexto.
- W10. 74 animacoes CSS para 31 guardas de `prefers-reduced-motion`.
- W11. Linhas tocaveis como `div` sem `:active`.

## Kotlin: onde deveria ter

Na data da auditoria eram 905 linhas de Java em 4 arquivos, sem teste (so os
stubs do Capacitor):

| Arquivo | Linhas | O que ganha em Kotlin |
|---|---|---|
| `RecordingService.java` | 294 | companion com `@Volatile`/StateFlow no lugar dos estaticos; erro via Result; corrotina no lugar da thread |
| `DyariumUpdater.java` | 248 | corrotinas no download/check; `require(sha256)`; progresso com throttle |
| `DyariumRecorderPlugin.java` | 179 | nullabilidade, `suspend`/callback no lugar do sleep, `handleOnDestroy` |
| `MainActivity.java` | 184 | `when`, extensoes de `Uri`, callback de back tipado |

O Capacitor suporta plugin Kotlin e `mobile/modules/*` ja e Kotlin: migrar nao
introduz stack nova. Prioridade: servico e updater (onde estao os bugs), com
teste unitario JVM do cabecalho WAV e da versao do updater.

Feito: os quatro arquivos viraram `.kt` (`MainActivity`, `RecordingService`,
`DyariumRecorderPlugin`, `DyariumUpdater`) mais `Notifications.kt`, com o
plugin Kotlin no Gradle. `WavHeaderTest` cobre o cabecalho WAV. A migracao foi
mecanica (mesmo comportamento), mas nao foi exercitada no aparelho.

## Corrigido nesta passada

Tudo abaixo compila e passa nos testes; nada foi visto rodando no aparelho
(o host do emulador nao resolveu nesta sessao).

Verificacao executada: `pnpm -C web test` (156 arquivos, 1303 testes),
`pnpm -C web lint`, `pnpm -C web build`, `scripts/build.sh PROFILE=debug`
(gradle assembleDebug) e `:app:testDebugUnitTest`. O APK de debug sai com
versionCode 2700 e versionName 0.27.0 (conferido com `aapt dump badging`).

- W1: 233 regras `:hover` envolvidas em `@media (hover: hover)` em 13 arquivos
  de CSS (regras que misturam hover com active/focus ficaram de fora).
- W2: cromo do app com `user-select: none` no telefone (`mobile.css`).
- W4: `100vh` dos overlays do `App.css` ganhou `100dvh` com fallback.
- W5: script inline em `index.html` aplica o tema antes da primeira pintura;
  `backgroundColor` do WebView virou transparente (a janela nativa, que segue
  o sistema, pinta antes).
- W6: `--dy-safe-*` em `index.css` combinando `env()` e as variaveis que o
  `SystemBars` injeta; 52 usos trocados.
- N1: `startForegroundWithNotification` devolve se subiu e a gravacao nao
  comeca sem ele.
- N2: `versionCode`/`versionName` derivados de `version.txt`
  (`major*10000+minor*100+patch`). APK de debug conferido: 2700 / 0.27.0.
- N3: progresso do download so notifica quando o percentual muda.
- N4: notificacao de gravacao com toque para abrir o app e acao Parar.
- N5: alias de permissao da gravacao so pede `RECORD_AUDIO`.
- N6: `stop()` espera o WAV fechar fora da thread do bridge.
- N7: falhas de gravacao/cabecalho/foreground logadas em vez de engolidas.
- N8: host do App Link revalidado no `handleAuthReturn`.
- N10: thread do medidor parada no `handleOnDestroy`.
- N11: hack do User-Agent removido; `notesMayBeLost` reconhece o APK.
- N12: instalacao do update exige `sha256`.
- N15: `SystemBars.initialViewportFitValueHint: cover`.
- N17: `shell/www` (placeholder morto) removido.
- N18: `Notification.Builder(context, canal)` (API 26+) era usado com
  minSdk 24; agora `Notifications.kt` escolhe o construtor conforme a versao.
- Kotlin: os 4 arquivos migrados (ver secao acima).
- W8: `@capacitor/haptics` no shell e no web; toque curto no toque longo da
  lista e ao iniciar/parar a gravacao, com `lib/haptics.ts` (no-op no navegador)
  e teste.
- W11: estados `:active` nas linhas de lista no telefone (sem hover, sem
  resposta ao dedo).
- W10: auditado. As animacoes sem guarda sao saidas curtas (sheet-out,
  fade-out) ligadas ao unmount; as entradas ja respeitam reduced motion. Sem
  acao.
- N14: `AudioRecord.read` negativo encerra a gravacao e loga.
- N9 parcial: `android:enableOnBackInvokedCallback` habilitado, o gesto usa a
  API moderna; a previa animada durante o gesto depende de conferir no
  aparelho.

## Pendente

- N9 previa do predictive back, N13 estado estatico, N16 R8.
- W7 tipografia.
- Conferencia visual no aparelho de todos os itens marcados como corrigidos.
