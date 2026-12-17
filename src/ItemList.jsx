import { useState } from "react";
import { itemRows } from "./itemList.js";
import { exportExcel } from "./excel.js";
import { Placeholder } from "./Machine.jsx";
import Icon from "./Icon.jsx";

export default function ItemList({ layout, onOpen, setNotice, isStd = () => false }) {
  const rows = itemRows(layout);
  const [busy, setBusy] = useState(false);

  async function onExport() {
    setBusy(true);
    try {
      await exportExcel(layout);
    } catch (e) {
      setNotice({ kind: "error", text: `Excel export failed: ${e.message}` });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="item-list" data-testid="item-list">
      <div className="il-head">
        <h2>
          Item list <span className="muted">· {rows.length} product{rows.length === 1 ? "" : "s"}</span>
        </h2>
        <button type="button" className="btn primary" onClick={onExport} disabled={busy || !rows.length} data-testid="export-excel">
          <Icon name="table" /> {busy ? "Exporting…" : "Export to Excel"}
        </button>
      </div>
      {rows.length ? (
        <div className="il-scroll">
          <table>
            <thead>
              <tr>
                <th>Image</th>
                <th>Motor position</th>
                <th>SKU</th>
                <th>Description</th>
                <th className="num">Min</th>
                <th className="num">Max</th>
                <th>Link</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ p, position, type }) => (
                <tr key={p.id} onClick={() => onOpen(p)} title="Click to edit">
                  <td className="il-img">{p.image ? <img src={p.image} alt="" /> : <Placeholder />}</td>
                  <td>
                    <b>{position}</b>
                    <div className="muted small">{type}</div>
                  </td>
                  <td className="il-sku">
                    {p.sku || "—"}
                    {isStd(p) && (
                      <span className="il-std" title={`${layout.customer.trim()} standard product`}>
                        ★
                      </span>
                    )}
                  </td>
                  <td>
                    <div className="il-name">{p.name || "Unnamed product"}</div>
                    {p.description && <div className="il-desc muted">{p.description}</div>}
                  </td>
                  <td className="num">{p.min ?? "TBD"}</td>
                  <td className="num">{p.max ?? "TBD"}</td>
                  <td>
                    {p.link ? (
                      <a href={p.link} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>
                        Open <Icon name="link" size={14} />
                      </a>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted">No products yet. Tap a position on the machine to add one.</p>
      )}
    </section>
  );
}
