import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useResource, useDebounced } from '../hooks/useResource.js';
import AsyncRegion from './AsyncRegion.jsx';
import FacilityFilters from './FacilityFilters.jsx';
import FacilityCard from './FacilityCard.jsx';
import BookingForm from './BookingForm.jsx';
import Schedule from './Schedule.jsx';
import { Field } from './Field.jsx';

const PREF_KEY = 'sfb.pref.typeFilter';       // the only preference kept in the browser (not sensitive)
const readPref = () => { try { return localStorage.getItem(PREF_KEY) || ''; } catch { return ''; } };
const savePref = (v) => { try { localStorage.setItem(PREF_KEY, v); } catch { /* ignore */ } };

export default function BookView({ user, config, version, onSaved, editing, onStopEdit, onSignIn }) {
  const [filters, setFilters] = useState({ q: '', type: readPref(), minCapacity: '', free: '' });
  const [selection, setSelection] = useState({ facilityId: '', date: config.today });
  const [pick, setPick] = useState(null);

  const dq = useDebounced(filters.q);
  const dcap = useDebounced(filters.minCapacity);
  const isMember = user?.role === 'Member';

  useEffect(() => { if (editing) setSelection({ facilityId: editing.facilityId, date: editing.date }); }, [editing]);
  useEffect(() => savePref(filters.type), [filters.type]);

  const list = useResource(
    () => api('/facilities', { query: { q: dq, type: filters.type, minCapacity: dcap, free: filters.free, date: selection.date } }),
    [dq, filters.type, dcap, filters.free, selection.date, version],
  );
  const everything = useResource(() => api('/facilities'), [version]);

  const facilities = list.data?.facilities ?? [];
  const types = everything.data?.types ?? [];
  const clear = () => setFilters({ q: '', type: '', minCapacity: '', free: '' });

  return (
    <div className="layout">
      <FacilityFilters filters={filters} types={types} onChange={setFilters} onClear={clear} />
      <div className="content">
        {!user && (
          <div className="filters-date">
            <Field id="guestDate" label="Date to check" type="date" min={config.today} max={undefined} value={selection.date}
              onChange={(e) => setSelection((s) => ({ ...s, date: e.target.value || config.today }))} />
          </div>
        )}

        <section id="facilities" aria-labelledby="h-fac">
          <h2 id="h-fac">Facilities</h2>
          <AsyncRegion loading={list.loading} error={list.error} onRetry={list.reload} isEmpty={!list.loading && facilities.length === 0} emptyText="No facilities match your filters.">
            <div className="card-grid">
              {facilities.map((f) => (
                <FacilityCard key={f.id} facility={f} date={selection.date} selected={f.id === selection.facilityId}
                  onSelect={(id) => setSelection((s) => ({ ...s, facilityId: id }))} />
              ))}
            </div>
          </AsyncRegion>
        </section>

        <section id="booking" aria-labelledby="h-book">
          <h2 id="h-book">Book a slot</h2>
          {!user && (
            <p className="empty">
              Sign in to book a slot or see your bookings.{' '}
              <button type="button" onClick={onSignIn}>Sign in</button>
            </p>
          )}
          {user?.role === 'Manager' && (
            <p className="empty">Managers approve requests and block time for maintenance. Members make the bookings.</p>
          )}
          <div className="booking-grid">
            {isMember && everything.data && (
              <BookingForm key={editing?.id ?? 'new'} user={user} config={config} facilities={everything.data.facilities}
                facilityId={selection.facilityId} date={selection.date} onSelection={setSelection} pick={pick}
                editing={editing} version={version} onSaved={onSaved} onStopEdit={onStopEdit} />
            )}
            {isMember && everything.error && <AsyncRegion error={everything.error} onRetry={everything.reload} />}
            <Schedule facilityId={selection.facilityId} date={selection.date} version={version} canPick={isMember}
              onPick={(start) => setPick({ start, n: Date.now() })} />
          </div>
        </section>
      </div>
    </div>
  );
}
