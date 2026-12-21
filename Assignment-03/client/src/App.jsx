import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import { useResource } from './hooks/useResource.js';
import Header from './components/Header.jsx';
import AuthPanel from './components/AuthPanel.jsx';
import AsyncRegion from './components/AsyncRegion.jsx';
import BookView from './components/BookView.jsx';
import BookingsView from './components/BookingsView.jsx';
import SummaryView from './components/SummaryView.jsx';
import MaintenanceView from './components/MaintenanceView.jsx';

function Shell() {
  const { user, ready, signOut } = useAuth();
  const [view, setView] = useState('book');
  const [showAuth, setShowAuth] = useState(false);
  const [version, setVersion] = useState(0);              // bumped after every change so lists reload
  const [message, setMessage] = useState(null);
  const [editing, setEditing] = useState(null);

  const config = useResource(() => api('/config'), []);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  const notify = useCallback((text, kind = '') => setMessage({ text, kind }), []);

  // Signing in or out resets the editing state and reloads the data
  useEffect(() => { setEditing(null); refresh(); }, [user, refresh]);

  // A role-only section is left when the role no longer allows it
  useEffect(() => {
    const allowed = { book: true, bookings: !!user, summary: !!user, maintenance: user?.role === 'Manager' };
    if (!allowed[view]) setView('book');
  }, [user, view]);

  const go = (v) => { setView(v); setMessage(null); setShowAuth(false); };

  function afterSave(res, wasEditing) {
    const n = res.bookings?.length ?? 1;
    const b = res.booking;
    notify(wasEditing ? 'Changes saved. The booking stays Pending until the manager decides.'
      : `${n > 1 ? `${n} weekly bookings` : 'Booking'} ${b.status === 'Approved' ? 'approved' : 'requested and waiting for manager approval'}: ${b.facilityName}, ${b.date} at ${b.start}.`, 'good');
    setEditing(null);
    refresh();
  }

  return (
    <>
      <a className="skip-link" href="#main">Skip to main content</a>
      <Header user={user} view={view} onView={go} onSignIn={() => setShowAuth(true)} onSignOut={() => { signOut(); notify('You are signed out.', 'good'); }} />
      <main id="main">
        <p className={`message ${message?.kind || ''}`} role="status" aria-live="polite">{message?.text || ''}</p>
        {showAuth && !user && <AuthPanel onDone={(u) => { setShowAuth(false); notify(`Signed in as ${u.name} (${u.role}).`, 'good'); }} onCancel={() => setShowAuth(false)} />}

        {!ready ? <p className="state" role="status"><span className="spinner" aria-hidden="true" />Checking your session…</p> : (
          <AsyncRegion loading={config.loading} error={config.error} onRetry={config.reload}>
            {config.data && (
              <>
                {view === 'book' && (
                  <BookView user={user} config={config.data} version={version} onSaved={afterSave} editing={editing}
                    onStopEdit={() => setEditing(null)} onSignIn={() => setShowAuth(true)} />
                )}
                {view === 'bookings' && user && (
                  <BookingsView user={user} version={version} refresh={refresh} notify={notify} onEdit={(b) => { setEditing(b); setView('book'); setMessage(null); }} />
                )}
                {view === 'summary' && user && <SummaryView user={user} version={version} />}
                {view === 'maintenance' && user?.role === 'Manager' && <MaintenanceView config={config.data} version={version} refresh={refresh} notify={notify} />}
              </>
            )}
          </AsyncRegion>
        )}
      </main>
      <footer className="site-footer">
        <p>Course assignment 3: React, Express and MongoDB. Data is stored on the server in MongoDB.</p>
      </footer>
    </>
  );
}

export default function App() {
  return <AuthProvider><Shell /></AuthProvider>;
}
