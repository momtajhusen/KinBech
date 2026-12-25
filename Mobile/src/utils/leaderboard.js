export const LEADER_COLORS = ['#7C3AED', '#DB2777'];
export const LEADER_ACCENT = '#7C3AED';
export const MEDALS = ['#F5B301', '#A8B3C2', '#CD7F32'];

export const TIER_COLORS = {
  bronze: '#CD7F32',
  silver: '#94A3B8',
  gold: '#EAB308',
  platinum: '#8B5CF6',
};

/** Badge names come from the server in en/ne/hi; falls back to English. */
export function pickLang(value, language) {
  if (!value || typeof value !== 'object') return String(value || '');
  const lang = String(language || 'en').slice(0, 2);
  return value[lang] || value.en || '';
}

const MONTH_LOCALES = { en: 'en-US', ne: 'ne-NP', hi: 'hi-IN' };
export function monthLabel(period, language) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(period || ''));
  if (!match) return '';
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 15));
  try {
    return new Intl.DateTimeFormat(MONTH_LOCALES[String(language || 'en').slice(0, 2)] || 'en-US', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(date);
  } catch {
    return period;
  }
}

/** { days, hours } until `iso`, or null once passed. */
export function timeLeft(iso, now = Date.now()) {
  const ms = new Date(iso).getTime() - now;
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const hours = Math.floor(ms / 3600000);
  return { days: Math.floor(hours / 24), hours: hours % 24 };
}

export function previousPeriod(period) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(period || ''));
  if (!match) return '';
  const index = Number(match[1]) * 12 + Number(match[2]) - 2;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

/** Current month key in Nepal time (UTC+5:45), matching the server. */
export function nepalPeriod(now = Date.now()) {
  const local = new Date(now + (5 * 60 + 45) * 60000);
  return `${local.getUTCFullYear()}-${String(local.getUTCMonth() + 1).padStart(2, '0')}`;
}
