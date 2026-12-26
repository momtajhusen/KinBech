const Shop = require('../models/Shop');
const Listing = require('../models/Listing');
const Chat = require('../models/Chat');
const Message = require('../models/Message');
const {
  parsePeriod,
  getShopAnalyticsSummary,
  getShopSalesSeries,
  buildPerformanceReport,
  getShopCustomerAndCategoryInsights,
} = require('../utils/shopAnalytics');
const {
  buildShopSalesReport,
  buildSalesReportPdf,
  buildSalesReportXlsx,
} = require('../utils/shopSalesReport');

async function getOwnedShop(userId) {
  return Shop.findOne({ owner: userId, status: 'active' });
}

async function getMyShopAnalytics(req, res, next) {
  try {
    const shop = await getOwnedShop(req.user._id);
    if (!shop) {
      return res.status(404).json({ message: 'Shop not found' });
    }

    const period = parsePeriod(req.query.period);
    const shopId = shop._id;
    const chartDays = period.chartDays;
    const metricDays = period.metricDays;
    const fetchDays = Math.max(chartDays, metricDays * 2);

    const [summaryFull, salesFull, listings, inquiryAgg] = await Promise.all([
      getShopAnalyticsSummary(shopId, fetchDays),
      getShopSalesSeries(shopId, fetchDays),
      Listing.find({ shopId, sellerType: 'shop' })
        .select('title photos price currency status views category location createdAt updatedAt soldAt')
        .sort({ views: -1, updatedAt: -1 })
        .limit(100)
        .lean(),
      Chat.aggregate([
        {
          $lookup: {
            from: 'listings',
            localField: 'listing',
            foreignField: '_id',
            as: 'listingDoc',
          },
        },
        { $unwind: '$listingDoc' },
        { $match: { 'listingDoc.shopId': shopId } },
        { $group: { _id: '$listing', count: { $sum: 1 } } },
      ]),
    ]);

    const inquiryByListing = {};
    inquiryAgg.forEach((row) => {
      inquiryByListing[String(row._id)] = row.count;
    });

    const listingIds = listings.map((l) => l._id);
    const totalInquiriesAllTime = inquiryAgg.reduce((sum, row) => sum + row.count, 0);

    const metricSince = new Date();
    metricSince.setUTCHours(0, 0, 0, 0);
    metricSince.setUTCDate(metricSince.getUTCDate() - (metricDays - 1));
    const prevSince = new Date(metricSince);
    prevSince.setUTCDate(prevSince.getUTCDate() - metricDays);
    const metricKey = metricSince.toISOString().slice(0, 10);
    const prevKey = prevSince.toISOString().slice(0, 10);

    const summaryData = { ...summaryFull, chart: summaryFull.chart.slice(-chartDays) };
    const salesSeries = { ...salesFull, chart: salesFull.chart.slice(-chartDays) };

    const sumRange = (rows, from, to, fields) => rows
      .filter((row) => row.date >= from && (!to || row.date < to))
      .reduce((acc, row) => {
        fields.forEach((field) => {
          acc[field] += Number(row[field]) || 0;
        });
        return acc;
      }, Object.fromEntries(fields.map((field) => [field, 0])));
    const prevActivity = sumRange(summaryFull.chart, prevKey, metricKey, ['profileViews', 'listingViews', 'inquiries']);
    const prevSales = sumRange(salesFull.chart, prevKey, metricKey, ['salesCount', 'salesRevenue']);

    let periodInquiries = summaryData.chart
      .filter((row) => row.date >= metricSince.toISOString().slice(0, 10))
      .reduce((sum, row) => sum + row.inquiries, 0);

    if (periodInquiries === 0 && listingIds.length) {
      periodInquiries = await Chat.countDocuments({
        listing: { $in: listingIds },
        createdAt: { $gte: metricSince },
      });
    }

    const periodSales = salesSeries.chart
      .filter((row) => row.date >= metricSince.toISOString().slice(0, 10))
      .reduce(
        (acc, row) => ({
          salesCount: acc.salesCount + row.salesCount,
          salesRevenue: acc.salesRevenue + row.salesRevenue,
        }),
        { salesCount: 0, salesRevenue: 0 },
      );

    const periodViews = summaryData.chart
      .filter((row) => row.date >= metricSince.toISOString().slice(0, 10))
      .reduce(
        (acc, row) => ({
          profileViews: acc.profileViews + row.profileViews,
          listingViews: acc.listingViews + row.listingViews,
          calls: acc.calls + (row.calls || 0),
        }),
        { profileViews: 0, listingViews: 0, calls: 0 },
      );

    const todayKey = new Date();
    todayKey.setUTCHours(0, 0, 0, 0);
    const todayRow = summaryFull.chart.find((row) => row.date === todayKey.toISOString().slice(0, 10)) || {};
    let todayCalls = Number(todayRow.calls) || 0;
    const callByListing = {};
    if (listingIds.length) {
      const callAgg = await Message.aggregate([
        { $match: { kind: 'call', createdAt: { $gte: todayKey } } },
        { $lookup: { from: 'chats', localField: 'chat', foreignField: '_id', as: 'chatDoc' } },
        { $unwind: '$chatDoc' },
        { $match: { 'chatDoc.listing': { $in: listingIds } } },
        { $group: { _id: '$chatDoc.listing', count: { $sum: 1 } } },
      ]);
      callAgg.forEach((row) => {
        callByListing[String(row._id)] = row.count;
      });
      const counted = callAgg.reduce((sum, row) => sum + row.count, 0);
      if (counted > todayCalls) todayCalls = counted;
    }
    const inquiryToday = {};
    if (listingIds.length) {
      const todayChats = await Chat.aggregate([
        { $match: { listing: { $in: listingIds }, createdAt: { $gte: todayKey } } },
        { $group: { _id: '$listing', count: { $sum: 1 } } },
      ]);
      todayChats.forEach((row) => {
        inquiryToday[String(row._id)] = row.count;
      });
    }
    const hotItem = [...listings]
      .filter((listing) => listing.status === 'active')
      .map((listing) => {
        const id = String(listing._id);
        const calls = callByListing[id] || 0;
        const inquiries = inquiryToday[id] || 0;
        return {
          id: listing._id,
          title: listing.title,
          photos: listing.photos || [],
          price: listing.price,
          views: Number(listing.views) || 0,
          calls,
          inquiries,
          score: calls * 4 + inquiries * 3 + Math.min(Number(listing.views) || 0, 50) * 0.05,
        };
      })
      .sort((a, b) => b.score - a.score || b.views - a.views)[0] || null;

    const activeListings = listings.filter((l) => l.status === 'active').length;
    const soldListings = listings.filter((l) => l.status === 'sold').length;
    const totalListingViews = listings.reduce((sum, l) => sum + (Number(l.views) || 0), 0);

    const salesToViewRate =
      periodViews.listingViews > 0
        ? Math.round((periodSales.salesCount / periodViews.listingViews) * 1000) / 10
        : 0;

    const inquiryRate =
      periodViews.listingViews > 0
        ? Math.round((periodInquiries / periodViews.listingViews) * 1000) / 10
        : 0;

    const avgOrderValue =
      periodSales.salesCount > 0
        ? Math.round(periodSales.salesRevenue / periodSales.salesCount)
        : 0;

    const { bestItems, worstItems, conversionReport } = buildPerformanceReport(
      listings,
      inquiryByListing,
    );

    const { customerInsights, categoryPerformance } = await getShopCustomerAndCategoryInsights(
      shopId,
      shop.owner || req.user._id,
      metricSince,
      listings,
      inquiryByListing,
    );

    const topProducts = bestItems.slice(0, 8);

    const trend = (current, previous) => ({
      current,
      previous,
      changePct: previous > 0 ? Math.round(((current - previous) / previous) * 1000) / 10 : null,
    });
    const listingViewsNow = periodViews.listingViews;
    const trends = {
      revenue: trend(periodSales.salesRevenue, prevSales.salesRevenue),
      units: trend(periodSales.salesCount, prevSales.salesCount),
      listingViews: trend(listingViewsNow, prevActivity.listingViews),
      profileViews: trend(periodViews.profileViews, prevActivity.profileViews),
      inquiries: trend(periodInquiries, prevActivity.inquiries),
    };

    const staleBefore = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const activeRows = listings.filter((l) => l.status === 'active');
    const inventory = {
      active: activeListings,
      sold: soldListings,
      noViews: activeRows.filter((l) => !(Number(l.views) > 0)).length,
      noInquiries: activeRows.filter((l) => !inquiryByListing[String(l._id)]).length,
      stale: activeRows.filter((l) => new Date(l.updatedAt || l.createdAt).getTime() < staleBefore).length,
      noPhotos: activeRows.filter((l) => !(l.photos || []).length).length,
      stockValue: activeRows.reduce((sum, l) => sum + (Number(l.price) || 0), 0),
    };

    const funnel = [
      { key: 'profileViews', label: 'Store visits', value: periodViews.profileViews },
      { key: 'listingViews', label: 'Item views', value: listingViewsNow },
      { key: 'inquiries', label: 'Chats', value: periodInquiries },
      { key: 'sales', label: 'Sales', value: periodSales.salesCount },
    ];

    // Merge activity + sales into one chart for the UI
    const salesByDate = new Map(salesSeries.chart.map((r) => [r.date, r]));
    const chart = summaryData.chart.map((row) => {
      const sale = salesByDate.get(row.date) || { salesCount: 0, salesRevenue: 0 };
      return {
        date: row.date,
        profileViews: row.profileViews,
        listingViews: row.listingViews,
        inquiries: row.inquiries,
        salesCount: sale.salesCount,
        salesRevenue: sale.salesRevenue,
      };
    });

    res.json({
      shop: {
        id: shop._id,
        name: shop.name,
        logo: shop.logo,
        coverImage: shop.coverImage || '',
        category: shop.category,
        isVerified: shop.isVerified,
        ratingAverage: shop.ratingAverage,
        reviewCount: shop.reviewCount,
        profileViews: shop.profileViews ?? 0,
        showroomVisits: (Number(shop.showroomVisits) || 0) + (Number(req.user?.showroomVisits) || 0),
      },
      period: period.key,
      periodDays: metricDays,
      summary: {
        profileViews: periodViews.profileViews,
        showroomVisits: (Number(shop.showroomVisits) || 0) + (Number(req.user?.showroomVisits) || 0),
        listingViews: periodViews.listingViews || totalListingViews,
        calls: periodViews.calls || 0,
        totalInquiries: periodInquiries,
        totalInquiriesAllTime,
        activeListings,
        soldListings,
        totalListingViews,
        conversionRate: inquiryRate,
        salesCount: periodSales.salesCount,
        salesRevenue: periodSales.salesRevenue,
        avgOrderValue,
        salesConversionRate: salesToViewRate,
      },
      salesSummary: {
        period: period.key,
        units: periodSales.salesCount,
        revenue: periodSales.salesRevenue,
        avgOrderValue,
        currency: 'NPR',
      },
      trends,
      inventory,
      funnel,
      chart,
      salesChart: salesSeries.chart,
      topProducts,
      bestItems,
      worstItems,
      conversionReport,
      customerInsights,
      categoryPerformance,
      today: {
        listingViews: Number(todayRow.listingViews) || 0,
        profileViews: Number(todayRow.profileViews) || 0,
        inquiries: Number(todayRow.inquiries) || Object.values(inquiryToday).reduce((sum, n) => sum + n, 0),
        calls: todayCalls,
        hotItem: hotItem
          ? {
              id: hotItem.id,
              title: hotItem.title,
              photos: hotItem.photos,
              price: hotItem.price,
              views: hotItem.views,
              calls: hotItem.calls,
              inquiries: hotItem.inquiries,
            }
          : null,
      },
    });
  } catch (error) {
    next(error);
  }
}

