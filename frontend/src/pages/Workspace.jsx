// frontend/src/pages/Workspace.jsx
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { Files, LogOut, Users } from "lucide-react";
import CodeEditor from "../components/editor/CodeEditor";
import PresenceList from "../components/communication/PresenceList";
import ConnectionBadge from "../components/common/ConnectionBadge";
import ThemeToggle from "../components/common/ThemeToggle";
import FileTree from "../components/sidebar/FileTree";
import OwnershipBadge from "../components/sidebar/OwnershipBadge";
import NotificationBell from "../components/permissions/NotificationBell";
import EditRequestModal from "../components/permissions/EditRequestModal";
import RoomPanel from "../components/room/RoomPanel";
import ProjectPicker from "../components/room/ProjectPicker";
import { createYjsProvider } from "../collab/yjsProvider";
import { useConnectionStatus } from "../hooks/useConnectionStatus";
import { usePermissions } from "../hooks/usePermissions";
import { useAuth } from "../context/AuthContext";
import {
  getRoom,
  getCachedRoom,
  clearCachedRoom,
} from "../services/roomService";

const PALETTE = [
  "#fa5252",
  "#be4bdb",
  "#7950f2",
  "#4c6ef5",
  "#228be6",
  "#12b886",
  "#40c057",
  "#fab005",
];

// Dev server: talk to the backend directly. Built app: same address as the page, path /ws
// (nginx in Docker, or the load balancer on AWS, forwards it to the backend).
const WS_URL =
  import.meta.env.VITE_WS_URL ||
  (import.meta.env.PROD
    ? `${window.location.protocol === "https:" ? "wss" : "ws"}://${window.location.host}/ws`
    : "ws://localhost:5000");

const LANGUAGES = {
  js: "JavaScript",
  jsx: "JavaScript (JSX)",
  ts: "TypeScript",
  tsx: "TypeScript (TSX)",
  json: "JSON",
  md: "Markdown",
  markdown: "Markdown",
};
const languageOf = (name = "") =>
  LANGUAGES[name.split(".").pop()?.toLowerCase()] ?? "Plain text";
const STATUS_TEXT = {
  connected: "Connected",
  syncing: "Syncing...",
  disconnected: "Offline",
};

// The address is /room/:roomId. The key gives each room a clean start.
export default function WorkspacePage() {
  const { roomId } = useParams();
  return <Workspace key={roomId} roomId={roomId} />;
}

