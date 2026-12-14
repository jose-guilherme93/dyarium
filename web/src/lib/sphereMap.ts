/**
 * Matematica do mapa em esfera (modo 3D).
 *
 * Tudo aqui e puro: sem canvas, sem DOM, sem React. O componente
 * `SphereMapView` so desenha o que estas funcoes calculam, entao a uniformidade
 * da bola, a projecao e a revelacao de labels sao testaveis sem aparelho.
 *
 * Comportamento (prototipo aprovado):
 * - a bola se mostra inteira no aberto (k = 1);
 * - o zoom nao e lente: a distancia entre nos cresce de verdade (k ate K_MAX),
 *   abrindo a bola ao aproximar e fechando ao afastar;
 * - a frente abre mais que o fundo, o que da a sensacao de profundidade;
 * - nenhuma label no aberto; cada no revela a sua a partir de um limiar que
 *   depende da sua importancia e do zoom.
 */

import type { GraphNode } from "../types";

/** Zoom maximo: a distancia entre nosmultiplica por este fator no fundo. */
export const K_MAX = 6;

/** Raio da bola em unidades de mundo. */
export const SPHERE_R = 0.98;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** Posicao 3D fixa de um no, no frame da bola. */
export type SphereLayout = Map<string, Vec3>;

export interface SphereCamera {
  yaw: number;
  pitch: number;
  /** Expansao da bola: 1 = inteira no aberto. */
  k: number;
}

/** No projetado na tela. `near` e a profundidade normalizada (0 fundo, 1 frente). */
export interface SpherePoint {
  x: number;
  y: number;
  r: number;
  near: number;
}

/** Gerador deterministico: a bola sai sempre igual para os mesmos nos. */
export function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Importancia do no na revelacao de labels: centro > entidade forte > nota. */
export function importance(node: GraphNode, maxMentions: number, degree = 0): number {
  if (node.kind === "user") return 1;
  const share = maxMentions > 0 ? Math.min(1, node.mentions / maxMentions) : 0;
  if (node.kind === "note") return Math.min(0.55, 0.1 + 0.08 * Math.max(1, degree));
  return 0.5 + 0.4 * share;
}

/** Raio de mundo da bola: centro domina, entidade segue as mencoes, nota e poeira. */
export function worldRadius(node: GraphNode, maxMentions: number): number {
  if (node.kind === "user") return 0.1;
  const share = maxMentions > 0 ? Math.min(1, node.mentions / maxMentions) : 0;
  if (node.kind === "note") return 0.02;
  return 0.03 + 0.05 * Math.pow(share, 0.7);
}

/**
 * Distribui os nos numa bola de espacamento uniforme.
 *
 * Dois tempos: (1) espiral de Fibonacci em volume - nasce uniforme, sem bolos;
 * (2) relaxacao de esferas suaves a distancia media do empacotamento - apara as
 * arestas da casca. O centro (a bola do dono) e fixo no miolo. Semente = ids
 * ordenados, entao reordenar a lista nunca chuta a bola para outro desenho.
 */
