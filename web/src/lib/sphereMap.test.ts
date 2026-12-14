import { describe, expect, it } from "vitest";

import type { GraphNode } from "../types";
import {
  K_MAX,
  SPHERE_R,
  importance,
  labelGate,
  layoutSphere,
  mulberry32,
  projectSphere,
  worldRadius,
  zoomProgress,
} from "./sphereMap";

function node(id: string, kind: GraphNode["kind"], mentions = 0): GraphNode {
  return { id, kind, label: id, mentions, notes: kind === "note" ? 1 : mentions };
}

function sample(count: number): GraphNode[] {
  const nodes: GraphNode[] = [node("user", "user", 0)];
  for (let i = 0; i < count; i++) {
    const kind: GraphNode["kind"] = i % 3 === 0 ? "note" : i % 3 === 1 ? "person" : "theme";
    nodes.push(node(`n${i}`, kind, kind === "note" ? 0 : 4 + (i % 40)));
  }
  return nodes;
}

function distances(layout: Map<string, { x: number; y: number; z: number }>) {
  const pos = [...layout.values()];
  const nn: number[] = [];
  for (let i = 0; i < pos.length; i++) {
    let best = Infinity;
    for (let j = 0; j < pos.length; j++) {
      if (i === j) continue;
      const d = Math.hypot(pos[i].x - pos[j].x, pos[i].y - pos[j].y, pos[i].z - pos[j].z);
      if (d < best) best = d;
    }
    nn.push(best);
  }
  return nn;
}

describe("layoutSphere", () => {
  it("e deterministica: os mesmos nos, a mesma bola", () => {
    const a = layoutSphere(sample(60), "user");
    const b = layoutSphere(sample(60), "user");
    expect([...a.entries()]).toEqual([...b.entries()]);
  });

  it("nao depende da ordem de chegada dos nos", () => {
    const nodes = sample(40);
    const a = layoutSphere(nodes, "user");
    const b = layoutSphere([...nodes].reverse(), "user");
    for (const [id, pos] of a) expect(b.get(id)).toEqual(pos);
  });

  it("poe o centro no miolo e todo mundo dentro da bola", () => {
    const layout = layoutSphere(sample(60), "user");
    const center = layout.get("user");
    expect(center).toEqual({ x: 0, y: 0, z: 0 });
    for (const pos of layout.values()) {
      expect(Math.hypot(pos.x, pos.y, pos.z)).toBeLessThanOrEqual(SPHERE_R + 1e-9);
    }
  });

  it("espaca os nos de maneira uniforme", () => {
    const layout = layoutSphere(sample(150), "user");
    const nn = distances(layout).filter((d) => Number.isFinite(d));
    const mean = nn.reduce((s, d) => s + d, 0) / nn.length;
    const variance = nn.reduce((s, d) => s + (d - mean) ** 2, 0) / nn.length;
    const cv = Math.sqrt(variance) / mean;
    // Sem bolos: a distancia ao vizinho varia pouco e nenhuma dupla cola.
    expect(cv).toBeLessThan(0.3);
    expect(Math.min(...nn)).toBeGreaterThan(mean * 0.4);
    expect(mean).toBeGreaterThan(0.05);
  });

  it("sobrevive a grafos pequenos e a centro ausente", () => {
    expect(layoutSphere([], "user").size).toBe(0);
    const layout = layoutSphere([node("a", "person"), node("b", "note")], "nao-existe");
    expect(layout.size).toBe(2);
  });
});

describe("projectSphere", () => {
  const camera = { yaw: 0, pitch: 0, k: 1 };
  const base = 220;
  const viewport = { w: 720, h: 560 };

  it("no aberto, a bola inteira cabe na tela", () => {
    for (const pos of layoutSphere(sample(40), "user").values()) {
      const p = projectSphere(pos, 0.03, camera, base, viewport);
      expect(p.offscreen).toBe(false);
    }
  });

  it("ao abrir o zoom, a distancia entre nos cresce e nao e lente", () => {
    const a = { x: 0.3, y: 0, z: 0 };
    const b = { x: -0.3, y: 0, z: 0 };
    const gap = (k: number) =>
      Math.abs(
        projectSphere(a, 0.03, { ...camera, k }, base, viewport).x -
          projectSphere(b, 0.03, { ...camera, k }, base, viewport).x,
      );
    expect(gap(3)).toBeGreaterThan(gap(1) * 1.8);
    expect(gap(K_MAX)).toBeGreaterThan(gap(3));
  });

  it("a frente abre mais que o fundo (profundidade)", () => {
    const front = projectSphere({ x: 0.5, y: 0, z: 0.5 }, 0.03, { yaw: 0, pitch: 0, k: 4 }, base, viewport);
    const back = projectSphere({ x: 0.5, y: 0, z: -0.5 }, 0.03, { yaw: 0, pitch: 0, k: 4 }, base, viewport);
    expect(front.near).toBeGreaterThan(back.near);
    expect(front.r).toBeGreaterThan(back.r);
  });
});

describe("zoom e labels", () => {
  it("no aberto nao ha nenhuma label, nem a do centro", () => {
    expect(zoomProgress(1)).toBe(0);
    expect(labelGate(1, 1, "user")).toBe(false);
    expect(labelGate(0.9, 1, "person")).toBe(false);
    expect(labelGate(0.2, 1, "note")).toBe(false);
  });

  it("revela por importancia: centro e os mais citados antes das notas", () => {
    const center = importance(node("user", "user"), 40);
    const strong = importance(node("p", "person", 40), 40);
    const weak = importance(node("p2", "person", 4), 40);
    const note = importance(node("n", "note"), 40, 1);
    expect(center).toBeGreaterThan(strong);
    expect(strong).toBeGreaterThan(weak);
    expect(weak).toBeGreaterThan(note);

    let t = 1;
    const order: string[] = [];
    const seen = new Set<string>();
    for (; t <= K_MAX; t *= 1.02) {
      for (const [name, im, kind] of [
        ["user", center, "user"],
        ["strong", strong, "person"],
        ["weak", weak, "person"],
        ["note", note, "note"],
      ] as const) {
        if (!seen.has(name) && labelGate(im, t, kind)) {
          seen.add(name);
          order.push(name);
        }
      }
    }
    expect(order).toEqual(["user", "strong", "weak", "note"]);
    expect(seen.size).toBe(4);
  });

  it("raios crescem com mencoes e o centro e o maior", () => {
    expect(worldRadius(node("user", "user"), 40)).toBeGreaterThan(
      worldRadius(node("p", "person", 40), 40),
    );
    expect(worldRadius(node("p", "person", 40), 40)).toBeGreaterThan(
      worldRadius(node("p2", "person", 2), 40),
    );
    expect(worldRadius(node("n", "note"), 40)).toBeLessThan(
      worldRadius(node("p2", "person", 2), 40),
    );
  });
});

describe("mulberry32", () => {
  it("repete a sequencia para a mesma semente", () => {
    const a = mulberry32(7);
    const b = mulberry32(7);
    for (let i = 0; i < 20; i++) expect(a()).toBeCloseTo(b(), 12);
  });
});
