import i18n from 'i18next';
import { api } from '../services/api';
import { prefetch } from '../services/swrCache';

export const ROUTES = {
  SPLASH: 'Splash',
  ONBOARDING: 'Onboarding',
  LOGIN: 'Login',
  PROFILE_SETUP: 'ProfileSetup',
  MAIN_TABS: 'MainTabs',
  ALL_CATEGORIES: 'AllCategories',
  EXPLORE: 'Explore',
  SEARCH_RESULTS: 'SearchResults',
  DEAL_AREA_MAP: 'DealAreaMap',
  ITEM_DETAIL: 'ItemDetail',
  POST_LISTING: 'PostListing',
  EDIT_LISTING: 'EditListing',
  MY_LISTINGS: 'MyListings',
  MY_PURCHASES: 'MyPurchases',
  RECENTLY_VIEWED: 'RecentlyViewed',
  SIMILAR_PRODUCTS: 'SimilarProducts',
  LISTING_SUCCESS: 'ListingSuccess',
  CHAT: 'Chat',
  CALL: 'Call',
  SETTINGS: 'Settings',
  WISHLIST: 'Wishlist',
  NOTIFICATIONS: 'Notifications',
  RATE_REVIEW: 'RateReview',
  REPORT_BLOCK: 'ReportBlockUser',
  HELP: 'HelpSupport',
  INFO: 'Info',
  SELLER_PROFILE: 'SellerProfile',
  EDIT_PROFILE: 'EditProfile',
  PRIVACY: 'Privacy',
  LANGUAGE_SELECT: 'LanguageSelect',
  CURRENCY_SELECT: 'CurrencySelect',
  TERMS: 'Terms',
  PRIVACY_POLICY: 'PrivacyPolicy',
  LEGAL_HUB: 'LegalHub',
  LEGAL_DOCUMENT: 'LegalDocument',
  ADDRESSES: 'SavedAddresses',
  PAYMENT_METHODS: 'PaymentMethods',
  WALLET: 'Wallet',
  SUBSCRIPTION: 'Subscription',
  BOOST_LISTING: 'BoostListing',
  PAYMENT_HISTORY: 'PaymentHistory',
  TESTER_MODE: 'TesterMode',
  CONTACT_US: 'ContactUs',
  // Seller type routes
  SELLER_TYPE_SELECTION: 'SellerTypeSelection',
  STORE_CATEGORY_SELECTION: 'StoreCategorySelection',
  INDIVIDUAL_POST_LISTING: 'IndividualPostListing',
  SHOP_POST_LISTING: 'ShopPostListing',
  CREATE_SHOP: 'CreateShop',
  EDIT_SHOP: 'EditShop',
  SHOP_VERIFICATION: 'ShopVerification',
  INVITE_FRIENDS: 'InviteFriends',
  SHOP_PROFILE: 'ShopProfile',
  SHOWROOM: 'Showroom',
  GROUP_BUY: 'GroupBuy',
  FLASH_DEAL: 'FlashDeal',
  CHECK_IN: 'CheckIn',
  SHOP_CHECKIN_QR: 'ShopCheckInQr',
  LEADERBOARD: 'Leaderboard',
  SAFE_MEETUP_SPOTS: 'SafeMeetupSpots',
  BADGES: 'Badges',
  SHOP_DASHBOARD: 'ShopDashboard',
  LIVE_DEMAND: 'LiveDemand',
  DEMAND_REPLY: 'DemandReply',
  SELLER_DASHBOARD: 'SellerDashboard',
  SALES_REPORT: 'SalesReport',
  SHOP_BULK_IMPORT: 'ShopBulkImport',
  SHOP_STOREFRONT_QR: 'ShopStorefrontQr',
  SCAN_STORE_QR: 'ScanStoreQr',
  ACCOUNTS: 'Accounts',
  ACCOUNT_QR: 'AccountQr',
  SCAN_ACCOUNT_QR: 'ScanAccountQr',
  SHOP_DRAFTS: 'ShopDrafts',
};

export const TABS = {
  HOME: 'Home',
  EXPLORE: 'Explore',
  POST: 'Post',
  CHATS: 'Chats',
  PROFILE: 'Profile',
};

export function navigateToTab(navigation, screen, params) {
  navigation.navigate(ROUTES.MAIN_TABS, { screen, params });
}

export function openItemDetail(navigationOrId, params) {
  if (navigationOrId && typeof navigationOrId.navigate === 'function') {
    const listingId = params?.listingId || params?.id || params?.item?.id || params?.item?._id;
    if (listingId) prefetch(() => api.getListing(listingId));
    navigationOrId.navigate(ROUTES.ITEM_DETAIL, {
      listingId,
      item: params?.item,
      sharedId: params?.sharedId || listingId,
      searchQuery: params?.searchQuery || '',
    });
    return;
  }
  const listingId = navigationOrId;
  return (navigation) => {
    if (listingId) prefetch(() => api.getListing(listingId));
    navigation.navigate(ROUTES.ITEM_DETAIL, { listingId });
  };
}

const INFO_POINT_COUNTS = { SafetyTips: 5, Article: 9 };

function infoPoints(section) {
  return Array.from({ length: INFO_POINT_COUNTS[section] }, (_, i) =>
    i18n.t(`chatSafety.${section === 'SafetyTips' ? 'tips' : 'article'}.point${i + 1}`)
  );
}

export const INFO_COPY = {
  get SafetyTips() {
    return {
      title: i18n.t('chatSafety.tips.title'),
      body: i18n.t('chatSafety.tips.body'),
      points: infoPoints('SafetyTips'),
      buttonRoute: ROUTES.HELP,
      buttonLabel: i18n.t('chatSafety.tips.buttonLabel'),
    };
  },
  get Article() {
    return {
      title: i18n.t('chatSafety.article.title'),
      body: i18n.t('chatSafety.article.body'),
      points: infoPoints('Article'),
    };
  },
};
