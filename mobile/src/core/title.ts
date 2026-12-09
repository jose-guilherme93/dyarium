/**
 * Titulo da nota: data e hora do inicio da gravacao, no fuso local.
 * Formato: "dd/MM/yyyy HH:mm" (pt-BR).
 */

import { markdownToPlain } from './richText';

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** Primeira linha nao vazia do texto (sem marcadores de markdown). */
function firstLine(value: string): string {
  const line = markdownToPlain(value)
    .split('\n')
    .map((part) => part.trim())
    .find((part) => part.length > 0);
  return line ?? '';
}

/**
 * Titulo exibido na lista: o titulo do usuario; quando vazio, a primeira linha
 * do texto (ou da transcricao) serve de titulo temporario.
 *
 * Nota sem titulo paga `markdownToPlain` no corpo inteiro, e o card, a busca, o
 * menu e as metricas pedem o mesmo titulo varias vezes para o mesmo objeto. A
 * biblioteca troca o objeto quando qualquer campo muda, entao o WeakMap por
 * identidade devolve o valor ja calculado e se invalida sozinho.
 */
const titleCache = new WeakMap<object, string>();

export function displayTitle(recording: {
  title?: string;
  text?: string;
  transcript?: string;
  /** Data do evento; vira o titulo provisorio quando nao ha titulo nem texto. */
  recordedAt?: string;
  createdAt?: string;
}): string {
  const cached = titleCache.get(recording);
  if (cached !== undefined) return cached;
  const title = (recording.title ?? '').trim();
  const titleValue = isMediaTitle(title) ? '' : title;
  const dateTitle = titleValue
    ? normalizeDateTitle(titleValue, recording.recordedAt ?? recording.createdAt)
    : null;
  const value =
    dateTitle ||
    titleValue ||
    firstLine(recording.text ?? '') ||
    firstLine(recording.transcript ?? '') ||
    stampTitle(recording.recordedAt ?? recording.createdAt) ||
    'Sem título';
  titleCache.set(recording, value);
  return value;
}

