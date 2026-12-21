/* Site header: title, section navigation (by role) and account area. */
export default function Header({ user, view, onView, onSignIn, onSignOut }) {
  const tabs = [
    { id: 'book', label: 'Facilities and booking', show: true },
    { id: 'bookings', label: user?.role === 'Manager' ? 'All bookings' : 'My bookings', show: !!user },
    { id: 'summary', label: 'Summary', show: !!user },
    { id: 'maintenance', label: 'Maintenance', show: user?.role === 'Manager' },
  ].filter((t) => t.show);

  return (
    <header className="site-header">
      <h1>Sports Facility Booking</h1>
      <nav aria-label="Sections">
        <ul>
          {tabs.map((t) => (
            <li key={t.id}>
              <button type="button" className={`nav-btn ${view === t.id ? 'current' : ''}`} aria-current={view === t.id ? 'page' : undefined} onClick={() => onView(t.id)}>{t.label}</button>
            </li>
          ))}
        </ul>
      </nav>
      <div className="account" role="group" aria-label="Account">
        <p className="auth-status" role="status" aria-live="polite">{user ? `${user.name} (${user.role})` : 'Not signed in'}</p>
        {user
          ? <button type="button" className="secondary" onClick={onSignOut}>Sign out</button>
          : <button type="button" onClick={onSignIn}>Sign in</button>}
      </div>
    </header>
  );
}
