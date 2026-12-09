# AGENTS.md (mobile)

Regras especificas do app. As regras gerais do repositorio (seguranca, confianca
de codigo, limite de RAM) estao em `../AGENTS.md` e valem aqui.

## Expo muda rapido: nao confie na memoria

Antes de escrever codigo que toca em API do Expo, EAS ou React Native:

1. Veja a versao do `expo` no `package.json`.
2. Leia a documentacao versionada correspondente:
   `https://docs.expo.dev/versions/v<major>.0.0/`.
3. Use `https://docs.expo.dev/llms.txt` como indice e siga os links.

## Comandos

- Instale dependencias com `npx expo install <pacote>` (resolve versoes
  compativeis com o SDK). Nunca `pnpm add` direto para modulos nativos.
- Antes de concluir: `pnpm typecheck`, `pnpm lint` e `pnpm test` limpos **e a
  tela vista no aparelho**: o grafo, a lista e o editor nao se julgam por teste
  de unidade. Performance se mede no gesto (pan, pinca, abrir bola), no
  aparelho, antes e depois.
- Diagnostico: `npx expo-doctor`.

## Native e config plugins

- `app.config.js` recebe o `app.json` no parametro `config`. Nao clone esse
  objeto por JSON: o Expo marca a base com um `Symbol` e o clone apaga a marca,
  fazendo o `expo-doctor` acusar que o `app.json` foi ignorado. Clone raso e
  recrie so as listas/objetos que for alterar.
- `ios/` e `android/` nao existem no repositorio e sao gerados (CNG). **Nunca**
  crie ou edite esses diretorios a mao. Configure comportamento nativo no
  `app.json` e nos config plugins.
- Expo Go so inclui os modulos nativos embutidos. Depois de adicionar uma lib com
  codigo nativo, o app precisa de um **development build**
  (`eas build --profile development`).
- O foreground service de gravacao vem do plugin `expo-audio`
  (`enableBackgroundRecording: true`). Nao troque por API que nao suporte
  background.

## Arquitetura

- Mantenha o **nucleo puro** em `src/core` sem imports nativos; e o que testamos
  com fakes. Servicos nativos (`src/services`) e telas ficam finos.
- Teste comportamento externo do nucleo, nao detalhes. Priorize o seam mais alto.
- Estado da fila e da gravacao vive no SQLite; nada de estado critico so em
  memoria. Toda transicao relevante e persistida antes de prosseguir.

## Cofre no Drive

- Escopo **`https://www.googleapis.com/auth/drive`**, nao `drive.file`. O
  `drive.file` e por client id: o app so veria arquivos criados por ele e o
  cofre do web (outro client) ficaria invisivel. A regra do produto e uma unica
  pasta `Dyarium` na raiz do Drive, lida e escrita pelos dois clientes.
- O web e o worker (`worker/auth.ts`) pedem e conferem o mesmo escopo. Mudar o
  escopo exige reconectar (o token antigo nao vale) nos dois clientes.
- Se existir mais de uma pasta `Dyarium` (sobra de um build antigo), vale a que
  tem `key.txt`; a duplicata **vazia** e removida. Pasta com arquivo nunca e
  apagada.

## Atualizacao (OTA)

O app nao vai para loja: o JS e entregue pelo EAS Update (`expo-updates`) e o
aparelho baixa sozinho. O que muda codigo nativo exige APK novo — nesse caso o
`runtimeVersion` sobe e o update de JS daquele runtime para de valer.

- `runtimeVersion` e uma string fixa (`native-4`), e nao o fingerprint do Expo:
  o fingerprint muda com `NODE_ENV`, com o `eas.json` e com o ambiente do
  `eas update`, e build e update deixavam de casar. Regra: **suba o numero
  (`native-4`, `native-5`) sempre que mudar algo nativo** — dependencia nova com
  codigo nativo, plugin, permissao, atualizacao do SDK. Update de JS puro nao
  mexe nesse numero.
- Canais: `device` (o app de dev no celular), `emulator-ota` (release x86_64 no
  emulador), `production` (o app publicado). O dev usa pacote
  `com.dyarium.app.dev`, nome `dyarium dev` e icones proprios em
  `assets/images/dev/`; o publicado continua `com.dyarium.app`.
- `checkAutomatically: NEVER`: quem procura e o app (`useAppUpdate`), depois do
  primeiro frame e ao voltar ao primeiro plano, no maximo a cada 15 min. O
  download e silencioso; quando termina, a home mostra `UpdateBanner` e o
  reinicio fica com o usuario (ou no proximo cold start).
- O update so funciona em build de release: dev client e Expo Go tem
  `expo-updates` desligado.
- Para validar mudanca nativa no emulador, use o perfil `emulator-ota` com
  build local: `eas build --local --profile emulator-ota --platform android`
  (ou `REACT_NATIVE_ARCHITECTURES=x86_64 DYARIUM_EMULATOR=1 pnpm build:local`).
  E um release x86_64 com identidade de dev, instala por `adb install -r` e nao
  depende de Metro. O perfil `emulator` e development client: so serve com
  Metro no ar. Nao gaste build na nuvem para isso.
