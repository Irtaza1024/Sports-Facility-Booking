/* Reusable labelled form controls. Every control has a visible label, an error line (aria-live) and aria-invalid. */
export function Field({ id, label, error, hint, as = 'input', children, ...props }) {
  const describedBy = [hint ? `${id}-hint` : null, `${id}-err`].filter(Boolean).join(' ');
  const Control = as;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <Control id={id} name={id} aria-invalid={error ? 'true' : undefined} aria-describedby={describedBy} {...props}>{children}</Control>
      {hint && <span className="hint" id={`${id}-hint`}>{hint}</span>}
      <span className="error" id={`${id}-err`} aria-live="polite">{error || ''}</span>
    </div>
  );
}

export const SelectField = (props) => <Field as="select" {...props} />;
