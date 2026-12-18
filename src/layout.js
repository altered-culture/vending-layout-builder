// Layout model: 6 shelves x 9 motor positions plus a locker bank.
// Ported from the original single-file builder; same JSON shape (version 1).

export const ROWS = 6;
export const COLS = 10; // 10 coils per shelf: 10–19, 20–29 … 60–69
export const APP_ID = "vending-layout-builder";
const LEGACY_APP_IDS = ["fastenal-vending-layout-builder"];

export function uid() {
  return Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-5);
}

// Machines made when shelves had 9 positions get the 10th one (19, 29 … 69);
// products keep their positions. Returns the same object when nothing changes.
export function padLabels(labels) {
  if (!Array.isArray(labels) || !labels.every((r) => Array.isArray(r) && r.length >= 1 && r.length <= COLS)) return labels;
  if (labels.every((r) => r.length === COLS)) return labels;
  return labels.map((row, r) => {
    const out = [...row];
    while (out.length < COLS) {
      const n = Number(out[out.length - 1]);
      out.push(Number.isInteger(n) ? String(n + 1) : String((r + 1) * 10 + out.length));
    }
    return out;
  });
}

export function upgradeLayout(layout) {
  if (!layout || !Array.isArray(layout.labels)) return layout;
  const labels = padLabels(layout.labels);
  return labels === layout.labels ? layout : { ...layout, labels };
}

export function defaultLabels() {
  return Array.from({ length: ROWS }, (_, r) =>
    Array.from({ length: COLS }, (_, c) => String((r + 1) * 10 + c))
  );
}

export function newLayout() {
  return {
    app: APP_ID,
    version: 1,
    customer: "",
    machine: "",
    location: "",
    labels: defaultLabels(),
    lockers: [],
    placements: [],
    showMinMax: true,
    demo: false,
    updatedAt: new Date().toISOString(),
  };
}

export function widthFor(type, positions) {
  if (type === "single") return 1;
  if (type === "locker") return 0;
  return Math.min(4, Math.max(2, Math.round(positions) || 2));
}

export function label(layout, row, col) {
  return layout.labels[row]?.[col] ?? String((row + 1) * 10 + col);
}

// 6x9 grid of the placement occupying each cell (optionally ignoring one id)
export function occupancy(layout, ignoreId) {
  const grid = Array.from({ length: ROWS }, () => Array(COLS).fill(null));
  for (const p of layout.placements) {
    if (p.type === "locker" || p.id === ignoreId || p.row == null || p.col == null) continue;
    for (let c = p.col; c < p.col + p.width && c < COLS; c++) {
      if (grid[p.row]) grid[p.row][c] = p;
    }
  }
  return grid;
}

export function checkSpan(layout, row, col, width, ignoreId) {
  if (!Number.isInteger(row) || row < 0 || row >= ROWS)
    return { ok: false, reason: `Row ${row + 1} doesn't exist (rows 1–${ROWS}).` };
  if (!Number.isInteger(col) || col < 0 || col >= COLS)
    return { ok: false, reason: `That position doesn't exist in row ${row + 1}.` };
  if (!Number.isInteger(width) || width < 1 || width > 4)
    return { ok: false, reason: "Positions used must be 1–4." };
  const end = col + width - 1;
  if (end >= COLS)
    return {
      ok: false,
      reason: `A ${width}-position item starting at ${label(layout, row, col)} would run past ${label(layout, row, COLS - 1)}, the last position in row ${row + 1}. Items can't wrap to the next shelf.`,
    };
  const grid = occupancy(layout, ignoreId);
  const cells = [];
  const names = new Set();
  for (let c = col; c <= end; c++) {
    const p = grid[row][c];
    if (p) {
      cells.push(label(layout, row, c));
      names.add(p.name || p.sku || "another product");
    }
  }
  return cells.length
    ? { ok: false, reason: `Overlaps ${[...names].join(", ")} at position${cells.length > 1 ? "s" : ""} ${cells.join(", ")}.` }
    : { ok: true };
}

