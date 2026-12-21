import { useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { validateAuth } from '../utils/validation.js';
import { Field } from './Field.jsx';

/* Sign in / create account. Server messages (wrong password, email already used) appear next to the fields. */
export default function AuthPanel({ onDone, onCancel }) {
  const { signIn, register } = useAuth();
  const [mode, setMode] = useState('login');
  const [values, setValues] = useState({ name: '', email: '', password: '' });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (k) => (e) => setValues((v) => ({ ...v, [k]: e.target.value }));

  async function submit(event) {
    event.preventDefault();
    setFormError('');
    const found = validateAuth({ mode: mode === 'login' ? 'login' : 'register', ...values });
    setErrors(found);
    if (Object.keys(found).length) { document.getElementById(Object.keys(found)[0])?.focus(); return; }
    setBusy(true);
    try {
      const user = mode === 'login'
        ? await signIn(values.email.trim(), values.password)
        : await register(values.name.trim(), values.email.trim(), values.password);
      onDone(user);
    } catch (e) {
      if (e.status === 422 || e.status === 409) setErrors(e.fields || {});
      setFormError(e.message);
      setBusy(false);
    }
  }

  const isLogin = mode === 'login';
  return (
    <section className="panel auth-panel" aria-labelledby="authTitle">
      <h2 id="authTitle">{isLogin ? 'Sign in' : 'Create a member account'}</h2>
      <form onSubmit={submit} noValidate>
        {!isLogin && <Field id="name" label="Full name" type="text" autoComplete="name" required maxLength={40} value={values.name} onChange={set('name')} error={errors.name} />}
        <Field id="email" label="Email" type="email" autoComplete="email" required value={values.email} onChange={set('email')} error={errors.email} />
        <Field id="password" label="Password" type="password" required autoComplete={isLogin ? 'current-password' : 'new-password'}
          hint={isLogin ? undefined : '8 or more characters with a letter and a number.'} value={values.password} onChange={set('password')} error={errors.password} />
        {formError && <p className="message bad" role="alert">{formError}</p>}
        <div className="button-row">
          <button type="submit" disabled={busy}>{busy ? 'Please wait…' : isLogin ? 'Sign in' : 'Create account'}</button>
          <button type="button" className="secondary" onClick={() => { setMode(isLogin ? 'register' : 'login'); setErrors({}); setFormError(''); }}>
            {isLogin ? 'Create an account' : 'I already have an account'}
          </button>
          <button type="button" className="secondary" onClick={onCancel}>Close</button>
        </div>
      </form>
    </section>
  );
}
