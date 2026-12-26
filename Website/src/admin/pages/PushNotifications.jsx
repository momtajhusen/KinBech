import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle, Bell, BellRing, Clock, Gift, ImagePlus, Info, Megaphone, Send, Sparkles, Store, User, Users, X,
} from 'lucide-react';
import api from '../services/api';
import { OptionCards } from '../components/Modal';
import { errorMessage, toast } from '../components/Feedback';
import InfiniteLoader from '../components/InfiniteLoader';
import useInfiniteList from '../utils/useInfiniteList';
import useDebounce from '../utils/useDebounce';
import { API_BASE } from '../../config';
import { BRAND_ICON_SRC } from '../../content/brandAssets';

const TITLE_MAX = 100;
const BODY_MAX = 500;

const targetOptions = [
  { value: 'user', label: 'One user', description: 'Search and pick', icon: User },
  { value: 'all', label: 'All users', description: 'Everyone', icon: Users },
  { value: 'buyers', label: 'Buyers', description: 'Never listed an item', icon: Bell },
  { value: 'sellers', label: 'Sellers', description: 'Listed at least once', icon: Megaphone },
  { value: 'shops', label: 'Shops', description: 'Shop owners', icon: Store },
];

const typeOptions = [
  { value: 'general', label: 'General', icon: Info },
  { value: 'promotional', label: 'Promotional', icon: Gift },
  { value: 'personal', label: 'Personal message', icon: User },
  { value: 'update', label: 'App update', icon: Sparkles },
  { value: 'alert', label: 'Important alert', icon: AlertTriangle },
];

const emptyForm = { title: '', body: '', imageUrl: '', targetType: 'user', notificationType: 'general' };

const labelOf = (options, value) => options.find((opt) => opt.value === value)?.label || value;

