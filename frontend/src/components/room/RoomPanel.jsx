// frontend/src/components/room/RoomPanel.jsx
import { useCallback, useEffect, useRef, useState } from "react";
import { getRoom, regenerateCode, leaveRoom } from "../../services/roomService";
import { errorMessage } from "../../services/authService";
import { formatRemaining } from "../../utils/time";
import ProjectPicker from "./ProjectPicker";

const POLL_MS = 10000;

export default function RoomPanel({ roomId, onClose, onLeft, onRoomChanged }) {
  const [details, setDetails] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [copied, setCopied] = useState(false);
  const [showPicker, setShowPicker] = useState(false);
  const [now, setNow] = useState(Date.now());
  const skewRef = useRef(0); // server time minus this browser's time

  const apply = (room) => {
    skewRef.current = room.serverTime ? room.serverTime - Date.now() : 0;
    setDetails(room);
    setError("");
  };

  const refresh = useCallback(async () => {
    try {
      apply(await getRoom(roomId));
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [roomId]);

  // Look again every few seconds so "in use" and "online" stay current
  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, POLL_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  // Tick once a second for the countdown
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const code = details?.code;
  const remaining = code
    ? new Date(code.expiresAt).getTime() - (now + skewRef.current)
    : 0;
  const status = !code
    ? null
    : code.inUse
      ? "inuse"
      : code.expired || remaining <= 0
        ? "expired"
        : "active";

  // When the countdown reaches zero, ask the server so the panel switches to "expired"
  const countdownDone =
    Boolean(code) && !code.inUse && !code.expired && remaining <= 0;
  useEffect(() => {
    if (countdownDone) refresh();
  }, [countdownDone, refresh]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code.value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setError("Could not copy. Select the code and copy it by hand.");
    }
  };

  const regenerate = async () => {
    setBusy("regen");
    setError("");
    try {
      apply(await regenerateCode(roomId));
    } catch (err) {
      setError(errorMessage(err));
      refresh();
    } finally {
      setBusy("");
    }
  };

  const leave = async () => {
    if (
      !window.confirm(
        `Leave "${details.name}"? You will need a new code to join again.`,
      )
    )
      return;
    setBusy("leave");
    try {
      await leaveRoom(roomId);
      onLeft();
    } catch (err) {
      setError(errorMessage(err));
      setBusy("");
    }
  };

  // The owner picked or created a project
  const handleChosen = (room) => {
    apply(room);
    setShowPicker(false);
    onRoomChanged?.(room);
  };

  return (
    <div className="ss-overlay" onMouseDown={onClose}>
      <div
        className="ss-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Room"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="ss-modal-head">
          <h2>{details?.name ?? "Room"}</h2>
          <button type="button" className="ss-btn sm" onClick={onClose}>
            Close
          </button>
        </div>

        {error && (
          <div className="ss-alert err" style={{ marginTop: 12 }}>
            {error}
          </div>
        )}
        {!details && !error && <p className="ss-muted">Loading...</p>}

        {details && (
          <>
            <p className="ss-muted" style={{ margin: "4px 0 0" }}>
              Owner: {details.ownerName} · {details.memberCount} member
              {details.memberCount === 1 ? "" : "s"}
            </p>

            {/* Project */}
            <div className="ss-section">
              <div className="ss-muted" style={{ fontSize: 12 }}>
                Project
              </div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  marginTop: 4,
                }}
              >
                <span style={{ fontSize: 14 }}>
                  {details.projectName ??
                    (details.projectId ? "Unnamed project" : "Not chosen yet")}
                </span>
                {details.isOwner && !showPicker && (
                  <button
                    type="button"
                    className="ss-btn sm"
                    onClick={() => setShowPicker(true)}
                  >
                    {details.projectId ? "Change project" : "Choose project"}
                  </button>
                )}
              </div>
              {showPicker && details.isOwner && (
                <div style={{ marginTop: 12 }}>
                  <ProjectPicker
                    roomId={roomId}
                    currentProjectId={details.projectId}
                    membersOnline={details.code?.onlineJoiners ?? 0}
                    onChosen={handleChosen}
                    onCancel={() => setShowPicker(false)}
                  />
                </div>
              )}
            </div>

            {/* Room code (owner only) */}
            {details.isOwner && code && (
              <div className="ss-section">
                <div className="ss-muted" style={{ fontSize: 12 }}>
                  Room code
                </div>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    margin: "6px 0",
                  }}
                >
                  <span
                    className={`ss-code${status === "expired" ? " dead" : ""}`}
                  >
                    {code.formatted}
                  </span>
                  <button
                    type="button"
                    className="ss-btn sm"
                    onClick={copy}
                    disabled={status === "expired"}
                  >
                    {copied ? "Copied" : "Copy"}
                  </button>
                </div>

                {status === "active" && (
                  <p className="ss-ok-t" style={{ margin: "4px 0 0" }}>
                    Valid for {formatRemaining(remaining)}. Share it with the
                    people you want to invite.
                  </p>
                )}
                {status === "inuse" && (
                  <p className="ss-warn-t" style={{ margin: "4px 0 0" }}>
                    In use: {code.onlineJoiners} member
                    {code.onlineJoiners === 1 ? " is" : "s are"} in the room.
                    The code stays valid while people are here.
                  </p>
                )}
                {status === "expired" && (
                  <p className="ss-err-t" style={{ margin: "4px 0 0" }}>
                    This code has expired. Generate a new one to invite people.
                  </p>
                )}

                <button
                  type="button"
                  className="ss-btn sm"
                  style={{ marginTop: 10 }}
                  onClick={regenerate}
                  disabled={status !== "expired" || busy === "regen"}
                  title={
                    status === "inuse"
                      ? "The code is in use, so it cannot be replaced"
                      : status === "active"
                        ? "You can generate a new code after this one expires"
                        : ""
                  }
                >
                  {busy === "regen" ? "Generating..." : "Generate new code"}
                </button>
              </div>
            )}

            <h3 style={{ margin: "18px 0 8px", fontSize: 14 }}>Members</h3>
            <div>
              {details.members.map((m) => (
                <div key={m.id} className="ss-member">
                  <span
                    className={`ss-dot ${m.online ? "ok" : "off"}`}
                    title={m.online ? "In the room now" : "Not here right now"}
                  />
                  {m.name}
                  {m.isOwner && <span className="ss-owner">owner</span>}
                </div>
              ))}
            </div>

            {!details.isOwner && (
              <button
                type="button"
                className="ss-btn sm danger"
                style={{ marginTop: 18 }}
                onClick={leave}
                disabled={busy === "leave"}
              >
                {busy === "leave" ? "Leaving..." : "Leave room"}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
