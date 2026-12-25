import { useCallback, useEffect, useState } from 'react';
import { Award, CalendarClock, MessageSquareText, ShoppingBag, Store, Trophy, Users } from 'lucide-react';
import api from '../services/api';
import { ModalSwitch } from '../components/Modal';
import { confirmAction, toast } from '../components/Feedback';
import { useAuth } from '../context/AuthContext';

const DEFAULTS = {
  enabled: true,
  autoReset: true,
  resetDay: 1,
  resetHour: 0,
  sellerRewards: [5, 3, 1],
  buyerRewards: [3, 2, 1],
  sellerMetric: 'sales',
  buyerMetric: 'purchases',
  minRatingReviews: 3,
  notifyWinners: true,
};
const METRIC_LABELS = {
  sales: 'Sales count',
  revenue: 'Revenue (NPR)',
  rating: 'Rating',
  purchases: 'Purchases',
  reviews: 'Reviews written',
};
const BADGE_METRICS = { sales: 'Lifetime sales', purchases: 'Lifetime purchases', reviews: 'Reviews written', champion: 'Monthly top 3' };
const PLACES = ['🥇 1st', '🥈 2nd', '🥉 3rd'];
const VIEWS = [
  { key: 'settings', label: 'Rules & rewards' },
  { key: 'badges', label: 'Badges' },
  { key: 'months', label: 'Months & winners' },
];

const npr = (value) => `Rs ${Number(value || 0).toLocaleString('en-IN')}`;
const when = (value) =>
  value ? new Date(value).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—';
const monthName = (period) => {
  const [y, m] = String(period || '').split('-').map(Number);
  return y && m ? new Date(Date.UTC(y, m - 1, 15)).toLocaleString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' }) : period;
};
const clampInt = (value, min, max) => Math.min(max, Math.max(min, Math.floor(Number(value) || 0)));

function Stat({ icon: Icon, title, value, sub, color }) {
  return (
    <div className="stat-card" style={{ '--stat-accent': color }}>
      <div className="stat-icon" style={{ backgroundColor: `${color}18`, color }}>
        <Icon className="item-icon" aria-hidden />
      </div>
      <div className="stat-content">
        <h3>{title}</h3>
        <p className="stat-value">{value}</p>
        {sub ? <span className="form-hint" style={{ margin: 0 }}>{sub}</span> : null}
      </div>
    </div>
  );
}

function RewardInputs({ id, label, hint, value, max, disabled, onChange }) {
  return (
    <div className="form-group">
      <label>{label}</label>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
        {PLACES.map((place, i) => (
          <label key={place} htmlFor={`${id}-${i}`} style={{ display: 'grid', gap: 4, fontWeight: 600 }}>
            <span className="form-hint" style={{ margin: 0 }}>{place}</span>
            <input
              id={`${id}-${i}`}
              type="number"
              min={0}
              max={max}
              step="1"
              className="form-input"
              value={value[i]}
              disabled={disabled}
              onChange={(event) => onChange(value.map((n, j) => (j === i ? clampInt(event.target.value, 0, max) : n)))}
            />
          </label>
        ))}
      </div>
      <p className="form-hint">{hint} (0–{max} boost credits; 1 credit = 1 day featured)</p>
    </div>
  );
}

function MetricChips({ options, value, disabled, onChange }) {
  return (
    <div className="u360-chips">
      {options.map((metric) => (
        <button key={metric} type="button" disabled={disabled} className={`u360-chip ${value === metric ? 'on' : ''}`} onClick={() => onChange(metric)}>
          {METRIC_LABELS[metric]}
        </button>
      ))}
    </div>
  );
}

