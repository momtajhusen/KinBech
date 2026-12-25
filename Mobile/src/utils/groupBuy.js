/** "2d 4h left" / "3h 12m left" / "12m left"; "Ended" when past. */
export function groupBuyTimeLeft(endsAt, t) {
  const ms = new Date(endsAt).getTime() - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return t('groupBuy.ended');
  const minutes = Math.ceil(ms / 60000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days) return t('groupBuy.leftDH', { d: days, h: hours });
  if (hours) return t('groupBuy.leftHM', { h: hours, m: mins });
  return t('groupBuy.leftM', { m: mins });
}

/** Live HH:MM:SS parts for the countdown clock. */
export function countdownParts(endsAt) {
  const total = Math.max(0, Math.floor((new Date(endsAt).getTime() - Date.now()) / 1000));
  const pad = (n) => String(n).padStart(2, '0');
  return {
    done: total === 0,
    hours: pad(Math.floor(total / 3600)),
    minutes: pad(Math.floor((total % 3600) / 60)),
    seconds: pad(total % 60),
  };
}
