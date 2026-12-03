// frontend/src/components/permissions/NotificationBell.jsx
import { useCallback, useEffect, useState } from "react";
import { Bell } from "lucide-react";
import {
  fetchNotifications,
  markNotificationsRead,
  approveRequest,
  denyRequest,
} from "../../services/accessService";
import { subscribeProjectEvents } from "../../services/projectEvents";
import { errorMessage } from "../../services/authService";
import { timeAgo } from "../../utils/time";

function describe(n) {
  const who = n.actorName || "Someone";
  const file = `"${n.fileName}"`;
  switch (n.type) {
    case "access_requested":
      return `${who} asked to edit ${file}`;
    case "access_granted":
      return `${who} gave you edit access to ${file} for ${n.hours} hours`;
    case "access_denied":
      return `${who} declined your request to edit ${file}`;
    case "access_revoked":
      return `${who} ended your access to ${file}`;
    case "access_expired":
      return `Your access to ${file} has expired. Ask the host again if you still need it.`;
    case "host_changed":
      return `You are now the host of ${file}${n.note ? ` because ${n.note}` : ""}`;
    default:
      return file;
  }
}

export default function NotificationBell({ projectId, onChanged }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState({ unread: 0, items: [] });
  const [freshIds, setFreshIds] = useState(new Set());
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setData(await fetchNotifications(projectId));
    } catch {
      /* offline or a server hiccup: keep what we have */
    }
  }, [projectId]);

  // Load now, when the server says there is news, when the connection returns, and once a minute
  useEffect(() => {
    load();
    const unsubscribe = subscribeProjectEvents(projectId, {
      notify: load,
      reconnected: load,
    });
    const poll = setInterval(load, 60000);
    return () => {
      unsubscribe();
      clearInterval(poll);
    };
  }, [projectId, load]);

  const toggle = () => {
    if (!open) {
      setFreshIds(new Set(data.items.filter((n) => !n.read).map((n) => n.id)));
      if (data.unread > 0) {
        setData((d) => ({ ...d, unread: 0 }));
        markNotificationsRead(projectId).catch(() => {});
      }
      setError("");
    }
    setOpen(!open);
  };

  const answer = async (n, action) => {
    setBusy(n.id);
    setError("");
    try {
      if (action === "deny") await denyRequest(projectId, n.request.id);
      else await approveRequest(projectId, n.request.id, action);
      await load();
      onChanged?.();
    } catch (err) {
      setError(errorMessage(err));
      load();
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="ss-rel">
      <button
        type="button"
        className="ss-btn icon"
        onClick={toggle}
        aria-label={
          data.unread > 0
            ? `Notifications, ${data.unread} unread`
            : "Notifications"
        }
        aria-expanded={open}
        title="Notifications"
        style={{ position: "relative" }}
      >
        <Bell size={18} aria-hidden="true" />
        {data.unread > 0 && (
          <span className="ss-bellcount">
            {data.unread > 9 ? "9+" : data.unread}
          </span>
        )}
      </button>

      {open && (
        <>
          <div className="ss-backdrop" onMouseDown={() => setOpen(false)} />
          <div className="ss-pop">
            <div className="ss-pop-head">Notifications</div>

            {error && (
              <div
                className="ss-alert err"
                style={{ margin: 0, borderRadius: 0 }}
              >
                {error}
              </div>
            )}
            {data.items.length === 0 && (
              <div className="ss-empty">Nothing yet.</div>
            )}

            {data.items.map((n) => (
              <div
                key={n.id}
                className={`ss-notif${freshIds.has(n.id) ? " fresh" : ""}`}
              >
                <div>{describe(n)}</div>
                <small>{timeAgo(n.createdAt)}</small>

                {n.type === "access_requested" && n.request?.actionable && (
                  <div className="ss-actions">
                    <button
                      type="button"
                      className="ss-btn sm"
                      disabled={busy === n.id}
                      onClick={() => answer(n, 6)}
                    >
                      Allow 6h
                    </button>
                    <button
                      type="button"
                      className="ss-btn sm"
                      disabled={busy === n.id}
                      onClick={() => answer(n, 12)}
                    >
                      Allow 12h
                    </button>
                    <button
                      type="button"
                      className="ss-btn sm danger"
                      disabled={busy === n.id}
                      onClick={() => answer(n, "deny")}
                    >
                      Deny
                    </button>
                  </div>
                )}
                {n.type === "access_requested" &&
                  n.request &&
                  !n.request.actionable && (
                    <small>
                      {n.request.status === "approved" && "You allowed this."}
                      {n.request.status === "denied" && "You denied this."}
                      {n.request.status === "gone" &&
                        "This request is no longer available."}
                      {n.request.status === "pending" &&
                        "Waiting for the current host."}
                    </small>
                  )}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
