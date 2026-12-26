import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../components/Icon';
import { LinearGradient } from 'expo-linear-gradient';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  Alert,
  Image,
  Keyboard,
  Pressable,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FormScroll, revealFocusedInput, scrollFieldToTop, useKeyboardHeight } from '../components/FormScroll';
import { openItemDetail, ROUTES } from '../navigation/helpers';
import { api } from '../services/api';
import { uploadMediaUris } from '../utils/mediaUpload';
import { useTheme, useThemedStyles, ThemeStatusBar, formFieldStyles, formInputStyle, formLabelStyle, FORM_ERROR_COLOR } from '../theme';
import {
  mapApiCategory,
  noteUserListedCategory,
  refreshUserCategoryRank,
  upsertCategoryMemory,
  useCategories,
  withCategoryFirst,
} from '../utils/categories';
import { AlertModal, showErrorAlert, showImageSafetyAlert, showSuccessAlert } from '../components/AlertModal';
import ScheduleListingPicker, { formatScheduleTime, isFutureSchedule } from '../components/ScheduleListingPicker';
import ListingLiveModal from '../components/ListingLiveModal';
import PublishConfirmModal from '../components/PublishConfirmModal';
import AiItemCheckModal from '../components/AiItemCheckModal';
import ListingDetailsModal from '../components/ListingDetailsModal';
import { useListingDetailsStep } from '../hooks/useListingDetailsStep';
import VariantEditor from '../components/VariantEditor';
import { AiFillButton, AiFillNotice } from '../components/AiFillStatus';
import { analysedPhotoKey, useListingAiFill } from '../hooks/useListingAiFill';
import PostQuotaBanner from '../components/PostQuotaBanner';
import TesterModeButton from '../components/TesterModeButton';
import PostLimitModal from '../components/PostLimitModal';
import ShopDraftCapture from '../components/ShopDraftCapture';
import ShopWatermarkCanvas from '../components/ShopWatermarkCanvas';
import { maybeWatermarkDraftPhoto, waitForDraftWatermarks } from '../utils/shopPhotoWatermark';
import { draftHasPrice } from '../services/publishShopDraft';
import {
  enqueueListingDraft,
  getListingDraft,
  loadListingDrafts,
  readDraftMode,
  removeListingDraft,
  subscribeListingDrafts,
  writeDraftMode,
} from '../utils/listingDrafts';
import { startListingDraftWorker } from '../services/listingDraftWorker';
import { usePostQuota } from '../hooks/usePostQuota';
import useOwnDuplicateCheck from '../hooks/useOwnDuplicateCheck';
import {
  EXTRA_PHOTO_SLOTS,
  hydrateMediaSlotsFromUris,
  MAX_LISTING_PHOTOS,
  MAX_LISTING_VIDEOS,
  MAX_VIDEO_DURATION_SEC,
  pickListingPhoto,
  recordListingVideo,
} from '../utils/listingPhotos';

const VIDEO_SLOT_INDEX = EXTRA_PHOTO_SLOTS + 1;
const MAX_MEDIA_SLOTS = MAX_LISTING_PHOTOS + MAX_LISTING_VIDEOS;

function countListingVideos(items) {
  return (items || []).filter((item) => item?.type === 'video').length;
}

function assignVideoSlot(prev, videoItem) {
  const withoutVideo = (prev || []).filter((item) => item?.type !== 'video');
  const next = [...withoutVideo];
  while (next.length < VIDEO_SLOT_INDEX) {
    next.push(null);
  }
  next[VIDEO_SLOT_INDEX] = videoItem;
  return next.slice(0, MAX_MEDIA_SLOTS);
}
import { resolveMediaUrl } from '../utils/listing';
import { normalizeVariantsForApi } from '../utils/listingVariants';
function resolveColor(colorRef, colors) {
  if (typeof colorRef === 'string' && colorRef.startsWith('colors.')) {
    const colorKey = colorRef.replace('colors.', '');
    return colors[colorKey] || colorRef;
  }
  return colorRef;
}

const CONDITIONS = ['New', 'Good', 'Fair'];

function FloatingField({
  label,
  value,
  onChangeText,
  placeholder,
  multiline,
  keyboardType,
  colors,
  styles,
  inputRef,
  anchorRef,
  error,
  onFocus,
}) {
  return (
    <View ref={anchorRef} collapsable={false} style={styles.floatingWrap}>
      <Text style={styles.floatingLabel}>{label}</Text>
      <View
        style={[
          styles.floatingInputRow,
          multiline && styles.floatingInputRowMultiline,
          error && styles.floatingInputError,
        ]}
      >
        <TextInput
          ref={inputRef}
          value={value}
          onChangeText={onChangeText}
          onFocus={onFocus}
          placeholder={placeholder}
          placeholderTextColor={colors.textTertiary}
          multiline={multiline}
          keyboardType={keyboardType}
          style={[styles.floatingInput, multiline && styles.floatingTextarea]}
        />
      </View>
      {error ? <Text style={styles.fieldError}>{error}</Text> : null}
    </View>
  );
}

function CompactHeader({ insets, onBack, colors, styles, title }) {
  return (
    <LinearGradient
      colors={colors.gradient}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 0 }}
      style={[styles.header, { paddingTop: insets.top + 6 }]}
    >
      <View style={styles.headerRow}>
        <Pressable onPress={onBack} hitSlop={12} style={styles.backBtn}>
          <Icon name="chevron-back" size={22} color={colors.onGradient} />
        </Pressable>
        <Text style={styles.headerTitle}>{title}</Text>
        <View style={styles.headerSpacer}>
          <TesterModeButton style={styles.testerBtn} />
        </View>
      </View>
    </LinearGradient>
  );
}

function variantsFromListing(listing) {
  return (listing?.variants || []).map((variant, index) => ({
    ...variant,
    id: variant.id || `variant-${index + 1}`,
    price: variant.price != null ? String(variant.price) : '',
    stock: String(variant.stock ?? 0),
  }));
}

