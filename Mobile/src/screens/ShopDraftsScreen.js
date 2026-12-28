import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { LinearGradient } from 'expo-linear-gradient';
import Icon from '../components/Icon';
import EmptyState from '../components/EmptyState';
import ScheduleListingPicker, { formatScheduleTime, isFutureSchedule } from '../components/ScheduleListingPicker';
import SearchWordsField from '../components/SearchWordsField';
import { api } from '../services/api';
import { draftFormReady, draftHasPrice, publishShopDraft } from '../services/publishShopDraft';
import {
  draftNeedsAiFill,
  refillListingDraft,
  refillMissingListingDrafts,
  startListingDraftWorker,
} from '../services/listingDraftWorker';
import { useCategories } from '../utils/categories';
import { resolveMediaUrl } from '../utils/listing';
import {
  applyScheduleToDrafts,
  attachDraftPhotos,
  getListingDraft,
  loadListingDrafts,
  removeListingDraft,
  subscribeListingDrafts,
  updateListingDraft,
} from '../utils/listingDrafts';
import { pickListingPhoto } from '../utils/listingPhotos';
import ShopWatermarkCanvas from '../components/ShopWatermarkCanvas';
import { maybeWatermarkDraftPhoto } from '../utils/shopPhotoWatermark';
import { descriptionWithSpecs, specsFromDescription } from '../utils/listingDetails';
import { useTheme, useThemedStyles, ThemeStatusBar } from '../theme';
import { useIsOnline } from '../services/connectivity';

const CONDITIONS = ['New', 'Good', 'Fair'];

function statusLabel(status, t, online = true) {
  if (status === 'ready') return t('shopDraft.statusReady');
  if (status === 'filling') return t('shopDraft.statusFilling');
  if (status === 'failed') return t('shopDraft.statusFailed');
  if (!online) return t('shopDraft.statusOffline');
  return t('shopDraft.statusQueued');
}

function isPending(status) {
  return status === 'queued' || status === 'filling';
}

function emptyForm(form) {
  return {
    title: form?.title || '',
    description: form?.description || '',
    specs: form?.specs || specsFromDescription(form?.description),
    searchWords: Array.isArray(form?.searchWords) ? form.searchWords : [],
    category: form?.category || '',
    condition: CONDITIONS.includes(form?.condition) ? form.condition : 'New',
    price: form?.price != null ? String(form.price) : '',
    stock: form?.stock != null && String(form.stock) !== '' ? String(form.stock) : '',
    brand: form?.brand || '',
    sku: form?.sku || '',
    originalPrice: form?.originalPrice != null && String(form.originalPrice) !== '' ? String(form.originalPrice) : '',
    scheduledAt: form?.scheduledAt || '',
  };
}

