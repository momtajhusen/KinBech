import { useState, useEffect, useCallback } from 'react';
import { Check, Copy, KeyRound, Store, User, UserCog, UserPlus, X } from 'lucide-react';
import api from '../services/api';
import Modal, { OptionCards } from '../components/Modal';
import { confirmAction, toast } from '../components/Feedback';
import InfiniteLoader from '../components/InfiniteLoader';
import useInfiniteList from '../utils/useInfiniteList';
import PostLimitStepper, { PostLimitPresets, clampPosts, postLimitLabel } from '../components/PostLimitStepper';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { roleMenuAccess } from '../navigation';

const POST_LIMIT_ROWS = [
  {
    key: 'individualDailyListings',
    icon: User,
    title: 'Individual sellers',
    description: 'Posts from the Sell screen as a person',
  },
  {
    key: 'shopDailyListings',
    icon: Store,
    title: 'Stores',
    description: 'Posts added to a store, counted per owner',
  },
];

function DailyPostLimits({ settings, canEdit, onSaved }) {
  const saved = {
    individualDailyListings: clampPosts(settings.individualDailyListings),
    shopDailyListings: clampPosts(settings.shopDailyListings),
  };
  const [draft, setDraft] = useState(saved);
  const [busy, setBusy] = useState(false);
  const changed = POST_LIMIT_ROWS.some(({ key }) => draft[key] !== saved[key]);

  useEffect(() => {
    setDraft({
      individualDailyListings: clampPosts(settings.individualDailyListings),
      shopDailyListings: clampPosts(settings.shopDailyListings),
    });
  }, [settings.individualDailyListings, settings.shopDailyListings]);

  const save = async () => {
    setBusy(true);
    try {
      const response = await api.put('/auth/admin/settings', draft);
      if (response.data.settings) onSaved(response.data.settings);
      toast.success('They apply from the next post.', { title: 'Daily post limits saved' });
    } catch {
      /* the API layer shows the error */
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h3>Daily post limits</h3>
          <p className="form-hint" style={{ margin: '0.2rem 0 0' }}>New listings one seller can post in 24 hours</p>
        </div>
      </div>
      <div className="post-limits">
        {POST_LIMIT_ROWS.map(({ key, icon: Icon, title, description }) => {
          const value = draft[key];
          return (
            <div className="post-limit-row" key={key}>
              <div className="post-limit-head">
                <div className="post-limit-icon"><Icon className="item-icon" aria-hidden /></div>
                <div className="post-limit-copy">
                  <label htmlFor={`limit-${key}`}>{title}</label>
                  <span>{description}</span>
                </div>
                <PostLimitStepper
                  id={`limit-${key}`}
                  value={value}
                  disabled={!canEdit || busy}
                  onChange={(next) => setDraft((prev) => ({ ...prev, [key]: next }))}
                />
              </div>
              <div className="post-limit-foot">
                <span className={`post-limit-status${value === 0 ? ' open' : ''}`}>{postLimitLabel(value)}</span>
                <PostLimitPresets
                  value={value}
                  disabled={!canEdit || busy}
                  onPick={(preset) => setDraft((prev) => ({ ...prev, [key]: preset }))}
                />
              </div>
            </div>
          );
        })}
        <p className="form-hint">
          0 means no limit. A seller who is both posts under each limit separately. New or unverified
          accounts stay at 5 a day, and Watch-tier sellers follow Trust → Settings, whichever is lower.
          Admin accounts are not limited. To give one person a different limit, open them in Users.
        </p>
        <div className="form-actions">
          <button type="button" className="btn btn-primary" onClick={save} disabled={!canEdit || busy || !changed}>
            {busy ? 'Saving…' : 'Save limits'}
          </button>
          {changed && !busy ? (
            <button type="button" className="btn btn-secondary" onClick={() => setDraft(saved)}>
              Reset
            </button>
          ) : null}
        </div>
        {!canEdit ? <p className="form-hint">Only a super admin or admin can change these limits.</p> : null}
      </div>
    </div>
  );
}

const REFERRAL_MILESTONES = [
  { value: 'listing', label: 'First listing', description: 'Friend posts a listing that goes live' },
  { value: 'purchase', label: 'First purchase', description: 'Friend completes a deal as a buyer' },
  { value: 'either', label: 'Either one', description: 'Whichever happens first' },
];

const REFERRAL_NUMBERS = [
  { key: 'referrerCredits', label: 'Boosts for the inviter', max: 10 },
  { key: 'inviteeCredits', label: 'Boosts for the friend', max: 10 },
  { key: 'monthlyCap', label: 'Rewarded referrals per month (per inviter)', max: 100, hint: '0 means no cap' },
  { key: 'maxPerIp', label: 'Friends per network in 30 days (per inviter)', max: 50, hint: '0 means no check' },
  { key: 'maxAccountAgeDays', label: 'Code works for accounts younger than (days)', max: 90, hint: '0 means any age' },
];

const REFERRAL_DEFAULTS = {
  milestone: 'listing', referrerCredits: 1, inviteeCredits: 1, monthlyCap: 10, maxPerIp: 2, maxAccountAgeDays: 7,
};

function ReferralRules({ settings, canEdit, onSaved }) {
  const saved = { ...REFERRAL_DEFAULTS, ...(settings.referral || {}) };
  const [draft, setDraft] = useState(saved);
  const [busy, setBusy] = useState(false);
  const savedKey = JSON.stringify(saved);
  const changed = JSON.stringify(draft) !== savedKey;

  useEffect(() => {
    setDraft(JSON.parse(savedKey));
  }, [savedKey]);

  const save = async () => {
    setBusy(true);
    try {
      const response = await api.put('/auth/admin/settings', { referral: draft });
      if (response.data.settings) onSaved(response.data.settings);
      toast.success('New referrals follow these rules.', { title: 'Referral rules saved' });
    } catch {
      /* the API layer shows the error */
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h3>Referral rewards</h3>
          <p className="form-hint" style={{ margin: '0.2rem 0 0' }}>
            Both people get free boosts once the invited friend reaches the milestone
          </p>
        </div>
      </div>
      <div className="settings-form">
        <div className="form-group">
          <label>Reward when the friend…</label>
          <OptionCards
            options={REFERRAL_MILESTONES}
            value={draft.milestone}
            onChange={(milestone) => canEdit && setDraft((prev) => ({ ...prev, milestone }))}
          />
        </div>
        {REFERRAL_NUMBERS.map(({ key, label, max, hint }) => (
          <div className="form-group" key={key}>
            <label htmlFor={`referral-${key}`}>{label}</label>
            <input
              id={`referral-${key}`}
              type="number"
              min="0"
              max={max}
              step="1"
              value={draft[key]}
              className="form-input"
              disabled={!canEdit || busy}
              onChange={(event) => {
                const value = Math.min(max, Math.max(0, Math.floor(Number(event.target.value) || 0)));
                setDraft((prev) => ({ ...prev, [key]: value }));
              }}
            />
            {hint ? <p className="form-hint">{hint}</p> : null}
          </div>
        ))}
        <p className="form-hint">
          Self-referral is always blocked, and a phone that already joined through a referral (or that the inviter
          has signed in on) cannot be used again.
        </p>
        <div className="form-actions">
          <button type="button" className="btn btn-primary" onClick={save} disabled={!canEdit || busy || !changed}>
            {busy ? 'Saving…' : 'Save referral rules'}
          </button>
          {changed && !busy ? (
            <button type="button" className="btn btn-secondary" onClick={() => setDraft(saved)}>
              Reset
            </button>
          ) : null}
        </div>
        {!canEdit ? <p className="form-hint">Only a super admin or admin can change these rules.</p> : null}
      </div>
    </div>
  );
}

const BOOST_TIER_LABELS = { boost_24h: '24 hours', boost_3d: '3 days', boost_7d: '7 days' };
const BOOST_TIER_DEFAULTS = [
  { id: 'boost_24h', hours: 24, price: 99, active: true },
  { id: 'boost_3d', hours: 72, price: 249, active: true },
  { id: 'boost_7d', hours: 168, price: 499, active: true },
];

function BoostPrices({ settings, canEdit, onSaved }) {
  const saved = settings.boostPlans?.tiers?.length ? settings.boostPlans.tiers : BOOST_TIER_DEFAULTS;
  const savedKey = JSON.stringify(saved);
  const [draft, setDraft] = useState(saved);
  const [busy, setBusy] = useState(false);
  const changed = JSON.stringify(draft) !== savedKey;

  useEffect(() => {
    setDraft(JSON.parse(savedKey));
  }, [savedKey]);

  const setTier = (id, patch) => setDraft((prev) => prev.map((tier) => (tier.id === id ? { ...tier, ...patch } : tier)));

  const save = async () => {
    setBusy(true);
    try {
      const tiers = draft.map(({ id, price, active }) => ({ id, price: Number(price), active }));
      const response = await api.put('/auth/admin/settings', { boostPlans: { tiers } });
      if (response.data.settings) onSaved(response.data.settings);
      toast.success('New boost purchases use these prices.', { title: 'Boost prices saved' });
    } catch {
      /* the API layer shows the error */
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h3>Paid boost prices</h3>
          <p className="form-hint" style={{ margin: '0.2rem 0 0' }}>
            Sellers pay by eSewa (or a manual transfer you approve in Payments). Paid boosts can move back to the top
            every 6 or 12 hours at no extra cost.
          </p>
        </div>
      </div>
      <div className="settings-form">
        {draft.map((tier) => (
          <div className="form-group" key={tier.id}>
            <label htmlFor={`boost-${tier.id}`}>{BOOST_TIER_LABELS[tier.id] || tier.id} (NPR)</label>
            <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
              <input
                id={`boost-${tier.id}`}
                type="number"
                min="1"
                max="100000"
                step="1"
                value={tier.price}
                className="form-input"
                disabled={!canEdit || busy}
                onChange={(event) => setTier(tier.id, { price: Math.max(1, Math.floor(Number(event.target.value) || 0)) })}
              />
              <label style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', whiteSpace: 'nowrap' }}>
                <input
                  type="checkbox"
                  checked={tier.active}
                  disabled={!canEdit || busy}
                  onChange={(event) => setTier(tier.id, { active: event.target.checked })}
                />
                On sale
              </label>
            </div>
          </div>
        ))}
        <div className="form-actions">
          <button type="button" className="btn btn-primary" onClick={save} disabled={!canEdit || busy || !changed}>
            {busy ? 'Saving…' : 'Save boost prices'}
          </button>
          {changed && !busy ? (
            <button type="button" className="btn btn-secondary" onClick={() => setDraft(saved)}>
              Reset
            </button>
          ) : null}
        </div>
        {!canEdit ? <p className="form-hint">Only a super admin or admin can change prices.</p> : null}
      </div>
    </div>
  );
}

const Settings = () => {
  const { colors } = useTheme();
  const { user } = useAuth();
  const isSuperAdmin = user?.role === 'super_admin';
  const isFullAdmin = isSuperAdmin || user?.role === 'admin';
  const [createdAdmin, setCreatedAdmin] = useState(null);
  const [platformSettings, setPlatformSettings] = useState({
    listingExpiryDays: 0,
    minListingPrice: 0,
    defaultCurrency: 'NPR',
    supportEmail: 'support@kinbech.com',
  });
  const [editingAdmin, setEditingAdmin] = useState(null);
  const [showInviteForm, setShowInviteForm] = useState(false);
  const [inviteForm, setInviteForm] = useState({
    email: '',
    role: 'moderator',
  });
  const [modalBusy, setModalBusy] = useState(false);
  const [modalError, setModalError] = useState('');
  const [copied, setCopied] = useState(false);

  const limit = 20;

  const fetchPage = useCallback(async (page) => {
    try {
      const response = await api.get('/auth/admin/all', { params: { page, limit } });
      return {
        items: response.data.admins || [],
        total: response.data.total || 0,
        totalPages: response.data.totalPages || 1,
      };
    } catch (error) {
      console.error('Failed to fetch admins:', error);
      throw error;
    }
  }, [limit]);

  const {
    items: admins, total, loadingMore, hasMore, loadMore, reload: fetchAdmins,
  } = useInfiniteList(fetchPage);

  useEffect(() => {
    api.get('/auth/admin/settings')
      .then((response) => {
        if (response.data.settings) setPlatformSettings(response.data.settings);
      })
      .catch((error) => console.error('Failed to load platform settings:', error));
  }, []);

  const roleOptions = [
    { value: 'super_admin', label: 'Super Admin', description: 'Full access to all features' },
    { value: 'admin', label: 'Admin', description: 'Everything except managing admins' },
    { value: 'moderator', label: 'Moderator', description: 'Listings, shops, reports and reviews' },
    { value: 'support', label: 'Support', description: 'Users, support tickets and reports' },
  ];

  const getRoleBadge = (role) => {
    switch (role) {
      case 'super_admin':
        return <span className="role-badge super-admin">Super Admin</span>;
      case 'admin':
        return <span className="role-badge super-admin">Admin</span>;
      case 'moderator':
        return <span className="role-badge moderator">Moderator</span>;
      case 'support':
        return <span className="role-badge support">Support</span>;
      default:
        return <span className="role-badge">{role}</span>;
    }
  };

  const getAccessList = (access) => {
    if (access.includes('all')) return 'All Access';
    return access.map(a => a.charAt(0).toUpperCase() + a.slice(1)).join(', ');
  };

  const openInvite = () => {
    setInviteForm({ email: '', role: 'moderator' });
    setModalError('');
    setShowInviteForm(true);
  };

  const openEdit = (admin) => {
    setModalError('');
    setEditingAdmin({ id: admin.id, name: admin.name, role: admin.role, email: admin.email });
  };

  const handleInviteSubmit = async () => {
    if (!/^\S+@\S+\.\S+$/.test(inviteForm.email.trim())) {
      setModalError('Enter a valid email address');
      return;
    }
    setModalBusy(true);
    setModalError('');
    try {
      // The server generates a strong one-time password; the new admin must change it at first login.
      const response = await api.post('/auth/admin/create', {
        email: inviteForm.email.trim(),
        role: inviteForm.role,
        name: inviteForm.email.trim().split('@')[0],
      });

      setShowInviteForm(false);
      setCopied(false);
      setCreatedAdmin({
        email: response.data.admin?.email || inviteForm.email,
        password: response.data.temporaryPassword || '',
      });
      fetchAdmins();
    } catch (error) {
      setModalError(error.response?.data?.message || 'Failed to create admin');
    } finally {
      setModalBusy(false);
    }
  };

  const copyPassword = async () => {
    try {
      await navigator.clipboard?.writeText(createdAdmin.password);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const handleSettingsChange = (e) => {
    const { name, value } = e.target;
    setPlatformSettings(prev => ({ ...prev, [name]: value }));
  };

  const handleSaveSettings = async () => {
    try {
      const response = await api.put('/auth/admin/settings', platformSettings);
      if (response.data.settings) setPlatformSettings(response.data.settings);
      toast.success('Expiry, minimum price, currency and support email are updated.', { title: 'Platform settings saved' });
    } catch {
      /* the API layer shows the error */
    }
  };

  const handleEditAdmin = async () => {
    if (!editingAdmin.name.trim()) {
      setModalError('Name is required');
      return;
    }
    setModalBusy(true);
    setModalError('');
    try {
      await api.patch(`/auth/admin/${editingAdmin.id}`, {
        name: editingAdmin.name.trim(),
        role: editingAdmin.role,
      });
      setEditingAdmin(null);
      toast.success(`${editingAdmin.name.trim()} updated`);
      fetchAdmins();
    } catch (error) {
      setModalError(error.response?.data?.message || 'Failed to update admin');
    } finally {
      setModalBusy(false);
    }
  };

  const handleResetTwoFactor = async (admin) => {
    const ok = await confirmAction({
      title: 'Reset two-step verification?',
      message: `${admin.email} will be signed out and must set up their authenticator again.`,
      confirmLabel: 'Reset 2FA',
      tone: 'warning',
      icon: 'phonelink_lock',
    });
    if (!ok) return;
    try {
      const response = await api.post(`/auth/admin/${admin.id}/reset-2fa`);
      toast.success(response.data.message || `2FA reset for ${admin.email}`);
      fetchAdmins();
    } catch {
      /* the API layer shows the error */
    }
  };

  const handleRemoveAdmin = async (admin) => {
    const ok = await confirmAction({
      title: `Remove ${admin.name || admin.email}?`,
      message: 'They lose access to the admin panel right away. Their past actions stay in the activity log.',
      confirmLabel: 'Remove admin',
      tone: 'danger',
      icon: 'person_remove',
    });
    if (!ok) return;
    try {
      await api.delete(`/auth/admin/${admin.id}`);
      toast.success(`${admin.name || admin.email} no longer has admin access`, { title: 'Admin removed' });
      fetchAdmins();
    } catch {
      /* the API layer shows the error */
    }
  };

  return (
    <div className="settings-page">
      <div className="settings-grid">
        <div className="admins-section">
          <div className="card">
            <div className="card-header">
              <h3>Admin Roles</h3>
              {isSuperAdmin ? (
                <button
                  onClick={openInvite}
                  className="btn btn-primary"
                >
                  + Invite Admin
                </button>
              ) : null}
            </div>

            {createdAdmin && (
              <Modal
                icon={KeyRound}
                title="Admin created"
                subtitle={`Share these sign-in details privately with ${createdAdmin.email}.`}
                size="sm"
                onClose={() => setCreatedAdmin(null)}
                footer={(
                  <>
                    <button type="button" className="btn btn-secondary" onClick={copyPassword}>
                      {copied ? <Check className="item-icon" aria-hidden /> : <Copy className="item-icon" aria-hidden />}
                      {copied ? 'Copied' : 'Copy password'}
                    </button>
                    <button type="button" className="btn btn-primary" onClick={() => setCreatedAdmin(null)}>Done</button>
                  </>
                )}
              >
                <div className="form-group">
                  <label>Email</label>
                  <div className="kb-secret"><span>{createdAdmin.email}</span></div>
                </div>
                <div className="form-group">
                  <label>One-time password</label>
                  <div className="kb-secret"><span>{createdAdmin.password}</span></div>
                </div>
                <div className="u360-banner warning compact">
                  <div>
                    <strong>Shown only once</strong>
                    <span>The new admin must change this password and set up two-step verification at first login.</span>
                  </div>
                </div>
              </Modal>
            )}

            {showInviteForm && (
              <Modal
                icon={UserPlus}
                title="Invite new admin"
                subtitle="A one-time password is created for them. You'll see it after you invite."
                size="md"
                busy={modalBusy}
                onClose={() => setShowInviteForm(false)}
                onSubmit={handleInviteSubmit}
                footer={(
                  <>
                    <button type="button" className="btn btn-secondary" onClick={() => setShowInviteForm(false)} disabled={modalBusy}>Cancel</button>
                    <button type="submit" className="btn btn-primary" disabled={modalBusy}>
                      {modalBusy ? 'Creating…' : 'Create admin'}
                    </button>
                  </>
                )}
              >
                <div className="form-group">
                  <label htmlFor="invite-email">Email address *</label>
                  <input
                    id="invite-email"
                    type="email"
                    value={inviteForm.email}
                    onChange={(e) => setInviteForm((prev) => ({ ...prev, email: e.target.value }))}
                    placeholder="name@company.com"
                    className="form-input"
                    required
                  />
                  <p className="form-hint">
                    If this is a Google (Gmail) address, they can also open the admin panel in the KinBech app with Google sign-in.
                  </p>
                </div>
                <div className="form-group">
                  <label>Role</label>
                  <OptionCards
                    value={inviteForm.role}
                    onChange={(role) => setInviteForm((prev) => ({ ...prev, role }))}
                    options={roleOptions.map((option) => ({ value: option.value, label: option.label, description: option.description }))}
                  />
                </div>
                {modalError ? <div className="u360-error">{modalError}</div> : null}
              </Modal>
            )}

            <div className="admins-table">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Admin</th>
                    <th>Email</th>
                    <th>Role</th>
                    <th>Access</th>
                    <th>2FA</th>
                    <th>Added</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {admins.map((admin) => (
                    <tr key={admin.id}>
                      <td>
                        <div className="admin-cell">
                          <div className="admin-avatar">{admin.name.charAt(0).toUpperCase()}</div>
                          <span className="admin-name">{admin.name}</span>
                        </div>
                      </td>
                      <td>{admin.email}</td>
                      <td>{getRoleBadge(admin.role)}</td>
                      <td className="access-cell">{getAccessList(admin.access)}</td>
                      <td>
                        <span className={`status-badge ${admin.twoFactorEnabled ? 'active' : 'pending'}`}>
                          {admin.twoFactorEnabled ? 'On' : 'Off'}
                        </span>
                      </td>
                      <td>{new Date(admin.createdAt).toLocaleDateString()}</td>
                      <td>
                        {isSuperAdmin ? (
                        <div className="action-buttons">
                          <button
                            type="button"
                            className="action-btn small"
                            onClick={() => openEdit(admin)}
                          >
                            Edit
                          </button>
                          {admin.twoFactorEnabled ? (
                            <button
                              type="button"
                              className="action-btn small"
                              onClick={() => handleResetTwoFactor(admin)}
                            >
                              Reset 2FA
                            </button>
                          ) : null}
                          {admin.role !== 'super_admin' && (
                            <button
                              onClick={() => handleRemoveAdmin(admin)}
                              className="action-btn small delete"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                        ) : <span className="form-hint">Super admin only</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <InfiniteLoader
              shown={admins.length}
              total={total}
              hasMore={hasMore}
              loading={loadingMore}
              onLoadMore={loadMore}
              label="admins"
            />
          </div>
        </div>

        <div className="platform-settings-section">
          <DailyPostLimits
            settings={platformSettings}
            canEdit={isFullAdmin}
            onSaved={(next) => setPlatformSettings((prev) => ({
              ...prev,
              individualDailyListings: next.individualDailyListings,
              shopDailyListings: next.shopDailyListings,
            }))}
          />

          <ReferralRules
            settings={platformSettings}
            canEdit={isFullAdmin}
            onSaved={(next) => setPlatformSettings((prev) => ({ ...prev, referral: next.referral }))}
          />

          <BoostPrices
            settings={platformSettings}
            canEdit={isFullAdmin}
            onSaved={(next) => setPlatformSettings((prev) => ({ ...prev, boostPlans: next.boostPlans }))}
          />

          <div className="card">
            <div className="card-header">
              <h3>Live demand board</h3>
            </div>
            <div className="settings-form">
              <p className="form-hint">Off by default. When on, a submitted buyer search can be stored as anonymous demand for nearby stores. Typing in the search box does not create demand.</p>
              <div className="form-group">
                <label>Live demand</label>
                <select
                  className="form-select"
                  value={platformSettings.liveDemand?.enabled ? 'on' : 'off'}
                  onChange={(e) => setPlatformSettings((prev) => ({
                    ...prev,
                    liveDemand: { ...(prev.liveDemand || {}), enabled: e.target.value === 'on' },
                  }))}
                >
                  <option value="off">Off</option>
                  <option value="on">On</option>
                </select>
              </div>
              <div className="form-group">
                <label>Store radius (km)</label>
                <input
                  type="number"
                  className="form-input"
                  min="1"
                  max="50"
                  value={platformSettings.liveDemand?.radiusKm ?? 5}
                  onChange={(e) => setPlatformSettings((prev) => ({
                    ...prev,
                    liveDemand: { ...(prev.liveDemand || {}), radiusKm: Number(e.target.value) },
                  }))}
                />
              </div>
              <div className="form-group">
                <label>Nearest in-stock stores to notify</label>
                <input
                  type="number"
                  className="form-input"
                  min="1"
                  max="10"
                  value={platformSettings.liveDemand?.notifyCount ?? 3}
                  onChange={(e) => setPlatformSettings((prev) => ({
                    ...prev,
                    liveDemand: { ...(prev.liveDemand || {}), notifyCount: Number(e.target.value) },
                  }))}
                />
              </div>
              <div className="form-group">
                <label>Per-store cooldown (minutes)</label>
                <input
                  type="number"
                  className="form-input"
                  min="0"
                  max="1440"
                  value={platformSettings.liveDemand?.cooldownMinutes ?? 30}
                  onChange={(e) => setPlatformSettings((prev) => ({
                    ...prev,
                    liveDemand: { ...(prev.liveDemand || {}), cooldownMinutes: Number(e.target.value) },
                  }))}
                />
              </div>
              <div className="form-group">
                <label>Per-store daily notify limit</label>
                <input
                  type="number"
                  className="form-input"
                  min="1"
                  max="100"
                  value={platformSettings.liveDemand?.dailyLimit ?? 10}
                  onChange={(e) => setPlatformSettings((prev) => ({
                    ...prev,
                    liveDemand: { ...(prev.liveDemand || {}), dailyLimit: Number(e.target.value) },
                  }))}
                />
              </div>
              <div className="form-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={async () => {
                    const response = await api.put('/auth/admin/settings', { liveDemand: platformSettings.liveDemand });
                    if (response.data.settings) setPlatformSettings(response.data.settings);
                    toast.success('Live demand settings saved');
                  }}
                >
                  Save live demand settings
                </button>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h3>WhatsApp status poster</h3>
            </div>
            <div className="settings-form">
              <p className="form-hint">Off by default. Sellers and field agents can make a 1080×1920 poster with the public shop name, logo, store QR, and main items. Phone numbers stay off the poster.</p>
              <div className="form-group">
                <label>Poster feature</label>
                <select
                  className="form-select"
                  value={platformSettings.statusPoster?.enabled ? 'on' : 'off'}
                  onChange={(e) => setPlatformSettings((prev) => ({
                    ...prev,
                    statusPoster: { ...(prev.statusPoster || {}), enabled: e.target.value === 'on' },
                  }))}
                >
                  <option value="off">Off</option>
                  <option value="on">On</option>
                </select>
              </div>
              <div className="form-group">
                <label>Items on the poster</label>
                <input
                  type="number"
                  className="form-input"
                  min="1"
                  max="6"
                  value={platformSettings.statusPoster?.itemCount ?? 3}
                  onChange={(e) => setPlatformSettings((prev) => ({
                    ...prev,
                    statusPoster: { ...(prev.statusPoster || {}), itemCount: Number(e.target.value) },
                  }))}
                />
              </div>
              <div className="form-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={async () => {
                    const response = await api.put('/auth/admin/settings', { statusPoster: platformSettings.statusPoster });
                    if (response.data.settings) setPlatformSettings(response.data.settings);
                    toast.success('Status poster settings saved');
                  }}
                >
                  Save poster settings
                </button>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h3>Push notification rules</h3>
            </div>
            <div className="settings-form">
              <p className="form-hint">Off by default. When on, light alerts are capped, quiet hours hold non-urgent pushes until 07:00 Nepal time, and phones draw the notification from a data message.</p>
              <div className="form-group">
                <label>Push rules</label>
                <select
                  className="form-select"
                  value={platformSettings.pushRules?.enabled ? 'on' : 'off'}
                  onChange={(e) => setPlatformSettings((prev) => ({
                    ...prev,
                    pushRules: { ...(prev.pushRules || {}), enabled: e.target.value === 'on' },
                  }))}
                >
                  <option value="off">Off</option>
                  <option value="on">On</option>
                </select>
              </div>
              <div className="form-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={async () => {
                    const response = await api.put('/auth/admin/settings', { pushRules: platformSettings.pushRules });
                    if (response.data.settings) setPlatformSettings(response.data.settings);
                    toast.success('Push rules saved');
                  }}
                >
                  Save push rules
                </button>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h3>Platform Settings</h3>
            </div>
            <div className="settings-form">
              <div className="form-group">
                <label>Listing Auto-Expiry (Days)</label>
                <input
                  type="number"
                  name="listingExpiryDays"
                  value={platformSettings.listingExpiryDays}
                  onChange={handleSettingsChange}
                  className="form-input"
                  min="1"
                />
                <p className="form-hint">0 keeps listings up. A number hides active listings older than that many days from the public app.</p>
              </div>

              <div className="form-group">
                <label>Minimum Listing Price (NPR)</label>
                <input
                  type="number"
                  name="minListingPrice"
                  value={platformSettings.minListingPrice}
                  onChange={handleSettingsChange}
                  className="form-input"
                  min="0"
                />
                <p className="form-hint">0 allows any price. New listings below this amount are rejected.</p>
              </div>

              <div className="form-group">
                <label>Default Currency</label>
                <select
                  name="defaultCurrency"
                  value={platformSettings.defaultCurrency}
                  onChange={handleSettingsChange}
                  className="form-select"
                >
                  <option value="NPR">NPR (Nepalese Rupee)</option>
                  <option value="USD">USD (US Dollar)</option>
                  <option value="EUR">EUR (Euro)</option>
                </select>
              </div>

              <div className="form-group">
                <label>Support Contact Email</label>
                <input
                  type="email"
                  name="supportEmail"
                  value={platformSettings.supportEmail}
                  onChange={handleSettingsChange}
                  className="form-input"
                />
                <p className="form-hint">Saved with the other platform settings</p>
              </div>

              <div className="form-actions">
                <button
                  onClick={handleSaveSettings}
                  className="btn btn-primary"
                >
                  Save Settings
                </button>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h3>Role Permissions</h3>
            </div>
            <div className="role-permissions">
              {roleOptions.map((role) => (
                <div key={role.value} className="role-permission-item">
                  <div className="role-permission-header">
                    <h4>{role.label}</h4>
                    <span className="role-description">{role.description}</span>
                  </div>
                  <div className="role-access-list">
                    {roleMenuAccess(role.value).map((section) => (
                      <span
                        key={section.key}
                        className={`access-item ${section.allowed ? 'allowed' : 'denied'}`}
                        title={section.partial ? `Only: ${section.partial.join(', ')}` : undefined}
                      >
                        {section.allowed
                          ? <Check className="item-icon" aria-hidden />
                          : <X className="item-icon" aria-hidden />}
                        {section.label}
                        {section.partial ? <small className="access-partial">({section.partial.join(', ')})</small> : null}
                      </span>
                    ))}
                    <span className={`access-item ${role.value === 'super_admin' ? 'allowed' : 'denied'}`}>
                      {role.value === 'super_admin'
                        ? <Check className="item-icon" aria-hidden />
                        : <X className="item-icon" aria-hidden />}
                      Add or edit admins
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {editingAdmin ? (
        <Modal
          icon={UserCog}
          title="Edit admin"
          subtitle={editingAdmin.email}
          size="md"
          busy={modalBusy}
          onClose={() => setEditingAdmin(null)}
          onSubmit={handleEditAdmin}
          footer={(
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setEditingAdmin(null)} disabled={modalBusy}>Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={modalBusy}>{modalBusy ? 'Saving…' : 'Save changes'}</button>
            </>
          )}
        >
          <div className="form-group">
            <label htmlFor="edit-admin-name">Name</label>
            <input
              id="edit-admin-name"
              className="form-input"
              value={editingAdmin.name}
              onChange={(e) => setEditingAdmin((prev) => ({ ...prev, name: e.target.value }))}
              required
            />
          </div>
          <div className="form-group">
            <label>Role</label>
            <OptionCards
              value={editingAdmin.role}
              onChange={(role) => setEditingAdmin((prev) => ({ ...prev, role }))}
              options={roleOptions.map((option) => ({ value: option.value, label: option.label, description: option.description }))}
            />
          </div>
          {modalError ? <div className="u360-error">{modalError}</div> : null}
        </Modal>
      ) : null}
    </div>
  );
};

export default Settings;