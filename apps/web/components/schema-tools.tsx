"use client";
import { useState } from "react";
import { Button } from "./ui/button";
import type { Schema } from "./types";
const q = (s: string) => '"' + s.replaceAll('"', '""') + '"';
const types = [
  "text",
  "integer",
  "bigint",
  "boolean",
  "uuid",
  "numeric",
  "date",
  "timestamptz",
  "jsonb",
];
export function SchemaTools({
  schema,
  onSQL,
}: {
  schema: Schema;
  onSQL: (sql: string) => void;
}) {
  const [action, setAction] = useState("Add column");
  const [table, setTable] = useState("");
  const [name, setName] = useState("");
  const [newName, setNewName] = useState("");
  const [type, setType] = useState("text");
  const [foreignTable, setForeignTable] = useState("");
  const [foreignColumn, setForeignColumn] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [ns, t] = table.split(".");
  const target = ns && t ? q(ns) + "." + q(t) : "";
  const [fns, ft] = foreignTable.split(".");
  const destructive = [
    "Drop column",
    "Drop index",
    "Modify column type",
  ].includes(action);
  let sql = "";
  if (target && name) {
    switch (action) {
      case "Create table":
        sql = `CREATE TABLE ${q(ns)}.${q(name)} (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY);`;
        break;
      case "Add column":
        sql = `ALTER TABLE ${target} ADD COLUMN ${q(name)} ${type};`;
        break;
      case "Rename column":
        if (newName)
          sql = `ALTER TABLE ${target} RENAME COLUMN ${q(name)} TO ${q(newName)};`;
        break;
      case "Modify column type":
        sql = `ALTER TABLE ${target} ALTER COLUMN ${q(name)} TYPE ${type} USING ${q(name)}::${type};`;
        break;
      case "Drop column":
        sql = `ALTER TABLE ${target} DROP COLUMN ${q(name)};`;
        break;
      case "Create index":
        sql = `CREATE INDEX ON ${target} (${q(name)});`;
        break;
      case "Drop index":
        sql = `DROP INDEX ${q(ns)}.${q(name)};`;
        break;
      case "Create foreign key":
        if (fns && ft && foreignColumn)
          sql = `ALTER TABLE ${target} ADD FOREIGN KEY (${q(name)}) REFERENCES ${q(fns)}.${q(ft)} (${q(foreignColumn)});`;
        break;
    }
  }
  const columns = schema.columns.filter(
    (c) => c.schema === ns && c.table === t,
  );
  const constraints = schema.constraints.filter(
    (c) => c.schema === ns && c.table === t,
  );
  const ddl = target
    ? `CREATE TABLE ${target} (\n${[...columns.map((c) => "  " + q(c.name) + " " + c.type + (c.identity ? " GENERATED " + (c.identity === "a" ? "ALWAYS" : "BY DEFAULT") + " AS IDENTITY" : c.default ? " DEFAULT " + c.default : "") + (c.required ? " NOT NULL" : "")), ...constraints.map((c) => "  CONSTRAINT " + q(c.name) + " " + c.definition)].join(",\n")}\n);`
    : "";
  return (
    <div className="tool-page">
      <div className="eyebrow">DATABASE OBJECTS</div>
      <h1>Schema workbench</h1>
      <p className="muted">
        Review generated SQL before executing with your database privileges.
      </p>
      <div className="tool-card">
        <label>
          Table
          <select value={table} onChange={(e) => setTable(e.target.value)}>
            <option value="">Select a table</option>
            {schema.objects
              .filter((o) => ["r", "p"].includes(o.kind))
              .map((o) => (
                <option key={o.schema + "." + o.name}>
                  {o.schema + "." + o.name}
                </option>
              ))}
          </select>
        </label>
        <label>
          Operation
          <select
            value={action}
            onChange={(e) => {
              setAction(e.target.value);
              setConfirmed(false);
            }}
          >
            {[
              "Create table",
              "Add column",
              "Rename column",
              "Modify column type",
              "Drop column",
              "Create index",
              "Drop index",
              "Create foreign key",
            ].map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </label>
        <div className="form-row">
          <label>
            {action === "Create table"
              ? "New table name"
              : action === "Drop index"
                ? "Index name"
                : "Column name"}
            <input
              list="column-names"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <datalist id="column-names">
              {columns.map((c) => (
                <option key={c.name}>{c.name}</option>
              ))}
            </datalist>
          </label>
          {action === "Rename column" && (
            <label>
              New name
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
            </label>
          )}
          {["Add column", "Modify column type"].includes(action) && (
            <label>
              Type
              <select value={type} onChange={(e) => setType(e.target.value)}>
                {types.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
          )}
        </div>
        {action === "Create foreign key" && (
          <div className="form-row">
            <label>
              Referenced table
              <select
                value={foreignTable}
                onChange={(e) => setForeignTable(e.target.value)}
              >
                <option value="">Select</option>
                {schema.objects.map((o) => (
                  <option key={o.schema + "." + o.name}>
                    {o.schema + "." + o.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Referenced column
              <input
                value={foreignColumn}
                onChange={(e) => setForeignColumn(e.target.value)}
              />
            </label>
          </div>
        )}
        <pre>{sql || "-- Choose a table and operation"}</pre>
        {destructive && (
          <label className="check">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />{" "}
            I confirm this operation may destroy data.
          </label>
        )}
        <Button
          disabled={!sql || (destructive && !confirmed)}
          onClick={() => onSQL(sql)}
        >
          Execute reviewed SQL
        </Button>
        {ddl && (
          <>
            <h3>Table definition</h3>
            <pre>{ddl}</pre>
            <h3>Index definitions</h3>
            {schema.indexes
              .filter((i) => i.schema === ns && i.table === t)
              .map((i) => (
                <pre key={i.name}>{i.definition};</pre>
              ))}
          </>
        )}
      </div>
    </div>
  );
}
