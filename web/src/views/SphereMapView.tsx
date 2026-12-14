/**
 * Mapa em esfera (modo 3D) do mapa de relacoes.
 *
 * A matematica mora em `lib/sphereMap` (pura, testavel); aqui so tem canvas:
 * abrir mostra a bola inteira sem nenhuma label, o zoom expande a distancia
 * entre os nos (a frente mais que o fundo), e as labels vao se revelando por
 * importancia conforme a bola abre. Arrastar gira, dois dedos pinçam, toque
 * escolhe, toque duplo abre a nota / entra no foco - os mesmos gestos de
 * decisao do mapa plano.
 */

import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from "react";

import { kindColor, readColors, type Colors } from "../lib/mapColors";
import {
  K_MAX,
  importance,
  labelGate,
  layoutSphere,
  projectSphere,
  worldRadius,
  type SpherePoint,
} from "../lib/sphereMap";
import type { GraphEdge, GraphNode } from "../types";

export interface SphereMapHandle {
  zoomBy(factor: number): void;
  fit(): void;
}

interface SphereMapViewProps {
  nodes: GraphNode[];
  edges: GraphEdge[];
  centerId: string;
  selectedId: string | null;
  query: string;
  /** Toque simples escolhe; o mapa plano faz o mesmo antes de abrir o detalhe. */
  onSelectNode: (id: string) => void;
  /** Toque duplo: nota abre, entidade entra em foco (igual ao mapa plano). */
  onActivateNode: (node: GraphNode) => void;
}

interface SphereSimNode {
  id: string;
  node: GraphNode;
  pos: { x: number; y: number; z: number };
  rWorld: number;
  im: number;
  labelAlpha: number;
  neighbors: Set<string>;
  point: (SpherePoint & { offscreen: boolean }) | null;
}

