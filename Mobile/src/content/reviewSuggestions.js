import * as Clipboard from 'expo-clipboard';

export const REVIEW_LANGUAGES = [
  { code: 'en', label: 'English' },
  { code: 'ne', label: 'नेपाली' },
];

export const REVIEW_SUGGESTIONS = {
  en: [
    { tone: 'positive', text: 'Really enjoying KinBech. Buying and selling near home feels simple and friendly.' },
    { tone: 'helpful', text: 'Very helpful for finding good deals nearby and selling things I no longer use.' },
    { tone: 'feature', text: 'In-app chat and calls make it easy to talk to sellers and plan a meetup.' },
    { tone: 'local', text: 'Great way to discover local shops and sellers in my own neighborhood.' },
  ],
  ne: [
    { tone: 'positive', text: 'KinBech चलाउन धेरै रमाइलो लाग्यो। घर नजिकै किनबेच गर्न सजिलो भयो।' },
    { tone: 'helpful', text: 'नजिकै राम्रो सामान खोज्न र नचाहिने सामान बेच्न यो एप निकै उपयोगी छ।' },
    { tone: 'feature', text: 'एपभित्रै च्याट र कल गरेर बिक्रेतासँग कुरा गर्न र भेट्ने समय मिलाउन सजिलो छ।' },
    { tone: 'local', text: 'आफ्नै टोलका पसल र बिक्रेताहरू भेट्टाउन KinBech एकदम राम्रो माध्यम हो।' },
  ],
};

export async function copyReviewSuggestion(suggestion) {
  const saved = await Clipboard.setStringAsync(suggestion.text);
  if (saved === false) throw new Error('Clipboard unavailable');
}
