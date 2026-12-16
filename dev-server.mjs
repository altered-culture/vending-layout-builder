// Local preview: serves dist/ and runs the same /api/fetch-link handler the
// Netlify / Cloudflare functions use.  npm run dev  ->  http://localhost:8788
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { handleFetchLink } from "./shared/fetch-link.js";

const port = Number(process.env.PORT) || 8788;
createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  if (url.pathname === "/api/fetch-link") {
    const out = await handleFetchLink(new Request(url));
    res.writeHead(out.status, Object.fromEntries(out.headers));
    return res.end(Buffer.from(await out.arrayBuffer()));
  }
  try {
    const file = url.pathname.startsWith("/vendor/") && !url.pathname.includes("..") ? `dist${url.pathname}` : "dist/index.html";
    const body = await readFile(file);
    res.writeHead(200, { "content-type": file.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8" });
    res.end(body);
  } catch {
    res.writeHead(500).end("Run npm run build first.");
  }
}).listen(port, () => console.log(`Vending Layout Builder on http://localhost:${port}`));
