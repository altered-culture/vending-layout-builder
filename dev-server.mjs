// Local preview: serves dist/ and runs the same /api/fetch-link handler the
// Netlify / Cloudflare functions use.  npm run dev  ->  http://localhost:8788
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { handleFetchLink } from "./shared/fetch-link.js";
import { handleTeam, memoryStore } from "./shared/team.js";

// Team sharing for local testing: TEAM_PASSCODE=something npm run dev (kept in memory only).
const teamStore = memoryStore();

const port = Number(process.env.PORT) || 8788;
createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  if (url.pathname === "/api/fetch-link") {
    const out = await handleFetchLink(new Request(url));
    res.writeHead(out.status, Object.fromEntries(out.headers));
    return res.end(Buffer.from(await out.arrayBuffer()));
  }
  if (url.pathname === "/api/team") {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const out = await handleTeam(new Request(url, { method: req.method, headers: req.headers, body }), {
      store: teamStore,
      passcode: process.env.TEAM_PASSCODE,
    });
    res.writeHead(out.status, Object.fromEntries(out.headers));
    return res.end(Buffer.from(await out.arrayBuffer()));
  }
  try {
    const file = url.pathname.startsWith("/vendor/") && !url.pathname.includes("..") ? `dist${url.pathname}` : "dist/index.html";
    const body = await readFile(file);
    res.writeHead(200, { "content-type": /\.m?js$/.test(file) ? "text/javascript" : "text/html; charset=utf-8" });
    res.end(body);
  } catch {
    res.writeHead(500).end("Run npm run build first.");
  }
}).listen(port, () => console.log(`Vending Layout Builder on http://localhost:${port}`));
