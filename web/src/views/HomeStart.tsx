import { useEffect, useMemo, useState } from "react";

import { greetingForHour } from "../../../mobile/src/core/greeting";
import { api } from "../api";
import type { MetricsSnapshot } from "../types";
import { Button } from "../ui/Button";
import "./HomeStart.css";

export interface HomeStartProps {
  /** Notas que este cliente ja tem na lista, quando a tela sabe contar. */
  noteCount?: number;
  onNewNote?(): void;
  onOpenAnalysis(): void;
}

/**
 * Inicio do web, quando nenhuma nota esta aberta.
 *
 * A saudacao vem da hora do aparelho e os numeros vem do snapshot que o proprio
 * cliente calcula sobre as notas que tem (`api.getMetrics`), sem LLM. Nada de
 * frase explicando o que o usuario ja ve: cada numero tem rotulo e valor.
 */
export function HomeStart({ noteCount, onNewNote, onOpenAnalysis }: HomeStartProps) {
  const [snapshot, setSnapshot] = useState<MetricsSnapshot | null>(null);

  useEffect(() => {
    let alive = true;
    void api
      .getMetrics()
      .then((result) => {
        if (alive) setSnapshot(result.snapshots[0] ?? null);
      })
      .catch(() => {
        if (alive) setSnapshot(null);
      });
    return () => {
      alive = false;
    };
  }, []);

  const greeting = greetingForHour(new Date().getHours());
  const today = useMemo(
    () =>
      new Intl.DateTimeFormat("pt-BR", {
        weekday: "short",
        day: "numeric",
        month: "short",
      }).format(new Date()),
    [],
  );

  const view = useMemo(() => metricsView(snapshot, noteCount), [snapshot, noteCount]);

  return (
    <section className="hs" aria-label="início">
      <div className="hs__block">
        <div className="hs__head">
          <div className="hs__intro">
            <h1 className="dy-greeting hs__greet">{greeting}</h1>
            <p className="dy-mono hs__date">{today}</p>
          </div>
          <div className="hs__actions">
            {onNewNote ? (
              <Button variant="primary" onClick={onNewNote}>
                nova nota
              </Button>
            ) : null}
            <Button variant="secondary" onClick={onOpenAnalysis}>
              análise
            </Button>
          </div>
        </div>

        {view.stats.length > 0 ? (
          <div className="hs__stats">
            {view.stats.map((stat) => (
              <div key={stat.label} className="hs__stat">
                <span className="hs__stat-label">{stat.label}</span>
                <span className="hs__stat-value">
                  {stat.value}
                  {stat.unit ? <small> {stat.unit}</small> : null}
                </span>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}

export interface HomeStat {
  label: string;
  value: string;
  unit?: string;
}

export interface HomeView {
  stats: HomeStat[];
}

const number = new Intl.NumberFormat("pt-BR");

/** Traduz o snapshot para ate quatro numeros rotulados. */
export function metricsView(snapshot: MetricsSnapshot | null, noteCount?: number): HomeView {
  const stats: HomeStat[] = [];
  if (!snapshot) {
    if (noteCount !== undefined) {
      stats.push({ label: "notas", value: number.format(noteCount) });
    }
    return { stats };
  }

  const window = snapshot.schema === 2 ? snapshot.windows["30d"] : null;
  const writing = window ? window.writing : snapshot.schema === 1 ? snapshot.writing : null;
  const themes = window?.topics.themes ?? [];
  const strength = snapshot.schema === 2 ? snapshot.streak.current : 0;

  if (writing) {
    stats.push({ label: "notas", value: number.format(writing.with_text) });
  }
  if (writing && writing.words > 0) {
    stats.push({ label: "palavras", value: number.format(writing.words) });
  }
  if (strength > 1) {
    stats.push({
      label: "sequência",
      value: number.format(strength),
      unit: strength === 1 ? "dia" : "dias",
    });
  }
  if (themes[0]) {
    stats.push({ label: "assunto", value: themes[0].label });
  }

  return { stats: stats.slice(0, 4) };
}
