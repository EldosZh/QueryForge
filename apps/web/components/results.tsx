"use client";
import { useMemo, useState } from "react";
import {
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  getPaginationRowModel,
  flexRender,
  type SortingState,
  type ColumnDef,
} from "@tanstack/react-table";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Copy,
  Columns3,
} from "lucide-react";
import { download } from "../lib/api";
import type { Result } from "./types";
export function Results({
  result,
  onRow,
}: {
  result: Result;
  onRow?: (row: Record<string, unknown>) => void;
}) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [showColumns, setShowColumns] = useState(false);
  const columns = useMemo<ColumnDef<Record<string, unknown>>[]>(
    () =>
      result.fields
        .filter((f) => f.name !== "__qf_version")
        .map((f) => ({
          id: f.name,
          accessorFn: (row) => row[f.name],
          header: f.name,
          size: 180,
          cell: (ctx) => {
            const value = ctx.getValue();
            return value === null ? (
              <span className="null">NULL</span>
            ) : (
              <span>
                {typeof value === "object"
                  ? JSON.stringify(value)
                  : String(value ?? "")}
              </span>
            );
          },
        })),
    [result.fields],
  );
  const table = useReactTable({
    data: result.rows,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    columnResizeMode: "onChange",
    initialState: { pagination: { pageSize: 50 } },
  });
  const exportCSV = () => {
    const escape = (v: unknown) => {
      let s =
        v === null
          ? ""
          : typeof v === "object"
            ? JSON.stringify(v)
            : String(v ?? "");
      if (/^[=+@\-\t\r]/.test(s)) s = "'" + s;
      return '"' + s.replaceAll('"', '""') + '"';
    };
    download(
      "queryforge-results.csv",
      [
        result.fields.map((f) => escape(f.name)).join(","),
        ...result.rows.map((r) =>
          result.fields.map((f) => escape(r[f.name])).join(","),
        ),
      ].join("\r\n"),
      "text/csv",
    );
  };
  return (
    <>
      <div className="result-toolbar">
        <span className="success">● Query complete</span>
        <span>
          {result.rowCount.toLocaleString()} rows · {result.duration} ms
          {result.truncated ? " · capped at 1,000 rows" : ""}
        </span>
        <div className="spacer" />
        <button onClick={() => setShowColumns(!showColumns)}>
          <Columns3 size={14} /> Columns
        </button>
        <button onClick={exportCSV}>
          <Download size={14} /> CSV
        </button>
        <button
          onClick={() =>
            download(
              "queryforge-results.json",
              JSON.stringify(result.rows, null, 2),
            )
          }
        >
          JSON
        </button>
      </div>
      {showColumns && (
        <div className="column-picker">
          {table.getAllLeafColumns().map((c) => (
            <label key={c.id}>
              <input
                type="checkbox"
                checked={c.getIsVisible()}
                onChange={c.getToggleVisibilityHandler()}
              />
              {c.id}
            </label>
          ))}
        </div>
      )}
      <div className="grid-scroll">
        <table
          className="data-grid"
          style={{ width: table.getTotalSize() + 165 }}
        >
          <thead>
            {table.getHeaderGroups().map((g) => (
              <tr key={g.id}>
                <th className="row-number">#</th>
                {g.headers.map((h) => (
                  <th key={h.id} style={{ width: h.getSize() }}>
                    <button onClick={h.column.getToggleSortingHandler()}>
                      {flexRender(h.column.columnDef.header, h.getContext())}{" "}
                      {h.column.getIsSorted() === "asc"
                        ? "↑"
                        : h.column.getIsSorted() === "desc"
                          ? "↓"
                          : ""}
                    </button>
                    <div
                      className="resizer"
                      onMouseDown={h.getResizeHandler()}
                      onTouchStart={h.getResizeHandler()}
                    />
                  </th>
                ))}
                <th style={{ width: 120 }}>Actions</th>
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.map((r, i) => (
              <tr key={r.id} onDoubleClick={() => onRow?.(r.original)}>
                <td className="row-number">
                  {table.getState().pagination.pageIndex * 50 + i + 1}
                </td>
                {r.getVisibleCells().map((c) => (
                  <td
                    key={c.id}
                    title="Double-click a cell to copy"
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      void navigator.clipboard.writeText(
                        typeof c.getValue() === "object"
                          ? JSON.stringify(c.getValue())
                          : String(c.getValue() ?? ""),
                      );
                    }}
                  >
                    {flexRender(c.column.columnDef.cell, c.getContext())}
                  </td>
                ))}
                <td>
                  <button
                    aria-label="Copy row"
                    onClick={() =>
                      void navigator.clipboard.writeText(
                        JSON.stringify(r.original),
                      )
                    }
                  >
                    <Copy size={13} />
                  </button>
                  {onRow && (
                    <button onClick={() => onRow(r.original)}>Edit</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!result.rows.length && (
          <div className="empty-small">
            Statement completed. No rows returned.
          </div>
        )}
      </div>
      <footer className="pagination">
        <span>
          Showing {table.getRowModel().rows.length} of {result.rows.length}{" "}
          loaded rows
        </span>
        <div className="spacer" />
        <button
          disabled={!table.getCanPreviousPage()}
          onClick={() => table.previousPage()}
          aria-label="Previous results page"
        >
          <ChevronLeft size={15} />
        </button>
        <span>
          {table.getState().pagination.pageIndex + 1} /{" "}
          {Math.max(1, table.getPageCount())}
        </span>
        <button
          disabled={!table.getCanNextPage()}
          onClick={() => table.nextPage()}
          aria-label="Next results page"
        >
          <ChevronRight size={15} />
        </button>
      </footer>
    </>
  );
}