/** Pass `editListing` (a loaded listing) to reuse this form for editing. */
export default function ShopPostListingScreen({ navigation, route, editListing = null }) {
  const { t } = useTranslation();
  const listingId = editListing?.id || editListing?._id || null;
  const isEdit = Boolean(listingId);
  // Draft mode is only for a new store listing, never edit and never individual sellers.
  const draftReviewId = !isEdit ? route?.params?.draftId || null : null;
  const canUseDraftMode = !isEdit && !draftReviewId;
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const allCategories = useCategories('product');
  const [shopCategories, setShopCategories] = useState(null);
  const [shopCategoriesLoading, setShopCategoriesLoading] = useState(true);
  const [showAllCategories, setShowAllCategories] = useState(false);
  const [aiCategory, setAiCategory] = useState(null);
  const chipScrollRef = useRef(null);
  const scrollRef = useRef(null);
  const photoAnchorRef = useRef(null);
  const titleAnchorRef = useRef(null);
  const priceAnchorRef = useRef(null);
  const stockAnchorRef = useRef(null);
  const variantAnchorRef = useRef(null);
  const descAnchorRef = useRef(null);
  const originalAnchorRef = useRef(null);
  const brandAnchorRef = useRef(null);
  const skuAnchorRef = useRef(null);
  const keyboardHeight = useKeyboardHeight();
  const [fieldErrors, setFieldErrors] = useState({});
  const titleRef = useRef(null);
  const descRef = useRef(null);
  const priceRef = useRef(null);
  const stockRef = useRef(null);
  const brandRef = useRef(null);
  const skuRef = useRef(null);
  const [pickingIndex, setPickingIndex] = useState(null);
  const [draftMode, setDraftMode] = useState(false);
  const [draftCount, setDraftCount] = useState(0);
  const draftPhotoKeysRef = useRef([]);
  const [photos, setPhotos] = useState(() =>
    isEdit
      ? hydrateMediaSlotsFromUris(editListing.photos || [], { includeVideoSlot: true })
      : []
  );
  const photosRef = useRef(photos);
  photosRef.current = photos;
  const markedPhotosRef = useRef({});
  const draftCapture = canUseDraftMode && draftMode;
  const [submitting, setSubmitting] = useState(false);
  const [alertConfig, setAlertConfig] = useState(null);
  const [userShop, setUserShop] = useState(() =>
    editListing?.shopId && typeof editListing.shopId === 'object' ? editListing.shopId : null
  );
  const [loadingShop, setLoadingShop] = useState(true);
  const prefillTitle = !isEdit ? String(route?.params?.prefillTitle || '').trim() : '';
  const prefillCategory = !isEdit ? String(route?.params?.prefillCategory || '').trim() : '';
  const [title, setTitle] = useState(editListing?.title || prefillTitle || '');
  const [description, setDescription] = useState(editListing?.description || '');
  const [searchWords, setSearchWords] = useState(
    Array.isArray(editListing?.searchWords) ? editListing.searchWords : []
  );
  const [category, setCategory] = useState(editListing?.category || prefillCategory || 'Mobiles');
  const categoryTouchedRef = useRef(isEdit || Boolean(prefillCategory));
  const [condition, setCondition] = useState(editListing?.condition || 'New');
  const [price, setPrice] = useState(editListing?.price != null ? String(editListing.price) : '');
  const priceTextRef = useRef(price);
  priceTextRef.current = price;
  // No automatic keyboard while the details card is open.
  const holdFocusRef = useRef(false);
  const [originalPrice, setOriginalPrice] = useState(
    editListing?.originalPrice != null && editListing.originalPrice !== ''
      ? String(editListing.originalPrice)
      : ''
  );
  const [stock, setStock] = useState(isEdit ? String(editListing.stock ?? 1) : '1');
  const [brand, setBrand] = useState(editListing?.brand || '');
  const [sku, setSku] = useState(editListing?.sku || '');
  const [priceRange, setPriceRange] = useState(null);
  const [isOnSale, setIsOnSale] = useState(Boolean(editListing?.isOnSale));
  const [selectedShopId, setSelectedShopId] = useState(null);
  const [hasVariants, setHasVariants] = useState(Boolean(editListing?.hasVariants));
  const [variantOptions, setVariantOptions] = useState(editListing?.variantOptions || []);
  const [variants, setVariants] = useState(() => variantsFromListing(editListing));
  const [markSold, setMarkSold] = useState(editListing?.status === 'sold');
  const canSchedule = !isEdit || editListing?.status === 'scheduled';
  const [scheduleAt, setScheduleAt] = useState(() =>
    editListing?.status === 'scheduled' && editListing.scheduledAt ? new Date(editListing.scheduledAt) : null
  );
  const { quota, blocked: quotaBlocked, reload: reloadQuota, setQuota, minPrice } = usePostQuota('shop', {
    shopId: selectedShopId,
    enabled: !isEdit && !loadingShop && Boolean(selectedShopId),
  });
  const [limitModal, setLimitModal] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const reopenConfirmRef = useRef(false);
  useEffect(
    () =>
      navigation.addListener('focus', () => {
        if (!reopenConfirmRef.current) return;
        reopenConfirmRef.current = false;
        setConfirmOpen(true);
      }),
    [navigation]
  );

  /** True when today's posts are used up; opens the limit modal instead of the picker. */
  const checkPostLimit = useCallback(async () => {
    if (isEdit || !quotaBlocked) return false;
    const fresh = await reloadQuota();
    if (fresh && (fresh.unlimited || fresh.remaining > 0)) return false;
    Keyboard.dismiss();
    setLimitModal(true);
    return true;
  }, [isEdit, quotaBlocked, reloadQuota]);

  useEffect(() => {
    const query = title.trim();
    if (draftCapture || query.length < 3) {
      setPriceRange(null);
      return undefined;
    }
    let active = true;
    const timer = setTimeout(() => {
      api.getLocationPriceRange({
        title: query,
        category,
        city: userShop?.location || '',
        excludeId: listingId || '',
      }).then(({ data }) => {
        if (active) setPriceRange(data?.count ? data : null);
      }).catch(() => {
        if (active) setPriceRange(null);
      });
    }, 450);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [title, category, draftCapture, userShop?.location, listingId]);

  useEffect(() => {
    if (!canUseDraftMode) return undefined;
    let active = true;
    readDraftMode().then((on) => {
      if (active) setDraftMode(on);
    });
    const unsubscribe = subscribeListingDrafts((list) => {
      if (active) setDraftCount(list.length);
    });
    startListingDraftWorker();
    return () => {
      active = false;
      unsubscribe();
    };
  }, [canUseDraftMode]);

  useEffect(() => {
    if (!draftReviewId) return undefined;
    let active = true;
    loadListingDrafts().then(() => {
      if (!active) return;
      const draft = getListingDraft(draftReviewId);
      if (!draft) return;
      setPhotos(hydrateMediaSlotsFromUris(draft.photoUris || [], { includeVideoSlot: false }));
      const form = draft.form || {};
      if (form.title) setTitle(form.title);
      if (form.description) setDescription(form.description);
      if (Array.isArray(form.searchWords)) setSearchWords(form.searchWords);
      if (form.category) {
        categoryTouchedRef.current = true;
        setCategory(form.category);
      }
      if (form.condition) setCondition(form.condition);
      if (form.price) setPrice(String(form.price));
      if (form.stock) setStock(String(form.stock));
      if (form.scheduledAt) setScheduleAt(new Date(form.scheduledAt));
      draftPhotoKeysRef.current = draft.photoKeys || [];
    });
    return () => {
      active = false;
    };
  }, [draftReviewId]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const { data, error } = await api.getMyShop();
        if (!active) return;
        if (!error && data?.shop) {
          setUserShop(data.shop);
          setSelectedShopId(data.shop._id);
        }
      } catch (error) {
        console.log('Error fetching shop:', error);
      } finally {
        if (active) setLoadingShop(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      const { data, error } = await api.getMyShopCategories();
      if (!active) return;
      if (!error) {
        const list = (data?.categories || []).map(mapApiCategory);
        list.forEach((item) => upsertCategoryMemory('product', item));
        setShopCategories(list);
      }
      setShopCategoriesLoading(false);
    })();
    return () => {
      active = false;
    };
  }, []);

  const categories = useMemo(() => {
    const base = shopCategories?.length && !showAllCategories ? shopCategories : allCategories;
    let list = base;
    if (categoryTouchedRef.current && category && !base.some((item) => item.label === category)) {
      const current = allCategories.find((item) => item.label === category) || {
        label: category,
        icon: 'pricetag-outline',
        color: colors.primary,
      };
      list = [current, ...base];
    }
    return withCategoryFirst(list, aiCategory?.label, aiCategory);
  }, [shopCategories, showAllCategories, allCategories, category, aiCategory, colors.primary]);

  useEffect(() => {
    if (categoryTouchedRef.current) return;
    const first = categories[0]?.label;
    if (first) setCategory(first);
  }, [categories]);

  const handleBack = () => {
    if (limitModal) {
      setLimitModal(false);
      return;
    }
    if (alertConfig) {
      setAlertConfig(null);
      return;
    }
    if (navigation.getState?.()?.type === 'tab') {
      navigation.navigate('Home');
      return;
    }
    if (navigation.canGoBack()) navigation.goBack();
  };

  const mainPhoto = photos[0]?.type !== 'video' ? photos[0]?.uri ?? null : null;
  const extraPhotos = photos.slice(1);
  const videoCount = countListingVideos(photos);

  const repeatCheck = useOwnDuplicateCheck();
  const uploadedRef = useRef(null);
  const ai = useListingAiFill({
    minPrice,
    categories,
    conditions: CONDITIONS,
    forShop: true,
    fields: {
      setTitle,
      setDescription,
      setSearchWords,
      setCategory: (value, item) => {
        categoryTouchedRef.current = true;
        setCategory(value);
        setAiCategory(item || { label: value, icon: 'pricetag-outline', color: colors.primary });
        chipScrollRef.current?.scrollTo({ x: 0, animated: true });
        if (item) {
          setShopCategories((list) =>
            list?.length && !list.some((cat) => cat.label === value) ? [item, ...list] : list
          );
        }
      },
      setCondition,
    },
    onTitleFilled: () => clearFieldError('title'),
    onRemoveFlaggedPhoto: (flaggedUri) => {
      setPhotos((prev) => prev.filter((item) => item?.uri !== flaggedUri));
      setFieldErrors((current) => ({ ...current, photo: t('postListing.chooseAnother') }));
    },
    setAlertConfig,
  });
  const { keepOnlyPhoto } = ai;
  useEffect(() => {
    keepOnlyPhoto(mainPhoto);
  }, [mainPhoto, keepOnlyPhoto]);

  const detailsStep = useListingDetailsStep({
    ai,
    description,
    setDescription,
    photoUri: mainPhoto,
    onClosed: () => focusEmptyPrice(),
  });

  holdFocusRef.current = detailsStep.openRef.current;
  const imageFlag =
    ai.imageFlag && photos.some((item) => item?.uri === ai.imageFlag.uri)
      ? { issue: ai.imageFlag.issue, reason: ai.imageFlag.reason }
      : null;

  const manualReviewAlert = (reason, onDone) => {
    const done = () => {
      setAlertConfig(null);
      onDone();
    };
    return {
      type: 'warning',
      title: t('postListing.manualReviewTitle'),
      message: `${String(reason || '').replace(/\s*Held for manual review\.?\s*$/i, '').trim()}\n\n${t('postListing.manualReviewProduct')}`.trim(),
      primaryButton: { text: t('postListing.ok') },
      onClose: done,
    };
  };

  const requireCover = () => {
    if (mainPhoto) return true;
    Keyboard.dismiss();
    setFieldErrors((current) => ({ ...current, photo: t('postListing.coverFirst') }));
    revealField(photoAnchorRef);
    return false;
  };

  const pickPhoto = useCallback(async (index) => {
    if (index !== 0 && !requireCover()) return;
    if (!draftCapture && index === 0 && !mainPhoto && (await checkPostLimit())) return;
    setPickingIndex(index);
    let pickedUri = null;
    try {
      const uri = await pickListingPhoto(index === 0 ? 'main' : 'extra');
      if (!uri) {
        setPickingIndex(null);
        return;
      }
      pickedUri = uri;
      if (index === 0) clearFieldError('photo');
      setPhotos((prev) => {
        const next = [...prev];
        next[index] = { id: `${Date.now()}-${index}`, uri, type: 'image' };
        return next.slice(0, MAX_MEDIA_SLOTS);
      });
      if (draftCapture) {
        maybeWatermarkDraftPhoto(uri, userShop).then((marked) => {
          if (!marked || marked === uri) return;
          markedPhotosRef.current[uri] = marked;
          setPhotos((prev) =>
            prev.map((item, slot) => (slot === index && item?.uri === uri ? { ...item, uri: marked } : item))
          );
        });
      }
    } catch (error) {
      console.error('Error picking photo:', error);
      setAlertConfig(
        showErrorAlert({
          title: t('postListing.photoFailedTitle'),
          message: t('postListing.photoFailedBody'),
          onConfirm: () => setAlertConfig(null),
        })
      );
    } finally {
      setPickingIndex(null);
    }
    if (index === 0 && pickedUri && !isEdit && !draftCapture) {
      // Open the keyboard for price only once AI is done, so it does not jump while the photo is read.
      const focusPrice = () => {
        if (priceTextRef.current.trim() || holdFocusRef.current || TextInput.State?.currentlyFocusedInput?.()) return;
        revealField(priceAnchorRef, priceRef);
      };
      if (ai.limitReached) {
        setTimeout(focusPrice, 350);
      } else {
        ai.fill({ silent: true, photoUri: pickedUri, onlyEmpty: true }).then((result) => {
          if (result !== 'blocked' && result !== 'confirm') setTimeout(focusPrice, 250);
        });
      }
    }
  }, [requireCover, clearFieldError, revealField, priceAnchorRef, priceRef, ai, isEdit, mainPhoto, checkPostLimit, draftCapture, userShop]);

  const focusEmptyPrice = () =>
    setTimeout(() => {
      if (!priceTextRef.current.trim() && !holdFocusRef.current) revealField(priceAnchorRef, priceRef);
    }, 250);

  const answerAiCheck = (choice) => {
    ai.resolvePending(choice);
    if (choice === 'retake') {
      pickPhoto(0);
    } else if (choice === 'unsure') {
      revealField(titleAnchorRef, titleRef);
    } else {
      focusEmptyPrice();
    }
  };

  const pickVideo = async (index) => {
    setPickingIndex(index);
    try {
      const result = await recordListingVideo();
      if (!result) return;
      setPhotos((prev) =>
        assignVideoSlot(prev, {
          id: `${Date.now()}-${VIDEO_SLOT_INDEX}`,
          uri: result.uri,
          duration: result.duration,
          type: 'video',
        }),
      );
    } finally {
      setPickingIndex(null);
    }
  };

  const removePhoto = (index) => {
    // Details come from the cover, so a new post starts over without it.
    if (index === 0 && !isEdit && !draftCapture) {
      resetForm();
      return;
    }
    setPhotos((prev) => {
      const next = [...(prev || [])];
      next[index] = null;
      return next;
    });
  };

  const formDirty = Boolean(
    photos.some((item) => item?.uri) ||
      title.trim() ||
      description.trim() ||
      price.trim() ||
      originalPrice.trim() ||
      brand.trim() ||
      sku.trim() ||
      searchWords.length ||
      hasVariants
  );

  const resetForm = () => {
    Keyboard.dismiss();
    ai.reset();
    uploadedRef.current = null;
    setPhotos([]);
    setFieldErrors({});
    setTitle('');
    setDescription('');
    setSearchWords([]);
    categoryTouchedRef.current = false;
    setAiCategory(null);
    setShowAllCategories(false);
    setCategory((shopCategories?.length ? shopCategories : allCategories)[0]?.label || 'Mobiles');
    chipScrollRef.current?.scrollTo({ x: 0, animated: false });
    setCondition('New');
    setPrice('');
    setOriginalPrice('');
    setStock('1');
    setBrand('');
    setSku('');
    setIsOnSale(false);
    setHasVariants(false);
    setVariantOptions([]);
    setVariants([]);
    scrollRef.current?.scrollTo?.({ y: 0, animated: true });
  };

  const validateStep1 = () => {
    if (loadingShop) {
      Alert.alert(t('postListing.oneMomentTitle'), t('postListing.oneMomentBody'));
      return false;
    }
    if (!userShop) {
      Alert.alert(t('postListing.noShopTitle'), t('postListing.noShopBody'), [
        { text: t('postListing.cancel'), style: 'cancel' },
        { text: t('postListing.createShop'), onPress: () => navigation.navigate(ROUTES.CREATE_SHOP) },
      ]);
      return false;
    }
    if (!mainPhoto) {
      setFieldErrors((current) => ({ ...current, photo: t('postListing.coverRequired') }));
      Keyboard.dismiss();
      revealField(photoAnchorRef);
      return false;
    }
    return true;
  };

  const clearFieldError = (key) => {
    setFieldErrors((current) => (current[key] ? { ...current, [key]: '' } : current));
  };

  const revealField = (anchorRef, inputRef) => {
    const run = () => scrollFieldToTop(scrollRef, anchorRef);
    setTimeout(run, 50);
    setTimeout(run, 280);
    if (inputRef) setTimeout(() => inputRef.current?.focus?.(), 40);
  };

  const focusField = () => {
    setTimeout(() => revealFocusedInput(scrollRef), 120);
  };

  const publish = async () => {
    if (submitting) return;
    if (await checkPostLimit()) return;
    if (!validateStep1()) return;
    const next = {};
    if (!title.trim()) next.title = t('postListing.enterTitle');
    if (!price.trim()) next.price = t('postListing.enterPrice');
    else if (minPrice > 0 && Number(String(price).replace(/[^\d]/g, '')) < minPrice) next.price = t('postListing.minPrice', { min: minPrice });
    if (hasVariants) {
      const totalStock = variants.reduce((sum, variant) => sum + (Number(variant.stock) || 0), 0);
      if (!variants.length || totalStock < 1) next.variants = t('postListing.addVariantStock');
    } else if (!stock || Number(stock) < 1) {
      next.stock = t('postListing.enterStock');
    }
    setFieldErrors((current) => ({ ...current, title: '', price: '', stock: '', variants: '', ...next }));
    if (next.title) {
      revealField(titleAnchorRef, titleRef);
      return;
    }
    if (next.price) {
      revealField(priceAnchorRef, priceRef);
      return;
    }
    if (next.stock) {
      revealField(stockAnchorRef, stockRef);
      return;
    }
    if (next.variants) {
      Keyboard.dismiss();
      revealField(variantAnchorRef);
      return;
    }
    Keyboard.dismiss();
    if (isEdit) submitListing();
    else {
      repeatCheck.check({ title: title.trim(), category, price, photoUri: mainPhoto });
      setConfirmOpen(true);
    }
  };

  const submitListing = async () => {
    setConfirmOpen(false);
    if (scheduleAt && !isFutureSchedule(scheduleAt)) {
      setAlertConfig(
        showErrorAlert({
          title: t('scheduleListing.pastTitle'),
          message: t('scheduleListing.pastBody'),
          onConfirm: () => setAlertConfig(null),
        })
      );
      return;
    }
    setSubmitting(true);

    const localPhotos = photos.map((photo) => photo?.uri).filter(Boolean);
    const uploadKey = localPhotos.join('|');
    const uploaded = uploadedRef.current?.key === uploadKey
      ? uploadedRef.current.result
      : await uploadMediaUris(localPhotos, 'listings');
    if (!uploaded.error) uploadedRef.current = { key: uploadKey, result: uploaded };
    if (uploaded.error) {
      setSubmitting(false);
      setAlertConfig(
        uploaded.isSafetyBlock || uploaded.errorCode
          ? showImageSafetyAlert({
              code: uploaded.errorCode,
              message: uploaded.error,
              issues: uploaded.issues,
              onConfirm: () => setAlertConfig(null),
            })
          : showErrorAlert({
              title: t('postListing.uploadFailed'),
              message: uploaded.error,
              onConfirm: () => setAlertConfig(null),
            })
      );
      return;
    }

    const parsedBasePrice = Number(String(price).replace(/[^\d]/g, '')) || 0;
    const payload = {
      title: title.trim(),
      description: description.trim(),
      searchWords,
      price,
      category,
      condition,
      photos: uploaded.urls,
      ...(isEdit ? { markSold } : { sellerType: 'shop', shopId: selectedShopId }),
      brand: brand.trim(),
      sku: sku.trim(),
      originalPrice: originalPrice ? Number(originalPrice) : null,
      isOnSale,
      hasVariants,
      ...(imageFlag ? { imageFlag } : {}),
      aiPhotoKeys: draftReviewId ? draftPhotoKeysRef.current : ai.sessionPhotoKeys(),
      ...(repeatCheck.duplicate && !isEdit ? { confirmDuplicate: true } : {}),
      ...(canSchedule && (scheduleAt || isEdit) ? { scheduledAt: scheduleAt ? scheduleAt.toISOString() : null } : {}),
    };

    if (hasVariants) {
      payload.variantOptions = variantOptions;
      payload.variants = normalizeVariantsForApi(variants, parsedBasePrice);
    } else {
      payload.stock = Number(stock);
    }

    if (isEdit) {
      const { data: saved, error } = await api.updateListing(listingId, payload);
      setSubmitting(false);
      if (!error) ai.endSession({ remote: false });
      if (error) {
        setAlertConfig(
          showErrorAlert({
            title: t('postListing.couldNotSave'),
            message: error,
            onConfirm: () => setAlertConfig(null),
          })
        );
        return;
      }
      noteUserListedCategory(category);
      refreshUserCategoryRank({ force: true }).catch(() => {});
      if (saved?.moderation?.status === 'pending') {
        setAlertConfig(manualReviewAlert(saved.moderation.reason, () => navigation.goBack()));
        return;
      }
      navigation.goBack();
      return;
    }

    const { data, error } = await api.createListing(payload);

    setSubmitting(false);
    if (!error && data?.listing) {
      ai.endSession({ remote: false });
      if (draftReviewId) removeListingDraft(draftReviewId);
    }
    if (data?.code === 'POSSIBLE_DUPLICATE' && data.existing) {
      repeatCheck.show(data.existing);
      setConfirmOpen(true);
      return;
    }
    if (data?.code === 'DAILY_LISTING_LIMIT') {
      if (data.quota) setQuota(data.quota);
      Keyboard.dismiss();
      setLimitModal(true);
      return;
    }
    if (error) {
      const isProhibited = /prohibited|weapon|gun|restricted/i.test(String(error));
      setAlertConfig(
        showErrorAlert({
          title: isProhibited ? t('postListing.productNotAllowed') : t('postListing.couldNotPostProduct'),
          message: isProhibited
            ? `${error}\n\n${t('postListing.prohibitedNote')}`
            : error,
          onConfirm: () => setAlertConfig(null),
        })
      );
      return;
    }
    noteUserListedCategory(category);
    refreshUserCategoryRank({ force: true }).catch(() => {});
    reloadQuota();
    if (data.listing?.status === 'scheduled') {
      const openScheduled = () => {
        setAlertConfig(null);
        navigation.reset({
          index: 1,
          routes: [
            { name: ROUTES.MAIN_TABS, params: { screen: ROUTES.HOME } },
            { name: ROUTES.MY_LISTINGS, params: { initialTab: 'scheduled' } },
          ],
        });
      };
      setAlertConfig({
        ...showSuccessAlert({
          title: t('scheduleListing.scheduledTitle'),
          message: t('scheduleListing.scheduledBody', { when: formatScheduleTime(data.listing.scheduledAt) }),
          onConfirm: openScheduled,
        }),
        onClose: openScheduled,
      });
      return;
    }
    const inReview = data.moderation?.status === 'pending' || data.listing?.status === 'pending';
    const openMyListings = () =>
      navigation.reset({
        index: 1,
        routes: [
          { name: ROUTES.MAIN_TABS, params: { screen: ROUTES.HOME } },
          { name: ROUTES.MY_LISTINGS, params: { initialTab: inReview ? 'pending' : 'active' } },
        ],
      });
    if (data.moderation?.status === 'pending') {
      setAlertConfig(manualReviewAlert(data.moderation.reason, openMyListings));
      return;
    }
    setAlertConfig(
      postedAlert(inReview, openMyListings, {
        title: payload.title,
        price: payload.price,
        photo: mainPhoto ? resolveMediaUrl(mainPhoto) : null,
      })
    );
  };

  const postedAlert = (inReview, onDone, listing) => {
    const done = () => {
      setAlertConfig(null);
      onDone();
    };
    return {
      live: true,
      inReview,
      listing,
      title: inReview ? t('postListing.sentForReview') : t('postListing.productLive'),
      message: inReview
        ? t('postListing.reviewMessage')
        : t('postListing.liveMessage'),
      onClose: done,
    };
  };

  const toggleDraftMode = (on) => {
    if (!canUseDraftMode) return;
    setDraftMode(on);
    writeDraftMode(on);
    setFieldErrors({});
  };

  const queueDraftAndReset = async (draftMeta = {}) => {
    await waitForDraftWatermarks();
    const uris = photosRef.current
      .map((item) => (item?.uri ? markedPhotosRef.current[item.uri] || item.uri : ''))
      .filter(Boolean);
    if (!uris.length) {
      setFieldErrors((current) => ({ ...current, photo: t('shopDraft.needCover') }));
      return;
    }
    if (!draftHasPrice({ price: draftMeta.price })) {
      setFieldErrors((current) => ({ ...current, price: t('shopDraft.needPriceNext') }));
      return;
    }
    enqueueListingDraft({
      photoUris: uris,
      shopId: selectedShopId,
      price: draftMeta.price,
      stock: draftMeta.stock,
    });
    startListingDraftWorker();
    markedPhotosRef.current = {};
    setPhotos([]);
    setFieldErrors({});
    setPickingIndex(null);
  };

  const handleDelete = () => {
    if (!listingId) return;
    Alert.alert(t('postListing.deleteProductTitle'), t('postListing.deleteProductBody'), [
      { text: t('postListing.cancel'), style: 'cancel' },
      {
        text: t('postListing.delete'),
        style: 'destructive',
        onPress: async () => {
          const { error } = await api.deleteListing(listingId);
          if (error) {
            Alert.alert(t('postListing.couldNotDelete'), error);
            return;
          }
          navigation.goBack();
        },
      },
    ]);
  };

  if (!colors) return null;

  return (
    <View style={styles.root}>
      <ShopWatermarkCanvas />
      <ThemeStatusBar variant="header" />
      <CompactHeader
        insets={insets}
        onBack={handleBack}
        colors={colors}
        styles={styles}
        title={isEdit ? t('postListing.headerEditProduct') : t('postListing.headerSellProduct')}
      />

      <View style={styles.flex}>
        <FormScroll
          ref={scrollRef}
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 12 }]}
        >
          {loadingShop && !userShop ? (
            <View style={styles.shopInfoCard}>
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={styles.shopInfoText} numberOfLines={1}>{t('postListing.loadingShop')}</Text>
            </View>
          ) : userShop ? (
            <View style={styles.shopInfoCard}>
              <Icon name="storefront" size={16} color={colors.icon} />
              <Text style={styles.shopInfoText} numberOfLines={1}>
                {userShop.name}
              </Text>
            </View>
          ) : (
            <Pressable
              style={styles.shopMissingCard}
              onPress={() => navigation.navigate(ROUTES.CREATE_SHOP)}
            >
              <Icon name="alert-circle-outline" size={16} color={colors.warning} />
              <Text style={styles.shopMissingText}>{t('postListing.createShopFirst')}</Text>
              <Icon name="chevron-forward" size={16} color={colors.textSecondary} />
            </Pressable>
          )}
          {!isEdit ? (
            <PostQuotaBanner quota={quota} onUpgrade={() => navigation.navigate(ROUTES.SUBSCRIPTION)} />
          ) : null}

          {canUseDraftMode ? (
            <Pressable style={styles.bulkImportBtn} onPress={() => navigation.navigate(ROUTES.SHOP_BULK_IMPORT)}>
              <Icon name="cloud-upload-outline" size={18} color={colors.primary} />
              <View style={styles.draftSwitchCopy}>
                <Text style={styles.draftSwitchTitle}>{t('shopBulk.entry')}</Text>
                <Text style={styles.draftSwitchHint}>{t('shopBulk.entryHint')}</Text>
              </View>
              <Icon name="chevron-forward" size={16} color={colors.textSecondary} />
            </Pressable>
          ) : null}

          {canUseDraftMode ? (
            <View style={styles.draftSwitchRow}>
              <View style={styles.draftSwitchCopy}>
                <Text style={styles.draftSwitchTitle}>{t('shopDraft.switch')}</Text>
                <Text style={styles.draftSwitchHint}>{t('shopDraft.switchHint')}</Text>
              </View>
              <Switch
                value={draftMode}
                onValueChange={toggleDraftMode}
                trackColor={{ false: colors.border, true: colors.primary }}
                thumbColor={colors.surface}
              />
            </View>
          ) : null}

          {draftReviewId ? (
            <View style={styles.draftReviewBanner}>
              <Icon name="checkmark-circle-outline" size={16} color={colors.primary} />
              <Text style={styles.draftReviewText}>{t('shopDraft.reviewBanner')}</Text>
            </View>
          ) : null}

          {draftCapture ? (
            <ShopDraftCapture
              photos={photos}
              pickingIndex={pickingIndex}
              photoError={fieldErrors.photo}
              draftCount={draftCount}
              onPick={pickPhoto}
              onRemove={removePhoto}
              onNext={queueDraftAndReset}
              onOpenDrafts={() => navigation.navigate(ROUTES.SHOP_DRAFTS)}
            />
          ) : (
          <>
          <View style={styles.sectionHeaderRow}>
            <View style={styles.sectionTitleRow}>
              <Text style={styles.sectionTitle}>{t('postListing.photos')}</Text>
              {!isEdit && formDirty ? (
                <Pressable onPress={resetForm} hitSlop={10}>
                  <Text style={styles.clearText}>{t('postListing.clear')}</Text>
                </Pressable>
              ) : null}
            </View>
            <View style={styles.mediaCountRow}>
              <AiFillButton filling={ai.filling} onPress={() => ai.fill({ photoUri: mainPhoto })} />
            </View>
          </View>
          <AiFillNotice filling={ai.filling} error={ai.error} />

          <View ref={photoAnchorRef} collapsable={false}>
          <View style={styles.photoRow}>
            <Pressable
              style={[
                styles.photoSlot,
                styles.photoSlotCover,
                fieldErrors.photo && styles.photoSlotCoverError,
              ]}
              onPress={() => {
                console.log('Cover photo pressed, hasPhoto:', !!mainPhoto);
                pickPhoto(0);
              }}
              disabled={pickingIndex === 0}
            >
              {mainPhoto ? (
                <>
                  <Image source={{ uri: resolveMediaUrl(mainPhoto) }} style={styles.slotImage} />
                  <View style={styles.coverBadge} pointerEvents="none">
                    <Text style={styles.coverBadgeText}>{t('postListing.cover')}</Text>
                  </View>
                  <Pressable style={styles.removeBadge} onPress={() => removePhoto(0)} hitSlop={6}>
                    <Icon name="close" size={12} color="#fff" />
                  </Pressable>
                </>
              ) : pickingIndex === 0 ? (
                <ActivityIndicator color={colors.primary} />
              ) : (
                <>
                  <Icon name="camera" size={20} color={colors.icon} />
                  <Text style={styles.slotLabel}>{t('postListing.cover')}</Text>
                </>
              )}
            </Pressable>

            {Array.from({ length: EXTRA_PHOTO_SLOTS + 1 }).map((_, index) => {
              const isVideoSlot = index === EXTRA_PHOTO_SLOTS;
              const photo = extraPhotos[index];
              const slotIndex = index + 1;
              const loading = pickingIndex === slotIndex;
              return (
                <View key={index} style={[styles.photoSlot, isVideoSlot && styles.photoSlotVideo]}>
                  {photo?.uri ? (
                    <>
                      {photo.type === 'video' ? (
                        <View style={styles.videoFill}>
                          <Icon name="play" size={16} color="#fff" />
                        </View>
                      ) : (
                        <Image source={{ uri: resolveMediaUrl(photo.uri) }} style={styles.slotImage} />
                      )}
                      <Pressable
                        style={styles.removeBadge}
                        onPress={() => removePhoto(slotIndex)}
                        hitSlop={6}
                      >
                        <Icon name="close" size={11} color="#fff" />
                      </Pressable>
                    </>
                  ) : loading ? (
                    <ActivityIndicator size="small" color={isVideoSlot ? '#E53935' : colors.primary} />
                  ) : isVideoSlot ? (
                    <Pressable
                      style={styles.slotFill}
                      onPress={() => {
                        if (videoCount >= MAX_LISTING_VIDEOS) {
                          setAlertConfig(
                            showErrorAlert({
                              title: t('postListing.videoLimitTitle'),
                              message: t('postListing.videoLimitBody', { count: MAX_LISTING_VIDEOS }),
                              onConfirm: () => setAlertConfig(null),
                            })
                          );
                          return;
                        }
                        if (!requireCover()) return;
                        pickVideo(slotIndex);
                      }}
                    >
                      <Icon name="videocam" size={16} color="#E53935" />
                      <Text style={styles.videoLabel}>{t('postListing.videoSeconds', { count: MAX_VIDEO_DURATION_SEC })}</Text>
                    </Pressable>
                  ) : (
                    <Pressable style={styles.slotFill} onPress={() => pickPhoto(slotIndex)}>
                      <Icon name="add" size={18} color={colors.icon} />
                    </Pressable>
                  )}
                </View>
              );
            })}
          </View>
          {fieldErrors.photo ? <Text style={styles.fieldError}>{fieldErrors.photo}</Text> : null}
          </View>

          <View style={styles.pairRow}>
            <View style={styles.pairGrow}>
              <FloatingField
                label={t('postListing.productTitle')}
                value={title}
                onChangeText={(text) => {
                  setTitle(text);
                  clearFieldError('title');
                }}
                placeholder={t('postListing.productName')}
                colors={colors}
                styles={styles}
                inputRef={titleRef}
                anchorRef={titleAnchorRef}
                error={fieldErrors.title}
                onFocus={focusField}
              />
            </View>
            <View style={styles.pairPrice}>
              <FloatingField
                label={t('postListing.priceNpr')}
                value={price}
                onChangeText={(text) => {
                  setPrice(text);
                  clearFieldError('price');
                }}
                placeholder={t('postListing.price')}
                keyboardType="numeric"
                colors={colors}
                styles={styles}
                inputRef={priceRef}
                anchorRef={priceAnchorRef}
                error={fieldErrors.price}
                onFocus={focusField}
              />
            </View>
          </View>
          {priceRange?.overall ? (
            <View style={styles.priceRangeCard}>
              <Text style={styles.priceRangeTitle}>{t('shopPrice.rangeTitle')}</Text>
              {ai.aiPrice ? (
                <Text style={styles.priceRangeLine}>{t('shopPrice.aiSuggest', { price: ai.aiPrice })}</Text>
              ) : null}
              <Text style={styles.priceRangeLine}>
                {t('shopPrice.overall', {
                  low: priceRange.overall.low,
                  high: priceRange.overall.high,
                  count: priceRange.count,
                })}
              </Text>
              {(priceRange.cities || []).filter((row) => !row.here).slice(0, 4).map((row) => (
                <Text key={row.city} style={styles.priceRangeCity}>
                  {t('shopPrice.city', { city: row.city, low: row.low, high: row.high, count: row.count })}
                </Text>
              ))}
            </View>
          ) : null}

          <FloatingField
            label={t('postListing.description')}
            value={description}
            onChangeText={setDescription}
            placeholder={t('postListing.descProductPlaceholder')}
            multiline
            colors={colors}
            styles={styles}
            inputRef={descRef}
            anchorRef={descAnchorRef}
            onFocus={focusField}
          />

          <Text style={styles.fieldLabel}>{t('postListing.category')}</Text>
          {shopCategoriesLoading && !shopCategories ? (
            <View style={styles.categoryHintRow}>
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={styles.categoryHint}>{t('postListing.findingCategories')}</Text>
            </View>
          ) : null}
          <ScrollView
            ref={chipScrollRef}
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            style={styles.chipScroll}
            contentContainerStyle={styles.chipScrollContent}
          >
            {categories.map((cat) => {
              const categoryColor = cat.color || colors.primary;
              const active = category === cat.label;
              return (
                <Pressable
                  key={cat.label}
                  style={[
                    styles.categoryChip,
                    active && styles.categoryChipActive,
                    active && { backgroundColor: categoryColor, borderColor: categoryColor },
                  ]}
                  onPress={() => {
                    categoryTouchedRef.current = true;
                    setCategory(cat.label);
                  }}
                >
                  {cat.imageUrl ? (
                    <Image source={{ uri: cat.imageUrl }} style={styles.catIcon} />
                  ) : (
                    <Icon
                      name={cat.icon}
                      size={13}
                      color={active ? colors.onPrimary : colors.textSecondary}
                    />
                  )}
                  <Text style={[styles.categoryChipText, active && styles.categoryChipTextActive]}>
                    {cat.label}
                  </Text>
                </Pressable>
              );
            })}
            {shopCategories?.length ? (
              <Pressable
                style={styles.categoryChip}
                onPress={() => setShowAllCategories((value) => !value)}
              >
                <Icon
                  name={showAllCategories ? 'remove' : 'add'}
                  size={13}
                  color={colors.textSecondary}
                />
                <Text style={styles.categoryChipText}>
                  {showAllCategories ? t('postListing.storeOnly') : t('postListing.more')}
                </Text>
              </Pressable>
            ) : null}
          </ScrollView>

          <View style={styles.pairRow}>
            <View style={[styles.pairGrow, styles.floatingWrap]}>
              <Text style={styles.floatingLabel}>{t('postListing.condition')}</Text>
              <View style={styles.segmentRow}>
                {CONDITIONS.map((cond) => {
                  const active = condition === cond;
                  return (
                    <Pressable
                      key={cond}
                      style={[styles.segment, active && styles.segmentActive]}
                      onPress={() => setCondition(cond)}
                    >
                      <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                        {t(`postListing.conditions.${cond}`)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
            {!hasVariants ? (
              <View style={styles.pairPrice}>
                <FloatingField
                  label={t('postListing.stock')}
                  value={stock}
                  onChangeText={(text) => {
                    setStock(text);
                    clearFieldError('stock');
                  }}
                  placeholder={t('postListing.qty')}
                  keyboardType="numeric"
                  colors={colors}
                  styles={styles}
                  inputRef={stockRef}
                  anchorRef={stockAnchorRef}
                  error={fieldErrors.stock}
                  onFocus={focusField}
                />
              </View>
            ) : null}
          </View>

          <View ref={variantAnchorRef} collapsable={false}>
          <VariantEditor
            category={category}
            basePrice={price}
            enabled={hasVariants}
            onToggleEnabled={(value) => {
              setHasVariants(value);
              if (!value) {
                setVariantOptions([]);
                setVariants([]);
              }
            }}
            variantOptions={variantOptions}
            onChangeVariantOptions={setVariantOptions}
            variants={variants}
            onChangeVariants={(next) => {
              setVariants(next);
              clearFieldError('variants');
            }}
            colors={colors}
            styles={styles}
          />
          {fieldErrors.variants ? <Text style={styles.fieldError}>{fieldErrors.variants}</Text> : null}
          </View>

          <View style={styles.priceRow}>
            <View style={styles.priceCol}>
              <FloatingField
                label={t('postListing.originalPrice')}
                value={originalPrice}
                onChangeText={setOriginalPrice}
                placeholder={t('postListing.optional')}
                keyboardType="numeric"
                colors={colors}
                styles={styles}
                anchorRef={originalAnchorRef}
                onFocus={focusField}
              />
            </View>
            <View style={styles.priceCol}>
              <FloatingField
                label={t('postListing.brand')}
                value={brand}
                onChangeText={setBrand}
                placeholder={t('postListing.optional')}
                colors={colors}
                styles={styles}
                inputRef={brandRef}
                anchorRef={brandAnchorRef}
                onFocus={focusField}
              />
            </View>
          </View>

          <View style={styles.pairRow}>
            <View style={styles.pairGrow}>
              <FloatingField
                label={t('postListing.sku')}
                value={sku}
                onChangeText={setSku}
                placeholder={t('postListing.optional')}
                colors={colors}
                styles={styles}
                inputRef={skuRef}
                anchorRef={skuAnchorRef}
                onFocus={focusField}
              />
            </View>
            <View style={[styles.pairPrice, styles.floatingWrap]}>
              <Text style={styles.floatingLabel}>{t('postListing.onSale')}</Text>
              <View style={styles.switchBox}>
                <Switch
                  value={isOnSale}
                  onValueChange={setIsOnSale}
                  trackColor={{ false: colors.border, true: colors.primary }}
                  thumbColor={colors.surface}
                  style={styles.switchSmall}
                />
              </View>
            </View>
          </View>

          {canSchedule ? (
            <ScheduleListingPicker value={scheduleAt} onChange={setScheduleAt} editing={isEdit} />
          ) : null}

          {isEdit ? (
            <View style={styles.editActions}>
              <View style={styles.soldRow}>
                <Text style={styles.toggleLabel}>{t('postListing.markSold')}</Text>
                <Switch
                  value={markSold}
                  onValueChange={setMarkSold}
                  trackColor={{ false: colors.border, true: colors.primary }}
                  thumbColor={colors.surface}
                />
              </View>
              <Pressable style={styles.deleteBtn} onPress={handleDelete} hitSlop={6}>
                <Icon name="trash-outline" size={15} color={FORM_ERROR_COLOR} />
                <Text style={styles.deleteText}>{t('postListing.delete')}</Text>
              </Pressable>
            </View>
          ) : null}

          <Pressable style={styles.continueBtn} onPress={publish} disabled={submitting}>
            {submitting ? (
              <ActivityIndicator color={colors.onPrimary} />
            ) : (
              <Text style={styles.continueBtnText}>{isEdit ? t('postListing.saveChanges') : draftReviewId ? (scheduleAt ? t('scheduleListing.scheduleBtn') : t('shopDraft.approve')) : scheduleAt ? t('scheduleListing.scheduleBtn') : t('postListing.publish')}</Text>
            )}
          </Pressable>
          </>
          )}
        </FormScroll>
      </View>

      <AlertModal
        visible={!!alertConfig && !alertConfig.live}
        onClose={() => setAlertConfig(null)}
        {...(alertConfig?.live ? {} : alertConfig || {})}
      />
      <ListingLiveModal visible={!!alertConfig?.live} {...(alertConfig?.live ? alertConfig : {})} />
      <AiItemCheckModal
        visible={!!ai.pending && !draftCapture}
        photo={ai.pending?.photoUri || null}
        suggestion={ai.pending?.suggestion}
        onChoose={answerAiCheck}
      />
      <ListingDetailsModal
        visible={detailsStep.open && !draftCapture}
        details={detailsStep.details}
        values={detailsStep.values}
        onChange={detailsStep.setValue}
        onSave={detailsStep.save}
        onSkip={detailsStep.skip}
      />
      <PublishConfirmModal
        visible={confirmOpen}
        photo={mainPhoto ? resolveMediaUrl(mainPhoto) : null}
        photoCount={photos.filter((photo) => photo?.uri).length}
        title={title.trim()}
        price={price}
        description={description.trim()}
        details={[
          { icon: 'pricetag-outline', label: t('postListing.category'), value: category },
          {
            icon: 'sparkles-outline',
            label: t('postListing.condition'),
            value: t(`postListing.conditions.${condition}`, { defaultValue: condition }),
          },
          {
            icon: 'cube-outline',
            label: t('postListing.stock'),
            value: String(hasVariants
              ? variants.reduce((sum, variant) => sum + (Number(variant.stock) || 0), 0)
              : Number(stock) || 0),
          },
          { icon: 'storefront-outline', label: t('postListing.brand'), value: brand.trim() },
          ...(scheduleAt
            ? [{ icon: 'calendar-outline', label: t('scheduleListing.goesLiveLabel'), value: formatScheduleTime(scheduleAt) }]
            : []),
        ]}
        onEdit={() => setConfirmOpen(false)}
        onConfirm={submitListing}
        duplicate={repeatCheck.duplicate}
        photoFlag={imageFlag}
        checking={repeatCheck.checking}
        onOpenDuplicate={() => {
          const existing = repeatCheck.duplicate;
          if (!existing) return;
          reopenConfirmRef.current = true;
          setConfirmOpen(false);
          openItemDetail(navigation, { listingId: existing.id || existing._id, item: existing });
        }}
        onSimilar={() => {
          reopenConfirmRef.current = true;
          setConfirmOpen(false);
          navigation.navigate(ROUTES.SIMILAR_PRODUCTS, {
            photoUri: mainPhoto,
            photoKey: analysedPhotoKey(mainPhoto),
            excludeId: isEdit ? listingId : undefined,
            title: title.trim(),
            category,
            description: description.trim(),
            price,
          });
        }}
      />
      <PostLimitModal
        visible={limitModal}
        quota={quota}
        onClose={() => setLimitModal(false)}
        onSeePlans={() => {
          setLimitModal(false);
          navigation.navigate(ROUTES.SUBSCRIPTION, { reason: 'limit' });
        }}
        onContact={() => {
          setLimitModal(false);
          navigation.navigate(ROUTES.CONTACT_US);
        }}
      />
    </View>
  );
}

const createStyles = (colors) => ({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  flex: { flex: 1 },
  header: {
    paddingHorizontal: 16,
    paddingBottom: 10,
    borderBottomLeftRadius: 16,
    borderBottomRightRadius: 16,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  headerSpacer: {
    width: 36,
    height: 36,
  },
  testerBtn: { width: 36, height: 36, borderRadius: 18 },
  headerTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: 17,
    fontWeight: '800',
    color: colors.onGradient,
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 8,
  },
  mediaCountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
    gap: 8,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.text,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  clearText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.danger,
  },
  shopInfoCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.surface,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: colors.border,
  },
  shopInfoText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    color: colors.text,
  },
  shopMissingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.surface,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 10,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: colors.border,
  },
  shopMissingText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
  },
  photoRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    marginBottom: 12,
  },
  photoSlot: {
    flex: 1,
    height: 68,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: colors.iconBackground,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoSlotCover: {
    flex: 1.35,
    height: 84,
  },
  photoSlotCoverError: {
    borderWidth: 2,
    borderColor: FORM_ERROR_COLOR,
    backgroundColor: 'rgba(229, 57, 53, 0.08)',
  },
  photoSlotVideo: {
    borderColor: 'rgba(229, 57, 53, 0.35)',
    backgroundColor: 'rgba(229, 57, 53, 0.06)',
  },
  videoFill: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoLabel: {
    fontSize: 9,
    fontWeight: '700',
    color: '#E53935',
  },
  slotImage: {
    width: '100%',
    height: '100%',
  },
  slotFill: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  slotLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.textSecondary,
    marginTop: 2,
  },
  coverBadge: {
    position: 'absolute',
    left: 4,
    bottom: 4,
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderRadius: 6,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  coverBadgeText: {
    color: '#fff',
    fontSize: 9,
    fontWeight: '700',
  },
  removeBadge: {
    position: 'absolute',
    top: 3,
    right: 3,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 3,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
    marginBottom: 6,
    marginTop: 2,
  },
  catIcon: {
    width: 14,
    height: 14,
    borderRadius: 3,
  },
  categoryHintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  categoryHint: {
    fontSize: 12,
    color: colors.textTertiary,
  },
  categoryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: colors.iconBackground,
    borderWidth: 1,
    borderColor: colors.border,
  },
  categoryChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  categoryChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  categoryChipTextActive: {
    color: colors.onPrimary,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 10,
  },
  pairRow: {
    flexDirection: 'row',
    gap: 8,
  },
  pairGrow: {
    flex: 1,
  },
  pairPrice: {
    width: 90,
    flexShrink: 0,
  },
  chipScroll: {
    marginHorizontal: -16,
    marginBottom: 10,
    flexGrow: 0,
  },
  chipScrollContent: {
    paddingHorizontal: 16,
    gap: 6,
  },
  switchBox: {
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  switchSmall: {
    transform: [{ scaleX: 0.9 }, { scaleY: 0.9 }],
  },
  segmentRow: {
    flexDirection: 'row',
    gap: 6,
  },
  segment: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    height: 40,
    borderRadius: 10,
    backgroundColor: colors.iconBackground,
    borderWidth: 1,
    borderColor: colors.border,
  },
  segmentActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  segmentText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  segmentTextActive: {
    color: colors.onPrimary,
  },
  priceRow: {
    flexDirection: 'row',
    gap: 8,
  },
  priceCol: {
    flex: 1,
  },
  editActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
    marginBottom: 6,
  },
  soldRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 40,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  deleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 40,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(229, 57, 53, 0.4)',
    backgroundColor: 'rgba(229, 57, 53, 0.08)',
  },
  deleteText: {
    fontSize: 13,
    fontWeight: '700',
    color: FORM_ERROR_COLOR,
  },
  toggleLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text,
  },
  ...formFieldStyles(colors),
  bulkImportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    marginBottom: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  priceRangeCard: {
    marginTop: -4,
    marginBottom: 10,
    padding: 10,
    borderRadius: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 2,
  },
  priceRangeTitle: { fontSize: 12, fontWeight: '800', color: colors.text },
  priceRangeLine: { fontSize: 12, color: colors.textSecondary },
  priceRangeCity: { fontSize: 12, color: colors.text },
  draftSwitchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  draftSwitchCopy: { flex: 1 },
  draftSwitchTitle: { fontSize: 14, fontWeight: '800', color: colors.text },
  draftSwitchHint: { marginTop: 2, fontSize: 12, lineHeight: 17, color: colors.textSecondary },
  draftReviewBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 12,
    backgroundColor: `${colors.primary}14`,
  },
  draftReviewText: { flex: 1, fontSize: 12.5, fontWeight: '700', color: colors.text },
  continueBtn: {
    marginTop: 6,
    backgroundColor: colors.primary,
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
  },
  continueBtnText: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.onPrimary,
  },
  variantCard: {
    marginBottom: 10,
    backgroundColor: colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
  },
  variantToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  variantToggleCopy: {
    flex: 1,
  },
  variantTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.text,
  },
  variantHint: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  variantOptionBlock: {
    marginTop: 12,
  },
  variantValueChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
  },
  variantValueChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.text,
  },
  optionInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  optionInput: { ...formInputStyle(colors), flex: 1 },
  optionAddBtn: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary },
  suggestionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
  },
  suggestionChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },
  suggestionChipActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft || `${colors.primary}18`,
  },
  suggestionChipText: {
    fontSize: 11,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  suggestionChipTextActive: {
    color: colors.primary,
  },
  generateBtn: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft || `${colors.primary}18`,
  },
  generateBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primary,
  },
  variantRowsWrap: {
    marginTop: 12,
    gap: 8,
  },
  variantRowsHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  variantRowsTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.text,
  },
  variantRowsMeta: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  variantRow: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 10,
    backgroundColor: colors.background,
  },
  variantRowLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 8,
  },
  variantRowFields: {
    flexDirection: 'row',
    gap: 8,
  },
  variantFieldCol: {
    width: 88,
  },
  variantFieldColWide: {
    flex: 1,
  },
  variantFieldLabel: { ...formLabelStyle(colors), fontSize: 11 },
  variantFieldInput: formInputStyle(colors),
  variantEmptyText: {
    marginTop: 10,
    fontSize: 12,
    color: colors.textSecondary,
  },
});
