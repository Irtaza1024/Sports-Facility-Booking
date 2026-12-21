/* One component for the four states of any data region: loading, error (with Retry), empty and success. */
export default function AsyncRegion({ loading, error, onRetry, isEmpty = false, emptyText = 'Nothing to show.', children }) {
  if (loading) {
    return <p className="state" role="status"><span className="spinner" aria-hidden="true" />Loading…</p>;
  }
  if (error) {
    return (
      <div className="state-row">
        <p className="error-banner" role="alert">{error.message}</p>
        <button type="button" className="secondary" onClick={onRetry}>Retry</button>
      </div>
    );
  }
  if (isEmpty) return <p className="empty">{emptyText}</p>;
  return children;
}
