import type { Entry } from "../types";
import {
  isAutomaticTitle,
  isMediaTitle,
  normalizeDateTitle,
  plainPreview,
  provisionalTitle,
} from "./notePreview";
import { noteDate } from "./noteOrder";

/**
 * Titulo que a lista e a aba mostram. O titulo automatico antigo carregava a
 * data no fim; ela aparece separada, pequena, e aqui sai fora. Data automatica
 * em outro formato ("Dec 10, 1.00 PM") volta ao `dd/MM/yyyy HH:mm`. Sem titulo,
 * a previa (limpa de marcadores) ocupa o lugar; sem texto, a data e a hora da
 * nota viram o titulo provisorio, igual ao app.
 */
export function noteTitle(entry: Entry): string {
  const rawTitle = (entry.title || "").trim();
  if (rawTitle && !isAutomaticTitle(rawTitle) && !isMediaTitle(rawTitle)) {
    return (
      normalizeDateTitle(rawTitle, noteDate(entry)) ??
      rawTitle.replace(/\s·\s\d{2}\/\d{2}\/\d{4}\s\d{2}:\d{2}$/, "")
    );
  }
  const preview = plainPreview(entry.preview);
  if (preview) {
    return preview.split("\n")[0].trim();
  }
  return provisionalTitle(noteDate(entry)) || "Sem título";
}
