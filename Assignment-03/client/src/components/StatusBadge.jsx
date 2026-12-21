import { STATUS_CLASS } from '../utils/format.js';

/* Status is always text plus a symbol, never colour alone */
export default function StatusBadge({ status }) {
  return <span className={`status ${STATUS_CLASS[status] || ''}`}>{status}</span>;
}