function Workspace({ roomId }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, logout } = useAuth();

  const [room, setRoom] = useState(() => getCachedRoom(roomId)); // saved copy shows instantly, even offline
  const [roomOffline, setRoomOffline] = useState(false);
  const [panelOpen, setPanelOpen] = useState(Boolean(location.state?.showCode));
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [openTabs, setOpenTabs] = useState([]);
  const [activeFile, setActiveFile] = useState(null);
  const [session, setSession] = useState(null);
  const [sessionRoom, setSessionRoom] = useState(null); // which file the session belongs to
  const [wsCanWrite, setWsCanWrite] = useState(null); // what the server says about editing
  const [accessFile, setAccessFile] = useState(null); // the file shown in the Access dialog
  const [notice, setNotice] = useState("");

  const tabsRef = useRef([]);
  const activeRef = useRef(null);
  tabsRef.current = openTabs;
  activeRef.current = activeFile;

  const projectId = room?.projectId ?? null;
  const perm = usePermissions(projectId);

  // Don't reopen the code panel when the page is refreshed
  useEffect(() => {
    if (location.state?.showCode)
      navigate(location.pathname, { replace: true, state: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Ask the server about this room. No longer a member, or no such room? Back to the lobby.
  const refreshRoom = useCallback(async () => {
    try {
      const fresh = await getRoom(roomId);
      setRoomOffline(false);
      setRoom((prev) =>
        prev &&
        prev.projectId === fresh.projectId &&
        prev.projectName === fresh.projectName &&
        prev.name === fresh.name &&
        prev.isOwner === fresh.isOwner
          ? prev // nothing that matters changed: avoid a needless re-render
          : fresh,
      );
    } catch (err) {
      const status = err.response?.status;
      if (status === 403 || status === 404) {
        clearCachedRoom(roomId);
        navigate("/", {
          replace: true,
          state: { notice: "That room is no longer available to you." },
        });
      } else if (!err.response) {
        setRoomOffline(true); // no connection: keep working from the saved copy
      }
    }
  }, [roomId, navigate]);

  // Check the room now, then again every few seconds (faster while waiting for a project)
  const pollMs = room && !room.projectId ? 5000 : 20000;
  useEffect(() => {
    refreshRoom();
    const timer = setInterval(refreshRoom, pollMs);
    window.addEventListener("online", refreshRoom);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", refreshRoom);
    };
  }, [refreshRoom, pollMs]);

  // The room moved to another project: close the old tabs and tell the user
  const projectKey = room ? (room.projectId ?? "none") : undefined;
  const prevProjectKey = useRef(undefined);
  useEffect(() => {
    if (projectKey === undefined) return; // room not loaded yet
    const previous = prevProjectKey.current;
    prevProjectKey.current = projectKey;
    if (previous === undefined || previous === projectKey) return;

    setOpenTabs([]);
    setActiveFile(null);
    if (projectKey !== "none" && !room.isOwner) {
      setNotice(
        `The owner switched this room to project "${room.projectName ?? "Unnamed"}".`,
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectKey]);

  // Your real name from your account, with a random cursor color
  const currentUser = useMemo(
    () => ({
      name: user?.name || "Anonymous",
      color: PALETTE[Math.floor(Math.random() * PALETTE.length)],
    }),
    [user?.name],
  );

  // Dynamic room name for the editor connection: "<projectId>:<fileId>"
  const roomName =
    projectId && activeFile ? `${projectId}:${activeFile._id}` : null;

  useEffect(() => {
    if (!roomName) return undefined;

    const instance = createYjsProvider(roomName, currentUser, WS_URL);
    setSession(instance);
    setSessionRoom(roomName);

    return () => {
      instance.disconnect();
      setSession(null);
      setSessionRoom(null);
    };
  }, [roomName, currentUser]);

  // The session only counts if it belongs to the file that is open right now
  const ready = Boolean(session) && sessionRoom === roomName;
  const connectionStatus = useConnectionStatus(ready ? session : null);

  // The server tells us whether we may edit. If it refused our changes, say so.
  useEffect(() => {
    if (!ready) {
      setWsCanWrite(null);
      return undefined;
    }
    return session.onAccessChange(({ canWrite, rejected }) => {
      setWsCanWrite(canWrite);
      if (rejected) {
        setNotice(
          "Your latest changes were not saved: you no longer have edit access to this file. Ask the host for access.",
        );
      }
    });
  }, [ready, session]);

  // May this person edit the open file right now?
  const canEditActive = !activeFile
    ? false
    : activeFile.pending && !perm.hasEntry(activeFile._id)
      ? true // created here, still syncing: you are its host
      : perm.known
        ? perm.canEdit(activeFile._id)
        : false;
  const readOnly =
    Boolean(activeFile) && (!canEditActive || wsCanWrite === false);

  // Called by the sidebar when a file is clicked
  const openFile = (file) => {
    setOpenTabs((tabs) =>
      tabs.some((t) => t._id === file._id) ? tabs : [...tabs, file],
    );
    setActiveFile(file);
  };

  // Closes tabs of deleted files, and keeps tab names in sync with renames
  // (including renames and deletes made by other people)
  const handleTreeChange = useCallback(
    (nodes) => {
      const byId = new Map(nodes.map((n) => [n._id, n]));
      const tabs = tabsRef.current;

      const gone = tabs.filter((t) => !byId.has(t._id));
      const kept = tabs
        .filter((t) => byId.has(t._id))
        .map((t) => ({ ...t, name: byId.get(t._id).name }));
      const namesChanged = tabs.some(
        (t) => byId.has(t._id) && byId.get(t._id).name !== t.name,
      );
      if (gone.length === 0 && !namesChanged) return;

      setOpenTabs(kept);

      const active = activeRef.current;
      if (active) {
        const stillThere = byId.get(active._id);
        if (stillThere) {
          if (stillThere.name !== active.name)
            setActiveFile({ ...active, name: stillThere.name });
        } else {
          const idx = tabs.findIndex((t) => t._id === active._id);
          setActiveFile(
            kept[Math.min(Math.max(idx - 1, 0), kept.length - 1)] ?? null,
          );
        }
      }

      if (gone.length > 0) {
        setNotice(`Closed deleted file: ${gone.map((g) => g.name).join(", ")}`);
        // The local offline copy of a deleted file is no longer needed
        gone.forEach((g) => indexedDB.deleteDatabase(`${projectId}:${g._id}`));
      }
    },
    [projectId],
  );

  const closeTab = (e, file) => {
    e.stopPropagation();
    const idx = openTabs.findIndex((t) => t._id === file._id);
    const next = openTabs.filter((t) => t._id !== file._id);
    setOpenTabs(next);
    if (activeFile?._id === file._id) {
      setActiveFile(next[Math.max(0, idx - 1)] ?? null);
    }
  };

  // No room data yet (first visit, or not available offline)
  if (!room) {
    return (
      <div className="ss-center">
        {roomOffline ? (
          <>
            <div>
              Can't reach the server, and this room isn't saved on this device
              yet.
            </div>
            <Link to="/" className="ss-btn">
              Back to your rooms
            </Link>
          </>
        ) : (
          <div>Loading room...</div>
        )}
      </div>
    );
  }

  const statusLabel = ready
    ? (STATUS_TEXT[connectionStatus] ?? "Offline")
    : activeFile
      ? "Connecting..."
      : projectId
        ? "Ready"
        : "No project yet";

  return (
    <div className="ss-app">
      {/* Header */}
      <header className="ss-top">
        <Link to="/" className="ss-brand" title="Back to your rooms">
          <span className="ss-logo">S</span>SyncScribe
        </Link>

        <div className="ss-crumb">
          <span>{room.name}</span>
          {room.projectName && (
            <>
              <i>/</i>
              <span>{room.projectName}</span>
            </>
          )}
          {activeFile && (
            <>
              <i>/</i>
              <b>{activeFile.name}</b>
            </>
          )}
        </div>

        {ready ? (
          <ConnectionBadge status={connectionStatus} />
        ) : (
          <span className="ss-muted" style={{ fontSize: 12 }}>
            {activeFile
              ? "Connecting..."
              : projectId
                ? "No file open"
                : "No project yet"}
          </span>
        )}
        {roomOffline && (
          <span className="ss-badge">Offline: saved room info</span>
        )}

        <div className="ss-grow" />

        {ready && <PresenceList key={roomName} awareness={session.awareness} />}
        {projectId && (
          <NotificationBell projectId={projectId} onChanged={perm.refresh} />
        )}
        {room.isOwner && (
          <button
            type="button"
            className="ss-btn primary"
            onClick={() => setPanelOpen(true)}
          >
            Invite
          </button>
        )}
      </header>

      <div className="ss-body">
        {/* Left rail */}
        <nav className="ss-rail" aria-label="Workspace">
          <button
            type="button"
            className={`ss-btn icon${sidebarOpen ? " active" : ""}`}
            onClick={() => setSidebarOpen((open) => !open)}
            aria-label={sidebarOpen ? "Hide explorer" : "Show explorer"}
            aria-pressed={sidebarOpen}
            title="Explorer"
          >
            <Files size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="ss-btn icon"
            onClick={() => setPanelOpen(true)}
            aria-label="Room and members"
            title="Room and members"
          >
            <Users size={18} aria-hidden="true" />
          </button>
          <div className="ss-grow" />
          <ThemeToggle />
          <button
            type="button"
            className="ss-btn icon"
            onClick={logout}
            aria-label="Log out"
            title={`Log out ${user?.name ?? ""}`.trim()}
          >
            <LogOut size={18} aria-hidden="true" />
          </button>
        </nav>

        {/* Explorer */}
        {sidebarOpen && (
          <aside className="ss-side">
            {projectId ? (
              <FileTree
                key={projectId}
                projectId={projectId}
                projectName={room.projectName ?? room.name}
                onOpenFile={openFile}
                onTreeChange={handleTreeChange}
                onProjectChanged={refreshRoom}
                perm={perm}
                onOpenAccess={setAccessFile}
              />
            ) : (
              <div className="ss-empty">No project yet</div>
            )}
          </aside>
        )}

        {/* Main area */}
        <div className="ss-main">
          {!projectId ? (
            // The room has no project yet: the owner chooses one, everyone else waits
            <div className="ss-scroll">
              {room.isOwner ? (
                <div className="ss-narrow">
                  <h2 style={{ margin: "0 0 6px", fontSize: 20 }}>
                    Set up your room
                  </h2>
                  <p
                    className="ss-muted"
                    style={{ margin: "0 0 18px", fontSize: 13 }}
                  >
                    Choose the project this room will work on. Everyone you
                    invite will see it.
                  </p>
                  <ProjectPicker roomId={roomId} onChosen={(r) => setRoom(r)} />
                </div>
              ) : (
                <div
                  className="ss-empty"
                  style={{ textAlign: "center", marginTop: 60 }}
                >
                  Waiting for {room.ownerName} to choose a project...
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="ss-tabs">
                {openTabs.map((file) => {
                  const isActive = file._id === activeFile?._id;
                  return (
                    <div
                      key={file._id}
                      className={`ss-tab${isActive ? " on" : ""}`}
                    >
                      <button
                        type="button"
                        className="name"
                        aria-current={isActive ? "page" : undefined}
                        onClick={() => setActiveFile(file)}
                      >
                        {file.name}
                      </button>
                      <button
                        type="button"
                        className="x"
                        aria-label={`Close ${file.name}`}
                        onClick={(e) => closeTab(e, file)}
                      >
                        ×
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Who hosts the open file, and whether you can edit it */}
              {activeFile && (
                <OwnershipBadge
                  projectId={projectId}
                  file={activeFile}
                  perm={perm}
                  canEdit={!readOnly}
                />
              )}

              {notice && (
                <div className="ss-alert warn">
                  {notice}
                  <button
                    type="button"
                    aria-label="Dismiss"
                    onClick={() => setNotice("")}
                  >
                    ×
                  </button>
                </div>
              )}

              <main>
                {!activeFile ? (
                  <div className="ss-empty">
                    Select a file from the explorer, or create one with the New
                    file button.
                  </div>
                ) : ready ? (
                  <CodeEditor
                    key={activeFile._id}
                    yText={session.doc.getText("codemirror")}
                    awareness={session.awareness}
                    filename={activeFile.name}
                    readOnly={readOnly}
                  />
                ) : (
                  <div className="ss-empty">Loading file...</div>
                )}
              </main>
            </>
          )}

          <footer className="ss-status">
            <span>{statusLabel}</span>
            {activeFile && (
              <>
                <span>{languageOf(activeFile.name)}</span>
                <span>{readOnly ? "Read-only" : "Editing"}</span>
              </>
            )}
            <span className="ss-grow" />
            <span>{user?.name}</span>
          </footer>
        </div>
      </div>

      {panelOpen && (
        <RoomPanel
          roomId={roomId}
          onClose={() => setPanelOpen(false)}
          onRoomChanged={(r) => setRoom(r)}
          onLeft={() =>
            navigate("/", {
              replace: true,
              state: { notice: `You left "${room.name}".` },
            })
          }
        />
      )}

      {accessFile && (
        <EditRequestModal
          projectId={projectId}
          file={accessFile}
          onClose={() => setAccessFile(null)}
          onChanged={perm.refresh}
        />
      )}
    </div>
  );
}
