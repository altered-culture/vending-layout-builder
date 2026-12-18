import { useEffect, useRef, useState } from "react";
import { COLS, label, minMaxError, parseQty } from "./layout.js";
import { fileToThumb, pullFromLink } from "./linkImport.js";
import { Placeholder } from "./Machine.jsx";
import { parsePayload, patchFromPayload, readClipboard, readTransfer } from "./pasteImport.js";
import Icon from "./Icon.jsx";
import ProductPicker from "./ProductPicker.jsx";
import { draftPatch, isStandard, productKey } from "./products.js";

export const NEW_LOCKER = "__new__";

export default function Editor({ layout, products = [], draft, spanError, saveError, picking, onChange, onSave, onCancel, onRemove, onPick }) {
  const [pulling, setPulling] = useState(false);
  const [pullMsg, setPullMsg] = useState(null); // { kind: "ok"|"warn"|"error", text }
  const fileRef = useRef(null);

  const min = parseQty(draft.min);
  const max = parseQty(draft.max);
  const mmError = (!min.ok && `Min: ${min.error}`) || (!max.ok && `Max: ${max.error}`) || (min.ok && max.ok ? minMaxError(min.value, max.value) : null);

  async function pull(e) {
    e?.preventDefault();
    if (!draft.link.trim()) return;
    setPulling(true);
    setPullMsg(null);
    const r = await pullFromLink(draft.link);
    setPulling(false);
    if (!r.ok) {
      setPullMsg({ kind: "error", text: `${r.error} You can still type the name and upload a photo.` });
      return;
    }
    const patch = { source: "link", link: r.url || draft.link.trim() };
    if (r.title) patch.name = r.title;
    if (r.description) patch.description = r.description;
    if (r.sku && !draft.sku.trim()) patch.sku = r.sku;
    if (r.image) patch.image = r.image;
    onChange(patch);
    const missing = [!r.title && "name", !r.image && "photo"].filter(Boolean);
    setPullMsg(
      missing.length
        ? { kind: "warn", text: `Pulled what was available — no ${missing.join(" or ")} found. Fill it in below.` }
        : { kind: "ok", text: r.via === "public-proxy" ? "Pulled via public proxy." : "Pulled name, description and photo." }
    );
  }

  async function applyTransfer(r) {
    if (r.kind === "payload") {
      const patch = await patchFromPayload(r.payload);
      onChange(patch);
      setPullMsg(
        patch.image
          ? { kind: "ok", text: "Pasted details from the Grab bookmark." }
          : { kind: "warn", text: "Pasted the details, but no photo came with them. Copy the product image and paste it, or upload one." }
      );
    } else if (r.kind === "image") {
      onChange({ image: r.image });
      setPullMsg({ kind: "ok", text: "Photo pasted." });
    } else if (r.kind === "url") {
      onChange({ link: r.url });
      setPullMsg({ kind: "warn", text: "Link pasted. Press Pull to fetch its details." });
    } else if (r.kind === "denied") {
      setPullMsg({ kind: "error", text: "The browser didn't allow reading the clipboard. Press Ctrl/⌘+V instead, or long-press the Product link box and choose Paste." });
    } else {
      setPullMsg({ kind: "warn", text: "Nothing usable on the clipboard. Use the Grab bookmark on the product page first, or copy the product image." });
    }
  }

  // Ctrl/⌘+V anywhere while the editor is open: grab-bookmark data or an image.
  // Plain text pasted into a text box is left alone.
  const applyRef = useRef(applyTransfer);
  applyRef.current = applyTransfer;
  useEffect(() => {
    const onPaste = (e) => {
      const dt = e.clipboardData;
      if (!dt) return;
      const hasPayload = !!parsePayload(dt.getData("text/plain"));
      const hasImage = [...(dt.files || [])].some((f) => f.type.startsWith("image/"));
      if (!hasPayload && !hasImage) return;
      e.preventDefault();
      readTransfer(dt).then((r) => applyRef.current(r)).catch(() => {});
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, []);

  async function onPasteButton() {
    applyTransfer(await readClipboard());
  }

  async function onDrop(e) {
    e.preventDefault();
    try {
      applyTransfer(await readTransfer(e.dataTransfer));
    } catch {
      setPullMsg({ kind: "error", text: "That couldn't be read as an image." });
    }
  }

  async function onFile(file) {
    if (!file) return;
    try {
      onChange({ image: await fileToThumb(file) });
    } catch {
      setPullMsg({ kind: "error", text: "That file couldn't be read as an image." });
    }
  }

  const customer = layout.customer.trim();
  const key = productKey(draft);
  const saved = key ? products.find((p) => p.key === key) : null;
  const standard = draft.standard ?? isStandard(saved, customer);
  // SKU typed that matches a saved product with details this draft lacks
  const offerSaved =
    saved && productKey({ sku: draft.sku }) === key &&
    ((!draft.name.trim() && saved.name) || (!draft.image && saved.image) || (!draft.description.trim() && saved.description));

  function applySaved(p) {
    onChange(draftPatch(p));
    setPullMsg({ kind: "ok", text: `Filled in from saved product${p.sku ? ` ${p.sku}` : ""}.` });
  }

  const coil = draft.type !== "locker";
  const startLbl = draft.row != null && draft.col != null ? label(layout, draft.row, draft.col) : null;
  const width = draft.type === "single" ? 1 : draft.positions;
  const endLbl = draft.row != null && draft.col != null && draft.col + width - 1 < COLS ? label(layout, draft.row, draft.col + width - 1) : null;
  const freeLockers = layout.lockers.filter((l) => !layout.placements.some((p) => p.type === "locker" && p.lockerId === l.id && p.id !== draft.id));
  const canSave = !pulling && !mmError && !(coil && spanError) && !(coil && startLbl == null);

  return (
    <aside
      className={`editor${picking ? " collapsed" : ""}`}
      aria-label="Product editor"
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
    >
      <div className="ed-head">
        <h2>{draft.isNew ? "Add product" : "Edit product"}</h2>
        <button type="button" className="icon-btn" onClick={onCancel} aria-label="Close editor">
          ✕
        </button>
      </div>

      {picking ? (
        <div className="pick-banner">
          <strong>Tap a new starting position</strong> on the cabinet.
          <button type="button" className="btn ghost" onClick={onPick}>
            Done
          </button>
        </div>
      ) : (
        <div className="ed-body">
          <ProductPicker products={products} customer={customer} onPick={applySaved} />
          <form className="sku-row" onSubmit={pull}>
            <label className="field grow">
              <span>Product link</span>
              <input
                data-testid="link-input"
                inputMode="url"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                value={draft.link}
                placeholder="https://… product page or image"
                onChange={(e) => onChange({ link: e.target.value })}
              />
            </label>
            {/^https?:\/\//i.test(draft.link.trim()) && (
              <a className="btn" href={draft.link.trim()} target="_blank" rel="noopener noreferrer" title="Open the product page in a new tab" data-testid="open-link">
                Open <Icon name="link" size={14} />
              </a>
            )}
            <button type="submit" className="btn primary" disabled={pulling || !draft.link.trim()} data-testid="pull-btn">
              {pulling ? "Pulling…" : "Pull"}
            </button>
          </form>
          <div className="paste-row">
            <button type="button" className="btn" onClick={onPasteButton} data-testid="paste-btn">
              <Icon name="clipboard" /> Paste
            </button>
            <span className="muted small">From the Grab bookmark, or a copied product image. Ctrl/⌘+V works too.</span>
          </div>
          <div className="status-line">
            {draft.source === "link" && <span className="pill ok">↗ Details pulled from link</span>}
            {draft.source === "demo" && <span className="pill demo">Demo data</span>}
            {pullMsg && (
              <span className={`lookup-msg ${pullMsg.kind}`} data-testid="pull-msg">
                {pullMsg.text}
              </span>
            )}
          </div>

          <label className="field">
            <span>Display name</span>
            <input data-testid="name-input" value={draft.name} onChange={(e) => onChange({ name: e.target.value })} />
          </label>

          <label className="field">
            <span>Description</span>
            <textarea data-testid="desc-input" rows={3} value={draft.description} onChange={(e) => onChange({ description: e.target.value })} placeholder="Optional" />
          </label>

          <label className="field">
            <span>
              SKU / part # <small className="muted">(optional)</small>
            </span>
            <input data-testid="sku-input" autoCapitalize="characters" autoCorrect="off" spellCheck={false} value={draft.sku} onChange={(e) => onChange({ sku: e.target.value })} />
          </label>
          {offerSaved && (
            <div className="saved-match" data-testid="saved-match">
              <span>
                Saved product: <b>{saved.name || saved.sku}</b>
              </span>
              <button type="button" className="btn" onClick={() => applySaved(saved)}>
                Use saved details
              </button>
            </div>
          )}

          <div className="img-row">
            <div className="thumb big">{draft.image ? <img src={draft.image} alt="Product" /> : <Placeholder />}</div>
            <div className="img-actions">
              <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
                {draft.image ? "Replace photo" : "Upload photo"}
              </button>
              {draft.image && (
                <button type="button" className="btn ghost" onClick={() => onChange({ image: null })}>
                  Remove photo
                </button>
              )}
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  onFile(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </div>
          </div>

          <fieldset className="field">
            <span>Placement type</span>
            <div className="seg" role="radiogroup">
              {[
                ["single", "Single Coil"],
                ["double", "Double Coil"],
                ["locker", "Locker"],
              ].map(([t, txt]) => (
                <button
                  key={t}
                  type="button"
                  role="radio"
                  aria-checked={draft.type === t}
                  className={draft.type === t ? "on" : ""}
                  onClick={() => {
                    const patch = { type: t };
                    if (t === "locker" && !draft.lockerId) patch.lockerId = freeLockers[0]?.id ?? NEW_LOCKER;
                    onChange(patch);
                  }}
                >
                  {txt}
                </button>
              ))}
            </div>
          </fieldset>

          {draft.type === "double" && (
            <label className="field">
              <span>Positions used</span>
              <select value={draft.positions} onChange={(e) => onChange({ positions: Number(e.target.value) })}>
                <option value={2}>2</option>
                <option value={3}>3</option>
                <option value={4}>4</option>
              </select>
              <small className="muted">Uses two coils; this sets how much shelf width it reserves.</small>
            </label>
          )}

          {coil ? (
            <div className="field">
              <span>Position</span>
              <div className="pos-row">
                <strong>
                  {startLbl == null ? "Not set" : width > 1 && endLbl ? `${startLbl}–${endLbl}` : startLbl}
                  {startLbl != null && ` · row ${draft.row + 1}`}
                </strong>
                <button type="button" className="btn" onClick={onPick}>
                  {draft.isNew && startLbl == null ? "Choose position" : "Move"}
                </button>
              </div>
              {spanError && <p className="note error">{spanError}</p>}
            </div>
          ) : (
            <label className="field">
              <span>Locker compartment</span>
              <select value={draft.lockerId ?? NEW_LOCKER} onChange={(e) => onChange({ lockerId: e.target.value })}>
                {freeLockers.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
                <option value={NEW_LOCKER}>+ New compartment</option>
              </select>
              <small className="muted">Locker items don't use coil positions.</small>
            </label>
          )}

          <div className="mm-row">
            <label className="field">
              <span>Min</span>
              <input inputMode="numeric" pattern="[0-9]*" placeholder="TBD" value={draft.min} onChange={(e) => onChange({ min: e.target.value })} />
            </label>
            <label className="field">
              <span>Max</span>
              <input inputMode="numeric" pattern="[0-9]*" placeholder="TBD" value={draft.max} onChange={(e) => onChange({ max: e.target.value })} />
            </label>
          </div>
          {mmError && <p className="note error">{mmError}</p>}

          {customer ? (
            <label className={`check std-check${standard ? " on" : ""}`}>
              <input
                type="checkbox"
                data-testid="std-check"
                disabled={!key}
                checked={!!standard}
                onChange={(e) => onChange({ standard: e.target.checked })}
              />
              <span>
                <b>★ {customer} standard</b>
                <small className="muted">
                  {key ? ` Shows first when building any ${customer} machine.` : " Add a SKU or name first."}
                </small>
              </span>
            </label>
          ) : (
            <p className="muted small">Fill in the machine's Customer to mark products as that customer's standard.</p>
          )}
          {saveError && <p className="note error">{saveError}</p>}

          <div className="ed-actions">
            {!draft.isNew && (
              <button type="button" className="btn danger" onClick={onRemove}>
                Remove
              </button>
            )}
            <span className="spacer" />
            <button type="button" className="btn ghost" onClick={onCancel}>
              Cancel
            </button>
            <button type="button" className="btn primary" disabled={!canSave} onClick={onSave} data-testid="save-btn">
              Save
            </button>
          </div>
        </div>
      )}
    </aside>
  );
}
