import i18n from 'i18next';
import { api } from './api';
import { uploadMediaUris } from '../utils/mediaUpload';
import { getListingDraft, removeListingDraft } from '../utils/listingDrafts';
import { noteUserListedCategory, refreshUserCategoryRank } from '../utils/categories';
import { descriptionWithSpecs } from '../utils/listingDetails';
import { isFutureSchedule } from '../components/ScheduleListingPicker';

function digits(value) {
  return String(value ?? '').replace(/[^\d]/g, '');
}

export function draftFormReady(form) {
  const title = String(form?.title || '').trim();
  const price = digits(form?.price);
  const category = String(form?.category || '').trim();
  return Boolean(title && price && Number(price) > 0 && category);
}

export function draftHasPrice(form) {
  const price = digits(form?.price);
  return Boolean(price && Number(price) > 0);
}

/** Uploads a store draft and creates the listing. Removes the draft only after a successful post. */
export async function publishShopDraft(draftId, { shopId, confirmDuplicate = true } = {}) {
  const draft = getListingDraft(draftId);
  if (!draft) return { error: i18n.t('shopDraft.missingDraft') };
  if (draft.checkNeeded) return { error: i18n.t('shopDraft.checkFirst') };
  if (shopId && draft.shopId && String(draft.shopId) !== String(shopId)) {
    return { error: i18n.t('shopDraft.otherShop') };
  }
  if (draft.status === 'queued' || draft.status === 'filling') {
    return { error: i18n.t('shopDraft.waitForAi') };
  }

  const form = draft.form || {};
  if (!draftHasPrice(form)) return { error: i18n.t('shopDraft.needPrice') };
  if (!draftFormReady(form)) return { error: i18n.t('shopDraft.incomplete') };

  const photos = (draft.photoUris || []).filter(Boolean);
  if (!photos.length) return { error: i18n.t('shopDraft.needCover') };
  if (form.scheduledAt && !isFutureSchedule(form.scheduledAt)) {
    return { error: i18n.t('scheduleListing.pastBody') };
  }

  const uploaded = await uploadMediaUris(photos, 'listings');
  if (uploaded.error) return { error: uploaded.error, upload: uploaded };

  const payload = {
    title: String(form.title).trim(),
    description: descriptionWithSpecs(form.description, form.specs).trim(),
    searchWords: Array.isArray(form.searchWords) ? form.searchWords : [],
    price: digits(form.price),
    category: String(form.category).trim(),
    condition: form.condition || 'New',
    photos: uploaded.urls,
    sellerType: 'shop',
    shopId: shopId || draft.shopId,
    stock: Number(form.stock) || 1,
    brand: String(form.brand || '').trim(),
    sku: String(form.sku || '').trim(),
    originalPrice: digits(form.originalPrice) ? Number(digits(form.originalPrice)) : null,
    hasVariants: false,
    aiPhotoKeys: draft.photoKeys || [],
    ...(draft.imageFlag ? { imageFlag: draft.imageFlag } : {}),
    ...(confirmDuplicate ? { confirmDuplicate: true } : {}),
    ...(form.scheduledAt ? { scheduledAt: new Date(form.scheduledAt).toISOString() } : {}),
  };

  const { data, error } = await api.createListing(payload);
  if (data?.code === 'DAILY_LISTING_LIMIT') {
    return { error: data.message || i18n.t('postQuota.limitReached'), code: 'DAILY_LISTING_LIMIT', quota: data.quota };
  }
  if (data?.code === 'POSSIBLE_DUPLICATE' && data.existing && !confirmDuplicate) {
    return { error: data.message || error, code: 'POSSIBLE_DUPLICATE', existing: data.existing };
  }
  if (error || !data?.listing) {
    return { error: error || i18n.t('postListing.couldNotPostProduct') };
  }

  await removeListingDraft(draftId);
  noteUserListedCategory(payload.category);
  refreshUserCategoryRank({ force: true }).catch(() => {});
  return { listing: data.listing, moderation: data.moderation };
}
