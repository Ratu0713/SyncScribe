// frontend/src/hooks/useConnectionStatus.js
import { useState, useEffect } from 'react';

export function useConnectionStatus(session) {
  const [status, setStatus] = useState(session ? session.getStatus() : 'disconnected');

  useEffect(() => {
    if (!session) {
      setStatus('disconnected');
      return;
    }

    // Set initial status of the new session
    setStatus(session.getStatus());

    // Subscribe to status changes for this active session
    const unsubscribe = session.onStatusChange((newStatus) => {
      setStatus(newStatus);
    });

    return () => {
      if (typeof unsubscribe === 'function') {
        unsubscribe();
      }
    };
  }, [session]);

  return status;
}