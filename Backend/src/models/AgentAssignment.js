const mongoose = require('mongoose');

/** Optional category and area brief for one agent. Missing assignment means the agent may visit any shop. */
const agentAssignmentSchema = new mongoose.Schema(
  {
    agent: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    categories: { type: [String], default: [] },
    areas: { type: [String], default: [] },
    targetShops: { type: Number, default: null, min: 0 },
    startDate: { type: Date, default: Date.now },
    endDate: { type: Date, default: null },
    note: { type: String, trim: true, default: '', maxlength: 400 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    active: { type: Boolean, default: true, index: true },
  },
  { timestamps: true, collection: 'agent_assignments' }
);

agentAssignmentSchema.index({ agent: 1, active: 1 });

module.exports = mongoose.model('AgentAssignment', agentAssignmentSchema);
