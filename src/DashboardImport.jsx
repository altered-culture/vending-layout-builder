import { useMemo, useRef, useState } from "react";
import Icon from "./Icon.jsx";
import { loadExcelJS } from "./excel.js";
import { FIELDS, guessMapping, importBase, placeItems, rowsToItems, tableFromFile, tableFromHtml, tableFromText } from "./dashboardImport.js";

async function imageToDataUrl(url) {
  try {
    const res = await fetch(url, { credentials: "include" });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob.type.startsWith("image/")) return null;
    const obj = URL.createObjectURL(blob);
    try {
      const img = await new Promise((ok, bad) => {
        const i = new Image();
        i.onload = () => ok(i);
        i.onerror = bad;
        i.src = obj;
      });
      const k = Math.min(1, 480 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(img.naturalWidth * k));
      c.height = Math.max(1, Math.round(img.naturalHeight * k));
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL("image/jpeg", 0.86);
    } finally {
      URL.revokeObjectURL(obj);
    }
  } catch {
    return null; // cross-origin or offline: keep the link instead
  }
}

export default function DashboardImport({ current, onClose, onImport }) {
  const [table, setTable] = useState(null);
  const [mapping, setMapping] = useState(null);
  const [target, setTarget] = useState("new");
  const [name, setName] = useState("");
  const [combine, setCombine] = useState(false);
  const [withImages, setWithImages] = useState(true);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);

  function load(t) {
    if (!t || !t.rows.length) {
      setError("No table rows found. Copy the rows from the dashboard's List View (include the header row) and paste again.");
      return;
    }
    setError(null);
    setTable(t);
    setMapping(guessMapping(t.rows));
  }

  function onPaste(e) {
    const html = e.clipboardData.getData("text/html");
    const text = e.clipboardData.getData("text/plain");
    e.preventDefault();
    load((html && tableFromHtml(html)) || tableFromText(text));
  }

  async function onFile(file) {
    if (!file) return;
    try {
      load(await tableFromFile(file, loadExcelJS));
    } catch (err) {
      setError(`Couldn't read that file: ${err.message}`);
    }
  }

  const items = useMemo(() => (table && mapping ? rowsToItems(table.rows, mapping) : []), [table, mapping]);
  const result = useMemo(() => {
    if (!items.length) return null;
    const stripped = withImages ? items : items.map((i) => ({ ...i, image: "" }));
    return placeItems(importBase(current, target, name), stripped, { combine });
  }, [items, current, target, name, combine, withImages]);

  async function doImport() {
    if (!result) return;
    setBusy(true);
    let layout = result.layout;
    if (withImages) {
      // Try to store photos inside the layout; if the image host doesn't allow it, the link is kept.
      const cache = new Map();
      const placements = [];
      for (const p of layout.placements) {
        if (p.source === "import" && p.image && /^https?:/i.test(p.image)) {
          if (!cache.has(p.image)) cache.set(p.image, await imageToDataUrl(p.image));
          placements.push(cache.get(p.image) ? { ...p, image: cache.get(p.image) } : p);
        } else placements.push(p);
      }
      layout = { ...layout, placements };
    }
    setBusy(false);
    onImport(layout, target, result);
  }

  const width = table ? Math.max(...table.rows.map((r) => r.length)) : 0;
  const preview = table ? table.rows.slice(0, 8) : [];

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="Import from dashboard">
      <div className="modal-card import-card" data-testid="import-dialog">
        <div className="imp-head">
          <h2>Import from dashboard</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        {!table ? (
          <>
            <ol className="imp-steps">
              <li>
                In the vending dashboard, open the machine's <b>List View</b> (tick <i>Show All Lines</i> if needed).
              </li>
              <li>
                Select the table from the <b>Image / SKU</b> header down to the last row, and copy it (Ctrl/⌘+C).
              </li>
              <li>Click the box below and paste (Ctrl/⌘+V).</li>
            </ol>
            <div className="imp-paste" tabIndex={0} contentEditable suppressContentEditableWarning onPaste={onPaste} data-testid="import-paste" onKeyDown={(e) => !(e.ctrlKey || e.metaKey) && e.key.length === 1 && e.preventDefault()}>
              <Icon name="clipboard" size={28} />
              <span>Click here, then paste the copied rows</span>
            </div>
            <div className="imp-or">
              or{" "}
              <button type="button" className="btn ghost" onClick={() => fileRef.current?.click()}>
                <Icon name="upload" /> choose a CSV or Excel file
              </button>
              <input ref={fileRef} type="file" accept=".csv,.tsv,.txt,.xlsx" hidden onChange={(e) => (onFile(e.target.files?.[0]), (e.target.value = ""))} data-testid="import-file" />
            </div>
          </>
        ) : (
          <>
            <p className="muted small">
              Check the column headings below; change any the builder guessed wrong. {mapping.headerRow >= 0 ? "Header row found." : "No header row found — columns are guessed from the dashboard layout."}
            </p>
            <div className="imp-table">
              <table>
                <thead>
                  <tr>
                    {Array.from({ length: width }, (_, c) => (
                      <th key={c}>
                        <select
                          value={mapping.map[c] || "ignore"}
                          data-testid={`map-${c}`}
                          onChange={(e) => {
                            const map = [...mapping.map];
                            const f = e.target.value;
                            if (f !== "ignore") for (let i = 0; i < map.length; i++) if (map[i] === f) map[i] = "ignore";
                            map[c] = f;
                            setMapping({ ...mapping, map });
                          }}
                        >
                          {FIELDS.map(([v, l]) => (
                            <option key={v} value={v}>
                              {l}
                            </option>
                          ))}
                        </select>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {preview.map((r, i) => (
                    <tr key={i} className={i === mapping.headerRow ? "is-header" : ""}>
                      {Array.from({ length: width }, (_, c) => (
                        <td key={c} className={mapping.map[c] === "ignore" ? "ignored" : ""}>
                          {r[c]?.image ? <img src={r[c].image} alt="" /> : null}
                          {r[c]?.text}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {table.rows.length > preview.length && <p className="muted small">…and {table.rows.length - preview.length} more rows.</p>}

            <div className="imp-options">
              <fieldset className="field">
                <span>Import into</span>
                <label className="check">
                  <input type="radio" name="imp-target" checked={target === "new"} onChange={() => setTarget("new")} /> A new machine
                </label>
                {target === "new" && <input className="imp-name" placeholder="Machine name (e.g. the device number)" value={name} onChange={(e) => setName(e.target.value)} data-testid="import-name" />}
                <label className="check">
                  <input type="radio" name="imp-target" checked={target === "replace"} onChange={() => setTarget("replace")} /> Replace the items in "{current.machine || "this machine"}"
                </label>
              </fieldset>
              <div className="field">
                <span>Options</span>
                <label className="check">
                  <input type="checkbox" checked={withImages} onChange={(e) => setWithImages(e.target.checked)} /> Bring product images
                </label>
                <label className="check">
                  <input type="checkbox" checked={combine} onChange={(e) => setCombine(e.target.checked)} /> Combine the same SKU in neighbouring positions into one double coil
                </label>
              </div>
            </div>

            {result && (
              <div className={`imp-summary ${result.skipped.length ? "warn" : "ok"}`} data-testid="import-summary">
                <b>{result.placed}</b> product{result.placed === 1 ? "" : "s"} ready to place
                {result.skipped.length > 0 && (
                  <>
                    {" "}
                    · <b>{result.skipped.length}</b> skipped
                    <ul>
                      {result.skipped.slice(0, 6).map((s, i) => (
                        <li key={i}>
                          Row {s.item.line} ({s.item.sku || s.item.name}): {s.reason}
                        </li>
                      ))}
                      {result.skipped.length > 6 && <li>…and {result.skipped.length - 6} more</li>}
                    </ul>
                  </>
                )}
              </div>
            )}
            {!items.length && <p className="note error">No rows have both a SKU and a motor position. Check the column headings above.</p>}
          </>
        )}

        {error && <p className="note error">{error}</p>}

        <div className="modal-actions end">
          {table && (
            <button type="button" className="btn ghost" onClick={() => (setTable(null), setMapping(null))}>
              Start over
            </button>
          )}
          <span className="spacer" />
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn primary" disabled={!result?.placed || busy} onClick={doImport} data-testid="import-go">
            {busy ? "Importing…" : `Import ${result?.placed || ""} product${result?.placed === 1 ? "" : "s"}`}
          </button>
        </div>
      </div>
    </div>
  );
}