function PreviewTable({ title, icon: Icon, rows, board, metric }) {
  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h3><Icon className="item-icon" aria-hidden style={{ verticalAlign: '-3px', marginRight: 6 }} />{title}</h3>
          <p className="form-hint" style={{ margin: '0.2rem 0 0' }}>Live, ranked by {METRIC_LABELS[metric].toLowerCase()}</p>
        </div>
      </div>
      {rows.length ? (
        <div className="table-container">
          <table className="data-table">
            <thead>
              {board === 'sellers' ? (
                <tr><th>#</th><th>Seller</th><th>Sales</th><th>Revenue</th><th>Rating</th></tr>
              ) : (
                <tr><th>#</th><th>Buyer</th><th>Purchases</th><th>Reviews</th></tr>
              )}
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.userId}>
                  <td><strong>{row.rank}</strong></td>
                  <td>{row.shopName ? `${row.shopName} (${row.name})` : row.name}</td>
                  {board === 'sellers' ? (
                    <>
                      <td>{row.sales}</td>
                      <td>{npr(row.revenue)}</td>
                      <td>{row.ratingCount ? `★ ${Number(row.rating).toFixed(1)} (${row.ratingCount})` : '—'}</td>
                    </>
                  ) : (
                    <>
                      <td>{row.purchases}</td>
                      <td>{row.reviews}</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="u360-empty">No one ranked this month yet</div>
      )}
    </div>
  );
}

function BadgeRowEditor({ badge, canEdit, onSaved }) {
  const [threshold, setThreshold] = useState(badge.threshold);
  const [busy, setBusy] = useState(false);
  useEffect(() => setThreshold(badge.threshold), [badge.threshold]);

  const save = async (body) => {
    setBusy(true);
    try {
      const response = await api.put(`/leaderboard/admin/badges/${badge.key}`, body);
      onSaved(response.data.badge);
      toast.success(`${response.data.badge.name.en} updated`, { title: 'Badge saved' });
    } catch {
      /* the API layer shows the error */
    } finally {
      setBusy(false);
    }
  };

  const isChampion = badge.metric === 'champion';
  return (
    <tr style={badge.active ? undefined : { opacity: 0.55 }}>
      <td>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <span style={{ width: 14, height: 14, borderRadius: 7, background: badge.color, display: 'inline-block' }} />
          <span>
            <strong>{badge.name.en}</strong>
            <span className="u360-li-sub" style={{ display: 'block' }}>{badge.name.ne} · {badge.name.hi}</span>
          </span>
        </span>
      </td>
      <td style={{ textTransform: 'capitalize' }}>{badge.audience}</td>
      <td>{BADGE_METRICS[badge.metric]}</td>
      <td>
        {isChampion ? (
          <span className="u360-li-sub">At monthly reset</span>
        ) : (
          <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
            <input
              type="number"
              min={1}
              max={100000}
              className="form-input"
              style={{ width: 90 }}
              value={threshold}
              disabled={!canEdit || busy}
              onChange={(event) => setThreshold(clampInt(event.target.value, 1, 100000))}
            />
            {threshold !== badge.threshold ? (
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => save({ threshold })}>
                Save
              </button>
            ) : null}
          </span>
        )}
      </td>
      <td>{badge.holders.toLocaleString()}</td>
      <td>
        <button
          type="button"
          className={`u360-chip ${badge.active ? 'on' : ''}`}
          disabled={!canEdit || busy}
          onClick={() => save({ active: !badge.active })}
        >
          {badge.active ? 'Active' : 'Off'}
        </button>
      </td>
    </tr>
  );
}

