// Cloudflare Pages Function: served at /api/fetch-link
import { handleFetchLink } from "../../shared/fetch-link.js";

export const onRequestGet = ({ request }) => handleFetchLink(request);
