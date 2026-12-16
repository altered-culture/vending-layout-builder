// Pull product name, description and image URL out of a product page's HTML.
// Pure string parsing so it runs in a serverless function and in the browser.
// Order of preference: JSON-LD Product > Open Graph > Twitter card > <title>/meta.

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", reg: "®", trade: "™", copy: "©", deg: "°", frac12: "½", frac14: "¼", frac34: "¾", times: "×", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", hellip: "…" };

export function decodeEntities(s) {
  return String(s || "")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => safeChar(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => safeChar(parseInt(d, 10)))
    .replace(/&([a-z0-9]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}
function safeChar(code) {
  try {
    return String.fromCodePoint(code);
  } catch {
    return "";
  }
}

const clean = (s) => decodeEntities(String(s || "").replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();

function parseAttrs(tag) {
  const attrs = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*(?:=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  let m;
  const body = tag.replace(/^<\s*[a-zA-Z]+/, "").replace(/\/?>$/, "");
  while ((m = re.exec(body))) attrs[m[1].toLowerCase()] = m[3] ?? m[4] ?? m[5] ?? "";
  return attrs;
}

function metaMap(html) {
  const map = {};
  for (const tag of html.match(/<meta\b[^>]*>/gi) || []) {
    const a = parseAttrs(tag);
    const key = (a.property || a.name || a.itemprop || "").toLowerCase();
    if (key && a.content != null && !(key in map)) map[key] = a.content;
  }
  return map;
}

function asArray(v) {
  return Array.isArray(v) ? v : v == null ? [] : [v];
}

function findProduct(node, depth = 0) {
  if (!node || typeof node !== "object" || depth > 6) return null;
  if (Array.isArray(node)) {
    for (const n of node) {
      const hit = findProduct(n, depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  const types = asArray(node["@type"]).map((t) => String(t).toLowerCase());
  if (types.some((t) => t === "product" || t === "productgroup" || t === "individualproduct")) return node;
  for (const key of ["@graph", "mainEntity", "itemListElement", "item"]) {
    const hit = findProduct(node[key], depth + 1);
    if (hit) return hit;
  }
  return null;
}

function imageFrom(v) {
  for (const item of asArray(v)) {
    if (typeof item === "string" && item) return item;
    if (item && typeof item === "object") {
      const u = item.url || item.contentUrl || item["@id"];
      if (typeof u === "string" && u) return u;
    }
  }
  return "";
}

function jsonLdProduct(html) {
  const blocks = html.match(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>[\s\S]*?<\/script>/gi) || [];
  for (const block of blocks) {
    const raw = block.replace(/^<script[^>]*>/i, "").replace(/<\/script>$/i, "").trim();
    try {
      const product = findProduct(JSON.parse(raw));
      if (product) {
        return {
          title: clean(product.name),
          description: clean(product.description),
          imageUrl: imageFrom(product.image),
          sku: clean(product.sku || product.mpn || product.productID || ""),
        };
      }
    } catch {}
  }
  return null;
}

function absolute(url, base) {
  if (!url) return "";
  try {
    return new URL(decodeEntities(url).trim(), base).href;
  } catch {
    return "";
  }
}

// Drop a trailing " | Site name" style suffix from page titles.
function trimSiteSuffix(title, siteName) {
  if (!title) return title;
  const parts = title.split(/\s+[|–—]\s+|\s+-\s+(?=[^-]+$)/);
  if (parts.length < 2) return title;
  const last = parts[parts.length - 1].trim();
  const site = (siteName || "").trim().toLowerCase();
  if ((site && last.toLowerCase().includes(site)) || last.length <= 30) return parts.slice(0, -1).join(" - ").trim();
  return title;
}

export function extractProduct(html, pageUrl) {
  const meta = metaMap(html);
  const ld = jsonLdProduct(html) || {};
  const siteName = clean(meta["og:site_name"] || meta["application-name"] || "");
  const titleTag = clean((html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i) || [])[1]);
  const linkImg = (html.match(/<link\b[^>]*rel\s*=\s*["']?image_src["']?[^>]*>/i) || [])[0];

  const title = ld.title || clean(meta["og:title"]) || clean(meta["twitter:title"]) || trimSiteSuffix(titleTag, siteName);
  const description =
    ld.description || clean(meta["og:description"]) || clean(meta["twitter:description"]) || clean(meta["description"]);
  const imageUrl = absolute(
    ld.imageUrl ||
      meta["og:image:secure_url"] ||
      meta["og:image"] ||
      meta["og:image:url"] ||
      meta["twitter:image"] ||
      meta["twitter:image:src"] ||
      meta["image"] ||
      (linkImg ? parseAttrs(linkImg).href : ""),
    pageUrl
  );
  const sku = ld.sku || clean(meta["product:retailer_item_id"] || meta["product:sku"] || "");
  return { title: trimSiteSuffix(title, siteName), description, imageUrl, sku, siteName };
}

// Basic guard so the proxy can't be pointed at internal addresses.
export function isAllowedUrl(raw) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (!/^https?:$/.test(u.protocol)) return false;
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) return false;
  if (/^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h)) return false;
  if (h.includes(":") && (h === "::1" || /^(fc|fd|fe80|::ffff:)/.test(h))) return false; // private IPv6 literals
  if (/^\d+$/.test(h)) return false; // integer-form IPs
  return true;
}
