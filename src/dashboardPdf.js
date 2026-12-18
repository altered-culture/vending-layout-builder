// Import a machine from the vending dashboard's List View, printed to PDF.
// Only two columns matter: SKU and Motor Positions ("10,11" = one product
// across both coils). Images in the printout are often shifted a row, so
// they're ignored. Each row's SKU and Motor Positions sit on the same text
// line, so rows are matched by height on the page, columns by the header.
import { COLS, newLayout, uid, upsertPlacement, addLocker } from "./layout.js";
import { productKey, norm } from "./products.js";

const VERSION = "6.5.438";
const SOURCES = [
  { lib: "vendor/pdf.min.mjs", worker: "vendor/pdf.worker.min.mjs" },
  {
    lib: `https://cdn.jsdelivr.net/npm/pdfjs-dist@${VERSION}/legacy/build/pdf.min.mjs`,
    worker: `https://cdn.jsdelivr.net/npm/pdfjs-dist@${VERSION}/legacy/build/pdf.worker.min.mjs`,
  },
];

let loading = null;
function loadPdfJs() {
  if (!loading) {
    loading = (async () => {
      for (const src of SOURCES) {
        try {
          const lib = await import(/* runtime URL */ new URL(src.lib, location.href).href);
          lib.GlobalWorkerOptions.workerSrc = new URL(src.worker, location.href).href;
          return lib;
        } catch {}
      }
      loading = null;
      throw new Error("the PDF reader couldn't be loaded (are you offline?)");
    })();
  }
  return loading;
}

// PDF file -> [{ items: [{ str, x, y }] }, …] (y grows upward, as in PDF)
export async function readPdfText(file) {
  const pdfjs = await loadPdfJs();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const tc = await (await doc.getPage(n)).getTextContent();
    pages.push({
      items: tc.items
        .filter((it) => typeof it.str === "string" && it.str.trim())
        .map((it) => ({ str: it.str.trim(), x: it.transform[4], y: it.transform[5] })),
    });
  }
  await doc.destroy?.();
  return pages;
}

const POSITIONS_RE = /^[A-Z]?\d{1,3}(?:\s*[,;&/+-]\s*[A-Z]?\d{1,3})*$/i;
const SKU_RE = /^[A-Z0-9][A-Z0-9.-]*$/i;
const BADGE_RE = /^(EB|STD|NS|NEW|DISC)$/i;

// "10,11" / "10-11" / "10, 11" -> ["10","11"]
export function positionList(text) {
  const parts = String(text).split(/\s*[,;&/+]\s*/).filter(Boolean);
  const out = [];
  for (const part of parts) {
    const range = part.match(/^([A-Z]?)(\d{1,3})\s*-\s*\1?(\d{1,3})$/i);
    if (range && Number(range[3]) > Number(range[2]) && Number(range[3]) - Number(range[2]) < 4) {
      for (let n = Number(range[2]); n <= Number(range[3]); n++) out.push(`${range[1]}${n}`);
    } else out.push(part.trim());
  }
  return out;
}

