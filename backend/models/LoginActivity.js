const mongoose = require('mongoose');

const loginActivitySchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.Mixed,
      index: true,
      default: null,
    },
    userName: {
      type: String,
      default: '',
    },
    phone: {
      type: String,
      index: true,
      default: '',
    },
    role: {
      type: String,
      enum: ['farmer', 'expert', 'admin', 'unknown'],
      default: 'unknown',
    },
    eventType: {
      type: String,
      enum: [
        'register',
        'login_success',
        'login_failed',
        'admin_login_success',
        'admin_login_failed',
        'logout',
        'refresh',
        'password_reset',
        'rate_limited',
      ],
      required: true,
      index: true,
    },
    sessionStatus: {
      type: String,
      enum: ['active', 'ended', 'failed', 'blocked', 'refreshed'],
      default: 'active',
    },
    failureReason: {
      type: String,
      default: '',
    },
    deviceInfo: {
      browser: { type: String, default: 'Unknown' },
      os: { type: String, default: 'Unknown' },
      deviceType: { type: String, default: 'desktop' },
      userAgentSummary: { type: String, default: '' },
    },
    // Minimal network tag for abuse correlation only; never presented as verified home address
    networkTag: {
      type: String,
      default: '',
    },
    locationNotice: {
      type: String,
      default: 'Not collected (privacy-by-default; device metadata only)',
    },
    timestamp: {
      type: Date,
      default: Date.now,
      index: true,
    },
  },
  { timestamps: false }
);

module.exports = mongoose.model('LoginActivity', loginActivitySchema);
