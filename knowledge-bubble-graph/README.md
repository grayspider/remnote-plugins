# Knowledge Bubble Graph

An animated, force-directed map of your RemNote knowledge base.

- Every **folder** (ringed bubble) and **document** (plain bubble) is a node.
- Bubble **size = how many Rems are inside it**, counting everything nested below.
- Solid lines connect each folder or document to the one that contains it. Dashed gold lines connect places whose Rems reference each other.
- Each top-level branch has its own color, which it passes down to everything inside it.

## Use

Run **Open Knowledge Graph** from the command palette (Ctrl/Cmd+K), or press **Ctrl/Cmd+Shift+G**.

- Scroll to zoom and drag the background to pan.
- Drag a bubble to pull the graph around it.
- Hover a bubble to light up its connections.
- Click a bubble to focus it and see its details. Double-click it (or use **Open in RemNote**) to open it.
- Search, then press Enter to fly to the best match.
- Use the **Hide bubbles under N Rems** slider to tidy up large knowledge bases.
