"use client";
import * as Dialog from "@radix-ui/react-dialog";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { X, Database, ShieldCheck } from "lucide-react";
import { api } from "../lib/api";
import { Button } from "./ui/button";
import type { Connection } from "./types";
const schema = z.object({
  name: z.string().min(1),
  host: z.string().min(1),
  port: z.number().int().min(1).max(65535),
  database: z.string().min(1),
  username: z.string().min(1),
  password: z.string(),
  ssl: z.boolean(),
  readOnly: z.boolean(),
});
type Input = z.infer<typeof schema>;
export function ConnectionDialog({
  open,
  onClose,
  onSaved,
  existing,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  existing?: Connection;
}) {
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
    setError,
  } = useForm<Input>({
    defaultValues: existing
      ? { ...existing, password: "" }
      : {
          name: "",
          host: "sample-db",
          port: 5432,
          database: "sample",
          username: "sample_reader",
          password: "",
          ssl: false,
          readOnly: true,
        },
  });
  const submit = handleSubmit(async (data) => {
    try {
      const validated = schema.parse(data);
      await api(
        "/connections" + (existing ? "/" + existing.id : ""),
        existing ? "PUT" : "POST",
        validated,
      );
      onSaved();
      onClose();
    } catch (error) {
      setError("root", {
        message:
          error instanceof z.ZodError
            ? error.issues
                .map((i) => i.path.join(".") + ": " + i.message)
                .join("; ")
            : (error as Error).message,
      });
    }
  });
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(v) => {
        if (!v) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="modal-overlay" />
        <Dialog.Content className="modal">
          <div className="modal-heading">
            <div className="icon-badge">
              <Database size={22} />
            </div>
            <Dialog.Close aria-label="Close">
              <X size={19} />
            </Dialog.Close>
          </div>
          <Dialog.Title>
            {existing ? "Edit connection" : "Connect a database"}
          </Dialog.Title>
          <Dialog.Description>
            Your PostgreSQL credentials are encrypted on the server.
          </Dialog.Description>
          <form onSubmit={submit}>
            <label>
              Connection name
              <input
                {...register("name")}
                placeholder="e.g. Development warehouse"
              />
            </label>
            <div className="form-row">
              <label>
                Host
                <input {...register("host")} />
              </label>
              <label className="port">
                Port
                <input
                  type="number"
                  {...register("port", { valueAsNumber: true })}
                />
              </label>
            </div>
            <label>
              Database
              <input {...register("database")} />
            </label>
            <div className="form-row">
              <label>
                Username
                <input autoComplete="off" {...register("username")} />
              </label>
              <label>
                Password
                <input
                  type="password"
                  autoComplete="new-password"
                  {...register("password")}
                  placeholder={existing ? "Leave blank to keep password" : ""}
                />
              </label>
            </div>
            <label className="check">
              <input type="checkbox" {...register("ssl")} /> Verify TLS
              certificate
            </label>
            <label className="check">
              <input type="checkbox" {...register("readOnly")} /> Read-only
              connection
            </label>
            <div className="callout">
              <ShieldCheck size={17} />
              <span>
                The destination must appear in the administrator’s exact host,
                port, and database allowlist.
              </span>
            </div>
            {Object.entries(errors).map(([k, e]) => (
              <p className="error" key={k}>
                {e?.message}
              </p>
            ))}
            <div className="modal-actions">
              <Button type="button" variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button disabled={isSubmitting}>
                {isSubmitting ? "Saving…" : "Save connection"}
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
