// backend/src/routes/file.routes.js
import { Router } from "express";
import mongoose from "mongoose";
import File from "../models/File.js";
import AccessGrant from "../models/AccessGrant.js";
import AccessRequest from "../models/AccessRequest.js";
import { closeRooms } from "../collab/syncServer.js";
import { deleteDocuments } from "../collab/persistence.js";
import { subscribeToTree, broadcastTreeChanged } from "../collab/treeEvents.js";
import { trackPresence } from "../services/roomService.js";
import { canEditFile } from "../services/accessCheck.js";
import { logActivity } from "../services/activityLogService.js";
import { requireFileHost } from "../middleware/permissionGuard.js";

const router = Router();

const validName = (name) =>
  typeof name === "string" && name.trim() !== "" && !name.includes("/");

// Live updates: the browser keeps this open and gets events when the tree or access changes
router.get("/projects/:projectId/events", (req, res) => {
  subscribeToTree(req.params.projectId, req.user.id, req, res);
  trackPresence(req.room, req.user.id, res); // counts this person as "in the room"
});

// Get the whole tree (flat list)
router.get("/projects/:projectId/files", async (req, res) => {
  try {
    const files = await File.find({ projectId: req.params.projectId });
    res.json(files);
  } catch (err) {
    console.error("GET files failed:", err);
    res.status(500).json({ message: err.message });
  }
});

// Create a new file or folder. The creator becomes its host.
router.post("/projects/:projectId/files", async (req, res) => {
  try {
    const { projectId } = req.params;
    const { _id, name, type, parentId = null } = req.body;

    if (!validName(name)) return res.status(400).json({ message: "Invalid name" });
    if (!["file", "folder"].includes(type))
      return res.status(400).json({ message: "Type must be file or folder" });

    // The browser may supply the id (items created offline). This makes retries safe.
    if (_id) {
      if (!mongoose.isValidObjectId(_id))
        return res.status(400).json({ message: "Invalid _id" });
      const existing = await File.findById(_id);
      if (existing) {
        if (existing.projectId === projectId) return res.status(200).json(existing); // already created
        return res.status(409).json({ message: "Id already in use" });
      }
    }

    if (parentId) {
      if (!mongoose.isValidObjectId(parentId))
        return res.status(400).json({ message: "Invalid parentId" });
      const parent = await File.findById(parentId);
      if (!parent || parent.type !== "folder" || parent.projectId !== projectId)
        return res.status(400).json({ message: "Parent must be a folder in this project" });

      // Adding something inside a folder is a change to that folder
      const access = await canEditFile(projectId, parentId, req.user.id);
      if (!access.canEdit) {
        return res.status(403).json({
          message: `You need edit access to "${parent.name}" to add items to it. Ask its host.`,
        });
      }
    }

    const cleanName = name.trim();
    const duplicate = await File.findOne({ projectId, parentId, name: cleanName });
    if (duplicate)
      return res.status(409).json({ message: "Same name already exists here" });

    const created = await File.create({
      ...(_id ? { _id } : {}),
      projectId,
      parentId,
      name: cleanName,
      type,
      ownerId: req.user.id, // the creator is the host
    });

    await logActivity({
      projectId,
      actor: req.user,
      action: "file_created",
      fileId: created._id,
      fileName: created.name,
    });

    broadcastTreeChanged(projectId);
    res.status(201).json(created);
  } catch (err) {
    if (err.code === 11000)
      return res.status(409).json({ message: "Same name already exists here" });
    console.error("POST file failed:", err);
    res.status(500).json({ message: err.message });
  }
});

// Rename a file or folder (host only)
router.patch("/projects/:projectId/files/:fileId", requireFileHost, async (req, res) => {
  try {
    const { projectId } = req.params;
    const { name } = req.body;
    const file = req.targetFile;

    if (!validName(name)) return res.status(400).json({ message: "Invalid name" });

    const cleanName = name.trim();
    if (file.name === cleanName) return res.json(file); // retry of a rename that already worked

    const duplicate = await File.findOne({
      projectId,
      parentId: file.parentId,
      name: cleanName,
      _id: { $ne: file._id },
    });
    if (duplicate)
      return res.status(409).json({ message: "Same name already exists here" });

    const oldName = file.name;
    file.name = cleanName;
    await file.save();

    await logActivity({
      projectId,
      actor: req.user,
      action: "file_renamed",
      fileId: file._id,
      fileName: cleanName,
      note: `was "${oldName}"`,
    });

    broadcastTreeChanged(projectId);
    res.json(file);
  } catch (err) {
    if (err.code === 11000)
      return res.status(409).json({ message: "Same name already exists here" });
    console.error("PATCH file failed:", err);
    res.status(500).json({ message: err.message });
  }
});

// Delete a file, or a folder with everything inside it (host only)
router.delete("/projects/:projectId/files/:fileId", requireFileHost, async (req, res) => {
  try {
    const { projectId } = req.params;
    const root = req.targetFile;

    // Collect the item and everything inside it, one level at a time
    const items = [root];
    let level = [root._id];
    while (level.length > 0) {
      const children = await File.find({ projectId, parentId: { $in: level } }).select(
        "_id ownerId name"
      );
      level = children.map((c) => c._id);
      items.push(...children);
    }

    // Never destroy other people's files along with a folder
    const others = items.filter((f) => f.ownerId.toString() !== req.user.id);
    if (others.length > 0) {
      return res.status(403).json({
        message: `This folder contains items hosted by other people (for example "${others[0].name}"). They need to delete those first.`,
      });
    }

    const ids = items.map((f) => f._id);
    const rooms = ids.map((id) => `${projectId}:${id}`);
    closeRooms(rooms); // disconnect anyone editing these files
    await File.deleteMany({ _id: { $in: ids }, projectId });
    await deleteDocuments(rooms); // remove their saved text
    await AccessGrant.deleteMany({ projectId, fileId: { $in: ids } });
    await AccessRequest.deleteMany({ projectId, fileId: { $in: ids } });

    await logActivity({
      projectId,
      actor: req.user,
      action: "file_deleted",
      fileId: root._id,
      fileName: root.name,
      note: ids.length > 1 ? `with ${ids.length - 1} item(s) inside` : "",
    });

    broadcastTreeChanged(projectId);
    res.json({ deleted: ids.length });
  } catch (err) {
    console.error("DELETE file failed:", err);
    res.status(500).json({ message: err.message });
  }
});

export default router;