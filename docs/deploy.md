# Deploy e protecao de producao

O produto tem dois ambientes de web e um Worker de API:

| Ambiente | Branch | URL | Pode quebrar? |
|---|---|---|---|
| producao | `main` | `https://dyarium.josetilabs.com` | nao |
| previa | `develop` e branches | `https://develop.preview.josetilabs.com` | sim |
| API | `main` | Worker `dyarium-api` | nao |

## O que entra na main

Nada entra na `main` por push direto. A branch esta protegida com:

- pull request obrigatorio;
- branch atualizada com a `main`;
- checks obrigatorios: `go`, `web`, `mobile` e `Workers Builds: dyarium`;
- administradores tambem obedecem (`enforce_admins`);
- sem force push e sem apagar a branch.

O check `Workers Builds: dyarium` e o build de previa do Cloudflare para a
branch do PR. Se o site nao construir, o PR nao entra. O `go`, o `web` e o
`mobile` rodam no `ci.yml`.

## Producao

O Cloudflare Workers Builds publica o Worker `dyarium` a partir da `main`.
Cada push na `main` gera uma nova versao do site; se o build falhar, a versao
anterior continua no ar. A previa de branches que nao sao a `main` fica em
`*.preview.josetilabs.com` e pode quebrar sem tocar em producao.

O Worker do site (`worker/site.ts`, binding `ASSETS`) serve os assets de
`web/dist` e o runtime do ONNX em `/ort/*`. O wasm do ONNX tem 26 MiB e nao
cabe no limite de 25 MiB por asset; o Worker busca os arquivos do release
`ort-1.31.0-dev-20260914` do repositorio, devolve o MIME certo
(`application/wasm` / `text/javascript`), cacheia por um ano na borda e deixa o
service worker guardar no aparelho. Ao subir uma versao nova do
`onnxruntime-web`, publique os arquivos num release `ort-<versao>` e atualize
`RUNTIME_TAG` em `worker/site.ts`. `/api` e `/healthz` sao encaminhados ao
Worker `dyarium-api` pelo binding `API`; o resto cai no shell do SPA.

O Worker manda `Cross-Origin-Opener-Policy: same-origin-allow-popups` e
`Cross-Origin-Embedder-Policy: require-corp` nas respostas do site. Isso deixa a
pagina `crossOriginIsolated`, o que o ONNX Runtime usa para `SharedArrayBuffer`,
mais fios e modelos maiores. O `allow-popups` preserva a janela do Google; o
script do GIS e os avatares mandam `Cross-Origin-Resource-Policy: cross-origin`.
Se algum recurso externo novo nao carregar, e o COEP: ele precisa de CORS/CORP.

O `release.yml` cuida do binario Go: o release-please abre o PR de versao,
cria a tag e publica a imagem no GHCR com o smoke do container. O site nao e
publicado por esse workflow; ele ja e publicado pelo build do Cloudflare.

## Release automatico

O release-please roda na `main` com `automerge: true`. Para o PR de release
disparar o CI (o `GITHUB_TOKEN` nao dispara workflows em PRs que ele mesmo
cria), o repositorio precisa do secret `RELEASE_PLEASE_TOKEN`: um PAT
fine-grained com acesso ao repositorio e permissoes de **Contents: read and
write** e **Pull requests: read and write**. O workflow usa o PAT quando ele
existe e cai para o `GITHUB_TOKEN` quando nao existe.

O `release-automerge.yml` e o fallback: quando o PR de release abre, ele liga o
auto-merge com o PAT (`RELEASE_PLEASE_TOKEN`), nao com o `GITHUB_TOKEN`. O merge
precisa ser atribuido ao PAT para disparar o workflow de release; um push feito
pelo `GITHUB_TOKEN` nao dispara workflows. O merge acontece depois dos checks
obrigatorios.

## App Android (download)

O app nao depende de loja para chegar ao usuario. O APK e o canal oficial de
instalacao enquanto nao existir publicacao na Play Store, e ele mora nas
releases do repositorio:

- Producao: release `mobile-latest`, com `dyarium.apk` e `update.json`.
  Download direto em
  `https://github.com/jose-guilherme93/dyarium/releases/download/mobile-latest/dyarium.apk`.
- Dev: release `mobile-latest-dev`, com `dyarium-dev.apk` (pacote
  `com.dyarium.app.dev`, convive com a producao no mesmo aparelho).

O `README.md` precisa linkar esse download; codigo-fonte sozinho nao e forma de
instalar o app, e a autorizacao da Play Store pode nao sair.

Regras:

- O APK de celular e `arm64-v8a`. Build de emulador (`x86_64`) nunca vai para
  `mobile-latest` nem `mobile-latest-dev`: o celular recusa com "app
  incompativel" e o usuario nao tem como instalar.
- APK e `update.json` sao publicados juntos (`pnpm publish:android <apk>`);
  manifesto sem o APK correspondente deixa o atualizador nativo apontando para
  um arquivo que nao existe.
- `versionCode` sempre maior que o instalado. Assinatura igual a do app ja
  instalado: trocar o keystore exige reinstalar a mao.
- Se a Play Store sair, ela nao substitui este canal. O link do GitHub continua
  valendo para quem instala fora da loja.

## Smoke de producao

`production-smoke.yml` roda a cada 30 minutos e tambem por `workflow_dispatch`.
Ele confere a pagina principal e o bundle em `https://dyarium.josetilabs.com`.
Se falhar, a producao quebrou depois do deploy; o log mostra qual etapa.

## Rollback

- Site: Cloudflare > Workers & Pages > `dyarium` > Deployments > escolher a
  versao anterior e fazer rollback. O build da `main` seguinte volta a subir.
- API: mesmo caminho no Worker `dyarium-api`, ou
  `npx wrangler -c worker/wrangler.jsonc deployments list` e o rollback no
  painel. Migrations sao append-only; nao desfaca uma migration para voltar
  codigo.
- Binario Go: redeploy da tag anterior no Dokploy/GHCR.

## Regras

- Nunca rode `wrangler deploy` da maquina local para producao. Producao sai do
  build da `main`.
- `develop` e a unica branch que pode quebrar. Use a previa para validar.
- Segredo nenhum no repositorio: tokens ficam em GitHub Secrets ou no
  Cloudflare.
