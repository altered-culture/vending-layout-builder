// Build a machine from rows copied out of the vending dashboard's List View
// (or any table / CSV / Excel sheet with SKU, motor position and min/max).
import { addLocker, findPosition, label, newLayout, removePlacement, uid, upsertPlacement } from "./layout.js";

export const FIELDS = [
  ["ignore", "— ignore —"],
  ["sku", "SKU (+ description)"],
  ["desc", "Description"],
  ["motor", "Motor position"],
  ["min", "Min"],
  ["max", "Max"],
  ["image", "Image"],
  ["link", "Link"],
];

// ---------- reading tables ----------

const BLOCK = new Set(["DIV", "P", "LI", "UL", "OL", "TR", "H1", "H2", "H3", "H4", "H5", "H6", "TABLE", "SECTION"]);

// Text pieces of a cell, one per element / line, so "1008342 | EB | G8 Body Guard" stay apart.
function cellSegments(cell) {
  const out = [];
  let buf = "";
  const flush = () => {
    const t = buf.replace(/\s+/g, " ").trim();
    if (t) out.push(t);
    buf = "";
  };
  const walk = (node) => {
    if (node.nodeType === 3) {
      buf += node.nodeValue;
      return;
    }
    if (node.nodeType !== 1) return;
    const tag = node.tagName;
    if (tag === "SCRIPT" || tag === "STYLE") return;
    if (tag === "BR") return flush();
    const separate = BLOCK.has(tag) || ["A", "SPAN", "LABEL", "B", "STRONG", "SMALL", "BUTTON"].includes(tag);
    if (separate) flush();
    node.childNodes.forEach(walk);
    if (separate) flush();
  };
  cell.childNodes.forEach(walk);
  flush();
  return out;
}

function longestTitle(cell) {
  let best = "";
  cell.querySelectorAll("[title]").forEach((el) => {
    const t = el.getAttribute("title").replace(/\s+/g, " ").trim();
    if (t.length > best.length) best = t;
  });
  return best;
}

// From clipboard HTML: { rows: [[{text, segments, image, href, title}]] }
export function tableFromHtml(html) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const tables = [...doc.querySelectorAll("table")];
  if (!tables.length) return null;
  // the table with the most rows (copied selections can include layout tables)
  const table = tables.sort((a, b) => b.rows.length - a.rows.length)[0];
  const rows = [];
  for (const tr of table.rows) {
    const cells = [...tr.cells].map((td) => {
      const segments = cellSegments(td);
      const img = td.querySelector("img");
      const a = td.querySelector("a[href]");
      return {
        text: segments.join(" "),
        segments,
        image: img ? img.getAttribute("src") || "" : "",
        href: a ? a.getAttribute("href") || "" : "",
        title: longestTitle(td),
      };
    });
    if (cells.some((c) => c.text || c.image)) rows.push(cells);
  }
  return rows.length ? { rows } : null;
}

function splitDelimited(text, delim) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field === "") quoted = true;
    else if (ch === delim) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

const plainCell = (t) => {
  const segments = String(t ?? "").split(/\n/).map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean);
  return { text: segments.join(" "), segments, image: "", href: "", title: "" };
};

// Tab-separated (copied from a table or Excel) or comma-separated text.
export function tableFromText(text) {
  const t = String(text || "").replace(/^\uFEFF/, "");
  if (!t.trim()) return null;
  const firstLine = t.split(/\r?\n/)[0];
  const delim = firstLine.includes("\t") ? "\t" : firstLine.split(";").length > firstLine.split(",").length ? ";" : ",";
  const rows = splitDelimited(t, delim).map((r) => r.map(plainCell));
  return rows.length ? { rows } : null;
}

export async function tableFromFile(file, loadExcelJS) {
  if (/\.xlsx$/i.test(file.name)) {
    const ExcelJS = await loadExcelJS();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await file.arrayBuffer());
    const ws = wb.worksheets[0];
    const rows = [];
    ws.eachRow({ includeEmpty: false }, (r) => {
      const cells = [];
      for (let c = 1; c <= ws.columnCount; c++) {
        const cell = r.getCell(c);
        const v = cell.value;
        const href = v && typeof v === "object" && v.hyperlink ? v.hyperlink : "";
        cells.push({ ...plainCell(cell.text), href });
      }
      rows.push(cells);
    });
    return rows.length ? { rows } : null;
  }
  return tableFromText(await file.text());
}