export function parseQty(text) {
  const t = String(text ?? "").trim();
  if (t === "") return { ok: true, value: null };
  if (/^\d+$/.test(t)) return { ok: true, value: parseInt(t, 10) };
  return { ok: false, error: "Use a whole number 0 or higher, or leave blank for TBD." };
}

export function minMaxError(min, max) {
  const bad = (v) => v != null && (!Number.isInteger(v) || v < 0);
  if (bad(min)) return "Min must be a whole number 0 or higher.";
  if (bad(max)) return "Max must be a whole number 0 or higher.";
  if (min != null && max != null && min > max) return `Min (${min}) can't be greater than Max (${max}).`;
  return null;
}

function validatePlacement(layout, p) {
  if (typeof p.sku !== "string") return "SKU must be text.";
  if (!p.sku.trim() && !p.name.trim()) return "Enter a product name or SKU.";
  const mm = minMaxError(p.min, p.max);
  if (mm) return mm;
  if (p.type === "single" && p.width !== 1) return "A Single Coil uses exactly 1 position.";
  if (p.type === "double" && ![2, 3, 4].includes(p.width)) return "A Double Coil uses 2, 3, or 4 positions.";
  if (p.type === "locker") {
    if (p.width !== 0) return "Locker items don't use coil positions.";
    if (!p.lockerId || !layout.lockers.some((l) => l.id === p.lockerId)) return "Choose a locker compartment.";
    const other = layout.placements.find((o) => o.type === "locker" && o.lockerId === p.lockerId && o.id !== p.id);
    if (other) return `That compartment already holds ${other.name || other.sku}.`;
  } else if (p.row == null || p.col == null) {
    return "Choose a starting position.";
  }
  return null;
}

function touch(layout, patch) {
  return { ...layout, ...patch, updatedAt: new Date().toISOString() };
}

export function upsertPlacement(layout, p) {
  const err = validatePlacement(layout, p);
  if (err) return { ok: false, error: err, layout };
  let next = p;
  if (p.type === "locker") next = { ...p, row: null, col: null, width: 0 };
  else {
    const span = checkSpan(layout, p.row, p.col, p.width, p.id);
    if (!span.ok) return { ok: false, error: span.reason, layout };
    next = { ...p, lockerId: null };
  }
  const exists = layout.placements.some((o) => o.id === p.id);
  const placements = exists
    ? layout.placements.map((o) => (o.id === p.id ? next : o))
    : [...layout.placements, next];
  return { ok: true, layout: touch(layout, { placements }) };
}

export function removePlacement(layout, id) {
  return touch(layout, { placements: layout.placements.filter((p) => p.id !== id) });
}

export function addLocker(layout, name) {
  let n = layout.lockers.length + 1;
  const used = new Set(layout.lockers.map((l) => l.label));
  while (used.has(`L${n}`)) n++;
  const locker = { id: uid(), label: (name ?? "").trim() || `L${n}` };
  return { layout: touch(layout, { lockers: [...layout.lockers, locker] }), locker };
}

export function renameLocker(layout, id, name) {
  return touch(layout, {
    lockers: layout.lockers.map((l) => (l.id === id ? { ...l, label: name.trim() || l.label } : l)),
  });
}

export function deleteLocker(layout, id) {
  if (layout.placements.some((p) => p.type === "locker" && p.lockerId === id))
    return { ok: false, error: "Remove the item in this compartment first.", layout };
  return { ok: true, layout: touch(layout, { lockers: layout.lockers.filter((l) => l.id !== id) }) };
}

export function capacity(layout) {
  const rows = occupancy(layout).map((r) => {
    const used = r.filter(Boolean).length;
    return { used, available: COLS - used };
  });
  const used = rows.reduce((s, r) => s + r.used, 0);
  return {
    rows,
    used,
    available: ROWS * COLS - used,
    total: ROWS * COLS,
    lockerItems: layout.placements.filter((p) => p.type === "locker").length,
    lockerCompartments: layout.lockers.length,
  };
}

