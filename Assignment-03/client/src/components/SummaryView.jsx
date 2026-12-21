import { api } from '../api.js';
import { useResource } from '../hooks/useResource.js';
import AsyncRegion from './AsyncRegion.jsx';
import StatusBadge from './StatusBadge.jsx';
import { endLabel, money } from '../utils/format.js';

function Stat({ label, value }) {
  return <li className="stat"><span className="stat-value">{value}</span><span className="stat-label">{label}</span></li>;
}

/* NEW in Assignment 3: role-aware summary built from MongoDB aggregation on the server */
export default function SummaryView({ user, version }) {
  const res = useResource(() => api('/summary'), [version]);
  const s = res.data;
  const isManager = user.role === 'Manager';

  return (
    <section aria-labelledby="h-summary">
      <h2 id="h-summary">{isManager ? 'Summary for all facilities' : 'My summary'}</h2>
      <AsyncRegion loading={res.loading} error={res.error} onRetry={res.reload} isEmpty={!res.loading && s?.totals.bookings === 0} emptyText="There are no bookings to summarise yet.">
        {s && (
          <>
            <ul className="stat-grid">
              <Stat label="Bookings in total" value={s.totals.bookings} />
              <Stat label={isManager ? 'Income (approved and completed)' : 'Spent (approved and completed)'} value={money(s.totals.income)} />
              <Stat label="Cancellation fees" value={money(s.totals.fees)} />
              <Stat label={isManager ? 'Waiting for your decision' : 'Waiting for approval'} value={s.totals.awaitingApproval} />
            </ul>

            <h3>Bookings by status</h3>
            <ul className="bars">
              {Object.entries(s.totals.byStatus).map(([status, n]) => (
                <li key={status}>
                  <StatusBadge status={status} />
                  <span className="bar" role="img" aria-label={`${n} ${status}`}><span style={{ width: `${s.totals.bookings ? (n / s.totals.bookings) * 100 : 0}%` }} /></span>
                  <span className="bar-value">{n}</span>
                </li>
              ))}
            </ul>

            {isManager && (
              <>
                <h3>Facilities</h3>
                <div className="table-wrap">
                  <table>
                    <caption>Income and use per facility</caption>
                    <thead><tr><th scope="col">Facility</th><th scope="col">Paid bookings</th><th scope="col">Hours</th><th scope="col">Income</th><th scope="col">Booked in the next 7 days</th></tr></thead>
                    <tbody>
                      {s.facilities.map((f) => (
                        <tr key={f.id}>
                          <td data-label="Facility">{f.name} <span className="reason">{f.type}</span></td>
                          <td data-label="Paid bookings">{f.bookings}</td>
                          <td data-label="Hours">{f.hoursBooked}</td>
                          <td data-label="Income">{money(f.income)}</td>
                          <td data-label="Next 7 days">
                            <span className="bar" role="img" aria-label={`${f.utilisationNext7Days} percent booked`}><span style={{ width: `${f.utilisationNext7Days}%` }} /></span>
                            <span className="bar-value">{f.utilisationNext7Days}%</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <h3>Bookings per day, next 7 days</h3>
                <ul className="day-list">
                  {s.days.map((d) => <li key={d.date}><span>{d.date}</span><strong>{d.bookings}</strong></li>)}
                </ul>
              </>
            )}

            <h3>{isManager ? 'Next bookings' : 'My next bookings'}</h3>
            {s.upcoming.length === 0
              ? <p className="empty">No upcoming bookings.</p>
              : (
                <ul className="upcoming">
                  {s.upcoming.map((b) => (
                    <li key={b.id}>
                      <span>{b.facilityName}, {b.date}, {b.start} to {endLabel(b.start, b.duration)}{isManager ? ` (${b.memberName})` : ''}</span>
                      <StatusBadge status={b.status} />
                    </li>
                  ))}
                </ul>
              )}
          </>
        )}
      </AsyncRegion>
    </section>
  );
}
