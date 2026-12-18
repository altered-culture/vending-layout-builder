import { useMemo, useRef, useState } from "react";
import { buildFromDashboard, machineDefaults, newLayoutFrom, parseDashboard, readPdfText } from "./dashboardPdf.js";
import { machineTitle } from "./layout.js";
import Icon from "./Icon.jsx";

// "Import from dashboard": choose the List View printed to PDF, check the
// SKUs and motor positions found, then build a new machine (or refill this one).
export default function DashboardImport({ current, products, customers, onClose, onImport }) {
  const [parsed, setParsed] = useState(null); // { rows, title, fileName }
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [target, setTarget] = useState("new");
  const [fields, setFields] = useState({ machine: "", customer: "", location: "" });
  const [shortNames, setShortNames] = useState(true);
  const fileRef = useRef(null);

  async function load(file) {
    if (!file) return;
    if (!/pdf$/i.test(file.type) && !/\.pdf$/i.test(file.name)) return setError("Choose a PDF file (the List View saved as PDF).");
    setBusy(true);
    setError(null);
    try {
      const r = parseDashboard(await readPdfText(file));
      if (r.error) {
        setParsed(null);
        setError(r.error);
      } else {
        setParsed({ ...r, fileName: file.name });
        setFields(machineDefaults(r.title, customers));
      }
    } catch (e) {
      setError(`That PDF couldn't be read: ${e.message}`);
    } finally {
      setBusy(false);
    }
  }

  const plan = useMemo(() => {
    if (!parsed) return null;
    const base = target === "new" ? newLayoutFrom(fields) : { ...current, lockers: current.lockers };
    return buildFromDashboard(base, parsed.rows, { products, useShortNames: shortNames });
  }, [parsed, target, fields, current, products, shortNames]);

  const placed = plan ? plan.results.filter((r) => r.ok).length : 0;
  const skipped = plan ? plan.results.filter((r) => !r.ok) : [];
  const known = plan ? plan.results.filter((r) => r.saved).length : 0;

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="Import from dashboard" onClick={onClose}>
      <div className="modal-card import-card" onClick={(e) => e.stopPropagation()} data-testid="dash-dialog">
        <div className="pp-head">
          <h2>Import from dashboard</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <div
          className={`imp-drop${over ? " over" : ""}${parsed ? " done" : ""}`}
          onDragOver={(e) => (e.preventDefault(), setOver(true))}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            load(e.dataTransfer.files?.[0]);
          }}
        >
          {parsed ? (
            <span>
              <b>{parsed.fileName}</b> · {parsed.rows.length} rows found
            </span>
          ) : (
            <ol className="imp-steps">
              <li>
                In the vending dashboard, open the machine's <b>List View</b>.
              </li>
              <li>
                Print the page (Ctrl+P, or Share → Print on iPad) and choose <b>Save as PDF</b>.
              </li>
              <li>Choose or drop that PDF here. Only the SKU and Motor Positions columns are used.</li>
            </ol>
          )}
          <button type="button" className="btn primary" onClick={() => fileRef.current?.click()} disabled={busy} data-testid="dash-choose">
            <Icon name="upload" /> {busy ? "Reading…" : parsed ? "Choose another PDF" : "Choose PDF"}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/pdf,.pdf"
            hidden
            data-testid="dash-file"
            onChange={(e) => {
              load(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </div>
        {error && (
          <p className="note error" data-testid="dash-error">
            {error}
          </p>
        )}

        {plan && (
          <>
            <div className="imp-table">
              <table>
                <thead>
                  <tr>
                    <th>Motor position</th>
                    <th>SKU</th>
                    <th>Name on the card</th>
                    <th>Result</th>
                  </tr>
                </thead>
                <tbody>
                  {plan.results.map((r, i) => (
                    <tr key={i} className={r.ok ? (r.warn ? "warn" : "") : "bad"} data-testid="dash-row">
                        <td className="il-sku">{r.row.positions}</td>
                        <td className="il-sku">{r.row.sku || "—"}</td>
                        <td>
                          {r.saved ? (
                            <span title="From Saved products">★ saved product</span>
                          ) : shortNames && r.row.name ? (
                            <span className="muted">{r.row.name}</span>
                          ) : (
                            <span className="muted">—</span>
                          )}
                        </td>
                        <td>{r.ok ? `✓ ${r.text}` : `Skipped: ${r.text}`}</td>
                      </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="imp-options">
              <fieldset className="imp-target">
                <legend>Import into</legend>
                <label className="check">
                  <input type="radio" name="dash-target" checked={target === "new"} onChange={() => setTarget("new")} /> A new machine
                </label>
                {target === "new" && (
                  <div className="imp-fields">
                    <label className="field">
                      <span>Machine name</span>
                      <input value={fields.machine} onChange={(e) => setFields({ ...fields, machine: e.target.value })} data-testid="dash-name" />
                    </label>
                    <label className="field">
                      <span>Customer</span>
                      <input value={fields.customer} onChange={(e) => setFields({ ...fields, customer: e.target.value })} data-testid="dash-customer" />
                    </label>
                    <label className="field">
                      <span>Location</span>
                      <input value={fields.location} onChange={(e) => setFields({ ...fields, location: e.target.value })} />
                    </label>
                  </div>
                )}
                <label className="check">
                  <input type="radio" name="dash-target" checked={target === "replace"} onChange={() => setTarget("replace")} data-testid="dash-replace" /> Replace the products in "
                  {machineTitle(current)}"
                </label>
                {target === "replace" && current.placements.length > 0 && (
                  <p className="note warn small">
                    Its {current.placements.length} current product{current.placements.length === 1 ? "" : "s"} will be removed.
                  </p>
                )}
              </fieldset>
              <div>
                <label className="check">
                  <input type="checkbox" checked={shortNames} onChange={(e) => setShortNames(e.target.checked)} /> Use the dashboard's short description as a temporary name
                </label>
                <p className="muted small">
                  Products already in Saved products get their full name, photo and link. The others get a Fastenal link
                  from the SKU, so you can open each one and use Grab to fill in the photo and description.
                </p>
              </div>
            </div>

            <div className={`imp-summary ${skipped.length ? "warn" : "ok"}`} data-testid="dash-summary">
              <b>{placed}</b> product{placed === 1 ? "" : "s"} ready to place{known ? ` (${known} from Saved products)` : ""}
              {skipped.length ? ` · ${skipped.length} skipped` : ""}
            </div>
          </>
        )}

        <div className="modal-actions end">
          <button type="button" className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!plan || !placed}
            onClick={() => onImport(plan.layout, target, { placed, skipped: skipped.length })}
            data-testid="dash-go"
          >
            Import {placed || ""} product{placed === 1 ? "" : "s"}
          </button>
        </div>
      </div>
    </div>
  );
}
