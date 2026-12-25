import i18n from 'i18next';
import { coordsForPlaceName, haversineKm } from './locations';
import { formatListingPrice } from './listingVariants';
import { formatMoney } from './currency';
import { getApiBaseUrlCandidates } from '../config/apiUrl';

const CATEGORY_ICONS = {
  Mobiles: 'phone-portrait-outline',
  Laptops: 'laptop-outline',
  Electronics: 'headset-outline',
  Furniture: 'file-tray-stacked-outline',
  Vehicles: 'car-outline',
  'Sports & Fitness': 'bicycle-outline',
  Fashion: 'shirt-outline',
};

/** Small server-made copy of an uploaded photo for cards and lists; other URLs pass through. */
export function thumbUrl(url, width = 400) {
  const full = resolveMediaUrl(url);
  if (!full || !/\/uploads\/[^?#]+\.(jpe?g|png|webp)$/i.test(full)) return full;
  return `${full}?w=${width}`;
}

export function resolveMediaUrl(url) {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('data:') || trimmed.startsWith('file:') || trimmed.startsWith('content:')) {
    return trimmed;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.pathname.startsWith('/uploads/')) {
        const base = (
          process.env.EXPO_PUBLIC_API_URL ||
          getApiBaseUrlCandidates()?.[0] ||
          ''
        ).replace(/\/$/, '');
        return base ? `${base}${parsed.pathname}` : trimmed;
      }
    } catch {
      /* keep */
    }
    return trimmed;
  }
  const path = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  const base = (
    process.env.EXPO_PUBLIC_API_URL ||
    getApiBaseUrlCandidates()?.[0] ||
    ''
  ).replace(/\/$/, '');
  return base ? `${base}${path}` : path;
}

export function formatPrice(price, options) {
  return formatMoney(price, options);
}