function tidyName(lines) {
  return lines
    .join(" ")
    .replace(/-\s+(?=\S)/g, "-") // "Paint- Riter" -> "Paint-Riter"
    .replace(/\[REG\]?/gi, "®")
    .replace(/\[R(?:E|EG)?(?=\.\.\.|$)/gi, "®") // cut off: "Starrett[R..."
    .replace(/\[TM\]?/gi, "™")
    .replace(/\s+/g, " ")
    .trim();
}

// Find the header row: x position of each column's title.
function findColumns(pages) {
  for (const { items } of pages) {
    const motor = items.find((i) => /^motor/i.test(i.str));
    const sku = items.find((i) => /^sku$/i.test(i.str));
    if (!motor) continue;
    // headers sit on 1–3 lines around the "Motor" title
    const heads = items.filter((i) => Math.abs(i.y - motor.y) < 26 && /[a-z]/i.test(i.str));
    const xs = [...new Set(heads.map((i) => Math.round(i.x)))].sort((a, b) => a - b);
    const after = (x) => xs.find((v) => v > x + 4) ?? Infinity;
    const skuX = sku ? sku.x : null;
    return {
      motor: [motor.x - 6, after(motor.x) - 3],
      sku: skuX != null ? [skuX - 6, after(skuX) - 3] : null,
      headerY: motor.y,
    };
  }
  return null;
}

/**
 * Parse the printed List View. Returns
 * { rows: [{ sku, positions: "10,11", list: ["10","11"], name }], title: { model, account, device }, error }
 */
export function parseDashboard(pages) {
  const cols = findColumns(pages);
  if (!cols) return { rows: [], error: "Couldn't find the Motor Positions column. Use a PDF printed from the dashboard's List View." };

  const all = pages.flatMap((p) => p.items);
  const titleText = all.find((i) => /\([A-Z0-9]{5,}\)\s*$/.test(i.str) && /:/.test(i.str));
  let title = null;
  if (titleText) {
    const line = pages[0].items.filter((i) => Math.abs(i.y - titleText.y) < 2).sort((a, b) => a.x - b.x).map((i) => i.str).join("");
    const m = line.match(/^(.*?)\s*:\s*(.*?)\s*\(([A-Z0-9]+)\)\s*$/);
    if (m) title = { model: m[1].trim(), account: m[2].trim(), device: m[3] };
  }

  const rows = [];
  pages.forEach(({ items }, pageIndex) => {
    const inCol = (i, range) => i.x >= range[0] && i.x < range[1];
    const motors = items.filter((i) => inCol(i, cols.motor) && POSITIONS_RE.test(i.str) && !(pageIndex === 0 && i.y >= cols.headerY - 4));
    // SKU column: from the header, or else the left-most text column with SKU-looking values
    let skuRange = cols.sku;
    if (!skuRange) {
      const cands = items.filter((i) => i.x < cols.motor[0] && SKU_RE.test(i.str.split(/\s+/)[0]) && /\d{3,}/.test(i.str));
      const x = Math.min(...cands.map((i) => i.x));
      skuRange = Number.isFinite(x) ? [x - 6, x + 50] : [0, cols.motor[0]];
    }
    const sorted = [...motors].sort((a, b) => b.y - a.y);
    sorted.forEach((m, k) => {
      const nextY = sorted[k + 1]?.y ?? -Infinity;
      const cell = items.filter((i) => inCol(i, skuRange) && i.y <= m.y + 4 && i.y > Math.max(nextY + 4, m.y - 60)).sort((a, b) => b.y - a.y || a.x - b.x);
      const first = cell.filter((i) => Math.abs(i.y - m.y) <= 4 && !BADGE_RE.test(i.str)).sort((a, b) => a.x - b.x)[0];
      const token = first?.str.split(/\s+/).find((t) => !BADGE_RE.test(t)) || "";
      const sku = SKU_RE.test(token) && /\d/.test(token) ? token : "";
      const nameLines = cell.filter((i) => i !== first && i.y < m.y - 4 && !BADGE_RE.test(i.str)).map((i) => i.str);
      rows.push({ sku, positions: m.str.replace(/\s+/g, ""), list: positionList(m.str), name: tidyName(nameLines), page: pageIndex + 1 });
    });
  });
  if (!rows.length) return { rows, title, error: "No motor positions were found in this PDF." };
  return { rows, title };
}

export function fastenalLink(sku) {
  return sku ? `https://www.fastenal.com/product/details/${encodeURIComponent(sku)}` : "";
}

// Defaults for a new machine from the printout title, e.g.
// "505 Coil 5K: JCB MANUFACTURING - INDIRECT VENDING (TX6120051)".
// The customer reuses a name already in the library (e.g. "JCB") when it matches,
// so that customer's standard products line up.
export function machineDefaults(title, knownCustomers = []) {
  if (!title) return { machine: "", customer: "", location: "" };
  const [head, ...rest] = title.account.split(/\s+-\s+/);
  const acct = norm(title.account);
  const match = knownCustomers
    .filter((c) => norm(c) && (acct === norm(c) || acct.startsWith(`${norm(c)} `)))
    .sort((a, b) => b.length - a.length)[0];
  return {
    machine: [title.device, title.model].filter(Boolean).join(" · "),
    customer: match || head || "",
    location: rest.join(" - "),
  };
}

/**
 * Build the layout. `base` is the machine to fill (its labels decide where
 * "10" etc. are). Saved products fill in name, photo and link by SKU.
 * Returns { layout, results: [{ row, ok, text }] }.
 */
export function buildFromDashboard(base, rows, { products = [], useShortNames = true } = {}) {
  let layout = { ...base, placements: [], updatedAt: new Date().toISOString() };
  const where = new Map();
  layout.labels.forEach((r, ri) => r.forEach((lbl, ci) => where.set(norm(lbl), { row: ri, col: ci })));
  const byKey = new Map(products.map((p) => [p.key, p]));
  const results = [];

  for (const row of rows) {
    const fail = (text) => results.push({ row, ok: false, text });
    if (!row.sku) {
      fail("no SKU found on this row");
      continue;
    }
    const saved = byKey.get(productKey({ sku: row.sku }));
    const details = {
      sku: row.sku,
      name: saved?.name || (useShortNames ? row.name : "") || "",
      description: saved?.description || "",
      image: saved?.image || null,
      link: saved?.link || fastenalLink(row.sku),
      source: "import",
      min: null,
      max: null,
    };

    const lockerLabels = row.list.filter((l) => /^L\d+$/i.test(l));
    if (lockerLabels.length) {
      let locker = layout.lockers.find((l) => norm(l.label) === norm(lockerLabels[0]));
      if (!locker) {
        const r = addLocker(layout);
        layout = r.layout;
        locker = { ...r.locker, label: lockerLabels[0].toUpperCase() };
        layout = { ...layout, lockers: layout.lockers.map((l) => (l.id === locker.id ? locker : l)) };
      }
      const res = upsertPlacement(layout, { ...details, id: uid(), type: "locker", width: 1, row: null, col: null, lockerId: locker.id });
      if (res.ok) {
        layout = res.layout;
        results.push({ row, ok: true, text: `locker ${locker.label}`, saved: !!saved });
      } else fail(res.error);
      continue;
    }

    const spots = row.list.map((l) => ({ l, at: where.get(norm(l)) }));
    const missing = spots.filter((s) => !s.at).map((s) => s.l);
    if (missing.length === spots.length) {
      fail(`position ${missing.join(", ")} isn't on this machine`);
      continue;
    }
    const found = spots.filter((s) => s.at).sort((a, b) => a.at.row - b.at.row || a.at.col - b.at.col);
    const start = found[0].at;
    const side = found.every((s, i) => s.at.row === start.row && s.at.col === start.col + i);
    const width = side && found.length > 1 ? Math.min(found.length, 4) : 1;
    let note = "";
    if (missing.length) note = ` (position ${missing.join(", ")} isn't on this machine)`;
    else if (!side) note = ` (${row.positions} aren't side by side, so it's placed at ${found[0].l})`;
    if (start.col + width > COLS) {
      fail("runs past the end of the shelf");
      continue;
    }
    const res = upsertPlacement(layout, {
      ...details,
      id: uid(),
      type: width > 1 ? "double" : "single",
      width,
      row: start.row,
      col: start.col,
      lockerId: null,
    });
    if (res.ok) {
      layout = res.layout;
      results.push({ row, ok: true, text: (width > 1 ? `double coil ${found[0].l}–${found[width - 1].l}` : `coil ${found[0].l}`) + note, saved: !!saved, warn: !!note });
    } else fail(res.error);
  }
  return { layout, results };
}

export function newLayoutFrom(defaults) {
  return { ...newLayout(), customer: defaults.customer || "", machine: defaults.machine || "", location: defaults.location || "" };
}
