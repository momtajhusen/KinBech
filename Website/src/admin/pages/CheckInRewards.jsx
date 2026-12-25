import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, Footprints, MapPin, Rocket, ShieldAlert, Store, Users, Wallet } from 'lucide-react';
import api from '../services/api';
import { ModalSwitch, OptionCards } from '../components/Modal';
import { toast } from '../components/Feedback';
import { useAuth } from '../context/AuthContext';
import { adminPath } from '../routes';

const DEFAULTS = { enabled: true, rewardType: 'wallet', creditAmount: 25, boostCredits: 1, maxPerWeek: 1, radiusMeters: 200, dailyCapPerBuyer: 5 };
const LIMIT_DEFAULTS = { creditAmount: [1, 500], boostCredits: [1, 5], maxPerWeek: [1, 7], radiusMeters: [50, 2000], dailyCapPerBuyer: [0, 50] };
const REWARD_OPTIONS = [
  { value: 'wallet', label: 'Wallet credit', description: 'Rupees added to the buyer’s KinBech wallet', icon: Wallet },
  { value: 'boost', label: 'Free listing boost', description: 'Boost credits the buyer can use on a listing', icon: Rocket },
];
const RADIUS_PRESETS = [100, 200, 300, 500];
const REASONS = {
  too_far: 'Too far from the shop',
  weekly_limit: 'Weekly limit (same buyer)',
  device_limit: 'Weekly limit (same phone)',
  daily_cap: 'Daily cap reached',
  mocked: 'Fake GPS',
};

