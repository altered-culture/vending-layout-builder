// Netlify Function: served at /api/fetch-link (see netlify.toml)
import { handleFetchLink } from "../../shared/fetch-link.js";

export default async (request) => handleFetchLink(request);

export const config = { path: "/api/fetch-link" };
