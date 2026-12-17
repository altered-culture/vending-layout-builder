// Netlify Function: team sharing at /api/team, stored in Netlify Blobs.
// Switch it on by setting TEAM_PASSCODE in Site configuration → Environment variables.
import { getStore } from "@netlify/blobs";
import { handleTeam } from "../../shared/team.js";

export default async (request) =>
  handleTeam(request, {
    store: () => getStore({ name: "vending-team", consistency: "strong" }),
    passcode: globalThis.Netlify?.env?.get("TEAM_PASSCODE") ?? process.env.TEAM_PASSCODE,
  });

export const config = { path: "/api/team" };
