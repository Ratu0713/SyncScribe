// frontend/src/components/sidebar/FileTreeToolbar.jsx
import { FilePlus, FolderPlus, RefreshCw, ChevronsDownUp } from "lucide-react";

export default function FileTreeToolbar({
  projectName,
  onNewFile,
  onNewFolder,
  onRefresh,
  onCollapseAll,
}) {
  return (
    <>
      <div className="ss-sh">
        <span>Explorer</span>
        <span className="ss-sh-acts">
          <button
            type="button"
            className="ss-btn icon sm"
            title="New file"
            aria-label="New file"
            onClick={onNewFile}
          >
            <FilePlus size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="ss-btn icon sm"
            title="New folder"
            aria-label="New folder"
            onClick={onNewFolder}
          >
            <FolderPlus size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="ss-btn icon sm"
            title="Refresh"
            aria-label="Refresh"
            onClick={onRefresh}
          >
            <RefreshCw size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="ss-btn icon sm"
            title="Collapse all"
            aria-label="Collapse all"
            onClick={onCollapseAll}
          >
            <ChevronsDownUp size={15} aria-hidden="true" />
          </button>
        </span>
      </div>
      <div className="ss-proj" title={projectName}>
        {projectName}
      </div>
    </>
  );
}
