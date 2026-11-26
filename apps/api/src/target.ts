import pg from "pg";
import Cursor from "pg-cursor";
import { randomUUID } from "node:crypto";
import type { DatabaseConnection } from "@prisma/client";
import { decrypt, resolveTarget, hashToken } from "./security.js";
import {prepareScript} from './sql-script.js';
const pools=new Map<string,{fingerprint:string;pool:pg.Pool}>();
export async function closeTargetPools(){await Promise.all([...pools.values()].map(p=>p.pool.end()));pools.clear();}
export async function targetClient(c: DatabaseConnection) {
  const address = await resolveTarget(c);
  if (!c.ssl && process.env.ALLOW_PLAINTEXT_TARGETS !== "true")
    throw new Error("TLS is required for target databases");
  const fingerprint=hashToken(JSON.stringify([address,c.port,c.database,c.username,c.secret,c.ssl]));
  let entry=pools.get(c.id);
  if(entry?.fingerprint!==fingerprint){
  if(entry)void entry.pool.end();
  if(pools.size>=100&&!pools.has(c.id))throw Object.assign(new Error('Target connection capacity reached'),{statusCode:503});
  const pool = new pg.Pool({
    host: address,
    port: c.port,
    database: c.database,
    user: c.username,
    password: decrypt(c.secret),
    ssl: c.ssl ? { rejectUnauthorized: true, servername: c.host } : false,
    connectionTimeoutMillis: 5000,
    application_name: "QueryForge",
    statement_timeout: 30000,
    query_timeout: 35000,
    max:5,
    idleTimeoutMillis:30000,
    allowExitOnIdle:true,
  });
  pool.on('error',()=>{});
  entry={fingerprint,pool};pools.set(c.id,entry);
  }
  const client=await entry.pool.connect();
  let released=false;
  return {query:client.query.bind(client) as pg.Client['query'],end:async()=>{
   if(released)return;released=true;
   // Untrusted SQL can modify session settings, create temporary objects or acquire locks.
   // Never return a dirty session to the pool; destroy it if reset fails.
   try{await client.query('ROLLBACK');await client.query('DISCARD ALL');client.release();}catch{client.release(true);}
  }};
}
export const running = new Map<
  string,
  { userId: string; connectionId: string; pid: number }