export default function ShopDraftsScreen({ navigation }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const [drafts, setDrafts] = useState([]);
  const [openId, setOpenId] = useState(null);
  const [edits, setEdits] = useState({});
  const [savingId, setSavingId] = useState('');
  const [publishingId, setPublishingId] = useState('');
  const [publishingAll, setPublishingAll] = useState(false);
  const [shopId, setShopId] = useState(null);
  const [shop, setShop] = useState(null);
  const [bulkSchedule, setBulkSchedule] = useState(null);
  const [applyingSchedule, setApplyingSchedule] = useState(false);
  const [refillingId, setRefillingId] = useState('');
  const [refillingAll, setRefillingAll] = useState(false);
  const saveTimers = useRef({});
  const dirtyRef = useRef({});
  const online = useIsOnline();
  const categories = useCategories('product');

  useEffect(() => subscribeListingDrafts(setDrafts), []);

  useFocusEffect(
    useCallback(() => {
      loadListingDrafts().then(setDrafts);
      startListingDraftWorker();
      api.getMyShop().then(({ data }) => {
        if (data?.shop?._id) {
          setShopId(data.shop._id);
          setShop(data.shop);
        }
      });
    }, [])
  );

  const readyDrafts = useMemo(
    () => drafts.filter((draft) => !draft.checkNeeded && !isPending(draft.status) && draftFormReady(edits[draft.id] || draft.form) && Boolean(draft.photoUris?.length)),
    [drafts, edits]
  );

  const formOf = (draft) => {
    const saved = emptyForm(draft.form);
    const edit = edits[draft.id];
    const dirty = dirtyRef.current[draft.id];
    if (!edit || !dirty) return saved;
    const next = { ...saved };
    Object.keys(dirty).forEach((key) => {
      if (dirty[key] && edit[key] !== undefined) next[key] = edit[key];
    });
    return next;
  };

  const persistForm = useCallback(async (draft, form) => {
    const latest = getListingDraft(draft.id) || draft;
    const saved = emptyForm(latest.form);
    const dirty = dirtyRef.current[draft.id] || {};
    const merged = { ...saved };
    Object.keys(dirty).forEach((key) => {
      if (dirty[key] && form[key] !== undefined) merged[key] = form[key];
    });
    const nextStatus = isPending(latest.status)
      ? latest.status
      : draftFormReady(merged)
        ? 'ready'
        : latest.status === 'failed'
          ? 'failed'
          : latest.status;
    const nextForm = { ...merged, description: descriptionWithSpecs(merged.description, merged.specs) };
    await updateListingDraft(draft.id, { form: nextForm, status: nextStatus });
  }, []);

  const patchForm = (draft, key, value) => {
    dirtyRef.current[draft.id] = { ...(dirtyRef.current[draft.id] || {}), [key]: true };
    const next = { ...formOf(draft), [key]: value };
    setEdits((current) => ({ ...current, [draft.id]: next }));
    clearTimeout(saveTimers.current[draft.id]);
    saveTimers.current[draft.id] = setTimeout(() => {
      persistForm(draft, next);
    }, 350);
  };

  const saveDraft = async (draft) => {
    const form = formOf(draft);
    setSavingId(draft.id);
    clearTimeout(saveTimers.current[draft.id]);
    await persistForm(draft, form);
    if (draft.checkNeeded) await updateListingDraft(draft.id, { checkNeeded: false, checkReason: '' });
    setSavingId('');
  };

  const publishOne = async (draft) => {
    if (publishingId || publishingAll) return;
    if (isPending(draft.status)) {
      Alert.alert(t('shopDraft.waitForAi'));
      return;
    }
    await saveDraft(draft);
    const latest = { ...draft, form: formOf(draft) };
    if (!draftHasPrice(latest.form)) {
      Alert.alert(t('shopDraft.needPrice'));
      return;
    }
    if (latest.form.scheduledAt && !isFutureSchedule(latest.form.scheduledAt)) {
      Alert.alert(t('scheduleListing.pastTitle'), t('scheduleListing.pastBody'));
      return;
    }
    if (!draftFormReady(latest.form)) {
      Alert.alert(t('shopDraft.incomplete'));
      return;
    }
    setPublishingId(draft.id);
    const result = await publishShopDraft(draft.id, { shopId: shopId || draft.shopId });
    setPublishingId('');
    if (result.error) {
      Alert.alert(t('postListing.couldNotPostProduct'), result.error);
      return;
    }
    setEdits((current) => {
      const next = { ...current };
      delete next[draft.id];
      return next;
    });
    if (openId === draft.id) setOpenId(null);
  };

  const publishAll = async () => {
    if (publishingAll || publishingId) return;
    const targets = drafts.filter((draft) => !draft.checkNeeded && !isPending(draft.status) && draftFormReady(formOf(draft)) && Boolean(draft.photoUris?.length));
    if (!targets.length) {
      Alert.alert(t('shopDraft.noneReady'));
      return;
    }
    setPublishingAll(true);
    let posted = 0;
    let failed = 0;
    for (const draft of targets) {
      await persistForm(draft, formOf(draft));
      const result = await publishShopDraft(draft.id, { shopId: shopId || draft.shopId });
      if (result.code === 'DAILY_LISTING_LIMIT') {
        failed += 1;
        Alert.alert(t('postQuota.limitReached'), result.error);
        break;
      }
      if (result.error) failed += 1;
      else posted += 1;
    }
    setPublishingAll(false);
    Alert.alert(t('shopDraft.publishAllDoneTitle'), t('shopDraft.publishAllDoneBody', { posted, failed }));
  };

  const refillOne = async (draft) => {
    if (refillingId || refillingAll) return;
    if (!online) {
      Alert.alert(t('shopDraft.offlineSaving'));
      return;
    }
    if (!draft.photoUris?.length) {
      Alert.alert(t('shopDraft.fillNeedPhoto'));
      return;
    }
    if (isPending(draft.status)) {
      Alert.alert(t('shopDraft.waitForAi'));
      return;
    }
    await persistForm(draft, formOf(draft));
    setRefillingId(draft.id);
    const result = await refillListingDraft(draft.id);
    setRefillingId('');
    dirtyRef.current[draft.id] = {};
    setEdits((current) => {
      const next = { ...current };
      delete next[draft.id];
      return next;
    });
    if (result.error === 'offline') Alert.alert(t('shopDraft.offlineSaving'));
    else if (result.missing?.length) Alert.alert(t('shopDraft.fillMissingLeft'));
    else Alert.alert(t('shopDraft.fillMissingDone'));
  };

  const refillAllMissing = async () => {
    if (refillingAll || refillingId) return;
    if (!online) {
      Alert.alert(t('shopDraft.offlineSaving'));
      return;
    }
    const targets = drafts.filter((draft) => !isPending(draft.status) && draftNeedsAiFill(draft));
    if (!targets.length) {
      Alert.alert(t('shopDraft.fillMissingNone'));
      return;
    }
    for (const draft of targets) {
      await persistForm(draft, formOf(draft));
    }
    setRefillingAll(true);
    const result = await refillMissingListingDrafts();
    setRefillingAll(false);
    dirtyRef.current = {};
    setEdits({});
    if (result.error === 'offline') {
      Alert.alert(t('shopDraft.offlineSaving'));
      return;
    }
    Alert.alert(
      t('shopDraft.fillAllDoneTitle'),
      t('shopDraft.fillAllDoneBody', { filled: result.filled || 0, failed: result.failed || 0, checked: result.checked || 0 })
    );
  };

  const applyBulkSchedule = async () => {
    if (applyingSchedule || !drafts.length) return;
    if (bulkSchedule && !isFutureSchedule(bulkSchedule)) {
      Alert.alert(t('scheduleListing.pastTitle'), t('scheduleListing.pastBody'));
      return;
    }
    setApplyingSchedule(true);
    await applyScheduleToDrafts(
      drafts.map((draft) => draft.id),
      bulkSchedule ? bulkSchedule.toISOString() : ''
    );
    const when = bulkSchedule ? bulkSchedule.toISOString() : '';
    setEdits((current) => {
      const next = { ...current };
      drafts.forEach((draft) => {
        next[draft.id] = { ...formOf(draft), scheduledAt: when };
      });
      return next;
    });
    setApplyingSchedule(false);
    Alert.alert(
      t('shopDraft.scheduleAllDoneTitle'),
      when ? t('shopDraft.scheduleAllDoneBody', { when: formatScheduleTime(when) }) : t('shopDraft.scheduleAllCleared')
    );
  };

  return (
    <View style={styles.root}>
      <ShopWatermarkCanvas />
      <ThemeStatusBar variant="header" />
      <LinearGradient
        colors={colors.gradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={[styles.header, { paddingTop: insets.top + 6 }]}
      >
        <Pressable onPress={() => navigation.goBack()} hitSlop={12} style={styles.backBtn}>
          <Icon name="chevron-back" size={22} color={colors.onGradient} />
        </Pressable>
        <Text style={styles.headerTitle}>{t('shopDraft.listTitle')}</Text>
        <View style={styles.backBtn} />
      </LinearGradient>

      {!online ? (
        <View style={styles.offlineNote}>
          <Icon name="cloud-offline" size={14} color={colors.textSecondary} />
          <Text style={styles.offlineText}>{t('shopDraft.offlineSaving')}</Text>
        </View>
      ) : null}

      {drafts.length === 0 ? (
        <EmptyState
          compact
          icon="albums-outline"
          title={t('shopDraft.emptyTitle')}
          body={t('shopDraft.emptyBody')}
          buttonLabel={t('shopDraft.backToCapture')}
          onButtonPress={() => navigation.goBack()}
        />
      ) : (
        <ScrollView
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 20 }]}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.bulkSchedule}>
            <Text style={styles.bulkScheduleTitle}>{t('shopDraft.scheduleAllTitle')}</Text>
            <Text style={styles.waitText}>{t('shopDraft.scheduleAllHint')}</Text>
            <ScheduleListingPicker value={bulkSchedule} onChange={setBulkSchedule} />
            <Pressable style={styles.saveBtn} onPress={applyBulkSchedule} disabled={applyingSchedule}>
              {applyingSchedule ? (
                <ActivityIndicator color={colors.primary} />
              ) : (
                <Text style={styles.saveText}>{t('shopDraft.scheduleAllApply')}</Text>
              )}
            </Pressable>
          </View>

          <Pressable
            style={[styles.fillAllBtn, (refillingAll || !online) && styles.btnOff]}
            onPress={refillAllMissing}
            disabled={refillingAll || Boolean(refillingId) || !online}
          >
            {refillingAll ? (
              <ActivityIndicator color={colors.primary} />
            ) : (
              <>
                <Icon name="refresh" size={18} color={colors.primary} />
                <Text style={styles.fillAllText}>{t('shopDraft.fillAllMissing')}</Text>
              </>
            )}
          </Pressable>

          <Pressable
            style={[styles.publishAllBtn, (!readyDrafts.length || publishingAll) && styles.btnOff]}
            onPress={publishAll}
            disabled={!readyDrafts.length || publishingAll}
          >
            {publishingAll ? (
              <ActivityIndicator color={colors.onPrimary} />
            ) : (
              <>
                <Icon name="checkmark-done" size={18} color={colors.onPrimary} />
                <Text style={styles.publishAllText}>
                  {t('shopDraft.publishAll', { count: readyDrafts.length })}
                </Text>
              </>
            )}
          </Pressable>

          {[...drafts].sort((a, b) => Number(Boolean(b.checkNeeded)) - Number(Boolean(a.checkNeeded))).map((draft) => {
            const cover = draft.photoUris?.[0];
            const pending = isPending(draft.status);
            const open = openId === draft.id;
            const form = formOf(draft);
            const canPublish = !draft.checkNeeded && !pending && draftHasPrice(form) && draftFormReady(form) && Boolean(draft.photoUris?.length);
            const needsFill = draftNeedsAiFill(draft);
            return (
              <View
                key={draft.id}
                style={[
                  styles.card,
                  pending ? styles.cardPending : styles.cardReady,
                  draft.status === 'failed' && styles.cardFailed,
                ]}
              >
                <View style={styles.cardHead}>
                  <Pressable style={styles.cardHeadMain} onPress={() => setOpenId(open ? null : draft.id)}>
                    {cover ? (
                      <Image source={{ uri: resolveMediaUrl(cover) }} style={styles.thumb} />
                    ) : (
                      <View style={[styles.thumb, styles.thumbEmpty]}>
                        <Icon name="image-outline" size={20} color={colors.textMuted} />
                      </View>
                    )}
                    <View style={styles.copy}>
                      <Text style={styles.title} numberOfLines={1}>
                        {form.title || t('shopDraft.untitled')}
                      </Text>
                      <Text style={styles.meta} numberOfLines={1}>
                        {form.price
                          ? t('shopDraft.priceLine', { price: form.price })
                          : t('shopDraft.photosLine', { count: draft.photoUris?.length || 0 })}
                      </Text>
                      {form.scheduledAt ? (
                        <Text style={styles.meta} numberOfLines={1}>
                          {t('scheduleListing.goesLive', { when: formatScheduleTime(form.scheduledAt) })}
                        </Text>
                      ) : null}
                      {draft.checkNeeded ? (
                        <Text style={styles.meta}>{t('shopDraft.checkTag')}{draft.checkReason ? ` · ${draft.checkReason}` : ''}</Text>
                      ) : null}
                      <View style={styles.statusRow}>
                        {pending ? <ActivityIndicator size="small" color={colors.warning} /> : null}
                        <View style={[styles.pill, pending ? styles.pillPending : styles.pillReady, draft.status === 'failed' && styles.pillFailed]}>
                          <Text style={[styles.pillText, pending ? styles.pillTextPending : styles.pillTextReady]}>
                            {pending ? t('shopDraft.badgePending') : t('shopDraft.badgeReady')}
                          </Text>
                        </View>
                        <Text
                          style={[
                            styles.status,
                            draft.status === 'ready' && styles.statusReady,
                            draft.status === 'failed' && styles.statusFailed,
                            pending && styles.statusPending,
                          ]}
                        >
                          {statusLabel(draft.status, t, online)}
                        </Text>
                      </View>
                    </View>
                  </Pressable>
                  {needsFill && !pending ? (
                    <Pressable
                      onPress={() => refillOne(draft)}
                      hitSlop={8}
                      disabled={Boolean(refillingId) || refillingAll || !online}
                      style={styles.headRefresh}
                      accessibilityLabel={t('shopDraft.fillMissing')}
                    >
                      {refillingId === draft.id ? (
                        <ActivityIndicator size="small" color={colors.primary} />
                      ) : (
                        <Icon name="refresh" size={18} color={colors.primary} />
                      )}
                    </Pressable>
                  ) : null}
                  <Pressable onPress={() => setOpenId(open ? null : draft.id)} hitSlop={8}>
                    <Icon name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textMuted} />
                  </Pressable>
                </View>

                {open ? (
                  <View style={styles.form}>
                    <Field
                      label={t('postListing.priceNpr')}
                      value={form.price}
                      onChangeText={(text) => patchForm(draft, 'price', text.replace(/[^\d]/g, ''))}
                      keyboardType="numeric"
                      styles={styles}
                      colors={colors}
                    />
                    <Field
                      label={t('postListing.stock')}
                      value={form.stock}
                      onChangeText={(text) => patchForm(draft, 'stock', text.replace(/[^\d]/g, ''))}
                      keyboardType="numeric"
                      styles={styles}
                      colors={colors}
                    />
                    {!draft.photoUris?.length ? (
                      <Pressable
                        style={styles.saveBtn}
                        onPress={async () => {
                          const uri = await pickListingPhoto('main');
                          if (!uri) return;
                          const marked = await maybeWatermarkDraftPhoto(uri, shop);
                          await attachDraftPhotos(draft.id, [marked || uri]);
                          startListingDraftWorker();
                        }}
                      >
                        <Text style={styles.saveText}>{t('shopBulk.addPhotos')}</Text>
                      </Pressable>
                    ) : null}
                    {!draftHasPrice(form) ? <Text style={styles.waitText}>{t('shopDraft.needPrice')}</Text> : null}
                    <ScheduleListingPicker
                      value={form.scheduledAt ? new Date(form.scheduledAt) : null}
                      onChange={(date) => patchForm(draft, 'scheduledAt', date ? date.toISOString() : '')}
                    />
                    {pending ? <Text style={styles.waitText}>{t('shopDraft.waitForAi')}</Text> : null}
                    <Field
                      label={t('postListing.productTitle')}
                      value={form.title}
                      onChangeText={(text) => patchForm(draft, 'title', text)}
                      styles={styles}
                      colors={colors}
                    />
                    <Field
                      label={t('postListing.description')}
                      value={form.description}
                      onChangeText={(text) => patchForm(draft, 'description', text)}
                      multiline
                      styles={styles}
                      colors={colors}
                    />
                    <Field
                      label={t('shopDraft.specs')}
                      value={form.specs}
                      onChangeText={(text) => patchForm(draft, 'specs', text)}
                      multiline
                      styles={styles}
                      colors={colors}
                    />
                    <SearchWordsField
                      words={form.searchWords}
                      onChange={(words) => patchForm(draft, 'searchWords', words)}
                    />
                    <Text style={styles.fieldLabel}>{t('postListing.category')}</Text>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      keyboardShouldPersistTaps="handled"
                      contentContainerStyle={styles.chipScroll}
                    >
                      {(categories || []).map((cat) => {
                        const on = form.category === cat.label;
                        return (
                          <Pressable
                            key={cat.label}
                            style={[styles.condChip, on && styles.condChipOn]}
                            onPress={() => patchForm(draft, 'category', cat.label)}
                          >
                            <Text style={[styles.condText, on && styles.condTextOn]}>{cat.label}</Text>
                          </Pressable>
                        );
                      })}
                    </ScrollView>
                    {form.category && !(categories || []).some((cat) => cat.label === form.category) ? (
                      <Field
                        label={t('postListing.category')}
                        value={form.category}
                        onChangeText={(text) => patchForm(draft, 'category', text)}
                        styles={styles}
                        colors={colors}
                      />
                    ) : null}
                    <Text style={styles.fieldLabel}>{t('postListing.condition')}</Text>
                    <View style={styles.condRow}>
                      {CONDITIONS.map((cond) => {
                        const on = form.condition === cond;
                        return (
                          <Pressable
                            key={cond}
                            style={[styles.condChip, on && styles.condChipOn]}
                            onPress={() => patchForm(draft, 'condition', cond)}
                          >
                            <Text style={[styles.condText, on && styles.condTextOn]}>
                              {t(`postListing.conditions.${cond}`, { defaultValue: cond })}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                    <Field
                      label={t('postListing.originalPrice')}
                      value={form.originalPrice}
                      onChangeText={(text) => patchForm(draft, 'originalPrice', text.replace(/[^\d]/g, ''))}
                      keyboardType="numeric"
                      styles={styles}
                      colors={colors}
                    />
                    <Field
                      label={t('postListing.brand')}
                      value={form.brand}
                      onChangeText={(text) => patchForm(draft, 'brand', text)}
                      styles={styles}
                      colors={colors}
                    />
                    <Field
                      label={t('postListing.sku')}
                      value={form.sku}
                      onChangeText={(text) => patchForm(draft, 'sku', text)}
                      styles={styles}
                      colors={colors}
                    />
                    {needsFill && !pending ? (
                      <Pressable
                        style={styles.fillBtn}
                        onPress={() => refillOne(draft)}
                        disabled={Boolean(refillingId) || refillingAll || !online}
                      >
                        {refillingId === draft.id ? (
                          <ActivityIndicator color={colors.primary} />
                        ) : (
                          <>
                            <Icon name="refresh" size={16} color={colors.primary} />
                            <Text style={styles.saveText}>{t('shopDraft.fillMissing')}</Text>
                          </>
                        )}
                      </Pressable>
                    ) : null}
                    <Pressable style={styles.saveBtn} onPress={() => saveDraft(draft)} disabled={savingId === draft.id}>
                      {savingId === draft.id ? (
                        <ActivityIndicator color={colors.primary} />
                      ) : (
                        <Text style={styles.saveText}>{t('shopDraft.saveDraft')}</Text>
                      )}
                    </Pressable>

                    <View style={styles.cardActions}>
                      <Pressable
                        style={[styles.publishBtn, (!canPublish || publishingId === draft.id) && styles.btnOff]}
                        onPress={() => publishOne(draft)}
                        disabled={!canPublish || Boolean(publishingId) || publishingAll}
                      >
                        {publishingId === draft.id ? (
                          <ActivityIndicator color={colors.onPrimary} />
                        ) : (
                          <Text style={styles.publishText}>
                            {form.scheduledAt ? t('scheduleListing.scheduleBtn') : t('shopDraft.publishOne')}
                          </Text>
                        )}
                      </Pressable>
                      <Pressable onPress={() => removeListingDraft(draft.id)} hitSlop={8} style={styles.deleteBtn}>
                        <Icon name="trash-outline" size={16} color={colors.error} />
                      </Pressable>
                    </View>
                  </View>
                ) : (
                  <View style={styles.cardActions}>
                    <Pressable
                      style={[styles.publishBtn, (!canPublish || publishingId === draft.id) && styles.btnOff]}
                      onPress={() => publishOne(draft)}
                      disabled={!canPublish || Boolean(publishingId) || publishingAll}
                    >
                      {publishingId === draft.id ? (
                        <ActivityIndicator color={colors.onPrimary} />
                      ) : (
                        <Text style={styles.publishText}>
                          {form.scheduledAt ? t('scheduleListing.scheduleBtn') : t('shopDraft.publishOne')}
                        </Text>
                      )}
                    </Pressable>
                    <Pressable onPress={() => removeListingDraft(draft.id)} hitSlop={8} style={styles.deleteBtn}>
                      <Icon name="trash-outline" size={16} color={colors.error} />
                    </Pressable>
                  </View>
                )}
              </View>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}

function Field({ label, value, onChangeText, multiline, keyboardType, styles, colors }) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        multiline={multiline}
        keyboardType={keyboardType}
        placeholderTextColor={colors.textTertiary}
        style={[styles.input, multiline && styles.textarea]}
      />
    </View>
  );
}

const createStyles = (colors) => ({
  root: { flex: 1, backgroundColor: colors.background },
  header: {
    paddingHorizontal: 16,
    paddingBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomLeftRadius: 16,
    borderBottomRightRadius: 16,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  headerTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: 17,
    fontWeight: '800',
    color: colors.onGradient,
  },
  list: { padding: 16, gap: 10 },
  offlineNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginHorizontal: 16,
    marginTop: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  offlineText: { flex: 1, fontSize: 12, lineHeight: 16, fontWeight: '700', color: colors.textSecondary },
  bulkSchedule: {
    gap: 8,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  bulkScheduleTitle: { fontSize: 14, fontWeight: '800', color: colors.text },
  fillAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: colors.surface,
  },
  fillAllText: { fontSize: 14, fontWeight: '800', color: colors.primary },
  publishAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 46,
    borderRadius: 12,
    backgroundColor: colors.primary,
    marginBottom: 4,
  },
  publishAllText: { fontSize: 15, fontWeight: '800', color: colors.onPrimary },
  card: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 10,
    gap: 10,
    backgroundColor: colors.surface,
  },
  cardPending: {
    borderColor: colors.warning,
    backgroundColor: `${colors.warning}12`,
  },
  cardReady: {
    borderColor: colors.primary,
  },
  cardFailed: {
    borderColor: colors.error,
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardHeadMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  headRefresh: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: `${colors.primary}14`,
  },
  thumb: { width: 64, height: 64, borderRadius: 10, backgroundColor: colors.background },
  thumbEmpty: { alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, gap: 2 },
  title: { fontSize: 15, fontWeight: '800', color: colors.text },
  meta: { fontSize: 12, color: colors.textSecondary },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2, flexWrap: 'wrap' },
  status: { fontSize: 12, fontWeight: '700', color: colors.textMuted },
  statusReady: { color: colors.success || colors.primary },
  statusFailed: { color: colors.error },
  statusPending: { color: colors.warning },
  pill: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8 },
  pillPending: { backgroundColor: `${colors.warning}22` },
  pillReady: { backgroundColor: `${colors.primary}18` },
  pillFailed: { backgroundColor: `${colors.error}18` },
  pillText: { fontSize: 10, fontWeight: '800' },
  pillTextPending: { color: colors.warning },
  pillTextReady: { color: colors.primary },
  form: { gap: 8, paddingTop: 4 },
  waitText: { fontSize: 13, color: colors.textSecondary },
  field: { gap: 4 },
  fieldLabel: { fontSize: 12, fontWeight: '700', color: colors.textSecondary },
  input: {
    minHeight: 42,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    color: colors.text,
    backgroundColor: colors.background,
  },
  textarea: { minHeight: 80, textAlignVertical: 'top', paddingTop: 10 },
  condRow: { flexDirection: 'row', gap: 8 },
  condChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
  },
  condChipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  condText: { fontSize: 12, fontWeight: '700', color: colors.text },
  condTextOn: { color: colors.onPrimary },
  chipScroll: { flexDirection: 'row', gap: 8, paddingVertical: 2 },
  fillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: `${colors.primary}10`,
  },
  saveBtn: {
    alignItems: 'center',
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  saveText: { fontSize: 13, fontWeight: '800', color: colors.primary },
  cardActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  publishBtn: {
    flex: 1,
    minHeight: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
  },
  publishText: { fontSize: 13, fontWeight: '800', color: colors.onPrimary },
  btnOff: { opacity: 0.45 },
  deleteBtn: { padding: 8 },
});
