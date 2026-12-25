import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Pressable, Text, TextInput, View } from 'react-native';
import Icon from './Icon';
import { api } from '../services/api';
import { formatPrice } from '../utils/listing';
import { useTheme, useThemedStyles } from '../theme';

const DISCOUNTS = [5, 10, 15];

/** What the panel says and which buttons it shows for the viewer's side of the deal. */
function panelContent(offer, listing, t) {
  const price = formatPrice(offer.amount);
  const fromThem = offer.by && offer.by !== offer.role;
  const whoKey = offer.by === 'seller' ? 'dealRoom.seller' : 'dealRoom.buyer';
  switch (offer.status) {
    case 'open':
      if (fromThem) {
        return {
          text: t('dealRoom.theyOffered', { who: t(whoKey), price }),
          actions: [
            { key: 'reject', label: t('dealRoom.reject') },
            { key: 'counter', label: t('dealRoom.counter') },
            { key: 'accept', label: t('dealRoom.accept'), primary: true },
          ],
        };
      }
      return {
        text: t('dealRoom.yourOfferWaiting', { price }),
        actions: offer.canOffer ? [{ key: 'counter', label: t('dealRoom.changeOffer') }] : [],
      };
    case 'accepted':
      return {
        text: t('dealRoom.agreed', { price }),
        agreed: true,
        actions: [
          { key: 'item', label: t('dealRoom.viewItem') },
          ...(offer.role === 'seller' && offer.listingStatus === 'active'
            ? [{ key: 'sold', label: t('dealRoom.markSold'), primary: true }]
            : []),
        ],
      };
    case 'rejected':
      return {
        text: t('dealRoom.declined', { price }),
        actions: offer.canOffer ? [{ key: 'offer', label: t('dealRoom.newOffer'), primary: true }] : [],
      };
    default:
      if (offer.listingStatus !== 'active') return null;
      return offer.role === 'buyer'
        ? {
            text: t('dealRoom.startHint', { price: formatPrice(listing?.price) }),
            actions: [{ key: 'offer', label: t('dealRoom.makeOffer'), primary: true }],
          }
        : { text: t('dealRoom.waitingForOffer'), actions: [] };
  }
}

