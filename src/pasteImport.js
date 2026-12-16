// Turn clipboard / drag-and-drop contents into editor fields.
// Handles: bookmarklet payloads ("VLB1:{...}"), image files, and links.
import { fileToThumb, toThumbDataUrl } from "./linkImport.js";

export const PAYLOAD_PREFIX = "VLB1:";

export function parsePayload(text) {
  const t = (text || "").trim();
  if (!t.startsWith(PAYLOAD_PREFIX)) return null;
  try {
    const d = JSON.parse(t.slice(PAYLOAD_PREFIX.length));
    return d && typeof d === "object" ? d : null;
  } catch {
    return null;
  }
}

// Fields to apply to the draft from a bookmarklet payload.
export async function patchFromPayload(d) {
  const patch = { source: "link" };
  if (d.url) patch.link = String(d.url);
  if (d.title) patch.name = String(d.title);
  if (d.description) patch.description = String(d.description);
  if (d.sku) patch.sku = String(d.sku);
  if (typeof d.image === "string" && d.image.startsWith("data:image/")) {
    try {
      patch.image = await toThumbDataUrl(d.image);
    } catch {}
  }
  return patch;
}

export function looksLikeUrl(text) {
  return /^(https?:\/\/|www\.)\S+$/i.test((text || "").trim());
}

// From a paste or drop event's DataTransfer: { kind: "payload"|"image"|"url"|null, ... }
export async function readTransfer(dt) {
  if (!dt) return { kind: null };
  const text = dt.getData?.("text/plain") || "";
  const payload = parsePayload(text);
  if (payload) return { kind: "payload", payload };
  const file = [...(dt.files || [])].find((f) => f.type.startsWith("image/"));
  if (file) return { kind: "image", image: await fileToThumb(file) };
  if (looksLikeUrl(text)) return { kind: "url", url: text.trim() };
  return { kind: null };
}

// For the Paste button: async Clipboard API (asks permission in some browsers).
export async function readClipboard() {
  if (navigator.clipboard?.read) {
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        if (item.types.includes("text/plain")) {
          const text = await (await item.getType("text/plain")).text();
          const payload = parsePayload(text);
          if (payload) return { kind: "payload", payload };
          if (looksLikeUrl(text)) return { kind: "url", url: text.trim() };
        }
        const imgType = item.types.find((t) => t.startsWith("image/"));
        if (imgType) return { kind: "image", image: await fileToThumb(await item.getType(imgType)) };
      }
      return { kind: null };
    } catch {
      // fall through to readText
    }
  }
  if (navigator.clipboard?.readText) {
    try {
      const text = await navigator.clipboard.readText();
      const payload = parsePayload(text);
      if (payload) return { kind: "payload", payload };
      if (looksLikeUrl(text)) return { kind: "url", url: text.trim() };
      return { kind: null };
    } catch {
      return { kind: "denied" };
    }
  }
  return { kind: "denied" };
}
