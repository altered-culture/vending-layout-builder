import { useMemo, useState } from "react";
import { isStandard, norm, productKey, sameCustomer, searchProducts } from "./products.js";
import { exportProductsExcel } from "./excel.js";
import { machineTitle, slug } from "./layout.js";
import { Placeholder } from "./Machine.jsx";
import Icon from "./Icon.jsx";

// Browse every saved product, mark customer standards, and check which of a
// customer's standards the current machine is missing.
export default function ProductsPanel({ products, machines, layout, onClose, onToggleStandard, onDelete, onPlace, setNotice }) {
  const current = layout.customer.trim();
  const customers = useMemo(() => {
    const names = [current, ...machines.map((m) => m.layout.customer), ...products.flatMap((p) => [...(p.customers || []), ...(p.standards || [])])];
    const seen = new Map();
    for (const n of names) if (n && n.trim() && !seen.has(norm(n))) seen.set(norm(n), n.trim());
    return [...seen.values()].sort((a, b) => a.localeCompare(b));
  }, [products, machines, current]);

  const [scope, setScope] = useState(() => (current && products.some((p) => isStandard(p, current)) ? current : "all"));
  const [query, setQuery] = useState("");
  const [missingOnly, setMissingOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const starFor = scope === "all" ? current : scope;
  const checking = scope !== "all" && sameCustomer(scope, current);

  const usedIn = useMemo(() => {
    const map = new Map();
    for (const m of machines) {
      for (const p of m.layout.placements) {
        const k = productKey(p);
        if (!k) continue;
        if (!map.has(k)) map.set(k, new Set());
        map.get(k).add(machineTitle(m.layout));
      }
    }
    return map;
  }, [machines]);
  const here = useMemo(() => new Set(layout.placements.map(productKey).filter(Boolean)), [layout]);

  const standards = scope === "all" ? [] : products.filter((p) => isStandard(p, scope));
  const missing = checking ? standards.filter((p) => !here.has(p.key)) : [];
  let list = scope === "all" ? products : standards;
  if (checking && missingOnly) list = missing;
  list = searchProducts(list, query, starFor);
  if (!query.trim()) list.sort((a, b) => (a.name || a.sku).localeCompare(b.name || b.sku, undefined, { numeric: true }));

  async function exportList() {
    setBusy(true);
    try {
      const title = scope === "all" ? "Saved products" : `${scope} standard products`;
      await exportProductsExcel(list, {
        title,
        filename: `${slug(scope === "all" ? "" : scope, "products")}.xlsx`,
        usedIn: (p) => [...(usedIn.get(p.key) || [])].join(", "),
      });
    } catch (e) {
      setNotice({ kind: "error", text: `Excel export failed: ${e.message}` });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="Saved products" onClick={onClose}>
      <div className="modal-card products-card" onClick={(e) => e.stopPropagation()} data-testid="products-panel">
        <div className="pp-head">
          <h2>
            Saved products <span className="muted">· {products.length}</span>
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <div className="pp-tools">
          <label className="field">
            <span>Show</span>
            <select value={scope} onChange={(e) => (setScope(e.target.value), setMissingOnly(false))} data-testid="pp-scope">
              <option value="all">All saved products</option>
              {customers.map((c) => (
                <option key={c} value={c}>
                  ★ {c} standards
                </option>
              ))}
            </select>
          </label>
          <label className="field grow">
            <span>Search</span>
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="SKU, name or description" data-testid="pp-search" />
          </label>
          <button type="button" className="btn" onClick={exportList} disabled={busy || !list.length} data-testid="pp-export">
            <Icon name="table" /> {busy ? "Exporting…" : "Export to Excel"}
          </button>
        </div>

        {scope !== "all" && (
          <div className={`pp-summary ${checking && missing.length ? "warn" : "ok"}`} data-testid="pp-summary">
            <b>
              {standards.length} {scope} standard product{standards.length === 1 ? "" : "s"}
            </b>
            {checking ? (
              <>
                {" "}
                · {standards.length - missing.length} in this machine
                {missing.length ? (
                  <>
                    {" "}
                    · <b>{missing.length} not in it</b>
                    <label className="check inline">
                      <input type="checkbox" checked={missingOnly} onChange={(e) => setMissingOnly(e.target.checked)} data-testid="pp-missing" /> Show only those
                    </label>
                  </>
                ) : (
                  standards.length > 0 && " · all included ✓"
                )}
              </>
            ) : (
              <span className="muted"> · this machine's customer is {current ? `"${current}"` : "not set"}</span>
            )}
          </div>
        )}
        {!starFor && <p className="muted small">Fill in the machine's Customer to mark products as that customer's standard.</p>}

        <div className="pp-scroll">
          {list.length ? (
            <table className="pp-table">
              <thead>
                <tr>
                  <th>Image</th>
                  <th>SKU</th>
                  <th>Product</th>
                  <th>Used in</th>
                  {starFor && <th>{starFor} standard</th>}
                  <th />
                </tr>
              </thead>
              <tbody>
                {list.map((p) => {
                  const used = [...(usedIn.get(p.key) || [])];
                  const std = isStandard(p, starFor);
                  return (
                    <tr key={p.key} data-testid="pp-row">
                      <td className="il-img">{p.image ? <img src={p.image} alt="" /> : <Placeholder />}</td>
                      <td className="il-sku">{p.sku || "—"}</td>
                      <td>
                        <div className="il-name">{p.name || "Unnamed product"}</div>
                        {p.description && <div className="il-desc muted">{p.description}</div>}
                        {p.link && (
                          <a href={p.link} target="_blank" rel="noopener noreferrer" className="small">
                            Product page <Icon name="link" size={13} />
                          </a>
                        )}
                      </td>
                      <td className="pp-used" title={used.join("\n")}>
                        {used.length ? `${used.length} machine${used.length === 1 ? "" : "s"}` : <span className="muted">None</span>}
                        {here.has(p.key) ? <div className="pill ok">In this machine</div> : checking && <div className="pill miss">Not in this machine</div>}
                      </td>
                      {starFor && (
                        <td>
                          <button
                            type="button"
                            className={`star-btn${std ? " on" : ""}`}
                            aria-pressed={std}
                            title={std ? `Unmark as ${starFor} standard` : `Mark as ${starFor} standard`}
                            onClick={() => onToggleStandard(p, starFor, !std)}
                            data-testid="pp-star"
                          >
                            {std ? "★ Standard" : "☆ Mark"}
                          </button>
                        </td>
                      )}
                      <td className="pp-actions">
                        <button type="button" className="btn primary" onClick={() => onPlace(p)} data-testid="pp-place">
                          <Icon name="plus" /> Add to machine
                        </button>
                        <button type="button" className="icon-btn" onClick={() => onDelete(p)} aria-label={`Forget ${p.name || p.sku}`} title="Remove from saved products (machines keep it)">
                          <Icon name="trash" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <p className="muted pp-empty">
              {!products.length
                ? "No saved products yet. Every product you save in a machine is added here automatically."
                : scope !== "all" && !standards.length
                  ? `No ${scope} standards yet. Pick "All saved products" and press ☆ Mark on the ones ${scope} uses, or tick "${scope} standard" in the product editor.`
                  : "Nothing matches."}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
