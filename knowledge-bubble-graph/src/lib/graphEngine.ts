/**
 * Canvas force-graph engine: physics (d3-force), camera (d3-zoom), dragging
 * (d3-drag) and all drawing/animation. Framework-free; the React wrapper owns
 * one instance and forwards option changes.
 */
import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type Simulation,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from 'd3-force';
import { select } from 'd3-selection';
import { zoom, zoomIdentity, type ZoomBehavior, type ZoomTransform } from 'd3-zoom';
import { drag } from 'd3-drag';
import type { DotRem, GraphLink, GraphNode } from './buildTree';

export interface SimNode extends GraphNode, SimulationNodeDatum {
  r: number;
  hue: number;
  born: number; // ms timestamp when the pop-in animation starts
  vis: number; // animated highlight visibility 0..1
  degree: number;
  dots: RemDot[];
  /** Outer radius including the ring of Rem dots. */
  halo: number;
  spin: number; // orbit direction/speed multiplier
}

export interface RemDot extends DotRem {
  kind: 'dot';
  owner: SimNode;
  dist: number; // distance from owner centre
  base: number; // starting angle
}

export type Hit = SimNode | RemDot;
export const isDot = (h: Hit | null | undefined): h is RemDot => !!h && (h as RemDot).kind === 'dot';

export interface SimLink extends SimulationLinkDatum<SimNode> {
  type: 'tree' | 'ref';
  weight: number;
  phase: number;
}

export interface EngineOptions {
  showRefs: boolean;
  showDots: boolean;
  orbit: boolean;
  showLabels: boolean;
  search: string;
}

export interface EngineCallbacks {
  onSelect: (item: Hit | null) => void;
  onOpen: (item: Hit) => void;
  onHover: (item: Hit | null) => void;
}

const BG = '#0d1017';
// Branch hues (degrees): spread so neighbouring branches contrast.
const HUES = [205, 275, 160, 25, 330, 55, 240, 115, 0, 185, 300, 85];

const easeOutBack = (t: number) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));
const GOLDEN = 2.39996;
const DOT_R = 1.7; // world-space radius of a Rem dot
const DOT_GAP = 3.4; // spacing of the dot spiral

