const LoginActivity = require('../models/LoginActivity');
const AdminAuditLog = require('../models/AdminAuditLog');
const persistentStore = require('./persistentStore');
const { isDbConnected } = require('./statelessStore');
const { parseDeviceInfo, getMinimalNetworkTag, normalizePhone } = require('./authSecurity');

/**
 * Record login, registration, refresh, logout, or rate-limit events across MongoDB and PersistentStore.
 */
async function logLoginEvent(req, { userId = null, userName = '', phone = '', role = 'unknown', eventType, sessionStatus = 'active', failureReason = '' }) {
  const deviceInfo = parseDeviceInfo(req);
  const networkTag = getMinimalNetworkTag(req);
  const parsedPhone = normalizePhone(phone);
  const cleanPhone = parsedPhone.isValid ? parsedPhone.cleanPhone : String(phone || '');

  const payload = {
    userId: userId ? String(userId) : null,
    userName: userName || '',
    phone: cleanPhone,
    role: role || 'unknown',
    eventType,
    sessionStatus,
    failureReason: failureReason || '',
    deviceInfo,
    networkTag,
    timestamp: new Date().toISOString(),
  };

  try {
    persistentStore.recordLoginActivity(payload);
  } catch (err) {
    console.error('[SecurityLogger] PersistentStore login activity write failed:', err.message);
  }

  if (isDbConnected()) {
    try {
      await LoginActivity.create({ ...payload, timestamp: new Date(payload.timestamp) });
    } catch (err) {
      console.error('[SecurityLogger] MongoDB LoginActivity write failed:', err.message);
    }
  }
}

/**
 * Record an admin action or dashboard access event cleanly for auditing.
 */
async function logAdminAudit(req, { action, targetUserId = null, details = {} }) {
  const deviceInfo = parseDeviceInfo(req);
  const adminUser = req.user || {};
  const payload = {
    adminId: (adminUser._id || adminUser.id || 'unknown').toString(),
    adminName: adminUser.name || 'Admin',
    action,
    targetUserId: targetUserId ? String(targetUserId) : null,
    details,
    deviceInfo: {
      browser: deviceInfo.browser,
      os: deviceInfo.os,
      deviceType: deviceInfo.deviceType,
    },
    timestamp: new Date().toISOString(),
  };

  try {
    persistentStore.recordAdminAuditLog(payload);
  } catch (err) {
    console.error('[SecurityLogger] PersistentStore audit write failed:', err.message);
  }

  if (isDbConnected()) {
    try {
      await AdminAuditLog.create({ ...payload, timestamp: new Date(payload.timestamp) });
    } catch (err) {
      console.error('[SecurityLogger] MongoDB AdminAuditLog write failed:', err.message);
    }
  }
}

module.exports = { logLoginEvent, logAdminAudit };
