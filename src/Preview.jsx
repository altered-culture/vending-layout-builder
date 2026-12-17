import { useLayoutEffect, useRef, useState } from "react";
import { toPng } from "html-to-image";
import Machine from "./Machine.jsx";
import { slug } from "./layout.js";
import { downloadBlob } from "./download.js";
import Icon from "./Icon.jsx";

export default function Preview({ layout, showLockers, onBack, onToggleMinMax, notice, setNotice }) {
  const stageRef = useRef(null);
  const sheetRef = useRef(null);
  const [scale, setScale] = useState(1);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [png, setPng] = useState(null);
  const [exporting, setExporting] = useState(false);

  useLayoutEffect(() => {
    const fit = () => {
      const stage = stageRef.current;
      const sheet = sheetRef.current;
      if (!stage || !sheet) return;
      const w = sheet.offsetWidth;
      const h = sheet.offsetHeight;
      const k = Math.min(1.4, (stage.clientWidth - 16) / w, (stage.clientHeight - 16) / h);
      setScale(Math.max(0.2, k));
      setSize({ w, h });
    };
    fit();
    const ro = new ResizeObserver(fit);
    if (stageRef.current) ro.observe(stageRef.current);
    if (sheetRef.current) ro.observe(sheetRef.current);
    return () => ro.disconnect();
  }, [layout.showMinMax, showLockers]);

  async function exportPng() {
    const el = sheetRef.current;
    if (!el) return;
    setExporting(true);
    try {
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const ratio = Math.min(3, Math.sqrt(16e6 / (w * h)));
      setPng(await toPng(el, { pixelRatio: ratio, backgroundColor: "#ffffff", width: w, height: h, style: { transform: "none" } }));
    } catch (e) {
      setNotice({ kind: "error", text: `PNG export failed: ${e.message}` });
    } finally {
      setExporting(false);
    }
  }

  async function download() {
    if (!png) return;
    const blob = await (await fetch(png)).blob();
    downloadBlob(blob, `${slug(layout.customer, layout.machine)}-proposed-layout.png`);
  }

  const heading = [layout.customer, layout.machine, layout.location].filter(Boolean).join(" · ");

  return (
    <div className="preview">
      <header className="pv-bar">
        <button type="button" className="btn" onClick={onBack}>
          <Icon name="back" /> Edit
        </button>
        <label className="check">
          <input type="checkbox" checked={layout.showMinMax} onChange={(e) => onToggleMinMax(e.target.checked)} />
          Min/Max
        </label>
        <span className="spacer" />
        <button type="button" className="btn primary" onClick={exportPng} disabled={exporting}>
          <Icon name="image" /> {exporting ? "Exporting…" : "Export PNG"}
        </button>
      </header>
      {notice && <div className={`banner ${notice.kind}`}>{notice.text}</div>}
      <div className="pv-stage" ref={stageRef}>
        <div className="pv-scaler" style={{ width: size.w * scale, height: size.h * scale }}>
          <div className="pv-sheet" ref={sheetRef} style={{ transform: `scale(${scale})` }}>
            <div className="pv-title">
              <div>
                <div className="pv-kicker">Proposed Layout</div>
                <div className="pv-name">{heading || "Vending machine"}</div>
              </div>
              {layout.demo && <div className="pv-demo">Demo data</div>}
            </div>
            <Machine layout={layout} mode="preview" showMinMax={layout.showMinMax} showLockers={showLockers} />
            <div className="pv-foot">Visual mockup for review. Final product selection, quantities and fit are confirmed before install.</div>
          </div>
        </div>
      </div>
      {png && (
        <div className="modal" role="dialog" aria-label="Exported PNG" onClick={() => setPng(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <img src={png} alt="Exported proposed layout" />
            <div className="modal-actions">
              <span className="muted small">On iPad you can also press and hold the image to save it to Photos.</span>
              <button type="button" className="btn primary" onClick={download}>
                <Icon name="download" /> Download PNG
              </button>
              <button type="button" className="btn" onClick={() => setPng(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
