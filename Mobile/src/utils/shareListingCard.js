import { Alert, Linking, Platform, Share } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { File } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { captureRef } from 'react-native-view-shot';
import i18n from 'i18next';
import {
  SHARE_CARD_HEIGHT,
  SHARE_CARD_WIDTH,
  buildListingShareUrl,
  buildShareMessage,
} from './listingShare';

export async function captureListingShareCard(cardRef) {
  if (!cardRef?.current) {
    throw new Error(i18n.t('listingShare.cardNotReady'));
  }

  const uri = await captureRef(cardRef, {
    format: 'png',
    quality: 1,
    width: SHARE_CARD_WIDTH,
    height: SHARE_CARD_HEIGHT,
    result: 'tmpfile',
  });

  return uri;
}

export async function shareListingImage(cardRef, listing, dialogTitle = i18n.t('listingShare.shareCardTitle')) {
  const uri = await captureListingShareCard(cardRef);
  const message = buildShareMessage(listing);

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, {
      mimeType: 'image/png',
      dialogTitle,
      UTI: 'public.png',
    });
    return uri;
  }

  await Share.share({
    message,
    url: Platform.OS === 'ios' ? uri : undefined,
    title: listing?.title || i18n.t('listingShare.fallbackTitle'),
  });
  return uri;
}

async function tryOpen(url) {
  try {
    await Linking.openURL(url);
    return true;
  } catch {
    return false;
  }
}

async function openFirst(urls) {
  for (const url of urls) {
    if (await tryOpen(url)) return true;
  }
  return false;
}

async function copyShareCard(fileUri, message) {
  await Clipboard.setStringAsync(message);
  try {
    const base64 = await new File(fileUri).base64();
    if (base64) await Clipboard.setImageAsync(base64);
  } catch {
    // The caption is already copied. The image copy is optional.
  }
}

async function shareImageFile(uri, dialogTitle) {
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, {
      mimeType: 'image/png',
      dialogTitle,
      UTI: 'public.png',
    });
    return true;
  }
  return false;
}

export async function shareListingToWhatsApp(cardRef, listing) {
  return shareListingToApp('whatsapp', cardRef, listing);
}

export async function shareListingLink(listing) {
  const message = buildShareMessage(listing);
  await Share.share({
    message,
    url: Platform.OS === 'ios' ? buildListingShareUrl(listing?.id) : undefined,
    title: listing?.title || i18n.t('listingShare.fallbackTitle'),
  });
}

export async function redirectListingPost(platform, listing, cardRef) {
  return shareListingToApp(platform, cardRef, listing);
}

export async function shareListingToApp(platform, cardRef, listing) {
  const uri = await captureListingShareCard(cardRef);
  const message = buildShareMessage(listing);
  const pageUrl = buildListingShareUrl(listing?.id);
  await copyShareCard(uri, message);

  if (platform === 'whatsapp') {
    const text = encodeURIComponent(message);
    const opened = await openFirst([
      `whatsapp://send?text=${text}`,
      `https://wa.me/?text=${text}`,
    ]);
    if (opened) return uri;
    if (await shareImageFile(uri, i18n.t('listingShare.shareToWhatsApp'))) return uri;
    Alert.alert(i18n.t('listingShare.appNotAvailable', { app: 'WhatsApp' }), i18n.t('listingShare.installApp', { app: 'WhatsApp' }));
    return uri;
  }

  if (platform === 'facebook') {
    const sharer = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(pageUrl)}&quote=${encodeURIComponent(message)}`;
    const opened = await openFirst([sharer]);
    if (opened) return uri;
    if (await shareImageFile(uri, i18n.t('listingShare.shareToFacebook'))) return uri;
    Alert.alert(i18n.t('listingShare.appNotAvailable', { app: 'Facebook' }), i18n.t('listingShare.installApp', { app: 'Facebook' }));
    return uri;
  }

  if (platform === 'instagram' || platform === 'tiktok') {
    const title = i18n.t('listingShare.postOn', { app: platform === 'instagram' ? 'Instagram' : 'TikTok' });
    if (await shareImageFile(uri, title)) return uri;
    const opened = platform === 'instagram'
      ? await openFirst(['instagram://app', 'https://www.instagram.com/'])
      : await openFirst(['snssdk1233://', 'tiktok://', 'https://www.tiktok.com/']);
    if (opened) return uri;
    Alert.alert(
      i18n.t('listingShare.appNotAvailable', { app: platform === 'instagram' ? 'Instagram' : 'TikTok' }),
      i18n.t('listingShare.installTheApp'),
    );
    return uri;
  }

  await shareImageFile(uri, i18n.t('listingShare.shareCardTitle'));
  return uri;
}

export async function saveListingShareCard(cardRef) {
  const uri = await captureListingShareCard(cardRef);

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, {
      mimeType: 'image/png',
      dialogTitle: i18n.t('listingShare.saveCardTitle'),
      UTI: 'public.png',
    });
    return uri;
  }

  throw new Error(i18n.t('listingShare.sharingUnavailable'));
}
