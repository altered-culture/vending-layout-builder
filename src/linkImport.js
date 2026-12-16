// Client side of "Pull from link".
// 1) Ask this site's own /api/fetch-link function (Netlify / Cloudflare Pages).
// 2) If the host has no functions (GitHub Pages, any static host), fall back to
//    public CORS proxies and parse the page in the browser. Best effort.
import { extractProduct, isAllowedUrl } from "../shared/extract.js";

const PUBLIC_PROXIES = [
  (u) => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}`,
  (u) => `https://corsproxy.io/?url=${encodeURIComponent(u)}`,
  (u) => `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(u)}`,
];

async function timed(url, ms = 15000, opts = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctl.signal });
  } finally {
    clearTimeout(t);
  }
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Image couldn't be read"));
    img.src = src;
  });
}

// Downscale to a JPEG data URL so layouts stay small and PNG export works offline.
export async function toThumbDataUrl(src, max = 480) {
  const img = await loadImage(src);
  const w = img.naturalWidth || max;
  const h = img.naturalHeight || max;
  const k = Math.min(1, max / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w * k));
  canvas.height = Math.max(1, Math.round(h * k));
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.86);
}

export async function fileToThumb(file) {
  const url = URL.createObjectURL(file);
  try {
    return await toThumbDataUrl(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function blobToThumb(blob) {
  const url = URL.createObjectURL(blob);
  try {
    return await toThumbDataUrl(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function viaOwnFunction(link) {
  let res;
  try {
    res = await timed(`/api/fetch-link?url=${encodeURIComponent(link)}`, 25000);
  } catch {
    return { unavailable: true };
  }
  const type = res.headers.get("content-type") || "";
  // 404 / HTML response = this host has no function deployed
  if (!type.includes("application/json")) return { unavailable: true };
  const data = await res.json().catch(() => null);
  if (!data) return { unavailable: true };
  if (!data.ok) return { error: data.error || "Couldn't read that page." };
  let image = null;
  if (data.image) {
    try {
      image = await toThumbDataUrl(data.image);
    } catch {}
  }
  return { result: { title: data.title, description: data.description, sku: data.sku, image, imageUrl: data.imageUrl, url: data.url } };
}

async function viaPublicProxy(link) {
  let lastErr = "Couldn't reach that page through a public proxy.";
  for (const proxy of PUBLIC_PROXIES) {
    try {
      const res = await timed(proxy(link));
      if (!res.ok) {
        lastErr = `Proxy answered HTTP ${res.status}.`;
        continue;
      }
      const type = (res.headers.get("content-type") || "").toLowerCase();
      if (type.startsWith("image/")) {
        const image = await blobToThumb(await res.blob());
        return { result: { title: "", description: "", image, imageUrl: link, url: link } };
      }
      const html = await res.text();
      const info = extractProduct(html, link);
      if (!info.title && !info.imageUrl) {
        lastErr = "No product details found on that page (it may need JavaScript or a login).";
        continue;
      }
      let image = null;
      if (info.imageUrl) {
        try {
          const imgRes = await timed(proxy(info.imageUrl));
          if (imgRes.ok) image = await blobToThumb(await imgRes.blob());
        } catch {}
      }
      return { result: { ...info, image, url: link } };
    } catch (e) {
      lastErr = e.name === "AbortError" ? "The page took too long to load." : lastErr;
    }
  }
  return { error: lastErr };
}

// Returns { ok, title, description, sku, image (data URL|null), imageUrl, url, via } or { ok:false, error }
export async function pullFromLink(raw) {
  let link = raw.trim();
  if (link && !/^https?:\/\//i.test(link)) link = `https://${link}`;
  if (!isAllowedUrl(link)) return { ok: false, error: "Enter a full link to a public product page." };

  const own = await viaOwnFunction(link);
  if (own.result) return { ok: true, via: "server", ...own.result };
  if (own.error) return { ok: false, error: own.error };

  const pub = await viaPublicProxy(link);
  if (pub.result) return { ok: true, via: "public-proxy", ...pub.result };
  return { ok: false, error: pub.error };
}