>();
// Each request exclusively leases a connection. Session state is discarded before reuse.
// Scripts are parsed with PostgreSQL's grammar and run atomically. Read-only is enforced by PostgreSQL.
export async function execute(
  c: DatabaseConnection,
  userId: string,
  sql: string,
  values: unknown[],
  readOnly: boolean,
  id: string = randomUUID(),
) {
  const statements=await prepareScript(sql);
  if(statements.length>1&&values.length)throw Object.assign(new Error('Parameters are supported for single statements only'),{statusCode:400});
  if(running.size>=32||[...running.values()].filter(j=>j.userId===userId).length>=4)throw Object.assign(new Error('Too many concurrent queries'),{statusCode:429});
  if(running.has(id))throw Object.assign(new Error('Query identifier is already running'),{statusCode:409});
  const client = await targetClient(c);
  const started = performance.now();
  try {
    const pid = (await client.query("SELECT pg_backend_pid() AS pid")).rows[0]
      .pid as number;
    running.set(id, { userId, connectionId: c.id, pid });
    await client.query("SELECT set_config('application_name',$1,false)",['QueryForge:'+id]);
    await client.query(readOnly ? "BEGIN READ ONLY" : "BEGIN");
    await client.query("SET LOCAL statement_timeout = '30s'");
    await client.query("SET LOCAL idle_in_transaction_session_timeout = '35s'");
    const results=[];
    for(const statement of statements){
    const remaining=30000-Math.round(performance.now()-started);
    if(remaining<=0)throw Object.assign(new Error('Script exceeded its 30 second time limit'),{code:'57014'});
    await client.query("SELECT set_config('statement_timeout',$1,true)",[remaining+'ms']);
    const statementStarted=performance.now();
    const cursor = client.query(new Cursor(statement, values));
    const rows = await new Promise<Record<string, unknown>[]>(
      (resolve, reject) =>
        cursor.read(1001, (err, rows) => (err ? reject(err) : resolve(rows))),
    );
    const result = (
      cursor as unknown as {
        _result: {
          fields: { name: string; dataTypeID: number }[];
          rowCount: number;
          command: string;
        };
      }
    )._result;
    await new Promise<void>((resolve, reject) =>
      cursor.close((err) => (err ? reject(err) : resolve())),
    );
    results.push({
      id,
      rows: rows.slice(0, 1000),
      fields: result.fields.map((f) => ({
        name: f.name,
        dataTypeID: f.dataTypeID,
      })),
      rowCount: result.rowCount ?? rows.length,
      truncated: rows.length > 1000,
      duration: Math.round(performance.now() - statementStarted),
      command: result.command,
    });
    }
    await client.query("COMMIT");
    return {...results.at(-1)!,duration:Math.round(performance.now()-started),statements:results};
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    running.delete(id);
    await client.end();
  }
}
export async function inspect(c: DatabaseConnection) {
  const client = await targetClient(c);
  try {
    const objects = (
      await client.query(
        `SELECT n.nspname AS schema,c.relname AS name,c.relkind AS kind,c.reltuples::bigint::text AS estimate,pg_total_relation_size(c.oid)::text AS bytes,obj_description(c.oid) AS comment FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%' AND c.relkind IN ('r','p','v','m','S') ORDER BY 1,2`,
      )
    ).rows;
    const columns = (
      await client.query(
        `SELECT n.nspname AS schema,c.relname AS table,a.attname AS name,format_type(a.atttypid,a.atttypmod) AS type,a.attnotnull AS required,a.attidentity AS identity,pg_get_expr(d.adbin,d.adrelid) AS default,EXISTS(SELECT 1 FROM pg_index i WHERE i.indrelid=c.oid AND i.indisprimary AND a.attnum=ANY(i.indkey)) AS pk,col_description(c.oid,a.attnum) AS comment FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum WHERE a.attnum>0 AND NOT a.attisdropped AND n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%' ORDER BY a.attnum`,
      )
    ).rows;
    const constraints = (
      await client.query(
        `SELECT n.nspname AS schema,c.relname AS table,con.conname AS name,con.contype AS kind,pg_get_constraintdef(con.oid) AS definition,fn.nspname AS foreign_schema,fc.relname AS foreign_table,ARRAY(SELECT a.attname FROM unnest(con.conkey) WITH ORDINALITY k(num,ord) JOIN pg_attribute a ON a.attrelid=con.conrelid AND a.attnum=k.num ORDER BY k.ord) AS columns,ARRAY(SELECT a.attname FROM unnest(con.confkey) WITH ORDINALITY k(num,ord) JOIN pg_attribute a ON a.attrelid=con.confrelid AND a.attnum=k.num ORDER BY k.ord) AS foreign_columns FROM pg_constraint con JOIN pg_class c ON c.oid=con.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN pg_class fc ON fc.oid=con.confrelid LEFT JOIN pg_namespace fn ON fn.oid=fc.relnamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema')`,
      )
    ).rows;
    const indexes = (
      await client.query(
        `SELECT schemaname AS schema,tablename AS table,indexname AS name,indexdef AS definition FROM pg_indexes WHERE schemaname NOT IN ('pg_catalog','information_schema')`,
      )
    ).rows;
    const functions = (
      await client.query(
        `SELECT n.nspname AS schema,p.proname AS name,pg_get_function_identity_arguments(p.oid) AS arguments FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema')`,
      )
    ).rows;
    const types = (
      await client.query(
        `SELECT n.nspname AS schema,t.typname AS name,t.typtype AS kind FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND t.typtype IN ('e','d')`,
      )
    ).rows;
    return { objects, columns, constraints, indexes, functions, types };
  } finally {
    await client.end();
  }
}