export default function Leaderboard() {
  const { user } = useAuth();
  const canEdit = ['super_admin', 'admin'].includes(user?.role);
  const [data, setData] = useState(null);
  const [draft, setDraft] = useState(DEFAULTS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [view, setView] = useState('settings');

  const load = useCallback(async () => {
    try {
      const response = await api.get('/leaderboard/admin/overview');
      setData(response.data);
      setDraft({ ...DEFAULTS, ...(response.data.settings || {}) });
      setError('');
    } catch (err) {
      setError(err?.response?.data?.message || 'Could not load the leaderboard');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (error && !data) return <div className="card u360-empty">{error}</div>;
  if (!data) return <div className="loading">Loading leaderboard...</div>;

  const saved = { ...DEFAULTS, ...data.settings };
  const changed = JSON.stringify(draft) !== JSON.stringify(saved);
  const limits = data.limits || {};
  const rewardMax = limits.reward?.[1] || 30;
  const set = (key) => (value) => canEdit && setDraft((prev) => ({ ...prev, [key]: value }));
  const m = data.month;

  const save = async (next = draft) => {
    setBusy(true);
    try {
      const response = await api.put('/leaderboard/admin/settings', next);
      setDraft({ ...DEFAULTS, ...response.data.settings });
      toast.success(response.data.settings.enabled ? 'New rules apply right away.' : 'The leaderboard is hidden and no rewards will be paid.', {
        title: 'Leaderboard saved',
      });
      await load();
    } catch {
      /* the API layer shows the error */
    } finally {
      setBusy(false);
    }
  };

  const finalizeNow = async () => {
    const ok = await confirmAction({
      title: `Close ${monthName(data.previousPeriod)} now?`,
      message: 'This pays boost credits to the top 3 sellers and buyers, gives champion badges and notifies winners. It runs once per month and cannot be undone.',
      confirmLabel: 'Close month & pay',
    });
    if (!ok) return;
    setBusy(true);
    try {
      const response = await api.post('/leaderboard/admin/finalize', { period: data.previousPeriod });
      toast.success(response.data.message, { title: monthName(data.previousPeriod) });
      await load();
    } catch {
      /* the API layer shows the error */
    } finally {
      setBusy(false);
    }
  };

  const recheck = async () => {
    setBusy(true);
    try {
      const response = await api.post('/leaderboard/admin/badges/recheck');
      toast.success(`${response.data.awarded} new badges for ${response.data.checked} users. In-app only, no push.`, { title: 'Badges rechecked' });
      await load();
    } catch {
      /* the API layer shows the error */
    } finally {
      setBusy(false);
    }
  };

  const onBadgeSaved = (badge) =>
    setData((prev) => ({ ...prev, badges: prev.badges.map((b) => (b.key === badge.key ? { ...b, ...badge } : b)) }));

  return (
    <div className="leaderboard-admin">
      <div className="stats-grid">
        <Stat icon={Store} title="Sales this month" value={m.sales.toLocaleString()} sub={`${m.rankedSellers} sellers ranked`} color="#7C3AED" />
        <Stat icon={ShoppingBag} title="Purchases this month" value={m.purchases.toLocaleString()} sub={`${m.rankedBuyers} buyers ranked`} color="#DB2777" />
        <Stat icon={MessageSquareText} title="Reviews this month" value={m.reviews.toLocaleString()} color="#2563EB" />
        <Stat
          icon={CalendarClock}
          title="Next reset"
          value={saved.enabled && saved.autoReset ? when(data.nextResetAt) : 'Manual'}
          sub={data.previousFinalized ? `${monthName(data.previousPeriod)} closed` : `${monthName(data.previousPeriod)} not closed yet`}
          color="#059669"
        />
      </div>

      <div className="u360-chips" style={{ margin: '0 0 1rem' }}>
        {VIEWS.map((v) => (
          <button key={v.key} type="button" className={`u360-chip ${view === v.key ? 'on' : ''}`} onClick={() => setView(v.key)}>
            {v.label}
          </button>
        ))}
      </div>

      {view === 'settings' ? (
        <>
          <div className="card">
            <div className="card-header">
              <div>
                <h3><Trophy className="item-icon" aria-hidden style={{ verticalAlign: '-3px', marginRight: 6 }} />Challenges & leaderboard</h3>
                <p className="form-hint" style={{ margin: '0.2rem 0 0' }}>
                  Monthly top sellers and buyers, in Nepal time. The top 3 on each board get free boost credits when the month resets.
                </p>
              </div>
            </div>
            <div className="settings-form">
              <ModalSwitch
                checked={draft.enabled}
                disabled={!canEdit || busy}
                onChange={(enabled) => (changed ? set('enabled')(enabled) : save({ ...draft, enabled }))}
                label={draft.enabled ? 'Leaderboard is ON' : 'Leaderboard is OFF'}
                hint="Off hides the boards in the app and stops monthly rewards. Badges keep working."
              />
              <ModalSwitch
                checked={draft.autoReset}
                disabled={!canEdit || busy}
                onChange={set('autoReset')}
                label={draft.autoReset ? 'Monthly auto-reset is ON' : 'Monthly auto-reset is OFF'}
                hint="When on, last month is closed and winners are paid automatically at the time below. When off, use “Close last month now”."
              />
              <div className="form-group">
                <label>Reset schedule (Nepal time)</label>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span className="form-hint" style={{ margin: 0 }}>Day</span>
                  <input type="number" className="form-input" style={{ width: 90 }} min={1} max={28} value={draft.resetDay} disabled={!canEdit || busy}
                    onChange={(event) => set('resetDay')(clampInt(event.target.value, 1, 28))} />
                  <span className="form-hint" style={{ margin: 0 }}>of the month at</span>
                  <select className="form-input" style={{ width: 120 }} value={draft.resetHour} disabled={!canEdit || busy} onChange={(event) => set('resetHour')(Number(event.target.value))}>
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h} value={h}>{`${String(h).padStart(2, '0')}:00`}</option>
                    ))}
                  </select>
                </div>
                <p className="form-hint">Default is the 1st at 00:00. Each month always counts from the 1st to the last day; this only sets when results are paid.</p>
              </div>
              <RewardInputs id="lb-seller" label="Seller rewards" hint="Boost credits for the top 3 sellers" value={draft.sellerRewards} max={rewardMax} disabled={!canEdit || busy} onChange={set('sellerRewards')} />
              <div className="form-group">
                <label>Sellers win by</label>
                <MetricChips options={data.metrics.sellers} value={draft.sellerMetric} disabled={!canEdit || busy} onChange={set('sellerMetric')} />
                <p className="form-hint">Ties go to the higher revenue, then the seller who got there first.</p>
              </div>
              <RewardInputs id="lb-buyer" label="Buyer rewards" hint="Boost credits for the top 3 buyers" value={draft.buyerRewards} max={rewardMax} disabled={!canEdit || busy} onChange={set('buyerRewards')} />
              <div className="form-group">
                <label>Buyers win by</label>
                <MetricChips options={data.metrics.buyers} value={draft.buyerMetric} disabled={!canEdit || busy} onChange={set('buyerMetric')} />
              </div>
              <div className="form-group">
                <label htmlFor="lb-minrating">Reviews needed to rank by rating</label>
                <input id="lb-minrating" type="number" className="form-input" min={limits.minRatingReviews?.[0] || 1} max={limits.minRatingReviews?.[1] || 20} value={draft.minRatingReviews} disabled={!canEdit || busy}
                  onChange={(event) => set('minRatingReviews')(clampInt(event.target.value, limits.minRatingReviews?.[0] || 1, limits.minRatingReviews?.[1] || 20))} />
                <p className="form-hint">Stops one 5-star review from topping the rating board.</p>
              </div>
              <ModalSwitch
                checked={draft.notifyWinners}
                disabled={!canEdit || busy}
                onChange={set('notifyWinners')}
                label="Notify winners"
                hint="Push + in-app message to each winner when the month closes."
              />
              <p className="form-hint">Staff, tester and suspended accounts never rank. Buyer names are shortened in the app.</p>
              <div className="form-actions">
                <button type="button" className="btn btn-primary" onClick={() => save()} disabled={!canEdit || busy || !changed}>
                  {busy ? 'Saving…' : 'Save leaderboard rules'}
                </button>
                {changed && !busy ? (
                  <button type="button" className="btn btn-secondary" onClick={() => setDraft(saved)}>Reset</button>
                ) : null}
                {!data.previousFinalized ? (
                  <button type="button" className="btn btn-secondary" onClick={finalizeNow} disabled={!canEdit || busy || changed}>
                    Close {monthName(data.previousPeriod)} now
                  </button>
                ) : null}
              </div>
              {!canEdit ? <p className="form-hint">Only a super admin or admin can change these rules.</p> : null}
            </div>
          </div>
          <PreviewTable title="Top sellers this month" icon={Store} rows={data.preview.sellers} board="sellers" metric={saved.sellerMetric} />
          <PreviewTable title="Top buyers this month" icon={Users} rows={data.preview.buyers} board="buyers" metric={saved.buyerMetric} />
        </>
      ) : null}

      {view === 'badges' ? (
        <div className="card">
          <div className="card-header">
            <div>
              <h3><Award className="item-icon" aria-hidden style={{ verticalAlign: '-3px', marginRight: 6 }} />Badges</h3>
              <p className="form-hint" style={{ margin: '0.2rem 0 0' }}>
                Awarded automatically when a user reaches the threshold. Lowering a threshold applies from the user’s next sale, purchase or review — or run a recheck now.
              </p>
            </div>
            <button type="button" className="btn btn-secondary" onClick={recheck} disabled={!canEdit || busy}>
              {busy ? 'Working…' : 'Recheck all users'}
            </button>
          </div>
          <div className="table-container">
            <table className="data-table">
              <thead><tr><th>Badge</th><th>For</th><th>Counts</th><th>Threshold</th><th>Holders</th><th>Status</th></tr></thead>
              <tbody>
                {data.badges.map((badge) => (
                  <BadgeRowEditor key={badge.key} badge={badge} canEdit={canEdit} onSaved={onBadgeSaved} />
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {view === 'months' ? (
        <div className="card">
          <div className="card-header">
            <div>
              <h3><CalendarClock className="item-icon" aria-hidden style={{ verticalAlign: '-3px', marginRight: 6 }} />Closed months</h3>
            </div>
          </div>
          {data.periods.length ? (
            <div className="table-container">
              <table className="data-table">
                <thead><tr><th>Month</th><th>Closed</th><th>Winners</th></tr></thead>
                <tbody>
                  {data.periods.map((p) => (
                    <tr key={p.period}>
                      <td>
                        <strong>{monthName(p.period)}</strong>
                        <span className="u360-li-sub" style={{ display: 'block' }}>{p.trigger === 'admin' ? 'Closed by admin' : 'Auto-reset'}</span>
                      </td>
                      <td>
                        {p.status === 'done' ? when(p.finalizedAt) : <span className="status-badge rejected">In progress</span>}
                      </td>
                      <td>
                        {p.winners.length ? (
                          <ul className="u360-list" style={{ margin: 0 }}>
                            {p.winners.map((w) => (
                              <li key={`${w.board}-${w.rank}`}>
                                <div className="u360-li-main">
                                  {PLACES[w.rank - 1] || `#${w.rank}`} {w.board === 'sellers' ? 'seller' : 'buyer'} · {w.name || 'Deleted user'}
                                </div>
                                <span className="u360-li-sub">
                                  {w.metric === 'revenue' ? npr(w.value) : `${w.value} ${METRIC_LABELS[w.metric]?.toLowerCase() || ''}`}
                                  {' · '}
                                  {w.credits ? (
                                    <span className={`status-badge ${w.credited ? 'active' : 'rejected'}`}>+{w.credits} boosts</span>
                                  ) : 'badge only'}
                                </span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <span className="u360-li-sub">No activity that month</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="u360-empty">No month closed yet. The first reset runs on the next reset day.</div>
          )}
        </div>
      ) : null}
    </div>
  );
}
