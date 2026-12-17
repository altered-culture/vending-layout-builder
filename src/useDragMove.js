// Drag products around the machine with mouse, pen or touch.
// Mouse/pen: drag after moving a few pixels. Touch: press and hold ~0.3 s,
// then drag (so a normal swipe still scrolls the cabinet).
// Uses data attributes rendered by Machine.jsx:
//   data-drag-id  on things that can be picked up
//   data-drop     "cell" (data-row, data-col) | "item" (data-id) | "locker" (data-locker-id, data-id)
import { useCallback, useEffect, useRef } from "react";

const MOVE_PX = 6;
const HOLD_MS = 300;

export default function useDragMove({ enabled, canDrop, onDrop }) {
  const st = useRef(null);
  const suppressClick = useRef(false);
  const cbs = useRef({ canDrop, onDrop });
  cbs.current = { canDrop, onDrop };

  const cleanup = useCallback(() => {
    const s = st.current;
    if (!s) return;
    clearTimeout(s.timer);
    s.ghost?.remove();
    s.source?.classList.remove("drag-source");
    s.target?.classList.remove("drop-ok", "drop-bad");
    document.body.classList.remove("dragging");
    window.removeEventListener("pointermove", s.onMove);
    window.removeEventListener("pointerup", s.onUp);
    window.removeEventListener("pointercancel", s.onCancel);
    window.removeEventListener("touchmove", s.onTouchMove);
    st.current = null;
  }, []);

  useEffect(() => cleanup, [cleanup]);

  function describe(el) {
    if (!el) return null;
    const kind = el.dataset.drop;
    if (kind === "cell") return { kind, row: Number(el.dataset.row), col: Number(el.dataset.col) };
    if (kind === "item") return { kind, id: el.dataset.id };
    if (kind === "locker") return { kind, lockerId: el.dataset.lockerId, id: el.dataset.id || null };
    return null;
  }

  function begin(s) {
    s.active = true;
    const r = s.source.getBoundingClientRect();
    const ghost = s.source.cloneNode(true);
    ghost.classList.add("drag-ghost");
    ghost.removeAttribute("data-drop");
    ghost.style.width = `${r.width}px`;
    ghost.style.height = `${r.height}px`;
    s.dx = s.x0 - r.left;
    s.dy = s.y0 - r.top;
    document.body.appendChild(ghost);
    s.ghost = ghost;
    s.source.classList.add("drag-source");
    document.body.classList.add("dragging");
    if (navigator.vibrate && s.touch) navigator.vibrate(15);
  }

  function track(s, x, y) {
    s.ghost.style.transform = `translate(${x - s.dx}px, ${y - s.dy}px) rotate(-2deg)`;
    const under = document.elementFromPoint(x, y)?.closest("[data-drop]");
    const target = under && under !== s.source ? under : null;
    if (target !== s.target) {
      s.target?.classList.remove("drop-ok", "drop-bad");
      s.target = target;
      s.drop = describe(target);
      if (target) target.classList.add(cbs.current.canDrop(s.id, s.drop) ? "drop-ok" : "drop-bad");
    }
  }

  const onPointerDown = useCallback(
    (e) => {
      if (!enabled || st.current || (e.pointerType === "mouse" && e.button !== 0)) return;
      const source = e.target.closest?.("[data-drag-id]");
      if (!source || e.target.closest(".lk-tools")) return;
      const s = { id: source.dataset.dragId, source, x0: e.clientX, y0: e.clientY, touch: e.pointerType === "touch", active: false };
      s.onMove = (ev) => {
        if (!s.active) {
          const far = Math.hypot(ev.clientX - s.x0, ev.clientY - s.y0) > MOVE_PX;
          if (!far) return;
          if (s.touch) return cleanup(); // moved before the hold finished: it's a scroll
          begin(s);
        }
        ev.preventDefault();
        track(s, ev.clientX, ev.clientY);
      };
      s.onUp = (ev) => {
        if (s.active) {
          track(s, ev.clientX, ev.clientY);
          suppressClick.current = true;
          setTimeout(() => (suppressClick.current = false), 50);
          const { id, drop } = s;
          cleanup();
          if (drop) cbs.current.onDrop(id, drop);
        } else cleanup();
      };
      s.onCancel = () => cleanup();
      // While dragging by touch, stop the page from scrolling.
      s.onTouchMove = (ev) => s.active && ev.preventDefault();
      if (s.touch)
        s.timer = setTimeout(() => {
          begin(s);
          track(s, s.x0, s.y0);
        }, HOLD_MS);
      st.current = s;
      window.addEventListener("pointermove", s.onMove, { passive: false });
      window.addEventListener("pointerup", s.onUp);
      window.addEventListener("pointercancel", s.onCancel);
      window.addEventListener("touchmove", s.onTouchMove, { passive: false });
    },
    [enabled, cleanup]
  );

  // Swallow the click that follows a drop so the editor doesn't open.
  const onClickCapture = useCallback((e) => {
    if (suppressClick.current) {
      e.stopPropagation();
      e.preventDefault();
      suppressClick.current = false;
    }
  }, []);

  return { onPointerDown, onClickCapture };
}
