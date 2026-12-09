/**
 * Previa curta da nota: texto puro, sem marcador de midia nem de markdown.
 *
 * O corpo guarda `!audio[attachment:<id>]{d=..}`, `![..](attachment:..)` e
 * marcadores de formatacao. A lista nao mostra codigo: sem esta limpeza uma
 * nota so de audio aparecia como `attachment:att_...]{d=19.81}` no titulo e na
 * linha de previa.
 */

const AUTO_TITLE = new Set(["texto", "audio", "áudio"]);

/** Marcadores e formatacao viram texto (ou somem) antes de ir para a tela. */
export function plainPreview(value: string | undefined): string {
  return (value ?? "")
    .replace(/^```[\s\S]*?^```[^\n]*$/gm, "")
    .replace(/^\|.*\|$/gm, "")
    .replace(/!audio\[[^\]]*\](?:\{d=[^}]*\})?/g, "")
    .replace(/!\[[^\]]*\]\([^)]*\)(?:\{[^}]*\})?/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^>\s?/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/^\s*\d+\.\s+/gm, "")
    .replace(/[*_`~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Titulo automatico historico ("texto"/"audio"), que nao e titulo do usuario. */
export function isAutomaticTitle(value: string): boolean {
  return AUTO_TITLE.has(value.trim().toLowerCase());
}

/** Titulo que na verdade e o marcador de midia do corpo, nao texto do usuario. */
export function isMediaTitle(value: string): boolean {
  return /!audio\[|attachment:/.test(value);
}

function pad(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

/**
 * Titulo provisorio de nota sem titulo e sem texto (audio ou imagem sozinhos,
 * arquivo importado): `dd/MM/yyyy HH:mm` no fuso local, o mesmo formato do app.
 */
export function provisionalTitle(value: string | Date | null | undefined): string {
  const date = value instanceof Date ? value : value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return "";
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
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
  março: 2,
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
    .replace(/\.$/, "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  const index = MONTHS[key];
  return index === undefined ? null : index;
}

function hour24(hour: number, suffix: string | undefined): number | null {
  const ampm = (suffix ?? "").toLowerCase();
  if (!ampm) return hour <= 23 ? hour : null;
  if (hour < 1 || hour > 12) return null;
  if (ampm === "pm") return hour === 12 ? 12 : hour + 12;
  return hour === 12 ? 0 : hour;
}

function build(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
): Date | null {
  if (month < 0 || month > 11 || day < 1 || day > 31 || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return null;
  }
  const date = new Date(year, month, day, hour, minute, 0, 0);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month ||
    date.getDate() !== day ||
    date.getHours() !== hour ||
    date.getMinutes() !== minute
  ) {
    return null;
  }
  return date;
}

/**
 * Le um titulo que e uma data automatica de versao antiga ("Dec 10, 1.00 PM",
 * "10 de dezembro de 2024 13:00", "10/12/2024 13:00") e devolve a data. O ano
 * ou a hora que faltarem vem da data da nota (`fallback`). Qualquer outro
 * titulo devolve null: a funcao nunca "adivinha" um titulo do usuario.
 */
export function parseAutoDateTitle(value: string, fallback?: string | Date | null): Date | null {
  const text = value.trim().replace(/\s+/g, " ");
  if (!text) return null;

  const ref = fallback instanceof Date ? fallback : fallback ? new Date(fallback) : null;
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

  // Mes antes do dia: "Dec 10, 1.00 PM" / "December 10, 2024 at 13:00".
  const mesDia =
    /^([a-zç]{3,9})\.?\s+(\d{1,2})(?:,?\s*(?:de\s+)?(\d{4}))?(?:\s*,?\s*(?:às|as|at)?\s*(\d{1,2})[:.](\d{2})\s*(am|pm)?)?$/i.exec(
      text,
    );
  if (mesDia) {
    const month = monthIndex(mesDia[1]);
    const horario = time(mesDia[4], mesDia[5], mesDia[6]);
    if (month !== null && horario) {
      return build(
        mesDia[3] ? Number(mesDia[3]) : refYear,
        month,
        Number(mesDia[2]),
        horario.hour,
        horario.minute,
      );
    }
  }

  // Dia antes do mes: "10 de dezembro de 2024 13:00" / "10 Dec 2024, 1:00 PM".
  const diaMes =
    /^(\d{1,2})\s+(?:de\s+)?([a-zç]{3,9})\.?(?:\s+(?:de\s+)?(\d{4}))?(?:\s*,?\s*(?:às|as|at)?\s*(\d{1,2})[:.](\d{2})\s*(am|pm)?)?$/i.exec(
      text,
    );
  if (diaMes) {
    const month = monthIndex(diaMes[2]);
    const horario = time(diaMes[4], diaMes[5], diaMes[6]);
    if (month !== null && horario) {
      return build(
        diaMes[3] ? Number(diaMes[3]) : refYear,
        month,
        Number(diaMes[1]),
        horario.hour,
        horario.minute,
      );
    }
  }

  // Numerico no padrao do produto: "10/12/2024 13:00" ou "10/12/24, 13:00".
  const numerica =
    /^(\d{1,2})[/.](\d{1,2})[/.](\d{2,4})(?:\s*,?\s*(\d{1,2})[:.](\d{2})\s*(am|pm)?)?$/.exec(text);
  if (numerica) {
    const horario = time(numerica[4], numerica[5], numerica[6]);
    if (horario) {
      const ano = Number(numerica[3]);
      return build(
        ano < 100 ? 2000 + ano : ano,
        Number(numerica[2]) - 1,
        Number(numerica[1]),
        horario.hour,
        horario.minute,
      );
    }
  }

  return null;
}

/** Data automatica antiga no formato canonico; qualquer outro titulo fica null. */
export function normalizeDateTitle(value: string, fallback?: string | Date | null): string | null {
  const date = parseAutoDateTitle(value, fallback);
  return date ? provisionalTitle(date) : null;
}
