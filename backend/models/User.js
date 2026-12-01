const mongoose = require('mongoose');
const { normalizePhone } = require('../utils/authSecurity');

const userSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true,
  },
  phone: {
    type: String,
    required: true,
    unique: true,
    trim: true,
  },
  cleanPhone: {
    type: String,
    unique: true,
    sparse: true,
    trim: true,
    index: true,
  },
  e164Phone: {
    type: String,
    trim: true,
    index: true,
  },
  email: {
    type: String,
    trim: true,
    lowercase: true,
    default: '',
  },
  password: {
    type: String,
    required: true,
  },
  role: {
    type: String,
    enum: ['farmer', 'expert', 'admin'],
    default: 'farmer',
  },
  avatar: {
    type: String,
    default: '',
  },
  languagePreference: {
    type: String,
    enum: ['en', 'hi'],
    default: 'en',
  },
  isOnboarded: {
    type: Boolean,
    default: false,
  },
  isDemo: {
    type: Boolean,
    default: false,
  },
  accountStatus: {
    type: String,
    enum: ['active', 'suspended', 'inactive'],
    default: 'active',
  },
  failedLoginAttempts: {
    type: Number,
    default: 0,
  },
  lockUntil: {
    type: Date,
    default: null,
  },
  lastLoginAt: {
    type: Date,
    default: Date.now,
  },
  refreshTokens: [
    {
      token: { type: String, required: true },
      expiresAt: { type: Date, required: true },
      rememberMe: { type: Boolean, default: true },
      createdAt: { type: Date, default: Date.now }
    }
  ],
  createdAt: {
    type: Date,
    default: Date.now,
  },
  updatedAt: {
    type: Date,
    default: Date.now,
  },
});

userSchema.pre('save', function syncNormalizedPhone(next) {
  const { cleanPhone, e164Phone } = normalizePhone(this.cleanPhone || this.phone);
  if (cleanPhone) {
    this.cleanPhone = cleanPhone;
    this.e164Phone = e164Phone;
  }
  this.updatedAt = new Date();
  next();
});

userSchema.set('toJSON', {
  transform: (_doc, ret) => {
    delete ret.password;
    delete ret.refreshTokens;
    return ret;
  },
});

module.exports = mongoose.model('User', userSchema);
