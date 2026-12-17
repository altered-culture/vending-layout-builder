// Team sharing, browser side. Machines and saved products still live in this
// browser (so everything works offline); this keeps them in step with the
// team's shared copy on the site (/api/team, see shared/team.js).
//
// For every shared item we remember the server ETag we last saw and the local
// `updatedAt` at that moment. Something changed here if its updatedAt moved;
// something changed on the server if its ETag moved. If both moved for the
// same machine, nothing is lost: the team's version keeps the machine and
// ours is saved alongside it as "… (my changes)".
import { deleteMachine, getMachine, listMachines, saveMachine } from "./storage.js";
import { cleanProduct, deleteProduct, getProduct, listProducts, putProducts } from "./products.js";
import { machineTitle, parseLayout, uid } from "./layout.js";

const CFG_KEY = "vlb:team";
const META_KEY = "vlb:team-sync";

export function getTeam() {
  try {
    const v = JSON.parse(localStorage.getItem(CFG_KEY) || "null");
    return v && typeof v.passcode === "string" && v.passcode ? { passcode: v.passcode, name: typeof v.name === "string" ? v.name : "" } : null;
  } catch {
    return null;
  }
}

export function setTeam(cfg) {
  localStorage.setItem(CFG_KEY, JSON.stringify({ passcode: cfg.passcode, name: cfg.name || "" }));
}

export function leaveTeam() {
  try {
    localStorage.removeItem(CFG_KEY);
    localStorage.removeItem(META_KEY);
  } catch {}
}

function loadMeta() {
  try {
    const m = JSON.parse(localStorage.getItem(META_KEY) || "null");
    if (m && typeof m.machines === "object" && typeof m.products === "object") return m;
  } catch {}
  return { machines: {}, products: {} };
}

function saveMeta(meta) {
  try {
    localStorage.setItem(META_KEY, JSON.stringify(meta));
  } catch {}
}

export class TeamError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

