import i18n from 'i18next';
import { formatNpr } from './admin';

/** App route name -> what an admin sees on the Live screen; labels live under `liveScreens.screens.<route>`. `kind` groups screens by intent. */
const SCREENS = {
  Onboarding: { icon: 'sparkles', kind: 'start' },
  Login: { icon: 'log-in', kind: 'start' },
  ProfileSetup: { icon: 'person-add', kind: 'start' },
  Home: { icon: 'home', kind: 'browse' },
  Explore: { icon: 'compass', kind: 'browse' },
  AllCategories: { icon: 'grid', kind: 'browse' },
  SearchResults: { icon: 'search', kind: 'browse' },
  ItemDetail: { icon: 'pricetag', kind: 'browse' },
  SellerProfile: { icon: 'person', kind: 'browse' },
  ShopProfile: { icon: 'storefront', kind: 'browse' },
  RecentlyViewed: { icon: 'time', kind: 'browse' },
  Wishlist: { icon: 'heart', kind: 'browse' },
  Post: { icon: 'add-circle', kind: 'sell' },
  PostListing: { icon: 'add-circle', kind: 'sell' },
  SellerTypeSelection: { icon: 'swap-horizontal', kind: 'sell' },
  StoreCategorySelection: { icon: 'grid', kind: 'sell' },
  IndividualPostListing: { icon: 'create', kind: 'sell' },
  ShopPostListing: { icon: 'create', kind: 'sell' },
  ShopDrafts: { icon: 'albums', kind: 'sell' },
  ListingSuccess: { icon: 'checkmark-circle', kind: 'sell' },
  EditListing: { icon: 'create', kind: 'sell' },
  MyListings: { icon: 'pricetags', kind: 'sell' },
  CreateShop: { icon: 'storefront', kind: 'sell' },
  ShopVerification: { icon: 'shield-checkmark', kind: 'sell' },
  ShopDashboard: { icon: 'analytics', kind: 'sell' },
  LiveDemand: { icon: 'flash', kind: 'sell' },
  DemandReply: { icon: 'storefront', kind: 'browse' },
  ShopStorefrontQr: { icon: 'qr-code', kind: 'sell' },
  StatusPoster: { icon: 'logo-whatsapp', kind: 'sell' },
  ShopCheckInQr: { icon: 'qr-code', kind: 'sell' },
  CheckIn: { icon: 'scan', kind: 'browse' },
  ScanStoreQr: { icon: 'qr-code', kind: 'browse' },
  Leaderboard: { icon: 'podium', kind: 'browse' },
  SafeMeetupSpots: { icon: 'shield-checkmark', kind: 'chat' },
  Badges: { icon: 'ribbon', kind: 'browse' },
  EditShop: { icon: 'create', kind: 'sell' },
  Chats: { icon: 'chatbubbles', kind: 'chat' },
  Chat: { icon: 'chatbubble-ellipses', kind: 'chat' },
  Call: { icon: 'call', kind: 'chat' },
  RateReview: { icon: 'star', kind: 'chat' },
  ReportBlockUser: { icon: 'flag', kind: 'chat' },
  MyPurchases: { icon: 'bag-check', kind: 'account' },
  Profile: { icon: 'person-circle', kind: 'account' },
  EditProfile: { icon: 'create', kind: 'account' },
  Settings: { icon: 'settings', kind: 'account' },
  Notifications: { icon: 'notifications', kind: 'account' },
  InviteFriends: { icon: 'gift', kind: 'account' },
  Wallet: { icon: 'wallet', kind: 'account' },
  Subscription: { icon: 'diamond', kind: 'account' },
  PaymentHistory: { icon: 'receipt', kind: 'account' },
  PaymentMethods: { icon: 'card', kind: 'account' },
  SavedAddresses: { icon: 'location', kind: 'account' },
  HelpSupport: { icon: 'help-circle', kind: 'account' },
  ContactUs: { icon: 'mail', kind: 'account' },
  TesterMode: { icon: 'flask', kind: 'account' },
  Privacy: { icon: 'lock-closed', kind: 'account' },
  LanguageSelect: { icon: 'globe', kind: 'account' },
  CurrencySelect: { icon: 'cash', kind: 'account' },
  Info: { icon: 'information-circle', kind: 'account' },
  Terms: { icon: 'document-text', kind: 'account' },
  PrivacyPolicy: { icon: 'document-text', kind: 'account' },
  LegalHub: { icon: 'document-text', kind: 'account' },
  LegalDocument: { icon: 'document-text', kind: 'account' },
};

export const KIND_TONE = { start: 'muted', browse: 'info', sell: 'success', chat: 'warning', account: 'muted' };

export function screenInfo(name) {
  const known = SCREENS[name];
  if (!known) return { label: name || i18n.t('liveScreens.unknown'), icon: 'phone-portrait', kind: 'account' };
  return { ...known, label: i18n.t(`liveScreens.screens.${name}`) };
}

export function screenLabel(name) {
  return screenInfo(name).label;
}

/** One line of what they are doing, e.g. "Viewing iPhone 13 · Rs. 50,000". */
export function liveDoing(session) {
  const { screen, params = {}, context = {} } = session;
  const title = context.listingTitle;
  const name = context.personName;
  switch (screen) {
    case 'ItemDetail':
      if (!title) return i18n.t('liveScreens.doing.viewingItem');
      return context.listingPrice != null
        ? i18n.t('liveScreens.doing.viewingWithPrice', { title, price: formatNpr(context.listingPrice) })
        : i18n.t('liveScreens.doing.viewing', { title });
    case 'EditListing':
      return title ? i18n.t('liveScreens.doing.editing', { title }) : i18n.t('liveScreens.doing.editingAd');
    case 'SellerProfile':
      return name ? i18n.t('liveScreens.doing.lookingAtProfile', { name }) : i18n.t('liveScreens.doing.lookingAtSeller');
    case 'ShopProfile':
      return context.shopName ? i18n.t('liveScreens.doing.browsing', { name: context.shopName }) : i18n.t('liveScreens.doing.browsingShop');
    case 'SearchResults':
      if (params.query) return i18n.t('liveScreens.doing.searching', { query: params.query });
      return params.category ? i18n.t('liveScreens.doing.browsing', { name: params.category }) : i18n.t('liveScreens.doing.browsingResults');
    case 'Explore':
      return params.category ? i18n.t('liveScreens.doing.exploringCategory', { category: params.category }) : i18n.t('liveScreens.doing.exploring');
    case 'Chat':
      if (name && title) return i18n.t('liveScreens.doing.chattingAbout', { name, title });
      return name ? i18n.t('liveScreens.doing.chattingWith', { name }) : i18n.t('liveScreens.doing.inChat');
    case 'Call':
      return title ? i18n.t('liveScreens.doing.callAbout', { title }) : i18n.t('liveScreens.doing.onCall');
    default:
      return i18n.t('liveScreens.doing.onScreen', { screen: screenLabel(screen) });
  }
}

/** "45s", "3m 20s", "1h 05m". */
export function liveDuration(from, now = Date.now()) {
  if (!from) return '';
  const sec = Math.max(0, Math.floor((now - new Date(from).getTime()) / 1000));
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ${String(sec % 60).padStart(2, '0')}s`;
  return `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, '0')}m`;
}