const isStr = (v) => typeof v === "string";
const isQty = (v) => v === null || (typeof v === "number" && Number.isInteger(v) && v >= 0);
const isImg = (v) => v === null || (isStr(v) && (/^data:image\/[a-z+.-]+;/i.test(v) || /^https?:\/\//i.test(v)));
const SOURCES = ["manual", "demo", "link", "verified", "import"];

// Validate an imported layout object. Rebuilds it placement by placement so
// overlaps and bad references are caught.
export function parseLayout(obj) {
  const errors = [];
  if (!obj || typeof obj !== "object") return { ok: false, errors: ["File isn't a layout (expected a JSON object)."] };
  if (obj.app !== APP_ID && !LEGACY_APP_IDS.includes(obj.app))
    errors.push("File wasn't exported from Vending Layout Builder.");
  if (obj.version !== 1) errors.push(`Unsupported layout version: ${String(obj.version)}.`);

  let labels = defaultLabels();
  if (obj.labels !== undefined) {
    const padded = padLabels(obj.labels);
    if (Array.isArray(padded) && padded.length === ROWS && padded.every((r) => Array.isArray(r) && r.length === COLS && r.every(isStr)))
      labels = padded;
    else errors.push(`Position labels must be ${ROWS} rows of ${COLS} text labels.`);
  }

  const lockers = [];
  if (Array.isArray(obj.lockers)) {
    obj.lockers.forEach((l, i) => {
      if (!l || !isStr(l.id) || !isStr(l.label)) errors.push(`Locker ${i + 1} is malformed.`);
      else if (lockers.some((o) => o.id === l.id)) errors.push(`Locker ${l.label} is duplicated.`);
      else lockers.push({ id: l.id, label: l.label });
    });
  } else errors.push("Missing locker list.");

  let layout = {
    ...newLayout(),
    customer: isStr(obj.customer) ? obj.customer : "",
    machine: isStr(obj.machine) ? obj.machine : "",
    location: isStr(obj.location) ? obj.location : "",
    showMinMax: typeof obj.showMinMax === "boolean" ? obj.showMinMax : true,
    demo: obj.demo === true,
    labels,
    lockers,
  };

  if (!Array.isArray(obj.placements)) errors.push("Missing placement list.");
  else {
    const ids = new Set();
    obj.placements.forEach((o, i) => {
      const tag = `Placement ${i + 1}${o && isStr(o.sku) && o.sku ? ` (SKU ${o.sku})` : ""}`;
      if (!o || typeof o !== "object") return void errors.push(`${tag} is malformed.`);
      if (!isStr(o.id) || ids.has(o.id)) return void errors.push(`${tag} has a missing or duplicate id.`);
      if (!isStr(o.sku)) return void errors.push(`${tag}: SKU must be text (numbers would lose leading zeroes).`);
      if (!isStr(o.name)) return void errors.push(`${tag}: name must be text.`);
      if (!["single", "double", "locker"].includes(o.type)) return void errors.push(`${tag}: unknown placement type.`);
      if (!isQty(o.min) || !isQty(o.max)) return void errors.push(`${tag}: Min/Max must be whole numbers or blank.`);
      if (!isImg(o.image ?? null)) return void errors.push(`${tag}: image isn't a valid image.`);
      const rowOk = o.row === null || Number.isInteger(o.row);
      const colOk = o.col === null || Number.isInteger(o.col);
      if (!rowOk || !colOk || typeof o.width !== "number") return void errors.push(`${tag}: position is malformed.`);
      const p = {
        id: o.id,
        sku: o.sku,
        name: o.name,
        description: isStr(o.description) ? o.description : "",
        image: o.image ?? null,
        link: isStr(o.link) ? o.link : "",
        source: SOURCES.includes(o.source) ? o.source : "manual",
        type: o.type,
        width: o.width,
        row: o.row,
        col: o.col,
        lockerId: isStr(o.lockerId) ? o.lockerId : null,
        min: o.min,
        max: o.max,
      };
      const res = upsertPlacement(layout, p);
      if (!res.ok) return void errors.push(`${tag}: ${res.error}`);
      ids.add(p.id);
      layout = res.layout;
    });
  }
  return errors.length ? { ok: false, errors } : { ok: true, layout };
}

export function machineTitle(layout) {
  return [layout.machine, layout.customer].map((s) => (s || "").trim()).filter(Boolean).join(" — ") || "Untitled machine";
}

export function slug(...parts) {
  return (
    parts
      .map((s) => (s || "").trim())
      .filter(Boolean)
      .join("-")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "vending-layout"
  );
}

// ---------- drag and drop ----------

// Move a coil product so it starts at (row, col), keeping its width.
export function movePlacement(layout, id, row, col) {
  const p = layout.placements.find((x) => x.id === id);
  if (!p || p.type === "locker") return { ok: false, error: "Only coil products can move to a coil position.", layout };
  if (p.row === row && p.col === col) return { ok: true, layout };
  const span = checkSpan(layout, row, col, p.width, id);
  if (!span.ok) return { ok: false, error: span.reason, layout };
  return { ok: true, layout: touch(layout, { placements: layout.placements.map((x) => (x.id === id ? { ...x, row, col } : x)) }) };
}

// Swap two products' places (coil <-> coil, or locker <-> locker).
export function swapPlacements(layout, idA, idB) {
  const a = layout.placements.find((x) => x.id === idA);
  const b = layout.placements.find((x) => x.id === idB);
  if (!a || !b || a.id === b.id) return { ok: false, error: "Nothing to swap.", layout };
  if ((a.type === "locker") !== (b.type === "locker"))
    return { ok: false, error: "Coil products and locker items can't swap places.", layout };
  if (a.type === "locker") {
    const placements = layout.placements.map((x) =>
      x.id === a.id ? { ...x, lockerId: b.lockerId } : x.id === b.id ? { ...x, lockerId: a.lockerId } : x
    );
    return { ok: true, layout: touch(layout, { placements }) };
  }
  let next = { ...layout, placements: layout.placements.filter((x) => x.id !== a.id && x.id !== b.id) };
  const tryPlace = (orderA, orderB) => {
    let l = next;
    for (const [p, row, col] of [orderA, orderB]) {
      const span = checkSpan(l, row, col, p.width);
      if (!span.ok) return null;
      l = { ...l, placements: [...l.placements, { ...p, row, col }] };
    }
    return l;
  };
  // Straight swap of start positions.
  let placed = tryPlace([a, b.row, b.col], [b, a.row, a.col]);
  // Neighbours of different widths in one row: reorder the pair inside the
  // block they already share, so A takes B's side and B takes A's side.
  if (!placed && a.row === b.row) {
    const start = Math.min(a.col, b.col);
    const first = a.col < b.col ? b : a; // whichever was on the right goes left
    const second = first === a ? b : a;
    const contiguous = Math.max(a.col, b.col) === start + (a.col < b.col ? a.width : b.width);
    if (contiguous) placed = tryPlace([first, a.row, start], [second, a.row, start + first.width]);
  }
  if (!placed) return { ok: false, error: "Those two don't fit in each other's spots (different widths). Move one to an empty spot first.", layout };
  // keep original list order
  const byId = new Map(placed.placements.map((x) => [x.id, x]));
  return { ok: true, layout: touch(layout, { placements: layout.placements.map((x) => byId.get(x.id) || x) }) };
}

// Move a locker item into another (empty) compartment.
export function moveToLocker(layout, id, lockerId) {
  const p = layout.placements.find((x) => x.id === id);
  if (!p || p.type !== "locker") return { ok: false, error: "Only locker items can move into a locker.", layout };
  if (layout.placements.some((x) => x.type === "locker" && x.lockerId === lockerId && x.id !== id))
    return { ok: false, error: "That compartment is already full.", layout };
  return { ok: true, layout: touch(layout, { placements: layout.placements.map((x) => (x.id === id ? { ...x, lockerId } : x)) }) };
}

// Find the (row, col) whose position label matches text (e.g. "23").
export function findPosition(layout, text) {
  const t = String(text ?? "").trim().toLowerCase();
  if (!t) return null;
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (label(layout, r, c).trim().toLowerCase() === t) return { row: r, col: c };
  return null;
}
