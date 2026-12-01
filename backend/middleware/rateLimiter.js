const { getClientIp, normalizePhone } = require('../utils/authSecurity');

/**
 * Lightweight zero-dependency sliding-window rate limiter for Express auth routes.
 * Supports key by IP and optional normalized phone number to prevent brute-force and OTP abuse.
 */
function createRateLimiter({
  windowMs = 15 * 60 * 1000,
  maxRequests = 15,
  keyPrefix = 'auth',
  includePhone = false,
  message = 'Too many attempts. Please try again later.',
  onLimit = null,
} = {}) {
  const hits = new Map();

  // Periodic cleanup to keep memory bounded
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [k, entry] of hits.entries()) {
      if (now > entry.resetAt) hits.delete(k);
    }
  }, Math.max(windowMs, 60 * 1000));
  if (cleanupTimer.unref) cleanupTimer.unref();

  return function rateLimitMiddleware(req, res, next) {
    const now = Date.now();
    const ip = getClientIp(req);
    let key = `${keyPrefix}:${ip}`;

    if (includePhone && req.body?.phone) {
      const { cleanPhone } = normalizePhone(req.body.phone);
      if (cleanPhone) key += `:${cleanPhone}`;
    }

    const current = hits.get(key);
    if (!current || now > current.resetAt) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      res.setHeader('X-RateLimit-Limit', String(maxRequests));
      res.setHeader('X-RateLimit-Remaining', String(Math.max(0, maxRequests - 1)));
      return next();
    }

    current.count += 1;
    const remaining = Math.max(0, maxRequests - current.count);
    res.setHeader('X-RateLimit-Limit', String(maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(remaining));

    if (current.count > maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      if (typeof onLimit === 'function') {
        try {
          onLimit(req, retryAfterSec);
        } catch (_) {}
      }
      return res.status(429).json({
        success: false,
        code: 'RATE_LIMITED',
        retryAfterSeconds: retryAfterSec,
        message: `${message} Wait ${retryAfterSec}s before trying again.`,
      });
    }

    return next();
  };
}

module.exports = { createRateLimiter };
