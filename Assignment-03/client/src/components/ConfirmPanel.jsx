import { useEffect, useRef, useState } from 'react';

/* Confirmation step for cancel, reject, remove and maintenance warnings.
   onConfirm(reason) returns a promise; an error is shown inside the panel and the panel stays open. */
export default function ConfirmPanel({ title, text, items = [], needsReason = false, checkboxLabel = '', confirmLabel = 'Confirm', danger = false, onConfirm, onClose }) {
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reasonError, setReasonError] = useState('');
  const ref = useRef(null);

  useEffect(() => { ref.current?.focus(); }, []);

  async function confirm() {
    setError('');
    setReasonError('');
    if (needsReason && !reason.trim()) { setReasonError('Please enter a reason (1 to 200 characters).'); return; }
    setBusy(true);
    try {
      await onConfirm(reason.trim(), checked);
    } catch (e) {
      if (e.fields?.reason) setReasonError(e.fields.reason); else setError(e.message);
      setBusy(false);
    }
  }

  return (
    <section className="panel" tabIndex={-1} ref={ref} aria-labelledby="panelTitle" role="alertdialog" aria-describedby="panelText">
      <h2 id="panelTitle">{title}</h2>
      <p id="panelText">{text}</p>
      {items.length > 0 && <ul className="panel-list">{items.map((i) => <li key={i.id ?? i}>{i.description ?? i}</li>)}</ul>}
      {needsReason && (
        <div>
          <label htmlFor="reasonInput">Reason for rejection</label>
          <textarea id="reasonInput" rows={2} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)}
            aria-invalid={reasonError ? 'true' : undefined} aria-describedby="err-reasonInput" />
          <span className="error" id="err-reasonInput" aria-live="polite">{reasonError}</span>
        </div>
      )}
      {checkboxLabel && (
        <label className="radio"><input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} /> {checkboxLabel}</label>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="button-row">
        <button type="button" className={danger ? 'danger' : ''} onClick={confirm} disabled={busy}>{busy ? 'Working…' : confirmLabel}</button>
        <button type="button" className="secondary" onClick={onClose} disabled={busy}>Go back</button>
      </div>
    </section>
  );
}
