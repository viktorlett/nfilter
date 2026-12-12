"use client";
import { normalizeUuid } from "@/lib/uuid";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActionModal } from "@/components/ActionModal";
import { ColumnsModal } from "@/components/ColumnsModal";
import { DeleteDatabaseModal } from "@/components/DeleteDatabaseModal";
import { DataGrid } from "@/components/DataGrid";
import { DatabaseTitle } from "@/components/DatabaseTitle";
import { FilterBuilder, SortBuilder, countConditions } from "@/components/FilterBuilder";
import { draftChanged, type FilterQuery } from "@/lib/filter-draft";
import { NewRecordModal } from "@/components/RecordForm";
import { ViewColumnModal } from "@/components/ViewColumnModal";
import { FormsModal } from "@/components/FormsModal";
import { ActionListModal } from "@/components/ActionListModal";
import { DeleteViewModal } from "@/components/DeleteViewModal";
import { NewViewModal } from "@/components/NewViewModal";
import { combineFilters, splitFilter, viewChain } from "@/lib/view-chain";
import { parseRowLimit } from "@/lib/row-scope";
import { cycleIndex } from "@/lib/menu";
import { toast } from "@/components/Toaster";
import { notifyDatabasesChanged } from "@/components/AppShell";
import { IconBolt, IconChevronDown, IconChevronLeft, IconColumns, IconDownload, IconFilter, IconForm, IconLock, IconPlus, IconSearch, IconSort, IconUpload } from "@/components/icons";
import { Button, Card, ErrorText, IconButton, Input, Modal, PillButton, PillTab, PillTabs, Select, Spinner } from "@/components/ui";
import { useI18n } from "@/i18n/client";
import { api } from "@/lib/client";
import {
  emptyFilter,
  MAX_ROW_LIMIT,
  type CellValue,
  type Column,
  type DatabaseDetail,
  type DataRecord,
  type FilterGroup,
  type SortRule,
  type View,
  type ActionRun,
} from "@/lib/types";
import { columnsForView, mergeViewData } from "@/lib/view-columns";

const PAGE_SIZES = [25, 50, 100, 250];

