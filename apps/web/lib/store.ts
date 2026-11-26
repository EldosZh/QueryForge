import { create } from "zustand";
export type Tab = { id: string; name: string; sql: string; savedSql: string };
type Workspace = {
  tabs: Tab[];
  active: string;
  connectionId: string;
  setConnection: (id: string) => void;
  select: (id: string) => void;
  add: (sql?: string, name?: string) => void;
  update: (sql: string) => void;
  markSaved: () => void;
  close: (id: string) => void;
};
export const useWorkspace = create<Workspace>((set, get) => ({
  tabs: [
    {
      id: "first",
      name: "Untitled query",
      sql: "-- Welcome to your PostgreSQL workspace.\n-- Connect a database to explore schemas and run SQL.\n\nSELECT current_database(), current_user, version();",
      savedSql: "",
    },
  ],
  active: "first",
  connectionId: "",
  setConnection: (connectionId) => set({ connectionId }),
  select: (active) => set({ active }),
  add: (sql = "", name = "Untitled query") => {
    const id = crypto.randomUUID();
    set((s) => ({
      tabs: [...s.tabs, { id, name, sql, savedSql: sql }],
      active: id,
    }));
  },
  update: (sql) =>
    set((s) => ({
      tabs: s.tabs.map((t) => (t.id === s.active ? { ...t, sql } : t)),
    })),
  markSaved: () =>
    set((s) => ({
      tabs: s.tabs.map((t) =>
        t.id === s.active ? { ...t, savedSql: t.sql } : t,
      ),
    })),
  close: (id) => {
    const state = get();
    if (state.tabs.length === 1) return;
    const tabs = state.tabs.filter((t) => t.id !== id);
    set({ tabs, active: state.active === id ? tabs[0].id : state.active });
  },
}));
