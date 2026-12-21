import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { Field, SelectField } from './Field.jsx';
import { validateBookingForm } from '../utils/validation.js';
import { addDays, hourLabel, money } from '../utils/format.js';

const EMPTY = { start: '', duration: '1', type: 'Individual', teamName: '', players: '', repeatWeeks: '1' };

/* Booking form. Used for a new request and for changing an own Pending booking (editing).
   facilityId and date are owned by the parent so the facility list and the schedule follow the form. */
export default function BookingForm({ user, config, facilities, facilityId, date, onSelection, pick, editing, version, onSaved, onStopEdit }) {
  const [values, setValues] = useState(() => editing
    ? { ...EMPTY, start: editing.start, duration: String(editing.duration), type: editing.type, teamName: editing.teamName, players: editing.players ? String(editing.players) : '' }
    : EMPTY);
  const [memberName, setMemberName] = useState(editing?.memberName ?? user.name);
  const [errors, setErrors] = useState({});
  const [occurrences, setOccurrences] = useState([]);
  const [message, setMessage] = useState(null);
  const [saving, setSaving] = useState(false);
  const [check, setCheck] = useState(null);
  const formRef = useRef(null);

  const facility = facilities.find((f) => f.id === facilityId);
  const all = { memberName, email: user.email, facilityId, date, ...values };
  const set = (k) => (e) => setValues((v) => ({ ...v, [k]: e.target.value }));

  // A free slot clicked in the schedule fills the start time
  useEffect(() => { if (pick?.start) setValues((v) => ({ ...v, start: pick.start })); }, [pick]);

  // Live availability check (debounced 300 ms) with a "next free slot" suggestion
  const inRange = date && date >= config.today && date <= addDays(config.today, config.maxDaysAhead);
  useEffect(() => {
    setCheck(null);
    if (!facilityId || !inRange || !values.start) return undefined;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const d = await api(`/facilities/${facilityId}/availability`, { query: { date, start: values.start, duration: values.duration, ignore: editing?.id } });
        if (!cancelled) setCheck(d.check);
      } catch { if (!cancelled) setCheck(null); }
    }, 300);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [facilityId, date, values.start, values.duration, inRange, editing?.id, version]);

  const weeks = Number(values.repeatWeeks) || 1;
  const perBooking = facility ? facility.pricePerHour * Number(values.duration || 0) : null;

  const startOptions = useMemo(
    () => Array.from({ length: config.closeHour - config.openHour }, (_, i) => hourLabel(config.openHour + i)),
    [config],
  );

  async function submit(event) {
    event.preventDefault();
    setMessage(null);
    setOccurrences([]);
    const found = validateBookingForm(all, { facility, config, editing: !!editing });
    setErrors(found);
    if (Object.keys(found).length) {
      const first = Object.keys(found)[0];
      formRef.current?.querySelector(`#${first === 'facilityId' ? 'facility' : first}`)?.focus();
      return;
    }
    const body = {
      memberName: memberName.trim(), email: user.email, facilityId, date, start: values.start,
      duration: Number(values.duration), type: values.type, teamName: values.teamName.trim(),
      players: values.type === 'Team' ? Number(values.players) : 0,
      ...(editing ? {} : { repeatWeeks: weeks }),
    };
    setSaving(true);
    try {
      const res = editing
        ? await api(`/bookings/${editing.id}`, { method: 'PUT', body })
        : await api('/bookings', { method: 'POST', body });
      onSaved(res, !!editing);
      if (!editing) { setValues(EMPTY); setErrors({}); }
    } catch (e) {
      if (e.status === 422) {
        setErrors(e.fields || {});
        setOccurrences(e.data?.occurrences || []);
        setMessage({ kind: 'bad', text: 'Please fix the errors in the form.' });
      } else {
        setMessage({ kind: 'bad', text: e.message });
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <form ref={formRef} onSubmit={submit} noValidate aria-labelledby="formTitle">
      <h3 id="formTitle">{editing ? `Change booking: ${editing.facilityName}` : 'New booking request'}</h3>
      <Field id="memberName" label="Full name" type="text" required maxLength={40} autoComplete="name" value={memberName} onChange={(e) => setMemberName(e.target.value)} error={errors.memberName} />
      <Field id="email" label="Email" type="email" readOnly value={user.email} hint="Bookings use the email of your account." error={errors.email} />
      <SelectField id="facility" label="Facility" required value={facilityId} onChange={(e) => onSelection({ facilityId: e.target.value, date })} error={errors.facilityId}>
        <option value="">Choose a facility</option>
        {facilities.map((f) => <option key={f.id} value={f.id}>{f.name} ({f.type})</option>)}
      </SelectField>
      <Field id="date" label="Date" type="date" required min={config.today} max={addDays(config.today, config.maxDaysAhead)} value={date}
        onChange={(e) => onSelection({ facilityId, date: e.target.value })} error={errors.date} hint={`Up to ${config.maxDaysAhead} days ahead.`} />
      <div className="row-2">
        <SelectField id="start" label="Start time" required value={values.start} onChange={set('start')} error={errors.start}>
          <option value="">Choose</option>
          {startOptions.map((t) => <option key={t} value={t}>{t}</option>)}
        </SelectField>
        <SelectField id="duration" label="Duration" required value={values.duration} onChange={set('duration')} error={errors.duration}>
          {Array.from({ length: config.maxDuration }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1} hour{i ? 's' : ''}</option>)}
        </SelectField>
      </div>

      <fieldset>
        <legend>Booking type</legend>
        {['Individual', 'Team'].map((t) => (
          <label className="radio" key={t}><input type="radio" name="bookingType" value={t} checked={values.type === t} onChange={set('type')} /> {t}</label>
        ))}
      </fieldset>
      <span className="error" aria-live="polite">{errors.type || ''}</span>

      {values.type === 'Team' && (
        <>
          <Field id="teamName" label="Team name" type="text" maxLength={40} value={values.teamName} onChange={set('teamName')} error={errors.teamName} />
          <Field id="players" label="Number of players" type="number" min="1" max={facility?.capacity ?? 30} step="1" value={values.players} onChange={set('players')} error={errors.players} />
        </>
      )}

      {!editing && (
        <SelectField id="repeatWeeks" label="Repeat" value={values.repeatWeeks} onChange={set('repeatWeeks')} error={errors.repeatWeeks}
          hint="Weekly bookings are all or nothing: if one week is taken, nothing is booked.">
          <option value="1">Once</option>
          {Array.from({ length: config.maxRepeatWeeks - 1 }, (_, i) => <option key={i + 2} value={i + 2}>Every week for {i + 2} weeks</option>)}
        </SelectField>
      )}
      {occurrences.length > 0 && (
        <ul className="occurrence-list" aria-label="Weeks that are not available">
          {occurrences.map((o) => <li key={o.week}>Week {o.week} ({o.date}): {o.error}</li>)}
        </ul>
      )}

      <p className="cost">
        Total cost: <output>{perBooking === null ? '—' : money(perBooking * (editing ? 1 : weeks))}</output>
        {!editing && weeks > 1 && perBooking !== null && <span className="hint"> ({weeks} × {money(perBooking)})</span>}
      </p>
      <p className={`live ${check?.state === 'free' ? 'good' : check ? 'bad' : ''}`} aria-live="polite">{check?.message || ''}</p>
      {check?.state === 'conflict' && check.next && (
        <p className="suggestion">
          Next free slot: {check.next.date} at {check.next.start}{' '}
          <button type="button" className="secondary" onClick={() => { onSelection({ facilityId, date: check.next.date }); setValues((v) => ({ ...v, start: check.next.start })); }}>Use this slot</button>
        </p>
      )}
      <p className="hint">Team bookings and bookings longer than {config.approvalOverHours} hours need manager approval.</p>

      <div className="button-row">
        <button type="submit" disabled={saving}>{saving ? 'Saving…' : editing ? 'Save changes' : 'Request booking'}</button>
        {editing && <button type="button" className="secondary" onClick={onStopEdit}>Stop editing</button>}
      </div>
      <p className={`message ${message?.kind || ''}`} role="status" aria-live="polite">{message?.text || ''}</p>
    </form>
  );
}
