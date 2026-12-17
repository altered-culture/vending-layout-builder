// Cloudflare Pages: team sharing uses Netlify Blobs, so it's only on the Netlify version.
export const onRequest = () =>
  new Response(JSON.stringify({ error: "unsupported", message: "Team sharing needs the site to be hosted on Netlify." }), {
    status: 501,
    headers: { "content-type": "application/json" },
  });
