"use client";
import { useState } from "react";
import { api } from "../lib/api";
import type { Schema } from "./types";
import { Button } from "./ui/button";
export function Builder({
  schema,
  onSQL,
}: {
  schema: Schema;
  onSQL: (sql: string, values: unknown[]) => void;
}) {
  const [table, setTable] = useState("");
  const [columns, setColumns] = useState<string[]>([]);
  const [filter, setFilter] = useState("");
  const [value, setValue] = useState("");
  const [operator, setOperator] = useState("=");
  const [sort, setSort] = useState("");
  const [limit, setLimit] = useState(100);
  const [join, setJoin] = useState("");
  const [left, setLeft] = useState("");
  const [right, setRight] = useState("");
  const [preview, setPreview] = useState<{ sql: string; values: unknown[] }>();
  const [error, setError] = useState("");
  const [ns, name] = table.split(".");
  const cols = schema.columns.filter(
    (c) => c.schema === ns && c.table === name,
  );
  async function generate() {
    try {
      setError("");
      setPreview(
        await api("/builder", "POST", {
          schema: ns,
          table: name,
          columns,
          limit,
          sort: sort || undefined,
          filters: filter ? [{ column: filter, operator, value }] : [],
          join: join ? { table: join, left, right } : undefined,
        }),
      );
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <div className="tool-page">
      <div className="eyebrow">QUERY TOOLS</div>
      <h1>Build a query</h1>
      <p className="muted">
        Compose a parameterized PostgreSQL SELECT from your live schema.
      </p>
      <div className="tool-card">
        <label>
          Source table
          <select
            value={table}
            onChange={(e) => {
              setTable(e.target.value);
              setColumns([]);
              setPreview(undefined);
            }}
          >
            <option value="">Select a table</option>
            {schema.objects
              .filter((t) => ["r", "p", "v", "m"].includes(t.kind))
              .map((t) => (
                <option key={t.schema + "." + t.name}>
                  {t.schema + "." + t.name}
                </option>
              ))}
          </select>
        </label>
        <label>Columns</label>
        <div className="column-picker">
          {cols.map((c) => (
            <label key={c.name}>
              <input
                type="checkbox"
                checked={columns.includes(c.name)}
                onChange={(e) =>
                  setColumns(
                    e.target.checked
                      ? [...columns, c.name]
                      : columns.filter((n) => n !== c.name),
                  )
                }
              />
              {c.name}
            </label>
          ))}
        </div>
        <p className="muted">
          Leave columns empty to select all source columns.
        </p>
        <div className="form-row">
          <label>
            Filter column
            <select value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="">No filter</option>
              {cols.map((c) => (
                <option key={c.name}>{c.name}</option>
              ))}
            </select>
          </label>
          <label>
            Operator
            <select
              value={operator}
              onChange={(e) => setOperator(e.target.value)}
            >
              {["=", "<", ">", "ILIKE"].map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          </label>
          <label>
            Value
            <input value={value} onChange={(e) => setValue(e.target.value)} />
          </label>
        </div>
        <div className="form-row">
          <label>
            Join table
            <select value={join} onChange={(e) => setJoin(e.target.value)}>
              <option value="">No join</option>
              {schema.objects
                .filter(
                  (t) =>
                    t.schema === ns &&
                    t.name !== name &&
                    ["r", "p"].includes(t.kind),
                )
                .map((t) => (
                  <option key={t.name}>{t.name}</option>
                ))}
            </select>
          </label>
          {join && (
            <>
              <label>
                Source column
                <select value={left} onChange={(e) => setLeft(e.target.value)}>
                  <option value="">Select</option>
                  {cols.map((c) => (
                    <option key={c.name}>{c.name}</option>
                  ))}
                </select>
              </label>
              <label>
                Join column
                <select
                  value={right}
                  onChange={(e) => setRight(e.target.value)}
                >
                  <option value="">Select</option>
                  {schema.columns
                    .filter((c) => c.schema === ns && c.table === join)
                    .map((c) => (
                      <option key={c.name}>{c.name}</option>
                    ))}
                </select>
              </label>
            </>
          )}
        </div>
        <div className="form-row">
          <label>
            Sort by
            <select value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="">No sorting</option>
              {cols.map((c) => (
                <option key={c.name}>{c.name}</option>
              ))}
            </select>
          </label>
          <label>
            Row limit
            <input
              type="number"
              min={1}
              max={1000}
              value={limit}
              onChange={(e) => setLimit(Number(e.target.value))}
            />
          </label>
        </div>
        <Button disabled={!table} onClick={() => void generate()}>
          Generate SQL
        </Button>
        {preview && (
          <>
            <pre>{preview.sql}</pre>
            <div className="muted">
              Parameters: {JSON.stringify(preview.values)}
            </div>
            <Button onClick={() => onSQL(preview.sql, preview.values)}>
              Execute query
            </Button>
          </>
        )}
        {error && <p className="error">{error}</p>}
      </div>
    </div>
  );
}