export function DatabaseScreen() {
  const { id } = useParams<{ id: string }>();
  // Ids are UUIDs; a malformed one in the URL still asks the API, which answers 400 and the screen shows the error.
  const databaseId = id.toLowerCase();
  const router = useRouter();
  const { t, n } = useI18n();
  const searchParams = useSearchParams();
  const viewId = normalizeUuid(searchParams.get("view"));
  // ?action=<id> opens a saved action (from the Outbox) in the Actions dialog.
  const actionId = normalizeUuid(searchParams.get("action"));
  const [draft, setDraft] = useState<ActionRun | null>(null);

  const [db, setDb] = useState<DatabaseDetail | null>(null);
  const [loadError, setLoadError] = useState("");
  const [filter, setFilter] = useState<FilterGroup>(emptyFilter());
  const [sorts, setSorts] = useState<SortRule[]>([]);
  // The view's row limit being edited (null: every row).
  const [limit, setLimit] = useState<number | null>(null);
  // What the filter panel edits. The grid keeps showing `filter`/`limit` until Search applies the draft.
  const [filterDraft, setFilterDraft] = useState<FilterQuery>({ filter: emptyFilter(), limit: null });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [records, setRecords] = useState<DataRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [totalCapped, setTotalCapped] = useState(false);
  const [counting, setCounting] = useState(false);
  // The filter the current total was counted for. Paging within the same filter doesn't recount.
  const countedFor = useRef("");
  const [loadedKey, setLoadedKey] = useState("");
  const [queryError, setQueryError] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [panel, setPanel] = useState<"filter" | "sort" | null>(null);
  const [modal, setModal] = useState<null | "row" | "columns" | "saveAs" | "rename" | "actions" | "needView" | "forms" | "actionList" | "deleteView" | "nextStep" | "deleteDatabase">(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [viewColumn, setViewColumn] = useState<Column | "new" | null>(null);

  useEffect(() => {
    if (!actionId) return;
    api<{ run: ActionRun }>(`/api/runs/${actionId}`).then(
      ({ run }) => {
        if (run.status !== "draft" || run.viewId !== viewId) return;
        setDraft(run);
        setModal("actions");
      },
      () => {},
    );
  }, [actionId, viewId]);

  const loadDb = useCallback(
    () => api<DatabaseDetail>(`/api/databases/${databaseId}`).then(setDb, (e) => setLoadError(e.message)),
    [databaseId],
  );
  useEffect(() => {
    loadDb();
  }, [loadDb]);

  // While a column index is being built in the background, keep checking until it is ready.
  const building = db?.columns.some((c) => c.indexStatus === "building") ?? false;
  useEffect(() => {
    if (!building) return;
    const timer = setInterval(loadDb, 2000);
    return () => clearInterval(timer);
  }, [building, loadDb]);

  const view: View | null = useMemo(() => db?.views.find((v) => v.id === viewId) ?? null, [db, viewId]);
  // While a view is open, its own columns come after the database's columns.
  const columns = useMemo(() => (db ? columnsForView(db.columns, view) : []), [db, view]);
  const viewQuery = view ? { viewId: view.id } : {};

  // Load the view's filter whenever the active view (or its saved definition) changes.
  const viewSignature = !db ? null : view ? `${view.id}:${JSON.stringify([view.filter, view.sorts, view.rowLimit])}` : "all";
  const [loadedSignature, setLoadedSignature] = useState<string | null>(null);
  if (viewSignature !== loadedSignature) {
    setLoadedSignature(viewSignature);
    setFilter(view ? view.filter : emptyFilter());
    setFilterDraft({ filter: view ? view.filter : emptyFilter(), limit: view?.rowLimit ?? null });
    setSorts(view ? view.sorts : []);
    setLimit(view?.rowLimit ?? null);
    setPage(1);
    setSelected(new Set());
  }

  const searchPending = draftChanged({ filter, limit }, filterDraft);
  /** Runs the query with the filter panel's draft. */
  const applySearch = () => {
    setFilter(filterDraft.filter);
    setLimit(filterDraft.limit);
    setPage(1);
  };

  const dirty = useMemo(() => {
    const base = view ? { filter: view.filter, sorts: view.sorts, limit: view.rowLimit } : { filter: emptyFilter(), sorts: [], limit: null };
    return JSON.stringify(base) !== JSON.stringify({ filter, sorts, limit });
  }, [view, filter, sorts, limit]);

  // Rows and their count are separate requests: rows show as soon as they arrive, and the count (which can
  // be slow on huge tables) fills in afterwards. Paging within the same filter doesn't recount.
  // With a row limit the sort order decides which rows count, so it is part of the count too.
  const countKey = JSON.stringify({ filter, limit, limitSorts: limit != null ? sorts : null, reloadKey, view: view?.id, columns: columns.map((c) => c.key) });
  const requestKey = JSON.stringify({ filter, sorts, limit, page, pageSize, reloadKey, view: view?.id, columns });
  const loading = loadedKey !== requestKey;
  useEffect(() => {
    if (!db) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const needCount = countedFor.current !== countKey;
      if (needCount) {
        countedFor.current = countKey;
        setCounting(true);
        api<{ total: number; totalCapped: boolean }>(`/api/databases/${databaseId}/records/query`, {
          method: "POST",
          json: { filter, sorts, limit, countOnly: true, ...viewQuery },
        }).then(
          (res) => {
            if (countedFor.current !== countKey) return; // the filter changed again meanwhile
            setTotal(res.total);
            setTotalCapped(res.totalCapped);
            setCounting(false);
          },
          () => setCounting(false),
        );
      }
      try {
        const res = await api<{ records: DataRecord[] }>(`/api/databases/${databaseId}/records/query`, {
          method: "POST",
          json: { filter, sorts, limit, page, pageSize, includeTotal: false, ...viewQuery },
        });
        if (cancelled) return;
        setRecords(res.records.map(mergeViewData));
        setQueryError("");
      } catch (e) {
        if (!cancelled) setQueryError((e as Error).message);
      } finally {
        if (!cancelled) setLoadedKey(requestKey);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // viewQuery follows view, which requestKey covers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, databaseId, filter, sorts, page, pageSize, requestKey, countKey]);

  const refresh = () => setReloadKey((k) => k + 1);
  const goToView = (id: string | null) => router.replace(id ? `/databases/${databaseId}?view=${id}` : `/databases/${databaseId}`);

  async function saveCell(recordId: string, key: string, value: CellValue | string) {
    try {
      if (view?.columns.some((c) => c.key === key)) {
        await api(`/api/views/${view.id}/cells`, { method: "PUT", json: { cells: [{ recordId, columnKey: key, value }] } });
      } else {
        await api(`/api/databases/${databaseId}/records/${recordId}`, { method: "PATCH", json: { data: { [key]: value } } });
      }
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
      await api(`/api/views/${view.id}`, { method: "PATCH", json: { filter, sorts, rowLimit: limit } });
      await loadDb();
      toast(t("database.savedView", { name: view.name }), "success");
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
      toast(t("database.deletedRows", { count: deleted }), "success");
      setSelected(new Set());
      refresh();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  if (loadError) return <ErrorText>{loadError}</ErrorText>;
  if (!db) return <Spinner />;

  const conditions = countConditions(filter);
  const chain = view ? viewChain(db.views, view.id) : { chain: [], more: false };
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const hasNext = totalCapped || counting ? records.length === pageSize : page < pages;
  const unsaved = `filter=${encodeURIComponent(JSON.stringify(filter))}&sorts=${encodeURIComponent(JSON.stringify(sorts))}&limit=${limit ?? ""}`;
  const exportHref = view
    ? `/api/databases/${databaseId}/export?viewId=${view.id}${dirty ? `&${unsaved}` : ""}`
    : `/api/databases/${databaseId}/export?${unsaved}`;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4 pt-1">
        <div className="min-w-0">
          <Link href="/" className="mb-1 inline-flex items-center gap-1 text-xs font-semibold text-ink-muted hover:text-ink">
            <IconChevronLeft size={14} />
            {t("nav.databases")}
          </Link>
          <DatabaseTitle
            databaseId={databaseId}
            name={db.name}
            description={db.description}
            onSaved={(meta) => {
              setDb((d) => (d ? { ...d, ...meta } : d));
              notifyDatabasesChanged();
            }}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/databases/${databaseId}/import`} tabIndex={-1}>
            <Button>
              <IconUpload size={15} />
              {t("database.importCsv")}
            </Button>
          </Link>
          <Button onClick={() => setModal("columns")}>
            <IconColumns size={15} />
            {t("database.columns")}
          </Button>
          <Button variant="primary" onClick={() => setModal("row")}>
            <IconPlus size={16} />
            {t("database.newRow")}
          </Button>
          <Button variant="ghost" className="text-rose-700 hover:bg-rose-50" onClick={() => setModal("deleteDatabase")}>
            {t("deleteDatabase.button")}
          </Button>
        </div>
      </div>

      {/* Saved views as pill tabs */}
      <div className="flex flex-wrap items-center gap-2">
        <PillTabs label={t("database.views")} className="max-w-full">
          {[{ id: null as string | null, name: t("database.allRows") }, ...db.views].map((v) => (
            <PillTab key={v.id ?? "all"} active={v.id === (view?.id ?? null)} onClick={() => goToView(v.id)}>
              {v.name}
              {"rowLimit" in v && v.rowLimit != null && (
                <span className="ml-1.5 rounded-full bg-accent/10 px-1.5 text-[11px] font-semibold text-accent-strong tabular-nums">{t("rowLimit.chip", { count: n(v.rowLimit) })}</span>
              )}
            </PillTab>
          ))}
        </PillTabs>
        <IconButton label={t("database.newViewTitle")} onClick={() => setModal("saveAs")} className="bg-surface shadow-pill">
          <IconPlus />
        </IconButton>
      </div>
      {chain.chain.length > 1 && (
        <nav aria-label={t("viewSteps.path")} className="-mt-2 flex flex-wrap items-center gap-1 text-xs text-ink-muted">
          <span className="font-semibold">{t("viewSteps.path")}:</span>
          <button type="button" className="rounded-full px-1.5 py-0.5 hover:bg-surface hover:text-ink" onClick={() => goToView(null)}>
            {t("database.allRows")}
          </button>
          {chain.more && <span aria-hidden>› …</span>}
          {chain.chain.map((v, i) => (
            <span key={v.id} className="flex items-center gap-1">
              <span aria-hidden>›</span>
              {i === chain.chain.length - 1 ? (
                <span aria-current="page" className="rounded-full bg-surface px-2 py-0.5 font-semibold text-ink shadow-pill">
                  {v.name}
                </span>
              ) : (
                <button type="button" className="rounded-full px-1.5 py-0.5 hover:bg-surface hover:text-ink" onClick={() => goToView(v.id)}>
                  {v.name}
                </button>
              )}
            </span>
          ))}
        </nav>
      )}

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <PillButton active={panel === "filter" || conditions > 0} onClick={() => setPanel(panel === "filter" ? null : "filter")} aria-expanded={panel === "filter"}>
          <IconFilter size={14} />
          {t("database.filter")}
          {conditions > 0 && <span className="rounded-full bg-surface/20 px-1.5 tabular-nums">{n(conditions)}</span>}
        </PillButton>
        <PillButton active={panel === "sort" || sorts.length > 0} onClick={() => setPanel(panel === "sort" ? null : "sort")} aria-expanded={panel === "sort"}>
          <IconSort size={14} />
          {t("database.sort")}
          {sorts.length > 0 && <span className="rounded-full bg-surface/20 px-1.5 tabular-nums">{n(sorts.length)}</span>}
        </PillButton>
        {view && (
          <PillButton active={view.forms.length > 0} onClick={() => setModal("forms")}>
            <IconForm size={14} />
            {t("forms.button")}
            {view.forms.length > 0 && <span className="rounded-full bg-surface/20 px-1.5 tabular-nums">{n(view.forms.length)}</span>}
          </PillButton>
        )}
        <span className="px-1 text-sm font-medium text-ink-muted" aria-live="polite">
          {loading
            ? t("common.loading")
            : counting
              ? t("database.counting")
              : totalCapped
                ? t("counts.rowsCapped", { count: total })
                : t("counts.rows", { count: total })}
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {dirty && view && (
            <>
              <Button size="sm" variant="ghost" onClick={() => (setFilter(view.filter), setSorts(view.sorts), setLimit(view.rowLimit), setFilterDraft({ filter: view.filter, limit: view.rowLimit }))}>
                {t("database.reset")}
              </Button>
              <Button size="sm" onClick={saveView}>
                {t("database.saveTo", { name: view.name })}
              </Button>
            </>
          )}
          {dirty && (
            <Button size="sm" onClick={() => setModal("saveAs")}>
              {t("database.saveAsNew")}
            </Button>
          )}
          {selected.size > 0 && (
            <Button size="sm" variant="danger" onClick={deleteSelected}>
              {t("database.deleteSelected", { count: selected.size })}
            </Button>
          )}
          <a href={exportHref} tabIndex={-1}>
            <Button size="sm">
              <IconDownload size={14} />
              {t("database.exportCsv")}
            </Button>
          </a>
          <ActionsButton
            onActions={() => setModal(view && !dirty ? "actions" : "needView")}
            onList={view ? () => setModal("actionList") : undefined}
            onNextStep={view ? () => setModal("nextStep") : undefined}
            onRename={view ? () => setModal("rename") : undefined}
            onDelete={view ? () => setModal("deleteView") : undefined}
          />
        </div>
      </div>

      {panel && (
        <Card className="p-5">
          {panel === "filter" ? (
            <div className="space-y-4">
              <StepFilter
                columns={columns}
                view={view}
                chain={chain}
                filter={filterDraft.filter}
                onChange={(f) => setFilterDraft((d) => ({ ...d, filter: f }))}
              />
              <RowLimitField key={`${view?.id ?? "all"}:${filterDraft.limit}`} value={filterDraft.limit} onChange={(n) => setFilterDraft((d) => ({ ...d, limit: n }))} />
              <div className="flex items-center gap-3 border-t border-line pt-4">
                <Button variant="primary" disabled={!searchPending} onClick={applySearch}>
                  <IconSearch size={15} />
                  {t("filter.search")}
                </Button>
                {searchPending && <span className="text-xs text-ink-muted">{t("filter.searchPending")}</span>}
              </div>
            </div>
          ) : (
            <SortBuilder columns={columns} value={sorts} onChange={(s) => (setSorts(s), setPage(1))} />
          )}
        </Card>
      )}

      <ErrorText>{queryError}</ErrorText>
      <DataGrid
        columns={columns}
        records={records}
        selected={selected}
        onSelect={setSelected}
        onSave={saveCell}
        loading={loading}
        onAddColumn={view ? () => setViewColumn("new") : undefined}
        onEditColumn={setViewColumn}
      />

      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-ink-muted">
        <label className="flex items-center gap-2">
          {t("database.rowsPerPage")}
          <Select className="h-8 rounded-full text-xs" value={pageSize} onChange={(e) => (setPageSize(Number(e.target.value)), setPage(1))}>
            {PAGE_SIZES.map((size) => (
              <option key={size} value={size}>
                {n(size)}
              </option>
            ))}
          </Select>
        </label>
        <div className="flex items-center gap-2">
          <Button size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            {t("common.prev")}
          </Button>
          <span className="px-1 font-medium tabular-nums">
            {totalCapped || counting ? t("database.page", { page }) : t("database.pageOf", { page, pages })}
          </span>
          <Button size="sm" disabled={!hasNext} onClick={() => setPage(page + 1)}>
            {t("common.next")}
          </Button>
        </div>
      </div>

      <NewRecordModal
        open={modal === "row"}
        onClose={() => setModal(null)}
        databaseId={databaseId}
        columns={db.columns}
        onCreated={() => (toast(t("database.rowAdded"), "success"), refresh())}
      />
      <ColumnsModal
        open={modal === "columns"}
        onClose={() => setModal(null)}
        db={db}
        onChanged={() => (loadDb(), refresh())}
        onDeleteDatabase={() => setModal("deleteDatabase")}
      />
      {modal === "deleteDatabase" && (
        <DeleteDatabaseModal
          database={db}
          onClose={() => setModal(null)}
          onDeleted={() => {
            notifyDatabasesChanged();
            router.push("/");
          }}
        />
      )}
      <NewViewModal
        open={modal === "saveAs" || modal === "needView" || modal === "nextStep"}
        title={modal === "needView" ? t("database.needViewTitle") : modal === "nextStep" ? t("viewSteps.title") : t("database.saveAsTitle")}
        databaseId={databaseId}
        view={view}
        filter={modal === "nextStep" && view ? view.filter : filter}
        sorts={modal === "nextStep" && view ? view.sorts : sorts}
        limit={modal === "nextStep" && view ? view.rowLimit : limit}
        onClose={() => setModal(null)}
        onCreated={async (created) => {
          const openActions = modal === "needView";
          await loadDb();
          goToView(created.id);
          // The new step opens with its filter panel, ready for the next decision.
          if (created.parentFilter) setPanel("filter");
          toast(t("database.createdView", { name: created.name }), "success");
          setModal(openActions ? "actions" : null);
        }}
      />
      {view && (
        <ViewNameModal
          open={modal === "rename"}
          title={t("database.renameTitle")}
          initial={view.name}
          onClose={() => setModal(null)}
          onSave={async (name) => {
            await api(`/api/views/${view.id}`, { method: "PATCH", json: { name } });
            await loadDb();
            setModal(null);
          }}
        />
      )}
      {view && modal === "deleteView" && (
        <DeleteViewModal
          view={view}
          onClose={() => setModal(null)}
          onDeleted={async () => {
            setModal(null);
            goToView(null);
            await loadDb();
            notifyDatabasesChanged();
            toast(t("database.deletedView", { name: view.name }), "success");
          }}
        />
      )}
      {view && (
        <ViewColumnModal target={viewColumn} view={view} onClose={() => setViewColumn(null)} onChanged={() => (loadDb(), refresh())} />
      )}
      {view && (
        <FormsModal open={modal === "forms"} onClose={() => setModal(null)} view={view} columns={columns} sample={records[0]} onChanged={() => (loadDb(), refresh())} />
      )}
      {view && (
        <ActionListModal
          open={modal === "actionList"}
          onClose={() => setModal(null)}
          view={view}
          columns={columns}
          total={total}
          totalCapped={totalCapped}
          sample={records[0]}
          path={chain.chain.slice(0, -1).map((v) => v.name)}
          onEdit={(d) => {
            setDraft(d);
            setModal("actions");
          }}
        />
      )}
      {view && (
        <ActionModal
          open={modal === "actions"}
          onClose={() => {
            setModal(null);
            if (draft) {
              setDraft(null);
              goToView(viewId);
            }
          }}
          draft={draft}
          databaseId={databaseId}
          view={view}
          columns={columns}
          total={total}
          totalCapped={totalCapped}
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
};

/** Mounted only while open, so its form state starts fresh every time. */
function ViewNameModal(props: ViewNameProps) {
  return props.open ? <ViewNameDialog {...props} /> : null;
}

function ViewNameDialog({ open, title, initial, onClose, onSave }: ViewNameProps) {
  const { t } = useI18n();
  const [name, setName] = useState(initial);
  const [error, setError] = useState("");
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
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button variant="primary" disabled={!name.trim()} onClick={submit}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Input
          className="w-full"
          autoFocus
          placeholder={t("database.viewNamePlaceholder")}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && name.trim() && submit()}
        />
        <ErrorText>{error}</ErrorText>
      </div>
    </Modal>
  );
}

/**
 * The Actions button: a click opens the Actions dialog; the arrow beside it opens a menu for the selected view
 * with "Action list", "New step from this view", "Rename view" and "Delete view" (click, Enter/Space or ↓; ↑/↓ move, Esc closes).
 */
function ActionsButton({
  onActions,
  onList,
  onNextStep,
  onRename,
  onDelete,
}: {
  onActions: () => void;
  onList?: () => void;
  onNextStep?: () => void;
  onRename?: () => void;
  onDelete?: () => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  // A click anywhere else closes the menu (Safari doesn't focus buttons on click, so blur alone isn't enough).
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);
  if (!onList) {
    return (
      <Button size="sm" variant="primary" onClick={onActions}>
        <IconBolt size={14} />
        {t("database.actions")}
      </Button>
    );
  }
  const entries = [
    { key: "list", label: t("actionList.menuItem"), run: onList },
    ...(onNextStep ? [{ key: "step", label: t("viewSteps.menuItem"), run: onNextStep, divider: true }] : []),
    ...(onRename ? [{ key: "rename", label: t("database.renameView"), run: onRename, divider: !onNextStep }] : []),
    ...(onDelete ? [{ key: "delete", label: t("database.deleteView"), run: onDelete, danger: true }] : []),
  ];
  const focusItem = (delta: number) => {
    const current = items.current.findIndex((el) => el === document.activeElement);
    items.current[cycleIndex(current, delta, entries.length)]?.focus();
  };
  return (
    <div
      ref={box}
      className="relative flex"
      onKeyDown={(e) => {
        if (e.key === "Escape") setOpen(false);
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          const delta = e.key === "ArrowDown" ? 1 : -1;
          if (open) focusItem(delta);
          else {
            setOpen(true);
            requestAnimationFrame(() => focusItem(delta));
          }
        }
      }}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOpen(false)}
    >
      <Button size="sm" variant="primary" className="rounded-r-none pr-2.5" onClick={onActions}>
        <IconBolt size={14} />
        {t("database.actions")}
      </Button>
      <Button
        size="sm"
        variant="primary"
        className="rounded-l-none border-l border-white/30 px-2"
        aria-label={t("actionList.menu")}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <IconChevronDown size={14} />
      </Button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-30 pt-1.5">
          <div className="min-w-44 rounded-2xl bg-surface p-1.5 shadow-pop ring-1 ring-line">
            {entries.map((item, i) => (
              <div key={item.key}>
                {"divider" in item && item.divider && <div role="separator" className="my-1 border-t border-line" />}
                <button
                  type="button"
                  ref={(el) => {
                    items.current[i] = el;
                  }}
                  role="menuitem"
                  className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-semibold focus:outline-none ${
                    "danger" in item && item.danger ? "text-red-600 hover:bg-rose-50 focus:bg-rose-50" : "text-ink hover:bg-surface-muted focus:bg-surface-muted"
                  }`}
                  onClick={() => {
                    setOpen(false);
                    item.run();
                  }}
                >
                  {item.label}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * The filter editor. For a step view, the conditions inherited from the earlier steps are shown locked (and
 * collapsible) above this step's own conditions, which are the only ones that can change.
 */
function StepFilter({
  columns,
  view,
  chain,
  filter,
  onChange,
}: {
  columns: Column[];
  view: View | null;
  chain: { chain: { id: string; name: string }[] };
  filter: FilterGroup;
  onChange: (f: FilterGroup) => void;
}) {
  const { t } = useI18n();
  const { inherited, step } = splitFilter(filter, view?.parentFilter);
  if (!inherited) return <FilterBuilder columns={columns} value={filter} onChange={onChange} />;
  const earlier = chain.chain.slice(0, -1).map((v) => v.name);
  return (
    <div className="space-y-4">
      <details className="group rounded-2xl bg-surface-muted px-4 py-3" open>
        <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-semibold text-ink">
          <IconLock size={14} />
          {earlier.length ? t("viewSteps.inheritedFrom", { names: earlier.join(" › ") }) : t("viewSteps.inherited")}
          <span className="ml-auto text-xs font-normal text-ink-muted">{t("viewSteps.locked")}</span>
        </summary>
        <fieldset disabled className="mt-3 opacity-70">
          {inherited.children.length ? (
            <FilterBuilder columns={columns} value={inherited} onChange={() => {}} />
          ) : (
            <p className="text-sm text-ink-muted">{t("viewSteps.inheritedEmpty")}</p>
          )}
        </fieldset>
        {view?.parentScope?.limit != null && (
          <p className="mt-2 text-xs font-semibold text-ink-muted">{t("rowLimit.inherited", { count: view.parentScope.limit.toLocaleString() })}</p>
        )}
      </details>
      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-accent-strong">{t("viewSteps.thisStep")}</p>
        <FilterBuilder columns={columns} value={step} onChange={(s) => onChange(combineFilters(inherited, s))} />
      </div>
    </div>
  );
}

/** "Show only the first [N] rows": the view's row limit, typed in the filter panel. Empty for every row. */
function RowLimitField({ value, onChange }: { value: number | null; onChange: (n: number | null) => void }) {
  const { t } = useI18n();
  const [text, setText] = useState(value == null ? "" : String(value));
  const parsed = parseRowLimit(text);
  const commit = () => parsed.ok && parsed.value !== value && onChange(parsed.value);
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4 text-sm">
      <label htmlFor="row-limit" className="font-semibold text-ink">
        {t("rowLimit.label")}
      </label>
      <span className="text-ink-muted">{t("rowLimit.before")}</span>
      <Input
        id="row-limit"
        inputMode="numeric"
        className="w-28"
        placeholder={t("rowLimit.placeholder")}
        value={text}
        aria-invalid={!parsed.ok}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && commit()}
      />
      <span className="text-ink-muted">{t("rowLimit.after")}</span>
      {value != null && (
        <Button size="sm" variant="ghost" onClick={() => (setText(""), onChange(null))}>
          {t("rowLimit.clear")}
        </Button>
      )}
      {!parsed.ok && <span className="w-full text-xs text-red-600">{t("rowLimit.invalid", { max: MAX_ROW_LIMIT.toLocaleString() })}</span>}
      {parsed.ok && <span className="w-full text-xs text-ink-muted">{t("rowLimit.hint")}</span>}
    </div>
  );
}