/** Titulo que na verdade e o marcador de midia do corpo, nao texto do usuario. */
function isMediaTitle(value: string): boolean {
  return /!audio\[|attachment:/.test(value);
}

const MONTHS: Record<string, number> = {
  jan: 0,
  january: 0,
  janeiro: 0,
  fev: 1,
  feb: 1,
  february: 1,
  fevereiro: 1,
  mar: 2,
  marco: 2,
  march: 2,
  abr: 3,
  apr: 3,
  april: 3,
  abril: 3,
  mai: 4,
  may: 4,
  maio: 4,
  jun: 5,
  june: 5,
  junho: 5,
  jul: 6,
  july: 6,
  julho: 6,
  ago: 7,
  aug: 7,
  august: 7,
  agosto: 7,
  set: 8,
  sep: 8,
  sept: 8,
  september: 8,
  setembro: 8,
  out: 9,
  oct: 9,
  october: 9,
  outubro: 9,
  nov: 10,
  november: 10,
  novembro: 10,
  dez: 11,
  dec: 11,
  december: 11,
  dezembro: 11,
};

function monthIndex(name: string): number | null {
  const key = name
    .toLowerCase()
    .replace(/\.$/, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const index = MONTHS[key];
  return index === undefined ? null : index;
}

function hour24(hour: number, suffix: string | undefined): number | null {
  const ampm = (suffix ?? '').toLowerCase();
  if (!ampm) return hour <= 23 ? hour : null;
  if (hour < 1 || hour > 12) return null;
  if (ampm === 'pm') return hour === 12 ? 12 : hour + 12;
  return hour === 12 ? 0 : hour;
}

function buildDate(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
): Date | null {
  if (
    month < 0 ||
    month > 11 ||
    day < 1 ||
    day > 31 ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    return null;
  }
  const date = new Date(year, month, day, hour, minute, 0, 0);
  const valid =
    date.getFullYear() === year &&
    date.getMonth() === month &&
    date.getDate() === day &&
    date.getHours() === hour &&
    date.getMinutes() === minute;
  return valid ? date : null;
}

/**
 * Le um titulo que e uma data automatica de versao antiga ("Dec 10, 1.00 PM",
 * "10 de dezembro de 2024 13:00", "10/12/2024 13:00"). Ano ou hora que faltarem
 * vem da data da nota (`fallback`). Outro titulo devolve null: nunca adivinha.
 */
export function parseAutoDateTitle(value: string, fallback?: string): Date | null {
  const text = value.trim().replace(/\s+/g, ' ');
  if (!text) return null;

  const ref = fallback ? new Date(fallback) : null;
  const refDate = ref && !Number.isNaN(ref.getTime()) ? ref : null;
  const refYear = refDate ? refDate.getFullYear() : new Date().getFullYear();
  const refHour = refDate ? refDate.getHours() : 0;
  const refMinute = refDate ? refDate.getMinutes() : 0;

  const time = (hourText?: string, minuteText?: string, suffix?: string) => {
    if (!hourText || !minuteText) return { hour: refHour, minute: refMinute };
    const hour = hour24(Number(hourText), suffix);
    const minute = Number(minuteText);
    return hour === null || !Number.isFinite(minute) ? null : { hour, minute };
  };

  const mesDia =
    /^([a-zç]{3,9})\.?\s+(\d{1,2})(?:,?\s*(?:de\s+)?(\d{4}))?(?:\s*,?\s*(?:às|as|at)?\s*(\d{1,2})[:.](\d{2})\s*(am|pm)?)?$/i.exec(
      text,
    );
  if (mesDia) {
    const month = monthIndex(mesDia[1]);
    const timeValue = time(mesDia[4], mesDia[5], mesDia[6]);
    if (month !== null && timeValue) {
      return buildDate(
        mesDia[3] ? Number(mesDia[3]) : refYear,
        month,
        Number(mesDia[2]),
        timeValue.hour,
        timeValue.minute,
      );
    }
  }

  const diaMes =
    /^(\d{1,2})\s+(?:de\s+)?([a-zç]{3,9})\.?(?:\s+(?:de\s+)?(\d{4}))?(?:\s*,?\s*(?:às|as|at)?\s*(\d{1,2})[:.](\d{2})\s*(am|pm)?)?$/i.exec(
      text,
    );
  if (diaMes) {
    const month = monthIndex(diaMes[2]);
    const timeValue = time(diaMes[4], diaMes[5], diaMes[6]);
    if (month !== null && timeValue) {
      return buildDate(
        diaMes[3] ? Number(diaMes[3]) : refYear,
        month,
        Number(diaMes[1]),
        timeValue.hour,
        timeValue.minute,
      );
    }
  }

  const numerica =
    /^(\d{1,2})[/.](\d{1,2})[/.](\d{2,4})(?:\s*,?\s*(\d{1,2})[:.](\d{2})\s*(am|pm)?)?$/.exec(text);
  if (numerica) {
    const timeValue = time(numerica[4], numerica[5], numerica[6]);
    if (timeValue) {
      const year = Number(numerica[3]);
      return buildDate(
        year < 100 ? 2000 + year : year,
        Number(numerica[2]) - 1,
        Number(numerica[1]),
        timeValue.hour,
        timeValue.minute,
      );
    }
  }

  return null;
}

/** Data automatica antiga no formato do produto; outro titulo devolve null. */
export function normalizeDateTitle(value: string, fallback?: string): string | null {
  const date = parseAutoDateTitle(value, fallback);
  return date ? formatTitle(date) : null;
}

/** Data e hora da nota no fuso local, ou vazio quando a data nao e valida. */
function stampTitle(value?: string): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return formatTitle(date);
}

export function formatTitle(date: Date): string {
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

/** Inicio da gravacao em ISO 8601 UTC, como o servidor espera. */
export function toRecordedAt(date: Date): string {
  return date.toISOString();
}
