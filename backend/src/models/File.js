// backend/src/models/File.js
import mongoose from "mongoose";

const fileSchema = new mongoose.Schema({
  projectId: { type: String, required: true, index: true },   // was ObjectId
  parentId:  { type: mongoose.Schema.Types.ObjectId, default: null },
  name:      { type: String, required: true, trim: true },
  type:      { type: String, enum: ["file", "folder"], required: true },
  ownerId:   { type: mongoose.Schema.Types.ObjectId, required: true },
}, { timestamps: true });

// Database-level guard: no two items with the same name in the same folder
fileSchema.index({ projectId: 1, parentId: 1, name: 1 }, { unique: true });

export default mongoose.model("File", fileSchema);