export default function DealRoomPanel({ offer, listing, onChanged, onOpenItem, onError }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [busy, setBusy] = useState(false);
  const [composer, setComposer] = useState(null);
  const [amount, setAmount] = useState('');

  if (!offer || !listing) return null;
  const content = panelContent(offer, listing, t);
  if (!content) return null;
  const listPrice = Number(listing.price) || 0;

  const send = async (action, value) => {
    if (busy) return;
    setBusy(true);
    const { error, data } =
      action === 'sold'
        ? await api.setDealOutcome(offer.chatId, 'completed')
        : await api.makeOffer(offer.chatId, action, value);
    setBusy(false);
    if (error) {
      onError?.((typeof data?.message === 'string' && data.message) || t('dealRoom.failed'));
      onChanged?.();
      return false;
    }
    onChanged?.();
    return true;
  };

  const openComposer = (action) => {
    const start = offer.status === 'open' ? offer.amount : action === 'offer' ? listPrice : offer.amount;
    setAmount(start ? String(Math.round(start)) : '');
    setComposer(action);
  };

  const onAction = (key) => {
    if (key === 'item') onOpenItem?.();
    else if (key === 'offer' || key === 'counter') openComposer(key);
    else send(key);
  };

  const submitComposer = async () => {
    const value = Math.round(Number(String(amount).replace(/[^0-9]/g, '')));
    if (!value) return;
    if (await send(composer, value)) setComposer(null);
  };

  return (
    <View style={[styles.panel, content.agreed && styles.panelAgreed]}>
      <View style={styles.row}>
        <Icon
          name={content.agreed ? 'checkmark-circle' : 'pricetags-outline'}
          size={16}
          color={content.agreed ? '#25D366' : colors.icon}
        />
        <View style={styles.copy}>
          <Text style={styles.title}>{t('dealRoom.title')}</Text>
          <Text style={styles.text}>{content.text}</Text>
        </View>
      </View>
      {content.actions.length ? (
        <View style={styles.actions}>
          {content.actions.map((action) => (
            <Pressable
              key={action.key}
              disabled={busy}
              onPress={() => onAction(action.key)}
              style={({ pressed }) => [
                styles.btn,
                action.primary && styles.btnPrimary,
                (pressed || busy) && { opacity: 0.6 },
              ]}
            >
              <Text style={[styles.btnText, action.primary && styles.btnTextPrimary]}>{action.label}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      <Modal visible={Boolean(composer)} transparent animationType="fade" onRequestClose={() => setComposer(null)}>
        <Pressable style={styles.backdrop} onPress={() => setComposer(null)}>
          <Pressable style={styles.sheet} onPress={() => {}}>
            <Text style={styles.sheetTitle}>
              {offer.role === 'seller' ? t('dealRoom.counterTitle') : t('dealRoom.offerTitle')}
            </Text>
            <Text style={styles.sheetSub}>
              {t('dealRoom.listPrice', { price: formatPrice(listPrice) })}
            </Text>
            <View style={styles.inputRow}>
              <Text style={styles.currency}>Rs</Text>
              <TextInput
                value={amount}
                onChangeText={(text) => setAmount(text.replace(/[^0-9]/g, '').slice(0, 9))}
                keyboardType="number-pad"
                placeholder={t('dealRoom.amountPlaceholder')}
                placeholderTextColor="#8696A0"
                style={styles.input}
                autoFocus
              />
            </View>
            {offer.role === 'buyer' && listPrice > 0 ? (
              <View style={styles.chips}>
                {DISCOUNTS.map((pct) => (
                  <Pressable
                    key={pct}
                    style={styles.chip}
                    onPress={() => setAmount(String(Math.round(listPrice * (1 - pct / 100))))}
                  >
                    <Text style={styles.chipText}>-{pct}%</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
            <View style={styles.actions}>
              <Pressable style={styles.btn} onPress={() => setComposer(null)}>
                <Text style={styles.btnText}>{t('dealRoom.cancel')}</Text>
              </Pressable>
              <Pressable
                disabled={busy || !Number(amount)}
                style={[styles.btn, styles.btnPrimary, (busy || !Number(amount)) && { opacity: 0.6 }]}
                onPress={submitComposer}
              >
                <Text style={[styles.btnText, styles.btnTextPrimary]}>{t('dealRoom.send')}</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const createStyles = (colors) => ({
  panel: {
    marginTop: 6,
    marginHorizontal: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#182229',
    gap: 8,
  },
  panelAgreed: {
    borderWidth: 1,
    borderColor: 'rgba(37,211,102,0.45)',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  copy: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#E9EDEF',
  },
  text: {
    fontSize: 12,
    lineHeight: 16,
    color: '#AEBAC1',
    fontWeight: '600',
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    flexWrap: 'wrap',
    gap: 8,
  },
  btn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#2A3942',
  },
  btnPrimary: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  btnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#AEBAC1',
  },
  btnTextPrimary: {
    color: colors.onPrimary || '#FFFFFF',
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    padding: 24,
  },
  sheet: {
    backgroundColor: '#1F2C34',
    borderRadius: 16,
    padding: 18,
    gap: 12,
  },
  sheetTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#E9EDEF',
  },
  sheetSub: {
    fontSize: 13,
    color: '#8696A0',
    fontWeight: '600',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#2A3942',
    paddingHorizontal: 12,
    backgroundColor: '#111B21',
  },
  currency: {
    fontSize: 18,
    fontWeight: '800',
    color: '#8696A0',
    marginRight: 6,
  },
  input: {
    flex: 1,
    fontSize: 22,
    fontWeight: '800',
    color: '#E9EDEF',
    paddingVertical: 10,
  },
  chips: {
    flexDirection: 'row',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#111B21',
  },
  chipText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#E9EDEF',
  },
});
