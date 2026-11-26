"use client";
import { useEffect, useRef, useState, useCallback } from "react";
import dynamic from "next/dynamic";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { loader, type OnMount } from "@monaco-editor/react";
import type { editor as MonacoEditor, IPosition } from "monaco-editor";
import {
  Database,
  Play,
  Square,
  Plus,
  Search,
  ChevronDown,
  ChevronRight,
  Table2,
  Code2,
  GitBranch,
  History,
  Bookmark,
  Settings,
  LayoutDashboard,
  Activity,
  RefreshCw,
  Save,
  Braces,
  Sun,
  Moon,
  LogOut,
  X,
  KeyRound,
  PanelRightClose,
  Terminal,
  ShieldCheck,
  Check,
  Trash2,
  Star,
  Plug,
  Unplug,
  Folder,
  Command,
} from "lucide-react";
import { format } from "sql-formatter";
import { motion } from "framer-motion";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { api, setCsrf } from "../lib/api";
import { useWorkspace } from "../lib/store";
import { Button } from "../components/ui/button";
import { Results } from "../components/results";
import { ConnectionDialog } from "../components/connection-dialog";
import { Builder } from "../components/builder";
import { SchemaTools } from "../components/schema-tools";
import type {
  Connection,
  Schema,
  Result,
  Saved,
  History as HistoryItem,
  DBObject,
} from "../components/types";
const Editor = dynamic(() => import("@monaco-editor/react"), {
  ssr: false,
  loading: () => <div className="empty-small">Loading SQL editor…</div>,
});
const Diagram = dynamic(
  () => import("../components/diagram").then((m) => m.Diagram),
  { ssr: false },
);
loader.config({ paths: { vs: "/monaco/vs" } });
const client = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});
type Me = {
  user: { id: string; email: string; role: string };
  csrf: string;
  preference: { theme: string; recordSql: boolean } | null;
};
type View =
  | "editor"
  | "dashboard"
  | "diagram"
  | "builder"
  | "schema"
  | "analytics"
  | "saved"
  | "history"
  | "settings";
