import React, { useEffect, useMemo, useRef, useState } from 'react';
import { GraphEngine, isDot, type Hit } from './graphEngine';
import type { DotRem, GraphLink, GraphNode } from './buildTree';

export interface GraphViewProps {
  nodes: GraphNode[];
  links: GraphLink[];
  dots: Map<string, DotRem[]>;
  totalRems: number;
  onOpen: (id: string) => void;
  onRefresh?: () => void;
}

const MAX_DEFAULT_NODES = 2500;

const fmt = (n: number) => n.toLocaleString();

export function GraphView({ nodes, links, dots, totalRems, onOpen, onRefresh }: GraphViewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<GraphEngine | null>(null);
  const [selected, setSelected] = useState<Hit | null>(null);
  const [hovered, setHovered] = useState<Hit | null>(null);
  const [mouse, setMouse] = useState({ x: 0, y: 0 });
  const [showRefs, setShowRefs] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  // Very large knowledge bases start with dots off to stay smooth; one click turns them on.
  const [showDots, setShowDots] = useState(() => totalRems <= 60000);
  const [orbit, setOrbit] = useState(true);
  const [search, setSearch] = useState('');
  const [panelOpen, setPanelOpen] = useState(true);

  // Default size filter: keep big knowledge bases responsive.
  const sizes = useMemo(() => nodes.filter((n) => n.kind !== 'root').map((n) => n.total).sort((a, b) => b - a), [nodes]);
  const maxSize = sizes[0] ?? 1;
  const [minSize, setMinSize] = useState(() => (sizes.length > MAX_DEFAULT_NODES ? sizes[MAX_DEFAULT_NODES - 1] + 1 : 1));

  // Child totals never exceed their parent's, so filtering by size keeps the tree connected.
  const filtered = useMemo(() => {
    const keep = new Set(nodes.filter((n) => n.kind === 'root' || n.total >= minSize).map((n) => n.id));
    return {
      nodes: nodes.filter((n) => keep.has(n.id)),
      links: links.filter((l) => keep.has(l.source) && keep.has(l.target)),
    };
  }, [nodes, links, minSize]);

  const stats = useMemo(() => {
    let folders = 0;
    let docs = 0;
    for (const n of filtered.nodes) {
      if (n.kind === 'folder') folders++;
      else if (n.kind === 'document') docs++;
    }
    return { folders, docs, refs: filtered.links.filter((l) => l.type === 'ref').length };
  }, [filtered]);

  const childCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of links) if (l.type === 'tree') m.set(l.source, (m.get(l.source) ?? 0) + 1);
    return m;
  }, [links]);

  useEffect(() => {
    const engine = new GraphEngine(
      canvasRef.current!,
      {
        onSelect: setSelected,
        onHover: setHovered,
        onOpen: (n) => onOpen(n.id),
      },
      { showRefs, showLabels, search, showDots, orbit }
    );
    engineRef.current = engine;
    return () => engine.destroy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    engineRef.current?.setData(filtered.nodes, filtered.links, dots);
    engineRef.current?.setOptions({ showRefs, showLabels, search, showDots, orbit });
  }, [filtered, dots]);

  useEffect(() => {
    engineRef.current?.setOptions({ showRefs, showLabels, search, showDots, orbit });
  }, [showRefs, showLabels, search, showDots, orbit]);

  const searchHits = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? filtered.nodes.filter((n) => n.name.toLowerCase().includes(q)).length : 0;
  }, [search, filtered]);

  // Slider runs on a log scale: knowledge bases span 1 to 100k+ Rems.
  const logMax = Math.log(Math.max(2, maxSize));
  const sliderVal = Math.round((Math.log(minSize) / logMax) * 1000);

  return (
    <div className="kg-root" onMouseMove={(e) => {
      const r = e.currentTarget.getBoundingClientRect();
      setMouse({ x: e.clientX - r.left, y: e.clientY - r.top });
    }}>
      <canvas ref={canvasRef} className="kg-canvas" />

      {/* ---- control panel */}
      <div className={`kg-panel ${panelOpen ? '' : 'kg-panel--closed'}`}>
        <div className="kg-panel-head">
          <span className="kg-title">Knowledge Graph</span>
          <button className="kg-icon" onClick={() => setPanelOpen(!panelOpen)} title="Collapse">
            {panelOpen ? '–' : '+'}
          </button>
        </div>
        {panelOpen && (
          <>
            <div className="kg-stats">
              <div><b>{fmt(totalRems)}</b><span>Rems</span></div>
              <div><b>{fmt(stats.folders)}</b><span>Folders</span></div>
              <div><b>{fmt(stats.docs)}</b><span>Docs</span></div>
            </div>
            <input
              className="kg-search"
              placeholder="Search…  (Enter to jump)"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  const hit = engineRef.current?.topSearchHit();
                  if (hit) engineRef.current?.select(hit);
                }
                if (e.key === 'Escape') setSearch('');
              }}
            />
            {search && <div className="kg-hint">{searchHits} match{searchHits === 1 ? '' : 'es'}</div>}
            <label className="kg-toggle">
              <input type="checkbox" checked={showRefs} onChange={(e) => setShowRefs(e.target.checked)} />
              <span className="kg-switch" />
              Reference links <em>({fmt(stats.refs)})</em>
            </label>
            <label className="kg-toggle">
              <input type="checkbox" checked={showLabels} onChange={(e) => setShowLabels(e.target.checked)} />
              <span className="kg-switch" />
              Labels
            </label>
            <label className="kg-toggle">
              <input type="checkbox" checked={showDots} onChange={(e) => setShowDots(e.target.checked)} />
              <span className="kg-switch" />
              Rems as dots
            </label>
            {showDots && (
              <label className="kg-toggle kg-toggle--sub">
                <input type="checkbox" checked={orbit} onChange={(e) => setOrbit(e.target.checked)} />
                <span className="kg-switch" />
                Orbit
              </label>
            )}
            <div className="kg-slider">
              <div className="kg-slider-label">
                Hide bubbles under <b>{fmt(minSize)}</b> Rem{minSize === 1 ? '' : 's'}
              </div>
              <input
                type="range"
                min={0}
                max={1000}
                value={sliderVal}
                onChange={(e) => setMinSize(Math.max(1, Math.round(Math.exp((+e.target.value / 1000) * logMax))))}
              />
            </div>
            <div className="kg-buttons">
              <button onClick={() => engineRef.current?.fitView()}>Fit</button>
              <button onClick={() => engineRef.current?.reheat()}>Shake</button>
              {onRefresh && <button onClick={onRefresh}>Reload</button>}
            </div>
          </>
        )}
      </div>

      {/* ---- legend */}
      <div className="kg-legend">
        <span><i className="kg-dot kg-dot--folder" /> Folder</span>
        <span><i className="kg-dot" /> Document</span>
        {showDots && <span><i className="kg-mini" /> Rem</span>}
        <span><i className="kg-line" /> Contains</span>
        {showRefs && <span><i className="kg-line kg-line--ref" /> References</span>}
        <span className="kg-legend-tip">Size = Rems inside · scroll to zoom · drag to move · double-click to open</span>
      </div>

      {/* ---- hover tooltip */}
      {hovered && hovered !== selected && (
        <div className="kg-tooltip" style={{ left: mouse.x + 14, top: mouse.y + 14 }}>
          {isDot(hovered) ? (
            <>
              <div className="kg-tooltip-name">{hovered.name || <i>Empty Rem</i>}</div>
              <div className="kg-tooltip-meta">
                Rem in {hovered.owner.name}
                {hovered.depth > 1 ? ` · nested ${hovered.depth} deep` : ''}
              </div>
            </>
          ) : (
            <>
              <div className="kg-tooltip-name">{hovered.name}</div>
              <div className="kg-tooltip-meta">
                {hovered.kind === 'root' ? 'Whole knowledge base' : hovered.kind === 'folder' ? 'Folder' : 'Document'} ·{' '}
                {fmt(hovered.total)} Rems
              </div>
            </>
          )}
        </div>
      )}

      {/* ---- selection card */}
      {selected && isDot(selected) && (
        <div className="kg-card" key={selected.id}>
          <div className="kg-card-kind" style={{ color: `hsl(${selected.owner.hue},85%,72%)` }}>Rem</div>
          <div className="kg-card-name kg-card-name--rem">{selected.name || <i>Empty Rem</i>}</div>
          <div className="kg-card-sub">
            In <b>{selected.owner.name}</b>
            {selected.depth > 1 ? `, nested ${selected.depth} levels deep` : ''}
          </div>
          <div className="kg-buttons">
            <button className="kg-primary" onClick={() => onOpen(selected.id)}>Open in RemNote</button>
            <button onClick={() => engineRef.current?.select(selected.owner)}>Go to {selected.owner.kind === 'folder' ? 'folder' : selected.owner.kind === 'root' ? 'center' : 'document'}</button>
            <button onClick={() => engineRef.current?.select(null, false)}>Close</button>
          </div>
        </div>
      )}

      {selected && !isDot(selected) && (
        <div className="kg-card" key={selected.id}>
          <div className="kg-card-kind" style={{ color: `hsl(${selected.hue},85%,72%)` }}>
            {selected.kind === 'root' ? 'Knowledge base' : selected.kind === 'folder' ? 'Folder' : 'Document'}
          </div>
          <div className="kg-card-name">{selected.name}</div>
          <div className="kg-card-grid">
            <div><b>{fmt(selected.total)}</b><span>Rems inside</span></div>
            <div><b>{fmt(selected.own)}</b><span>Directly in it</span></div>
            <div><b>{fmt(childCount.get(selected.id) ?? 0)}</b><span>Sub-folders/docs</span></div>
            <div><b>{totalRems ? ((selected.total / totalRems) * 100).toFixed(1) : 0}%</b><span>of everything</span></div>
          </div>
          <div className="kg-card-bar">
            <div style={{ width: `${Math.max(1, (selected.total / Math.max(1, totalRems)) * 100)}%`, background: `hsl(${selected.hue},80%,60%)` }} />
          </div>
          <div className="kg-buttons">
            {selected.kind !== 'root' && (
              <button className="kg-primary" onClick={() => onOpen(selected.id)}>Open in RemNote</button>
            )}
            <button onClick={() => engineRef.current?.select(null, false)}>Close</button>
          </div>
        </div>
      )}
    </div>
  );
}
