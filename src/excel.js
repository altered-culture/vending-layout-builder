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

// Shared sheet writer: photo in column A, then `columns`; row 1 title,
// row 2 subtitle, row 3 header, data from row 4.
async function writeSheet({ sheetName, title, subtitle, columns, rows, filename }) {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  wb.creator = "Vending Layout Builder";
  wb.created = new Date();
  const ws = wb.addWorksheet(sheetName, { views: [{ state: "frozen", ySplit: 3 }] });
  const all = [{ header: "Image", width: 13 }, ...columns];
  const n = all.length;
  const last = String.fromCharCode(64 + n);
  ws.columns = all.map((c) => ({ width: c.width }));

  ws.mergeCells(`A1:${last}1`);
  ws.getCell("A1").value = title;
  ws.getCell("A1").font = { bold: true, size: 14, color: { argb: "FF1F5FAE" } };
  ws.mergeCells(`A2:${last}2`);
  ws.getCell("A2").value = subtitle;
  ws.getCell("A2").font = { italic: true, color: { argb: "FF64707D" } };

  const header = ws.getRow(3);
  header.values = all.map((c) => c.header);
  header.height = 22;
  header.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F5FAE" } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  });
  ws.autoFilter = { from: "B3", to: `${last}3` };
  ws.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "3:3", margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } };

  const ROW_PT = 66;
  const border = { style: "thin", color: { argb: "FFD3D9E0" } };
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const r = ws.getRow(4 + i);
    r.values = [null, ...columns.map((c) => (c.link ? null : row[c.key] ?? ""))];
    r.height = ROW_PT;
    columns.forEach((c, j) => {
      const cell = r.getCell(j + 2);
      if (c.link) {
        if (row[c.key]) cell.value = { text: row[c.key], hyperlink: row[c.key] };
        cell.font = { color: { argb: "FF0B5CAB" }, underline: true };
      }
      if (c.bold) cell.font = { bold: true };
      if (c.text) cell.numFmt = "@"; // keep leading zeros on SKUs
    });
    r.eachCell({ includeEmpty: true }, (cell, col) => {
      if (col > n) return;
      const c = all[col - 1];
      cell.border = { top: border, left: border, bottom: border, right: border };
      cell.alignment = { vertical: "middle", wrapText: !!c.wrap, horizontal: c.center ? "center" : "left" };
    });

    if (row.image) {
      const img = await toJpegBase64(row.image);
      if (img) {
        const id = wb.addImage({ base64: img.base64, extension: "jpeg" });
        const box = ROW_PT * PX_PER_PT - 8; // fit inside the row, keep aspect
        const k = Math.min(box / img.w, box / img.h);
        ws.addImage(id, { tl: { col: 0.08, row: 3 + i + 0.06 }, ext: { width: img.w * k, height: img.h * k }, editAs: "oneCell" });
      }
    }
  }

  const buf = await wb.xlsx.writeBuffer();
  downloadBlob(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), filename);
}

export function exportExcel(layout) {
  const rows = itemRows(layout).map(({ p, position, type }) => ({
    image: p.image, position, sku: p.sku || "", name: p.name || "", min: p.min ?? "TBD", max: p.max ?? "TBD",
    link: p.link || "", type, details: p.description || "",
  }));
  const title = [layout.customer, layout.machine, layout.location].filter(Boolean).join(" · ") || "Vending machine";
  return writeSheet({
    sheetName: "Item list",
    title: `Proposed layout — ${title}`,
    subtitle: `${rows.length} products · exported ${new Date().toLocaleDateString()}`,
    columns: [
      { key: "position", header: "Motor Position", width: 11, bold: true, center: true },
      { key: "sku", header: "SKU", width: 16, text: true },
      { key: "name", header: "Description", width: 44, wrap: true },
      { key: "min", header: "Min", width: 7, center: true },
      { key: "max", header: "Max", width: 7, center: true },
      { key: "link", header: "Product Link", width: 40, link: true },
      { key: "type", header: "Type", width: 12 },
      { key: "details", header: "Details", width: 60, wrap: true },
    ],
    rows,
    filename: `${slug(layout.customer, layout.machine)}-item-list.xlsx`,
  });
}

// Saved products list, e.g. a customer's standard products.
export function exportProductsExcel(products, { title, filename, usedIn = () => "" }) {
  const rows = products.map((p) => ({
    image: p.image, sku: p.sku || "", name: p.name || "", details: p.description || "", link: p.link || "",
    standards: (p.standards || []).join(", "), used: usedIn(p),
  }));
  return writeSheet({
    sheetName: "Products",
    title,
    subtitle: `${rows.length} products · exported ${new Date().toLocaleDateString()}`,
    columns: [
      { key: "sku", header: "SKU", width: 16, text: true, bold: true },
      { key: "name", header: "Description", width: 44, wrap: true },
      { key: "details", header: "Details", width: 56, wrap: true },
      { key: "link", header: "Product Link", width: 40, link: true },
      { key: "standards", header: "Standard for", width: 16, wrap: true },
      { key: "used", header: "Used in", width: 30, wrap: true },
    ],
    rows,
    filename,
  });
}
