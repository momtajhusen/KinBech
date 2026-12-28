const Chat = require('../models/Chat');

const id = (value) => String(value?._id || value || '');

function dealAmount(chat) {
  if (chat.deal?.amount != null) return Number(chat.deal.amount) || 0;
  if (chat.offer?.status === 'accepted' && Number(chat.offer.amount) > 0) return Number(chat.offer.amount);
  return Number(chat.listing?.price) || 0;
}

/** Completed deals this user took part in, split into purchases and sales. */
async function completedDeals(userId, populate = 'listing') {
  const chats = await Chat.find({ participants: userId, 'deal.state': 'completed', listing: { $ne: null } })
    .select('listing buyer participants deal offer lastMessageAt')
    .populate(populate)
    .sort({ 'deal.completedAt': -1 })
    .lean();
  const me = id(userId);
  const purchases = [];
  const sales = [];
  for (const chat of chats) {
    const listing = chat.listing;
    if (!listing) continue;
    const row = { chatId: id(chat), listing, amount: dealAmount(chat), at: chat.deal?.completedAt || chat.lastMessageAt };
    if (id(listing.seller) === me) sales.push(row);
    else if (!chat.buyer || id(chat.buyer) === me) purchases.push(row);
  }
  return { purchases, sales };
}

module.exports = { completedDeals, dealAmount };
