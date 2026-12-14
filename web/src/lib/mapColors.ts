/**
 * Paleta do mapa lida dos tokens do app.
 *
 * O mapa plano e o em esfera desenham no mesmo canvas sobre o mesmo papel: as
 * cores vem de `--paper`, `--ink` e das variantes `--graph-*`, que tem par
 * claro/escuro em `index.css`. Nenhum valor solto aqui; os fallbacks so existem
 * para o primeiro repaint antes do CSS carregar.
 */

import type { GraphNode } from "../types";

export interface Colors {
  paper: string;
  ink: string;
  line: string;
  accent: string;
  person: string;
  place: string;
  theme: string;
  decision: string;
  note: string;
  muted: string;
  font: string;
}

export function readColors(): Colors {
  if (typeof window === "undefined") {
    return {
      paper: "#f6f4ef",
      ink: "#211e1a",
      line: "#ded8cc",
      accent: "#2c4a63",
      person: "#858c93",
      place: "#88918a",
      theme: "#96918a",
      decision: "#918b92",
      note: "#948f8a",
      muted: "#6b655c",
      font: "sans-serif",
    };
  }
  const styles = getComputedStyle(document.documentElement);
  const value = (name: string, fallback: string) =>
    styles.getPropertyValue(name).trim() || fallback;
  return {
    paper: value("--paper", "#f6f4ef"),
    ink: value("--ink", "#211e1a"),
    line: value("--line", "#ded8cc"),
    accent: value("--accent", "#2c4a63"),
    person: value("--graph-person", "#858c93"),
    place: value("--graph-place", "#88918a"),
    theme: value("--graph-theme", "#96918a"),
    decision: value("--graph-decision", "#918b92"),
    note: value("--graph-note", "#948f8a"),
    muted: value("--ink-soft", "#6b655c"),
    font: value("--font-sans", "sans-serif"),
  };
}

export function kindColor(kind: GraphNode["kind"], colors: Colors): string {
  switch (kind) {
    case "person":
      return colors.person;
    case "place":
      return colors.place;
    case "theme":
      return colors.theme;
    case "decision":
      return colors.decision;
    case "note":
      return colors.note;
    default:
      return colors.ink;
  }
}
