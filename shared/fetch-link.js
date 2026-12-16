// Server side of "Pull from link": fetch a product page, extract name /
// description / image, and return the image inline as a data URL so the
// browser never needs cross-origin access. Uses only web-standard APIs, so the
// same handler runs on Netlify Functions and Cloudflare Pages Functions.
import { extractProduct, isAllowedUrl } from "./extract.js";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const MAX_HTML = 3 * 1024 * 1024;
const MAX_IMAGE = 6 * 1024 * 1024;

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

async function fetchWithTimeout(url, opts = {}, ms = 12000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, { redirect: "follow", ...opts, signal: ctl.signal });
  } finally {
    clearTimeout(t);
  }
}

function toBase64(buf) {
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

async function fetchImage(url, referer) {
  if (!url || !isAllowedUrl(url)) return null;
  try {
    const res = await fetchWithTimeout(url, {
      headers: { "user-agent": UA, accept: "image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8", referer },
    });
    if (!res.ok) return null;
    const type = (res.headers.get("content-type") || "").split(";")[0].trim();
    if (!type.startsWith("image/")) return null;
    const buf = await res.arrayBuffer();
    if (buf.byteLength > MAX_IMAGE) return null;
    return `data:${type};base64,${toBase64(buf)}`;
  } catch {
    return null;
  }
}

export async function handleFetchLink(request) {
  const target = new URL(request.url).searchParams.get("url") || "";
  if (!isAllowedUrl(target)) return json({ ok: false, error: "Enter a full http(s) link to a public page." }, 400);

  let res;
  try {
    res = await fetchWithTimeout(target, {
      headers: {
        "user-agent": UA,
        accept: "text/html,application/xhtml+xml,image/*;q=0.9,*/*;q=0.8",
        "accept-language": "en-US,en;q=0.9",
      },
    });
  } catch (e) {
    return json({ ok: false, error: e.name === "AbortError" ? "The site took too long to respond." : "Couldn't reach that site." }, 502);
  }
  if (!res.ok)
    return json(
      {
        ok: false,
        error:
          res.status === 403 || res.status === 429
            ? `This site blocks automatic requests (HTTP ${res.status}). Open the page in your browser, click the Grab bookmark, then press Paste here.`
            : `The site answered HTTP ${res.status}.`,
      },
      502
    );

  const finalUrl = res.url || target;
  const type = (res.headers.get("content-type") || "").toLowerCase();

  // A direct image link: use it as the photo.
  if (type.startsWith("image/")) {
    const image = await fetchImage(finalUrl, finalUrl);
    return json({ ok: !!image, url: finalUrl, title: "", description: "", imageUrl: finalUrl, image, error: image ? undefined : "Image too large." });
  }

  const buf = await res.arrayBuffer();
  const html = new TextDecoder("utf-8").decode(buf.byteLength > MAX_HTML ? buf.slice(0, MAX_HTML) : buf);
  const info = extractProduct(html, finalUrl);
  const image = await fetchImage(info.imageUrl, finalUrl);
  if (!info.title && !info.description && !image)
    return json({ ok: false, error: "No product details found on that page (it may need JavaScript or a login)." }, 422);
  return json({ ok: true, url: finalUrl, ...info, image });
}
