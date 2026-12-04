/**
 * Pure tree-building logic: turns a flat list of Rems into a hierarchy of
 * folders/documents, where every node knows how many Rems live inside it.
 * Kept free of SDK calls so it can be tested with fake data.
 */

export type RemKind = 'folder' | 'document' | 'rem';

export interface FlatRem {
  id: string;
  parent: string | null;
  name: string;
  kind: RemKind;
  /** System/powerup Rems (and everything under them) are left out. */
  hidden?: boolean;
  /** Ids of Rems this Rem references in its text. */
  refs?: string[];
}

export interface MapNode {
  id: string;
  name: string;
  kind: RemKind | 'root' | 'own';
  /** For leaves: number of Rems this leaf stands for. Internal nodes sum their leaves. */
  value?: number;
  /** Total Rems inside this node (itself included), filled in by buildTree. */
  total: number;
  /** Rems directly inside (not inside a sub-folder/document), itself included. */
  own: number;
  children?: MapNode[];
}

export function buildTree(rems: FlatRem[], rootName = 'Knowledge Base'): MapNode {
  const byId = new Map<string, FlatRem>();
  for (const r of rems) byId.set(r.id, r);

  // Hidden if the rem or any ancestor is hidden. Memoised, iterative walk.
  const hiddenMemo = new Map<string, boolean>();
  const isHidden = (id: string): boolean => {
    const path: string[] = [];
    let cur: string | null = id;
    let result = false;
    while (cur) {
      const known = hiddenMemo.get(cur);
      if (known !== undefined) {
        result = known;
        break;
      }
      const r = byId.get(cur);
      if (!r) break; // parent we can't see: treat as top level
      path.push(cur);
      if (r.hidden) {
        result = true;
        break;
      }
      cur = r.parent;
    }
    for (const p of path) hiddenMemo.set(p, result);
    return result;
  };

  // Nearest structural (folder/document) ancestor, excluding the rem itself.
  const ownerMemo = new Map<string, string | null>();
  const ownerOf = (id: string): string | null => {
    const path: string[] = [];
    let cur = byId.get(id)?.parent ?? null;
    let result: string | null = null;
    const seen = new Set<string>();
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      const r = byId.get(cur);
      if (!r) break;
      if (r.kind !== 'rem') {
        result = cur;
        break;
      }
      const known = ownerMemo.get(cur);
      if (known !== undefined) {
        result = known;
        break;
      }
      path.push(cur);
      cur = r.parent;
    }
    for (const p of path) ownerMemo.set(p, result);
    ownerMemo.set(id, result);
    return result;
  };

  const ROOT = '__root__';
  const nodes = new Map<string, MapNode>();
  nodes.set(ROOT, { id: ROOT, name: rootName, kind: 'root', total: 0, own: 0 });
  const structChildren = new Map<string, string[]>();

  for (const r of rems) {
    if (r.kind === 'rem' || isHidden(r.id)) continue;
    nodes.set(r.id, { id: r.id, name: r.name || 'Untitled', kind: r.kind, total: 0, own: 1 });
  }
  for (const r of rems) {
    if (isHidden(r.id)) continue;
    const owner = ownerOf(r.id) ?? ROOT;
    if (r.kind === 'rem') {
      nodes.get(owner)!.own += 1;
    } else {
      if (!structChildren.has(owner)) structChildren.set(owner, []);
      structChildren.get(owner)!.push(r.id);
    }
  }

  // Assemble (iteratively, to survive very deep trees).
  const finish = (id: string): MapNode => {
    const order: string[] = [];
    const stack = [id];
    while (stack.length) {
      const cur = stack.pop()!;
      order.push(cur);
      for (const c of structChildren.get(cur) ?? []) stack.push(c);
    }
    for (let i = order.length - 1; i >= 0; i--) {
      const node = nodes.get(order[i])!;
      const kids = (structChildren.get(order[i]) ?? []).map((c) => nodes.get(c)!);
      node.total = node.own + kids.reduce((s, k) => s + k.total, 0);
      if (kids.length === 0) {
        node.value = node.own;
      } else {
        kids.sort((a, b) => b.total - a.total);
        node.children = kids;
        if (node.own > 0) {
          node.children.push({
            id: `${node.id}__own`,
            name: node.kind === 'root' ? 'Rems not in any folder or document' : `Rems directly in “${node.name}”`,
            kind: 'own',
            value: node.own,
            total: node.own,
            own: node.own,
          });
        }
      }
    }
    return nodes.get(id)!;
  };

  return finish(ROOT);
}

export interface GraphNode {
  id: string;
  name: string;
  kind: 'root' | 'folder' | 'document';
  total: number;
  own: number;
  depth: number;
  parentId: string | null;
}

