// frontend/src/components/room/ProjectPicker.jsx
import { useEffect, useState } from 'react';
import { listProjects, createProject, selectProject } from '../../services/roomService';
import { errorMessage } from '../../services/authService';

// Lets the room owner create a new project, or pick one of their existing projects.
// `onChosen(room)` receives the updated room.
export default function ProjectPicker({
  roomId,
  currentProjectId = null,
  membersOnline = 0,
  onChosen,
  onCancel,
}) {
  const [projects, setProjects] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState('');

  useEffect(() => {
    let cancelled = false;
    listProjects(roomId)
      .then((list) => {
        if (!cancelled) setProjects(list);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(errorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [roomId]);

  // Switching away from a project other people are using needs a second thought
  const confirmSwitch = () => {
    if (!currentProjectId || membersOnline === 0) return true;
    return window.confirm(
      `${membersOnline} member${membersOnline === 1 ? ' is' : 's are'} in the room right now. ` +
        'Switching moves everyone to the new project and closes their open files. Continue?'
    );
  };

  const submitCreate = async (e) => {
    e.preventDefault();
    if (!confirmSwitch()) return;
    setError('');
    setBusy('create');
    try {
      onChosen(await createProject(roomId, name.trim()));
    } catch (err) {
      setError(errorMessage(err));
      setBusy('');
    }
  };

  const choose = async (project) => {
    if (!confirmSwitch()) return;
    setError('');
    setBusy(project.id);
    try {
      onChosen(await selectProject(roomId, project.id));
    } catch (err) {
      setError(errorMessage(err));
      setBusy('');
    }
  };

  return (
    <div>
      {error && <div className="ss-alert err">{error}</div>}

      <form onSubmit={submitCreate} className="ss-section" style={{ marginTop: 0 }}>
        <h3>Create a new project</h3>
        <label className="ss-label" htmlFor="project-name">Project name</label>
        <input
          id="project-name"
          className="ss-input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Website"
          minLength={2}
          maxLength={50}
          required
        />
        <button type="submit" className="ss-btn primary block" disabled={busy !== ''}>
          {busy === 'create' ? 'Creating...' : 'Create and open'}
        </button>
      </form>

      <div className="ss-section">
        <h3>Or choose one of your projects</h3>

        {loadError && <div className="ss-alert err">{loadError}</div>}
        {!projects && !loadError && <p className="ss-muted" style={{ margin: 0 }}>Loading...</p>}
        {projects && projects.length === 0 && (
          <p className="ss-muted" style={{ margin: 0 }}>You have no projects yet.</p>
        )}

        {projects?.map((p) => {
          const isCurrent = p.id === currentProjectId;
          const elsewhere = p.attachedRoom && p.attachedRoom.id !== roomId;
          return (
            <div key={p.id} className="ss-prow">
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 600 }}>{p.name}</div>
                {elsewhere && (
                  <div className="ss-muted" style={{ fontSize: 12 }}>
                    Open in your room "{p.attachedRoom.name}"
                  </div>
                )}
              </div>
              {isCurrent ? (
                <span className="ss-ok-t" style={{ fontSize: 12 }}>Current</span>
              ) : (
                <button
                  type="button"
                  className="ss-btn sm"
                  onClick={() => choose(p)}
                  disabled={elsewhere || busy !== ''}
                  title={elsewhere ? 'Switch that room to another project first' : ''}
                >
                  {busy === p.id ? 'Opening...' : 'Use this'}
                </button>
              )}
            </div>
          );
        })}
      </div>

      {onCancel && (
        <button type="button" className="ss-btn sm" onClick={onCancel} style={{ marginTop: 12 }}>
          Cancel
        </button>
      )}
    </div>
  );
}