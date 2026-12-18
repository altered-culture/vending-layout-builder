import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Machine from "./Machine.jsx";
import Editor, { NEW_LOCKER } from "./Editor.jsx";
import Preview from "./Preview.jsx";
import GrabSetup from "./GrabSetup.jsx";
import ItemList from "./ItemList.jsx";
import useDragMove from "./useDragMove.js";
import ProductsPanel from "./ProductsPanel.jsx";
import TeamPanel from "./TeamPanel.jsx";
import DashboardImport from "./DashboardImport.jsx";
import { getTeam, leaveTeam, setTeam, syncTeam } from "./team.js";
import { bootProducts, deleteProduct, draftPatch, isStandard, listProducts, mergeBackup, mergeMany, placementsOf, productKey, putProducts } from "./products.js";
import { demoLayout } from "./demo.js";
import { downloadJson } from "./download.js";
import {
  APP_ID, COLS, ROWS, addLocker, capacity, checkSpan, defaultLabels, deleteLocker, label, machineTitle, minMaxError,
  moveToLocker, movePlacement, newLayout, parseLayout, parseQty, removePlacement, swapPlacements, renameLocker, slug, uid, upsertPlacement, widthFor,
} from "./layout.js";
import { bootLibrary, deleteMachine, listMachines, makeRecord, saveMachine, setActiveId } from "./storage.js";
import Icon, { LogoMark } from "./Icon.jsx";

function draftFrom(p) {
  return {
    id: p.id, isNew: false, sku: p.sku, name: p.name, description: p.description || "", image: p.image, link: p.link,
    source: p.source, type: p.type, positions: p.type === "double" ? p.width : 2, row: p.row, col: p.col,
    lockerId: p.lockerId, min: p.min == null ? "" : String(p.min), max: p.max == null ? "" : String(p.max),
  };
}

function blankDraft(extra) {
  return {
    id: uid(), isNew: true, sku: "", name: "", description: "", image: null, link: "", source: "manual", type: "single",
    positions: 2, row: null, col: null, lockerId: null, min: "", max: "", ...extra,
  };
}

function Dialog({ ask, onClose }) {
  const [value, setValue] = useState(ask.input ?? "");
  const submit = (e) => {
    e?.preventDefault();
    onClose();
    ask.onOk(value);
  };
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label={ask.title} onClick={onClose}>
      <form className="modal-card ask" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h2>{ask.title}</h2>
        {ask.message && <p>{ask.message}</p>}
        {ask.input !== undefined && (
          <label className="field">
            <input autoFocus value={value} onChange={(e) => setValue(e.target.value)} />
          </label>
        )}
        <div className="modal-actions end">
          <button type="button" className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className={`btn ${ask.danger ? "danger" : "primary"}`} data-testid="dialog-ok">
            {ask.ok}
          </button>
        </div>
      </form>
    </div>
  );
}

