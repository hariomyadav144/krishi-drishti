const User = require('../models/User');
const Farm = require('../models/Farm');
const Field = require('../models/Field');
const Crop = require('../models/Crop');
const CropAnalysis = require('../models/CropAnalysis');
const Recommendation = require('../models/Recommendation');
const Alert = require('../models/Alert');
const Feedback = require('../models/Feedback');
const LoginActivity = require('../models/LoginActivity');
const AdminAuditLog = require('../models/AdminAuditLog');
const persistentStore = require('../utils/persistentStore');
const { sanitizeUser } = require('../utils/authSecurity');
const { logAdminAudit } = require('../utils/securityLogger');
const { seedDatabase } = require('../utils/seedData');
const { isDbConnected } = require('../utils/statelessStore');

// @desc Get Admin Dashboard statistics and overview (real database metrics only)
// @route GET /api/admin/stats
const getAdminStats = async (req, res) => {
  try {
    await logAdminAudit(req, { action: 'view_admin_stats' });

    if (!isDbConnected()) {
      const counts = persistentStore.getStoreStats();
      const recentUsers = persistentStore
        .getAllUsers({ includeFieldsCount: true })
        .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
        .slice(0, 8);
      const recentActivity = persistentStore.getLoginActivities(10);

      return res.json({
        success: true,
        source: 'persistent_store',
        data: {
          counts,
          recentUsers,
          recentActivity,
        },
      });
    }

    const [
      totalUsers,
      totalFarmers,
      totalExperts,
      totalAdmins,
      totalFarms,
      totalFields,
      totalCrops,
      totalAnalyses,
      totalRecommendations,
      activeAlerts,
      totalFeedbacks,
      recentUsersDocs,
      recentAnalyses,
      recentActivity,
    ] = await Promise.all([
      User.countDocuments(),
      User.countDocuments({ role: 'farmer' }),
      User.countDocuments({ role: 'expert' }),
      User.countDocuments({ role: 'admin' }),
      Farm.countDocuments(),
      Field.countDocuments(),
      Crop.countDocuments(),
      CropAnalysis.countDocuments(),
      Recommendation.countDocuments(),
      Alert.countDocuments({ isRead: false }),
      Feedback.countDocuments(),
      User.find().sort({ createdAt: -1 }).limit(8).select('-password -refreshTokens'),
      CropAnalysis.find().sort({ createdAt: -1 }).limit(6).populate('farmerId', 'name phone'),
      LoginActivity.find().sort({ timestamp: -1 }).limit(10),
    ]);

    return res.json({
      success: true,
      source: 'mongodb',
      data: {
        counts: {
          totalUsers,
          totalFarmers,
          totalExperts,
          totalAdmins,
          totalFarms,
          totalFields,
          totalCrops,
          totalAnalyses,
          totalRecommendations,
          activeAlerts,
          totalFeedbacks,
        },
        recentUsers: recentUsersDocs.map(u => sanitizeUser(u)),
        recentAnalyses,
        recentActivity,
      },
    });
  } catch (error) {
    console.error('[AdminController] getAdminStats error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load admin statistics.' });
  }
};

