// frontend/src/components/communication/PresenceList.jsx
import { useEffect, useState } from 'react';

const MAX_SHOWN = 4;

const initials = (name = '') =>
  name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '').join('') || '?';

// Dark text on light colors, white text on dark colors (keeps the letters readable)
function textOn(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return '#ffffff';
  const n = parseInt(m[1], 16);
  const lin = (v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return luminance > 0.19 ? '#0b0f19' : '#ffffff';
}

export default function PresenceList({ awareness }) {
  const [users, setUsers] = useState([]);

  useEffect(() => {
    if (!awareness) return undefined;

    const update = () => {
      const list = [];
      awareness.getStates().forEach((state, clientId) => {
        if (!state?.user) return;
        list.push({
          id: clientId,
          name: state.user.name || 'Anonymous',
          color: state.user.color || '#3b82f6',
          self: clientId === awareness.clientID,
        });
      });
      list.sort((a, b) => Number(b.self) - Number(a.self)); // you first
      setUsers(list);
    };

    update();
    awareness.on('change', update);
    return () => awareness.off('change', update);
  }, [awareness]);

  if (users.length === 0) return null;

  const shown = users.slice(0, MAX_SHOWN);
  const extra = users.length - shown.length;

  return (
    <div className="ss-who" aria-label={`${users.length} here now`}>
      {shown.map((u) => (
        <span
          key={u.id}
          className="ss-av"
          style={{ background: u.color, color: textOn(u.color) }}
          title={u.self ? `${u.name} (you)` : u.name}
        >
          {initials(u.name)}
        </span>
      ))}
      {extra > 0 && (
        <span className="ss-av" style={{ background: 'var(--sel)', color: 'var(--tx)' }}>
          +{extra}
        </span>
      )}
      <em>
        {users.length} {users.length === 1 ? 'person' : 'people'} here
      </em>
    </div>
  );
}