function absoluteUrl(url) {
  if (!url) return '';
  if (/^https?:\/\//i.test(url)) return url;
  return `${String(API_BASE || '').replace(/\/+$/, '')}${url.startsWith('/') ? '' : '/'}${url}`;
}

function formatTime(value) {
  if (!value) return '';
  return new Date(value).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function UserPicker({ selected, onSelect }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const debounced = useDebounce(query.trim());

  useEffect(() => {
    if (debounced.length < 2) {
      setResults([]);
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    api.get('/admin/notifications/users', { params: { q: debounced } })
      .then(({ data }) => { if (!cancelled) setResults(data.users || []); })
      .catch(() => { if (!cancelled) setResults([]); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [debounced]);

  if (selected) {
    return (
      <div className="draft-item" style={{ marginBottom: 0 }}>
        <div className="draft-content">
          <h4>{selected.name || 'Unnamed user'}</h4>
          <p style={{ margin: 0 }}>{[selected.phone, selected.email].filter(Boolean).join(' · ') || selected.id}</p>
          {!selected.canReceivePush ? (
            <p className="form-hint" style={{ margin: '0.35rem 0 0', color: 'var(--warning, #b45309)' }}>
              This user has no device token or turned notifications off. It will only appear in their in-app list.
            </p>
          ) : null}
        </div>
        <button type="button" className="action-btn small" onClick={() => onSelect(null)}>
          <X className="item-icon" aria-hidden /> Change
        </button>
      </div>
    );
  }

  return (
    <div>
      <input
        className="form-input"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search by name, phone, email or user ID"
      />
      {loading ? <p className="form-hint">Searching…</p> : null}
      {!loading && debounced.length >= 2 && results.length === 0 ? <p className="form-hint">No users found.</p> : null}
      {results.length ? (
        <div className="notifications-list" style={{ padding: '0.5rem 0 0' }}>
          {results.map((user) => (
            <button
              key={user.id}
              type="button"
              className="notification-item"
              style={{ width: '100%', textAlign: 'left', background: 'transparent', cursor: 'pointer' }}
              onClick={() => { onSelect(user); setQuery(''); setResults([]); }}
            >
              <div className="notification-content">
                <h4>{user.name || 'Unnamed user'}{user.suspended ? ' (suspended)' : ''}</h4>
                <p style={{ margin: 0 }}>{[user.phone, user.email].filter(Boolean).join(' · ')}</p>
              </div>
              <span className={`status-badge ${user.canReceivePush ? 'sent' : 'pending'}`}>
                {user.canReceivePush ? 'Push on' : 'No push'}
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function ImageField({ value, onChange }) {
  const [uploading, setUploading] = useState(false);
  const inputRef = useRef(null);

  const onFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.warning('Pick a JPG, PNG or WebP image.', { title: 'That file is not an image' });
      return;
    }
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const { data } = await api.post('/media/upload', formData, { params: { folder: 'misc' }, feedback: false });
      onChange(absoluteUrl(data.url || data.viewUrl));
    } catch (error) {
      toast.error(errorMessage(error, 'Could not upload the image'), { title: 'Upload failed' });
    } finally {
      setUploading(false);
    }
  };

  return (
    <div>
      <div style={{ display: 'flex', gap: '0.5rem' }}>
        <input
          className="form-input"
          style={{ flex: 1 }}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="https://… image link (optional)"
        />
        <button type="button" className="btn btn-secondary" onClick={() => inputRef.current?.click()} disabled={uploading}>
          <ImagePlus className="item-icon" aria-hidden /> {uploading ? 'Uploading…' : 'Upload'}
        </button>
        <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={onFile} />
      </div>
      <span className="form-hint">Shown as a large picture in the notification. JPG or PNG under 1 MB works best.</span>
    </div>
  );
}

const SETTING_FIELDS = [
  { key: 'maxPerHour', label: 'Max pushes per hour', step: 1 },
  { key: 'maxPerDay', label: 'Max pushes per day', step: 1 },
  { key: 'minScore', label: 'Min interest score (0.1–1.2)', step: 0.05 },
  { key: 'defaultRadiusKm', label: 'Default radius (km)', step: 1 },
  { key: 'maxRadiusKm', label: 'Max radius (km)', step: 1 },
  { key: 'batchWindowMin', label: 'Batch window (minutes)', step: 1 },
  { key: 'expireHours', label: 'Drop after (hours)', step: 1 },
  { key: 'quietStartHour', label: 'Quiet from (hour, Nepal)', step: 1 },
  { key: 'quietEndHour', label: 'Quiet until (hour, Nepal)', step: 1 },
];

const REASON_LABELS = {
  rate_limited_or_quiet: 'Capped / quiet hours (expired)',
  listing_not_active: 'Listing no longer live',
  push_failed: 'Push failed',
};

function StatBox({ label, value, hint }) {
  return (
    <div className="draft-item" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: '0.15rem', marginBottom: 0 }}>
      <span className="form-hint" style={{ margin: 0 }}>{label}</span>
      <strong style={{ fontSize: '1.35rem' }}>{value ?? '—'}</strong>
      {hint ? <span className="form-hint" style={{ margin: 0 }}>{hint}</span> : null}
    </div>
  );
}

function PushRulesSection() {
  const [stats, setStats] = useState(null);
  const load = useCallback(() => {
    api.get('/admin/notifications/push-rules/stats').then(({ data }) => setStats(data)).catch(() => {});
  }, []);
  useEffect(() => { load(); }, [load]);
  if (!stats) return null;
  return (
    <div className="card" style={{ marginTop: '1.5rem' }}>
      <div className="card-header">
        <h3>Push rules</h3>
        <label className="form-hint" style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
          <input
            type="checkbox"
            checked={stats.enabled === true}
            onChange={async (e) => {
              await api.put('/auth/admin/settings', { pushRules: { enabled: e.target.checked } });
              load();
            }}
          />
          Enabled
        </label>
      </div>
      <p className="form-hint" style={{ padding: '0 1rem' }}>Off by default. Last 7 days, sent / opened / muted by type.</p>
      <div style={{ padding: '1rem', display: 'grid', gap: '0.5rem' }}>
        {(stats.types || []).map((row) => (
          <div key={row.kind}>{row.kind}: {row.sent} sent · {row.opened} opened · {row.muted} muted</div>
        ))}
        {!stats.types?.length ? <div className="form-hint">No push-rule sends yet.</div> : null}
      </div>
    </div>
  );
}

function InterestAlertsSection() {
  const [stats, setStats] = useState(null);
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    api.get('/admin/notifications/interest/stats')
      .then(({ data }) => { setStats(data); setDraft(data.settings); })
      .catch(() => {});
  }, []);
  useEffect(() => { load(); }, [load]);

  const save = async () => {
    setSaving(true);
    try {
      const { data } = await api.put('/admin/notifications/interest/settings', draft, { feedback: false });
      setDraft(data.settings);
      toast.success('Interest alert rules saved');
      load();
    } catch (error) {
      toast.error(errorMessage(error, 'Could not save the rules'));
    } finally {
      setSaving(false);
    }
  };

  if (!stats || !draft) return null;
  const day = stats.last24h;
  const week = stats.last7d;
  const capped = (r) => r.reasons?.rate_limited_or_quiet || 0;

  return (
    <div className="card" style={{ marginTop: '1.5rem' }}>
      <div className="card-header">
        <h3><Sparkles className="item-icon" aria-hidden /> Interest alerts (automatic new-listing pushes)</h3>
        <label className="form-hint" style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
          <input type="checkbox" checked={draft.enabled} onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })} />
          Enabled
        </label>
      </div>
      <div style={{ padding: '1rem', display: 'grid', gap: '1rem' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.75rem' }}>
          <StatBox label="Matches (24h)" value={day.matched} hint={`${week.matched} in 7 days`} />
          <StatBox label="Pushes sent (24h)" value={day.pushes} hint={`${week.pushes} in 7 days`} />
          <StatBox label="Listings in those pushes (24h)" value={day.sent} hint="Grouped pushes count each listing" />
          <StatBox label="Waiting in queue" value={day.queued} hint="Batch window or cap" />
          <StatBox label="Capped / quiet (24h)" value={capped(day)} hint={`${capped(week)} in 7 days`} />
          <StatBox label="Interest profiles" value={stats.profiles} hint={`${stats.withLocation} with location`} />
        </div>

        <div className="notifications-grid">
          <div>
            <p className="kb-section-label">Sent by category (7 days)</p>
            {stats.topCategories.length === 0 ? <p className="form-hint">No interest alerts sent yet.</p> : stats.topCategories.map((row) => (
              <div key={row.category} className="notification-meta" style={{ justifyContent: 'space-between', padding: '0.3rem 0' }}>
                <span>{row.category}</span><strong>{row.alerts}</strong>
              </div>
            ))}
            {Object.keys(week.reasons || {}).length ? (
              <>
                <p className="kb-section-label" style={{ marginTop: '1rem' }}>Not sent (7 days)</p>
                {Object.entries(week.reasons).map(([reason, n]) => (
                  <div key={reason} className="notification-meta" style={{ justifyContent: 'space-between', padding: '0.3rem 0' }}>
                    <span>{REASON_LABELS[reason] || reason}</span><strong>{n}</strong>
                  </div>
                ))}
              </>
            ) : null}
          </div>
          <div>
            <p className="kb-section-label">Rules</p>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
              {SETTING_FIELDS.map((field) => (
                <div key={field.key} className="form-group" style={{ margin: 0 }}>
                  <label htmlFor={`ia-${field.key}`}>{field.label}</label>
                  <input
                    id={`ia-${field.key}`}
                    type="number"
                    step={field.step}
                    className="form-input"
                    value={draft[field.key]}
                    onChange={(e) => setDraft({ ...draft, [field.key]: e.target.value })}
                  />
                </div>
              ))}
            </div>
            <div className="form-actions">
              <button type="button" className="btn btn-primary" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save rules'}</button>
            </div>
          </div>
        </div>

        <div>
          <p className="kb-section-label">Recent interest pushes</p>
          {stats.recent.length === 0 ? <p className="form-hint">None yet.</p> : stats.recent.map((row) => (
            <div key={row.id} className="notification-item">
              {row.listing?.image ? <img src={row.listing.image} alt="" style={{ width: 44, height: 44, objectFit: 'cover', borderRadius: 8 }} /> : null}
              <div className="notification-content">
                <h4>{row.listing?.title || 'Listing removed'}{row.groupSize > 1 ? ` (+${row.groupSize - 1} more in this push)` : ''}</h4>
                <div className="notification-meta" style={{ flexWrap: 'wrap' }}>
                  <span>{row.user?.name || row.user?.phone || 'User'}</span>
                  <span>•</span><span>{row.category}</span>
                  <span>•</span><span>score {row.score}</span>
                  {row.distanceKm != null ? <><span>•</span><span>{row.distanceKm} km</span></> : null}
                  <span>•</span><span>{formatTime(row.pushedAt)}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

const PushNotifications = () => {
  const [form, setForm] = useState(emptyForm);
  const [user, setUser] = useState(null);
  const [segments, setSegments] = useState({});
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState('');

  const set = (patch) => {
    setForm((prev) => ({ ...prev, ...patch }));
    setConfirming(false);
    setError('');
  };

  useEffect(() => {
    api.get('/admin/notifications/segments').then(({ data }) => setSegments(data.segments || {})).catch(() => {});
  }, []);

  const fetchPage = useCallback(async (page) => {
    const { data } = await api.get('/admin/notifications/history', { params: { page, limit: 10 } });
    return { items: data.notifications || [], total: data.total || 0, totalPages: data.totalPages || 1 };
  }, []);
  const { items: history, total, loadingMore, hasMore, loadMore, reload } = useInfiniteList(fetchPage);

  const audienceText = form.targetType === 'user'
    ? (user ? user.name || user.phone || 'this user' : 'one user')
    : `${labelOf(targetOptions, form.targetType)}${segments[form.targetType] ? ` (${segments[form.targetType].reachable} with push on)` : ''}`;

  const submit = async (event) => {
    event.preventDefault();
    if (!form.title.trim() || !form.body.trim()) return setError('Title and message are required');
    if (form.targetType === 'user' && !user) return setError('Pick a user to send to');
    if (!confirming) {
      setConfirming(true);
      return undefined;
    }
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post('/admin/notifications/send', {
        ...form,
        userId: form.targetType === 'user' ? user.id : undefined,
      }, { feedback: false });
      if (data.ok) toast.success(data.message, { title: 'Notification sent' });
      else toast.warning(data.notification?.error || data.message, { title: 'Not delivered' });
      setForm(emptyForm);
      setUser(null);
      setConfirming(false);
      reload();
    } catch (err) {
      setError(errorMessage(err, 'Failed to send notification'));
    } finally {
      setBusy(false);
    }
    return undefined;
  };

  const previewImage = absoluteUrl(form.imageUrl.trim());

  return (
    <div className="notifications-page">
      <div className="filter-bar">
        <div className="filter-group left">
          <p className="page-hint" style={{ margin: 0 }}>
            Send a push notification to one user or a whole group. It also appears in their in-app Notifications list. Super admins only.
          </p>
        </div>
      </div>

      <div className="notifications-grid">
        <div className="compose-section">
          <form className="card" onSubmit={submit}>
            <div className="card-header">
              <h3><BellRing className="item-icon" aria-hidden /> Compose</h3>
            </div>
            <div className="compose-form">
              <div className="form-group">
                <label htmlFor="pn-title">Title *</label>
                <input id="pn-title" className="form-input" value={form.title} maxLength={TITLE_MAX} onChange={(e) => set({ title: e.target.value })} placeholder="e.g. Dashain offers are live" />
                <span className="kb-counter">{form.title.length}/{TITLE_MAX}</span>
              </div>
              <div className="form-group">
                <label htmlFor="pn-body">Message *</label>
                <textarea id="pn-body" className="form-textarea" rows={3} value={form.body} maxLength={BODY_MAX} onChange={(e) => set({ body: e.target.value })} placeholder="What should users know?" />
                <span className="kb-counter">{form.body.length}/{BODY_MAX}</span>
              </div>
              <div className="form-group">
                <label>Image</label>
                <ImageField value={form.imageUrl} onChange={(imageUrl) => set({ imageUrl })} />
              </div>
              <div className="form-group">
                <label htmlFor="pn-type">Notification type</label>
                <select id="pn-type" className="form-select" value={form.notificationType} onChange={(e) => set({ notificationType: e.target.value })}>
                  {typeOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </div>
              <div className="form-group">
                <label>Send to</label>
                <OptionCards
                  value={form.targetType}
                  onChange={(targetType) => set({ targetType })}
                  options={targetOptions.map((option) => ({
                    ...option,
                    description: segments[option.value]
                      ? `${segments[option.value].total} users · ${segments[option.value].reachable} push on`
                      : option.description,
                  }))}
                  columns={3}
                />
              </div>
              {form.targetType === 'user' ? (
                <div className="form-group">
                  <label>User *</label>
                  <UserPicker selected={user} onSelect={(picked) => { setUser(picked); setConfirming(false); setError(''); }} />
                </div>
              ) : null}

              <p className="kb-section-label">Preview</p>
              <div className="kb-push-preview" style={{ flexDirection: 'column' }}>
                <div style={{ display: 'flex', gap: '0.7rem' }}>
                  <img src={BRAND_ICON_SRC} alt="" />
                  <div className="kb-push-preview-body">
                    <span className="kb-push-preview-app">KinBech · now</span>
                    <span className="kb-push-preview-title">{form.title.trim() || 'Notification title'}</span>
                    <span className="kb-push-preview-text">{form.body.trim() || 'Your message will appear here.'}</span>
                  </div>
                </div>
                {previewImage ? (
                  <img src={previewImage} alt="" style={{ width: '100%', height: 'auto', maxHeight: 180, objectFit: 'cover', borderRadius: 12 }} />
                ) : null}
              </div>

              {confirming ? (
                <div className="u360-banner warning compact" style={{ marginTop: '1rem' }}>
                  <AlertTriangle className="item-icon" aria-hidden />
                  <div>
                    <strong>Send to {audienceText} now?</strong>
                    <span>This can&apos;t be undone. Press &quot;Yes, send now&quot; to confirm.</span>
                  </div>
                </div>
              ) : null}
              {error ? <div className="u360-error" role="alert">{error}</div> : null}

              <div className="form-actions">
                {confirming ? (
                  <button type="button" className="btn btn-secondary" onClick={() => setConfirming(false)} disabled={busy}>Cancel</button>
                ) : null}
                <button type="submit" className={`btn ${confirming ? 'u360-danger-btn' : 'btn-primary'}`} disabled={busy}>
                  <Send className="item-icon" aria-hidden />
                  {busy ? 'Sending…' : confirming ? 'Yes, send now' : 'Send notification'}
                </button>
              </div>
            </div>
          </form>
        </div>

        <div className="history-section">
          <div className="card">
            <div className="card-header">
              <h3>Sent Notifications</h3>
              <span className="form-hint">{total}</span>
            </div>
            <div className="notifications-list">
              {history.length === 0 ? (
                <div className="empty-state"><Bell className="item-icon" aria-hidden /> Nothing sent yet</div>
              ) : history.map((item) => (
                <div key={item.id} className="notification-item" style={{ alignItems: 'flex-start' }}>
                  {item.imageUrl ? (
                    <img src={item.imageUrl} alt="" style={{ width: 56, height: 56, objectFit: 'cover', borderRadius: 10, flexShrink: 0 }} />
                  ) : null}
                  <div className="notification-content">
                    <h4>{item.title}</h4>
                    <p>{item.body}</p>
                    <div className="notification-meta" style={{ flexWrap: 'wrap' }}>
                      <span className="meta-item">
                        <span className="meta-icon">{item.targetType === 'user' ? <User className="item-icon" aria-hidden /> : <Users className="item-icon" aria-hidden />}</span>
                        {item.targetType === 'user'
                          ? `${item.targetUser?.name || item.targetLabel}${item.targetUser?.phone ? ` · ${item.targetUser.phone}` : ''}`
                          : item.targetLabel}
                      </span>
                      <span className="meta-item">
                        <span className="meta-icon"><Info className="item-icon" aria-hidden /></span>
                        {labelOf(typeOptions, item.notificationType)}
                      </span>
                      <span className="meta-item">
                        <span className="meta-icon"><Send className="item-icon" aria-hidden /></span>
                        {item.delivered}/{item.recipients} delivered{item.failed ? ` · ${item.failed} failed` : ''}
                      </span>
                      <span className="meta-item">
                        <span className="meta-icon"><Clock className="item-icon" aria-hidden /></span>
                        {formatTime(item.sentAt)}{item.sentBy?.name ? ` · by ${item.sentBy.name}` : ''}
                      </span>
                    </div>
                    {item.error ? <p className="form-hint" style={{ margin: '0.35rem 0 0' }}>{item.error}</p> : null}
                  </div>
                  <div className="notification-status">
                    <span className={`status-badge ${item.status === 'sent' ? 'sent' : 'pending'}`}>
                      {item.status === 'sent' ? 'Sent' : item.status === 'partial' ? 'Partial' : 'Failed'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
            <InfiniteLoader shown={history.length} total={total} hasMore={hasMore} loading={loadingMore} onLoadMore={loadMore} label="notifications" />
          </div>
        </div>
      </div>

      <InterestAlertsSection />
      <PushRulesSection />
    </div>
  );
};

export default PushNotifications;