// @desc Get all registered users cleanly without leaking credentials/tokens
// @route GET /api/admin/users
const getUsers = async (req, res) => {
  try {
    const { role, search } = req.query;
    await logAdminAudit(req, { action: 'view_users', details: { role: role || 'all' } });

    if (!isDbConnected()) {
      let users = persistentStore.getAllUsers({ includeFieldsCount: true });
      if (role && role !== 'all') {
        users = users.filter(u => u.role === role);
      }
      if (search && String(search).trim()) {
        const q = String(search).trim().toLowerCase();
        users = users.filter(u =>
          (u.name || '').toLowerCase().includes(q) ||
          (u.phone || '').includes(q) ||
          (u.id || '').toLowerCase().includes(q)
        );
      }
      users.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
      return res.json({ success: true, count: users.length, data: users });
    }

    const query = {};
    if (role && role !== 'all') {
      query.role = role;
    }
    if (search && String(search).trim()) {
      const escaped = String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      query.$or = [{ name: regex }, { phone: regex }, { cleanPhone: regex }];
    }

    const usersDocs = await User.find(query).sort({ createdAt: -1 }).select('-password -refreshTokens');
    const safeUsers = await Promise.all(
      usersDocs.map(async (u) => {
        const fieldsCount = await Field.countDocuments({ farmerId: u._id }).catch(() => 0);
        return sanitizeUser(u, { fieldsCount });
      })
    );

    return res.json({ success: true, count: safeUsers.length, data: safeUsers });
  } catch (error) {
    console.error('[AdminController] getUsers error:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

// @desc Update farmer/user account status (active / suspended / inactive)
// @route PATCH /api/admin/users/:id/status
const updateUserStatus = async (req, res) => {
  try {
    const targetId = req.params.id;
    const { accountStatus } = req.body || {};
    const allowedStatuses = ['active', 'suspended', 'inactive'];

    if (!allowedStatuses.includes(accountStatus)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid accountStatus. Must be active, suspended, or inactive.',
      });
    }

    const requesterId = (req.user._id || req.user.id || '').toString();
    if (targetId === requesterId && accountStatus !== 'active') {
      return res.status(400).json({
        success: false,
        message: 'Administrators cannot suspend or deactivate their own active account.',
      });
    }

    let updatedUser = persistentStore.updateUser(targetId, { accountStatus });
    if (accountStatus !== 'active') {
      persistentStore.revokeAllUserRefreshTokens(targetId);
    }

    if (isDbConnected()) {
      try {
        const updateDoc = { accountStatus, updatedAt: new Date() };
        if (accountStatus !== 'active') updateDoc.refreshTokens = [];
        const dbUser = await User.findByIdAndUpdate(targetId, updateDoc, { new: true }).select('-password -refreshTokens');
        if (dbUser) updatedUser = dbUser;
      } catch (dbErr) {
        if (dbErr.name !== 'CastError') throw dbErr;
      }
    }

    if (!updatedUser) {
      return res.status(404).json({ success: false, message: 'User account not found.' });
    }

    await logAdminAudit(req, {
      action: 'update_user_status',
      targetUserId: targetId,
      details: { accountStatus },
    });

    return res.json({
      success: true,
      message: `Account status updated to '${accountStatus}'.`,
      data: sanitizeUser(updatedUser),
    });
  } catch (error) {
    console.error('[AdminController] updateUserStatus error:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

// @desc Get login activity & failed attempt logs (privacy-preserving; no GPS/home address)
// @route GET /api/admin/login-activity
const getLoginActivity = async (req, res) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 100, 1), 300);
    const { eventType } = req.query;

    await logAdminAudit(req, { action: 'view_login_activity', details: { eventType: eventType || 'all' } });

    let events = [];
    if (isDbConnected()) {
      const query = eventType && eventType !== 'all' ? { eventType } : {};
      events = await LoginActivity.find(query).sort({ timestamp: -1 }).limit(limit).lean();
    } else {
      events = persistentStore.getLoginActivities(limit);
      if (eventType && eventType !== 'all') {
        events = events.filter(e => e.eventType === eventType);
      }
    }

    return res.json({
      success: true,
      count: events.length,
      privacyNotice: 'Location Privacy Active: GPS coordinates and home addresses are never collected during login. IP-derived tags are strictly masked hashes for rate-limiting and never treated as verified addresses.',
      data: events,
    });
  } catch (error) {
    console.error('[AdminController] getLoginActivity error:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

// @desc Get admin access and action audit logs
// @route GET /api/admin/audit-logs
const getAuditLogs = async (req, res) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 100, 1), 300);
    let logs = [];
    if (isDbConnected()) {
      logs = await AdminAuditLog.find().sort({ timestamp: -1 }).limit(limit).lean();
    } else {
      logs = persistentStore.getAdminAuditLogs(limit);
    }
    return res.json({ success: true, count: logs.length, data: logs });
  } catch (error) {
    console.error('[AdminController] getAuditLogs error:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

// @desc Trigger database seed / reset (disabled in production; requires explicit confirm flag)
// @route POST /api/admin/seed
const triggerSeed = async (req, res) => {
  try {
    if (process.env.NODE_ENV === 'production') {
      return res.status(403).json({
        success: false,
        message: 'Destructive database seed is disabled in production to protect live farmer records.',
      });
    }
    if (req.body?.confirmWipe !== 'WIPE_AND_SEED') {
      return res.status(400).json({
        success: false,
        message: 'Explicit confirmation required: pass { confirmWipe: "WIPE_AND_SEED" } in non-production.',
      });
    }
    await seedDatabase();
    await logAdminAudit(req, { action: 'seed_database' });
    return res.json({ success: true, message: 'Database populated with sample agricultural records successfully!' });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  getAdminStats,
  getUsers,
  updateUserStatus,
  getLoginActivity,
  getAuditLogs,
  triggerSeed,
};
