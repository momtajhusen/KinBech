const PDFDocument = require('pdfkit');
const XLSX = require('xlsx');
const Listing = require('../models/Listing');
const Chat = require('../models/Chat');
const Message = require('../models/Message');
const ShopAnalyticsDaily = require('../models/ShopAnalyticsDaily');
const ShopListingDaily = require('../models/ShopListingDaily');

function monthKey(year, month) {
  return `${year}-${String(month).padStart(2, '0')}`;
}

function parseReportMonth(value, now = new Date()) {
  const currentYear = now.getUTCFullYear();
  const currentMonth = now.getUTCMonth() + 1;
  const match = String(value || '').match(/^(\d{4})-(\d{2})$/);
  let year = currentYear;
  let month = currentMonth;
  if (match) {
    year = Number(match[1]);
    month = Number(match[2]);
  }
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    const err = new Error('Pick a month as YYYY-MM');
    err.status = 400;
    throw err;
  }
  if (year > currentYear || (year === currentYear && month > currentMonth) || year < 2020) {
    const err = new Error('Pick a month up to the current month');
    err.status = 400;
    throw err;
  }
  return {
    key: monthKey(year, month),
    year,
    month,
    start: new Date(Date.UTC(year, month - 1, 1)),
    end: new Date(Date.UTC(year, month, 1)),
  };
}

function soldWhen(listing) {
  return listing.soldAt || listing.updatedAt || null;
}

async function buildShopSalesReport(shop, monthValue) {
  const range = parseReportMonth(monthValue);
  const shopId = shop._id;

  const [daily, listingViews, listings] = await Promise.all([
    ShopAnalyticsDaily.find({ shop: shopId, date: { $gte: range.start, $lt: range.end } }).lean(),
    ShopListingDaily.find({ shop: shopId, date: { $gte: range.start, $lt: range.end } }).lean(),
    Listing.find({ shopId, sellerType: 'shop' })
      .select('title price currency status views soldAt updatedAt createdAt')
      .lean(),
  ]);

  const listingIds = listings.map((row) => row._id);
  const callsByListing = {};
  if (listingIds.length) {
    const chats = await Chat.find({ listing: { $in: listingIds } }).select('_id listing').lean();
    const listingByChat = new Map(chats.map((chat) => [String(chat._id), String(chat.listing)]));
    if (chats.length) {
      const calls = await Message.find({
        chat: { $in: chats.map((chat) => chat._id) },
        kind: 'call',
        createdAt: { $gte: range.start, $lt: range.end },
      })
        .select('chat')
        .lean();
      calls.forEach((message) => {
        const listingId = listingByChat.get(String(message.chat));
        if (!listingId) return;
        callsByListing[listingId] = (callsByListing[listingId] || 0) + 1;
      });
    }
  }

  const viewsByListing = {};
  listingViews.forEach((row) => {
    const id = String(row.listing);
    viewsByListing[id] = (viewsByListing[id] || 0) + (Number(row.views) || 0);
  });

  const totals = daily.reduce(
    (acc, row) => ({
      views: acc.views + (Number(row.listingViews) || 0),
      calls: acc.calls + (Number(row.calls) || 0),
      salesCount: acc.salesCount + (Number(row.salesCount) || 0),
      salesRevenue: acc.salesRevenue + (Number(row.salesRevenue) || 0),
    }),
    { views: 0, calls: 0, salesCount: 0, salesRevenue: 0 },
  );

  const soldRows = listings.filter((listing) => {
    if (listing.status !== 'sold') return false;
    const when = soldWhen(listing);
    if (!when) return false;
    const time = new Date(when).getTime();
    return time >= range.start.getTime() && time < range.end.getTime();
  });
  const soldCount = soldRows.length;
  const soldAmount = soldRows.reduce((sum, listing) => sum + (Number(listing.price) || 0), 0);
  if (soldCount > totals.salesCount) {
    totals.salesCount = soldCount;
    totals.salesRevenue = soldAmount;
  }

  const callTotal = Object.values(callsByListing).reduce((sum, count) => sum + count, 0);
  if (callTotal > totals.calls) totals.calls = callTotal;

  const soldById = new Map(soldRows.map((listing) => [String(listing._id), listing]));
  const items = listings
    .map((listing) => {
      const id = String(listing._id);
      const sold = soldById.get(id);
      return {
        id: listing._id,
        title: listing.title,
        price: Number(listing.price) || 0,
        currency: listing.currency || 'NPR',
        status: listing.status,
        views: viewsByListing[id] || 0,
        calls: callsByListing[id] || 0,
        sold: Boolean(sold),
        salesAmount: sold ? Number(listing.price) || 0 : 0,
      };
    })
    .filter((row) => row.views > 0 || row.calls > 0 || row.sold)
    .sort((a, b) => b.views - a.views || b.calls - a.calls || b.salesAmount - a.salesAmount);

  return {
    shop: { id: shop._id, name: shop.name || 'Store' },
    month: range.key,
    currency: 'NPR',
    totals: {
      salesCount: totals.salesCount,
      salesAmount: totals.salesRevenue,
      views: totals.views,
      calls: totals.calls,
    },
    items,
  };
}

function money(amount) {
  return `NPR ${Math.round(Number(amount) || 0)}`;
}

function buildSalesReportPdf(report) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 42, size: 'A4' });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.font('Helvetica-Bold').fontSize(18).text('KinBech sales report');
    doc.moveDown(0.3);
    doc.font('Helvetica').fontSize(12).fillColor('#333333').text(`${report.shop.name}  ·  ${report.month}`);
    doc.moveDown(0.8);
    doc.fillColor('#111111').font('Helvetica-Bold').fontSize(12).text('Month totals');
    doc.moveDown(0.3);
    doc.font('Helvetica').fontSize(11);
    doc.text(`Sold items: ${report.totals.salesCount}`);
    doc.text(`Sales amount: ${money(report.totals.salesAmount)}`);
    doc.text(`Views: ${report.totals.views}`);
    doc.text(`Calls: ${report.totals.calls}`);
    doc.moveDown(0.8);
    doc.font('Helvetica-Bold').fontSize(12).text('Items');
    doc.moveDown(0.3);
    doc.font('Helvetica').fontSize(10);
    if (!report.items.length) {
      doc.text('No item views, calls, or sales in this month.');
    } else {
      report.items.forEach((item, index) => {
        const sold = item.sold ? `  ·  sold ${money(item.salesAmount)}` : '';
        doc.text(`${index + 1}. ${item.title}  ·  ${item.views} views  ·  ${item.calls} calls${sold}`);
      });
    }
    doc.end();
  });
}

function buildSalesReportXlsx(report) {
  const summary = [
    ['Store', report.shop.name],
    ['Month', report.month],
    ['Sold items', report.totals.salesCount],
    ['Sales amount (NPR)', report.totals.salesAmount],
    ['Views', report.totals.views],
    ['Calls', report.totals.calls],
  ];
  const rows = [
    ['Item', 'Views', 'Calls', 'Sold', 'Sales amount (NPR)', 'Price (NPR)', 'Status'],
    ...report.items.map((item) => [
      item.title,
      item.views,
      item.calls,
      item.sold ? 'Yes' : 'No',
      item.salesAmount,
      item.price,
      item.status,
    ]),
  ];
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(summary), 'Summary');
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), 'Items');
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' });
}

module.exports = {
  parseReportMonth,
  buildShopSalesReport,
  buildSalesReportPdf,
  buildSalesReportXlsx,
};
