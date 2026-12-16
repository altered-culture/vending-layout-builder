// "Grab for Vending Builder" bookmarklet. Runs on a product page in the
// user's own browser (e.g. fastenal.com, which blocks server-side requests),
// reads the product details from the rendered page and copies them to the
// clipboard as "VLB1:{json}" for the builder's Paste button.
// Built into a javascript: URL by build.mjs.
(async () => {
  const MAX = 480;
  const text = (s) => (s || "").replace(/\s+/g, " ").trim();
  const meta = (...keys) => {
    for (const k of keys) {
      const el = document.querySelector(`meta[property="${k}"],meta[name="${k}"],meta[itemprop="${k}"]`);
      if (el && el.content) return text(el.content);
    }
    return "";
  };

  function findProduct(node, depth = 0) {
    if (!node || typeof node !== "object" || depth > 6) return null;
    if (Array.isArray(node)) {
      for (const n of node) {
        const hit = findProduct(n, depth + 1);
        if (hit) return hit;
      }
      return null;
    }
    const types = [].concat(node["@type"] || []).map((t) => String(t).toLowerCase());
    if (types.includes("product")) return node;
    for (const k of ["@graph", "mainEntity", "itemListElement", "item"]) {
      const hit = findProduct(node[k], depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  let ld = null;
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      ld = findProduct(JSON.parse(s.textContent));
      if (ld) break;
    } catch {}
  }
  const ldImage = ld && [].concat(ld.image || []).map((i) => (typeof i === "string" ? i : i && (i.url || i.contentUrl)))[0];

  const h1 = document.querySelector("h1");
  const title = text(ld && ld.name) || meta("og:title", "twitter:title") || text(h1 && h1.textContent) || text(document.title);
  const description = text(ld && ld.description) || meta("og:description", "twitter:description", "description");

  // SKU: structured data, then the URL (/details/0235323), then "Part No" text near the title
  let sku = text(ld && (ld.sku || ld.mpn || ld.productID));
  if (!sku) sku = (location.pathname.match(/\/details\/([A-Za-z0-9-]+)/) || [])[1] || "";
  if (!sku) {
    const m = document.body.innerText.match(/(?:Part\s*(?:No|Number|#)|SKU|Item\s*#)\.?\s*:?\s*([A-Za-z0-9-]{3,})/i);
    if (m) sku = m[1];
  }

  // Image: the biggest visible product-ish picture on the page wins over og:image
  // (og:image is often a site logo on retail sites).
  const imgs = [...document.images]
    .filter((im) => im.complete && im.naturalWidth >= 120 && im.naturalHeight >= 120)
    .map((im) => {
      const r = im.getBoundingClientRect();
      const visible = r.width > 60 && r.height > 60 && r.bottom > 0 && r.top < innerHeight * 1.5;
      return { im, score: (visible ? 1 : 0.2) * r.width * r.height };
    })
    .sort((a, b) => b.score - a.score);
  const ogImg = (ldImage || meta("og:image", "twitter:image")) || "";
  const best = imgs[0] && imgs[0].im;
  const imageUrl = best ? best.currentSrc || best.src : ogImg ? new URL(ogImg, location.href).href : "";

  function draw(source, w, h) {
    const k = Math.min(1, MAX / Math.max(w, h));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w * k));
    c.height = Math.max(1, Math.round(h * k));
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(source, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.86); // throws if the canvas is cross-origin tainted
  }
  let image = null;
  if (best) {
    try {
      image = draw(best, best.naturalWidth, best.naturalHeight);
    } catch {}
  }
  if (!image && imageUrl) {
    try {
      const blob = await (await fetch(imageUrl, { credentials: "include" })).blob();
      const bmp = await createImageBitmap(blob);
      image = draw(bmp, bmp.width, bmp.height);
    } catch {}
  }

  const payload = "VLB1:" + JSON.stringify({ title, description, sku, image, imageUrl, url: location.href });

  async function copy(s) {
    try {
      await navigator.clipboard.writeText(s);
      return true;
    } catch {}
    const ta = document.createElement("textarea");
    ta.value = s;
    ta.style.cssText = "position:fixed;top:0;left:0;opacity:0";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {}
    ta.remove();
    return ok;
  }
  const ok = await copy(payload);

  const box = document.createElement("div");
  box.style.cssText =
    "position:fixed;z-index:2147483647;top:16px;right:16px;max-width:340px;background:#fff;color:#1d2733;border:3px solid #1f5fae;border-radius:12px;padding:14px 16px;font:15px/1.4 -apple-system,Segoe UI,Arial,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.3)";
  const strong = document.createElement("strong");
  strong.textContent = ok ? "Copied for Vending Builder" : "Couldn't copy automatically";
  const p = document.createElement("div");
  p.textContent = ok
    ? `${title || "Product"}${sku ? " · " + sku : ""}${image ? "" : " (no photo captured)"}. Go back to the builder and press Paste in the product editor.`
    : "Your browser blocked clipboard access. Try clicking the bookmark again.";
  box.append(strong, p);
  if (image) {
    const im = document.createElement("img");
    im.src = image;
    im.style.cssText = "display:block;max-width:120px;max-height:120px;margin-top:8px";
    box.append(im);
  }
  box.onclick = () => box.remove();
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 8000);
})();