async function api(cfg, method, params, body) {
  const url = `/api/team${params ? `?${new URLSearchParams(params)}` : ""}`;
  let res;
  try {
    res = await fetch(url, {
      method,
      cache: "no-store",
      headers: { "x-team-passcode": cfg.passcode, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new TeamError("offline", "Can't reach the site right now (offline?). Changes are kept here and will sync later.");
  }
  const data = (res.headers.get("content-type") || "").includes("json") ? await res.json().catch(() => null) : null;
  if (res.status === 409 && data) return { conflict: true, etag: data.etag, data: data.data };
  if (res.status === 404 && data?.error === "not-found") return { missing: true };
  if (!data || data.error === "unsupported") {
    throw new TeamError("unsupported", "Team sharing needs the site to be hosted on Netlify (the team function isn't available here).");
  }
  if (!res.ok) throw new TeamError(data.error || "error", data.message || `Team sharing error (HTTP ${res.status}).`);
  return data;
}

// Check a passcode without changing anything.
export async function testTeam(cfg) {
  const r = await api(cfg, "GET");
  return { machines: r.machines.length, products: r.products.length };
}

const str = (v) => (typeof v === "string" ? v : "");
const isBlank = (l) => !l.placements.length && !String(l.machine || "").trim() && !String(l.customer || "").trim() && !String(l.location || "").trim();
// Untouched blank machines and demo machines stay local until they're used.
const shareable = (rec) => rec?.layout && !rec.layout.demo && !isBlank(rec.layout);

/**
 * One sync pass. `hooks` lets the app protect the machine open on screen:
 *   canReplace(id)  -> false while that machine has unsaved edits (it's then retried next time)
 *   replaced(rec)   -> called right before the team's version is written, so the screen updates
 *   removed(id)     -> a machine was deleted by a teammate
 * Returns { machines, products, conflicts, again }.
 */
export async function syncTeam(cfg, hooks = {}) {
  const { canReplace = () => true, replaced = () => {}, removed = () => {} } = hooks;
  const meta = loadMeta();
  const out = { machines: 0, products: 0, conflicts: [], again: false };
  const now = () => new Date().toISOString();
  const list = await api(cfg, "GET");

  // ---------- machines ----------
  async function applyMachine(id, data, etag) {
    const loc = await getMachine(id);
    const m = meta.machines[id];
    const localChanged = !!loc && (!m || m.gone || m.at !== loc.updatedAt);
    if (!data || data.deleted) {
      if (loc && !localChanged) {
        if (!canReplace(id)) return (out.again = true);
        removed(id);
        await deleteMachine(id);
        out.machines++;
      }
      meta.machines[id] = { etag, gone: true };
      return;
    }
    const parsed = parseLayout(data.layout);
    if (!parsed.ok) {
      meta.machines[id] = { etag, at: loc?.updatedAt ?? null };
      return;
    }
    const remote = { id, layout: parsed.layout, updatedAt: str(data.updatedAt) || now(), updatedBy: str(data.updatedBy) };
    if (loc && localChanged) {
      if (loc.updatedAt === remote.updatedAt) {
        meta.machines[id] = { etag, at: loc.updatedAt }; // same version (e.g. reconnecting)
        return;
      }
      if (!canReplace(id)) return (out.again = true);
      const copy = {
        id: uid(),
        layout: { ...loc.layout, machine: `${loc.layout.machine.trim() || "Untitled machine"} (my changes)`, updatedAt: now() },
        updatedAt: now(),
        updatedBy: cfg.name,
      };
      await saveMachine(copy);
      out.conflicts.push({ title: machineTitle(remote.layout), by: remote.updatedBy, copy: machineTitle(copy.layout) });
      out.again = true; // upload the copy
    } else if (loc && !canReplace(id)) {
      return (out.again = true);
    }
    replaced(remote);
    await saveMachine(remote);
    meta.machines[id] = { etag, at: remote.updatedAt };
    out.machines++;
  }

  for (const { id, etag } of list.machines) {
    if (meta.machines[id]?.etag === etag) continue;
    const got = await api(cfg, "GET", { kind: "machine", id });
    if (!got.missing) await applyMachine(id, got.data, got.etag);
  }
  saveMeta(meta);

  const local = await listMachines();
  const localIds = new Set(local.map((r) => r.id));
  for (const rec of local) {
    const m = meta.machines[rec.id];
    if (m ? !m.gone && m.at === rec.updatedAt : !shareable(rec)) continue;
    if (!canReplace(rec.id)) {
      out.again = true;
      continue;
    }
    const data = { id: rec.id, layout: rec.layout, updatedAt: rec.updatedAt, updatedBy: rec.updatedBy || cfg.name };
    const res = await api(cfg, "PUT", { kind: "machine", id: rec.id }, { base: m?.etag ?? null, data });
    if (res.conflict) await applyMachine(rec.id, res.data, res.etag);
    else meta.machines[rec.id] = { etag: res.etag, at: rec.updatedAt };
    saveMeta(meta);
  }

  for (const [id, m] of Object.entries(meta.machines)) {
    if (m.gone || localIds.has(id)) continue;
    const res = await api(cfg, "PUT", { kind: "machine", id }, { base: m.etag, data: { id, deleted: true, updatedAt: now(), updatedBy: cfg.name } });
    if (res.conflict) await applyMachine(id, res.data, res.etag); // a teammate changed it: keep their version
    else meta.machines[id] = { etag: res.etag, gone: true };
    saveMeta(meta);
  }

  // ---------- saved products (the newest version wins) ----------
  async function applyProduct(key, data, etag) {
    const loc = await getProduct(key);
    const m = meta.products[key];
    const localChanged = !!loc && (!m || m.gone || m.at !== loc.updatedAt);
    if (!data || data.deleted) {
      if (loc && !localChanged) {
        await deleteProduct(key);
        out.products++;
      }
      meta.products[key] = { etag, gone: true };
      return;
    }
    const remote = cleanProduct(data);
    if (!remote || remote.key !== key) {
      meta.products[key] = { etag, at: loc?.updatedAt ?? null };
      return;
    }
    if (loc && localChanged && loc.updatedAt >= remote.updatedAt) {
      meta.products[key] = { etag, at: null }; // ours is newer: upload it over theirs
      return;
    }
    await putProducts([remote]);
    meta.products[key] = { etag, at: remote.updatedAt };
    out.products++;
  }

  for (const { id: key, etag } of list.products) {
    if (meta.products[key]?.etag === etag) continue;
    const got = await api(cfg, "GET", { kind: "product", id: key });
    if (!got.missing) await applyProduct(key, got.data, got.etag);
  }
  saveMeta(meta);

  const prods = await listProducts();
  const prodKeys = new Set(prods.map((p) => p.key));
  for (const p of prods) {
    const m = meta.products[p.key];
    if (m && !m.gone && m.at === p.updatedAt) continue;
    const res = await api(cfg, "PUT", { kind: "product", id: p.key }, { base: m?.etag ?? null, data: p });
    if (res.conflict) {
      await applyProduct(p.key, res.data, res.etag);
      out.again = true;
    } else meta.products[p.key] = { etag: res.etag, at: p.updatedAt };
    saveMeta(meta);
  }

  for (const [key, m] of Object.entries(meta.products)) {
    if (m.gone || prodKeys.has(key)) continue;
    const res = await api(cfg, "PUT", { kind: "product", id: key }, { base: m.etag, data: { key, deleted: true, updatedAt: now() } });
    if (res.conflict) await applyProduct(key, res.data, res.etag);
    else meta.products[key] = { etag: res.etag, gone: true };
    saveMeta(meta);
  }

  saveMeta(meta);
  return out;
}
