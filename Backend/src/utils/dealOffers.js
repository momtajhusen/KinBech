const Chat = require('../models/Chat');
const Listing = require('../models/Listing');
const Message = require('../models/Message');
const { rs } = require('./interestAlerts');

const MAX_AMOUNT = 1e9;
const ACTIONS = new Set(['offer', 'counter', 'accept', 'reject']);
const id = (value) => String(value?._id || value || '');

const COPY = {
  offer: (price) => `Offered ${price}`,
  counter: (price) => `Countered at ${price}`,
  accept: (price) => `Accepted the deal at ${price}`,
  reject: (price) => `Declined the offer of ${price}`,
};

/** Deal room state for one viewer; null when the chat has no listing. */
function presentOffer(chat, listing, userId) {
  if (!chat?.listing || !listing) return null;
  const role = id(listing.seller) === id(userId) ? 'seller' : 'buyer';
  const offer = chat.offer || {};
  const status = offer.status || 'none';
  const open = status === 'open';
  return {
    chatId: id(chat),
    role,
    status,
    amount: offer.amount ?? null,
    by: offer.by || '',
    agreedAt: offer.agreedAt || null,
    listingStatus: listing.status || 'active',
    canOffer: listing.status === 'active' && status !== 'accepted' && (role === 'buyer' || open),
    canRespond: open && offer.by !== role,
  };
}

function bad(message, code) {
  return { status: 400, body: { message, code } };
}

/**
 * One deal room step. Buyer offers; whoever did not make the open offer can accept,
 * counter or reject it. Returns the created message so the caller can notify the peer.
 */
async function applyOffer(chat, user, action, rawAmount) {
  if (!ACTIONS.has(action)) return bad('Unknown offer action', 'BAD_OFFER_ACTION');
  if (!chat.listing) return bad('This chat is not about an item', 'NO_LISTING');
  const listing = await Listing.findById(chat.listing).select('seller status price title');
  if (!listing) return { status: 404, body: { message: 'Listing not found' } };

  const role = id(listing.seller) === id(user._id) ? 'seller' : 'buyer';
  const offer = chat.offer || {};
  const status = offer.status || 'none';
  const open = status === 'open';
  if (status === 'accepted') return bad('This deal is already agreed', 'DEAL_AGREED');

  let amount = Number(offer.amount) || 0;
  let step = action;
  let next;
  if (action === 'offer' || action === 'counter') {
    if (listing.status !== 'active') return bad('This item is no longer available', 'LISTING_UNAVAILABLE');
    amount = Math.round(Number(rawAmount));
    if (!Number.isFinite(amount) || amount < 1 || amount > MAX_AMOUNT) {
      return bad('Enter a valid price', 'BAD_OFFER_AMOUNT');
    }
    if (role === 'seller' && !open) return bad('Wait for the buyer to make an offer', 'NO_OPEN_OFFER');
    step = open && offer.by !== role ? 'counter' : 'offer';
    next = { status: 'open', amount, by: role, agreedAt: null };
  } else {
    if (!open || offer.by === role) return bad('There is no offer to answer', 'NO_OPEN_OFFER');
    if (action === 'accept' && listing.status !== 'active') {
      return bad('This item is no longer available', 'LISTING_UNAVAILABLE');
    }
    next = action === 'accept'
      ? { status: 'accepted', amount, by: offer.by, agreedAt: new Date() }
      : { status: 'rejected', amount, by: offer.by, agreedAt: null };
  }

  const round = Number(offer.round) || 0;
  const now = new Date();
  const text = COPY[step](rs(amount));
  const set = {
    'offer.status': next.status,
    'offer.amount': next.amount,
    'offer.by': next.by,
    'offer.agreedAt': next.agreedAt,
    'offer.updatedAt': now,
    'offer.round': round + 1,
    lastMessage: text,
    lastMessageAt: now,
    lastMessageSender: user._id,
    lastMessageKind: 'offer',
  };
  if (!chat.buyer && role === 'buyer') set.buyer = user._id;
  const updated = await Chat.findOneAndUpdate(
    { _id: chat._id, $or: [{ 'offer.round': round }, ...(round ? [] : [{ 'offer.round': { $exists: false } }])] },
    { $set: set },
    { new: true }
  );
  if (!updated) return { status: 409, body: { message: 'The offer just changed. Check the latest price.', code: 'OFFER_CHANGED' } };

  const message = await Message.create({
    chat: chat._id,
    sender: user._id,
    text,
    kind: 'offer',
    offer: { action: step, amount, by: role },
  });
  return {
    status: 200,
    message,
    listing,
    body: { offer: presentOffer(updated, listing, user._id) },
  };
}

module.exports = { applyOffer, presentOffer };
