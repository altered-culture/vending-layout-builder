// Saved products: every product you save in any machine is remembered here, so
// the same item (same glasses, same gloves, same batteries…) can be reused in
// every machine. A product can be marked as a customer's standard, e.g. "JCB".
// Products are matched by SKU (or by name when there's no SKU).
import { PRODUCTS, tx } from "./storage.js";

const BACKFILL_KEY = "vlb:products-backfilled";

export const norm = (s) => String(s ?? "").trim().toLowerCase().replace(/\s+/g, " ");

export function productKey(p) {
  const sku = String(p?.sku ?? "").trim().toUpperCase().replace(/\s+/g, "");
  if (sku) return `sku:${sku}`;
  const name = norm(p?.name);
  return name ? `name:${name}` : null;
}

export const sameCustomer = (a, b) => !!norm(a) && norm(a) === norm(b);

export function isStandard(prod, customer) {
  return !!prod && (prod.standards || []).some((c) => sameCustomer(c, customer));
}

function addName(list, name) {
  const clean = String(name ?? "").trim();
  if (!clean || list.some((x) => sameCustomer(x, clean))) return list;
  return [...list, clean];
}

const dropName = (list, name) => list.filter((x) => !sameCustomer(x, name));

// Fold a placement's details into the saved product. Newer non-empty values win;
// `standard` true/false marks or unmarks it for `customer`, undefined leaves it.
// With `keepExisting`, details already saved are left alone (used for backfills).
export function mergeProduct(existing, p, { customer, standard, keepExisting = false } = {}) {
  const key = productKey(p);
  if (!key) return null;
  const now = new Date().toISOString();
  const out = existing
    ? { ...existing, customers: existing.customers || [], standards: existing.standards || [] }
    : { key, sku: "", name: "", description: "", image: null, link: "", source: "manual", customers: [], standards: [], createdAt: now };
  out.key = key;
  for (const f of ["sku", "name", "description", "link"]) {
    const v = String(p[f] ?? "").trim();
    if (v && !(keepExisting && out[f])) out[f] = v;
  }
  if (p.image && !(keepExisting && out.image)) out.image = p.image;
  if (p.source && p.source !== "demo" && !(keepExisting && existing)) out.source = p.source;
  if (customer) out.customers = addName(out.customers, customer);
  if (customer && standard === true) out.standards = addName(out.standards, customer);
  if (customer && standard === false) out.standards = dropName(out.standards, customer);
  if (!keepExisting || !existing) out.updatedAt = now;
  return out;
}

// Apply a batch of placements to the product list; returns { products, changed }.
export function mergeMany(products, items, opts = {}) {
  const byKey = new Map(products.map((p) => [p.key, p]));
  const changed = [];
  for (const { p, customer, standard } of items) {
    if (!p || p.source === "demo") continue;
    const key = productKey(p);
    if (!key) continue;
    const next = mergeProduct(byKey.get(key), p, { customer, standard, ...opts });
    if (!next) continue;
    byKey.set(key, next);
    changed.push(next);
  }
  return { products: [...byKey.values()], changed: [...new Map(changed.map((c) => [c.key, c])).values()] };
}

// Restore products from a backup file: new ones are added, ones already saved
// keep their details and gain the backup's customers and standards.
export function mergeBackup(products, list) {
  const byKey = new Map(products.map((p) => [p.key, p]));
  const changed = [];
  for (const raw of Array.isArray(list) ? list : []) {
    if (!raw || typeof raw !== "object") continue;
    const p = {
      sku: typeof raw.sku === "string" ? raw.sku : "",
      name: typeof raw.name === "string" ? raw.name : "",
      description: typeof raw.description === "string" ? raw.description : "",
      link: typeof raw.link === "string" ? raw.link : "",
      image: typeof raw.image === "string" && /^(data:image\/|https?:)/.test(raw.image) ? raw.image : null,
      source: typeof raw.source === "string" ? raw.source : "manual",
    };
    let next = mergeProduct(byKey.get(productKey(p)), p, { keepExisting: true });
    if (!next) continue;
    const names = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
    next = {
      ...next,
      customers: names(raw.customers).reduce(addName, next.customers),
      standards: names(raw.standards).reduce(addName, next.standards),
    };
    byKey.set(next.key, next);
    changed.push(next);
  }
  return { products: [...byKey.values()], changed };
}

export function placementsOf(layouts) {
  return layouts.flatMap((l) => (l?.placements || []).map((p) => ({ p, customer: l.customer })));
}

export async function listProducts() {
  return (await tx("readonly", (s) => s.getAll(), PRODUCTS)) || [];
}

export function putProducts(list) {
  if (!list.length) return Promise.resolve();
  return tx("readwrite", (s) => void list.forEach((r) => s.put(r)), PRODUCTS);
}

export function deleteProduct(key) {
  return tx("readwrite", (s) => s.delete(key), PRODUCTS);
}

// Load saved products; the first time, fill them from the machines already saved.
export async function bootProducts(machines) {
  let products = await listProducts();
  let done = false;
  try {
    done = localStorage.getItem(BACKFILL_KEY) === "1";
  } catch {}
  if (!done) {
    const oldestFirst = [...machines].sort((a, b) => (a.updatedAt || "").localeCompare(b.updatedAt || ""));
    const r = mergeMany(products, placementsOf(oldestFirst.map((m) => m.layout)));
    await putProducts(r.changed);
    products = r.products;
    try {
      localStorage.setItem(BACKFILL_KEY, "1");
    } catch {}
  }
  return products;
}

// Search by SKU, name or description. The customer's standards come first, then
// products already used for that customer, then the most recently saved.
export function searchProducts(products, query, customer, limit = Infinity) {
  const words = norm(query).split(" ").filter(Boolean);
  const first = words[0] || "";
  return products
    .filter((p) => {
      const hay = norm(`${p.sku} ${p.name} ${p.description}`);
      return words.every((w) => hay.includes(w));
    })
    .map((p) => ({
      p,
      score:
        (first && norm(p.sku).startsWith(first) ? 8 : 0) +
        (isStandard(p, customer) ? 4 : 0) +
        ((p.customers || []).some((c) => sameCustomer(c, customer)) ? 1 : 0),
    }))
    .sort((a, b) => b.score - a.score || (b.p.updatedAt || "").localeCompare(a.p.updatedAt || ""))
    .slice(0, limit)
    .map((x) => x.p);
}

// The editor fields a saved product fills in.
export function draftPatch(prod) {
  return {
    sku: prod.sku || "",
    name: prod.name || "",
    description: prod.description || "",
    image: prod.image || null,
    link: prod.link || "",
    source: prod.source && prod.source !== "demo" ? prod.source : "manual",
    standard: undefined,
  };
}
