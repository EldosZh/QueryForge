export function quoteIdentifier(value: string): string {
  if (!value || value.includes("\0") || Buffer.byteLength(value) > 63)
    throw new Error("Invalid PostgreSQL identifier");
  return '"' + value.replaceAll('"', '""') + '"';
}
export type SelectInput = {
  schema: string;
  table: string;
  columns: string[];
  filters?: {
    column: string;
    operator: "=" | "<" | ">" | "ILIKE";
    value: string;
  }[];
  sort?: string;
  limit: number;
  join?: { table: string; left: string; right: string };
};
export function buildSelect(input: SelectInput) {
  const q = quoteIdentifier;
  const values: unknown[] = [];
  const table = q(input.schema) + "." + q(input.table);
  let sql =
    "SELECT " +
    (input.columns.length
      ? input.columns.map((c) => q(input.table) + "." + q(c)).join(", ")
      : q(input.table) + ".*") +
    " FROM " +
    table;
  if (input.join)
    sql +=
      " JOIN " +
      q(input.schema) +
      "." +
      q(input.join.table) +
      " ON " +
      q(input.table) +
      "." +
      q(input.join.left) +
      " = " +
      q(input.join.table) +
      "." +
      q(input.join.right);
  if (input.filters?.length)
    sql +=
      " WHERE " +
      input.filters
        .map((f) => {
          if (!["=", "<", ">", "ILIKE"].includes(f.operator))
            throw new Error("Invalid operator");
          values.push(f.value);
          return (
            q(input.table) +
            "." +
            q(f.column) +
            " " +
            f.operator +
            " $" +
            values.length
          );
        })
        .join(" AND ");
  if (input.sort) sql += " ORDER BY " + q(input.table) + "." + q(input.sort);
  if (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > 1000)
    throw new Error("Limit must be 1–1000");
  return { sql: sql + " LIMIT " + input.limit, values };
}
