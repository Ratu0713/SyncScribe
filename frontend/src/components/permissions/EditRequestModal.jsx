// frontend/src/components/permissions/EditRequestModal.jsx
import { useCallback, useEffect, useRef, useState } from "react";
import {
  fetchFileAccess,
  requestAccess,
  approveRequest,
  denyRequest,
  revokeAccess,
} from "../../services/accessService";
import { errorMessage } from "../../services/authService";
import { formatRemaining } from "../../utils/time";

export default function EditRequestModal({
  projectId,
  file,
  onClose,
  onChanged,
}) {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [now, setNow] = useState(Date.now());
  const skewRef = useRef(0);

  const load = useCallback(async () => {
    try {
      const data = await fetchFileAccess(projectId, file._id);
      skewRef.current = data.serverTime - Date.now();
      setInfo(data);
      setError("");
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [projectId, file._id]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 15000);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const run = async (key, action) => {
    setBusy(key);
    setError("");
    try {
      await action();
      await load();
      onChanged?.();
    } catch (err) {
      setError(errorMessage(err));
      load();
    } finally {
      setBusy("");
    }
  };

  const left = (iso) => new Date(iso).getTime() - (now + skewRef.current);
  const kind = info?.file.type === "folder" ? "folder" : "file";

  return (
    <div className="ss-overlay" onMouseDown={onClose}>
      <div
        className="ss-modal"
        role="dialog"
        aria-modal="true"
        aria-label={`Access to ${file.name}`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="ss-modal-head">
          <h2>Access to "{file.name}"</h2>
          <button type="button" className="ss-btn sm" onClick={onClose}>
            Close
          </button>
        </div>

        {error && (
          <div className="ss-alert err" style={{ marginTop: 12 }}>
            {error}
          </div>
        )}
        {!info && !error && <p className="ss-muted">Loading...</p>}

        {info && (
          <>
            <p className="ss-muted" style={{ margin: "8px 0 0" }}>
              Host: {info.host.name}
              {info.host.isMe ? " (you)" : ""}
              {info.file.type === "folder" &&
                " · access to a folder covers everything inside it"}
            </p>

            {/* A member without access */}
            {!info.host.isMe && !info.me.canEdit && (
              <div className="ss-section">
                <div className="ss-err-t">
                  You can read this {kind} but not change it.
                </div>
                <button
                  type="button"
                  className="ss-btn sm"
                  style={{ marginTop: 10 }}
                  disabled={info.me.requestPending || busy === "request"}
                  onClick={() =>
                    run("request", () => requestAccess(projectId, file._id))
                  }
                >
                  {info.me.requestPending
                    ? "Request sent: waiting for the host"
                    : "Request edit access"}
                </button>
              </div>
            )}

            {/* A member with temporary access */}
            {!info.host.isMe && info.me.canEdit && info.me.via === "grant" && (
              <div className="ss-section ss-ok-t">
                You can edit this {kind}. Access ends in{" "}
                {formatRemaining(left(info.me.expiresAt))}.
              </div>
            )}

            {/* Someone who hosts a folder above */}
            {!info.host.isMe && info.me.canEdit && info.me.via === "host" && (
              <div className="ss-section ss-ok-t">
                You host a folder above this one, so you can edit it.
              </div>
            )}

            {/* The host */}
            {info.host.isMe && (
              <>
                <div className="ss-section">
                  <h3>
                    Requests{" "}
                    {info.requests?.length ? `(${info.requests.length})` : ""}
                  </h3>
                  {(!info.requests || info.requests.length === 0) && (
                    <div className="ss-muted">Nobody is waiting.</div>
                  )}
                  {info.requests?.map((r) => (
                    <div
                      key={r.id}
                      className="ss-prow"
                      style={{ display: "block" }}
                    >
                      <div>
                        {r.name} asked to edit this {kind}
                      </div>
                      <div className="ss-actions">
                        <button
                          type="button"
                          className="ss-btn sm"
                          disabled={busy === r.id}
                          onClick={() =>
                            run(r.id, () => approveRequest(projectId, r.id, 6))
                          }
                        >
                          Allow 6h
                        </button>
                        <button
                          type="button"
                          className="ss-btn sm"
                          disabled={busy === r.id}
                          onClick={() =>
                            run(r.id, () => approveRequest(projectId, r.id, 12))
                          }
                        >
                          Allow 12h
                        </button>
                        <button
                          type="button"
                          className="ss-btn sm danger"
                          disabled={busy === r.id}
                          onClick={() =>
                            run(r.id, () => denyRequest(projectId, r.id))
                          }
                        >
                          Deny
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="ss-section">
                  <h3>People with access</h3>
                  {(!info.grants || info.grants.length === 0) && (
                    <div className="ss-muted">Only you.</div>
                  )}
                  {info.grants?.map((g) => (
                    <div key={g.userId} className="ss-prow">
                      <span>
                        {g.name}{" "}
                        <span className="ss-muted">
                          · {formatRemaining(left(g.expiresAt))} left
                        </span>
                      </span>
                      <button
                        type="button"
                        className="ss-btn sm danger"
                        disabled={busy === g.userId}
                        onClick={() =>
                          run(g.userId, () =>
                            revokeAccess(projectId, file._id, g.userId),
                          )
                        }
                      >
                        End access
                      </button>
                    </div>
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
