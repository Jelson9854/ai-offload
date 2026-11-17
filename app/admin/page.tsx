import { isAdmin } from "@/lib/session";
import { listParticipants, listSubmissions } from "@/lib/store";
import { AdminLogin, CodeGenerator } from "./admin-client";

export const dynamic = "force-dynamic";

const fmt = (t: number | null) => (t ? new Date(t).toLocaleString() : "");

export default async function AdminPage() {
  if (!(await isAdmin())) {
    return (
      <main>
        <h1>Admin</h1>
        <div className="panel">
          <AdminLogin />
        </div>
      </main>
    );
  }
  const subs = listSubmissions();
  const participants = listParticipants();
  return (
    <main className="wide">
      <h1>Admin</h1>
      <div className="panel">
        <h2 style={{ marginTop: 0 }}>Export</h2>
        <div className="actions" style={{ marginTop: 0 }}>
          <a className="btn" href="/api/admin/export?all=1">
            All finalized submissions (JSON)
          </a>
          <a className="btn secondary" href="/api/admin/export?demographics=1">
            Demographics (JSON)
          </a>
        </div>
      </div>

      <div className="panel">
        <h2 style={{ marginTop: 0 }}>Submissions ({subs.length})</h2>
        {/* All values render as text nodes; nothing is injected as HTML (README 15.2). */}
        <table className="table">
          <thead>
            <tr>
              <th>Participant</th>
              <th>Course</th>
              <th>Status</th>
              <th>Capture</th>
              <th>Messages</th>
              <th>Duplicate flag</th>
              <th>Started</th>
              <th>Finalized</th>
              <th>Completion code</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {subs.map((s) => (
              <tr key={s.id}>
                <td>
                  <code>{s.participantCode}</code>
                </td>
                <td>{s.course}</td>
                <td>{s.status}</td>
                <td>
                  {s.captureMethod ?? "—"}
                  {s.provider ? ` (${s.provider})` : ""}
                  {s.captureMethod === "paste" && <span className="tag">editable</span>}
                  {!s.captureMethod && s.jobStatus && (
                    <div className="muted small">
                      job: {s.jobStatus}
                      {s.jobFailure ? ` — ${s.jobFailure}` : ""}
                    </div>
                  )}
                </td>
                <td>{s.messageCount}</td>
                <td>{s.duplicateFlag ? <strong style={{ color: "var(--err-ink)" }}>{s.duplicateFlag}</strong> : ""}</td>
                <td className="small">{fmt(s.startedAt)}</td>
                <td className="small">{fmt(s.finalizedAt)}</td>
                <td>
                  <code>{s.completionCode ?? ""}</code>
                </td>
                <td>
                  <a href={`/api/admin/export?id=${s.id}`}>JSON</a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="panel">
        <h2 style={{ marginTop: 0 }}>Participant codes ({participants.length})</h2>
        <CodeGenerator />
        <details style={{ marginTop: 12 }}>
          <summary>Show all codes</summary>
          <ul className="small">
            {participants.map((p) => (
              <li key={p.id}>
                <code>{p.participantCode}</code> <span className="muted">{fmt(p.createdAt)}</span>
              </li>
            ))}
          </ul>
        </details>
      </div>
    </main>
  );
}
