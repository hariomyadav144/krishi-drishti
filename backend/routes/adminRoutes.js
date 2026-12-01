const express = require('express');
const router = express.Router();
const {
  getAdminStats,
  getUsers,
  updateUserStatus,
  getLoginActivity,
  getAuditLogs,
  triggerSeed,
} = require('../controllers/adminController');
const { protect, authorize } = require('../middleware/auth');

router.use(protect);
router.use(authorize('admin'));

router.get('/stats', getAdminStats);
router.get('/users', getUsers);
router.patch('/users/:id/status', updateUserStatus);
router.get('/login-activity', getLoginActivity);
router.get('/audit-logs', getAuditLogs);
router.post('/seed', triggerSeed);

module.exports = router;
