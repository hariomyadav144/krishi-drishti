const jwt = require('jsonwebtoken');
const User = require('../models/User');
const persistentStore = require('../utils/persistentStore');
const { isDbConnected, getStatelessUserById, getStatelessUserByRole } = require('../utils/statelessStore');
const { sanitizeUser } = require('../utils/authSecurity');

const JWT_SECRET = process.env.JWT_SECRET || 'krishi_drishti_secret_key_2026_smart_farming';
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

async function resolveAuthenticatedUser(userId) {
  if (!userId) return null;

  if (isDbConnected()) {
    try {
      const dbUser = await User.findById(userId).select('-password -refreshTokens');
      if (dbUser) return dbUser;
    } catch (dbErr) {
      if (dbErr.name !== 'CastError') {
        console.warn('MongoDB query warning in auth middleware:', dbErr.message);
      }
    }
  }

  const storeUser = persistentStore.getUserById(userId) || getStatelessUserById(userId);
  return storeUser ? sanitizeUser(storeUser) : null;
}

const protect = async (req, res, next) => {
  let token;
  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
    token = req.headers.authorization.split(' ')[1];
  }

  if (!token) {
    return res.status(401).json({ success: false, code: 'NO_TOKEN', message: 'Not authorized to access this route. No token provided.' });
  }

  // Static demo tokens are disallowed in production and NEVER permitted for admin role
  if (token.startsWith('krishi_demo_jwt_token_')) {
    if (IS_PRODUCTION || token.includes('admin')) {
      return res.status(401).json({ success: false, code: 'INVALID_TOKEN', message: 'Invalid or disallowed demo token.' });
    }
    const role = token.includes('expert') ? 'expert' : 'farmer';
    req.user = sanitizeUser(getStatelessUserByRole(role));
    return next();
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const user = await resolveAuthenticatedUser(decoded.id);

    if (!user) {
      return res.status(401).json({ success: false, code: 'ACCOUNT_NOT_FOUND', message: 'User account not found or session expired.' });
    }

    if (user.accountStatus === 'suspended' || user.accountStatus === 'inactive') {
      return res.status(403).json({ success: false, code: 'ACCOUNT_SUSPENDED', message: 'Your account has been suspended or deactivated. Contact support.' });
    }

    req.user = user;
    next();
  } catch (err) {
    const isExpired = err.name === 'TokenExpiredError';
    return res.status(401).json({
      success: false,
      code: isExpired ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN',
      message: isExpired ? 'Access token has expired.' : 'Invalid or expired token.'
    });
  }
};

const authorize = (...roles) => {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        code: 'FORBIDDEN',
        message: `User role '${req.user ? req.user.role : 'guest'}' is not authorized to access this route.`
      });
    }
    next();
  };
};

const optionalProtect = async (req, res, next) => {
  let token;
  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
    token = req.headers.authorization.split(' ')[1];
  }

  if (!token) {
    return next();
  }

  if (token.startsWith('krishi_demo_jwt_token_')) {
    if (!IS_PRODUCTION && !token.includes('admin')) {
      const role = token.includes('expert') ? 'expert' : 'farmer';
      req.user = sanitizeUser(getStatelessUserByRole(role));
    }
    return next();
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const user = await resolveAuthenticatedUser(decoded.id);
    if (user && user.accountStatus !== 'suspended' && user.accountStatus !== 'inactive') {
      req.user = user;
    }
  } catch (_) {
    // Unverified guest continues with req.user unset
  }
  next();
};

module.exports = { protect, optionalProtect, authorize };

