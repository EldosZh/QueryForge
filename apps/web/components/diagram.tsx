"use client";
import { useMemo, useRef, useState } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  Handle,
  Position,
  applyNodeChanges,
  type NodeProps,
  type Node,
  type NodeChange,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { toPng, toSvg } from "html-to-image";
import { KeyRound } from "lucide-react";
import type { Schema, Column } from "./types";
type TableNode = Node<{ label: string; columns: Column[] }>;
function Entity({ data }: NodeProps<TableNode>) {
  return (
    <div className="entity">
      <Handle type="target" position={Position.Left} />
      <strong>{data.label}</strong>
      {data.columns.map((c) => (
        <div key={c.name}>
          <span>
            {c.pk && <KeyRound size={11} />} {c.name}
          </span>
          <small>{c.type}</small>
        </div>
      ))}
      <Handle type="source" position={Position.Right} />
    </div>
  );
}
const nodeTypes = { entity: Entity };
export function Diagram({ schema }: { schema: Schema }) {
  const ref = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState("");
  const [positions, setPositions] = useState<
    Record<string, { x: number; y: number }>
  >({});
  const [selected, setSelected] = useState<string>();
  const nodes = useMemo<TableNode[]>(
    () =>
      schema.objects
        .filter((t) => ["r", "p"].includes(t.kind))
        .filter((t) => (t.schema + "." + t.name).includes(search))
        .map((t, i) => ({
          id: t.schema + "." + t.name,
          type: "entity",
          position: positions[t.schema + "." + t.name] || {
            x: (i % 3) * 340,
            y: Math.floor(i / 3) * 360,
          },
          data: {
            label: t.schema + "." + t.name,
            columns: schema.columns.filter(
              (c) => c.schema === t.schema && c.table === t.name,
            ),
          },
        })),
    [schema, search, positions],
  );
  const ids = new Set(nodes.map((n) => n.id));
  const edges = schema.constraints
    .filter((c) => c.kind === "f")
    .map((c) => ({
      id: c.schema + "." + c.name,
      source: c.schema + "." + c.table,
      target: c.foreign_schema + "." + c.foreign_table,
      label: c.columns.join(", "),
      animated:
        selected === c.schema + "." + c.table ||
        selected === c.foreign_schema + "." + c.foreign_table,
    }))
    .filter((e) => ids.has(e.source) && ids.has(e.target));
  const changes = (items: NodeChange<TableNode>[]) => {
    const next = applyNodeChanges(items, nodes);
    setPositions(Object.fromEntries(next.map((n) => [n.id, n.position])));
  };
  async function exportImage(svg: boolean) {
    if (!ref.current) return;
    const url = await (svg ? toSvg : toPng)(ref.current, {
      backgroundColor: "#101319",
      filter: (n) =>
        !(
          n instanceof HTMLElement &&
          n.classList.contains("react-flow__controls")
        ),
    });
    const a = document.createElement("a");
    a.href = url;
    a.download = "queryforge-diagram." + (svg ? "svg" : "png");
    a.click();
  }
  return (
    <div className="diagram-wrap">
      <div className="section-toolbar">
        <input
          aria-label="Search diagram tables"
          placeholder="Find a table…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <span>
          {nodes.length} tables · {edges.length} relationships
        </span>
        <div className="spacer" />
        <button onClick={() => void exportImage(false)}>Export PNG</button>
        <button onClick={() => void exportImage(true)}>Export SVG</button>
      </div>
      <div ref={ref} className="diagram">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={changes}
          onNodeClick={(_, n) => setSelected(n.id)}
          fitView
        >
          <Background gap={24} color="#343943" />
          <Controls />
          <MiniMap pannable zoomable />
        </ReactFlow>
      </div>
    </div>
  );
}