const npr = (value) => `Rs ${Number(value || 0).toLocaleString('en-IN')}`;
const when = (value) => (value ? new Date(value).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');

function NumberField({ id, label, hint, value, min, max, suffix, disabled, onChange }) {
  return (
    <div className="form-group">
      <label htmlFor={id}>{label}</label>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <input
          id={id}
          type="number"
          min={min}
          max={max}
          step="1"
          value={value}
          className="form-input"
          disabled={disabled}
          onChange={(event) => onChange(Math.min(max, Math.max(min, Math.floor(Number(event.target.value) || 0))))}
        />
        {suffix ? <span className="form-hint" style={{ margin: 0, whiteSpace: 'nowrap' }}>{suffix}</span> : null}
      </div>
      <p className="form-hint">{hint} ({min}–{max})</p>
    </div>
  );
}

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

export default function CheckInRewards() {
  const { user } = useAuth();
  const canEdit = ['super_admin', 'admin'].includes(user?.role);
  const [data, setData] = useState(null);
  const [draft, setDraft] = useState(DEFAULTS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const response = await api.get('/check-ins/admin/overview');
      setData(response.data);
      setDraft({ ...DEFAULTS, ...(response.data.settings || {}) });
      setError('');
    } catch (err) {
      setError(err?.response?.data?.message || 'Could not load check-in rewards');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (error && !data) return <div className="card u360-empty">{error}</div>;
  if (!data) return <div className="loading">Loading check-in rewards...</div>;

  const saved = { ...DEFAULTS, ...data.settings };
  const changed = JSON.stringify(draft) !== JSON.stringify(saved);
  const limits = { ...LIMIT_DEFAULTS, ...(data.limits || {}) };
  const set = (key) => (value) => canEdit && setDraft((prev) => ({ ...prev, [key]: value }));
  const s = data.stats;

  const save = async (next = draft) => {
    setBusy(true);
    try {
      const response = await api.put('/check-ins/admin/settings', next);
      setData((prev) => ({ ...prev, settings: response.data.settings }));
      setDraft({ ...DEFAULTS, ...response.data.settings });
      toast.success(response.data.settings.enabled ? 'Buyers earn with the new rules from their next scan.' : 'Buyers cannot earn until you turn it back on.', {
        title: 'Check-in rewards saved',
      });
    } catch {
      /* the API layer shows the error */
    } finally {
      setBusy(false);
    }
  };

  const rejectedRows = Object.entries(s.rejected30d || {}).sort((a, b) => b[1] - a[1]);

  return (
    <div className="checkin-admin">
      <div className="stats-grid">
        <Stat icon={Footprints} title="Check-ins today" value={s.today.toLocaleString()} sub={`${s.week} this week`} color="#EA580C" />
        <Stat icon={CalendarDays} title="This month" value={s.month.toLocaleString()} sub={`${s.total.toLocaleString()} all time`} color="#2563EB" />
        <Stat icon={Users} title="Unique buyers (month)" value={s.uniqueBuyersMonth.toLocaleString()} sub={`${s.activeShopsMonth} shops visited`} color="#7C3AED" />
        <Stat icon={Wallet} title="Wallet credit given" value={npr(s.walletGiven)} sub={`${npr(s.walletGivenMonth)} this month`} color="#059669" />
        <Stat icon={Rocket} title="Boosts given" value={s.boostGiven.toLocaleString()} sub={`${s.boostGivenMonth} this month`} color="#DB2777" />
        <Stat icon={ShieldAlert} title="Blocked (30 days)" value={s.rejectedTotal30d.toLocaleString()} sub="Too far, limits, fake GPS" color="#DC2626" />
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <h3>Check-in reward rules</h3>
            <p className="form-hint" style={{ margin: '0.2rem 0 0' }}>
              Buyers scan the QR at a shop counter. The app checks they are near the shop’s map pin, then pays the reward.
            </p>
          </div>
        </div>
        <div className="settings-form">
          <ModalSwitch
            checked={draft.enabled}
            disabled={!canEdit || busy}
            onChange={(enabled) => (changed ? set('enabled')(enabled) : save({ ...draft, enabled }))}
            label={draft.enabled ? 'Check-in rewards are ON' : 'Check-in rewards are OFF'}
            hint="Turning off stops all new rewards right away. Shops keep their QR codes."
          />
          <div className="form-group">
            <label>Reward per check-in</label>
            <OptionCards options={REWARD_OPTIONS} value={draft.rewardType} onChange={set('rewardType')} />
          </div>
          {draft.rewardType === 'wallet' ? (
            <NumberField id="ci-credit" label="Wallet credit per check-in" hint="Rupees added each time" suffix="NPR" value={draft.creditAmount} min={limits.creditAmount[0]} max={limits.creditAmount[1]} disabled={!canEdit || busy} onChange={set('creditAmount')} />
          ) : (
            <NumberField id="ci-boost" label="Boost credits per check-in" hint="Each credit boosts one listing for a day" suffix="boosts" value={draft.boostCredits} min={limits.boostCredits[0]} max={limits.boostCredits[1]} disabled={!canEdit || busy} onChange={set('boostCredits')} />
          )}
          <NumberField id="ci-week" label="Max check-ins per buyer per shop per week" hint="Also applies per phone, so a second account on the same phone cannot earn again" suffix="per 7 days" value={draft.maxPerWeek} min={limits.maxPerWeek[0]} max={limits.maxPerWeek[1]} disabled={!canEdit || busy} onChange={set('maxPerWeek')} />
          <div className="form-group">
            <label htmlFor="ci-radius">Location check radius</label>
            <div className="u360-chips" style={{ marginBottom: 8 }}>
              {RADIUS_PRESETS.map((value) => (
                <button key={value} type="button" disabled={!canEdit || busy} className={`u360-chip ${draft.radiusMeters === value ? 'on' : ''}`} onClick={() => set('radiusMeters')(value)}>
                  {value} m
                </button>
              ))}
            </div>
            <input id="ci-radius" type="number" className="form-input" min={limits.radiusMeters[0]} max={limits.radiusMeters[1]} step="10" value={draft.radiusMeters} disabled={!canEdit || busy}
              onChange={(event) => set('radiusMeters')(Math.min(limits.radiusMeters[1], Math.max(limits.radiusMeters[0], Math.floor(Number(event.target.value) || 0))))} />
            <p className="form-hint">Buyers must be this close to the shop’s saved pin ({limits.radiusMeters[0]}–{limits.radiusMeters[1]} m). 200 m works for most markets.</p>
          </div>
          <NumberField id="ci-daily" label="Daily cap per buyer (all shops)" hint="0 means no cap. Stops one person farming many shops in a day" suffix="per day" value={draft.dailyCapPerBuyer} min={limits.dailyCapPerBuyer[0]} max={limits.dailyCapPerBuyer[1]} disabled={!canEdit || busy} onChange={set('dailyCapPerBuyer')} />
          <p className="form-hint">
            Always blocked: forged QR codes, the shop owner checking in at their own shop, fake-GPS apps, and weak GPS fixes.
          </p>
          <div className="form-actions">
            <button type="button" className="btn btn-primary" onClick={() => save()} disabled={!canEdit || busy || !changed}>
              {busy ? 'Saving…' : 'Save check-in rules'}
            </button>
            {changed && !busy ? (
              <button type="button" className="btn btn-secondary" onClick={() => setDraft(saved)}>Reset</button>
            ) : null}
          </div>
          {!canEdit ? <p className="form-hint">Only a super admin or admin can change these rules.</p> : null}
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <h3><Store className="item-icon" aria-hidden style={{ verticalAlign: '-3px', marginRight: 6 }} />Top shops this month</h3>
          </div>
        </div>
        {data.topShops.length ? (
          <div className="table-container">
            <table className="data-table">
              <thead><tr><th>Shop</th><th>Area</th><th>Check-ins</th><th>Unique buyers</th><th>Wallet credit</th></tr></thead>
              <tbody>
                {data.topShops.map((row) => (
                  <tr key={row.shopId}>
                    <td>{row.name}</td>
                    <td className="u360-li-sub">{row.location || '—'}</td>
                    <td><strong>{row.count}</strong></td>
                    <td>{row.unique}</td>
                    <td>{npr(row.wallet)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="u360-empty">No check-ins this month yet</div>
        )}
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <h3><ShieldAlert className="item-icon" aria-hidden style={{ verticalAlign: '-3px', marginRight: 6 }} />Blocked attempts (30 days)</h3>
          </div>
        </div>
        {rejectedRows.length ? (
          <ul className="u360-list">
            {rejectedRows.map(([reason, count]) => (
              <li key={reason}>
                <div className="u360-li-main">{REASONS[reason] || reason}</div>
                <span className="u360-li-sub">{count}</span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="u360-empty">Nothing blocked</div>
        )}
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <h3><MapPin className="item-icon" aria-hidden style={{ verticalAlign: '-3px', marginRight: 6 }} />Latest scans</h3>
          </div>
        </div>
        {data.recent.length ? (
          <div className="table-container">
            <table className="data-table">
              <thead><tr><th>When</th><th>Buyer</th><th>Shop</th><th>Distance</th><th>Result</th></tr></thead>
              <tbody>
                {data.recent.map((row) => (
                  <tr key={row.id}>
                    <td>{when(row.scannedAt)}</td>
                    <td><Link to={adminPath(`users/${row.buyerId}`)}>{row.buyerName}</Link></td>
                    <td>{row.shopName}</td>
                    <td>{row.distanceMeters != null ? `${row.distanceMeters} m` : '—'}</td>
                    <td>
                      {row.status === 'credited' ? (
                        <span className="status-badge active">{row.boostCredits ? `+${row.boostCredits} boost` : `+${npr(row.creditGiven)}`}</span>
                      ) : (
                        <span className="status-badge rejected">{REASONS[row.reason] || 'Blocked'}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="u360-empty">No scans yet</div>
        )}
      </div>
    </div>
  );
}
