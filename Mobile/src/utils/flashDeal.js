import { useEffect, useState } from 'react';

export const FLASH_COLORS = ['#F97316', '#DC2626'];
export const FLASH_ACCENT = '#EA580C';

/** True while the listing's flash deal is live on this device's clock. */
export function isFlashLive(flashDeal, now = Date.now()) {
  return Boolean(flashDeal?.status === 'active' && new Date(flashDeal.endsAt).getTime() > now);
}

/** Re-renders every `ms` while `active`, so countdowns tick. */
export function useNow(ms = 1000, active = true) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return undefined;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [ms, active]);
  return now;
}

/** "02:14:09" until endsAt (hours can exceed 24 for scheduled deals). */
export function clockLeft(endsAt, now = Date.now()) {
  const total = Math.max(0, Math.floor((new Date(endsAt).getTime() - now) / 1000));
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
}

/** "Today 6:00 PM" / "Tomorrow 10:00 AM" / "27/12 6:00 PM". */
export function formatWhen(date, t) {
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  const hours = d.getHours();
  const time = `${hours % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`;
  const today = new Date();
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  if (d.toDateString() === today.toDateString()) return t('flashDeal.todayAt', { time });
  if (d.toDateString() === tomorrow.toDateString()) return t('flashDeal.tomorrowAt', { time });
  return `${d.getDate()}/${d.getMonth() + 1} ${time}`;
}

/** "2h 30m" / "45m" for a duration in minutes. */
export function durationLabel(minutes, t) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h && m) return t('flashDeal.durHM', { h, m });
  if (h) return t('flashDeal.durH', { h });
  return t('flashDeal.durM', { m });
}
