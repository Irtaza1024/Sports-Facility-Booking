import { useMemo, useState } from 'react';
import { api } from '../api.js';
import { useResource } from '../hooks/useResource.js';
import AsyncRegion from './AsyncRegion.jsx';
import ConfirmPanel from './ConfirmPanel.jsx';
import { Field, SelectField } from './Field.jsx';
import { addDays, hourLabel } from '../utils/format.js';

const EMPTY = { facilityId: '', date: '', start: '', end: '', reason: '' };

/* Manager only: add and remove maintenance blocks. A block that overlaps bookings asks for confirmation first. */
export default function MaintenanceView({ config, version, refresh, notify }) {
  const [values, setValues] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [warning, setWarning] = useState(null);

  const blocks = useResource(() => api('/maintenance'), [version]);
  const facilities = useResource(() => api('/facilities'), []);
  const names = useMemo(() => Object.fromEntries((facilities.data?.facilities ?? []).map((f) => [f.id, f.name])), [facilities.data]);
  const set = (k) => (e) => setValues((v) => ({ ...v, [k]: e.target.value }));
  const hours = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => hourLabel(from + i));

  async function save(confirm = false) {
    const res = await api('/maintenance', { method: 'POST', body: { ...values, ...(confirm ? { confirm: true } : {}) } });
    notify(`Maintenance block added.${res.cancelled ? ` ${res.cancelled} booking(s) were cancelled with no fee.` : ''}`, 'good');
    setValues(EMPTY); setErrors({}); setWarning(null);
    refresh();
  }

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    setErrors({});
    try { await save(false); }
    catch (e) {
      if (e.status === 409 && e.data.needsConfirmation) setWarning(e.data.affected);
      else if (e.status === 422) setErrors(e.fields || {});
      else notify(e.message, 'bad');
    } finally { setSaving(false); }
  }

  async function remove(b) {
    try { await api(`/maintenance/${b.id}`, { method: 'DELETE' }); notify('Maintenance block removed.', 'good'); refresh(); }
    catch (e) { notify(e.message, 'bad'); }
  }

  return (
    <section aria-labelledby="h-maint">
      <h2 id="h-maint">Maintenance blocks</h2>
      {warning && (
        <ConfirmPanel title="This block overlaps existing bookings" text="If you continue, these bookings are cancelled with no fee:" items={warning}
          confirmLabel="Add block and cancel bookings" danger onConfirm={() => save(true)} onClose={() => setWarning(null)} />
      )}
      <form onSubmit={submit} noValidate className="narrow-form">
        <SelectField id="mFacility" label="Facility" required value={values.facilityId} onChange={set('facilityId')} error={errors.facilityId}>
          <option value="">Choose a facility</option>
          {(facilities.data?.facilities ?? []).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </SelectField>
        <Field id="mDate" label="Date" type="date" required min={config.today} max={addDays(config.today, config.maxDaysAhead)} value={values.date} onChange={set('date')} error={errors.date} />
        <div className="row-2">
          <SelectField id="mStart" label="Start" required value={values.start} onChange={set('start')} error={errors.start}>
            <option value="">Choose</option>{hours(config.openHour, config.closeHour - 1).map((t) => <option key={t}>{t}</option>)}
          </SelectField>
          <SelectField id="mEnd" label="End" required value={values.end} onChange={set('end')} error={errors.end}>
            <option value="">Choose</option>{hours(config.openHour + 1, config.closeHour).map((t) => <option key={t}>{t}</option>)}
          </SelectField>
        </div>
        <Field id="mReason" label="Reason" type="text" required maxLength={80} value={values.reason} onChange={set('reason')} error={errors.reason} />
        <button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Add maintenance block'}</button>
      </form>

      <AsyncRegion loading={blocks.loading} error={blocks.error} onRetry={blocks.reload} isEmpty={!blocks.loading && (blocks.data?.blocks.length ?? 0) === 0} emptyText="No maintenance blocks yet.">
        <ul className="block-list">
          {(blocks.data?.blocks ?? []).map((b) => (
            <li key={b.id}>
              <span>{names[b.facilityId] || 'Facility'}: {b.date}, {b.start} to {b.end}. {b.reason}</span>
              <button type="button" className="secondary" onClick={() => remove(b)} aria-label={`Remove block ${b.date} ${b.start}`}>Remove</button>
            </li>
          ))}
        </ul>
      </AsyncRegion>
    </section>
  );
}