export function layoutSphere(
  nodes: GraphNode[],
  centerId: string,
  options: { iterations?: number; spacing?: number } = {},
): SphereLayout {
  const layout: SphereLayout = new Map();
  if (nodes.length === 0) return layout;
  const iterations = options.iterations ?? 360;
  const ids = nodes.map((node) => node.id).sort();
  const centerIndex = ids.indexOf(centerId);
  const pinned = centerIndex >= 0;
  const n = ids.length;
  const volume = (4 / 3) * Math.PI * SPHERE_R ** 3;
  const d0 = options.spacing ?? Math.min(0.4, Math.max(0.1, Math.cbrt(volume / n)));

  const count = n - (pinned ? 1 : 0);
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  const z = new Float64Array(n);
  const golden = Math.PI * (3 - Math.sqrt(5));
  let slot = 0;
  for (let i = 0; i < n; i++) {
    if (i === centerIndex) continue;
    const zz = 1 - (2 * (slot + 0.5)) / count;
    const rad = Math.sqrt(Math.max(0, 1 - zz * zz));
    const theta = golden * slot;
    const r = SPHERE_R * Math.cbrt((slot + 0.75) / (count + 0.5));
    x[i] = Math.cos(theta) * rad * r;
    y[i] = Math.sin(theta) * rad * r;
    z[i] = zz * r;
    slot += 1;
  }

  for (let it = 0; it < iterations; it++) {
    const dx = new Float64Array(n);
    const dy = new Float64Array(n);
    const dz = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let ax = x[i] - x[j];
        let ay = y[i] - y[j];
        let az = z[i] - z[j];
        let d = Math.sqrt(ax * ax + ay * ay + az * az);
        if (d < 1e-6) {
          // Dois nos no mesmo ponto: um empurrao fixo pelos indices desfaz o
          // empate sem depender de randomness.
          ax = i - j;
          ay = 1;
          az = 0;
          d = Math.sqrt(ax * ax + ay * ay + az * az);
        }
        const f = d < d0 ? ((d0 - d) * 0.5) / d : (-(d - d0) * 0.006) / d;
        dx[i] += ax * f;
        dy[i] += ay * f;
        dz[i] += az * f;
        dx[j] -= ax * f;
        dy[j] -= ay * f;
        dz[j] -= az * f;
      }
    }
    const step = Math.max(0.001, 0.04 * Math.pow(1 - it / iterations, 2));
    for (let i = 0; i < n; i++) {
      if (i === centerIndex) continue;
      const m = Math.sqrt(dx[i] * dx[i] + dy[i] * dy[i] + dz[i] * dz[i]) || 1e-9;
      const scale = Math.min(m, step) / m;
      x[i] += dx[i] * scale;
      y[i] += dy[i] * scale;
      z[i] += dz[i] * scale;
      const r = Math.sqrt(x[i] * x[i] + y[i] * y[i] + z[i] * z[i]);
      if (r > SPHERE_R) {
        const pull = SPHERE_R / r;
        x[i] *= pull;
        y[i] *= pull;
        z[i] *= pull;
      }
    }
  }

  for (let i = 0; i < n; i++) layout.set(ids[i], { x: x[i], y: y[i], z: z[i] });
  return layout;
}

/** Progressao 0..1 do zoom, logaritmica: os primeiros cliques abrem de manso. */
export function zoomProgress(k: number): number {
  return Math.min(1, Math.max(0, Math.log(Math.max(1, k)) / Math.log(K_MAX)));
}

/**
 * Projeta um no da bola na tela. O zoom (k) nao e lente: multiplica o
 * afastamento, e a frente abre mais que o fundo (`spread` depende de `near`), o
 * que da a percepcao de profundidade. `base` e a escala da bola inteira no
 * aberto; `nodeR` e o raio de mundo do no. `offscreen` marca o que saiu da
 * area com folga - a chamada pula a pintura, mas o animado continua.
 */
export function projectSphere(
  pos: Vec3,
  nodeR: number,
  camera: SphereCamera,
  base: number,
  viewport: { w: number; h: number },
): SpherePoint & { offscreen: boolean } {
  const cy = Math.cos(camera.yaw);
  const sy = Math.sin(camera.yaw);
  const x1 = pos.x * cy + pos.z * sy;
  const z1 = -pos.x * sy + pos.z * cy;
  const cp = Math.cos(camera.pitch);
  const sp = Math.sin(camera.pitch);
  const y2 = pos.y * cp - z1 * sp;
  const z2 = pos.y * sp + z1 * cp;
  const near = (z2 + 1) / 2;
  const spread = 1 + (camera.k - 1) * (0.55 + 0.9 * (near - 0.5));
  const scale = base * spread;
  const x = viewport.w / 2 + x1 * scale;
  const y = viewport.h / 2 + y2 * scale;
  const r = Math.max(1.2, nodeR * base * (1 + (camera.k - 1) * 0.13) * (0.75 + 0.5 * near));
  const margin = 60;
  return { x, y, r, near, offscreen: x < -margin || x > viewport.w + margin || y < -margin || y > viewport.h + margin };
}

/** Limiar de revelacao: so a metade frontal recebe label. */
export function labelGate(im: number, zoom: number, kind: GraphNode["kind"]): boolean {
  const t = zoomProgress(zoom);
  if (kind === "user") return t > 0.02;
  return t >= (1 - im) * 1.06;
}
