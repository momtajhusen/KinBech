const mongoose = require('mongoose');
const Chat = require('../models/Chat');
const { emitToUsers, getIo } = require('./realtime');

function notifyChat(chatId, event, { except, payload = {} } = {}) {
  if (!getIo() || !mongoose.isValidObjectId(chatId)) return;
  Chat.findById(chatId)
    .select('participants')
    .lean()
    .then((chat) => {
      if (!chat) return;
      const users = (chat.participants || []).filter((id) => !except || String(id) !== String(except));
      emitToUsers(users, event, { chatId: String(chatId), ...payload });
    })
    .catch(() => {});
}

/** After a successful chat write, wake the participants' apps. */
function chatWriteEvents(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD') return next();
  const match = /^\/([a-f0-9]{24})(\/.*)?$/i.exec(req.path);
  if (!match) return next();
  const [, chatId, rest = ''] = match;
  if (rest === '/typing' || rest === '/call/failure') return next();
  const isCall = rest.startsWith('/call');
  res.on('finish', () => {
    if (res.statusCode >= 400) return;
    notifyChat(chatId, isCall ? 'call:update' : 'chat:update');
  });
  return next();
}

module.exports = { notifyChat, chatWriteEvents };
