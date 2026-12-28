import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useTheme, useThemedStyles, ThemeStatusBar, formTextareaStyle } from '../theme';
import Icon from '../components/Icon';
import {
  Text,
  TextInput,
  View,
  Image,
  Pressable,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { api } from '../services/api';
import { resolveMediaUrl, formatPrice } from '../utils/listing';
import { AlertModal, showErrorAlert, showSuccessAlert } from '../components/AlertModal';
import { FormScroll } from '../components/FormScroll';
import { SPOT_ISSUES } from '../utils/meetupSpots';

const TAGS = [
  { key: 'communication', label: 'rateReview.tags.communication', icon: 'chatbubble-outline' },
  { key: 'as-described', label: 'rateReview.tags.asDescribed', icon: 'cube-outline' },
  { key: 'fast-deal', label: 'rateReview.tags.fastDeal', icon: 'flash-outline' },
];

const MAX_LENGTH = 500;

export default function RateReviewScreen({ navigation, route }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const { seller, listing, shop, chatId, meetupSpot } = route.params ?? {};
  const [rating, setRating] = useState(4);
  const [spotSafe, setSpotSafe] = useState(null);
  const [spotIssue, setSpotIssue] = useState('');
  const [review, setReview] = useState('');
  const [selectedTags, setSelectedTags] = useState([]);
  const [loading, setLoading] = useState(false);
  const [alertConfig, setAlertConfig] = useState(null);

  const listingId = listing?.id || listing?._id;
  const isShopListing = listing?.sellerType === 'shop' || Boolean(shop);
  const sellerUser = seller || listing?.seller;
  const displayName = isShopListing
    ? shop?.name || listing?.shopId?.name || t('rateReview.shop')
    : sellerUser?.name || t('rateReview.seller');
  const avatarUri = isShopListing ? shop?.logo || listing?.shopId?.logo : sellerUser?.avatarUrl;

  if (!colors) {
    return null;
  }

  if (!listingId) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <View style={styles.content}>
          <Icon name="information-circle" size={64} color={colors.textMuted} />
          <Text style={styles.errorTitle}>{t('rateReview.notFoundTitle')}</Text>
          <Text style={styles.errorMessage}>
            {t('rateReview.notFoundMessage')}
          </Text>
          <Pressable onPress={() => navigation.goBack()} style={styles.backButton}>
            <Text style={styles.backButtonText}>{t('rateReview.goBack')}</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const toggleTag = (key) => {
    setSelectedTags((prev) =>
      prev.includes(key) ? prev.filter((tag) => tag !== key) : [...prev, key]
    );
  };

  const handleSubmit = async () => {
    setLoading(true);
    try {
      if (meetupSpot?.id && chatId && spotSafe !== null) {
        await api.rateMeetupSpot(meetupSpot.id, {
          chatId,
          safe: spotSafe,
          issue: spotSafe ? '' : spotIssue,
        });
      }
      const { data, error } = await api.createReview({
        listingId,
        rating,
        review,
        tags: selectedTags,
      });
      
      setLoading(false);
      if (error) {
        setAlertConfig(showErrorAlert({
          title: data?.code === 'DEAL_REQUIRED' ? t('rateReview.notYet') : t('rateReview.failedTitle'),
          message: data?.code === 'DEAL_REQUIRED'
            ? t('rateReview.dealRequired')
            : data?.code === 'DUPLICATE_REVIEW'
              ? t('rateReview.duplicateReview')
              : error,
          onConfirm: () => setAlertConfig(null),
        }));
        return;
      }
      
      setAlertConfig(showSuccessAlert({
        title: t('rateReview.submittedTitle'),
        message: t('rateReview.submittedMessage'),
        onConfirm: () => {
          setAlertConfig(null);
          navigation.goBack();
        },
      }));
    } catch (err) {
      setLoading(false);
      setAlertConfig(showErrorAlert({
        title: t('rateReview.errorTitle'),
        message: t('rateReview.errorMessage'),
        onConfirm: () => setAlertConfig(null),
      }));
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <LinearGradient
        colors={[colors.gradientStart, colors.gradientEnd]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={[styles.header, { paddingTop: insets.top + 8 }]}
      >
        <Text style={styles.headerTitle}>{t('rateReview.title')}</Text>
        <Pressable onPress={() => navigation.goBack()} hitSlop={12}>
          <Icon name="close" size={26} color={colors.white} />
        </Pressable>
      </LinearGradient>

      <FormScroll contentContainerStyle={styles.scrollContent}>
        <View style={styles.avatarWrap}>
          <View style={styles.avatar}>
            {avatarUri ? (
              <Image source={{ uri: resolveMediaUrl(avatarUri) }} style={{ width: '100%', height: '100%' }} />
            ) : (
              <View style={{ width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' }}>
                <Icon name={isShopListing ? 'storefront' : 'person'} size={44} color={colors.text} />
              </View>
            )}
          </View>
        </View>
        <Text style={styles.sellerName}>{displayName}</Text>
        <Text style={styles.sellerRole}>{isShopListing ? t('rateReview.shop') : t('rateReview.seller')}</Text>

        <View style={styles.listingCard}>
          <View style={styles.listingImage}>
            {listing?.imageUrl || listing?.photos?.[0] ? (
              <Image 
                source={{ uri: resolveMediaUrl(listing?.imageUrl || listing?.photos?.[0] || '') }} 
                style={{ width: '100%', height: '100%' }} 
                resizeMode="cover" 
              />
            ) : (
              <View style={{ width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="cube-outline" size={32} color={colors.textMuted} />
              </View>
            )}
          </View>
          <View style={styles.listingInfo}>
            <Text style={styles.listingTitle} numberOfLines={1}>
              {listing?.title}
            </Text>
            {listing?.subtitle ? <Text style={styles.listingSubtitle}>{listing.subtitle}</Text> : null}
            {listing?.price != null ? (
              <Text style={styles.listingPrice}>{formatPrice(listing.price)}</Text>
            ) : null}
          </View>
        </View>

        <Text style={styles.sectionLabel}>{t('rateReview.ratingLabel')}</Text>
        <View style={styles.starsRow}>
          {[1, 2, 3, 4, 5].map((value) => (
            <Pressable key={value} onPress={() => setRating(value)} hitSlop={6}>
              <Icon
                name={value <= rating ? 'star' : 'star-outline'}
                size={40}
                color={value <= rating ? colors.gradientEnd : colors.border}
                style={styles.star}
              />
            </Pressable>
          ))}
        </View>

        <Text style={styles.sectionLabel}>{t('rateReview.tellMore')}</Text>
        <View style={styles.inputWrap}>
          <TextInput
            placeholder={t('rateReview.placeholder')}
            placeholderTextColor={colors.textTertiary}
            multiline
            maxLength={MAX_LENGTH}
            value={review}
            onChangeText={setReview}
            style={styles.input}
          />
          <Text style={styles.charCount}>
            {review.length}/{MAX_LENGTH}
          </Text>
        </View>

        <Text style={styles.sectionLabel}>{t('rateReview.likedLabel')}</Text>
        <View style={styles.tagsRow}>
          {(TAGS || []).map((tag) => {
            const selected = selectedTags.includes(tag.key);
            return (
              <Pressable
                key={tag.key}
                onPress={() => toggleTag(tag.key)}
                style={[styles.tag, selected && styles.tagSelected]}
              >
                <Icon
                  name={tag.icon}
                  size={16}
                  color={colors.gradientStart}
                  style={styles.tagIcon}
                />
                <Text style={styles.tagLabel}>{t(tag.label)}</Text>
              </Pressable>
            );
          })}
        </View>

        {meetupSpot?.id ? (
          <>
            <Text style={styles.sectionLabel}>{t('rateReview.spot.question')}</Text>
            <Text style={styles.spotName}>{t('rateReview.spot.place', { name: meetupSpot.name, area: meetupSpot.area })}</Text>
            <View style={styles.tagsRow}>
              {[
                { value: true, label: 'rateReview.spot.yes', icon: 'shield-checkmark-outline' },
                { value: false, label: 'rateReview.spot.no', icon: 'warning-outline' },
              ].map((option) => (
                <Pressable
                  key={String(option.value)}
                  onPress={() => setSpotSafe(spotSafe === option.value ? null : option.value)}
                  style={[styles.tag, spotSafe === option.value && styles.tagSelected]}
                >
                  <Icon name={option.icon} size={16} color={colors.gradientStart} style={styles.tagIcon} />
                  <Text style={styles.tagLabel}>{t(option.label)}</Text>
                </Pressable>
              ))}
            </View>
            {spotSafe === false ? (
              <>
                <Text style={styles.spotHint}>{t('rateReview.spot.whatWentWrong')}</Text>
                <View style={styles.tagsRow}>
                  {SPOT_ISSUES.map((issue) => (
                    <Pressable
                      key={issue}
                      onPress={() => setSpotIssue(spotIssue === issue ? '' : issue)}
                      style={[styles.tag, spotIssue === issue && styles.tagSelected]}
                    >
                      <Text style={styles.tagLabel}>{t(`safeSpots.issues.${issue}`)}</Text>
                    </Pressable>
                  ))}
                </View>
              </>
            ) : null}
            <Text style={styles.spotHint}>{t('rateReview.spot.helps')}</Text>
          </>
        ) : null}

        <Pressable onPress={handleSubmit} disabled={loading}>
          <LinearGradient
            colors={[colors.gradientStart, colors.gradientEnd]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.submitButton}
          >
            {loading ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.submitLabel}>{t('rateReview.submit')}</Text>
            )}
          </LinearGradient>
        </Pressable>
      </FormScroll>

      <AlertModal
        visible={!!alertConfig}
        onClose={() => setAlertConfig(null)}
        {...(alertConfig || {})}
      />
    </SafeAreaView>
  );
}

const createStyles = (colors) => ({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  errorTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.text,
    marginTop: 16,
    marginBottom: 8,
    textAlign: 'center',
  },
  errorMessage: {
    fontSize: 14,
    color: colors.textMuted,
    textAlign: 'center',
    marginBottom: 24,
    lineHeight: 20,
  },
  backButton: {
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: colors.primary,
  },
  backButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.onPrimary,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 20,
    paddingHorizontal: 20,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
  },
  headerTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: 24,
    fontWeight: '800',
    color: colors.white,
  },
  scrollContent: {
    padding: 20,
    alignItems: 'center',
  },
  avatarWrap: {
    marginTop: 8,
    borderRadius: 60,
    borderWidth: 3,
    borderColor: colors.white,
    shadowColor: colors.shadow,
    shadowOpacity: 0.1,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
  },
  avatar: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  sellerName: {
    marginTop: 12,
    fontSize: 20,
    fontWeight: '700',
    color: colors.text,
  },
  sellerRole: {
    fontSize: 14,
    color: colors.textMuted,
    marginTop: 2,
  },
  listingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    width: '100%',
    marginTop: 20,
    padding: 12,
    borderRadius: 16,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  listingImage: {
    width: 84,
    height: 84,
    borderRadius: 12,
    backgroundColor: colors.background,
    overflow: 'hidden',
  },
  listingInfo: {
    flex: 1,
    gap: 4,
  },
  listingTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
  },
  listingSubtitle: {
    fontSize: 13,
    color: colors.textMuted,
  },
  listingPrice: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.price,
    marginTop: 2,
  },
  sectionLabel: {
    alignSelf: 'flex-start',
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
    marginTop: 24,
    marginBottom: 12,
  },
  starsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  star: {
    marginHorizontal: 2,
  },
  inputWrap: { width: '100%' },
  input: { ...formTextareaStyle(colors), minHeight: 96 },
  charCount: {
    alignSelf: 'flex-end',
    fontSize: 12,
    color: colors.textMuted,
    marginTop: 8,
  },
  tagsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    width: '100%',
  },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 20,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  tagSelected: {
    backgroundColor: colors.surfaceSelected ?? colors.surface,
    borderColor: colors.gradientStart,
  },
  tagIcon: {
    marginRight: 6,
  },
  spotName: {
    alignSelf: 'flex-start',
    fontSize: 14,
    color: colors.textMuted,
    marginTop: -6,
    marginBottom: 12,
  },
  spotHint: {
    alignSelf: 'flex-start',
    fontSize: 12,
    color: colors.textMuted,
    marginTop: 10,
    marginBottom: 8,
  },
  tagLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.link,
  },
  submitButton: {
    width: '100%',
    paddingVertical: 18,
    borderRadius: 16,
    alignItems: 'center',
    marginTop: 28,
    minHeight: 54,
  },
  submitLabel: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.white,
  },
});
