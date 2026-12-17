import { useMemo, useRef, useState } from "react";
import { isStandard, sameCustomer, searchProducts } from "./products.js";
import { Placeholder } from "./Machine.jsx";

// "Use a saved product" search box at the top of the product editor.
export default function ProductPicker({ products, customer, onPick }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef(null);
  const results = useMemo(() => searchProducts(products, query, customer, 8), [products, query, customer]);

  if (!products.length) {
    return <p className="muted small picker-empty">Products you save are remembered here, ready to reuse in any machine.</p>;
  }

  function pick(p) {
    onPick(p);
    setQuery("");
    setOpen(false);
    inputRef.current?.blur();
  }

  function onKey(e) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((i) => Math.min(i + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (open && results[active]) pick(results[active]);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  }

  return (
    <div className="picker">
      <label className="field">
        <span>
          Use a saved product <small className="muted">({products.length} saved)</small>
        </span>
        <input
          ref={inputRef}
          type="search"
          data-testid="product-search"
          placeholder="Search SKU or name, e.g. glasses"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={onKey}
          role="combobox"
          aria-expanded={open}
          aria-controls="picker-list"
        />
      </label>
      {open && (
        <ul className="picker-list" id="picker-list" role="listbox" data-testid="product-results">
          {results.length ? (
            results.map((p, i) => (
              <li
                key={p.key}
                role="option"
                aria-selected={i === active}
                className={i === active ? "on" : ""}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(p)}
              >
                <span className="pk-img">{p.image ? <img src={p.image} alt="" /> : <Placeholder />}</span>
                <span className="pk-text">
                  <span className="pk-name">
                    {isStandard(p, customer) && (
                      <span className="std-tag" title="Standard product for this customer">
                        ★ {p.standards.find((c) => sameCustomer(c, customer))}
                      </span>
                    )}
                    {p.name || "Unnamed product"}
                  </span>
                  <span className="pk-sku muted">{p.sku || "No SKU"}</span>
                </span>
              </li>
            ))
          ) : (
            <li className="pk-none muted">No saved product matches “{query}”.</li>
          )}
        </ul>
      )}
    </div>
  );
}
