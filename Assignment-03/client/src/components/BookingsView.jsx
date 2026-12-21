import { useState } from 'react';
import { api } from '../api.js';
import { useResource, useDebounced } from '../hooks/useResource.js';
import AsyncRegion from './AsyncRegion.jsx';
import StatusBadge from './StatusBadge.jsx';
import ConfirmPanel from './ConfirmPanel.jsx';
import { Field, SelectField } from './Field.jsx';
import { endLabel, money } from '../utils/format.js';

const STATUSES = ['Pending', 'Approved', 'Rejected', 'Cancelled', 'Completed'];

/* Members see their own bookings; the Manager sees everyone's and can approve or reject. */
export default function BookingsView({ user, version, refresh, notify, onEdit }) {
  const isManager = user.role === 'Manager';
  const [filters, setFilters] = useState({ status: '', date: '', q: '' });
  const [panel, setPanel] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const dq = useDebounced(filters.q);

  const res = useResource(() => api('/bookings', { query: { status: filters.status, date: filters.date, q: dq } }), [filters.status, filters.date, dq, version]);
  const bookings = res.data?.bookings ?? [];
  const filtered = !!(filters.status || filters.date || filters.q);
  const set = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value }));
  const label = (b) => `${b.facilityName}, ${b.date}, ${b.start} to ${endLabel(b.start, b.duration)}`;

  async function approve(b) {
    setBusyId(b.id);
    try { await api(`/bookings/${b.id}/approve`, { method: 'POST' }); notify(`Approved: ${label(b)}.`, 'good'); refresh(); }
    catch (e) { notify(e.message, 'bad'); }
    finally { setBusyId(null); }
  }

  function openPanel(kind, b) {
    const base = { kind, booking: b };
    if (kind === 'cancel') {
      const fee = b.cancellation?.fee ?? 0;
      setPanel({ ...base, title: 'Cancel this booking?', confirmLabel: 'Cancel booking', danger: true,
        text: fee > 0 ? `${label(b)}. This is within 24 hours of the start, so a fee of ${money(fee)} (50% of the cost) applies.` : `${label(b)}. This is more than 24 hours ahead, so there is no fee.`,
        checkboxLabel: b.seriesId ? 'Also cancel my later bookings in this weekly series' : '' });
    } else if (kind === 'reject') {
      setPanel({ ...base, title: 'Reject this request?', text: `${label(b)} for ${b.memberName}. Give the member a reason.`, confirmLabel: 'Reject request', needsReason: true, danger: true });
    } else {
      setPanel({ ...base, title: 'Remove from the list?', text: `${label(b)} will be deleted permanently.`, confirmLabel: 'Remove', danger: true });
    }
  }

  async function confirm(reason, checked) {
    const { kind, booking: b } = panel;
    if (kind === 'cancel') {
      const r = await api(`/bookings/${b.id}/cancel`, { method: 'POST', body: { series: checked } });
      const fee = r.booking.fee;
      notify(`Cancelled${r.bookings.length > 1 ? ` ${r.bookings.length} bookings` : ''}.${fee > 0 ? ` Fee: ${money(fee)}.` : ' No fee.'}`, 'good');
    } else if (kind === 'reject') {
      await api(`/bookings/${b.id}/reject`, { method: 'POST', body: { reason } });
      notify('Request rejected.', 'good');
    } else {
      await api(`/bookings/${b.id}`, { method: 'DELETE' });
      notify('Booking removed.', 'good');
    }
    setPanel(null);
    refresh();
  }

  return (
    <section aria-labelledby="h-bookings">
      <h2 id="h-bookings">{isManager ? 'All bookings' : 'My bookings'}</h2>
      {panel && <ConfirmPanel key={panel.booking.id + panel.kind} {...panel} onConfirm={confirm} onClose={() => setPanel(null)} />}

      <div className="inline-filters">
        <SelectField id="statusFilter" label="Status" value={filters.status} onChange={set('status')}>
          <option value="">All statuses</option>
          {STATUSES.map((s) => <option key={s}>{s}</option>)}
        </SelectField>
        <Field id="dateFilter" label="Date" type="date" value={filters.date} onChange={set('date')} />
        <Field id="bookingSearch" label="Search" type="search" maxLength={40} placeholder={isManager ? 'Name, team or email' : 'Facility or team'} value={filters.q} onChange={set('q')} />
        <button type="button" className="secondary" onClick={() => setFilters({ status: '', date: '', q: '' })}>Clear</button>
      </div>

      <AsyncRegion loading={res.loading} error={res.error} onRetry={res.reload} isEmpty={!res.loading && bookings.length === 0}
        emptyText={filtered ? 'No bookings match your filters.' : isManager ? 'There are no bookings yet.' : 'You have no bookings yet.'}>
        <div className="table-wrap">
          <table>
            <caption>Bookings list</caption>
            <thead>
              <tr><th scope="col">Facility</th><th scope="col">Date</th><th scope="col">Time</th><th scope="col">Member</th><th scope="col">Status</th><th scope="col">Cost</th><th scope="col">Actions</th></tr>
            </thead>
            <tbody>
              {bookings.map((b) => (
                <tr key={b.id}>
                  <td data-label="Facility">{b.facilityName}{b.seriesId && <span className="reason">Weekly series</span>}</td>
                  <td data-label="Date">{b.date}</td>
                  <td data-label="Time">{b.start} to {endLabel(b.start, b.duration)}</td>
                  <td data-label="Member">
                    {b.memberName}{b.type === 'Team' && <span className="reason">Team: {b.teamName} ({b.players} players)</span>}
                    {isManager && <span className="reason">{b.email}</span>}
                  </td>
                  <td data-label="Status">
                    <StatusBadge status={b.status} />
                    {b.reason && <span className="reason">{b.reason}</span>}
                    {b.status === 'Cancelled' && b.fee > 0 && <span className="reason">Fee: {money(b.fee)}</span>}
                  </td>
                  <td data-label="Cost">{money(b.cost)}</td>
                  <td className="actions">
                    {isManager && b.status === 'Pending' && (
                      <>
                        <button type="button" disabled={busyId === b.id} onClick={() => approve(b)} aria-label={`Approve ${label(b)}`}>Approve</button>
                        <button type="button" className="secondary" onClick={() => openPanel('reject', b)} aria-label={`Reject ${label(b)}`}>Reject</button>
                      </>
                    )}
                    {!isManager && b.status === 'Pending' && (
                      <button type="button" className="secondary" onClick={() => onEdit(b)} aria-label={`Change ${label(b)}`}>Change</button>
                    )}
                    {!isManager && b.cancellation?.allowed && (
                      <button type="button" className="secondary" onClick={() => openPanel('cancel', b)} aria-label={`Cancel ${label(b)}`}>Cancel</button>
                    )}
                    {!['Pending', 'Approved'].includes(b.status) && (
                      <button type="button" className="secondary" onClick={() => openPanel('remove', b)} aria-label={`Remove ${label(b)}`}>Remove</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </AsyncRegion>
    </section>
  );
}
