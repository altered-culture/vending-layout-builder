import { useState } from "react";
import { testTeam } from "./team.js";

function ago(t) {
  if (!t) return "";
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 10) return "just now";
  if (s < 60) return `${s} s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  return new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export default function TeamPanel({ team, status, onConnect, onLeave, onRename, onSyncNow, onClose }) {
  const [passcode, setPasscode] = useState("");
  const [name, setName] = useState(team?.name || "");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function connect(e) {
    e.preventDefault();
    if (!passcode.trim() || !name.trim()) return setError("Enter the team passcode and your name.");
    setBusy(true);
    setError(null);
    try {
      const cfg = { passcode: passcode.trim(), name: name.trim() };
      await testTeam(cfg);
      onConnect(cfg);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="Team sharing" onClick={onClose}>
      <div className="modal-card team-card" onClick={(e) => e.stopPropagation()} data-testid="team-panel">
        <div className="pp-head">
          <h2>Team sharing</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        {team ? (
          <>
            <div className={`team-status ${status.state}`} data-testid="team-status">
              <span className="dot" />
              <div>
                <b>
                  {status.state === "syncing"
                    ? "Syncing…"
                    : status.state === "error"
                      ? "Sync problem"
                      : status.at
                        ? `Synced ${ago(status.at)}`
                        : "Connected"}
                </b>
                <div className="small">{status.state === "error" ? status.message : `Signed in as ${team.name}. Everything here is shared with your team.`}</div>
              </div>
            </div>
            <p className="small muted">
              Machines and saved products sync about every 30 seconds and a few seconds after you change something. If two
              people change the same machine at once, the team's version keeps the name and yours is saved next to it as
              "… (my changes)", so nothing is lost. Blank machines and demo machines aren't shared until you use them.
            </p>
            <label className="field">
              <span>Your name (shown to teammates)</span>
              <input value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name.trim() !== team.name && onRename(name.trim())} data-testid="team-name" />
            </label>
            <div className="modal-actions">
              <button type="button" className="btn primary" onClick={onSyncNow} disabled={status.state === "syncing"} data-testid="team-sync">
                Sync now
              </button>
              <span className="spacer" />
              <button type="button" className="btn ghost danger-text" onClick={onLeave} data-testid="team-leave">
                Stop sharing on this device
              </button>
            </div>
          </>
        ) : (
          <form onSubmit={connect} className="team-form">
            <p>
              Share your machines and saved products with coworkers. Everyone who opens this site and enters the same team
              passcode sees and edits the same machines, on any computer, tablet or phone.
            </p>
            <details className="team-setup">
              <summary>First time? Switch it on in Netlify (once, about 2 minutes)</summary>
              <ol>
                <li>
                  In Netlify, open this site, then <b>Site configuration → Environment variables → Add a variable</b>.
                </li>
                <li>
                  Key: <code>TEAM_PASSCODE</code>. Value: a passcode only your team knows (at least 6 characters; longer is
                  safer). Save.
                </li>
                <li>
                  Go to <b>Deploys → Trigger deploy → Deploy site</b> and wait for it to finish.
                </li>
                <li>Come back here, enter the passcode and your name, and press Connect.</li>
                <li>Send your coworker the site link and the passcode. They do the same step 4.</li>
              </ol>
            </details>
            <label className="field">
              <span>Team passcode</span>
              <div className="pw-row">
                <input
                  type={show ? "text" : "password"}
                  autoComplete="current-password"
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  data-testid="team-passcode"
                />
                <button type="button" className="btn ghost" onClick={() => setShow((v) => !v)}>
                  {show ? "Hide" : "Show"}
                </button>
              </div>
            </label>
            <label className="field">
              <span>Your name (shown to teammates)</span>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Sam" data-testid="team-name" />
            </label>
            <p className="small muted">
              The machines and saved products already in this browser will be shared with everyone who has the passcode.
            </p>
            {error && (
              <p className="note error" data-testid="team-error">
                {error}
              </p>
            )}
            <div className="modal-actions end">
              <button type="button" className="btn ghost" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="btn primary" disabled={busy} data-testid="team-connect">
                {busy ? "Checking…" : "Connect"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