export class GraphEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private cb: EngineCallbacks;
  private opts: EngineOptions;

  private nodes: SimNode[] = [];
  private links: SimLink[] = [];
  private byId = new Map<string, SimNode>();
  private neighbors = new Map<string, Set<string>>();
  private sim: Simulation<SimNode, SimLink>;
  private zoomer: ZoomBehavior<HTMLCanvasElement, unknown>;
  private transform: ZoomTransform = zoomIdentity;

  private width = 0;
  private height = 0;
  private dpr = 1;
  private raf = 0;
  private hovered: SimNode | null = null;
  private selected: SimNode | null = null;
  private hoveredDot: RemDot | null = null;
  private selectedDot: RemDot | null = null;
  private dotCount = 0;
  // Orbit clock: eases to a stop while a dot is hovered (so it can be clicked)
  // or when Orbit is switched off, instead of jumping.
  private orbitT = 0;
  private orbitSpeed = 1;
  private lastFrame = 0;
  private dragging: SimNode | null = null;
  private searchHits = new Set<string>();
  private lastActivity = 0;
  private resizeObs: ResizeObserver;
  private destroyed = false;

  constructor(canvas: HTMLCanvasElement, cb: EngineCallbacks, opts: EngineOptions) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.cb = cb;
    this.opts = opts;

    this.sim = forceSimulation<SimNode, SimLink>()
      .alphaDecay(0.02)
      .velocityDecay(0.35)
      .on('tick', () => this.poke());

    this.zoomer = zoom<HTMLCanvasElement, unknown>()
      .scaleExtent([0.05, 8])
      .filter((ev: any) => {
        if (ev.type === 'wheel') return true;
        if (ev.button) return false;
        return !this.hitAtEvent(ev); // pressing on a node drags it instead of panning
      })
      .on('zoom', (ev) => {
        this.transform = ev.transform;
        this.poke();
      });

    const sel = select(canvas);
    sel
      .call(
        drag<HTMLCanvasElement, unknown, SimNode | undefined>()
          .container(() => canvas)
          .subject((ev) => this.hitAt(ev.x, ev.y) ?? undefined)
          .on('start', (ev) => {
            const n = ev.subject as SimNode;
            this.dragging = n;
            if (!ev.active) this.sim.alphaTarget(0.25).restart();
            n.fx = n.x;
            n.fy = n.y;
          })
          .on('drag', (ev) => {
            const n = ev.subject as SimNode;
            const [x, y] = this.transform.invert([ev.x, ev.y]);
            n.fx = x;
            n.fy = y;
            this.poke();
          })
          .on('end', (ev) => {
            const n = ev.subject as SimNode;
            if (!ev.active) this.sim.alphaTarget(0);
            if (n.kind !== 'root') {
              n.fx = null;
              n.fy = null;
            }
            this.dragging = null;
          })
      )
      .call(this.zoomer)
      .on('dblclick.zoom', null);

    canvas.addEventListener('mousemove', this.onMove);
    canvas.addEventListener('mouseleave', this.onLeave);
    canvas.addEventListener('click', this.onClick);
    canvas.addEventListener('dblclick', this.onDblClick);

    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(canvas.parentElement ?? canvas);
    this.resize();
    this.loop();
  }

  // ---------------------------------------------------------------- data

  setData(nodes: GraphNode[], links: GraphLink[], dots?: Map<string, DotRem[]>) {
    const now = performance.now();
    const old = this.byId;
    const maxTotal = Math.max(1, ...nodes.filter((n) => n.kind !== 'root').map((n) => n.total));
    const scale = 52 / Math.sqrt(maxTotal);

    // Branch hue: inherited from the top-level ancestor.
    const hueOf = new Map<string, number>();
    let branch = 0;
    const sorted = [...nodes].sort((a, b) => a.depth - b.depth);
    for (const n of sorted) {
      if (n.kind === 'root') hueOf.set(n.id, 45);
      else if (n.depth === 1) hueOf.set(n.id, HUES[branch++ % HUES.length]);
      else hueOf.set(n.id, hueOf.get(n.parentId!) ?? 205);
    }

    this.nodes = [];
    this.byId = new Map();
    let i = 0;
    for (const g of sorted) {
      const prev = old.get(g.id);
      const parent = g.parentId ? this.byId.get(g.parentId) : undefined;
      const angle = i * 2.39996; // golden angle spread
      const n: SimNode = {
        ...g,
        r: g.kind === 'root' ? 14 : 3 + Math.sqrt(g.total) * scale,
        hue: hueOf.get(g.id)!,
        // Pop in wave by depth, slight stagger inside a level.
        born: prev ? prev.born : now + 150 + g.depth * 260 + Math.min(600, (i % 60) * 9),
        vis: prev ? prev.vis : 1,
        degree: 0,
        dots: [],
        halo: 0,
        spin: (i % 2 ? 1 : -1) * (0.7 + ((i * 0.37) % 0.6)),
        x: prev?.x ?? (parent?.x ?? 0) + Math.cos(angle) * 12,
        y: prev?.y ?? (parent?.y ?? 0) + Math.sin(angle) * 12,
        vx: prev?.vx,
        vy: prev?.vy,
      };
      if (g.kind === 'root') {
        n.fx = 0;
        n.fy = 0;
      }
      this.nodes.push(n);
      this.byId.set(n.id, n);
      i++;
    }
    // Rem dots spiral outward from each bubble: shallow Rems on the inside.
    this.dotCount = 0;
    for (const n of this.nodes) {
      const list = dots?.get(n.id) ?? [];
      const inner = n.r + (n.kind === 'folder' ? n.r * 0.14 + 7 : 6);
      n.dots = list.map((d, j) => ({
        ...d,
        kind: 'dot' as const,
        owner: n,
        // Phyllotaxis ring: even density whatever the count.
        dist: Math.sqrt(inner * inner + j * DOT_GAP * DOT_GAP * 1.1),
        base: j * GOLDEN,
      }));
      n.halo = n.dots.length ? n.dots[n.dots.length - 1].dist + DOT_R + 2 : n.r;
      this.dotCount += n.dots.length;
    }
    if (this.selectedDot && !this.byId.has(this.selectedDot.owner.id)) this.selectedDot = null;
    this.setLinks(links);
    this.applyForces(1);
    if (old.size === 0) this.fitView(0);
  }

  private allLinks: GraphLink[] = [];
  private setLinks(links: GraphLink[]) {
    this.allLinks = links;
    this.links = links
      .filter((l) => (l.type === 'tree' || this.opts.showRefs) && this.byId.has(l.source) && this.byId.has(l.target))
      .map((l, i) => ({ ...l, phase: (i * 0.618) % 1 }));
    this.neighbors = new Map();
    for (const n of this.nodes) n.degree = 0;
    for (const l of this.links) {
      const a = l.source as unknown as string;
      const b = l.target as unknown as string;
      if (!this.neighbors.has(a)) this.neighbors.set(a, new Set());
      if (!this.neighbors.has(b)) this.neighbors.set(b, new Set());
      this.neighbors.get(a)!.add(b);
      this.neighbors.get(b)!.add(a);
      this.byId.get(a)!.degree++;
      this.byId.get(b)!.degree++;
    }
  }

  /** Space a bubble takes up: its ring of dots when those are shown. */
  private effR(n: SimNode) {
    return this.opts.showDots ? n.halo : n.r;
  }

  private applyForces(alpha: number) {
    this.sim.nodes(this.nodes);
    this.sim
      .force(
        'link',
        forceLink<SimNode, SimLink>(this.links)
          .id((d) => d.id)
          .distance((l) => {
            const s = l.source as SimNode;
            const t = l.target as SimNode;
            const base = this.effR(s) + this.effR(t);
            return l.type === 'tree' ? base + 26 : base + 110;
          })
          .strength((l) => (l.type === 'tree' ? 0.6 : Math.min(0.25, 0.04 * l.weight)))
      )
      .force(
        'charge',
        forceManyBody<SimNode>()
          .strength((d) => -(25 + this.effR(d) * 7))
          .distanceMax(700)
          .theta(0.9)
      )
      .force('collide', forceCollide<SimNode>((d) => this.effR(d) + 3).iterations(2))
      .force('x', forceX<SimNode>(0).strength(0.025))
      .force('y', forceY<SimNode>(0).strength(0.025))
      .alpha(alpha)
      .restart();
  }

  setOptions(opts: EngineOptions) {
    const refsChanged = opts.showRefs !== this.opts.showRefs;
    const dotsChanged = opts.showDots !== this.opts.showDots;
    this.opts = opts;
    if (refsChanged) this.setLinks(this.allLinks);
    if (!opts.showDots) {
      this.hoveredDot = null;
      if (this.selectedDot) this.select(null, false);
    }
    if (refsChanged || dotsChanged) this.applyForces(0.5);
    const q = opts.search.trim().toLowerCase();
    this.searchHits = new Set(q ? this.nodes.filter((n) => n.name.toLowerCase().includes(q)).map((n) => n.id) : []);
    this.poke();
  }

  /** Best search match (largest), for "press Enter to jump". */
  topSearchHit(): SimNode | null {
    let best: SimNode | null = null;
    for (const id of this.searchHits) {
      const n = this.byId.get(id)!;
      if (!best || n.total > best.total) best = n;
    }
    return best;
  }

  // -------------------------------------------------------------- camera

  fitView(duration = 750) {
    // Estimate extent from node count before the layout has spread out.
    const xs = this.nodes.map((n) => n.x ?? 0);
    const ys = this.nodes.map((n) => n.y ?? 0);
    let span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    if (duration === 0) span = Math.max(span, Math.sqrt(this.nodes.length) * 70);
    const k = Math.min(1.6, Math.max(0.08, (Math.min(this.width, this.height) * 0.85) / Math.max(span, 1)));
    const cx = duration === 0 ? 0 : (Math.max(...xs) + Math.min(...xs)) / 2;
    const cy = duration === 0 ? 0 : (Math.max(...ys) + Math.min(...ys)) / 2;
    const t = zoomIdentity.translate(this.width / 2 - cx * k, this.height / 2 - cy * k).scale(k);
    this.moveCamera(t, duration);
  }

  flyTo(node: SimNode, duration = 900) {
    const k = Math.min(2.5, Math.max(0.8, (Math.min(this.width, this.height) * 0.1) / node.r));
    const t = zoomIdentity
      .translate(this.width / 2 - (node.x ?? 0) * k, this.height / 2 - (node.y ?? 0) * k)
      .scale(k);
    this.moveCamera(t, duration);
  }

  private moveCamera(target: ZoomTransform, duration: number) {
    const sel = select(this.canvas);
    if (duration === 0) {
      sel.call(this.zoomer.transform, target);
      return;
    }
    // Smooth, eased camera move without needing d3-transition.
    const from = this.transform;
    const start = performance.now();
    const step = () => {
      if (this.destroyed) return;
      const t = clamp01((performance.now() - start) / duration);
      const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      const k = from.k * Math.pow(target.k / from.k, e);
      const x = from.x + (target.x - from.x) * e;
      const y = from.y + (target.y - from.y) * e;
      sel.call(this.zoomer.transform, zoomIdentity.translate(x, y).scale(k));
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  select(item: Hit | null, fly = true) {
    if (isDot(item)) {
      this.selectedDot = item;
      this.selected = null;
    } else {
      this.selected = item;
      this.selectedDot = null;
    }
    this.cb.onSelect(item);
    if (item && fly && !isDot(item)) this.flyTo(item);
    this.poke();
  }

  /** Current on-screen position of a dot (world coords). */
  dotPos(d: RemDot): [number, number] {
    const n = d.owner;
    const a = d.base + (this.orbitT * 0.00012 * n.spin * (n.r + 20)) / d.dist;
    return [n.x! + Math.cos(a) * d.dist, n.y! + Math.sin(a) * d.dist];
  }

  reheat() {
    this.sim.alpha(0.8).restart();
  }

  // --------------------------------------------------------------- input

  private hitAt(sx: number, sy: number): SimNode | null {
    const [x, y] = this.transform.invert([sx, sy]);
    const slack = 4 / this.transform.k;
    let best: SimNode | null = null;
    let bestD = Infinity;
    const now = performance.now();
    for (const n of this.nodes) {
      if (now < n.born) continue;
      const d = Math.hypot((n.x ?? 0) - x, (n.y ?? 0) - y);
      if (d <= n.r + slack && d - n.r < bestD) {
        best = n;
        bestD = d - n.r;
      }
    }
    return best;
  }

  private dotAt(sx: number, sy: number): RemDot | null {
    if (!this.opts.showDots) return null;
    const [x, y] = this.transform.invert([sx, sy]);
    const reach = Math.max(DOT_R * 1.5, 6 / this.transform.k);
    const now = performance.now();
    let best: RemDot | null = null;
    let bestD = reach;
    for (const n of this.nodes) {
      if (!n.dots.length || now < n.born + 500) continue;
      const dn = Math.hypot(n.x! - x, n.y! - y);
      if (dn > n.halo + reach || dn < n.r) continue;
      for (const d of n.dots) {
        if (Math.abs(d.dist - dn) > reach) continue;
        const [px, py] = this.dotPos(d);
        const dd = Math.hypot(px - x, py - y);
        if (dd < bestD) {
          best = d;
          bestD = dd;
        }
      }
    }
    return best;
  }

  private eventPoint(ev: MouseEvent | TouchEvent): [number, number] | null {
    const rect = this.canvas.getBoundingClientRect();
    const p = 'touches' in ev ? ev.touches[0] : ev;
    return p ? [p.clientX - rect.left, p.clientY - rect.top] : null;
  }

  private hitAtEvent(ev: MouseEvent | TouchEvent): SimNode | null {
    const rect = this.canvas.getBoundingClientRect();
    const p = 'touches' in ev ? ev.touches[0] : ev;
    if (!p) return null;
    return this.hitAt(p.clientX - rect.left, p.clientY - rect.top);
  }

  private onMove = (ev: MouseEvent) => {
    const n = this.dragging ?? this.hitAtEvent(ev);
    const pt = this.eventPoint(ev);
    const dot = !n && pt ? this.dotAt(pt[0], pt[1]) : null;
    if (n !== this.hovered || dot !== this.hoveredDot) {
      this.hovered = n;
      this.hoveredDot = dot;
      this.cb.onHover(n ?? dot);
      this.canvas.style.cursor = n || dot ? 'pointer' : 'grab';
      this.poke();
    }
  };

  private onLeave = () => {
    if (this.hovered || this.hoveredDot) {
      this.hovered = null;
      this.hoveredDot = null;
      this.cb.onHover(null);
      this.poke();
    }
  };

  private onClick = (ev: MouseEvent) => {
    if (ev.defaultPrevented) return; // d3-drag suppresses clicks after a real drag
    const n = this.hitAtEvent(ev);
    const pt = this.eventPoint(ev);
    const dot = !n && pt ? this.dotAt(pt[0], pt[1]) : null;
    this.select(n ?? dot, !!n);
  };

  private onDblClick = (ev: MouseEvent) => {
    const n = this.hitAtEvent(ev);
    const pt = this.eventPoint(ev);
    const dot = !n && pt ? this.dotAt(pt[0], pt[1]) : null;
    if (n && n.kind !== 'root') this.cb.onOpen(n);
    else if (dot) this.cb.onOpen(dot);
  };

  // --------------------------------------------------------------- render

  private resize() {
    const box = (this.canvas.parentElement ?? this.canvas).getBoundingClientRect();
    this.dpr = window.devicePixelRatio || 1;
    const first = this.width === 0;
    this.width = Math.max(1, box.width);
    this.height = Math.max(1, box.height);
    this.canvas.width = this.width * this.dpr;
    this.canvas.height = this.height * this.dpr;
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    if (first && this.nodes.length) this.fitView(0);
    this.poke();
  }

  private poke() {
    this.lastActivity = performance.now();
  }

  private loop = () => {
    if (this.destroyed) return;
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now();
    const dt = Math.min(100, now - (this.lastFrame || now));
    this.lastFrame = now;
    const target = this.opts.orbit && !this.hoveredDot ? 1 : 0;
    this.orbitSpeed += (target - this.orbitSpeed) * Math.min(1, dt / 120);
    if (Math.abs(target - this.orbitSpeed) < 0.002) this.orbitSpeed = target;
    this.orbitT += dt * this.orbitSpeed;
    // Keep drawing while anything moves; idle otherwise to save battery.
    const animating =
      this.sim.alpha() > this.sim.alphaMin() ||
      now - this.lastActivity < 1200 ||
      this.nodes.some((n) => now < n.born + 700) ||
      !!(this.hovered || this.selected || this.selectedDot || this.searchHits.size) ||
      (this.opts.showDots && this.orbitSpeed > 0 && this.dotCount > 0);
    if (animating) this.draw(now);
  };

  private focusSet(): Set<string> | null {
    const f =
      this.dragging ?? this.hovered ?? this.hoveredDot?.owner ?? this.selected ?? this.selectedDot?.owner ?? null;
    if (f) {
      const s = new Set(this.neighbors.get(f.id) ?? []);
      s.add(f.id);
      return s;
    }
    if (this.searchHits.size) return this.searchHits;
    return null;
  }

  private draw(now: number) {
    const { ctx, transform: t, dpr } = this;
    const k = t.k;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Background with a soft vignette.
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, this.width, this.height);
    const g = ctx.createRadialGradient(
      this.width / 2,
      this.height / 2,
      0,
      this.width / 2,
      this.height / 2,
      Math.max(this.width, this.height) * 0.7
    );
    g.addColorStop(0, 'rgba(60,80,140,0.18)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, this.width, this.height);

    const focus = this.focusSet();
    const focusNode =
      this.dragging ?? this.hovered ?? this.hoveredDot?.owner ?? this.selected ?? this.selectedDot?.owner ?? null;

    // Ease each node's visibility toward its target for smooth fades.
    for (const n of this.nodes) {
      const target = !focus || focus.has(n.id) ? 1 : 0.12;
      n.vis += (target - n.vis) * 0.15;
    }

    const grow = (n: SimNode) => {
      const p = clamp01((now - n.born) / 650);
      return p <= 0 ? 0 : easeOutBack(p);
    };

    ctx.save();
    ctx.translate(t.x, t.y);
    ctx.scale(k, k);

    // ---- links
    ctx.lineCap = 'round';
    for (const l of this.links) {
      const s = l.source as SimNode;
      const d = l.target as SimNode;
      const appear = Math.min(clamp01((now - s.born) / 650), clamp01((now - d.born) / 650));
      if (appear <= 0) continue;
      const lit = focusNode && (s === focusNode || d === focusNode);
      const vis = Math.min(s.vis, d.vis);
      const base = l.type === 'tree' ? 0.28 : 0.16 + Math.min(0.25, l.weight * 0.03);
      ctx.globalAlpha = appear * (lit ? 0.9 : base * vis);
      ctx.strokeStyle = lit
        ? `hsl(${focusNode!.hue},90%,72%)`
        : l.type === 'tree'
        ? `hsl(${d.hue},35%,60%)`
        : 'hsl(45,70%,65%)';
      ctx.lineWidth = (lit ? 2 : l.type === 'tree' ? 1.2 : 0.8 + Math.min(2, l.weight * 0.2)) / Math.sqrt(k);
      if (l.type === 'ref') ctx.setLineDash([4 / k, 4 / k]);
      // Grow the line out from the source during pop-in.
      const ex = s.x! + (d.x! - s.x!) * appear;
      const ey = s.y! + (d.y! - s.y!) * appear;
      ctx.beginPath();
      ctx.moveTo(s.x!, s.y!);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      if (l.type === 'ref') ctx.setLineDash([]);
    }

    // ---- particles flowing along the focused node's links
    if (focusNode) {
      for (const l of this.links) {
        const s = l.source as SimNode;
        const d = l.target as SimNode;
        if (s !== focusNode && d !== focusNode) continue;
        const count = l.type === 'tree' ? 2 : Math.min(5, 1 + Math.ceil(l.weight / 3));
        for (let i = 0; i < count; i++) {
          const p = (now / 1400 + l.phase + i / count) % 1;
          // Flow away from the focused node.
          const [a, b] = s === focusNode ? [s, d] : [d, s];
          const x = a.x! + (b.x! - a.x!) * p;
          const y = a.y! + (b.y! - a.y!) * p;
          ctx.globalAlpha = Math.sin(p * Math.PI) * 0.95;
          ctx.fillStyle = `hsl(${focusNode.hue},100%,80%)`;
          ctx.beginPath();
          ctx.arc(x, y, 2.2 / Math.sqrt(k), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // ---- Rem dots, batched by colour for speed and culled to the viewport
    if (this.opts.showDots && this.dotCount) {
      const [vx0, vy0] = t.invert([0, 0]);
      const [vx1, vy1] = t.invert([this.width, this.height]);
      const px = 1 / k; // one screen pixel in world units
      // Same size as the world until it would look chunky: then cap on screen.
      const size = Math.min(Math.max(DOT_R, 0.6 * px), 3.2 * px);
      const asSquares = DOT_R * k < 1.6; // tiny on screen: squares are much cheaper
      for (const n of this.nodes) {
        if (!n.dots.length) continue;
        if (n.x! + n.halo < vx0 || n.x! - n.halo > vx1 || n.y! + n.halo < vy0 || n.y! - n.halo > vy1) continue;
        const appear = clamp01((now - n.born - 350) / 900);
        if (appear <= 0) continue;
        const shown = Math.ceil(n.dots.length * appear); // dots stream out from the bubble
        ctx.globalAlpha = 0.75 * n.vis * Math.min(1, appear * 2);
        ctx.fillStyle = `hsl(${n.hue},70%,${74 - Math.min(20, n.dots.length / 200)}%)`;
        ctx.beginPath();
        const a0 = this.orbitT * 0.00012 * n.spin * (n.r + 20);
        for (let j = 0; j < shown; j++) {
          const d = n.dots[j];
          const grow = appear < 1 ? Math.min(1, (appear * n.dots.length - j) / 30 + 0.3) : 1;
          const a = d.base + a0 / d.dist;
          const dist = n.r + (d.dist - n.r) * grow;
          const x = n.x! + Math.cos(a) * dist;
          const y = n.y! + Math.sin(a) * dist;
          if (asSquares) ctx.rect(x - size, y - size, size * 2, size * 2);
          else {
            ctx.moveTo(x + size, y);
            ctx.arc(x, y, size, 0, Math.PI * 2);
          }
        }
        ctx.fill();
      }
      // Highlight hovered/selected dot.
      for (const d of [this.hoveredDot, this.selectedDot]) {
        if (!d || !this.byId.has(d.owner.id)) continue;
        const [x, y] = this.dotPos(d);
        ctx.globalAlpha = 1;
        ctx.shadowColor = `hsl(${d.owner.hue},100%,70%)`;
        ctx.shadowBlur = 14;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(x, y, Math.min(Math.max(DOT_R * 1.8, 3 / k), 5.5 / k), 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = `hsla(${d.owner.hue},90%,80%,0.6)`;
        ctx.lineWidth = 1 / k;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(d.owner.x!, d.owner.y!);
        ctx.stroke();
      }
    }

    // ---- nodes (small first so big bubbles sit on top)
    const order = [...this.nodes].sort((a, b) => a.r - b.r);
    for (const n of order) {
      const s = grow(n);
      if (s <= 0) continue;
      const isFocus = n === focusNode;
      const hit = this.searchHits.has(n.id);
      let r = n.r * s;
      if (isFocus) r *= 1 + 0.06 * Math.sin(now / 220) + 0.08; // breathing
      const light = n.kind === 'folder' ? 62 : n.kind === 'root' ? 70 : 55;
      const sat = n.kind === 'root' ? 95 : 70;

      ctx.globalAlpha = n.vis;
      if (isFocus || hit || n.kind === 'root') {
        ctx.shadowColor = `hsl(${n.hue},100%,65%)`;
        ctx.shadowBlur = (isFocus ? 30 : 18) * Math.min(2, Math.sqrt(k));
      }
      const grad = ctx.createRadialGradient(n.x! - r * 0.35, n.y! - r * 0.35, r * 0.1, n.x!, n.y!, r);
      grad.addColorStop(0, `hsl(${n.hue},${sat}%,${light + 18}%)`);
      grad.addColorStop(1, `hsl(${n.hue},${sat}%,${light - 12}%)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(n.x!, n.y!, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;

      // Folders get an outer ring so they read differently from documents.
      if (n.kind === 'folder') {
        ctx.strokeStyle = `hsla(${n.hue},90%,80%,0.85)`;
        ctx.lineWidth = Math.max(1.2 / k, r * 0.08);
        ctx.beginPath();
        ctx.arc(n.x!, n.y!, r + Math.max(2.5 / k, r * 0.12), 0, Math.PI * 2);
        ctx.stroke();
      }
      if (n === this.selected) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2 / k;
        ctx.setLineDash([5 / k, 4 / k]);
        ctx.lineDashOffset = -now / 60 / k;
        ctx.beginPath();
        ctx.arc(n.x!, n.y!, r + 7 / k + r * 0.12, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // ---- labels
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const n of order) {
      const s = grow(n);
      if (s < 0.6) continue;
      const screenR = n.r * k;
      const inFocus = focus?.has(n.id);
      const show = n === focusNode || this.searchHits.has(n.id) || (this.opts.showLabels && (screenR > 9 || (inFocus && focus)));
      if (!show) continue;
      const fade = n === focusNode || inFocus ? 1 : clamp01((screenR - 9) / 10);
      const size = Math.min(16, Math.max(10, 9 + screenR * 0.12));
      ctx.font = `${n === focusNode ? 600 : 500} ${size / k}px Inter, system-ui, -apple-system, sans-serif`;
      const label = n.name.length > 40 ? n.name.slice(0, 38) + '…' : n.name;
      ctx.globalAlpha = fade * n.vis;
      ctx.lineWidth = 3 / k;
      ctx.strokeStyle = BG;
      const y = n.y! + n.r * s + (n.kind === 'folder' ? n.r * 0.2 + 4 / k : 4 / k);
      ctx.strokeText(label, n.x!, y);
      ctx.fillStyle = n === focusNode ? '#ffffff' : 'rgba(225,230,240,0.92)';
      ctx.fillText(label, n.x!, y);
    }

    ctx.restore();
    ctx.globalAlpha = 1;
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    this.sim.stop();
    this.resizeObs.disconnect();
    this.canvas.removeEventListener('mousemove', this.onMove);
    this.canvas.removeEventListener('mouseleave', this.onLeave);
    this.canvas.removeEventListener('click', this.onClick);
    this.canvas.removeEventListener('dblclick', this.onDblClick);
    select(this.canvas).on('.zoom', null).on('.drag', null);
  }
}
