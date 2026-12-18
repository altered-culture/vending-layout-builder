// Machine library: every saved vending machine lives in IndexedDB (room for
// many layouts with photos; localStorage caps out around 5 MB).
import { newLayout, parseLayout, uid, upgradeLayout } from "./layout.js";

const DB_NAME = "vending-layout-builder";
const STORE = "machines";
export const PRODUCTS = "products";
const ACTIVE_KEY = "vlb:active-machine";
const LEGACY_KEY = "fvlb:layout:v1"; // single-layout autosave from the old builder

let dbPromise = null;
function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 2);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE, { keyPath: "id" });
        if (!d.objectStoreNames.contains(PRODUCTS)) d.createObjectStore(PRODUCTS, { keyPath: "key" });
      };
      req.onsuccess = () => {
        // let a newer version of the app (open in another tab) upgrade the database
        req.result.onversionchange = () => req.result.close();
        resolve(req.result);
      };
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

export function tx(mode, fn, storeName = STORE) {
  return db().then(
    (d) =>
      new Promise((resolve, reject) => {
        const t = d.transaction(storeName, mode);
        const store = t.objectStore(storeName);
        const out = fn(store);
        t.oncomplete = () => resolve(out instanceof IDBRequest ? out.result : out);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      })
  );
}

export async function listMachines() {
  const all = ((await tx("readonly", (s) => s.getAll())) || []).map(upgrade);
  return all.sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
}

// older machines had 9 positions per shelf: add the 10th
function upgrade(rec) {
  if (!rec?.layout) return rec;
  const layout = upgradeLayout(rec.layout);
  return layout === rec.layout ? rec : { ...rec, layout };
}

export async function getMachine(id) {
  return upgrade(await tx("readonly", (s) => s.get(id)));
}

export function saveMachine(record) {
  return tx("readwrite", (s) => s.put(record));
}

export function deleteMachine(id) {
  return tx("readwrite", (s) => s.delete(id));
}

export function makeRecord(layout = newLayout()) {
  return { id: uid(), layout, updatedAt: new Date().toISOString() };
}

export function getActiveId() {
  try {
    return localStorage.getItem(ACTIVE_KEY);
  } catch {
    return null;
  }
}

export function setActiveId(id) {
  try {
    localStorage.setItem(ACTIVE_KEY, id);
  } catch {}
}

// Load the library, creating a first machine (or migrating the old single
// autosave) when it's empty. Returns { machines, active }.
export async function bootLibrary() {
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  let machines = await listMachines();
  if (!machines.length) {
    let first = newLayout();
    try {
      const legacy = localStorage.getItem(LEGACY_KEY);
      if (legacy) {
        const parsed = parseLayout(JSON.parse(legacy));
        if (parsed.ok) first = parsed.layout;
      }
    } catch {}
    const rec = makeRecord(first);
    await saveMachine(rec);
    machines = [rec];
  }
  const wanted = getActiveId();
  const active = machines.find((m) => m.id === wanted) || machines[0];
  setActiveId(active.id);
  return { machines, active };
}
