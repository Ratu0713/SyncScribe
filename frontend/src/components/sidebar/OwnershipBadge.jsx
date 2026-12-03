// frontend/src/components/sidebar/OwnershipBadge.jsx
import { useEffect, useState } from "react";
import { requestAccess } from "../../services/accessService";
import { errorMessage } from "../../services/authService";
import { formatRemaining } from "../../utils/time";

function Bar({ kind, children }) {
  return <div className={`ss-note ${kind}`}>{children}</div>;
}

export default function OwnershipBadge({ projectId, file, perm, canEdit }) {
  const [now, setNow] = useState(Date.now());
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    setError("");
  }, [file._id]);

  if (file.pending && !perm.hasEntry(file._id)) {
    return (
      <Bar kind="info">
        Waiting to sync. You will be the host of this {file.type}.
      </Bar>
    );
  }

  const entry = perm.entry(file._id);
  if (!entry) return null; // access info has not arrived yet

  const send = async () => {
    setBusy(true);
    setError("");
    try {
      await requestAccess(projectId, file._id);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      await perm.refresh();
      setBusy(false);
    }
  };

  if (entry.isHost) {
    return (
      <Bar kind="host">
        <b>Host</b> You host this file. Only you can rename or delete it.
      </Bar>
    );
  }
  if (entry.via === "host") {
    return (
      <Bar kind="host">
        <b>Host</b> You host a folder above this file, so you can edit it.
      </Bar>
    );
  }

  if (canEdit && entry.via === "grant") {
    const remaining =
      new Date(entry.expiresAt).getTime() - (now + (perm.now() - Date.now()));
    return (
      <Bar kind="ok">
        You can edit this file. Access from {entry.hostName} ends in{" "}
        {formatRemaining(remaining)}.
      </Bar>
    );
  }

  if (canEdit) {
    return (
      <Bar kind="warn">
        Editing offline. The server will check your access when you reconnect.
      </Bar>
    );
  }

  return (
    <Bar kind="lock">
      <span>Read-only. Host: {entry.hostName}.</span>
      {entry.requestPending ? (
        <span>Request sent, waiting for the host.</span>
      ) : (
        <button type="button" className="ss-btn" onClick={send} disabled={busy}>
          Request edit access
        </button>
      )}
      {error && <span>{error}</span>}
    </Bar>
  );
}
