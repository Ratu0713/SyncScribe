// frontend/src/components/sidebar/FileTree.jsx
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Folder, FolderOpen } from "lucide-react";
import FileTreeToolbar from "./FileTreeToolbar";
import { buildTree } from "../../utils/buildTree";
import http from "../../services/http";
import {
  getCachedTree,
  saveCachedTree,
  getQueue,
  updateQueue,
  newObjectId,
} from "../../services/treeStore";
import { applyPending, flushQueue } from "../../services/treeSync";
import { subscribeProjectEvents } from "../../services/projectEvents";
import { formatRemaining } from "../../utils/time";

const BADGES = {
  js: ["JS", "js"],
  jsx: ["JS", "js"],
  ts: ["TS", "ts"],
  tsx: ["TS", "ts"],
  json: ["{}", "json"],
  md: ["MD", "md"],
  markdown: ["MD", "md"],
  html: ["HT", "html"],
  css: ["CS", "css"],
};

const badgeFor = (name) => {
  const ext = name.includes(".") ? name.split(".").pop().toLowerCase() : "";
  return BADGES[ext] ?? ["TX", ""];
};

export default function FileTree({
  projectId,
  projectName,
  onOpenFile,
  onTreeChange,
  onProjectChanged,
  perm,
  onOpenAccess,
}) {
  const [serverNodes, setServerNodes] = useState([]); // last tree from the server (or saved copy)
  const [queue, setQueue] = useState([]); // changes waiting to sync
  const [fromCache, setFromCache] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [notice, setNotice] = useState("");
  const [selectedId, setSelectedId] = useState(null);
  const [expanded, setExpanded] = useState(new Set());
  const [creating, setCreating] = useState(null); // { type, parentId } or null
  const [renamingId, setRenamingId] = useState(null);
  const [name, setName] = useState("");
  const [menu, setMenu] = useState(null); // { x, y, node } or null
  const [, setTick] = useState(0); // refreshes the "5h left" tags

  const queueRef = useRef([]);
  const fromCacheRef = useRef(false);
  const permRef = useRef(perm);
  queueRef.current = queue;
  fromCacheRef.current = fromCache;
  permRef.current = perm;

  // What the user sees: server tree + pending changes
  const nodes = useMemo(
    () => applyPending(serverNodes, queue),
    [serverNodes, queue],
  );

  // ---- Who may do what (the server always has the final say) ----
  // Before we know anything, show everything as allowed instead of flashing locks
  const editable = (node) => {
    if (!perm || !perm.known || node.pending) return true;
    return perm.canEdit(node._id);
  };
  const manageable = (node) => {
    if (node.pending) return true;
    if (!perm || !perm.known) return true;
    return perm.isHost(node._id);
  };
  const editableById = (id) => {
    const node = nodes.find((n) => n._id === id);
    return node ? editable(node) : true;
  };

  // The small label on the right of a row
  const tagFor = (node) => {
    if (node.pending) return { cls: "sync", text: "Syncing" };
    if (!perm || !perm.known) return null;
    if (perm.isHost(node._id)) return null;
    if (!perm.canEdit(node._id)) return { cls: "", text: "Read-only" };
    if (perm.viaGrant(node._id)) {
      const entry = perm.entry(node._id);
      const left = entry?.expiresAt
        ? new Date(entry.expiresAt).getTime() - perm.now()
        : 0;
      return {
        cls: "time",
        text: left > 0 ? `${formatRemaining(left)} left` : "Ending",
      };
    }
    return null;
  };

  useEffect(() => {
    const timer = setInterval(() => setTick((n) => n + 1), 30000);
    return () => clearInterval(timer);
  }, []);

  const load = useCallback(async () => {
    try {
      const res = await http.get(`/projects/${projectId}/files`);
      if (!Array.isArray(res.data)) throw new Error("Unexpected response");
      setServerNodes(res.data);
      setFromCache(false);
      saveCachedTree(projectId, res.data).catch(() => {});
      permRef.current?.refresh?.(); // new files need their access info
    } catch (err) {
      console.warn(
        "Server unreachable, showing the saved file tree:",
        err.message,
      );
      setServerNodes(await getCachedTree(projectId));
      setFromCache(true);
    }
    setQueue(await getQueue(projectId).catch(() => []));
  }, [projectId]);

  const sync = useCallback(async () => {
    try {
      const { errors } = await flushQueue(projectId);
      if (errors.length) {
        setNotice(errors.map((e) => `"${e.op.name}": ${e.message}`).join("\n"));
      }
    } catch (err) {
      console.error("Sync failed:", err);
    }
    await load();
    setLoaded(true);
  }, [projectId, load]);

  // On open: show the saved copy straight away, then sync with the server
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const cached = await getCachedTree(projectId);
      if (!cancelled) setServerNodes(cached);
      await sync();
    })();
    return () => {
      cancelled = true;
    };
  }, [projectId, sync]);

  // Retry when the browser comes back online, and every 10s while needed
  useEffect(() => {
    const onOnline = () => sync();
    window.addEventListener("online", onOnline);
    const timer = setInterval(() => {
      if (queueRef.current.length > 0 || fromCacheRef.current) sync();
    }, 10000);
    return () => {
      window.removeEventListener("online", onOnline);
      clearInterval(timer);
    };
  }, [sync]);

  // Live updates: the server tells us when anyone changes the tree
  useEffect(() => {
    let timer = null;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(load, 150);
    };
    const unsubscribe = subscribeProjectEvents(projectId, {
      tree: refresh,
      reconnected: refresh, // came back: catch up on anything we missed
      project: () => onProjectChanged?.(), // the owner switched projects
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [projectId, load, onProjectChanged]);

  // Tell the page about the current tree (it closes tabs of deleted files)
  useEffect(() => {
    if (loaded) onTreeChange?.(nodes);
  }, [nodes, loaded, onTreeChange]);

  // Close the right-click menu on click elsewhere, Escape, scroll or resize
  useEffect(() => {
    if (!menu) return undefined;
    const close = () => setMenu(null);
    const onKey = (e) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    document.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
      document.removeEventListener("scroll", close, true);
    };
  }, [menu]);

  const nameTaken = (parentId, newName, ignoreId = null) =>
    nodes.some(
      (n) =>
        (n.parentId ?? null) === (parentId ?? null) &&
        n.name === newName &&
        n._id !== ignoreId,
    );

  // Save the change on this device first, then try to send it
  const addOp = async (op) => {
    try {
      setQueue(await updateQueue(projectId, (q) => [...q, op]));
      sync();
      return true;
    } catch (err) {
      console.error(err);
      setNotice("Could not save this change on your device.");
      return false;
    }
  };

  // The folder a new item goes into: the folder itself, a file's folder, or the top level
  const parentFor = (node) => {
    if (!node) return null;
    return node.type === "folder" ? node._id : (node.parentId ?? null);
  };

  const startCreate = (
    type,
    target = nodes.find((n) => n._id === selectedId),
  ) => {
    const parentId = parentFor(target);

    // Adding something inside a folder is a change to that folder
    if (parentId && !editableById(parentId)) {
      const folder = nodes.find((n) => n._id === parentId);
      setNotice(
        `You don't have edit access to "${folder?.name ?? "this folder"}". Request access from its host first.`,
      );
      return;
    }

    if (parentId) setExpanded((s) => new Set(s).add(parentId));
    setRenamingId(null);
    setCreating({ type, parentId });
    setName("");
  };

  const confirmCreate = async () => {
    const target = creating;
    const trimmed = name.trim();
    setCreating(null);
    if (!target || !trimmed) return;
    if (trimmed.includes("/")) return setNotice('Names cannot contain "/".');
    if (nameTaken(target.parentId, trimmed))
      return setNotice(`"${trimmed}" already exists here.`);

    await addOp({
      opId: newObjectId(),
      type: "create",
      nodeId: newObjectId(),
      projectId,
      parentId: target.parentId,
      nodeType: target.type,
      name: trimmed,
    });
  };

  const hostOnlyNotice = (node, action) =>
    setNotice(
      `Only the host (${perm?.hostName(node._id) ?? "its host"}) can ${action} "${node.name}".`,
    );

  const startRename = (node) => {
    if (!node) return;
    if (!manageable(node)) return hostOnlyNotice(node, "rename");
    setCreating(null);
    setRenamingId(node._id);
    setName(node.name);
  };

  const confirmRename = async () => {
    const node = nodes.find((n) => n._id === renamingId);
    const trimmed = name.trim();
    setRenamingId(null);
    if (!node || !trimmed || trimmed === node.name) return;
    if (trimmed.includes("/")) return setNotice('Names cannot contain "/".');
    if (nameTaken(node.parentId, trimmed, node._id)) {
      return setNotice(`"${trimmed}" already exists here.`);
    }

    await addOp({
      opId: newObjectId(),
      type: "rename",
      nodeId: node._id,
      projectId,
      name: trimmed,
    });
  };

  // The item and everything inside it
  const subtreeIds = (id) => {
    const childrenOf = new Map();
    for (const n of nodes) {
      const key = n.parentId ?? null;
      if (!childrenOf.has(key)) childrenOf.set(key, []);
      childrenOf.get(key).push(n._id);
    }
    const out = new Set([id]);
    const stack = [id];
    while (stack.length > 0) {
      const current = stack.pop();
      for (const child of childrenOf.get(current) ?? []) {
        if (!out.has(child)) {
          out.add(child);
          stack.push(child);
        }
      }
    }
    return out;
  };

  const deleteNode = async (node) => {
    if (!node) return;
    if (!manageable(node)) return hostOnlyNotice(node, "delete");

    const ids = subtreeIds(node._id);
    const inside = ids.size - 1;

    // A folder can only be deleted if you host everything inside it
    if (inside > 0 && perm?.known) {
      const foreign = nodes.find(
        (n) => ids.has(n._id) && n._id !== node._id && !manageable(n),
      );
      if (foreign) {
        return setNotice(
          `"${node.name}" contains items hosted by other people (for example "${foreign.name}"). They need to delete those first.`,
        );
      }
    }

    const message =
      node.type === "folder" && inside > 0
        ? `Delete folder "${node.name}" and the ${inside} item${inside > 1 ? "s" : ""} inside it?`
        : `Delete "${node.name}"?`;
    if (!window.confirm(message)) return;

    setCreating(null);
    setRenamingId(null);
    setSelectedId(null);

    try {
      setQueue(
        await updateQueue(projectId, (q) => {
          // Created offline and never reached the server: just forget it
          const neverReachedServer = q.some(
            (o) => o.type === "create" && o.nodeId === node._id,
          );
          // Drop waiting changes for anything inside it (they would fail after the delete)
          const rest = q.filter((o) => !ids.has(o.nodeId));
          if (neverReachedServer) return rest;
          return [
            ...rest,
            {
              opId: newObjectId(),
              type: "delete",
              nodeId: node._id,
              projectId,
              name: node.name,
            },
          ];
        }),
      );
      sync();
    } catch (err) {
      console.error(err);
      setNotice("Could not save this change on your device.");
    }
  };

  const toggle = (id) =>
    setExpanded((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  const renderInput = (placeholder, onEnter) => (
    <input
      autoFocus
      className="ss-treeinput"
      value={name}
      placeholder={placeholder}
      aria-label={placeholder}
      onChange={(e) => setName(e.target.value)}
      onFocus={(e) => e.target.select()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === "Enter") onEnter();
        if (e.key === "Escape") {
          setCreating(null);
          setRenamingId(null);
        }
      }}
      onBlur={() => {
        setCreating(null);
        setRenamingId(null);
      }}
    />
  );

  const renderNodes = (list, depth = 0) =>
    list.map((node) => {
      const open = expanded.has(node._id);
      const tag = tagFor(node);
      const [badgeLabel, badgeClass] = badgeFor(node.name);
      const hostLabel =
        perm?.known && !node.pending
          ? ` · Host: ${perm.hostName(node._id)}`
          : "";

      return (
        <div key={node._id}>
          <div
            className={`ss-row${selectedId === node._id ? " on" : ""}${node.pending ? " pending" : ""}`}
            style={{ paddingLeft: depth * 14 + 6 }}
            onClick={(e) => {
              e.stopPropagation();
              setSelectedId(node._id);
              if (node.type === "folder") toggle(node._id);
              else onOpenFile(node);
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              startRename(node);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setSelectedId(node._id);
              setMenu({ x: e.clientX, y: e.clientY, node });
            }}
            title={`Double-click to rename, right-click for more${hostLabel}`}
          >
            <span className="ss-chev">
              {node.type === "folder" &&
                (open ? (
                  <ChevronDown size={14} aria-hidden="true" />
                ) : (
                  <ChevronRight size={14} aria-hidden="true" />
                ))}
            </span>
            {node.type === "folder" ? (
              <span className="ss-dirico">
                {open ? (
                  <FolderOpen size={15} aria-hidden="true" />
                ) : (
                  <Folder size={15} aria-hidden="true" />
                )}
              </span>
            ) : (
              <span className={`ss-fi ${badgeClass}`} aria-hidden="true">
                {badgeLabel}
              </span>
            )}
            {renamingId === node._id ? (
              renderInput("New name", confirmRename)
            ) : (
              <span className="nm">{node.name}</span>
            )}
            {tag && <span className={`ss-tag ${tag.cls}`}>{tag.text}</span>}
          </div>

          {node.type === "folder" && open && (
            <>
              {creating && creating.parentId === node._id && (
                <div style={{ paddingLeft: (depth + 1) * 14 + 26 }}>
                  {renderInput(
                    creating.type === "file" ? "File name" : "Folder name",
                    confirmCreate,
                  )}
                </div>
              )}
              {renderNodes(node.children, depth + 1)}
            </>
          )}
        </div>
      );
    });

  const menuItem = (label, action, danger = false) => (
    <div
      key={label}
      role="menuitem"
      className={danger ? "danger" : ""}
      onClick={() => {
        setMenu(null);
        action();
      }}
    >
      {label}
    </div>
  );

  // The right-click menu only offers what the person may do
  const menuItems = () => {
    const node = menu.node;
    const items = [];
    const parentOfNew = node ? parentFor(node) : null;
    const canCreateHere = !parentOfNew || editableById(parentOfNew);

    if (canCreateHere) {
      items.push(menuItem("New File", () => startCreate("file", node)));
      items.push(menuItem("New Folder", () => startCreate("folder", node)));
    }
    if (node && manageable(node)) {
      items.push(menuItem("Rename", () => startRename(node)));
      items.push(menuItem("Delete", () => deleteNode(node), true));
    }
    if (node && !node.pending && onOpenAccess) {
      const label = manageable(node)
        ? "Manage access..."
        : editable(node)
          ? "Access..."
          : "Request access...";
      items.push(menuItem(label, () => onOpenAccess(node)));
    }
    return items;
  };

  return (
    <div
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.target.tagName === "INPUT") return; // typing a name
        const current = nodes.find((n) => n._id === selectedId);
        if (!current) return;
        if (e.key === "F2") {
          e.preventDefault();
          startRename(current);
        } else if (e.key === "Delete") {
          e.preventDefault();
          deleteNode(current);
        }
      }}
      style={{
        minHeight: "100%",
        display: "flex",
        flexDirection: "column",
        outline: "none",
      }}
    >
      <FileTreeToolbar
        projectName={projectName}
        onNewFile={() => startCreate("file")}
        onNewFolder={() => startCreate("folder")}
        onRefresh={sync}
        onCollapseAll={() => setExpanded(new Set())}
      />

      {fromCache && (
        <div className="ss-alert sm warn">Offline: showing your saved copy</div>
      )}
      {queue.length > 0 && (
        <div className="ss-alert sm info">
          {queue.length} change{queue.length > 1 ? "s" : ""} waiting to sync
        </div>
      )}
      {notice && (
        <div className="ss-alert sm err">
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

      {/* Tree area: clicking empty space deselects, right-clicking it opens the top-level menu */}
      <div
        style={{ flex: 1, minHeight: 80 }}
        onClick={() => setSelectedId(null)}
        onContextMenu={(e) => {
          e.preventDefault();
          setSelectedId(null);
          setMenu({ x: e.clientX, y: e.clientY, node: null });
        }}
      >
        {creating && creating.parentId === null && (
          <div style={{ paddingLeft: 26 }}>
            {renderInput(
              creating.type === "file" ? "File name" : "Folder name",
              confirmCreate,
            )}
          </div>
        )}
        {renderNodes(buildTree(nodes))}
      </div>

      {menu && (
        <div
          className="ss-menu"
          role="menu"
          onMouseDown={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.preventDefault()}
          style={{
            left: Math.min(menu.x, window.innerWidth - 190),
            top: Math.min(menu.y, window.innerHeight - 170),
          }}
        >
          {menuItems()}
        </div>
      )}
    </div>
  );
}
