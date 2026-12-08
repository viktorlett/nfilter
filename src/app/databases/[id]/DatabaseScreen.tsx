"use client";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ActionModal } from "@/components/ActionModal";
import { ColumnsModal } from "@/components/ColumnsModal";
import { DataGrid } from "@/components/DataGrid";
import { FilterBuilder, SortBuilder, countConditions } from "@/components/FilterBuilder";
import { NewRecordModal } from "@/components/RecordForm";
import { toast } from "@/components/Toaster";
import { Button, ErrorText, Input, Modal, Select, Spinner, cx } from "@/components/ui";
import { api } from "@/lib/client";
import {
  emptyFilter,
  type CellValue,
  type DatabaseDetail,
  type DataRecord,
  type FilterGroup,
  type SortRule,
  type View,
} from "@/lib/types";

const PAGE_SIZES = [25, 50, 100, 250];

export function DatabaseScreen() {
  const { id } = useParams<{ id: string }>();
  const databaseId = Number(id);
  const router = useRouter();
  const searchParams = useSearchParams();
  const viewId = Number(searchParams.get("view")) || null;

  const [db, setDb] = useState<DatabaseDetail | null>(null);
  const [loadError, setLoadError] = useState("");
  const [filter, setFilter] = useState<FilterGroup>(emptyFilter());
  const [sorts, setSorts] = useState<SortRule[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [records, setRecords] = useState<DataRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [loadedKey, setLoadedKey] = useState("");
  const [queryError, setQueryError] = useState("");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [panel, setPanel] = useState<"filter" | "sort" | null>(null);
  const [modal, setModal] = useState<null | "row" | "columns" | "saveAs" | "rename" | "actions" | "needView">(null);
  const [reloadKey, setReloadKey] = useState(0);

  const loadDb = useCallback(
    () => api<DatabaseDetail>(`/api/databases/${databaseId}`).then(setDb, (e) => setLoadError(e.message)),
    [databaseId],
  );
  useEffect(() => {
    loadDb();
  }, [loadDb]);

  const view: View | null = useMemo(() => db?.views.find((v) => v.id === viewId) ?? null, [db, viewId]);

  // Load the view's filter whenever the active view (or its saved definition) changes.
  const viewSignature = !db ? null : view ? `${view.id}:${JSON.stringify([view.filter, view.sorts])}` : "all";
  const [loadedSignature, setLoadedSignature] = useState<string | null>(null);
  if (viewSignature !== loadedSignature) {
    setLoadedSignature(viewSignature);
    setFilter(view ? view.filter : emptyFilter());
    setSorts(view ? view.sorts : []);
    setPage(1);
    setSelected(new Set());
  }

  const dirty = useMemo(() => {
    const base = view ? { filter: view.filter, sorts: view.sorts } : { filter: emptyFilter(), sorts: [] };
    return JSON.stringify(base) !== JSON.stringify({ filter, sorts });
  }, [view, filter, sorts]);

  // Query rows (debounced so typing in a filter doesn't spam the server).
  const requestKey = JSON.stringify({ filter, sorts, page, pageSize, reloadKey, columns: db?.columns });
  const loading = loadedKey !== requestKey;
  useEffect(() => {
    if (!db) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const res = await api<{ records: DataRecord[]; total: number }>(`/api/databases/${databaseId}/records/query`, {
          method: "POST",
          json: { filter, sorts, page, pageSize },
        });
        if (cancelled) return;
        setRecords(res.records);
        setTotal(res.total);
        setQueryError("");
      } catch (e) {
        if (!cancelled) setQueryError((e as Error).message);
      } finally {
        if (!cancelled) setLoadedKey(requestKey);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [db, databaseId, filter, sorts, page, pageSize, requestKey]);

  const refresh = () => setReloadKey((k) => k + 1);
  const goToView = (id: number | null) => router.replace(id ? `/databases/${databaseId}?view=${id}` : `/databases/${databaseId}`);

  async function saveCell(recordId: number, key: string, value: CellValue | string) {
    try {
      await api(`/api/databases/${databaseId}/records/${recordId}`, { method: "PATCH", json: { data: { [key]: value } } });
      refresh();
      return true;
    } catch (e) {
      toast((e as Error).message, "error");
      return false;
    }
  }

  async function saveView() {
    if (!view) return;
    try {
      await api(`/api/views/${view.id}`, { method: "PATCH", json: { filter, sorts } });
      await loadDb();
      toast(`Saved “${view.name}”`, "success");
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  async function deleteSelected() {
    try {
      const { deleted } = await api<{ deleted: number }>(`/api/databases/${databaseId}/records/delete`, {
        method: "POST",
        json: { ids: [...selected] },
      });
      toast(`Deleted ${deleted} row(s)`, "success");
      setSelected(new Set());
      refresh();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  if (loadError) return <ErrorText>{loadError}</ErrorText>;
  if (!db) return <Spinner />;

  const conditions = countConditions(filter);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const exportHref =
    view && !dirty
      ? `/api/databases/${databaseId}/export?viewId=${view.id}`
      : `/api/databases/${databaseId}/export?filter=${encodeURIComponent(JSON.stringify(filter))}&sorts=${encodeURIComponent(
          JSON.stringify(sorts),
        )}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/" className="text-xs text-neutral-500 hover:text-neutral-800">
            ← Databases
          </Link>
          <h1 className="text-2xl font-bold tracking-tight">{db.name}</h1>
          {db.description && <p className="text-sm text-neutral-500">{db.description}</p>}
        </div>
        <div className="flex gap-2">
          <Link href={`/databases/${databaseId}/import`}>
            <Button>Import CSV</Button>
          </Link>
          <Button onClick={() => setModal("columns")}>Columns</Button>
          <Button variant="primary" onClick={() => setModal("row")}>
            + New row
          </Button>
        </div>
      </div>

      {/* View tabs */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-neutral-200">
        {[{ id: null as number | null, name: "All rows" }, ...db.views].map((v) => (
          <button
            key={v.id ?? "all"}
            type="button"
            onClick={() => goToView(v.id)}
            className={cx(
              "-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm",
              v.id === (view?.id ?? null)
                ? "border-neutral-900 font-medium text-neutral-900"
                : "border-transparent text-neutral-500 hover:text-neutral-800",
            )}
          >
            {v.name}
          </button>
        ))}
        <button
          type="button"
          className="px-2 py-2 text-sm text-neutral-400 hover:text-neutral-800"
          onClick={() => setModal("saveAs")}
          title="Save current filter as a new view"
        >
          + View
        </button>
      </div>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant={panel === "filter" || conditions ? "primary" : "secondary"} onClick={() => setPanel(panel === "filter" ? null : "filter")}>
          Filter{conditions ? ` · ${conditions}` : ""}
        </Button>
        <Button size="sm" variant={panel === "sort" || sorts.length ? "primary" : "secondary"} onClick={() => setPanel(panel === "sort" ? null : "sort")}>
          Sort{sorts.length ? ` · ${sorts.length}` : ""}
        </Button>
        <span className="text-sm text-neutral-500">
          {loading ? "Loading…" : `${total.toLocaleString()} ${total === 1 ? "row" : "rows"}`}
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {dirty && view && (
            <>
              <Button size="sm" variant="ghost" onClick={() => (setFilter(view.filter), setSorts(view.sorts))}>
                Reset
              </Button>
              <Button size="sm" onClick={saveView}>
                Save to “{view.name}”
              </Button>
            </>
          )}
          {dirty && (
            <Button size="sm" onClick={() => setModal("saveAs")}>
              Save as new view
            </Button>
          )}
          {view && !dirty && (
            <>
              <Button size="sm" variant="ghost" onClick={() => setModal("rename")}>
                Rename view
              </Button>
            </>
          )}
          {selected.size > 0 && (
            <Button size="sm" variant="danger" onClick={deleteSelected}>
              Delete {selected.size} selected
            </Button>
          )}
          <a href={exportHref}>
            <Button size="sm">Export CSV</Button>
          </a>
          <Button size="sm" variant="primary" onClick={() => setModal(view && !dirty ? "actions" : "needView")}>
            Actions ▸
          </Button>
        </div>
      </div>

      {panel && (
        <div className="rounded-lg border border-neutral-200 bg-white p-4">
          {panel === "filter" ? (
            <FilterBuilder columns={db.columns} value={filter} onChange={(f) => (setFilter(f), setPage(1))} />
          ) : (
            <SortBuilder columns={db.columns} value={sorts} onChange={(s) => (setSorts(s), setPage(1))} />
          )}
        </div>
      )}

      <ErrorText>{queryError}</ErrorText>
      <DataGrid
        columns={db.columns}
        records={records}
        selected={selected}
        onSelect={setSelected}
        onSave={saveCell}
        loading={loading}
      />

      <div className="flex items-center justify-between text-sm text-neutral-600">
        <div className="flex items-center gap-2">
          Rows per page
          <Select className="h-8 text-xs" value={pageSize} onChange={(e) => (setPageSize(Number(e.target.value)), setPage(1))}>
            {PAGE_SIZES.map((n) => (
              <option key={n}>{n}</option>
            ))}
          </Select>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            ← Prev
          </Button>
          Page {page} of {pages}
          <Button size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>
            Next →
          </Button>
        </div>
      </div>

      <NewRecordModal
        open={modal === "row"}
        onClose={() => setModal(null)}
        databaseId={databaseId}
        columns={db.columns}
        onCreated={() => (toast("Row added", "success"), refresh())}
      />
      <ColumnsModal open={modal === "columns"} onClose={() => setModal(null)} db={db} onChanged={() => (loadDb(), refresh())} />
      <ViewNameModal
        open={modal === "saveAs" || modal === "needView"}
        title={modal === "needView" ? "Save this filter as a view to run actions" : "Save as new view"}
        initial=""
        onClose={() => setModal(null)}
        onSave={async (name) => {
          const created = await api<View>(`/api/databases/${databaseId}/views`, { method: "POST", json: { name, filter, sorts } });
          const openActions = modal === "needView";
          await loadDb();
          goToView(created.id);
          toast(`Saved view “${name}”`, "success");
          setModal(openActions ? "actions" : null);
        }}
      />
      {view && (
        <ViewNameModal
          open={modal === "rename"}
          title="Rename view"
          initial={view.name}
          onClose={() => setModal(null)}
          onSave={async (name) => {
            await api(`/api/views/${view.id}`, { method: "PATCH", json: { name } });
            await loadDb();
            setModal(null);
          }}
          onDelete={async () => {
            await api(`/api/views/${view.id}`, { method: "DELETE" });
            await loadDb();
            goToView(null);
            setModal(null);
            toast(`Deleted view “${view.name}”`, "success");
          }}
        />
      )}
      {view && (
        <ActionModal
          open={modal === "actions"}
          onClose={() => setModal(null)}
          databaseId={databaseId}
          view={view}
          columns={db.columns}
          total={total}
          sample={records[0]}
        />
      )}
    </div>
  );
}

type ViewNameProps = {
  open: boolean;
  title: string;
  initial: string;
  onClose: () => void;
  onSave: (name: string) => Promise<void>;
  onDelete?: () => Promise<void>;
};

/** Mounted only while open, so its form state starts fresh every time. */
function ViewNameModal(props: ViewNameProps) {
  return props.open ? <ViewNameDialog {...props} /> : null;
}

function ViewNameDialog({ open, title, initial, onClose, onSave, onDelete }: ViewNameProps) {
  const [name, setName] = useState(initial);
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const submit = async () => {
    try {
      await onSave(name.trim());
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          {onDelete &&
            (confirmDelete ? (
              <Button variant="danger" className="mr-auto" onClick={() => onDelete().catch((e) => setError(e.message))}>
                Delete this view?
              </Button>
            ) : (
              <Button variant="ghost" className="mr-auto text-red-600" onClick={() => setConfirmDelete(true)}>
                Delete view
              </Button>
            ))}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!name.trim()} onClick={submit}>
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Input
          className="w-full"
          autoFocus
          placeholder="e.g. VIP customers in Hanoi"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && name.trim() && submit()}
        />
        <ErrorText>{error}</ErrorText>
      </div>
    </Modal>
  );
}