- **Atualizacao nativa dentro do app:** o modulo local `modules/apk-installer`
  baixa o APK do canal `mobile-latest` (dev: `mobile-latest-dev`), confere
  SHA-256, pacote e assinatura contra o app instalado e abre o instalador do
  Android. O manifesto fica em `update.json` na release do canal. Mudou o
  modulo ou o manifesto? Suba `runtimeVersion` e gere APK novo; o primeiro
  build com o instalador ainda exige uma instalacao manual, os seguintes sao
  um botao dentro do app.
- Migracao de schema viaja no update. Vale a regra de uma versao: so adicione
  tabela, coluna e indice; nao remova nem mude o significado do que ja existe,
  senao um bundle antigo (ou a atualizacao embutida no binario) abre um banco que
  nao entende.

## Builds nativos (regra)

- **Nunca gaste build na nuvem do EAS sem pedido.** O free tem 15 Android e 15
  iOS por mes; o build local nao consome essa cota.
- **JS/UI vai por EAS Update** (`pnpm update:device`), que nao e build. So
  codigo nativo exige APK: Kotlin/C++, manifesto, permissao, plugin ou SDK.
- **Nativo entra em lote e local.** Use `pnpm build:local` (ou
  `scripts/android-build.sh`) na VPS; o hp240 e fallback. O `android/` gerado, o
  `GRADLE_USER_HOME` e o `.cxx` ficam entre builds; `prebuild --clean` so quando
  a config nativa mudar.
- **Teto de RAM:** cgroup de 3 GiB + 2 GiB de zram, 1 worker, `-Xmx1024m`,
  CMake 1 job, `CPUQuota=300%`. Nunca rode junto com outro trabalho pesado.
- **Keystore:** o updater exige a mesma assinatura do EAS. Exporte
  `DYARIUM_ANDROID_KEYSTORE`, `DYARIUM_ANDROID_KEYSTORE_PASSWORD`,
  `DYARIUM_ANDROID_KEY_ALIAS` e `DYARIUM_ANDROID_KEY_PASSWORD`; sem isso o
  release sai com a debug e o app recusa a instalacao. Para obte-la:
  `eas credentials -p android` → perfil `production` → *credentials.json:
  Upload/Download credentials between EAS servers and your local json* →
  *Download credentials*. O `.jks` sai em `credentials/android/keystore.jks`;
  mova para fora do repositorio (`~/.config/dyarium/`, modo 600) e apague o
  `credentials.json`. Confira o SHA-256 do certificado com o que o menu do EAS
  mostra (`4B:C1:AF:...`); assinatura errada so aparece na hora de instalar.
- **Tempo:** o primeiro build local leva ~35 min (compila o `llama.cpp` nas tres
  variantes); reassinar ou trocar so o bundle leva minutos, com os caches
  intactos. O `mergeExtDexRelease` precisa de `-Xmx2048m` — com 1024m ele morre
  de `OutOfMemoryError` depois de ~37 min de trabalho.
- **Disco:** o build completo consome ~5 GB. Antes de comecar, `docker image
  prune -a` e a fonte mais segura de espaco (nao toca container nem volume).
- **Publique** com `pnpm publish:android <apk>`: grava o `update.json` e sobe o
  APK + manifesto no release `mobile-latest` (producao) ou `mobile-latest-dev`
  (dev). O app mostra o banner, baixa e abre o instalador; ninguem baixa arquivo
  manualmente.
- **Version code:** o build local nao incrementa sozinho. Producao exige
  `ANDROID_VERSION_CODE` maior que o instalado (hoje 30), senao o Android recusa
  a instalacao.
- **Variantes:** no build do dia a dia use
  `RNLLAMA_VARIANTS=rnllama_v8_2_dotprod_i8mm`; o APK publico leva as tres.
- **Toolchain:** uma vez, `pnpm setup:android` (sem sudo, tudo no `$HOME`). O disco precisa de cerca de
  20 GB livres.
- `android/` e `ios/` nao sao commitados.

## Seguranca

- Token do servidor apenas no `expo-secure-store`. Nunca em log, URL ou
  `AsyncStorage`.
- Nao logar audio, token ou conteudo. Mensagens de erro ao usuario sao genericas.
- `android.allowBackup=false` (ja no `app.json`) para nao vazar o audio local.
- HTTP em claro so vale para host local, LAN ou tailnet (`src/core/network.ts`).
  Host publico exige `https://`; `usesCleartextTraffic` continua ligado porque o
  Android nao permite liberar cleartext por host descoberto em runtime.
- Modelo baixado so conta como instalado com tamanho exato; o download confere
  SHA-256 e grava a marca ao lado do arquivo. Nunca remova essa conferencia:
  um GGUF/ggml corrompido derruba o motor nativo.
