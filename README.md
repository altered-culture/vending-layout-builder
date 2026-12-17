# Vending Layout Builder

Mock up a 54-position coil vending cabinet with a side locker bank. Add products by
pasting a product link, which pulls the name, description and photo. Set single or
double coil widths and Min/Max, then preview and export a PNG. You can save as many
machines as you like and switch between them.

## Features

- **Pull from link.** Paste any product page URL, or a direct image URL, and press
  **Pull**. The app reads the page's product data (JSON-LD `Product`, then Open Graph
  and Twitter tags, then `<title>` and meta description) and fills in the name,
  description, SKU (if the page lists one) and photo. Everything stays editable, and
  you can still upload a photo by hand.
- **Grab bookmark, for sites that block Pull (like Fastenal).** Some sites (Fastenal
  uses Akamai bot protection) refuse server-side requests, so **Pull** gets "403 Access
  Denied". Install the bookmark from the *Grab bookmark* panel at the bottom of the
  builder. Then open the product page in your own browser, click the bookmark, come back
  and press **📋 Paste** (or Ctrl/⌘+V). This fills in the name, description, SKU and
  photo. You can also paste a copied image, or drop an image file onto the editor.
- **Item list + Excel export.** Under the machine, a list shows every product in
  motor-position order (lockers last): image, motor position, SKU, description,
  Min/Max and link. Click a row to edit it. **Export to Excel** downloads an `.xlsx`
  with the photos embedded and clickable product links. The spreadsheet library loads
  only when you export.
- **Drag and drop.** Drag a product to an empty spot to move it, or onto another
  product to swap the two. Lockers work the same way. On a phone or tablet, press and
  hold a product for a moment, then drag. Green means the drop fits; red means it
  doesn't, and nothing changes.
- **Import from dashboard.** Copy the List View table from the vending dashboard (from
  the header row down) and paste it into **Import from dashboard**, or choose a
  CSV/Excel file. Check the column guesses, then import into a new machine or replace
  the current one's items. Neighbouring positions like `40,41` become a double coil,
  `L1`-style positions become lockers, and rows whose position isn't on the machine
  are listed and skipped.
- **Machine library.** Every machine is saved automatically in the browser (IndexedDB,
  which has plenty of room for photos). Use the **Machine** dropdown to switch.
  **+ New**, **Duplicate** and **Delete** work on the current machine, and the
  *Machine name* field names it in the list.
- **Back up all / Import JSON.** Saves are per browser and per device. **Back up all**
  downloads every machine in one file. **Import JSON** accepts that backup or a
  single-layout export, including exports from the old builder, and adds them as new
  machines.

## Deploy for free

`npm run build` produces one self-contained file, `dist/index.html`. The link pull
works best with the small server function in this repo, so pick a host that runs it.

### Netlify (recommended)
1. Put this folder in a GitHub repo.
2. In Netlify, choose **Add new site → Import an existing project** and pick the
   repo. `netlify.toml` already sets the build command (`npm run build`), the publish
   folder (`dist`) and the function (`/api/fetch-link`).

### Cloudflare Pages
1. Put this folder in a GitHub repo.
2. In Cloudflare, go to **Workers & Pages → Create → Pages → Connect to Git**.
   Set the build command to `npm run build` and the output directory to `dist`.
   The `functions/` folder is picked up automatically.

### Any static host (GitHub Pages, Netlify Drop, a USB stick…)
Just serve `dist/index.html`. Everything works except that **Pull** falls back to
free public CORS proxies (allorigins, corsproxy.io, codetabs). These are slower and
less reliable, so use Netlify or Cloudflare if you pull links often.

## Notes

- Some big retailers block automated page requests. When that happens the app says
  so. Use the Grab bookmark instead.
- Photos are shrunk to 480 px JPEGs before saving, which keeps machines small and
  lets PNG export work offline.
- The function only fetches public `http(s)` URLs and refuses private or local
  addresses.

## Local development

```
npm install
npm run dev        # builds, then serves on http://localhost:8788 with /api/fetch-link
```
