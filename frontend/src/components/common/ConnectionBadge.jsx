// frontend/src/components/common/ConnectionBadge.jsx
const STATES = {
  connected: { dot: 'ok', label: 'Online' },
  syncing: { dot: 'warn', label: 'Syncing...' },
  disconnected: { dot: 'bad', label: 'Offline' },
};

export default function ConnectionBadge({ status }) {
  const current = STATES[status] || STATES.disconnected;
  return (
    <span className="ss-badge" role="status">
      <span className={`ss-dot ${current.dot}`} />
      {current.label}
    </span>
  );
}