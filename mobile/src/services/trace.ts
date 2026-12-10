/**
 * Span de performance para os caminhos pesados do app.
 *
 * O Sentry ja mede inicio do app, stall da thread de JS e quadros lentos ou
 * congelados. O span responde a pergunta que falta: qual operacao estava
 * rodando quando o app engasgou. Sem DSN, com o diagnostico desligado ou com a
 * amostragem zerada, o SDK ignorara a chamada e o codigo segue igual.
 *
 * Regra: nome fixo e curto (`db.open`, `llama.load`), nunca id de nota, texto
 * ou qualquer dado do usuario. Detalhe variavel vai em atributo numerico.
 */

import * as Sentry from '@sentry/react-native';

import { currentRoute } from './routeStore';

type Attributes = Record<string, string | number | boolean>;

/** Inicio da execucao: base dos marcos da abertura do app. */
const bootStart = Date.now();
/** Fases ja concluidas, medidas antes de o SDK estar ligado. */
const bootMarks = new Map<string, number>();

export function traced<T>(name: string, op: string, run: () => Promise<T>): Promise<T> {
  const rota = currentRoute();
  return Sentry.startSpan(
    { name, op, ...(rota ? { attributes: { rota } } : {}) },
    run,
  );
}

/**
 * Span com inicio e fim informados depois do fato.
 *
 * Serve para o que aconteceu fora do SDK (uma consulta ja respondida, um
 * travamento percebido por relogio) ou para o que comecou antes de o
 * diagnostico ligar. O horario informado e o real, entao a duracao no painel
 * nao depende de quando o span foi criado.
 */
export function markSpan(
  name: string,
  op: string,
  startedAt: number,
  endedAt: number,
  attributes: Attributes = {},
): void {
  const rota = currentRoute();
  const span = Sentry.startInactiveSpan({
    name,
    op,
    startTime: startedAt,
    attributes: { ...(rota ? { rota } : {}), ...attributes },
  });
  span.end(endedAt);
}

/**
 * Marca o fim de uma fase da abertura do app, em ms desde o carregamento do
 * bundle. Nada e enviado agora: o diagnostico so liga depois de ler a opcao
 * salva, que mora no proprio banco.
 */
export function markBoot(name: string): void {
  if (bootMarks.has(name)) return;
  bootMarks.set(name, Date.now() - bootStart);
}

/**
 * Envia as fases da abertura em um span. Sem cliente ligado (diagnostico
 * desligado, sem DSN) nada sai e os marcos continuam guardados: a proxima
 * chamada, com o SDK de pe, ainda os envia.
 */
export function flushBootMarks(): void {
  if (bootMarks.size === 0 || !Sentry.getClient()) return;
  const marks = [...bootMarks.entries()];
  bootMarks.clear();
  const attributes: Attributes = {};
  for (const [name, ms] of marks) attributes[`boot.${name}`] = ms;
  markSpan('app.boot', 'app.start', bootStart, Date.now(), attributes);
}
