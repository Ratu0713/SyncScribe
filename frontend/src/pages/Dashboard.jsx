// frontend/src/pages/Dashboard.jsx
import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { createRoom, joinRoom, listRooms } from "../services/roomService";
import { errorMessage } from "../services/authService";
import ThemeToggle from "../components/common/ThemeToggle";

const showCode = (raw) =>
  raw.length > 4 ? `${raw.slice(0, 4)}-${raw.slice(4)}` : raw;

export default function Dashboard() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, logout } = useAuth();

  const [rooms, setRooms] = useState([]);
  const [offline, setOffline] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState(location.state?.notice || "");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [createError, setCreateError] = useState("");
  const [joinError, setJoinError] = useState("");
  const [busy, setBusy] = useState("");

  // Clear the one-time message from the browser history so a refresh doesn't repeat it
  useEffect(() => {
    if (location.state?.notice)
      navigate(location.pathname, { replace: true, state: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let cancelled = false;
    listRooms()
      .then((result) => {
        if (cancelled) return;
        setRooms(result.rooms);
        setOffline(result.offline);
      })
      .catch((err) => {
        if (!cancelled) setNotice(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const submitCreate = async (e) => {
    e.preventDefault();
    setCreateError("");
    setBusy("create");
    try {
      const room = await createRoom(name.trim());
      navigate(`/room/${room.id}`, { state: { showCode: true } }); // show the code right away
    } catch (err) {
      setCreateError(errorMessage(err));
      setBusy("");
    }
  };

  const submitJoin = async (e) => {
    e.preventDefault();
    setJoinError("");
    setBusy("join");
    try {
      const room = await joinRoom(code);
      navigate(`/room/${room.id}`);
    } catch (err) {
      setJoinError(errorMessage(err));
      setBusy("");
    }
  };

  return (
    <div className="ss-page">
      <header className="ss-top">
        <span className="ss-brand">
          <span className="ss-logo">S</span>SyncScribe
        </span>
        <div className="ss-grow" />
        <span className="ss-muted" style={{ fontSize: 13 }}>
          {user?.name}
        </span>
        <ThemeToggle />
        <button type="button" className="ss-btn" onClick={logout}>
          Log out
        </button>
      </header>

      <main className="ss-wrap">
        <h1>Your rooms</h1>
        <p className="ss-muted" style={{ margin: "0 0 16px", fontSize: 13 }}>
          Create a room to start a project, or join one with a code from its
          owner.
        </p>

        {notice && <div className="ss-alert info">{notice}</div>}
        {offline && (
          <div className="ss-alert warn">
            You are offline. Showing the rooms saved on this device. Creating
            and joining need a connection.
          </div>
        )}

        <div className="ss-grid2">
          <form onSubmit={submitCreate} className="ss-card">
            <h2>Create a room</h2>
            {createError && <div className="ss-alert err">{createError}</div>}
            <label className="ss-label" htmlFor="room-name">
              Room name
            </label>
            <input
              id="room-name"
              className="ss-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Final year project"
              minLength={2}
              maxLength={50}
              required
            />
            <button
              type="submit"
              className="ss-btn primary block"
              disabled={busy !== "" || offline}
            >
              {busy === "create" ? "Creating..." : "Create room"}
            </button>
          </form>

          <form onSubmit={submitJoin} className="ss-card">
            <h2>Join a room</h2>
            {joinError && <div className="ss-alert err">{joinError}</div>}
            <label className="ss-label" htmlFor="room-code">
              Room code
            </label>
            <input
              id="room-code"
              className="ss-input mono"
              value={showCode(code)}
              onChange={(e) =>
                setCode(
                  e.target.value
                    .toUpperCase()
                    .replace(/[^A-Z0-9]/g, "")
                    .slice(0, 8),
                )
              }
              placeholder="XXXX-XXXX"
              autoComplete="off"
              required
            />
            <button
              type="submit"
              className="ss-btn primary block"
              disabled={busy !== "" || offline || code.length < 8}
            >
              {busy === "join" ? "Joining..." : "Join room"}
            </button>
          </form>
        </div>

        {loading && <p className="ss-muted">Loading your rooms...</p>}
        {!loading && rooms.length === 0 && (
          <p className="ss-muted">
            You are not in any room yet. Create one or join with a code above.
          </p>
        )}

        {rooms.map((room) => (
          <Link key={room.id} to={`/room/${room.id}`} className="ss-room">
            <div>
              <b>{room.name}</b>
              <small>
                {room.isOwner
                  ? "You own this room"
                  : `Owner: ${room.ownerName}`}{" "}
                · {room.memberCount} member
                {room.memberCount === 1 ? "" : "s"} ·{" "}
                {room.projectName ?? "No project yet"}
              </small>
            </div>
            <span className="go">Open →</span>
          </Link>
        ))}
      </main>
    </div>
  );
}