async function loadReport(req, res) {
  const shop = await getOwnedShop(req.user._id);
  if (!shop) {
    res.status(404).json({ message: 'Shop not found' });
    return null;
  }
  try {
    return await buildShopSalesReport(shop, req.query.month);
  } catch (error) {
    if (error.status) {
      res.status(error.status).json({ message: error.message });
      return null;
    }
    throw error;
  }
}

async function getMyShopSalesReport(req, res, next) {
  try {
    const report = await loadReport(req, res);
    if (!report) return;
    res.json(report);
  } catch (error) {
    next(error);
  }
}

async function downloadMyShopSalesReportPdf(req, res, next) {
  try {
    const report = await loadReport(req, res);
    if (!report) return;
    const buffer = await buildSalesReportPdf(report);
    const safeName = String(report.shop.name || 'store').replace(/[^\w\-]+/g, '-').slice(0, 40);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}-${report.month}-sales.pdf"`);
    res.send(buffer);
  } catch (error) {
    next(error);
  }
}

async function downloadMyShopSalesReportXlsx(req, res, next) {
  try {
    const report = await loadReport(req, res);
    if (!report) return;
    const buffer = buildSalesReportXlsx(report);
    const safeName = String(report.shop.name || 'store').replace(/[^\w\-]+/g, '-').slice(0, 40);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}-${report.month}-sales.xlsx"`);
    res.send(buffer);
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getMyShopAnalytics,
  getMyShopSalesReport,
  downloadMyShopSalesReportPdf,
  downloadMyShopSalesReportXlsx,
};
