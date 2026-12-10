# Telemetria

O diagnostico do produto e anonimo e fica centralizado no Sentry, para o app
(`mobile/`) e o dashboard (`web/`). Nao existe usuario, e-mail, token, URL de
requisicao, corpo de requisicao nem conteudo de nota em nenhum evento.

## O que o app envia

| Dado | Como |
| --- | --- |
| Erro e excecao com pilha | automatico do SDK |
| Crash nativo e saida do app | `enableNativeCrashHandling` |
| Sessao (crash-free) | `enableAutoSessionTracking` |
| Inicio do app | `app.start.cold` (SDK) + span `app.boot` |
| Travamento da thread de JS | span `js.stall` (ver abaixo) |
| Consulta lenta do SQLite | span `db.slow` com verbo e tabela |
| Carga da biblioteca | span `library.load` (notas e cadernos) |
| Abertura de audio | span `audio.open` |
| Operacao pesada em curso | spans `db.open`, `db.migrate`, `llama.load`, `sync.pull.*` |
| Tela onde aconteceu | tag `rota` (`note/[id]`, nunca com o id) |
| Caminho ate o problema | breadcrumbs, somente categoria `navigation` |

## Sinais manuais

O projeto guarda **spans**, nao eventos de transacao: as medidas que o SDK
calcula no fim da transacao (quadros lentos, congelados, `stall_count`) chegam
como `null` na consulta. Por isso tres sinais sao medidos pelo proprio app:

- `js.stall` — timer de 500 ms; atraso acima de 250 ms durante o app em primeiro
  plano vira span com a rota. Atraso acima de 10 s e tratado como volta de
  segundo plano e descartado. Teto de 40 por execucao.
- `db.slow` — toda chamada de SQL passa por um proxy em `db.ts`; acima de 80 ms
  vira span `SELECT recordings` (verbo + tabela, nunca o parametro). Teto de 40
  por execucao e no maximo 3 repeticoes do mesmo rotulo. Se o proxy falhar em
  `SELECT 1` na abertura, a conexao crua e usada e o app segue.
- `app.boot` — marcos (`db.migrate`, `db.open`, `fonts`, `firstRender`) em ms
  desde o carregamento do bundle, enviados quando o SDK liga; a abertura
  acontece antes do `Sentry.init`, entao o span e montado depois.


ANR e reportado pelo SDK Android a partir do Android 11 (ApplicationExitInfo,
a mesma fonte do Play Console) e nao aparece em build de debug.

## Amostragem

`tracesSampleRate: 1`. Com um aparelho o volume fica muito abaixo dos 5M de
spans/mes do plano gratuito (5k erros, 5GB de logs, 50 replays). Amostra parcial
escondia justamente o travamento raro que se quer investigar.

## Source maps

A pilha so fica legivel se o source map do bundle exato que o aparelho baixou
estiver no Sentry. O Sentry casa pela Debug ID gravada no bundle, entao o
export e local e o mesmo arquivo vai para o EAS Update e para o Sentry.

Publique com `scripts/ota-update.sh <canal> <ambiente>` (usado por
`pnpm update:device`, `update:emulator` e `update:production`). Ele exporta com
`--source-maps external`, publica com `--skip-bundler` e chama
`scripts/sentry-maps.sh`.

O upload precisa de `SENTRY_AUTH_TOKEN` no ambiente ou em `mobile/.env.local`
(ignorado pelo git). Sem o token o update continua valido, so a pilha chega
minificada.

## Requisicoes HTTP

O SDK mede span de rede, mas span nao responde "por que abrir esta nota baixou
1,5 MB" e nao aparece como problema. O app instala um vigia no `fetch` global:
conta requisicoes e bytes numa janela de um segundo e, quando passa de 10
requisicoes ou 1 MB, manda um evento `rajada de requisicoes` com os caminhos
normalizados (`/api/v1/entries/:id`), o total e a mais lenta. Sem id, sem query,
sem corpo. O mesmo limite vale para uma unica resposta grande.

O servidor tambem registra `status`, `bytes` e `ms` em cada linha `msg=http` do
log, entao o mesmo episodio pode ser conferido em `docker logs` sem instrumentar
o aparelho.

## Ler os dados

O painel do Sentry mostra issues, traces e sessao. Pela API, use um token com
`event:read` e `project:read`; sem `event:read` a lista de issues responde, mas
o detalhe do evento nao.

## Limites conhecidos

- Erro engolido por `.catch(() => undefined)` nao chega ao Sentry; so o que
  propaga ou e capturado explicitamente vira evento.
- Consumo de memoria nao e medido; o Android encerra o processo por OOM sem
  deixar crash para reportar. O sinal mais proximo e a sessao sem encerramento
  e o inicio seguinte.
- Crashlytics fica para depois: so vale se for preciso a taxa de ANR oficial do
  Google (igual ao Play Console) ou alerta de regressao; exige APK nativo novo e
  nao traz pilha JS mapeada.
