import { addLocker, newLayout, upsertPlacement } from "./layout.js";

const svg = (body) =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="#ffffff"/>${body}</svg>`)}`;

const PRODUCTS = {
  glasses: ["DEMO-1001", "Demo · Safety glasses, clear", '<rect x="22" y="30" width="76" height="62" rx="6" fill="#e8742a"/><rect x="28" y="36" width="64" height="16" fill="#3b2a1e"/><path d="M34 70c0-9 8-14 13-14s9 3 13 7c4-4 8-7 13-7s13 5 13 14-7 12-13 12-10-6-13-9c-3 3-7 9-13 9s-13-3-13-12z" fill="#dfeef7" stroke="#2b3a44" stroke-width="2"/>'],
  gloves: ["DEMO-1002", "Demo · Nitrile gloves, L", '<path d="M40 100V58l-6-22c-1-5 6-7 8-2l6 18V24c0-6 8-6 8 0v26V18c0-6 8-6 8 0v32V22c0-6 8-6 8 0v32l6-12c3-5 10-2 8 3L78 72v28z" fill="#2f6fd6" stroke="#1d4a91" stroke-width="2"/>'],
  vest: ["DEMO-1003", "Demo · Hi-vis safety vest, XL", '<path d="M38 16l14 10 8 30 8-30 14-10 18 16-6 72H26l-6-72z" fill="#d9f20f" stroke="#8a9a07" stroke-width="2"/><rect x="24" y="64" width="72" height="8" fill="#c9c9c9"/><rect x="24" y="80" width="72" height="8" fill="#c9c9c9"/>'],
  earplugs: ["DEMO-1004", "Demo · Foam earplugs, 200 pr", '<rect x="30" y="34" width="60" height="62" rx="10" fill="#f4f4f4" stroke="#999" stroke-width="2"/><rect x="30" y="24" width="60" height="16" rx="4" fill="#2468b4"/><ellipse cx="50" cy="70" rx="8" ry="14" fill="#f39c1f"/><ellipse cx="70" cy="70" rx="8" ry="14" fill="#f39c1f"/>'],
  marker: ["DEMO-1005", "Demo · Paint marker, blue", '<g transform="rotate(-20 60 60)"><rect x="18" y="54" width="70" height="12" rx="3" fill="#c8ccd2"/><rect x="88" y="52" width="18" height="16" rx="3" fill="#1f56c8"/><rect x="10" y="57" width="10" height="6" fill="#1f56c8"/></g>'],
  batteries: ["DEMO-1006", "Demo · AA batteries, 4-pk", '<rect x="38" y="22" width="18" height="80" rx="3" fill="#1b1b1b"/><rect x="42" y="16" width="10" height="7" fill="#999"/><rect x="38" y="40" width="18" height="24" fill="#e1b52c"/><rect x="64" y="22" width="18" height="80" rx="3" fill="#1b1b1b"/><rect x="68" y="16" width="10" height="7" fill="#999"/><rect x="64" y="40" width="18" height="24" fill="#e1b52c"/>'],
  knife: ["DEMO-1007", "Demo · Utility knife", '<g transform="rotate(-35 60 60)"><rect x="24" y="50" width="62" height="22" rx="8" fill="#f2c200" stroke="#333" stroke-width="2"/><path d="M86 52h18l-10 16h-8z" fill="#bfc6cc" stroke="#555" stroke-width="1.5"/><rect x="34" y="57" width="30" height="8" rx="3" fill="#333"/></g>'],
  tape: ["DEMO-1008", "Demo · Duct tape, 2 in", '<circle cx="60" cy="62" r="34" fill="#9aa3ab" stroke="#6c757d" stroke-width="3"/><circle cx="60" cy="62" r="16" fill="#fff" stroke="#c9a46a" stroke-width="5"/>'],
};

export function demoLayout() {
  let layout = { ...newLayout(), customer: "Demo Customer", machine: "Demo 505 Coil", location: "Tool crib", demo: true };
  let n = 0;
  const add = (key, extra) => {
    const [sku, name, body] = PRODUCTS[key];
    const r = upsertPlacement(layout, {
      id: `demo-${++n}`, sku, name, description: "", image: svg(body), link: "", source: "demo",
      type: "single", width: 1, row: 0, col: 0, lockerId: null, min: null, max: null, ...extra,
    });
    if (r.ok) layout = r.layout;
  };
  add("glasses", { row: 0, col: 0, min: 4, max: 12 });
  add("glasses", { row: 0, col: 1, min: 2, max: 8 });
  add("earplugs", { row: 0, col: 2, min: 1, max: 3 });
  add("marker", { row: 1, col: 0, min: 6, max: 18 });
  add("marker", { row: 1, col: 1, min: 6, max: 18 });
  add("knife", { row: 1, col: 2, min: 3, max: 10 });
  add("batteries", { row: 2, col: 0, min: 5, max: 15 });
  add("tape", { row: 2, col: 1, min: 2, max: 6 });
  add("gloves", { row: 3, col: 0, type: "double", width: 2, min: 6, max: 20 });
  add("gloves", { row: 3, col: 2, type: "double", width: 2, min: 6, max: 20 });
  add("vest", { row: 5, col: 0, type: "double", width: 4, min: 2, max: 6 });
  const first = addLocker(layout, "L1");
  layout = first.layout;
  for (const l of ["L2", "L3", "L4"]) layout = addLocker(layout, l).layout;
  add("tape", { type: "locker", width: 0, row: null, col: null, lockerId: first.locker.id, min: 1, max: 2 });
  return layout;
}
