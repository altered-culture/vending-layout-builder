// Export the itemized list as .xlsx with embedded product photos.
// ExcelJS (~950 KB) loads only when exporting: from this site first, then a CDN.
import { itemRows } from "./itemList.js";
import { slug } from "./layout.js";
import { downloadBlob } from "./download.js";

const SOURCES = ["vendor/exceljs.min.js", "https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js"];
let loading = null;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.onload = resolve;
    s.onerror = () => {
      s.remove();
      reject(new Error(`couldn't load ${src}`));
    };
    document.head.appendChild(s);
  });
}

export function loadExcelJS() {
  if (window.ExcelJS) return Promise.resolve(window.ExcelJS);
  if (!loading) {
    loading = (async () => {
      for (const src of SOURCES) {
        try {
          await loadScript(src);
          if (window.ExcelJS) return window.ExcelJS;
        } catch {}
      }
      loading = null;
      throw new Error("the spreadsheet library couldn't be loaded (are you offline?)");
    })();
  }
  return loading;
}

// Any image (JPEG / PNG / SVG data URL) -> small JPEG base64 that Excel accepts.
function toJpegBase64(src, size = 160) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth || size;
      const h = img.naturalHeight || size;
      const k = Math.min(1, size / Math.max(w, h));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(w * k));
      c.height = Math.max(1, Math.round(h * k));
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      try {
        resolve({ base64: c.toDataURL("image/jpeg", 0.9).split(",")[1], w: c.width, h: c.height });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

const PX_PER_PT = 4 / 3;

export async function exportExcel(layout) {
  const ExcelJS = await loadExcelJS();
  const rows = itemRows(layout);
  const wb = new ExcelJS.Workbook();
  wb.creator = "Vending Layout Builder";
  wb.created = new Date();
  const ws = wb.addWorksheet("Item list", { views: [{ state: "frozen", ySplit: 3 }] });

  ws.columns = [
    { key: "image", width: 13 },
    { key: "position", width: 11 },
    { key: "sku", width: 16 },
    { key: "name", width: 44 },
    { key: "min", width: 7 },
    { key: "max", width: 7 },
    { key: "link", width: 40 },
    { key: "type", width: 12 },
    { key: "details", width: 60 },
  ];

  const title = [layout.customer, layout.machine, layout.location].filter(Boolean).join(" · ") || "Vending machine";
  ws.mergeCells("A1:I1");
  ws.getCell("A1").value = `Proposed layout — ${title}`;
  ws.getCell("A1").font = { bold: true, size: 14, color: { argb: "FF1F5FAE" } };
  ws.mergeCells("A2:I2");
  ws.getCell("A2").value = `${rows.length} products · exported ${new Date().toLocaleDateString()}`;
  ws.getCell("A2").font = { italic: true, color: { argb: "FF64707D" } };

  const header = ws.getRow(3);
  header.values = ["Image", "Motor Position", "SKU", "Description", "Min", "Max", "Product Link", "Type", "Details"];
  header.height = 22;
  header.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F5FAE" } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  });
  ws.autoFilter = { from: "B3", to: "I3" };
  ws.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "3:3", margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } };

  const ROW_PT = 66;
  const border = { style: "thin", color: { argb: "FFD3D9E0" } };
  for (let i = 0; i < rows.length; i++) {
    const { p, position, type } = rows[i];
    const r = ws.getRow(4 + i);
    r.values = [null, position, p.sku || "", p.name || "", p.min ?? "TBD", p.max ?? "TBD", null, type, p.description || ""];
    if (p.link) r.getCell(7).value = { text: p.link, hyperlink: p.link };
    r.getCell(7).font = { color: { argb: "FF0B5CAB" }, underline: true };
    r.height = ROW_PT;
    r.eachCell({ includeEmpty: true }, (cell, col) => {
      if (col > 9) return;
      cell.border = { top: border, left: border, bottom: border, right: border };
      cell.alignment = { vertical: "middle", wrapText: col === 4 || col === 9, horizontal: col === 2 || col === 5 || col === 6 ? "center" : "left" };
    });
    r.getCell(2).font = { bold: true };
    r.getCell(3).numFmt = "@"; // keep leading zeros on SKUs

    if (p.image) {
      const img = await toJpegBase64(p.image);
      if (img) {
        const id = wb.addImage({ base64: img.base64, extension: "jpeg" });
        const box = ROW_PT * PX_PER_PT - 8; // fit inside the row, keep aspect
        const k = Math.min(box / img.w, box / img.h);
        ws.addImage(id, { tl: { col: 0.08, row: 3 + i + 0.06 }, ext: { width: img.w * k, height: img.h * k }, editAs: "oneCell" });
      }
    }
  }

  const buf = await wb.xlsx.writeBuffer();
  downloadBlob(
    new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
    `${slug(layout.customer, layout.machine)}-item-list.xlsx`
  );
}
