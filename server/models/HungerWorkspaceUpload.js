const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  _id: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  uploadId: { type: String, required: true },
  payloadBytes: { type: Number, required: true },
  baseRevision: { type: String, default: '' },
  parts: { type: mongoose.Schema.Types.Mixed, default: {} },
  receipt: { type: mongoose.Schema.Types.Mixed, default: undefined },
  expiresAt: { type: Date, required: true, expires: 0 },
}, { versionKey: false });

module.exports = mongoose.model('HungerWorkspaceUpload', schema);
