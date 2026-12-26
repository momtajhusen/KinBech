const crypto = require('crypto');
const AccountLinkCode = require('../models/AccountLinkCode');
const User = require('../models/User');
const { publicUser } = require('../utils/token');
const { startSession } = require('../utils/sessions');
const { fieldAgentPublic } = require('../utils/fieldAgents');
const { SUSPENDED_MESSAGE } = require('../middleware/auth');

const CODE_TTL_MS = 3 * 60 * 1000;
const CODE_RE = /^[A-Za-z0-9_-]{20,64}$/;

function hashCode(code) {
  return crypto.createHash('sha256').update(String(code)).digest('hex');
}

function readCode(raw) {
  const text = String(raw || '').trim();
  const fromUri = text.match(/(?:kinbech:\/\/account-link\/|account-link\/)([A-Za-z0-9_-]{20,64})/i);
  const code = fromUri ? fromUri[1] : text;
  return CODE_RE.test(code) ? code : '';
}

async function createAccountLinkQr(req, res, next) {
  try {
    if (req.user.role !== 'user') {
      return res.status(403).json({ message: 'Only a KinBech account can show this QR.' });
    }
    if (req.user.status === 'suspended') {
      return res.status(403).json({ message: SUSPENDED_MESSAGE, code: 'ACCOUNT_SUSPENDED' });
    }
    const code = crypto.randomBytes(24).toString('base64url');
    const expiresAt = new Date(Date.now() + CODE_TTL_MS);
    await AccountLinkCode.updateMany(
      { user: req.user._id, usedAt: null },
      { $set: { usedAt: new Date() } }
    );
    await AccountLinkCode.create({
      user: req.user._id,
      codeHash: hashCode(code),
      expiresAt,
    });
    res.json({
      code,
      qr: `kinbech://account-link/${code}`,
      expiresAt,
    });
  } catch (error) {
    next(error);
  }
}

async function claimAccountLink(req, res, next) {
  try {
    if (req.user.role !== 'user') {
      return res.status(403).json({ message: 'Sign in with a KinBech account before adding another.' });
    }
    const code = readCode(req.body?.code || req.body?.qr);
    if (!code) return res.status(400).json({ message: 'This QR is not a KinBech account code.' });

    const ticket = await AccountLinkCode.findOneAndUpdate(
      { codeHash: hashCode(code), usedAt: null, expiresAt: { $gt: new Date() } },
      { $set: { usedAt: new Date(), claimedBy: req.user._id } },
      { new: true }
    );
    if (!ticket) return res.status(400).json({ message: 'This QR has expired. Ask them to show a new one.' });
    if (String(ticket.user) === String(req.user._id)) {
      return res.status(400).json({ message: 'This is your own account.' });
    }

    const owner = await User.findById(ticket.user);
    if (!owner || owner.role !== 'user') {
      return res.status(404).json({ message: 'That account is no longer available.' });
    }
    if (owner.status === 'suspended') {
      return res.status(403).json({ message: SUSPENDED_MESSAGE, code: 'ACCOUNT_SUSPENDED' });
    }

    owner.lastActiveAt = new Date();
    await owner.save();
    const { token, refreshToken } = await startSession(req, owner, 'app');
    res.json({
      token,
      ...(refreshToken ? { refreshToken } : {}),
      user: { ...publicUser(owner, { includePrivate: true }), ...(await fieldAgentPublic(owner)) },
    });
  } catch (error) {
    next(error);
  }
}

module.exports = { createAccountLinkQr, claimAccountLink, readCode };