/** Fisher–Yates shuffle — returns a new array, does not mutate input. */
export function shuffleArray(items) {
  const arr = Array.isArray(items) ? [...items] : [];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

/** English day counts start with "Posted " (some callers strip it); ne/hi leave that word out. */
export function timeAgo(dateValue) {
  if (!dateValue) return '';
  const then = new Date(dateValue).getTime();
  const minutes = Math.max(0, Math.round((Date.now() - then) / 60000));
  if (minutes < 1) return i18n.t('listingUtils.justNow');
  if (minutes < 60) return i18n.t('listingUtils.minAgo', { count: minutes });
  const hours = Math.round(minutes / 60);
  if (hours < 24) return i18n.t('listingUtils.hrAgo', { count: hours });
  const days = Math.round(hours / 24);
  return i18n.t('listingUtils.postedDaysAgo', { count: days });
}

/** "5h left" while a boost runs, '' once it has ended. */
export function featuredTimeLeft(featuredUntil) {
  if (!featuredUntil) return '';
  const minutes = Math.ceil((new Date(featuredUntil).getTime() - Date.now()) / 60000);
  if (!(minutes > 0)) return '';
  if (minutes < 60) return i18n.t('listingUtils.minutesLeft', { count: minutes });
  const hours = Math.ceil(minutes / 60);
  if (hours < 48) return i18n.t('listingUtils.hoursLeft', { count: hours });
  const days = Math.floor(hours / 24);
  const rest = hours % 24;
  return rest ? i18n.t('listingUtils.daysHoursLeft', { d: days, h: rest }) : i18n.t('listingUtils.daysLeft', { count: days });
}

const CONDITION_KEYS = {
  New: 'new',
  'Like New': 'likeNew',
  Good: 'good',
  Fair: 'fair',
  Used: 'used',
};

/** Display text for a stored condition value; the value itself is never translated. */
export function conditionLabel(condition) {
  const key = CONDITION_KEYS[condition];
  return key ? i18n.t(`listingUtils.condition.${key}`) : condition || '';
}

export function categoryIcon(category) {
  return CATEGORY_ICONS[category] || 'cube-outline';
}

export function formatDistanceLabel(km) {
  if (km == null || !Number.isFinite(km)) {
    return null;
  }
  if (km < 1) return `${Math.round(km * 1000)} m`;
  return `${km.toFixed(1)} km`;
}

function readPoint(source) {
  if (!source || typeof source !== 'object') return null;
  const c = source.coordinates && typeof source.coordinates === 'object' ? source.coordinates : source;
  const lat = Number(c.lat != null ? c.lat : c.latitude);
  const lng = Number(c.lng != null ? c.lng : c.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  if (lat === 0 && lng === 0) return null;
  return { lat, lng };
}

function distanceKmBetween(from, to) {
  if (from?.lat == null || from?.lng == null || !to) return null;
  const km = haversineKm(Number(from.lat), Number(from.lng), Number(to.lat), Number(to.lng));
  return Number.isFinite(km) ? km : null;
}

/**
 * Product pin is where the item was posted.
 * Saved GPS wins, then the shop pin, then the city written on the listing.
 * If the item has none of those, the seller's saved profile pin is used so other
 * people's items still show a distance.
 */
export function resolveListingCoords(listing) {
  if (!listing) return null;
  const own = readPoint(listing.coordinates);
  if (own) return own;
  const isShop = listing.sellerType === 'shop' || listing.shopId;
  if (isShop) {
    const shop = readPoint(listing.shopId);
    if (shop) return shop;
  }
  const named = coordsForPlaceName(listing.location);
  if (named) return named;
  const seller = listing.seller || null;
  return readPoint(seller) || coordsForPlaceName(seller?.location) || coordsForPlaceName(listing.shopId?.location);
}

/** Seller pin is where the profile or shop was saved, not where one of their items is. */
export function resolveSellerCoords(seller) {
  if (!seller) return null;
  return readPoint(seller.coordinates) || readPoint(seller) || coordsForPlaceName(seller.location);
}

export function attachDistanceToCard(cardItem, userCoords) {
  if (!cardItem) return cardItem;
  const coords = resolveListingCoords(cardItem.listing || cardItem);
  const distanceKm = distanceKmBetween(userCoords, coords);
  return {
    ...cardItem,
    coordinates: coords || cardItem.coordinates || null,
    distanceKm,
    distanceLabel: formatDistanceLabel(distanceKm),
  };
}

export function attachDistanceToSeller(seller, userCoords) {
  if (!seller) return seller;
  const coords = resolveSellerCoords(seller);
  const distanceKm = distanceKmBetween(userCoords, coords);
  return {
    ...seller,
    coordinates: coords || seller.coordinates || null,
    distance: distanceKm,
  };
}

export function coordinatesForPlace(pin, locationText) {
  const point = readPoint(pin);
  if (point) return point;
  return coordsForPlaceName(locationText);
}

export function toCardItem(listing) {
  if (!listing) return null;
  const coords = resolveListingCoords(listing);
  const seller = listing.seller || {};
  const shop = listing.shopId || {};
  return {
    id: listing.id,
    title: listing.title,
    price: formatListingPrice(listing, formatPrice),
    category: listing.category || '',
    location: listing.location || '',
    icon: categoryIcon(listing.category),
    imageColor: 'iconBackground',
    photo: resolveMediaUrl(listing.photos?.[0] || ''),
    views: Number(listing.views) || 0,
    distanceKm: null,
    distanceLabel: null,
    coordinates: coords,
    sellerId: seller.id,
    sellerType: listing.sellerType || 'individual',
    shopId: listing.shopId || null,
    sellerName: listing.sellerType === 'shop'
      ? (shop.name || i18n.t('listingUtils.shop'))
      : (seller.name || i18n.t('listingUtils.seller')),
    verified: Boolean(listing.verified),
    verificationKind: listing.verificationKind || null,
    verificationLabel: listing.verificationLabel || null,
    isFeatured: Boolean(listing.isFeatured),
    featuredUntil: listing.featuredUntil || null,
    listing,
  };
}

/** Price for a mapped card/detail item in the buyer's current currency (mapped `price` may be stale). */
export function cardPrice(item) {
  if (item?.listing) return formatListingPrice(item.listing, formatPrice);
  return item?.price || '';
}

export function toDetailItem(listing) {
  if (!listing) return null;
  const seller = listing.seller || {};
  const shop = listing.shopId && typeof listing.shopId === 'object' ? listing.shopId : {};
  return {
    id: listing.id,
    title: listing.title,
    price: formatListingPrice(listing, formatPrice),
    condition: listing.condition || 'Good',
    location: listing.location || '',
    posted: timeAgo(listing.createdAt),
    seller: seller.name || i18n.t('listingUtils.seller'),
    sellerId: seller.id,
    sellerData: seller
      ? {
          ...seller,
          avatarUrl: resolveMediaUrl(seller.avatarUrl || ''),
        }
      : seller,
    sellerType: listing.sellerType || 'individual',
    shopId: listing.shopId || null,
    rating:
      listing.sellerType === 'shop' && (shop.ratingAverage != null || shop.rating != null)
        ? `${shop.ratingAverage ?? shop.rating}`
        : '',
    description: listing.description || '',
    mapAddress: listing.location || '',
    photos: (listing.photos || []).map(resolveMediaUrl).filter(Boolean),
    listing,
  };
}

export function digitsOnly(value) {
  return String(value || '').replace(/\D/g, '');
}

export function fullPhone(localDigits) {
  const digits = digitsOnly(localDigits).slice(-10);
  return digits ? `+977${digits}` : '';
}
