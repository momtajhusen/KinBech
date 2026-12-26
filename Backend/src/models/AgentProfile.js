const mongoose = require('mongoose');

/** A marketplace user Super Admin marked as a field agent. The user stays a normal account. */
const agentProfileSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
    active: { type: Boolean, default: true, index: true },
    area: { type: String, trim: true, default: '' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    trainingPassed: { type: Boolean },
    trainingScore: { type: Number, default: 0 },
    trainingAttempts: { type: Number, default: 0 },
    trainingCompletedAt: { type: Date, default: null },
    bonusPoints: { type: Number, default: 0 },
    monthKey: { type: String, default: '' },
    monthPoints: { type: Number, default: 0 },
    monthBadge: { type: String, default: '' },
    currentStreak: { type: Number, default: 0 },
    longestStreak: { type: Number, default: 0 },
    lastStreakDay: { type: String, default: '' },
    streakIncentive: { type: Boolean, default: false },
  },
  { timestamps: true, collection: 'agent_profiles' }
);

module.exports = mongoose.model('AgentProfile', agentProfileSchema);
