export type Connection = {
  id: string;
  name: string;
  host: string;
  port: number;
  database: string;
  username: string;
  ssl: boolean;
  readOnly: boolean;
  ownerId: string;
};
export type Column = {
  schema: string;
  table: string;
  name: string;
  type: string;
  required: boolean;
  pk: boolean;
  default: string | null;
  identity: string;
  comment: string | null;
};
export type DBObject = {
  schema: string;
  name: string;
  kind: string;
  estimate: string;
  bytes: string;
  comment: string | null;
};
export type Constraint = {
  schema: string;
  table: string;
  name: string;
  kind: string;
  definition: string;
  foreign_schema: string;
  foreign_table: string;
  columns: string[];
  foreign_columns: string[];
};
export type Schema = {
  objects: DBObject[];
  columns: Column[];
  constraints: Constraint[];
  indexes: {
    schema: string;
    table: string;
    name: string;
    definition: string;
  }[];
  functions: { schema: string; name: string; arguments: string }[];
  types: { schema: string; name: string; kind: string }[];
};
export type Result = {
  id: string;
  rows: Record<string, unknown>[];
  fields: { name: string; dataTypeID: number }[];
  rowCount: number;
  truncated: boolean;
  duration: number;
  command: string;
};
export type Saved = {
  id: string;
  name: string;
  sql: string;
  connectionId: string | null;
  favorite: boolean;
  folder: { name: string } | null;
};
export type History = {
  id: string;
  sql: string;
  status: string;
  duration: number;
  rowCount: number;
  createdAt: string;
  error: string | null;
};
