import { api } from '../api.js';
import { useResource } from '../hooks/useResource.js';
import AsyncRegion from './AsyncRegion.jsx';
import { SLOT_CLASS, SLOT_SYMBOL, hourLabel } from '../utils/format.js';

/* Daily schedule of one facility: Available / Pending / Booked / Maintenance / Past. A free slot fills the form. */
export default function Schedule({ facilityId, date, version, canPick, onPick }) {
  const res = useResource(
    () => api(`/facilities/${facilityId}/availability`, { query: { date } }),
    [facilityId, date, version],
    { enabled: !!facilityId && !!date },
  );

  return (
    <section aria-labelledby="h-sched" className="schedule">
      <h3 id="h-sched">Daily schedule{res.data ? `: ${res.data.facility.name}, ${res.data.date}` : ''}</h3>
      {!facilityId || !date
        ? <p className="hint">Choose a facility and a date to see its schedule.</p>
        : (
          <AsyncRegion loading={res.loading} error={res.error} onRetry={res.reload}>
            {res.data && (
              <>
                {canPick && <p className="hint">Select “Use” on a free slot to fill in the booking form.</p>}
                <ol className="slots">
                  {res.data.slots.map((s) => (
                    <li key={s.hour} className={`slot ${SLOT_CLASS[s.status] || ''}`}>
                      <span className="slot-time">{s.label}</span>
                      <span>{SLOT_SYMBOL[s.status] ? `${SLOT_SYMBOL[s.status]} ` : ''}{s.status}</span>
                      {s.status === 'Available' && canPick && (
                        <button type="button" className="secondary" onClick={() => onPick(hourLabel(s.hour))} aria-label={`Use ${s.label}`}>Use</button>
                      )}
                    </li>
                  ))}
                </ol>
              </>
            )}
          </AsyncRegion>
        )}
    </section>
  );
}
