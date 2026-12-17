// Team sharing API (/api/team). Everyone who knows the team passcode (the
// TEAM_PASSCODE environment variable on the host) reads and writes the same
// machines and saved products. Each machine / product is one JSON entry, and
// writes are conditional on the ETag the browser last saw, so two people
// editing at once never silently overwrite each other.
//
// `store` follows the Netlify Blobs API: list({prefix}), getWithMetadata(key,
// {type:"json"}), setJSON(key, data, {onlyIfNew|onlyIfMatch}) -> {modified, etag}.
//
//   GET  /api/team                         -> { machines:[{id,etag}], products:[{id,etag}] }
//   GET  /api/team?kind=machine&id=…       -> { etag, data }
//   PUT  /api/team?kind=machine&id=…       body { base: etag|null, data } -> { etag } | 409 { etag, data }
// Deleting is a PUT of { deleted: true } so other browsers learn about it.

const PREFIX = { machine: "m/", product: "p/" };
const MAX_BODY = 5.5 * 1024 * 1024; // Netlify functions accept ~6 MB requests

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

function sameSecret(a, b) {
  const x = new TextEncoder().encode(String(a));
  const y = new TextEncoder().encode(String(b));
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

function validId(kind, id) {
  if (typeof id !== "string") return false;
  if (kind === "machine") return /^[A-Za-z0-9_-]{1,100}$/.test(id);
  return id.length > 0 && id.length <= 300;
}

const blobKey = (kind, id) => PREFIX[kind] + encodeURIComponent(id);

async function listAll(store, kind) {
  const { blobs } = await store.list({ prefix: PREFIX[kind] });
  return blobs.map((b) => ({ id: decodeURIComponent(b.key.slice(PREFIX[kind].length)), etag: b.etag }));
}

// `store` may be a function that opens the store (called only after the passcode checks out).
export async function handleTeam(request, { store: openStore, passcode }) {
  if (!passcode || passcode.length < 6) {
    return json(503, { error: "not-configured", message: "Team sharing isn't switched on for this site yet: set TEAM_PASSCODE (6+ characters) in the host's environment variables and redeploy." });
  }
  if (!sameSecret(request.headers.get("x-team-passcode") || "", passcode)) {
    await new Promise((r) => setTimeout(r, 500)); // slow down guessing
    return json(401, { error: "wrong-passcode", message: "That team passcode isn't right." });
  }

  const url = new URL(request.url);
  const kind = url.searchParams.get("kind");
  const id = url.searchParams.get("id");

  try {
    const store = typeof openStore === "function" ? openStore() : openStore;
    if (request.method === "GET" && !kind) {
      const [machines, products] = await Promise.all([listAll(store, "machine"), listAll(store, "product")]);
      return json(200, { machines, products });
    }

    if (!PREFIX[kind] || !validId(kind, id)) return json(400, { error: "bad-request", message: "Unknown item." });
    const key = blobKey(kind, id);

    if (request.method === "GET") {
      const got = await store.getWithMetadata(key, { type: "json" });
      return got ? json(200, { etag: got.etag, data: got.data }) : json(404, { error: "not-found" });
    }

    if (request.method === "PUT") {
      const size = Number(request.headers.get("content-length") || 0);
      if (size > MAX_BODY) return json(413, { error: "too-big", message: "This machine is too large to share (too many big photos)." });
      const text = await request.text();
      if (text.length > MAX_BODY) return json(413, { error: "too-big", message: "This machine is too large to share (too many big photos)." });
      let body;
      try {
        body = JSON.parse(text);
      } catch {
        return json(400, { error: "bad-request", message: "Not JSON." });
      }
      const data = body?.data;
      if (!data || typeof data !== "object" || Array.isArray(data)) return json(400, { error: "bad-request", message: "Missing data." });
      if ((kind === "machine" ? data.id : data.key) !== id) return json(400, { error: "bad-request", message: "Item id mismatch." });
      const base = typeof body.base === "string" && body.base ? body.base : null;
      const res = await store.setJSON(key, data, base ? { onlyIfMatch: base } : { onlyIfNew: true });
      if (!res.modified) {
        const cur = await store.getWithMetadata(key, { type: "json" });
        return json(409, { error: "conflict", etag: cur?.etag ?? null, data: cur?.data ?? null });
      }
      return json(200, { etag: res.etag });
    }

    return json(405, { error: "method-not-allowed" });
  } catch (e) {
    return json(500, { error: "storage", message: `Team storage error: ${e?.message || e}` });
  }
}

// In-memory store with the same API, for the local dev server and tests.
export function memoryStore() {
  const map = new Map();
  let n = 0;
  return {
    async list({ prefix = "" } = {}) {
      return { blobs: [...map].filter(([k]) => k.startsWith(prefix)).map(([key, v]) => ({ key, etag: v.etag })), directories: [] };
    },
    async getWithMetadata(key) {
      const v = map.get(key);
      return v ? { data: JSON.parse(v.json), etag: v.etag, metadata: {} } : null;
    },
    async setJSON(key, data, opts = {}) {
      const cur = map.get(key);
      if (opts.onlyIfNew && cur) return { modified: false };
      if (opts.onlyIfMatch && cur?.etag !== opts.onlyIfMatch) return { modified: false };
      const etag = `"${++n}-${Date.now().toString(36)}"`;
      map.set(key, { json: JSON.stringify(data), etag });
      return { modified: true, etag };
    },
  };
}