const LABEL_FONT_SIZE = 11;
const LABEL_MAX_CHARS = 18;
const LABEL_GAP = 4;
const IDLE_SPIN_RAD_PER_S = 0.0225;
const SPRING = 46;
const SPRING_DAMP_MS = 150;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export const SphereMapView = forwardRef<SphereMapHandle, SphereMapViewProps>(function SphereMapView(
  { nodes, edges, centerId, selectedId, query, onSelectNode, onActivateNode },
  ref,
) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const colorsRef = useRef<Colors>(readColors());
  const selectedRef = useRef<string | null>(selectedId);
  const queryRef = useRef(query);
  const onSelectRef = useRef(onSelectNode);
  const onActivateRef = useRef(onActivateNode);

  const camera = useRef({
    yaw: 0.4,
    pitch: 0.12,
    k: 1,
    kTarget: 1,
    kVel: 0,
    vYaw: 0,
    vPitch: 0,
    dragging: false,
    lastX: 0,
    lastY: 0,
    pinchDist: 0,
    pinchK: 1,
    pointerCount: 0,
    hovered: null as string | null,
    lastFrame: 0,
    aim: null as { fromYaw: number; toYaw: number; fromPitch: number; toPitch: number; start: number } | null,
  });

  // Layout so refaz quando o conjunto de nos muda; girar/zoomer nao toca aqui.
  const sim = useMemo(() => {
    const layout = layoutSphere(nodes, centerId);
    const degree = new Map<string, number>();
    for (const edge of edges) {
      degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1);
      degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
    }
    const maxMentions = nodes.reduce((m, n) => Math.max(m, n.mentions), 0);
    const items: SphereSimNode[] = [];
    const byId = new Map<string, SphereSimNode>();
    for (const node of nodes) {
      const pos = layout.get(node.id);
      if (!pos) continue;
      const item: SphereSimNode = {
        id: node.id,
        node,
        pos,
        rWorld: worldRadius(node, maxMentions),
        im: importance(node, maxMentions, degree.get(node.id) ?? 0),
        labelAlpha: 0,
        neighbors: new Set(),
        point: null,
      };
      items.push(item);
      byId.set(node.id, item);
    }
    const links: Array<[SphereSimNode, SphereSimNode]> = [];
    for (const edge of edges) {
      const a = byId.get(edge.source);
      const b = byId.get(edge.target);
      if (!a || !b) continue;
      links.push([a, b]);
      a.neighbors.add(b.id);
      b.neighbors.add(a.id);
    }
    return { items, byId, links };
  }, [nodes, edges, centerId]);

  selectedRef.current = selectedId;
  queryRef.current = query;
  onSelectRef.current = onSelectNode;
  onActivateRef.current = onActivateNode;

  useImperativeHandle(ref, () => ({
    zoomBy(factor: number) {
      const cam = camera.current;
      cam.kTarget = Math.max(1, Math.min(K_MAX, cam.kTarget * factor));
    },
    fit() {
      const cam = camera.current;
      cam.kTarget = 1;
      cam.aim = null;
    },
  }));

  // Tema pode trocar com a pagina aberta (midia ou atributo data-dy-theme):
  // a canvas le variaveis CSS, entao refresca a paleta e o proximo frame vem
  // com as cores novas.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const refresh = () => {
      colorsRef.current = readColors();
    };
    const media = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
    media?.addEventListener("change", refresh);
    const themeObserver =
      typeof MutationObserver !== "undefined"
        ? new MutationObserver(refresh)
        : null;
    themeObserver?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-dy-theme", "class"],
    });
    return () => {
      media?.removeEventListener("change", refresh);
      themeObserver?.disconnect();
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const size = { w: 0, h: 0, dpr: 1 };
    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      size.w = wrap.clientWidth;
      size.h = wrap.clientHeight;
      size.dpr = dpr;
      canvas.width = Math.max(1, Math.round(size.w * dpr));
      canvas.height = Math.max(1, Math.round(size.h * dpr));
    };
    resize();
    const observer =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    observer?.observe(wrap);

    const pickNode = (px: number, py: number): SphereSimNode | null => {
      let best: SphereSimNode | null = null;
      for (const item of sim.items) {
        const point = item.point;
        if (!point || point.offscreen) continue;
        const d = Math.hypot(point.x - px, point.y - py);
        if (d > Math.max(9, point.r + 4)) continue;
        if (!best || (best.point && point.near > best.point.near)) best = item;
      }
      return best;
    };

    const aimAt = (item: SphereSimNode) => {
      const cam = camera.current;
      const rh = Math.hypot(item.pos.x, item.pos.z);
      const toYaw = Math.atan2(-item.pos.x, item.pos.z);
      let delta = toYaw - cam.yaw;
      while (delta > Math.PI) delta -= 2 * Math.PI;
      while (delta < -Math.PI) delta += 2 * Math.PI;
      cam.aim = {
        fromYaw: cam.yaw,
        toYaw: cam.yaw + delta,
        fromPitch: cam.pitch,
        toPitch: Math.atan2(item.pos.y, Math.max(rh, 1e-6)),
        start: performance.now(),
      };
    };

    const pointers = new Map<number, { x: number; y: number }>();
    let downAt: { x: number; y: number; time: number } | null = null;
    let movedFar = false;
    const cam = camera.current;

    const onPointerDown = (event: PointerEvent) => {
      canvas.setPointerCapture(event.pointerId);
      pointers.set(event.pointerId, { x: event.offsetX, y: event.offsetY });
      cam.pointerCount = pointers.size;
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        cam.pinchDist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
        cam.pinchK = cam.kTarget;
        cam.dragging = false;
        cam.aim = null;
        return;
      }
      cam.dragging = true;
      cam.lastX = event.offsetX;
      cam.lastY = event.offsetY;
      downAt = { x: event.offsetX, y: event.offsetY, time: performance.now() };
      movedFar = false;
    };

    const onPointerMove = (event: PointerEvent) => {
      if (pointers.has(event.pointerId)) {
        pointers.set(event.pointerId, { x: event.offsetX, y: event.offsetY });
      }
      if (pointers.size >= 2 && cam.pinchDist > 0) {
        const [a, b] = [...pointers.values()];
        const dist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
        cam.kTarget = Math.max(1, Math.min(K_MAX, (cam.pinchK * dist) / cam.pinchDist));
        movedFar = true;
        return;
      }
      if (cam.dragging) {
        const dx = event.offsetX - cam.lastX;
        const dy = event.offsetY - cam.lastY;
        cam.vYaw = dx * 0.0052;
        cam.vPitch = dy * 0.0052;
        cam.yaw += cam.vYaw;
        cam.pitch = Math.max(-1.3, Math.min(1.3, cam.pitch + cam.vPitch));
        cam.lastX = event.offsetX;
        cam.lastY = event.offsetY;
        cam.aim = null;
        if (downAt && Math.abs(event.offsetX - downAt.x) + Math.abs(event.offsetY - downAt.y) > 5) {
          movedFar = true;
        }
        return;
      }
      const hit = pickNode(event.offsetX, event.offsetY);
      cam.hovered = hit?.id ?? null;
      canvas.style.cursor = hit ? "pointer" : "grab";
    };

    const onPointerUp = (event: PointerEvent) => {
      pointers.delete(event.pointerId);
      if (pointers.size < 2) cam.pinchDist = 0;
      cam.pointerCount = pointers.size;
      if (pointers.size === 0) cam.dragging = false;
      if (!movedFar && downAt && pointers.size === 0) {
        const hit = pickNode(downAt.x, downAt.y);
        if (hit) {
          onSelectRef.current(hit.id);
          aimAt(hit);
        }
      }
      downAt = null;
    };

    const onPointerCancel = (event: PointerEvent) => {
      pointers.delete(event.pointerId);
      cam.pinchDist = 0;
      cam.dragging = false;
      cam.pointerCount = pointers.size;
      downAt = null;
    };

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      cam.kTarget = Math.max(1, Math.min(K_MAX, cam.kTarget * Math.exp(-event.deltaY * 0.0022)));
      cam.aim = null;
    };

    const onDoubleClick = (event: MouseEvent) => {
      const hit = pickNode(event.offsetX, event.offsetY);
      if (hit) onActivateRef.current(hit.node);
      else cam.kTarget = 1;
    };

    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerCancel);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("dblclick", onDoubleClick);

    const overlaps = (box: { x1: number; y1: number; x2: number; y2: number }, list: typeof boxes) => {
      for (const other of list) {
        if (box.x1 < other.x2 && box.x2 > other.x1 && box.y1 < other.y2 && box.y2 > other.y1) return true;
      }
      return false;
    };
    let boxes: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];

    const draw = (now: number) => {
      const { w, h, dpr } = size;
      if (w <= 0 || h <= 0) {
        rafRef.current = window.requestAnimationFrame(draw);
        return;
      }
      const dt = Math.min(48, now - cam.lastFrame || 16);
      cam.lastFrame = now;
      const reduce = prefersReducedMotion();

      if (!cam.dragging && !reduce) {
        const decay = Math.exp(-dt / 90);
        cam.yaw += cam.vYaw * decay;
        cam.pitch = Math.max(-1.3, Math.min(1.3, cam.pitch + cam.vPitch * decay));
        cam.vYaw *= decay;
        cam.vPitch *= decay;
        cam.yaw += (IDLE_SPIN_RAD_PER_S * dt) / 1000;
      }
      if (cam.aim) {
        const t = Math.min(1, (now - cam.aim.start) / 560);
        const eased = 1 - Math.pow(1 - t, 3);
        cam.yaw = cam.aim.fromYaw + (cam.aim.toYaw - cam.aim.fromYaw) * eased;
        cam.pitch = cam.aim.fromPitch + (cam.aim.toPitch - cam.aim.fromPitch) * eased;
        if (t >= 1) cam.aim = null;
      }

      // Mola do zoom: a bola abre ao entrar, fecha ao sair, com um respiro.
      const acc = (cam.kTarget - cam.k) * (reduce ? 900 : SPRING);
      cam.kVel += (acc * dt) / 1000;
      cam.kVel *= Math.exp(-dt / SPRING_DAMP_MS);
      cam.k += (cam.kVel * dt) / 1000;
      if (cam.k < 0.94) {
        cam.k = 0.94;
        cam.kVel *= -0.4;
      }
      if (cam.k > K_MAX * 1.06) {
        cam.k = K_MAX * 1.06;
        cam.kVel *= -0.4;
      }
      if (Math.abs(cam.kTarget - cam.k) < 0.001 && Math.abs(cam.kVel) < 0.004) {
        cam.k = cam.kTarget;
        cam.kVel = 0;
      }

      const colors = colorsRef.current;
      const base = Math.min(w, h) / 2.35;
      const view = { yaw: cam.yaw, pitch: cam.pitch, k: cam.k };
      const q = queryRef.current.trim().toLowerCase();
      const focusId = cam.hovered ?? selectedRef.current;
      const focus = focusId ? sim.byId.get(focusId) ?? null : null;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = colors.paper;
      ctx.fillRect(0, 0, w, h);

      for (const item of sim.items) {
        item.point = projectSphere(item.pos, item.rWorld, view, base, { w, h });
      }

      ctx.lineWidth = 1;
      for (const [a, b] of sim.links) {
        if (!a.point || !b.point) continue;
        const on = focus !== null && (a === focus || b === focus);
        const near = (a.point.near + b.point.near) / 2;
        ctx.strokeStyle = on ? colors.accent : colors.line;
        ctx.globalAlpha = on ? 0.55 : 0.04 + 0.1 * near;
        ctx.beginPath();
        ctx.moveTo(a.point.x, a.point.y);
        ctx.lineTo(b.point.x, b.point.y);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      const painted = sim.items
        .slice()
        .sort((a, b) => (a.point?.near ?? -2) - (b.point?.near ?? -2));
      for (const item of painted) {
        const point = item.point;
        if (!point || point.offscreen) continue;
        const depthAlpha = item.node.kind === "note" ? 0.25 + 0.75 * point.near : 0.35 + 0.65 * point.near;
        const color = item.node.kind === "user" ? colors.accent : kindColor(item.node.kind, colors);
        ctx.globalAlpha = depthAlpha * 0.1;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(point.x, point.y, point.r * 2.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = depthAlpha;
        ctx.beginPath();
        ctx.arc(point.x, point.y, point.r, 0, Math.PI * 2);
        ctx.fill();
        const matched = q !== "" && item.node.label.toLowerCase().includes(q);
        if (item === focus || matched) {
          ctx.globalAlpha = 0.9;
          ctx.strokeStyle = colors.accent;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(point.x, point.y, point.r + 3.5, 0, Math.PI * 2);
          ctx.stroke();
          ctx.lineWidth = 1;
        }
      }

      ctx.font = `${LABEL_FONT_SIZE}px ${colors.font}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      boxes = [];
      const ordered = sim.items.slice().sort((a, b) => b.im - a.im);
      for (const item of ordered) {
        const point = item.point;
        const forced = item === focus || (focus !== null && focus.neighbors.has(item.id));
        const matched = q !== "" && item.node.label.toLowerCase().includes(q);
        const gate = labelGate(item.im, cam.k, item.node.kind);
        const target = forced || matched || (gate && point !== null && point.near > 0.5) ? 1 : 0;
        item.labelAlpha += (target - item.labelAlpha) * 0.18;
        if (item.labelAlpha < 0.02 || !point) continue;
        if (point.offscreen) {
          item.labelAlpha *= 0.6;
          continue;
        }
        let label = item.node.label.trim();
        if (!label) continue;
        if (label.length > LABEL_MAX_CHARS) label = `${label.slice(0, LABEL_MAX_CHARS - 1)}…`;
        const width = ctx.measureText(label).width + 6;
        const box = {
          x1: point.x - width / 2,
          y1: point.y + point.r + LABEL_GAP,
          x2: point.x + width / 2,
          y2: point.y + point.r + LABEL_GAP + 14,
        };
        if (!forced && !matched && overlaps(box, boxes)) {
          item.labelAlpha *= 0.85;
          continue;
        }
        boxes.push(box);
        ctx.globalAlpha = item.labelAlpha * (0.45 + 0.55 * point.near) * (forced || matched ? 1 : 0.95);
        ctx.lineWidth = 3;
        ctx.strokeStyle = colors.paper;
        ctx.fillStyle = item.node.kind === "note" ? colors.muted : colors.ink;
        ctx.strokeText(label, point.x, box.y1);
        ctx.fillText(label, point.x, box.y1);
      }
      ctx.globalAlpha = 1;

      rafRef.current = window.requestAnimationFrame(draw);
    };

    rafRef.current = window.requestAnimationFrame(draw);

    return () => {
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
      observer?.disconnect();
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerCancel);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("dblclick", onDoubleClick);
    };
  }, [sim]);

  return (
    <div className="sphere-map" ref={wrapRef}>
      <canvas className="sphere-map-canvas" ref={canvasRef} aria-label="Mapa de relacoes em esfera" />
    </div>
  );
});
