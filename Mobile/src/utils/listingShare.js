import i18n from 'i18next';
import { STOREFRONT_BASE_URL } from '../config/storefront';
import { BRAND_TAGLINE } from '../content/brand';
import { resolveMediaUrl } from './listing';
import { formatNpr } from './currency';

export const SHARE_CARD_WIDTH = 1080;
export const SHARE_CARD_HEIGHT = 1920;
export const SHARE_CARD_PREVIEW_WIDTH = 270;
export const SHARE_CARD_PREVIEW_HEIGHT = 480;

export function buildListingShareUrl(listingId) {
  if (!listingId) return STOREFRONT_BASE_URL;
  return `${STOREFRONT_BASE_URL}/listing/${String(listingId)}?source=share`;
}

export function formatSharePrice(price) {
  const amount = Number(String(price ?? '').replace(/[^\d]/g, '')) || 0;
  return formatNpr(amount);
}

export function buildShareMessage(listing) {
  if (!listing) return i18n.t('listingShare.checkThisOut', { tagline: BRAND_TAGLINE });
  const url = buildListingShareUrl(listing.id);
  const priceLabel = formatSharePrice(listing.price);
  const lines = [
    listing.title || i18n.t('listingShare.newListingOnKinBech'),
    priceLabel,
    listing.location ? `📍 ${listing.location}` : null,
    listing.condition
      ? i18n.t('listingShare.conditionLine', {
          condition: i18n.t(`postListing.conditions.${listing.condition}`, { defaultValue: listing.condition }),
        })
      : null,
    '',
    i18n.t('listingShare.buySellLocal', { tagline: BRAND_TAGLINE }),
    url,
  ].filter(Boolean);
  return lines.join('\n');
}

export function normalizeListingForShare(listing) {
  if (!listing) return null;
  return {
    id: listing.id || listing._id,
    title: listing.title || i18n.t('listingShare.listingFallback'),
    price: listing.price,
    imageUrl: resolveMediaUrl(
      listing.imageUrl || listing.photos?.[0] || listing.photo || ''
    ),
    location: listing.location || '',
    condition: listing.condition || 'Good',
    category: listing.category || '',
  };
}
