import { COLS, label, occupancy } from "./layout.js";

export function Placeholder() {
  return (
    <svg className="ph" viewBox="0 0 48 48" aria-label="No photo">
      <rect x="6" y="12" width="36" height="28" rx="3" fill="#e7eaee" stroke="#c4cad1" />
      <path d="M6 18l18-8 18 8" fill="none" stroke="#c4cad1" strokeWidth="2" />
      <circle cx="24" cy="27" r="6" fill="none" stroke="#b0b7bf" strokeWidth="2" />
    </svg>
  );
}

export function minMaxText(p) {
  return p.min == null && p.max == null ? "Min/Max TBD" : `Min ${p.min ?? "–"} · Max ${p.max ?? "–"}`;
}

const SOURCE_BADGE = {
  link: ["↗", "Pulled from link"],
  import: ["I", "Imported from dashboard"],
  verified: ["✓", "Verified catalog match"],
  manual: ["M", "Manual entry"],
  demo: ["D", "Demo data"],
};

function SourceBadge({ p }) {
  const [glyph, title] = SOURCE_BADGE[p.source] || SOURCE_BADGE.manual;
  return (
    <span className={`src src-${p.source}`} title={title} aria-label={title}>
      {glyph}
    </span>
  );
}

function Card({ p, tag, showMinMax, edit }) {
  return (
    <>
      <span className="card-top">
        <span className="pos-badge filled">{tag}</span>
        <span className="sku" title={p.sku}>
          {p.sku || "—"}
        </span>
        {edit && <SourceBadge p={p} />}
      </span>
      <span className="thumb">{p.image ? <img src={p.image} alt="" draggable={false} /> : <Placeholder />}</span>
      <span className="pname" title={[p.name, p.description].filter(Boolean).join("\n\n")}>
        {p.name || "Unnamed product"}
      </span>
      {showMinMax && <span className="mm">{minMaxText(p)}</span>}
    </>
  );
}

export default function Machine(props) {
  const { layout, mode, showMinMax, highlight, activeId } = props;
  const edit = mode === "edit";
  const grid = occupancy(layout);

  const shelves = grid.map((row, r) => {
    const cells = [];
    for (let c = 0; c < COLS; c++) {
      const p = row[c];
      const lbl = label(layout, r, c);
      if (p && p.col !== c) continue; // covered by a wide item
      if (p) {
        const endLbl = label(layout, r, c + p.width - 1);
        const style = { gridColumn: `${c + 1} / span ${p.width}`, gridRow: 1 };
        const cls = `slot card${p.width > 1 ? " wide" : ""}${p.id === activeId ? " active" : ""}`;
        const tag = p.width > 1 ? `${lbl}–${endLbl}` : lbl;
        cells.push(
          edit ? (
            <button type="button" key={p.id} className={cls} style={style} aria-label={`${tag}: ${p.name || p.sku}. Edit`} data-drag-id={p.id} data-drop="item" data-id={p.id} onClick={() => props.onPlacement?.(p)}>
              <Card p={p} tag={tag} showMinMax={showMinMax} edit />
            </button>
          ) : (
            <div key={p.id} className={cls} style={style}>
              <Card p={p} tag={tag} showMinMax={showMinMax} edit={false} />
            </div>
          )
        );
      } else {
        const style = { gridColumn: `${c + 1}`, gridRow: 1 };
        cells.push(
          edit ? (
            <button type="button" key={`e${c}`} className="slot empty" style={style} aria-label={`Position ${lbl}, empty. Add product`} data-drop="cell" data-row={r} data-col={c} onClick={() => props.onCell?.(r, c)}>
              <span className="card-top">
                <span className="pos-badge">{lbl}</span>
              </span>
              <span className="add-hint">+</span>
            </button>
          ) : (
            <div key={`e${c}`} className="slot empty" style={style}>
              <span className="card-top">
                <span className="pos-badge">{lbl}</span>
              </span>
            </div>
          )
        );
      }
    }
    if (highlight && highlight.row === r) {
      const w = Math.max(1, Math.min(highlight.width, COLS - highlight.col));
      cells.push(
        <div key="hl" className={`span-hl ${highlight.ok ? "ok" : "bad"}`} style={{ gridColumn: `${highlight.col + 1} / span ${w}`, gridRow: 1 }} aria-hidden />
      );
    }
    return (
      <div className="shelf" key={r}>
        <div className="shelf-grid">{cells}</div>
        <div className="shelf-lip" />
      </div>
    );
  });

  const byLocker = new Map(layout.placements.filter((p) => p.type === "locker").map((p) => [p.lockerId, p]));

  return (
    <div className={`machine mode-${mode}`} {...(props.dragHandlers || {})}>
      <div className="cabinet">
        <div className="cab-top" />
        <div className="cab-body">
          <div className="glass">
            <div className="coil-area">{shelves}</div>
            <div className="sheen" aria-hidden />
          </div>
          <div className="control-panel" aria-hidden>
            <div className="cp-screen">
              <div className="cp-screen-title">{layout.machine || "Vending"}</div>
              <div className="cp-screen-sub">{layout.customer}</div>
            </div>
            <div className="cp-display" />
            <div className="cp-reader">
              <span />
            </div>
            <div className="cp-keypad">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9", "◂", "0", "▸"].map((k) => (
                <span key={k}>{k}</span>
              ))}
            </div>
          </div>
        </div>
        <div className="cab-side" aria-hidden />
        <div className="cab-base" />
      </div>

      {props.showLockers && (
        <div className="locker-bank">
          <div className="lb-cap">Lockers</div>
          <div className="lb-grid">
            {layout.lockers.map((l) => {
              const p = byLocker.get(l.id);
              const inner = (
                <>
                  <span className="lk-plate">{l.label}</span>
                  {p ? (
                    <>
                      <span className="thumb">{p.image ? <img src={p.image} alt="" /> : <Placeholder />}</span>
                      <span className="pname">{p.name || p.sku}</span>
                      <span className="sku small">{p.sku}</span>
                      {showMinMax && <span className="mm">{minMaxText(p)}</span>}
                      {edit && <SourceBadge p={p} />}
                    </>
                  ) : (
                    <span className="lk-empty">{edit ? "+ Add item" : "Empty"}</span>
                  )}
                  <span className="lk-handle" />
                </>
              );
              return (
                <div key={l.id} className={`locker${p ? " filled" : ""}${p && p.id === activeId ? " active" : ""}`}>
                  {edit ? (
                    <button type="button" className="lk-door" data-drop="locker" data-locker-id={l.id} data-drag-id={p ? p.id : undefined} data-id={p ? p.id : undefined} onClick={() => props.onLocker?.(l)}>
                      {inner}
                    </button>
                  ) : (
                    <div className="lk-door">{inner}</div>
                  )}
                  {edit && (
                    <span className="lk-tools">
                      <button type="button" title="Rename compartment" onClick={() => props.onRenameLocker?.(l)}>
                        ✎
                      </button>
                      {!p && (
                        <button type="button" title="Delete compartment" onClick={() => props.onRemoveLocker?.(l)}>
                          ×
                        </button>
                      )}
                    </span>
                  )}
                </div>
              );
            })}
            {edit && (
              <button type="button" className="locker add" onClick={props.onAddLocker}>
                + Add compartment
              </button>
            )}
          </div>
          <div className="lb-base" />
        </div>
      )}
    </div>
  );
}