export interface GraphLink {
  source: string;
  target: string;
  type: 'tree' | 'ref';
  /** For ref links: how many references go between the two nodes. */
  weight: number;
}

/**
 * Flattens the tree into graph nodes + links. Tree links join every
 * folder/document to its parent; ref links join folders/documents whose Rems
 * reference each other.
 */
export interface DotRem {
  id: string;
  name: string;
  /** How many levels below its folder/document (1 = directly inside). */
  depth: number;
}

export function buildGraph(
  rems: FlatRem[],
  tree: MapNode
): { nodes: GraphNode[]; links: GraphLink[]; dots: Map<string, DotRem[]> } {
  const nodes: GraphNode[] = [];
  const links: GraphLink[] = [];
  const stack: [MapNode, number, string | null][] = [[tree, 0, null]];
  while (stack.length) {
    const [n, depth, parentId] = stack.pop()!;
    if (n.kind === 'own' || n.kind === 'rem') continue;
    nodes.push({ id: n.id, name: n.name, kind: n.kind, total: n.total, own: n.own, depth, parentId });
    if (parentId) links.push({ source: parentId, target: n.id, type: 'tree', weight: 1 });
    for (const c of n.children ?? []) stack.push([c, depth + 1, n.id]);
  }

  // Which graph node each Rem belongs to (itself if structural, else nearest owner).
  const inGraph = new Set(nodes.map((n) => n.id));
  const byId = new Map(rems.map((r) => [r.id, r]));
  // Memo: id -> [home graph node, depth below it].
  const homeMemo = new Map<string, [string | null, number]>();
  const homeAndDepth = (id: string): [string | null, number] => {
    const path: string[] = [];
    let cur: string | null = id;
    let result: [string | null, number] = [null, 0];
    while (cur) {
      const known = homeMemo.get(cur);
      if (known) {
        result = known;
        break;
      }
      if (inGraph.has(cur)) {
        result = [cur, 0];
        break;
      }
      path.push(cur);
      const r = byId.get(cur);
      if (!r || path.length > 10000) break;
      cur = r.parent;
    }
    // path[i] sits (path.length - i) levels above the found point.
    for (let i = path.length - 1, d = result[1] + 1; i >= 0; i--, d++) {
      homeMemo.set(path[i], [result[0], result[0] ? d : 0]);
    }
    return homeMemo.get(id) ?? result;
  };
  const homeOf = (id: string) => homeAndDepth(id)[0];

  const dots = new Map<string, DotRem[]>();
  for (const r of rems) {
    if (r.kind !== 'rem' || r.hidden) continue;
    const [home, depth] = homeAndDepth(r.id);
    if (!home) continue;
    if (!dots.has(home)) dots.set(home, []);
    dots.get(home)!.push({ id: r.id, name: r.name, depth });
  }
  for (const list of dots.values()) list.sort((a, b) => a.depth - b.depth);

  const refCount = new Map<string, number>();
  for (const r of rems) {
    if (!r.refs?.length) continue;
    const a = homeOf(r.id);
    if (!a) continue;
    for (const t of r.refs) {
      const b = homeOf(t);
      if (!b || a === b) continue;
      const key = a < b ? `${a}|${b}` : `${b}|${a}`;
      refCount.set(key, (refCount.get(key) ?? 0) + 1);
    }
  }
  for (const [key, weight] of refCount) {
    const [source, target] = key.split('|');
    links.push({ source, target, type: 'ref', weight });
  }
  return { nodes, links, dots };
}

/** All Rem ids referenced in a rich text value. */
export function richTextRefs(text: unknown, out: string[] = []): string[] {
  if (!Array.isArray(text)) return out;
  for (const el of text) {
    if (el && typeof el === 'object') {
      const e = el as Record<string, unknown>;
      if ((e.i === 'q' || e.i === 'p') && typeof e._id === 'string') out.push(e._id);
    }
  }
  return out;
}

/** Plain-text name from RemNote rich text, resolving references via `lookup`. */
export function richTextToName(
  text: unknown,
  lookup: (id: string) => unknown,
  depth = 0
): string {
  if (!Array.isArray(text)) return '';
  let out = '';
  for (const el of text) {
    if (typeof el === 'string') out += el;
    else if (el && typeof el === 'object') {
      const e = el as Record<string, unknown>;
      if (typeof e.text === 'string') out += e.text;
      else if (e.i === 'q' && typeof e._id === 'string' && depth < 2) {
        out += richTextToName(lookup(e._id), lookup, depth + 1);
      }
    }
    if (out.length > 120) break;
  }
  return out.trim();
}
