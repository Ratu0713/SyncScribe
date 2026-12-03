// backend/src/collab/readOnlyEnforcer.js
// One WriteGate per editor connection. It answers "may this person change this file?"
// and remembers the answer for a few seconds so typing doesn't hit the database every key.
import { canEditFile } from '../services/accessCheck.js';

const RECHECK_MS = 5000;

export class WriteGate {
  constructor({ projectId, fileId, userId }) {
    this.projectId = projectId;
    this.fileId = fileId;
    this.userId = String(userId);
    this.exists = true;
    this.canWrite = false;
    this.until = null; // when a temporary grant ends
    this.checkedAt = 0;
    this.pending = null;
    this.lastRejectNotice = 0;
  }

  // Asks the database. Resolves to true if the answer changed since last time.
  async refresh() {
    try {
      const result = await canEditFile(this.projectId, this.fileId, this.userId);
      const changed = result.canEdit !== this.canWrite;
      this.exists = result.exists;
      this.canWrite = result.canEdit;
      this.until = result.until;
      this.checkedAt = Date.now();
      return changed;
    } catch (err) {
      console.error('Access check failed:', err.message);
      return false; // keep the last known answer
    }
  }

  // Only asks again when the saved answer is old, or a temporary grant has just ended
  ensureFresh() {
    const now = Date.now();
    const stale = now - this.checkedAt > RECHECK_MS || (this.until != null && now >= this.until);
    if (!stale) return Promise.resolve(false);
    if (!this.pending) {
      this.pending = this.refresh().finally(() => {
        this.pending = null;
      });
    }
    return this.pending;
  }
}