// ---------- column mapping ----------

const HEADER_TESTS = [
  ["image", /^(image|photo|picture|img)$/i],
  ["sku", /\b(sku|part\s*(no|number|#)?|item\s*(no|number|#)?)\b/i],
  ["motor", /motor|position|slot|selection/i],
  ["min", /^min(imum)?\b/i],
  ["max", /^max(imum)?\b/i],
  ["desc", /desc|^name$|product\s*name/i],
  ["link", /link|url/i],
];

export function guessMapping(rows) {
  // header row = one of the first rows that names SKU and motor position
  for (let i = 0; i < Math.min(5, rows.length); i++) {
    const texts = rows[i].map((c) => c.text);
    const map = texts.map(() => "ignore");
    const used = new Set();
    texts.forEach((t, col) => {
      for (const [field, re] of HEADER_TESTS) {
        if (!used.has(field) && re.test(t.trim())) {
          map[col] = field;
          used.add(field);
          break;
        }
      }
    });
    if (used.has("sku") && used.has("motor")) return { headerRow: i, map };
  }
  // No header: assume the dashboard List View column order
  // Image | SKU | Price/Unit | Vending Pkg | Restock Pkg | Motor Positions | Inv Type | QOH | Min | Max | ...
  const width = Math.max(...rows.map((r) => r.length));
  const map = Array(width).fill("ignore");
  if (width >= 10) Object.assign(map, { 0: "image", 1: "sku", 5: "motor", 8: "min", 9: "max" });
  else ["sku", "desc", "motor", "min", "max"].forEach((f, i) => i < width && (map[i] = f));
  return { headerRow: -1, map };
}

// ---------- rows -> items ----------

const SKU_RE = /^[A-Za-z0-9][A-Za-z0-9.\-/]{2,}$/;
const BADGE_RE = /^[A-Z]{2,4}$/; // inventory-type badges like EB, STD

function splitSkuCell(cell) {
  const segs = cell.segments.length ? cell.segments : [cell.text];
  let sku = "";
  const rest = [];
  for (const seg of segs) {
    if (!sku) {
      const [first, ...more] = seg.split(" ");
      if (/\d/.test(first) && SKU_RE.test(first)) {
        sku = first;
        if (more.length) rest.push(more.join(" "));
        continue;
      }
    }
    rest.push(seg);
  }
  // drop a badge segment right after the SKU ("EB", "STD")
  if (rest.length > 1 && BADGE_RE.test(rest[0])) rest.shift();
  else if (rest.length === 1 && /^(EB|STD)\s/.test(rest[0])) rest[0] = rest[0].replace(/^(EB|STD)\s+/, "");
  let desc = rest.join(" ").trim();
  if (cell.title && cell.title.length > desc.length && !cell.title.includes(sku || "\u0000")) desc = cell.title;
  return { sku: sku || segs[0] || "", desc };
}

const qty = (t) => {
  const m = String(t || "").replace(/,/g, "").match(/^\s*(\d+)/);
  return m ? parseInt(m[1], 10) : null;
};

function absoluteUrl(u) {
  if (!u) return "";
  if (/^data:image\//i.test(u)) return u;
  try {
    const url = new URL(u, document.baseURI);
    return /^https?:$/.test(url.protocol) && /^https?:\/\//i.test(u) ? url.href : "";
  } catch {
    return "";
  }
}

export function rowsToItems(rows, mapping) {
  const col = (f) => mapping.map.indexOf(f);
  const [cSku, cDesc, cMotor, cMin, cMax, cImg, cLink] = ["sku", "desc", "motor", "min", "max", "image", "link"].map(col);
  const items = [];
  rows.forEach((r, i) => {
    if (i <= mapping.headerRow) return;
    const get = (c) => (c >= 0 ? r[c] : null);
    const skuCell = get(cSku);
    const split = skuCell ? splitSkuCell(skuCell) : { sku: "", desc: "" };
    const desc = get(cDesc)?.text || split.desc;
    const motor = get(cMotor)?.text || "";
    if (!split.sku && !desc) return;
    if (!motor.trim()) return;
    const imgCell = get(cImg) || skuCell;
    const linkCell = get(cLink);
    items.push({
      sku: split.sku,
      name: desc,
      motor: motor.trim(),
      min: qty(get(cMin)?.text),
      max: qty(get(cMax)?.text),
      image: absoluteUrl(imgCell?.image || ""),
      link: absoluteUrl(linkCell?.href || linkCell?.text || ""),
      line: i + 1,
    });
  });
  return items;
}

// "40-41", "40, 41", "40/41" -> ["40","41"]
function positionTokens(text) {
  const out = [];
  for (const part of text.split(/[,;/&+]|\s+and\s+|\s+/i).map((s) => s.trim()).filter(Boolean)) {
    const range = part.match(/^(\d+)\s*[-–]\s*(\d+)$/);
    if (range) {
      const a = +range[1];
      const b = +range[2];
      if (b >= a && b - a < 8) for (let n = a; n <= b; n++) out.push(String(n));
      else out.push(part);
    } else out.push(part);
  }
  return out;
}

// Place items onto a base layout. Returns { layout, placed, skipped: [{item, reason}] }.
export function placeItems(base, items, { combine = false } = {}) {
  let layout = base;
  const skipped = [];
  let placed = 0;

  // optionally merge same SKU in neighbouring single positions into one double coil
  let list = items;
  if (combine) {
    list = [];
    for (const it of items) {
      const prev = list[list.length - 1];
      const pos = findPosition(layout, it.motor);
      const prevEnd = prev && prev._end;
      if (prev && pos && prevEnd && prev.sku && prev.sku === it.sku && pos.row === prevEnd.row && pos.col === prevEnd.col + 1 && prev._width < 4) {
        prev._width++;
        prev._end = pos;
        prev.min = prev.min ?? it.min;
        prev.max = prev.max ?? it.max;
      } else list.push({ ...it, _start: pos, _end: pos, _width: pos ? 1 : 0 });
    }
  }

  for (const it of list) {
    const base = {
      id: uid(), sku: it.sku, name: it.name, description: "", image: it.image || null, link: it.link || "", source: "import",
      lockerId: null, min: it.min, max: it.max,
    };
    if (base.min != null && base.max != null && base.min > base.max) base.max = base.min;
    let p;
    if (it._width > 1) {
      p = { ...base, type: "double", width: it._width, row: it._start.row, col: it._start.col };
    } else {
      const tokens = positionTokens(it.motor);
      const cells = tokens.map((t) => findPosition(layout, t));
      if (cells.length && cells.every(Boolean)) {
        const row = cells[0].row;
        const cols = cells.map((c) => c.col).sort((a, b) => a - b);
        const consecutive = cells.every((c) => c.row === row) && cols.every((c, i) => i === 0 || c === cols[i - 1] + 1);
        if (!consecutive || cols.length > 4) {
          skipped.push({ item: it, reason: `positions "${it.motor}" aren't side by side on one shelf` });
          continue;
        }
        p = cols.length === 1 ? { ...base, type: "single", width: 1, row, col: cols[0] } : { ...base, type: "double", width: cols.length, row, col: cols[0] };
      } else {
        // a locker compartment, e.g. "L1"
        const name = it.motor.trim();
        let locker = layout.lockers.find((l) => l.label.toLowerCase() === name.toLowerCase());
        if (!locker && /^L\d+$/i.test(name)) {
          const r = addLocker(layout, name.toUpperCase());
          layout = r.layout;
          locker = r.locker;
        }
        if (!locker) {
          skipped.push({ item: it, reason: `position "${it.motor}" isn't on this machine (positions are ${label(layout, 0, 0)}–${label(layout, 5, 8)})` });
          continue;
        }
        p = { ...base, type: "locker", width: 0, row: null, col: null, lockerId: locker.id };
      }
    }
    if (!p.sku && !p.name) p.name = "Unnamed product";
    const r = upsertPlacement(layout, p);
    if (!r.ok) {
      skipped.push({ item: it, reason: r.error });
      continue;
    }
    layout = r.layout;
    placed++;
  }
  return { layout, placed, skipped };
}

// Base layout for the import target.
export function importBase(current, target, name) {
  if (target === "replace") {
    let l = current;
    for (const p of current.placements) l = removePlacement(l, p.id);
    return { ...l, demo: false };
  }
  return { ...newLayout(), machine: name || "" };
}
