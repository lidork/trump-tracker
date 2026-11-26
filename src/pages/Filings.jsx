import { useSummary } from '../lib/data.js';
import { date, int } from '../lib/format.js';

export default function Filings() {
  const { data } = useSummary();
  if (!data) return <div className="loading">Loading…</div>;
  return (
    <>
      <section className="hero">
        <h1>Source filings</h1>
        <p>Periodic transaction reports (OGE Form 278-T) published by the Office of Government Ethics. New reports are picked up automatically each day.</p>
      </section>
      <section className="card section">
        <div className="table-wrap">
          <table>
            <thead><tr><th>Filed</th><th>Trades covered</th><th className="num">Rows</th><th>Status</th><th>PDF</th></tr></thead>
            <tbody>
              {[...data.filings].reverse().map((f) => (
                <tr key={f.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{date(f.filed)}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{f.from ? `${date(f.from)} – ${date(f.to)}` : '—'}</td>
                  <td className="num">{int(f.rows)}</td>
                  <td>
                    {f.status === 'ok' ? <span className="tag B">Parsed</span> : <span className="tag S">Needs review</span>}
                    {f.problems?.length > 0 && <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>{f.problems.join('; ')}</div>}
                  </td>
                  <td><a className="link" href={f.url} target="_blank" rel="noreferrer">{f.label}</a></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
