import { useEffect, useRef, useState } from "react";

/* global __BOOKMARKLET__ */
const HREF = typeof __BOOKMARKLET__ === "string" ? __BOOKMARKLET__ : "";

// Install panel for the "Grab for Vending Builder" bookmarklet.
export default function GrabSetup() {
  const linkRef = useRef(null);
  const [copied, setCopied] = useState(false);

  // React blocks javascript: hrefs in JSX, so set it on the DOM node.
  useEffect(() => {
    linkRef.current?.setAttribute("href", HREF);
  }, []);

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(HREF);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } catch {}
  }

  return (
    <details className="grab-setup" data-testid="grab-setup">
      <summary>Grab bookmark — for sites that block Pull (like Fastenal)</summary>
      <p>
        Some sites refuse automatic requests, so <b>Pull</b> can't read them. The Grab bookmark reads the product page you
        have open in your own browser and copies its name, description, SKU and photo for this builder.
      </p>
      <ol>
        <li>
          <b>Install once.</b> On a computer, show your bookmarks bar, then drag this button onto it:{" "}
          <a ref={linkRef} className="btn grab-link" onClick={(e) => e.preventDefault()} title="Drag me to your bookmarks bar" data-testid="grab-link">
            ⤓ Grab for Vending Builder
          </a>
          <br />
          <span className="muted small">
            iPad / iPhone: bookmark any page, then edit that bookmark and replace its address with this code:{" "}
            <button type="button" className="btn ghost" onClick={copyCode}>
              {copied ? "Copied ✓" : "Copy bookmark code"}
            </button>
          </span>
        </li>
        <li>
          <b>Use it.</b> In the builder, tap a position to open the product editor. In another tab, open the product page
          (for example on fastenal.com) and click the bookmark. You'll see a "Copied" note.
        </li>
        <li>
          Come back here and press <b>📋 Paste</b> (or Ctrl/⌘+V). The name, description, SKU and photo fill in. Then Save.
        </li>
      </ol>
      <p className="muted small">
        No photo captured? Right-click (or long-press) the product image, choose Copy Image, and paste it into the editor.
      </p>
    </details>
  );
}
