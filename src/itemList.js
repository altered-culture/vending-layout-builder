// Rows for the itemized list / Excel export, ordered like the machine:
// shelf by shelf, left to right, then locker items.
import { label } from "./layout.js";

const TYPE = { single: "Single coil", double: "Double coil", locker: "Locker" };

export function itemRows(layout) {
  const lockerIndex = new Map(layout.lockers.map((l, i) => [l.id, i]));
  return layout.placements
    .map((p) => {
      let position;
      let order;
      if (p.type === "locker") {
        const i = lockerIndex.get(p.lockerId) ?? 999;
        position = `Locker ${layout.lockers[i]?.label ?? ""}`.trim();
        order = 1000 + i;
      } else {
        const start = label(layout, p.row, p.col);
        position = p.width > 1 ? `${start}–${label(layout, p.row, p.col + p.width - 1)}` : start;
        order = p.row * 100 + p.col;
      }
      return { p, position, order, type: TYPE[p.type] || p.type };
    })
    .sort((a, b) => a.order - b.order);
}
