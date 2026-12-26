const mongoose = require('mongoose');

/** A marketplace user Super Admin marked as a field agent. The user stays a normal account. */
const agentProfileSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
    active: { type: Boolean, default: true, index: true },
    area: { type: String, trim: true, default: '' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, collection: 'agent_profiles' }
);

module.exports = mongoose.model('AgentProfile', agentProfileSchema);