const quote = (s: string) => '"' + s.replaceAll('"', '""') + '"';
const bytes = (v: string | number) => {
  const n = Number(v);
  return n > 1048576
    ? (n / 1048576).toFixed(1) + " MB"
    : (n / 1024).toFixed(1) + " KB";
};
export default function Page() {
  return (
    <QueryClientProvider client={client}>
      <Session />
    </QueryClientProvider>
  );
}
function Session() {
  const me = useQuery({
    queryKey: ["me"],
    queryFn: async () => {
      const data = await api<Me>("/auth/me");
      setCsrf(data.csrf);
      return data;
    },
  });
  if (me.isPending)
    return (
      <div className="boot">
        <Database size={34} />
        <p>Opening QueryForge…</p>
      </div>
    );
  if (me.isError) return <Auth onLogin={() => void me.refetch()} />;
  return <Workspace me={me.data} />;
}
function Auth({ onLogin }: { onLogin: () => void }) {
  const [register, setRegister] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <main className="auth-page">
      <div className="auth-brand">
        <div className="brand">
          <span className="brand-icon">
            <Database size={23} />
          </span>
          QueryForge<span className="version">WORKSPACE</span>
        </div>
        <div>
          <div className="eyebrow">YOUR DATABASE. YOUR WORKSPACE.</div>
          <h1>
            Good queries
            <br />
            start here<span>.</span>
          </h1>
          <p>
            A focused environment for exploring PostgreSQL,
            <br />
            writing SQL, and understanding your data.
          </p>
          <div className="auth-features">
            <span>
              <Code2 size={18} /> A proper SQL editor
            </span>
            <span>
              <GitBranch size={18} /> Your schema, connected
            </span>
            <span>
              <ShieldCheck size={18} /> Self-hosted and in your control
            </span>
          </div>
        </div>
        <small>QueryForge · PostgreSQL database IDE</small>
      </div>
      <div className="auth-form">
        <div className="eyebrow">LET’S GET TO WORK</div>
        <h2>{register ? "Create your workspace" : "Welcome back"}</h2>
        <p className="muted">
          {register
            ? "Create an account to connect your first database."
            : "Sign in to your database workspace."}
        </p>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError("");
            try {
              const data = await api<Me>(
                "/auth/" + (register ? "register" : "login"),
                "POST",
                { email, password },
              );
              setCsrf(data.csrf);
              onLogin();
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            Email address
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              placeholder="you@company.com"
            />
          </label>
          <label>
            Password
            <input
              type="password"
              autoComplete={register ? "new-password" : "current-password"}
              minLength={12}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              placeholder="At least 12 characters"
            />
          </label>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <Button disabled={busy}>
            {busy ? "Please wait…" : register ? "Create account" : "Sign in"}
          </Button>
        </form>
        <p className="auth-switch">
          {register ? "Already have an account?" : "New to QueryForge?"}{" "}
          <button
            onClick={() => {
              setRegister(!register);
              setError("");
            }}
          >
            {register ? "Sign in" : "Create an account"}
          </button>
        </p>
        <div className="secure-note">
          <ShieldCheck size={15} /> Credentials stay on your server
        </div>
      </div>
    </main>
  );
}
function Workspace({ me }: { me: Me }) {
  const cache = useQueryClient();
  const ws = useWorkspace();
  const tab = ws.tabs.find((t) => t.id === ws.active)!;
  const [view, setView] = useState<View>("editor");
  const [connectionDialog, setConnectionDialog] = useState(false);
  const [editingConnection, setEditingConnection] = useState<Connection>();
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [search, setSearch] = useState("");
  const [object, setObject] = useState<DBObject>();
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [result, setResult] = useState<Result>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [queryId, setQueryId] = useState("");
  const [resultTab, setResultTab] = useState("results");
  const [theme, setTheme] = useState(me.preference?.theme || "dark");
  const [recordSql, setRecordSql] = useState(me.preference?.recordSql || false);
  const [details, setDetails] = useState(true);
  const [browsePage, setBrowsePage] = useState(0);
  const [browseMode, setBrowseMode] = useState(false);
  const [row, setRow] = useState<Record<string, unknown>>();
  const [rowText, setRowText] = useState("");
  const [rowAction, setRowAction] = useState<"insert" | "update">("update");
  const [rowConfirmed, setRowConfirmed] = useState(false);
  const [rowError, setRowError] = useState("");
  const [filterColumn, setFilterColumn] = useState("");
  const [filterValue, setFilterValue] = useState("");
  const [browseSort, setBrowseSort] = useState("");
  const editor = useRef<Parameters<OnMount>[0] | null>(null);
  const schemaRef = useRef<Schema | undefined>(undefined);
  const executeRef = useRef<(selected?: boolean) => void>(() => {});
  const saveRef = useRef<() => void>(() => {});
  const connections = useQuery({
    queryKey: ["connections"],
    queryFn: () => api<Connection[]>("/connections"),
  });
  const connection = connections.data?.find((c) => c.id === ws.connectionId);
  const schema = useQuery({
    queryKey: ["schema", ws.connectionId],
    queryFn: () => api<Schema>("/connections/" + ws.connectionId + "/schema"),
    enabled: !!ws.connectionId && connected,
  });
  schemaRef.current = schema.data;
  const saved = useQuery({
    queryKey: ["saved"],
    queryFn: () => api<Saved[]>("/saved"),
  });
  const history = useQuery({
    queryKey: ["history"],
    queryFn: () => api<HistoryItem[]>("/history"),
  });
  const analytics = useQuery({
    queryKey: ["analytics", ws.connectionId],
    queryFn: () =>
      api<{
        summary: {
          bytes: string;
          connections: number;
          cache_hit: string | null;
          xact_commit: string;
          xact_rollback: string;
        };
        tables: {
          schemaname: string;
          relname: string;
          n_live_tup: string;
          bytes: string;
          index_bytes: string;
        }[];
      }>("/connections/" + ws.connectionId + "/analytics"),
    enabled:
      connected &&
      !!ws.connectionId &&
      (view === "analytics" || view === "dashboard"),
  });
  const activity = useQuery({
    queryKey: ["activity"],
    queryFn: () =>
      api<{ id: string; action: string; createdAt: string }[]>("/activity"),
    enabled: view === "dashboard",
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  useEffect(() => {
    if (notice) {
      const t = setTimeout(() => setNotice(""), 4500);
      return () => clearTimeout(t);
    }
  }, [notice]);
  const report = (e: unknown) => setError((e as Error).message);
  async function connect(id = ws.connectionId) {
    if (!id) return;
    setConnecting(true);
    setError("");
    try {
      await api("/connections/" + id + "/test", "POST", {});
      ws.setConnection(id);
      setConnected(true);
      setNotice("Database connection verified");
    } catch (e) {
      setConnected(false);
      report(e);
    } finally {
      setConnecting(false);
    }
  }
  async function run(sql: string, values: unknown[] = [], browse = false) {
    if (!connected || !connection) {
      setError("Connect a database before executing SQL.");
      return;
    }
    const id = crypto.randomUUID();
    setQueryId(id);
    setBusy(true);
    setError("");
    setResultTab("results");
    setBrowseMode(browse);
    try {
      const r = await api<Result>(
        "/connections/" + connection.id + "/execute",
        "POST",
        { sql, values, id, recordSql },
      );
      setResult(r);
      void cache.invalidateQueries({ queryKey: ["history"] });
      void cache.invalidateQueries({ queryKey: ["schema"] });
    } catch (e) {
      const err = e as Error & { position?: string };
      report(e);
      setResultTab("messages");
      if (err.position && editor.current) {
        const sqlBefore = sql.slice(0, Number(err.position) - 1).split("\n");
        editor.current.setPosition({
          lineNumber: sqlBefore.length,
          column: sqlBefore.at(-1)!.length + 1,
        });
        editor.current.focus();
      }
    } finally {
      setBusy(false);
      setQueryId("");
    }
  }
  const execute = useCallback(
    (selected = false) => {
      const selection = editor.current?.getSelection();
      const selectedSQL = selection
        ? editor.current?.getModel()?.getValueInRange(selection)
        : "";
      void run(selected ? selectedSQL || tab.sql : tab.sql);
    },
    [connected, connection, tab.sql, recordSql],
  );
  executeRef.current = execute;
  async function save() {
    const name = window.prompt("Query name", tab.name);
    if (!name) return;
    const folder = window.prompt("Folder (optional)", "") || undefined;
    try {
      await api("/saved", "POST", {
        name,
        sql: tab.sql,
        connectionId: ws.connectionId || null,
        folder,
      });
      ws.markSaved();
      void saved.refetch();
      setNotice("Query saved");
    } catch (e) {
      report(e);
    }
  }
  saveRef.current = () => void save();
  const mount: OnMount = (instance, monaco) => {
    editor.current = instance;
    instance.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () =>
      executeRef.current(),
    );
    instance.addCommand(
      monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.Enter,
      () => executeRef.current(true),
    );
    instance.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () =>
      saveRef.current(),
    );
    const provider = monaco.languages.registerCompletionItemProvider("sql", {
      triggerCharacters: [".", " "],
      provideCompletionItems(
        model: MonacoEditor.ITextModel,
        position: IPosition,
      ) {
        const word = model.getWordUntilPosition(position);
        const range = {
          startLineNumber: position.lineNumber,
          endLineNumber: position.lineNumber,
          startColumn: word.startColumn,
          endColumn: word.endColumn,
        };
        return {
          suggestions: [
            ...(schemaRef.current?.objects || []).map((t) => ({
              label: t.schema + "." + t.name,
              kind: monaco.languages.CompletionItemKind.Class,
              insertText: quote(t.schema) + "." + quote(t.name),
              range,
              detail: "Database relation",
            })),
            ...(schemaRef.current?.columns || []).map((c) => ({
              label: c.name,
              kind: monaco.languages.CompletionItemKind.Field,
              insertText: quote(c.name),
              range,
              detail: c.table + " · " + c.type,
            })),
            ...[
              "SELECT",
              "FROM",
              "WHERE",
              "JOIN",
              "GROUP BY",
              "ORDER BY",
              "LIMIT",
              "RETURNING",
            ].map((k) => ({
              label: k,
              kind: monaco.languages.CompletionItemKind.Keyword,
              insertText: k,
              range,
            })),
          ],
        };
      },
    });
    instance.onDidDispose(() => provider.dispose());
  };
  async function browse(o = object, page = 0) {
    if (!o || !connection) return;
    setObject(o);
    setView("editor");
    setBusy(true);
    setError("");
    setBrowseMode(true);
    setBrowsePage(page);
    try {
      setResult(
        await api<Result>("/connections/" + connection.id + "/browse", "POST", {
          schema: o.schema,
          table: o.name,
          page,
          sort: browseSort || undefined,
          filter: filterColumn
            ? { column: filterColumn, value: filterValue }
            : undefined,
        }),
      );
      setResultTab("results");
    } catch (e) {
      report(e);
    } finally {
      setBusy(false);
    }
  }
  async function editRow(action: "insert" | "update" | "delete") {
    if (!object || !connection) return;
    try {
      setRowError("");
      let values = action === "delete" ? {} : JSON.parse(rowText);
      if (
        typeof values !== "object" ||
        Array.isArray(values) ||
        values === null
      )
        throw new Error("Enter a JSON object");
      if(action==='update')values=Object.fromEntries(Object.entries(values).filter(([key,value])=>JSON.stringify(value)!==JSON.stringify(row?.[key])));
      const keys = Object.fromEntries(
        (schema.data?.columns || [])
          .filter(
            (c) =>
              c.schema === object.schema && c.table === object.name && c.pk,
          )
          .map((c) => [c.name, row?.[c.name]]),
      );
      await api("/connections/" + connection.id + "/rows", "POST", {
        schema: object.schema,
        table: object.name,
        action,
        values,
        keys,
        version: row?.__qf_version,
        confirm: rowConfirmed,
      });
      setRow(undefined);
      await browse();
      setNotice("Record " + (action === "delete" ? "deleted" : "saved"));
    } catch (e) {
      setRowError((e as Error).message);
    }
  }
  function openRow(
    value: Record<string, unknown>,
    action: "insert" | "update" = "update",
  ) {
    setRow(value);
    setRowAction(action);
    setRowConfirmed(false);
    setRowError("");
    setRowText(
      JSON.stringify(
        Object.fromEntries(
          Object.entries(value).filter(([k]) => k !== "__qf_version"),
        ),
        null,
        2,
      ),
    );
  }
  const nav: { id: View; icon: typeof Code2; label: string }[] = [
    { id: "editor", icon: Code2, label: "SQL workspace" },
    { id: "dashboard", icon: LayoutDashboard, label: "Overview" },
    { id: "diagram", icon: GitBranch, label: "Relationships" },
    { id: "builder", icon: Braces, label: "Query builder" },
    { id: "schema", icon: Table2, label: "Schema workbench" },
    { id: "analytics", icon: Activity, label: "Database insights" },
    { id: "saved", icon: Bookmark, label: "Saved queries" },
    { id: "history", icon: History, label: "Query history" },
  ];
  const objects =
    schema.data?.objects.filter((o) =>
      (o.schema + "." + o.name).toLowerCase().includes(search.toLowerCase()),
    ) || [];
  const schemas = [...new Set(objects.map((o) => o.schema))];
  const selectedColumns =
    schema.data?.columns.filter(
      (c) => c.schema === object?.schema && c.table === object?.name,
    ) || [];
  return (
    <div className="application">
      <header className="topbar">
        <div className="brand">
          <span className="brand-icon">
            <Database size={19} />
          </span>
          QueryForge<span className="version">BETA</span>
        </div>
        <div className="workspace-label">
          <span className="slash">/</span> Personal workspace{" "}
          <ChevronDown size={13} />
        </div>
        <div className="spacer" />
        <span className="keyhint">
          <Command size={12} /> Enter <span>to run</span>
        </span>
        <button
          onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          aria-label="Toggle theme"
        >
          {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
        </button>
        <div className="avatar" title={me.user.email}>
          {me.user.email.slice(0, 2).toUpperCase()}
        </div>
      </header>
      <div className="app-body">
        <nav className="activity-rail" aria-label="Workspace navigation">
          {nav.map((n) => (
            <button
              key={n.id}
              className={view === n.id ? "active" : ""}
              onClick={() => setView(n.id)}
              title={n.label}
              aria-label={n.label}
            >
              <n.icon size={21} />
            </button>
          ))}
          <div className="spacer" />
          <button
            onClick={() => setView("settings")}
            title="Account settings"
            aria-label="Account settings"
          >
            <Settings size={21} />
          </button>
        </nav>
        <aside className="sidebar">
          <div className="sidebar-title">
            EXPLORER
            <div className="spacer" />
            <button
              title="Refresh explorer"
              onClick={() => void schema.refetch()}
              aria-label="Refresh explorer"
            >
              <RefreshCw size={14} />
            </button>
            <button
              title="New connection"
              onClick={() => {
                setEditingConnection(undefined);
                setConnectionDialog(true);
              }}
              aria-label="New connection"
            >
              <Plus size={17} />
            </button>
          </div>
          <div className="sidebar-search">
            <Search size={14} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Find a database object…"
              aria-label="Search database objects"
            />
          </div>
          <div className="sidebar-section">
            CONNECTIONS <span>{connections.data?.length || 0}</span>
          </div>
          <div className="connection-list">
            {connections.data?.map((c) => (
              <div key={c.id}>
                <button
                  className={
                    "connection-item " +
                    (c.id === ws.connectionId ? "selected" : "")
                  }
                  onClick={() => {
                    if (ws.connectionId !== c.id) {
                      ws.setConnection(c.id);
                      setConnected(false);
                      setObject(undefined);
                      setResult(undefined);
                    }
                  }}
                >
                  <ChevronRight size={13} />
                  <Database size={16} className="accent" />
                  <span>
                    {c.name}
                    <small>{c.database} · PostgreSQL</small>
                  </span>
                  {c.id === ws.connectionId && connected && (
                    <span className="status-dot" />
                  )}
                </button>
                {c.id === ws.connectionId && (
                  <div className="connection-actions">
                    <button
                      disabled={connecting}
                      onClick={() =>
                        connected ? setConnected(false) : void connect()
                      }
                    >
                      {connected ? <Unplug size={12} /> : <Plug size={12} />}{" "}
                      {connecting
                        ? "Connecting…"
                        : connected
                          ? "Disconnect"
                          : "Connect"}
                    </button>
                    <button
                      aria-label="Edit connection"
                      onClick={() => {
                        setEditingConnection(c);
                        setConnectionDialog(true);
                      }}
                    >
                      <Settings size={12} />
                    </button>
                    <button
                      aria-label="Delete connection"
                      onClick={async () => {
                        if (
                          window.confirm(
                            "Delete this saved connection and its history?",
                          )
                        )
                          try {
                            await api("/connections/" + c.id, "DELETE");
                            ws.setConnection("");
                            setConnected(false);
                            void connections.refetch();
                          } catch (e) {
                            report(e);
                          }
                      }}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                )}
              </div>
            ))}
            {!connections.data?.length && (
              <div className="sidebar-empty">
                Your databases belong here.
                <button onClick={() => setConnectionDialog(true)}>
                  Add a connection
                </button>
              </div>
            )}
          </div>
          {connected && (
            <>
              <div className="sidebar-section">DATABASE OBJECTS</div>
              {schema.isPending && (
                <p className="muted pad">Discovering schema…</p>
              )}
              {schema.error && (
                <p className="error pad">{schema.error.message}</p>
              )}
              {schemas.map((ns) => (
                <div key={ns}>
                  <button
                    className="tree-schema"
                    onClick={() =>
                      setCollapsed({ ...collapsed, [ns]: !collapsed[ns] })
                    }
                  >
                    {collapsed[ns] ? (
                      <ChevronRight size={13} />
                    ) : (
                      <ChevronDown size={13} />
                    )}
                    <Folder size={14} />
                    {ns}
                    <span>{objects.filter((o) => o.schema === ns).length}</span>
                  </button>
                  {!collapsed[ns] && (
                    <>
                      {(["r", "v", "m", "S"] as const).map((kind) => {
                        const items = objects.filter(
                          (o) =>
                            o.schema === ns &&
                            (kind === "r"
                              ? ["r", "p"].includes(o.kind)
                              : o.kind === kind),
                        );
                        if (!items.length) return null;
                        return (
                          <div key={kind}>
                            <div className="tree-category">
                              {
                                {
                                  r: "Tables",
                                  v: "Views",
                                  m: "Materialized views",
                                  S: "Sequences",
                                }[kind]
                              }{" "}
                              <span>{items.length}</span>
                            </div>
                            {items.map((o) => (
                              <div key={o.name}>
                                <div
                                  role="button"
                                  tabIndex={0}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") setObject(o);
                                  }}
                                  className={
                                    "tree-object " +
                                    (object?.name === o.name &&
                                    object.schema === ns
                                      ? "selected"
                                      : "")
                                  }
                                  onClick={() => setObject(o)}
                                  onDoubleClick={() => {
                                    if (kind !== "S") void browse(o);
                                  }}
                                >
                                  <Table2 size={13} />
                                  <span>{o.name}</span>
                                  {o.kind !== "S" && (
                                    <button
                                      aria-label={"Browse " + o.name}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        void browse(o);
                                      }}
                                    >
                                      <Play size={10} />
                                    </button>
                                  )}
                                </div>
                                {object?.schema === ns &&
                                  object.name === o.name &&
                                  selectedColumns.map((c) => (
                                    <div className="tree-column" key={c.name}>
                                      {c.pk ? (
                                        <KeyRound size={11} className="gold" />
                                      ) : (
                                        <span className="column-dot" />
                                      )}
                                      <span>{c.name}</span>
                                      <small>{c.type}</small>
                                    </div>
                                  ))}
                              </div>
                            ))}
                          </div>
                        );
                      })}
                      {schema.data?.functions.filter((f) => f.schema === ns)
                        .length !== 0 && (
                        <details className="tree-extra">
                          <summary>Functions</summary>
                          {schema.data?.functions
                            .filter((f) => f.schema === ns)
                            .map((f, i) => (
                              <div key={i} title={f.arguments}>
                                {f.name}()
                              </div>
                            ))}
                        </details>
                      )}
                      {schema.data?.types.filter((t) => t.schema === ns)
                        .length !== 0 && (
                        <details className="tree-extra">
                          <summary>Types</summary>
                          {schema.data?.types
                            .filter((t) => t.schema === ns)
                            .map((t) => (
                              <div key={t.name}>{t.name}</div>
                            ))}
                        </details>
                      )}
                    </>
                  )}
                </div>
              ))}
            </>
          )}
          <div className="spacer" />
          <div className="sidebar-footer">
            <ShieldCheck size={14} />
            <span>
              {connection?.readOnly
                ? "Read-only connection"
                : "Credentials encrypted"}
            </span>
          </div>
        </aside>
        <main className="workspace">
          <div className="workspace-heading">
            <span>
              {nav.find((n) => n.id === view)?.label || "Account settings"}
            </span>
            <div className="spacer" />
            {connection && (
              <span className="connection-pill">
                <span
                  className={"status-dot " + (!connected ? "offline" : "")}
                />
                {connection.name}
                <span className="muted">/ {connection.database}</span>
              </span>
            )}
            <button
              aria-label="Toggle object details"
              onClick={() => setDetails(!details)}
            >
              <PanelRightClose size={16} />
            </button>
          </div>
          {error && (
            <div className="error-banner" role="alert">
              <Terminal size={15} />
              {error}
              <button aria-label="Dismiss error" onClick={() => setError("")}>
                <X size={15} />
              </button>
            </div>
          )}
          {view === "editor" ? (
            <>
              <div className="editor-tabs">
                {ws.tabs.map((t) => (
                  <div
                    key={t.id}
                    className={
                      "editor-tab " + (t.id === ws.active ? "active" : "")
                    }
                  >
                    <button onClick={() => ws.select(t.id)}>
                      <Code2 size={14} />
                      {t.name}
                      {t.sql !== t.savedSql && <span className="dirty" />}
                    </button>
                    <button
                      aria-label={"Close " + t.name}
                      onClick={() => {
                        if (
                          t.sql === t.savedSql ||
                          window.confirm("Discard unsaved changes?")
                        )
                          ws.close(t.id);
                      }}
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
                <button aria-label="New query tab" onClick={() => ws.add()}>
                  <Plus size={16} />
                </button>
              </div>
              <div className="editor-toolbar">
                <Button onClick={() => execute()} disabled={busy || !connected}>
                  <Play size={13} fill="currentColor" /> Run query{" "}
                  <kbd>⌘ ↵</kbd>
                </Button>
                {busy && (
                  <Button
                    variant="destructive"
                    onClick={async () => {
                      try {
                        await api(
                          "/connections/" + ws.connectionId + "/cancel",
                          "POST",
                          { id: queryId },
                        );
                        setNotice("Cancellation requested");
                      } catch (e) {
                        report(e);
                      }
                    }}
                  >
                    <Square size={12} /> Cancel
                  </Button>
                )}
                <span className="toolbar-separator" />
                <button
                  onClick={() => {
                    try {
                      ws.update(format(tab.sql, { language: "postgresql" }));
                    } catch (e) {
                      report(e);
                    }
                  }}
                >
                  <Braces size={15} /> Format
                </button>
                <button onClick={() => void save()}>
                  <Save size={15} /> Save
                </button>
                <div className="spacer" />
                <span className="dialect">
                  PostgreSQL <ChevronDown size={12} />
                </span>
              </div>
              <div className="editor-region">
                <Editor
                  height="100%"
                  language="sql"
                  theme={theme === "dark" ? "vs-dark" : "light"}
                  value={tab.sql}
                  onChange={(v) => ws.update(v || "")}
                  onMount={mount}
                  options={{
                    fontSize: 14,
                    fontFamily:
                      '"Cascadia Code", "SFMono-Regular", Consolas, monospace',
                    minimap: { enabled: false },
                    padding: { top: 22 },
                    scrollBeyondLastLine: false,
                    automaticLayout: true,
                    wordWrap: "on",
                    lineNumbersMinChars: 4,
                    renderLineHighlight: "all",
                    smoothScrolling: true,
                    tabSize: 2,
                  }}
                />
              </div>
              <div className="editor-bottom">
                <span>UTF-8</span>
                <span>SQL</span>
                <div className="spacer" />
                <span>Ctrl+Enter to execute · Ctrl+S to save</span>
              </div>
              <section className="results-panel">
                <div className="result-tabs">
                  <button
                    className={resultTab === "results" ? "active" : ""}
                    onClick={() => setResultTab("results")}
                  >
                    <Table2 size={14} /> Results{" "}
                    {result && (
                      <span className="count">{result.rows.length}</span>
                    )}
                  </button>
                  <button
                    className={resultTab === "messages" ? "active" : ""}
                    onClick={() => setResultTab("messages")}
                  >
                    <Terminal size={14} /> Messages
                  </button>
                  <div className="spacer" />
                  {browseMode && object && (
                    <>
                      <button
                        disabled={browsePage === 0 || busy}
                        onClick={() => void browse(object, browsePage - 1)}
                      >
                        Previous
                      </button>
                      <span className="muted">Page {browsePage + 1}</span>
                      <button
                        disabled={busy || !result || result.rows.length < 100}
                        onClick={() => void browse(object, browsePage + 1)}
                      >
                        Next
                      </button>
                      {!connection?.readOnly && me.user.role !== "Viewer" && (
                        <button onClick={() => openRow({}, "insert")}>
                          <Plus size={13} /> Insert row
                        </button>
                      )}
                    </>
                  )}
                </div>
                {browseMode && object && (
                  <div className="browse-filters">
                    <span>
                      {object.schema}.{object.name}
                    </span>
                    <select
                      aria-label="Filter column"
                      value={filterColumn}
                      onChange={(e) => setFilterColumn(e.target.value)}
                    >
                      <option value="">No filter</option>
                      {selectedColumns.map((c) => (
                        <option key={c.name}>{c.name}</option>
                      ))}
                    </select>
                    <input
                      aria-label="Filter value"
                      placeholder="Contains…"
                      value={filterValue}
                      onChange={(e) => setFilterValue(e.target.value)}
                    />
                    <select
                      aria-label="Sort table"
                      value={browseSort}
                      onChange={(e) => setBrowseSort(e.target.value)}
                    >
                      <option value="">Sort by…</option>
                      {selectedColumns.map((c) => (
                        <option key={c.name}>{c.name}</option>
                      ))}
                    </select>
                    <button onClick={() => void browse(object, 0)}>
                      Apply
                    </button>
                  </div>
                )}
                {resultTab === "messages" ? (
                  <pre className={error ? "error" : "messages"}>
                    {error ||
                      (result
                        ? `${result.command || "Statement"} completed in ${result.duration} ms.\n${result.rowCount} rows.\n${result.truncated ? "Result truncated at 1,000 rows. Use LIMIT and keyset pagination for further results." : ""}`
                        : "Query messages will appear here.")}
                  </pre>
                ) : busy ? (
                  <div className="results-empty">
                    <RefreshCw className="spin" size={24} />
                    <h3>Running your query</h3>
                    <p>
                      PostgreSQL is working. You can cancel from the toolbar.
                    </p>
                  </div>
                ) : result ? (
                  <Results
                    result={result}
                    onRow={
                      browseMode &&
                      !connection?.readOnly &&
                      me.user.role !== "Viewer"
                        ? (r) => openRow(r)
                        : undefined
                    }
                  />
                ) : (
                  <div className="results-empty">
                    <div className="empty-icon">
                      <Table2 size={25} />
                    </div>
                    <h3>A little SQL. A lot of possibility.</h3>
                    <p>
                      {connected
                        ? "Run a query to see your results here."
                        : "Connect your PostgreSQL database to get started."}
                    </p>
                    <span className="shortcut">
                      <kbd>Ctrl</kbd> + <kbd>Enter</kbd> to run a query
                    </span>
                    {!connection && (
                      <Button
                        variant="outline"
                        onClick={() => setConnectionDialog(true)}
                      >
                        <Plus size={14} /> Add your first connection
                      </Button>
                    )}
                  </div>
                )}
              </section>
            </>
          ) : view === "settings" ? (
            <div className="tool-page">
              <div className="eyebrow">YOUR WORKSPACE</div>
              <h1>Account settings</h1>
              <div className="tool-card">
                <h3>{me.user.email}</h3>
                <p className="muted">Role: {me.user.role}</p>
                <label>
                  Appearance
                  <select
                    value={theme}
                    onChange={(e) => setTheme(e.target.value)}
                  >
                    <option value="dark">Dark</option>
                    <option value="light">Light</option>
                  </select>
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={recordSql}
                    onChange={(e) => setRecordSql(e.target.checked)}
                  />{" "}
                  Record SQL text in query history
                </label>
                <p className="muted">
                  SQL can contain sensitive literals. History records only
                  execution metadata by default. Saved queries always store
                  their SQL.
                </p>
                <Button
                  onClick={async () => {
                    try {
                      await api("/account", "PATCH", { theme, recordSql });
                      setNotice("Preferences saved");
                    } catch (e) {
                      report(e);
                    }
                  }}
                >
                  Save preferences
                </Button>
                <Button
                  variant="outline"
                  onClick={async () => {
                    await api("/auth/logout", "POST", {});
                    window.location.reload();
                  }}
                >
                  <LogOut size={14} /> Sign out
                </Button>
              </div>
              {connection && (
                <div className="tool-card">
                  <h3>Share {connection.name}</h3>
                  <p className="muted">
                    The connection owner can grant read or write access to an
                    existing account.
                  </p>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const data = new FormData(e.currentTarget);
                      try {
                        await api(
                          "/connections/" + connection.id + "/permissions",
                          "PUT",
                          {
                            email: data.get("email"),
                            access: data.get("access"),
                          },
                        );
                        setNotice("Permission saved");
                      } catch (e) {
                        report(e);
                      }
                    }}
                  >
                    <label>
                      Email
                      <input name="email" type="email" required />
                    </label>
                    <label>
                      Permission
                      <select name="access">
                        <option value="read">Read</option>
                        <option value="write">Write</option>
                      </select>
                    </label>
                    <Button>Grant access</Button>
                  </form>
                </div>
              )}
            </div>
          ) : view === "saved" || view === "history" ? (
            <div className="tool-page">
              <div className="eyebrow">WORKSPACE LIBRARY</div>
              <h1>{view === "saved" ? "Saved queries" : "Query history"}</h1>
              <div className="section-toolbar">
                <input
                  aria-label="Search library"
                  placeholder="Search queries…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <div className="spacer" />
                {view === "history" && (
                  <Button
                    variant="outline"
                    onClick={async () => {
                      if (window.confirm("Delete your query history?")) {
                        await api("/history", "DELETE");
                        void history.refetch();
                      }
                    }}
                  >
                    <Trash2 size={14} /> Clear history
                  </Button>
                )}
              </div>
              {view === "saved"
                ? (saved.data || [])
                    .filter((s) =>
                      (s.name + s.sql + (s.folder?.name || ""))
                        .toLowerCase()
                        .includes(search.toLowerCase()),
                    )
                    .map((s) => (
                      <article className="query-card" key={s.id}>
                        <div>
                          <button
                            className={s.favorite ? "gold" : ""}
                            aria-label="Toggle favorite"
                            onClick={async () => {
                              await api("/saved/" + s.id, "PUT", {
                                name: s.name,
                                sql: s.sql,
                                connectionId: s.connectionId,
                                favorite: !s.favorite,
                                folder: s.folder?.name,
                              });
                              void saved.refetch();
                            }}
                          >
                            <Star
                              size={16}
                              fill={s.favorite ? "currentColor" : "none"}
                            />
                          </button>
                          <strong>{s.name}</strong>
                          {s.folder && (
                            <small>
                              <Folder size={12} />
                              {s.folder.name}
                            </small>
                          )}
                          <div className="spacer" />
                          <button
                            onClick={async () => {
                              const name = window.prompt("Query name", s.name);
                              const sql = window.prompt("SQL", s.sql);
                              if (name && sql) {
                                await api("/saved/" + s.id, "PUT", {
                                  name,
                                  sql,
                                  connectionId: s.connectionId,
                                  favorite: s.favorite,
                                  folder:
                                    window.prompt(
                                      "Folder",
                                      s.folder?.name || "",
                                    ) || undefined,
                                });
                                void saved.refetch();
                              }
                            }}
                          >
                            Edit
                          </button>
                          <button
                            onClick={() => {
                              ws.add(s.sql, s.name);
                              setView("editor");
                            }}
                          >
                            Open
                          </button>
                          <button
                            aria-label="Delete saved query"
                            onClick={async () => {
                              if (window.confirm("Delete saved query?")) {
                                await api("/saved/" + s.id, "DELETE");
                                void saved.refetch();
                              }
                            }}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                        <pre>{s.sql}</pre>
                      </article>
                    ))
                : (history.data || [])
                    .filter((h) =>
                      (h.sql + h.status)
                        .toLowerCase()
                        .includes(search.toLowerCase()),
                    )
                    .map((h) => (
                      <article className="query-card" key={h.id}>
                        <div>
                          <span
                            className={
                              h.status === "success" ? "success" : "error"
                            }
                          >
                            {h.status}
                          </span>
                          <span>
                            {h.duration} ms · {h.rowCount} rows
                          </span>
                          <small>
                            {new Date(h.createdAt).toLocaleString()}
                          </small>
                          <div className="spacer" />
                          {!h.sql.startsWith("[") && (
                            <>
                              <button
                                onClick={() => {
                                  ws.add(h.sql, "History query");
                                  setView("editor");
                                }}
                              >
                                Open query
                              </button>
                              <button
                                onClick={() => {
                                  setView("editor");
                                  void run(h.sql);
                                }}
                              >
                                Run again
                              </button>
                              <button
                                onClick={async () => {
                                  await api("/saved", "POST", {
                                    name: "History query",
                                    sql: h.sql,
                                    connectionId: ws.connectionId || null,
                                  });
                                  void saved.refetch();
                                  setNotice("Query saved");
                                }}
                              >
                                Save
                              </button>
                            </>
                          )}
                        </div>
                        <pre>{h.sql}</pre>
                        {h.error && <p className="error">{h.error}</p>}
                      </article>
                    ))}
              {!(view === "saved"
                ? saved.data?.length
                : history.data?.length) && (
                <div className="empty-small">
                  {view === "saved"
                    ? "Save a query from the SQL editor to build your library."
                    : "Your query executions will appear here."}
                </div>
              )}
            </div>
          ) : view === "dashboard" ? (
            <div className="tool-page">
              <div className="eyebrow">PERSONAL WORKSPACE</div>
              <h1>Your data, in focus.</h1>
              <p className="muted">Pick up where you left off.</p>
              <div className="stat-grid">
                <div>
                  <span>Saved connections</span>
                  <strong>{connections.data?.length || 0}</strong>
                </div>
                <div>
                  <span>Recent executions</span>
                  <strong>{history.data?.length || 0}</strong>
                </div>
                <div>
                  <span>Favorite queries</span>
                  <strong>
                    {saved.data?.filter((s) => s.favorite).length || 0}
                  </strong>
                </div>
                <div>
                  <span>Current database</span>
                  <strong className="stat-text">
                    {connected ? "Connected" : "Offline"}
                  </strong>
                </div>
              </div>
              <h3>Connections</h3>
              <div className="connection-cards">
                {connections.data?.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => {
                      void connect(c.id);
                      setView("editor");
                    }}
                  >
                    <Database size={23} />
                    <strong>{c.name}</strong>
                    <span>
                      {c.host}:{c.port} / {c.database}
                    </span>
                    <small>{c.readOnly ? "Read only" : "Read & write"}</small>
                  </button>
                ))}
                <button
                  onClick={() => {
                    setEditingConnection(undefined);
                    setConnectionDialog(true);
                  }}
                >
                  <Plus size={23} />
                  <strong>Add connection</strong>
                  <span>Bring your PostgreSQL database</span>
                </button>
              </div>
              <div className="dashboard-columns">
                <section>
                  <h3>Recent queries</h3>
                  {history.data?.slice(0, 5).map((h) => (
                    <div className="activity-item" key={h.id}>
                      <Code2 size={15} />
                      <span>
                        {h.status}
                        <small>{new Date(h.createdAt).toLocaleString()}</small>
                      </span>
                      <strong>{h.duration} ms</strong>
                    </div>
                  ))}
                </section>
                <section>
                  <h3>Recent activity</h3>
                  {activity.data?.slice(0, 5).map((a) => (
                    <div className="activity-item" key={a.id}>
                      <Activity size={15} />
                      <span>
                        {a.action}
                        <small>{new Date(a.createdAt).toLocaleString()}</small>
                      </span>
                    </div>
                  ))}
                </section>
              </div>
              <h3>Favorite queries</h3>
              {saved.data
                ?.filter((s) => s.favorite)
                .map((s) => (
                  <button
                    className="favorite-query"
                    key={s.id}
                    onClick={() => {
                      ws.add(s.sql, s.name);
                      setView("editor");
                    }}
                  >
                    <Star size={15} />
                    {s.name}
                  </button>
                ))}
            </div>
          ) : !connected ? (
            <div className="results-empty grow">
              <div className="empty-icon">
                <Database size={28} />
              </div>
              <h2>A database makes this workspace yours.</h2>
              <p>
                Choose a saved connection and connect to load live database
                objects.
              </p>
              <Button
                onClick={() =>
                  connection ? void connect() : setConnectionDialog(true)
                }
              >
                {connection ? "Connect database" : "Add connection"}
              </Button>
            </div>
          ) : schema.isPending ? (
            <div className="empty-small">Loading database metadata…</div>
          ) : view === "diagram" && schema.data ? (
            <Diagram schema={schema.data} />
          ) : view === "builder" && schema.data ? (
            <Builder
              schema={schema.data}
              onSQL={(sql, values) => {
                ws.add(sql, "Visual query");
                setView("editor");
                void run(sql, values);
              }}
            />
          ) : view === "schema" && schema.data ? (
            <SchemaTools
              schema={schema.data}
              onSQL={(sql) => {
                ws.add(sql, "Schema change");
                setView("editor");
                void run(sql);
              }}
            />
          ) : view === "analytics" ? (
            <div className="tool-page">
              <div className="eyebrow">LIVE POSTGRESQL STATISTICS</div>
              <h1>Database insights</h1>
              <p className="muted">
                Statistics reported by PostgreSQL. Values reflect the privileges
                of your database account.
              </p>
              {analytics.error && (
                <p className="error">{analytics.error.message}</p>
              )}
              {analytics.data && (
                <>
                  <div className="stat-grid">
                    <div>
                      <span>Database size</span>
                      <strong>{bytes(analytics.data.summary.bytes)}</strong>
                    </div>
                    <div>
                      <span>Active connections</span>
                      <strong>{analytics.data.summary.connections}</strong>
                    </div>
                    <div>
                      <span>Cache hit ratio</span>
                      <strong>
                        {analytics.data.summary.cache_hit === null
                          ? "Unavailable"
                          : analytics.data.summary.cache_hit + "%"}
                      </strong>
                    </div>
                    <div>
                      <span>Committed transactions</span>
                      <strong>
                        {Number(
                          analytics.data.summary.xact_commit,
                        ).toLocaleString()}
                      </strong>
                    </div>
                  </div>
                  <div className="tool-card">
                    <h3>Table storage · bytes</h3>
                    <ResponsiveContainer width="100%" height={280}>
                      <BarChart data={analytics.data.tables}>
                        <XAxis dataKey="relname" stroke="#858d9e" />
                        <YAxis stroke="#858d9e" />
                        <Tooltip />
                        <Bar
                          dataKey="bytes"
                          fill="#56c5a5"
                          radius={[4, 4, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <table className="simple-table">
                    <thead>
                      <tr>
                        <th>Table</th>
                        <th>Estimated rows</th>
                        <th>Table size</th>
                        <th>Index size</th>
                      </tr>
                    </thead>
                    <tbody>
                      {analytics.data.tables.map((t) => (
                        <tr key={t.schemaname + "." + t.relname}>
                          <td>
                            {t.schemaname}.{t.relname}
                          </td>
                          <td>{t.n_live_tup}</td>
                          <td>{bytes(t.bytes)}</td>
                          <td>{bytes(t.index_bytes)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              )}
            </div>
          ) : null}
        </main>
        {details && view === "editor" && (
          <aside className="details-panel">
            <div className="sidebar-title">
              OBJECT DETAILS
              <button
                onClick={() => setDetails(false)}
                aria-label="Close details"
              >
                <X size={14} />
              </button>
            </div>
            {object ? (
              <>
                <div className="object-heading">
                  <div className="icon-badge">
                    <Table2 size={22} />
                  </div>
                  <h3>{object.name}</h3>
                  <span>
                    {object.schema} ·{" "}
                    {object.kind === "v" ? "view" : "relation"}
                  </span>
                </div>
                <div className="property">
                  <span>Estimated rows</span>
                  <strong>
                    {Number(object.estimate) < 0
                      ? "Unavailable"
                      : Number(object.estimate).toLocaleString()}
                  </strong>
                </div>
                <div className="property">
                  <span>Total storage</span>
                  <strong>{bytes(object.bytes)}</strong>
                </div>
                <div className="property">
                  <span>Columns</span>
                  <strong>{selectedColumns.length}</strong>
                </div>
                {object.comment && (
                  <p className="pad muted">{object.comment}</p>
                )}
                <Button
                  variant="outline"
                  className="browse-button"
                  onClick={() => void browse()}
                >
                  Browse data
                </Button>
                <div className="sidebar-section">COLUMNS</div>
                {selectedColumns.map((c) => (
                  <div className="detail-column" key={c.name}>
                    <div>
                      {c.pk ? (
                        <KeyRound size={13} className="gold" />
                      ) : (
                        <span className="column-dot" />
                      )}
                      <strong>{c.name}</strong>
                    </div>
                    <small>
                      {c.type} · {c.required ? "not null" : "nullable"}
                    </small>
                    {c.comment && <p>{c.comment}</p>}
                  </div>
                ))}
                <div className="sidebar-section">CONSTRAINTS</div>
                {schema.data?.constraints
                  .filter(
                    (c) =>
                      c.schema === object.schema && c.table === object.name,
                  )
                  .map((c) => (
                    <div className="detail-column" key={c.name}>
                      <strong>{c.name}</strong>
                      <p>{c.definition}</p>
                    </div>
                  ))}
              </>
            ) : (
              <div className="details-empty">
                <Table2 size={23} />
                <h3>Know your objects</h3>
                <p>
                  Select a table in the explorer to inspect its columns, keys,
                  and properties.
                </p>
              </div>
            )}
          </aside>
        )}
      </div>
      <footer className="statusbar">
        <span className={connected ? "success" : ""}>
          {connected ? <Check size={12} /> : <Unplug size={12} />}{" "}
          {connected ? "Connected" : "No active connection"}
        </span>
        <span>
          {connection?.readOnly ? "Read only" : "PostgreSQL workspace"}
        </span>
        <div className="spacer" />
        <span>{me.user.role}</span>
        <span>QueryForge</span>
      </footer>
      {connectionDialog && (
        <ConnectionDialog
          key={editingConnection?.id || "new"}
          existing={editingConnection}
          open
          onClose={() => setConnectionDialog(false)}
          onSaved={() => void connections.refetch()}
        />
      )}
      {row && (
        <div className="modal-overlay">
          <section
            className="modal row-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="row-title"
          >
            <div className="modal-heading">
              <h2 id="row-title">
                {rowAction === "insert" ? "Insert record" : "Edit record"}
              </h2>
              <button
                aria-label="Close row editor"
                onClick={() => setRow(undefined)}
              >
                <X size={18} />
              </button>
            </div>
            <p className="muted">
              {object?.schema}.{object?.name} · JSON values are validated by
              PostgreSQL. Omit generated columns when inserting. Use null for
              SQL NULL.
            </p>
            <textarea
              aria-label="Record values as JSON"
              value={rowText}
              onChange={(e) => setRowText(e.target.value)}
              rows={14}
            />
            {rowError && <p className="error">{rowError}</p>}
            {rowAction === "update" && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={rowConfirmed}
                  onChange={(e) => setRowConfirmed(e.target.checked)}
                />{" "}
                Confirm deletion of this record
              </label>
            )}
            <div className="modal-actions">
              {rowAction === "update" && (
                <Button
                  variant="destructive"
                  disabled={!rowConfirmed}
                  onClick={() => void editRow("delete")}
                >
                  <Trash2 size={14} /> Delete record
                </Button>
              )}
              <div className="spacer" />
              <Button onClick={() => void editRow(rowAction)}>
                Save record
              </Button>
            </div>
          </section>
        </div>
      )}
      {notice && (
        <motion.div
          role="status"
          className="toast"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <Check size={16} />
          {notice}
        </motion.div>
      )}
    </div>
  );
}