export default function App() {
  const [machines, setMachines] = useState([]); // [{ id, layout, updatedAt }]
  const [activeId, setActive] = useState(null);
  const [layout, setLayout] = useState(newLayout);
  const [ready, setReady] = useState(false);
  const [view, setView] = useState("edit");
  const [draft, setDraft] = useState(null);
  const [picking, setPicking] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [storageError, setStorageError] = useState(null);
  const [ask, setAsk] = useState(null);
  const [products, setProducts] = useState([]);
  const [productsOpen, setProductsOpen] = useState(false);
  const productsRef = useRef([]);
  const importRef = useRef(null);
  const loadedRef = useRef(null); // layout object as loaded from storage (skip autosaving it)
  const pendingRef = useRef(null);
  const timerRef = useRef(null);
  // team sharing
  const [team, setTeamState] = useState(getTeam);
  const [teamStatus, setTeamStatus] = useState({ state: "idle" });
  const [teamOpen, setTeamOpen] = useState(false);
  const [dashOpen, setDashOpen] = useState(false);
  const teamRef = useRef(team);
  teamRef.current = team;
  const activeIdRef = useRef(null);
  activeIdRef.current = activeId;
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const committedRef = useRef(null); // the active machine's layout as last written to storage
  const syncingRef = useRef(false);
  const syncAgainRef = useRef(false);
  const syncTimerRef = useRef(null);
  const runSyncRef = useRef(null);

  // ---------- library / autosave ----------
  useEffect(() => {
    bootLibrary()
      .then(({ machines, active }) => {
        setMachines(machines);
        setActive(active.id);
        loadedRef.current = committedRef.current = active.layout;
        setLayout(active.layout);
        setReady(true);
        bootProducts(machines).then(applyProducts).catch(() => {});
      })
      .catch(() => {
        setStorageError("This browser blocked local storage (private mode?), so machines won't be saved. Use Export JSON to keep a copy.");
        const rec = makeRecord();
        setMachines([rec]);
        setActive(rec.id);
        setReady(true);
      });
  }, []);

  // ---------- saved products ----------
  function applyProducts(list) {
    productsRef.current = list;
    setProducts(list);
  }

  function remember(items, opts) {
    const r = mergeMany(productsRef.current, items, opts);
    if (!r.changed.length) return;
    applyProducts(r.products);
    putProducts(r.changed).catch(() => {});
  }

  function toggleStandard(prod, customer, on) {
    remember([{ p: prod, customer, standard: on }], { keepExisting: true });
  }

  function forgetProduct(prod) {
    setAsk({
      title: "Remove from saved products?",
      message: `"${prod.name || prod.sku}" will no longer be offered when adding products. Machines that already use it keep it.`,
      ok: "Remove",
      danger: true,
      onOk: () => {
        deleteProduct(prod.key).catch(() => {});
        applyProducts(productsRef.current.filter((p) => p.key !== prod.key));
      },
    });
  }

  function placeProduct(prod) {
    setProductsOpen(false);
    setSaveError(null);
    setDraft(blankDraft(draftPatch(prod)));
    setPicking(true);
  }

  const stdKeys = useMemo(
    () => new Set(products.filter((p) => isStandard(p, layout.customer)).map((p) => p.key)),
    [products, layout.customer]
  );
  const isStd = (p) => stdKeys.has(productKey(p));

  const flush = useCallback(async () => {
    clearTimeout(timerRef.current);
    const rec = pendingRef.current;
    if (!rec) return;
    pendingRef.current = null;
    try {
      await saveMachine(rec);
      if (rec.id === activeIdRef.current && !pendingRef.current) committedRef.current = rec.layout;
      setStorageError(null);
    } catch (e) {
      setStorageError(
        e?.name === "QuotaExceededError"
          ? "Browser storage is full, so the latest change isn't saved. Export JSON, then delete old machines or photos."
          : "Couldn't save to this browser's storage. Export JSON to keep a copy."
      );
    }
  }, []);

  useEffect(() => {
    if (!ready || !activeId || layout === loadedRef.current) return;
    const rec = { id: activeId, layout, updatedAt: new Date().toISOString(), updatedBy: teamRef.current?.name || "" };
    pendingRef.current = rec;
    setMachines((ms) => ms.map((m) => (m.id === activeId ? rec : m)));
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(flush, 400);
  }, [layout, activeId, ready, flush]);

  useEffect(() => {
    const onHide = () => document.visibilityState === "hidden" && flush();
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", flush);
    };
  }, [flush]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), notice.kind === "error" ? 9000 : 4000);
    return () => clearTimeout(t);
  }, [notice]);

  const closeEditor = () => {
    setDraft(null);
    setPicking(false);
    setSaveError(null);
  };

  async function openMachine(rec) {
    await flush();
    closeEditor();
    loadedRef.current = committedRef.current = layoutRef.current = rec.layout;
    setLayout(rec.layout);
    setActive(rec.id);
    setActiveId(rec.id);
  }

  async function addMachine(lay, message) {
    await flush();
    const rec = { ...makeRecord(lay), updatedBy: teamRef.current?.name || "" };
    try {
      await saveMachine(rec);
    } catch {}
    setMachines((ms) => [...ms, rec]);
    await openMachine(rec);
    if (message) setNotice({ kind: "ok", text: message });
    return rec;
  }

  function switchTo(id) {
    const rec = machines.find((m) => m.id === id);
    if (rec && id !== activeId) openMachine(rec);
  }

  const newMachine = () => addMachine(newLayout(), "New blank machine created.");
  const loadDemo = () => addMachine(demoLayout(), "Demo machine added to your list.");

  function duplicateMachine() {
    const copy = structuredClone(layout);
    copy.machine = `${layout.machine || "Untitled machine"} (copy)`;
    copy.updatedAt = new Date().toISOString();
    addMachine(copy, `Duplicated as "${machineTitle(copy)}".`);
  }

  function removeMachine() {
    setAsk({
      title: "Delete this machine?",
      message: `"${machineTitle(layout)}" and its ${layout.placements.length} product${layout.placements.length === 1 ? "" : "s"} will be removed from this browser. This can't be undone.`,
      ok: "Delete",
      danger: true,
      onOk: async () => {
        clearTimeout(timerRef.current);
        pendingRef.current = null;
        const gone = activeId;
        try {
          await deleteMachine(gone);
        } catch {}
        const rest = machines.filter((m) => m.id !== gone);
        setMachines(rest);
        if (rest.length) await openMachine(rest[0]);
        else await addMachine(newLayout());
        setNotice({ kind: "ok", text: "Machine deleted." });
      },
    });
  }

  // ---------- team sharing ----------
  function scheduleSync(ms = 4000) {
    if (!teamRef.current) return;
    clearTimeout(syncTimerRef.current);
    syncTimerRef.current = setTimeout(() => runSyncRef.current?.(), ms);
  }

  async function runSync() {
    const cfg = teamRef.current;
    if (!cfg) return;
    if (syncingRef.current) {
      syncAgainRef.current = true;
      return;
    }
    syncingRef.current = true;
    clearTimeout(syncTimerRef.current);
    setTeamStatus((s) => ({ ...s, state: "syncing" }));
    let removedActive = false;
    try {
      await flush();
      const out = await syncTeam(cfg, {
        // never swap out the machine on screen while it has unsaved edits
        canReplace: (id) => id !== activeIdRef.current || (!pendingRef.current && layoutRef.current === committedRef.current),
        replaced: (rec) => {
          if (rec.id !== activeIdRef.current) return;
          loadedRef.current = committedRef.current = layoutRef.current = rec.layout;
          setLayout(rec.layout);
        },
        removed: (id) => {
          if (id === activeIdRef.current) removedActive = true;
        },
      });
      if (teamRef.current !== cfg) return; // stopped sharing meanwhile
      if (out.machines || out.conflicts.length) {
        const list = await listMachines();
        setMachines(list.map((r) => (pendingRef.current?.id === r.id ? pendingRef.current : r)));
        if (removedActive) {
          if (list.length) await openMachine(list[0]);
          else await addMachine(newLayout());
          setNotice({ kind: "warn", text: "A teammate deleted the machine you had open." });
        }
      }
      if (out.products) applyProducts(await listProducts());
      if (out.conflicts.length) {
        const c = out.conflicts[0];
        setNotice({
          kind: "warn",
          text: `${c.by || "A teammate"} changed "${c.title}" while you were editing it. Their version is kept; yours is saved as "${c.copy}".${out.conflicts.length > 1 ? ` (${out.conflicts.length} machines)` : ""}`,
        });
      }
      if (out.again) syncAgainRef.current = true;
      setTeamStatus({ state: "ok", at: Date.now() });
    } catch (e) {
      setTeamStatus({ state: "error", message: e.message, code: e.code });
    } finally {
      syncingRef.current = false;
      if (syncAgainRef.current) {
        syncAgainRef.current = false;
        scheduleSync(2000);
      }
    }
  }
  runSyncRef.current = runSync;

  useEffect(() => {
    if (!ready || !team) return;
    runSyncRef.current();
    const tick = setInterval(() => document.visibilityState === "visible" && runSyncRef.current(), 30000);
    const onShow = () => document.visibilityState === "visible" && runSyncRef.current();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      clearInterval(tick);
      clearTimeout(syncTimerRef.current);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [ready, team]);

  // something changed here: share it a few seconds after the last edit
  useEffect(() => {
    if (ready) scheduleSync();
  }, [machines, products, ready]);

  function connectTeam(cfg) {
    setTeam(cfg);
    setTeamState(cfg);
    setTeamOpen(false);
    setNotice({ kind: "ok", text: "Team sharing is on. Sharing your machines now…" });
  }

  function renameInTeam(name) {
    const cfg = { ...teamRef.current, name };
    setTeam(cfg);
    setTeamState(cfg);
  }

  function stopSharing() {
    setAsk({
      title: "Stop sharing on this device?",
      message: "Your machines stay in this browser but stop syncing with the team. The team's copies aren't deleted.",
      ok: "Stop sharing",
      danger: true,
      onOk: () => {
        leaveTeam();
        setTeamState(null);
        setTeamStatus({ state: "idle" });
        setTeamOpen(false);
      },
    });
  }

  const teamLabel = !team
    ? "Team sharing"
    : teamStatus.state === "syncing"
      ? "Syncing…"
      : teamStatus.state === "error"
        ? "Sync problem"
        : "Team · synced";

  // ---------- editing ----------
  const patch = (p) => setLayout((l) => ({ ...l, ...p, updatedAt: new Date().toISOString() }));
  const cap = useMemo(() => capacity(layout), [layout]);

  const highlight = useMemo(() => {
    if (!draft || draft.type === "locker" || draft.row == null || draft.col == null) return null;
    const width = widthFor(draft.type, draft.positions);
    return { row: draft.row, col: draft.col, width, ok: checkSpan(layout, draft.row, draft.col, width, draft.id).ok };
  }, [draft, layout]);

  const spanError = useMemo(() => {
    if (!draft || draft.type === "locker" || draft.row == null || draft.col == null) return null;
    const r = checkSpan(layout, draft.row, draft.col, widthFor(draft.type, draft.positions), draft.id);
    return r.ok ? null : r.reason;
  }, [draft, layout]);

  const changeDraft = useCallback((p) => {
    setSaveError(null);
    setDraft((d) => d && { ...d, ...p });
  }, []);

  function onCell(row, col) {
    if (draft && draft.type !== "locker" && (picking || draft.row == null)) {
      changeDraft({ row, col });
      setPicking(false);
      return;
    }
    setSaveError(null);
    setPicking(false);
    setDraft(blankDraft({ row, col }));
  }

  function onPlacement(p) {
    if (draft && draft.type !== "locker" && picking) {
      if (p.id !== draft.id) changeDraft({ row: p.row, col: p.col });
      setPicking(false);
      return;
    }
    setSaveError(null);
    setPicking(false);
    setDraft(draftFrom(p));
  }

  function onLocker(l) {
    const p = layout.placements.find((x) => x.type === "locker" && x.lockerId === l.id);
    setPicking(false);
    setSaveError(null);
    setDraft(p ? draftFrom(p) : blankDraft({ type: "locker", lockerId: l.id }));
  }

  function saveDraft() {
    if (!draft) return;
    const min = parseQty(draft.min);
    const max = parseQty(draft.max);
    if (!min.ok || !max.ok) return setSaveError(min.ok ? `Max: ${max.error}` : `Min: ${min.error}`);
    const mm = minMaxError(min.value, max.value);
    if (mm) return setSaveError(mm);
    let base = layout;
    let lockerId = draft.lockerId;
    if (draft.type === "locker" && (!lockerId || lockerId === NEW_LOCKER)) {
      const r = addLocker(base);
      base = r.layout;
      lockerId = r.locker.id;
    }
    const p = {
      id: draft.id, sku: draft.sku.trim(), name: draft.name.trim(), description: draft.description.trim(), image: draft.image,
      link: draft.link.trim(), source: draft.source, type: draft.type, width: widthFor(draft.type, draft.positions),
      row: draft.type === "locker" ? null : draft.row, col: draft.type === "locker" ? null : draft.col,
      lockerId: draft.type === "locker" ? lockerId : null, min: min.value, max: max.value,
    };
    const res = upsertPlacement(base, p);
    if (!res.ok) return setSaveError(`Not saved: ${res.error}${draft.isNew ? "" : " The product stays where it was."}`);
    setLayout(res.layout);
    remember([{ p, customer: layout.customer, standard: draft.standard }]);
    closeEditor();
  }

  function removeDraft() {
    if (!draft) return;
    setLayout((l) => removePlacement(l, draft.id));
    closeEditor();
  }

  // ---------- drag and drop ----------
  function dropResult(id, drop) {
    if (!drop) return { ok: false, layout };
    if (drop.kind === "cell") return movePlacement(layout, id, drop.row, drop.col);
    if (drop.kind === "item") return swapPlacements(layout, id, drop.id);
    if (drop.kind === "locker") return drop.id ? swapPlacements(layout, id, drop.id) : moveToLocker(layout, id, drop.lockerId);
    return { ok: false, layout };
  }
  const drag = useDragMove({
    enabled: view === "edit" && !picking,
    canDrop: (id, drop) => dropResult(id, drop).ok,
    onDrop: (id, drop) => {
      const r = dropResult(id, drop);
      if (!r.ok) return r.error && setNotice({ kind: "error", text: r.error });
      if (draft && (draft.id === id || draft.id === drop.id)) closeEditor();
      setLayout(r.layout);
    },
  });

  // ---------- import from dashboard ----------
  const knownCustomers = useMemo(
    () => [...new Set([...machines.map((m) => m.layout.customer), ...products.flatMap((p) => [...(p.customers || []), ...(p.standards || [])])].map((c) => (c || "").trim()).filter(Boolean))],
    [machines, products]
  );

  async function onDashboardImport(lay, target, result) {
    setDashOpen(false);
    const msg = `Imported ${result.placed} product${result.placed === 1 ? "" : "s"} from the dashboard${result.skipped ? ` (${result.skipped} skipped)` : ""}.`;
    if (target === "new") await addMachine(lay, `${msg} Saved as a new machine.`);
    else {
      closeEditor();
      setLayout(lay);
      setNotice({ kind: result.skipped ? "warn" : "ok", text: msg });
    }
  }

  // ---------- import / export ----------
  function exportCurrent() {
    downloadJson(layout, `${slug(layout.customer, layout.machine)}-layout.json`);
  }

  async function exportAll() {
    await flush();
    downloadJson(
      { app: APP_ID, kind: "library", version: 1, exportedAt: new Date().toISOString(), machines: machines.map((m) => m.layout), products: productsRef.current },
      `vending-machines-backup-${new Date().toISOString().slice(0, 10)}.json`
    );
  }

  function importFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      let data;
      try {
        data = JSON.parse(String(reader.result));
      } catch {
        return setNotice({ kind: "error", text: "That file isn't valid JSON." });
      }
      const isLibrary = data?.kind === "library" && Array.isArray(data.machines);
      const items = isLibrary ? data.machines : [data];
      let restored = 0;
      if (isLibrary && Array.isArray(data.products)) {
        const r = mergeBackup(productsRef.current, data.products);
        restored = r.changed.length;
        applyProducts(r.products);
        putProducts(r.changed).catch(() => {});
      }
      const good = [];
      const errors = [];
      items.forEach((item, i) => {
        const r = parseLayout(item);
        if (r.ok) good.push(r.layout);
        else errors.push(`${items.length > 1 ? `Machine ${i + 1}: ` : ""}${r.errors.slice(0, 3).join(" ")}`);
      });
      if (!good.length) {
        if (restored && !items.length) return setNotice({ kind: "ok", text: `Restored ${restored} saved products.` });
        return setNotice({ kind: "error", text: `Import rejected. ${errors.slice(0, 2).join(" ")}` });
      }
      remember(placementsOf(good), { keepExisting: true });
      await flush();
      const recs = good.map((l) => makeRecord(l));
      for (const r of recs) {
        try {
          await saveMachine(r);
        } catch {}
      }
      setMachines((ms) => [...ms, ...recs]);
      await openMachine(recs[0]);
      setNotice({
        kind: errors.length ? "warn" : "ok",
        text: `Imported ${recs.length} machine${recs.length === 1 ? "" : "s"} as new entries.${restored ? ` Restored ${restored} saved products.` : ""}${errors.length ? ` Skipped ${errors.length}: ${errors[0]}` : ""}`,
      });
    };
    reader.readAsText(file);
  }

  const sortedMachines = useMemo(
    () => [...machines].sort((a, b) => machineTitle(a.layout).localeCompare(machineTitle(b.layout), undefined, { numeric: true })),
    [machines]
  );

  if (!ready) return <div className="app muted">Loading…</div>;

  if (view === "preview")
    return (
      <Preview
        layout={layout}
        showLockers={cap.lockerItems > 0}
        onBack={() => setView("edit")}
        onToggleMinMax={(v) => patch({ showMinMax: v })}
        notice={notice}
        setNotice={setNotice}
      />
    );

  return (
    <div className={`app${draft ? " editing" : ""}`}>
      <header className="topbar">
        <div className="brand">
          <span className="logo-mark" aria-hidden>
            <LogoMark />
          </span>
          <div>
            <h1>Vending Layout Builder</h1>
            <p className="muted">Coil cabinet mockup · {ROWS * COLS} motor positions</p>
          </div>
        </div>
        <div className="actions">
          <button type="button" className="btn primary" onClick={() => (closeEditor(), setView("preview"))}>
            <Icon name="eye" /> Preview
          </button>
          <button type="button" className="btn" onClick={exportCurrent}>
            <Icon name="download" /> Export JSON
          </button>
          <button type="button" className="btn" onClick={() => importRef.current?.click()}>
            <Icon name="upload" /> Import JSON
          </button>
          <input
            ref={importRef}
            type="file"
            accept="application/json,.json"
            hidden
            data-testid="import-input"
            onChange={(e) => {
              importFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </div>
      </header>

      <section className="machine-bar" aria-label="Saved machines">
        <label className="field mb-select">
          <span className="mb-label">
            <Icon name="layers" size={15} /> Machine <small className="muted">({machines.length} saved)</small>
          </span>
          <select value={activeId ?? ""} onChange={(e) => switchTo(e.target.value)} data-testid="machine-select">
            {sortedMachines.map((m) => (
              <option key={m.id} value={m.id}>
                {machineTitle(m.layout)} · {m.layout.placements.length} item{m.layout.placements.length === 1 ? "" : "s"}
                {team && m.updatedBy ? ` · ${m.updatedBy}` : ""}
              </option>
            ))}
          </select>
        </label>
        <div className="mb-actions">
          <button type="button" className="btn" onClick={newMachine} data-testid="new-machine">
            <Icon name="plus" /> New
          </button>
          <button type="button" className="btn" onClick={duplicateMachine} data-testid="dup-machine">
            <Icon name="copy" /> Duplicate
          </button>
          <button type="button" className="btn danger" onClick={removeMachine} data-testid="del-machine">
            <Icon name="trash" /> Delete
          </button>
          <button type="button" className="btn" onClick={() => (closeEditor(), setDashOpen(true))} data-testid="dash-import">
            <Icon name="table" /> Import from dashboard
          </button>
          <button type="button" className="btn" onClick={() => (closeEditor(), setProductsOpen(true))} data-testid="open-products">
            <Icon name="box" /> Saved products <small className="muted">({products.length})</small>
          </button>
          <button type="button" className="btn ghost" onClick={loadDemo}>
            <Icon name="star" /> Add demo
          </button>
          <button
            type="button"
            className={`btn team-btn ${team ? teamStatus.state : "off"}`}
            onClick={() => setTeamOpen(true)}
            title={teamStatus.state === "error" ? teamStatus.message : "Share machines with coworkers"}
            data-testid="open-team"
          >
            <span className="dot" /> {teamLabel}
          </button>
          <button type="button" className="btn ghost" onClick={exportAll} title="Download every saved machine as one JSON file">
            <Icon name="archive" /> Back up all
          </button>
        </div>
      </section>

      {layout.demo && <div className="banner demo">Demo layout — placeholder products.</div>}
      {storageError && <div className="banner warn">{storageError}</div>}
      {notice && (
        <div className={`banner ${notice.kind}`} role="status">
          {notice.text}
        </div>
      )}

      <section className="details">
        <label className="field">
          <span>Customer</span>
          <input value={layout.customer} onChange={(e) => patch({ customer: e.target.value })} placeholder="Optional" />
        </label>
        <label className="field">
          <span>Machine name</span>
          <input value={layout.machine} onChange={(e) => patch({ machine: e.target.value })} placeholder="Names it in the machine list" data-testid="machine-name" />
        </label>
        <label className="field">
          <span>Location</span>
          <input value={layout.location} onChange={(e) => patch({ location: e.target.value })} placeholder="Optional" />
        </label>
        <div className="capacity">
          <div className="cap-total">
            <strong>{cap.available}</strong> of {cap.total} positions available
            <span className="muted"> · {cap.used} used</span>
          </div>
          <div className="cap-lockers muted">
            Lockers: {cap.lockerItems} assigned · {cap.lockerCompartments} compartment{cap.lockerCompartments === 1 ? "" : "s"}
          </div>
        </div>
      </section>

      <div className="workspace">
        <div className="stage-scroll">
          <div className="row-stats" aria-label="Positions per row">
            {cap.rows.map((r, i) => (
              <div className="row-stat" key={i}>
                <span className="rs-label">
                  {label(layout, i, 0)}–{label(layout, i, COLS - 1)}
                </span>
                <span>
                  <b>{r.used}</b> used · <b>{r.available}</b> open
                </span>
              </div>
            ))}
          </div>
          <Machine
            layout={layout}
            mode="edit"
            showMinMax={layout.showMinMax}
            showLockers
            dragHandlers={drag}
            highlight={highlight}
            activeId={draft?.id}
            onCell={onCell}
            onPlacement={onPlacement}
            onLocker={onLocker}
            onAddLocker={() => setLayout((l) => addLocker(l).layout)}
            onRenameLocker={(l) => setAsk({ title: "Compartment label", ok: "Save", input: l.label, onOk: (v) => setLayout((x) => renameLocker(x, l.id, v)) })}
            onRemoveLocker={(l) => {
              const r = deleteLocker(layout, l.id);
              r.ok ? setLayout(r.layout) : setNotice({ kind: "error", text: r.error });
            }}
          />
        </div>
        {draft && (
          <Editor
            layout={layout}
            products={products}
            draft={draft}
            spanError={spanError}
            saveError={saveError}
            picking={picking}
            onChange={changeDraft}
            onSave={saveDraft}
            onCancel={closeEditor}
            onRemove={removeDraft}
            onPick={() => setPicking((v) => !v)}
          />
        )}
      </div>

      <ItemList layout={layout} onOpen={onPlacement} setNotice={setNotice} isStd={isStd} />

      <section className="lower">
        <label className="check">
          <input type="checkbox" checked={layout.showMinMax} onChange={(e) => patch({ showMinMax: e.target.checked })} />
          Show Min/Max on cards
        </label>
        <details className="labels-editor">
          <summary>Position labels</summary>
          <div className="labels-grid">
            {layout.labels.map((row, r) =>
              row.map((v, c) => (
                <input
                  key={`${r}-${c}`}
                  aria-label={`Row ${r + 1} position ${c + 1} label`}
                  value={v}
                  onChange={(e) => {
                    const labels = layout.labels.map((x) => [...x]);
                    labels[r][c] = e.target.value;
                    patch({ labels });
                  }}
                />
              ))
            )}
          </div>
          <button type="button" className="btn ghost" onClick={() => patch({ labels: defaultLabels() })}>
            Reset to {defaultLabels()[0][0]}–{defaultLabels()[ROWS - 1][COLS - 1]}
          </button>
        </details>
        <GrabSetup />
        <p className="muted small">
          Tap an empty position to add a product, then paste a product link and press Pull (or use the Grab bookmark) to
          fill in the name, description and photo. Tap a product to edit it. Drag a product to move it, or drop it on
          another product to swap them — on a touchscreen, press and hold first. Every product you save is remembered
          in Saved products: search it from the editor to reuse it in any machine, and mark a customer's standard items
          (same glasses, same PPE…) so they show first and you can see which ones a machine is missing. Import from
          dashboard reads a machine's List View saved as PDF (SKU and motor position) to start from an existing machine. ↗ = pulled from
          link, M = manual entry, D = demo data. Machines are saved in this browser; turn on Team sharing to share them with coworkers, or use Back up
          all / Import JSON to move them by file.
        </p>
      </section>
      {productsOpen && (
        <ProductsPanel
          products={products}
          machines={machines}
          layout={layout}
          onClose={() => setProductsOpen(false)}
          onToggleStandard={toggleStandard}
          onDelete={forgetProduct}
          onPlace={placeProduct}
          setNotice={setNotice}
        />
      )}
      {dashOpen && (
        <DashboardImport current={layout} products={products} customers={knownCustomers} onClose={() => setDashOpen(false)} onImport={onDashboardImport} />
      )}
      {teamOpen && (
        <TeamPanel
          team={team}
          status={teamStatus}
          onConnect={connectTeam}
          onLeave={stopSharing}
          onRename={renameInTeam}
          onSyncNow={() => runSyncRef.current()}
          onClose={() => setTeamOpen(false)}
        />
      )}
      {ask && <Dialog ask={ask} onClose={() => setAsk(null)} />}
    </div>
  );
}
