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

- `runtimeVersion` e uma string fixa (`native-1`), e nao o fingerprint do Expo:
  o fingerprint muda com `NODE_ENV`, com o `eas.json` e com o ambiente do
  `eas update`, e build e update deixavam de casar. Regra: **suba o numero
  (`native-2`, `native-3`) sempre que mudar algo nativo** — dependencia nova com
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
- Migracao de schema viaja no update. Vale a regra de uma versao: so adicione
  tabela, coluna e indice; nao remova nem mude o significado do que ja existe,
  senao um bundle antigo (ou a atualizacao embutida no binario) abre um banco que
  nao entende.

## Seguranca

- Token do servidor apenas no `expo-secure-store`. Nunca em log, URL ou
  `AsyncStorage`.
- Nao logar audio, token ou conteudo. Mensagens de erro ao usuario sao genericas.
- `android.allowBackup=false` (ja no `app.json`) para nao vazar o audio local.
