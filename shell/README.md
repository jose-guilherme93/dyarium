# dyarium-shell

Cliente Android do dyarium via Capacitor: um WebView que carrega o dashboard
web na mesma origem da API (o binario Go). Substitui o app Expo (`mobile/`)
quando atingir paridade; `mobile/` fica legacy no caminho.

## Decisao de desenho

- **Um cliente so.** O app e o dashboard eram duas interfaces do mesmo produto.
  O shell usa a interface web dentro de um WebView; a unica camada nativa que
  sobrevive e a que o WebView nao cobre (gravacao com tela apagada, share
  target, notificacoes, auto-update).
- **Bundle local, offline de verdade.** O build do dashboard web
  (`web/dist`) entra nos assets do APK (`webDir: '../web/dist'`) e o WebView
  carrega o app localmente; nao existe `server.url` remoto. Sem internet o app
  abre no cofre local (IndexedDB/OPFS) e a sincronizacao com o Google Drive
  acontece em segundo plano quando a rede volta.
- **Origem publicada.** `DYARIUM_URL` entra no build apenas para derivar a
  origem do site (`VITE_APP_ORIGIN`, `redirect_uri` do OAuth) e o host do App
  Link de retorno. Quando o host nao tem porta, o capacitor usa o mesmo host
  como origem local para preservar o armazenamento/OAuth; nao ha dominio/IP no
  repositorio (regra de seguranca).
- **Nativo em Kotlin.** `MainActivity`, `RecordingService`, o plugin do
  gravador e o updater sao Kotlin; o resto de `android/` e o template do
  Capacitor. A versao do APK vem de `version.txt`
  (`versionCode = major*10000+minor*100+patch`), que o release-please
  atualiza: o updater so oferece versao nova quando ela sobe.
- **Capacitor 8**, porque o SDK instalado na VPS e o android-36 (o Capacitor 9
  exige android-37).

## Login do Google (deep link)

O Google recusa OAuth dentro de WebView. O fluxo no app:

1. O web (`local/authSession.ts`) detecta `Capacitor.isNativePlatform()` e abre
   a tela do Google num **Custom Tab** (`@capacitor/browser`), com o MESMO
   `redirect_uri` do site (`https://<host>/`): nada muda no Worker.
2. O Google redireciona para `https://<host>/?code=...`; o **App Link** entrega a
   URL ao `MainActivity` (`onNewIntent`), que reaplica a query na URL local do
   bundle no WebView (nao carrega o site remoto).
3. O web le `code`/`state`, confere o `state` guardado e troca no Worker.

Pre-requisitos (fora do codigo):

- `web/public/.well-known/assetlinks.json` precisa estar servido no host com o
  pacote `com.dyarium.shell` e a SHA-256 da keystore de release (ja incluido;
  deploya junto com o site). Sem ele, o retorno cai no navegador em vez do app.
- O `intent-filter` do App Link usa `${authHost}`, injetado no build a partir de
  `DYARIUM_URL` (o host real nunca fica no repositorio).
- Consequencia: o shell passa a reivindicar os links de `<host>` (App Links
  verificados). E o esperado para "o app e o cliente", mas vale saber.

## Build

O script compila o web (`pnpm -C ../web build`) com `VITE_APP_ORIGIN`,
depois roda `cap sync android` e o Gradle.

```bash
# debug (keystore de debug; so para smoke)
DYARIUM_URL=https://<host> PROFILE=debug scripts/build.sh

# release assinado (mesmas variaveis de keystore do scripts/android-build.sh)
DYARIUM_URL=https://<host> PROFILE=release scripts/build.sh
```

O build respeita os tetos de RAM da VPS (mesmo padrao do
`scripts/android-build.sh`): 1 worker, `-Xmx2048m`, cgroup se disponivel.

## Fases

1. Shell + APK abrindo o dashboard (feito).
2. Camada nativa minima: gravacao em foreground (feita, com notificacao que
   abre o app e para a gravacao); share target e notificacoes (pendentes);
   predictive back (pendente; o manifesto ja usa a API moderna de back).
3. Offline-first no web: outbox + upload retomavel.
4. ASR/LLM offline: worker local no WebView. A transcricao roda no build
   self-hosted (`VITE_ORT=1`, `/ort` servido pelo binario Go); a analise local
   continua limitada ao laboratorio.
5. Auto-update pelo canal `shell-latest` (feito; o APK e conferido por sha256).

## Nao commitado

- `android/` e gerado por `cap add android` e versionado (padrao Capacitor,
  diferente do Expo/CNG em `mobile/`). Nao edite a mao o que `cap sync` regera.
- `server.url` nunca leva valor real; entra por `DYARIUM_URL` no build.
