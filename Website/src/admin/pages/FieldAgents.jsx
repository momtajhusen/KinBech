import { useCallback, useEffect, useState } from 'react';
import { Download, Plus, ToggleLeft, ToggleRight } from 'lucide-react';
import { MapContainer, Marker, Polyline, Popup, TileLayer } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import api from '../services/api';
import { toast } from '../components/Feedback';
import { useAuth } from '../context/AuthContext';

const VALLEY_CENTER = [27.7, 85.33];

const TABS = [
  ['agents', 'Field agents'],
  ['assign', 'Assign'],
  ['plan', 'Market plan'],
  ['route', 'Route'],
  ['performance', 'Performance'],
  ['ranking', 'Ranking'],
  ['photos', 'Photo review'],
  ['alerts', 'Geo-fence alerts'],
  ['matrix', 'Matrix'],
  ['shops', 'Onboarded shops'],
  ['follow', 'Follow-up'],
];

function stopIcon(order) {
  return L.divIcon({
    className: '',
    html: `<span style="display:flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:50%;background:#047857;color:#fff;font-size:12px;font-weight:700;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.35)">${order}</span>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
  });
}

function fmt(value) {
  if (!value) return '—';
  try {
    return new Date(value).toLocaleString();
  } catch {
    return String(value);
  }
}

export default function FieldAgents() {
  const { user } = useAuth();
  const canManage = user?.role === 'super_admin';
  const [tab, setTab] = useState('agents');
  const [agents, setAgents] = useState([]);
  const [settings, setSettings] = useState(null);
  const [targets, setTargets] = useState([]);
  const [coverage, setCoverage] = useState([]);
  const [shops, setShops] = useState([]);
  const [follow, setFollow] = useState([]);
  const [matrix, setMatrix] = useState(null);
  const [detail, setDetail] = useState(null);
  const [visit, setVisit] = useState(null);
  const [form, setForm] = useState({ phone: '', area: '' });
  const [plan, setPlan] = useState({ name: '', category: '', area: '', phone: '', assignedTo: '', lat: '', lng: '' });
  const [routeAgentId, setRouteAgentId] = useState('');
  const [routePlan, setRoutePlan] = useState(null);
  const [performance, setPerformance] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [randomReview, setRandomReview] = useState(null);
  const [alerts, setAlerts] = useState([]);
  const [reviewNote, setReviewNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [assign, setAssign] = useState({ agentId: '', categories: '', areas: '', targetShops: '' });
  const [csv, setCsv] = useState('');
  const [overlap, setOverlap] = useState([]);
  const [categories, setCategories] = useState([]);
  const [filters, setFilters] = useState({ category: '', area: '', status: '', assigned: '' });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [a, t, s, f, m, c, p, board, photos, fence] = await Promise.all([
        api.get('/agents'),
        api.get('/admin/market-targets', { params: filters }),
        api.get('/admin/onboarded-shops'),
        api.get('/admin/follow-ups'),
        api.get('/admin/agent-matrix'),
        api.get('/admin/agent-categories'),
        api.get('/admin/agent-performance'),
        api.get('/admin/agent-leaderboard'),
        api.get('/admin/agent-photo-reviews', { params: { status: 'pending' } }),
        api.get('/admin/agent-alerts'),
      ]);
      setAgents(a.data.agents || []);
      setSettings(a.data.settings || null);
      setTargets(t.data.targets || []);
      setCoverage(t.data.coverage || []);
      setShops(s.data.shops || []);
      setFollow(f.data.items || []);
      setMatrix(m.data);
      setCategories(c.data.categories || []);
      setPerformance(p.data.agents || []);
      setLeaderboard(board.data.agents || []);
      setReviews(photos.data.reviews || []);
      setAlerts(fence.data.alerts || []);
      setError('');
    } catch (err) {
      setError(err?.response?.data?.message || 'Could not load field agents.');
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    load();
  }, [load]);

  const addAgent = async () => {
    const payload = form.phone.includes('@') ? { email: form.phone, area: form.area } : { phone: form.phone, area: form.area };
    await api.post('/agents', payload);
    toast.success('Agent can switch on Field agent mode in the app.');
    setForm({ phone: '', area: '' });
    load();
  };

  const openAgent = async (id) => {
    const { data } = await api.get(`/agents/${id}`);
    setDetail(data);
    setVisit(null);
  };

  const openVisit = async (id) => {
    const { data } = await api.get(`/admin/visits/${id}`);
    setVisit(data);
  };

  const loadRoute = async (agentId) => {
    setRouteAgentId(agentId);
    if (!agentId) {
      setRoutePlan(null);
      return;
    }
    const { data } = await api.get('/admin/agent-routes', { params: { agentId } });
    setRoutePlan(data);
  };

  const download = async (kind) => {
    const response = await api.get('/admin/agents-export', { params: { kind }, responseType: 'blob' });
    const url = URL.createObjectURL(response.data);
    const link = document.createElement('a');
    link.href = url;
    link.download = `kinbech-field-${kind}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Field agents</h1>
          <p className="page-subtitle">Who visited which shop, what was finished, and how interested the shopkeeper was.</p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn btn-secondary" onClick={() => download('visits')}><Download size={16} /> Visits CSV</button>
          <button type="button" className="btn btn-secondary" onClick={() => download('shops')}><Download size={16} /> Shops CSV</button>
        </div>
      </div>

      {canManage && settings ? (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="card-header">
            <div>
              <h3>Field agents feature</h3>
              <p className="form-hint">Turn the whole flow off without deleting visit history. Complete needs {settings.minItems} active items.</p>
            </div>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={async () => {
                await api.put('/auth/admin/settings', { fieldAgents: { enabled: !settings.enabled } });
                load();
              }}
            >
              {settings.enabled ? <ToggleRight size={16} /> : <ToggleLeft size={16} />}
              {settings.enabled ? 'On' : 'Off'}
            </button>
          </div>
          <div className="card-header" style={{ marginTop: 12 }}>
            <div>
              <h3>Rate list photos</h3>
              <p className="form-hint">Off by default. When on, a trained agent can turn a linked shop’s rate-list photo into store drafts. Nothing goes live until the shopkeeper reviews and publishes.</p>
            </div>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={async () => {
                await api.put('/auth/admin/settings', { fieldAgents: { rateListEnabled: !settings.rateListEnabled } });
                load();
              }}
            >
              {settings.rateListEnabled ? <ToggleRight size={16} /> : <ToggleLeft size={16} />}
              {settings.rateListEnabled ? 'On' : 'Off'}
            </button>
          </div>
        </div>
      ) : null}

      {loading ? <div className="loading">Loading field agents…</div> : null}
      {error ? (
        <div className="card" style={{ marginBottom: 16 }}>
          <p>{error}</p>
          <button type="button" className="btn btn-secondary" onClick={load}>Retry</button>
        </div>
      ) : null}

      <div className="hub-tabs" style={{ marginBottom: 16 }}>
        {TABS.map(([key, label]) => (
          <button key={key} type="button" className={`hub-tab ${tab === key ? 'is-active' : ''}`} onClick={() => { setTab(key); setDetail(null); setVisit(null); }}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'agents' && !detail ? (
        <>
          {canManage ? (
            <div className="card" style={{ marginBottom: 16 }}>
              <h3>Add a field agent</h3>
              <p className="form-hint">The person must already have a KinBech account. They stay a normal user and switch into agent mode.</p>
              <div className="settings-form">
                <input className="form-input" placeholder="Phone or email" value={form.phone} onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))} />
                <input className="form-input" placeholder="Area" value={form.area} onChange={(e) => setForm((p) => ({ ...p, area: e.target.value }))} />
                <button type="button" className="btn btn-primary" onClick={addAgent}><Plus size={16} /> Add agent</button>
              </div>
            </div>
          ) : null}
          <div className="table-container">
            <table className="data-table">
              <thead>
                <tr><th>Agent</th><th>Area</th><th>Today</th><th>Week</th><th>Streak</th><th>Training</th><th>Shops</th><th>Complete</th><th>Status</th></tr>
              </thead>
              <tbody>
                {agents.map((agent) => (
                  <tr key={agent.id}>
                    <td><button type="button" className="btn btn-link" onClick={() => openAgent(agent.id)}>{agent.name}</button><div className="user-email">{agent.phone}</div></td>
                    <td>{agent.area || '—'}</td>
                    <td>{agent.stats?.todayVisits || 0}</td>
                    <td>{agent.stats?.weekVisits || 0}</td>
                    <td>{agent.streak?.current || 0}{agent.streak?.incentive ? ' · 5-day' : ''}</td>
                    <td>{agent.trainingPassed ? 'Passed' : 'Needed'}</td>
                    <td>{agent.stats?.shops || 0}</td>
                    <td>{agent.stats?.complete || 0}</td>
                    <td>
                      {canManage ? (
                        <button type="button" className="btn btn-secondary" onClick={async () => { await api.patch(`/agents/${agent.id}`, { active: !agent.active }); load(); }}>
                          {agent.active ? 'On' : 'Off'}
                        </button>
                      ) : (agent.active ? 'On' : 'Off')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}

      {tab === 'agents' && detail && !visit ? (
        <div className="card">
          <button type="button" className="btn btn-secondary" onClick={() => setDetail(null)}>Back</button>
          <h3>{detail.agent?.name}</h3>
          <p>
            Visits {detail.agent?.performance?.visits || 0}
            {' · '}completion {detail.agent?.performance?.completionRate || 0}%
            {' · '}avg {detail.agent?.performance?.avgMinutes || 0} min
          </p>
          <p>
            Streak {detail.agent?.streak?.current || 0}
            {detail.agent?.streak?.incentive ? ' · five-day incentive' : ''}
            {' · '}Training {detail.agent?.trainingPassed ? `passed (${detail.agent?.trainingScore || 0}/5)` : 'needed'}
            {' · '}Month points {detail.agent?.monthPoints || 0}
            {detail.agent?.monthBadge === 'top' ? ' · Top performer' : ''}
          </p>
          <p className="form-hint">Duty</p>
          {(detail.duty || []).map((row) => (
            <p key={row.id}>{(row.categories || []).join(', ') || 'Any category'} · {(row.areas || []).join(', ') || 'Any area'} {row.targetShops ? `· target ${row.targetShops}` : ''}</p>
          ))}
          <p className="form-hint">Category progress</p>
          {(detail.categoryProgress || []).map((row) => (
            <p key={row.category}>{row.category}: planned {row.planned}, onboarded {row.onboarded}, complete {row.complete}</p>
          ))}
          <h4>Visits</h4>
          {(detail.visits || []).map((row) => (
            <button key={row.id} type="button" className="btn btn-link" style={{ display: 'block' }} onClick={() => openVisit(row.id)}>
              {row.shopName || row.targetName || row.shopkeeperName} · {row.status} · {fmt(row.startedAt)}
            </button>
          ))}
        </div>
      ) : null}

      {visit ? (
        <div className="card">
          <button type="button" className="btn btn-secondary" onClick={() => setVisit(null)}>Back to visits</button>
          <h3>{visit.visit?.shopName || visit.visit?.targetName}</h3>
          <p>Start GPS: {visit.visit?.startGeo?.lat}, {visit.visit?.startGeo?.lng} · {fmt(visit.visit?.startedAt)}</p>
          <p>End GPS: {visit.visit?.endGeo?.lat}, {visit.visit?.endGeo?.lng} · {fmt(visit.visit?.endedAt)} {visit.visit?.gpsFar ? '· far from shop' : ''}</p>
          <p>Shopkeeper: {visit.visit?.shopkeeperName} · {visit.visit?.shopkeeperPhone}</p>
          <p>Interest: {visit.visit?.interest} · items {visit.visit?.itemCount}</p>
          {(visit.visit?.steps || []).map((step) => (
            <div key={step.key} style={{ marginBottom: 8 }}>
              <strong>{step.done ? '✓' : '○'} {step.key}</strong> {fmt(step.doneAt)}
              {step.photoUrl ? <div><a href={step.photoUrl} target="_blank" rel="noreferrer">Photo</a></div> : null}
            </div>
          ))}
          <h4>Timeline</h4>
          {(visit.timeline || []).map((event) => (
            <p key={event.id}>{event.type} · {event.byName || 'system'} · {fmt(event.at)}</p>
          ))}
        </div>
      ) : null}

      {tab === 'assign' ? (
        <div className="card">
          <h3>Assign category and area</h3>
          <p className="form-hint">Optional. Without an assignment the agent can add any shop. Overlap is a warning only.</p>
          {canManage ? (
            <div className="settings-form">
              <select className="form-input" value={assign.agentId} onChange={(e) => setAssign((p) => ({ ...p, agentId: e.target.value }))}>
                <option value="">Pick agent</option>
                {agents.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
              </select>
              <input className="form-input" placeholder="Categories, comma separated" value={assign.categories} onChange={(e) => setAssign((p) => ({ ...p, categories: e.target.value }))} />
              <input className="form-input" placeholder="Areas, comma separated" value={assign.areas} onChange={(e) => setAssign((p) => ({ ...p, areas: e.target.value }))} />
              <input className="form-input" placeholder="Target shop count (optional)" value={assign.targetShops} onChange={(e) => setAssign((p) => ({ ...p, targetShops: e.target.value }))} />
              <button
                type="button"
                className="btn btn-primary"
                onClick={async () => {
                  const { data } = await api.post('/admin/agent-assignments', {
                    agentId: assign.agentId,
                    categories: assign.categories.split(',').map((item) => item.trim()).filter(Boolean),
                    areas: assign.areas.split(',').map((item) => item.trim()).filter(Boolean),
                    targetShops: assign.targetShops,
                  });
                  setOverlap(data.overlaps || []);
                  toast.success('Assignment saved');
                  load();
                }}
              >
                Assign
              </button>
            </div>
          ) : null}
          {overlap.length ? <p className="form-hint">Overlap warning: {overlap.map((row) => `${row.agentName} (${row.categories.join(', ')})`).join('; ')}</p> : null}
        </div>
      ) : null}

      {tab === 'plan' ? (
        <>
          {canManage ? (
            <div className="card" style={{ marginBottom: 16 }}>
              <h3>Add a target</h3>
              <div className="settings-form">
                <input className="form-input" placeholder="Shop name (optional)" value={plan.name} onChange={(e) => setPlan((p) => ({ ...p, name: e.target.value }))} />
                <select className="form-input" value={plan.category} onChange={(e) => setPlan((p) => ({ ...p, category: e.target.value }))}>
                  <option value="">Category</option>
                  {categories.map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
                <input className="form-input" placeholder="Area or ward" value={plan.area} onChange={(e) => setPlan((p) => ({ ...p, area: e.target.value }))} />
                <input className="form-input" placeholder="Phone (optional)" value={plan.phone} onChange={(e) => setPlan((p) => ({ ...p, phone: e.target.value }))} />
                <input className="form-input" placeholder="Latitude (optional)" value={plan.lat} onChange={(e) => setPlan((p) => ({ ...p, lat: e.target.value }))} />
                <input className="form-input" placeholder="Longitude (optional)" value={plan.lng} onChange={(e) => setPlan((p) => ({ ...p, lng: e.target.value }))} />
                <select className="form-input" value={plan.assignedTo} onChange={(e) => setPlan((p) => ({ ...p, assignedTo: e.target.value }))}>
                  <option value="">Unassigned</option>
                  {agents.map((agent) => <option key={agent.id} value={agent.userId}>{agent.name}</option>)}
                </select>
                <button type="button" className="btn btn-primary" onClick={async () => { await api.post('/admin/market-targets', plan); load(); }}>Add target</button>
              </div>
              <h4>CSV import</h4>
              <p className="form-hint">name, category, area, phone</p>
              <textarea className="form-input" rows={4} value={csv} onChange={(e) => setCsv(e.target.value)} />
              <button type="button" className="btn btn-secondary" onClick={async () => { await api.post('/admin/market-targets/import', { csv }); setCsv(''); load(); }}>Import CSV</button>
            </div>
          ) : null}
          <div className="card" style={{ marginBottom: 16 }}>
            <h3>Coverage</h3>
            {coverage.map((row) => (
              <p key={row.category}>{row.category}: planned {row.planned}, onboarded {row.onboarded}, complete {row.complete}</p>
            ))}
          </div>
          <div className="settings-form" style={{ marginBottom: 12 }}>
            <input className="form-input" placeholder="Category" value={filters.category} onChange={(e) => setFilters((p) => ({ ...p, category: e.target.value }))} />
            <input className="form-input" placeholder="Area" value={filters.area} onChange={(e) => setFilters((p) => ({ ...p, area: e.target.value }))} />
            <input className="form-input" placeholder="Status" value={filters.status} onChange={(e) => setFilters((p) => ({ ...p, status: e.target.value }))} />
          </div>
          <div className="table-container">
            <table className="data-table">
              <thead><tr><th>Shop</th><th>Category</th><th>Area</th><th>Status</th><th>Agent</th><th /></tr></thead>
              <tbody>
                {targets.map((target) => (
                  <tr key={target.id}>
                    <td>{target.name || '—'}</td>
                    <td>{target.category}</td>
                    <td>{target.area}</td>
                    <td>{target.status}</td>
                    <td>{target.assignedName || 'Open'}</td>
                    <td>
                      {canManage ? (
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={async () => {
                            await api.patch(`/admin/market-targets/${target.id}`, { assignedTo: target.assignedTo ? '' : agents[0]?.userId });
                            load();
                          }}
                        >
                          {target.assignedTo ? 'Unassign' : 'Assign first agent'}
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}

      {tab === 'route' ? (
        <div className="card">
          <h3>Daily route</h3>
          <p className="form-hint">Assigned shops still to finish, joined in a short nearest-stop order for the day.</p>
          <select className="form-input" value={routeAgentId} onChange={(e) => loadRoute(e.target.value)} style={{ marginBottom: 12 }}>
            <option value="">Pick agent</option>
            {agents.map((agent) => <option key={agent.id} value={agent.userId}>{agent.name}</option>)}
          </select>
          {routePlan ? (
            <>
              <p>{routePlan.stopCount || 0} mapped stops · {routePlan.totalKm || 0} km</p>
              <div style={{ height: 360, borderRadius: 12, overflow: 'hidden', marginBottom: 12 }}>
                <MapContainer
                  center={routePlan.route?.[0] ? [routePlan.route[0].lat, routePlan.route[0].lng] : VALLEY_CENTER}
                  zoom={13}
                  scrollWheelZoom
                  style={{ height: '100%' }}
                >
                  <TileLayer attribution="&copy; OpenStreetMap" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
                  {(routePlan.route || []).length > 1 ? (
                    <Polyline positions={(routePlan.route || []).map((stop) => [stop.lat, stop.lng])} pathOptions={{ color: '#047857', weight: 4 }} />
                  ) : null}
                  {(routePlan.route || []).map((stop) => (
                    <Marker key={stop.id} position={[stop.lat, stop.lng]} icon={stopIcon(stop.order)}>
                      <Popup>{stop.order}. {stop.name} · {stop.area || stop.category}</Popup>
                    </Marker>
                  ))}
                </MapContainer>
              </div>
              {(routePlan.route || []).map((stop) => (
                <p key={stop.id}>{stop.order}. {stop.name} · {stop.area || '—'} · {stop.legKm || 0} km from previous</p>
              ))}
              {(routePlan.unmapped || []).length ? (
                <>
                  <h4>No map pin yet</h4>
                  {(routePlan.unmapped || []).map((stop) => (
                    <p key={stop.id}>{stop.name} · {stop.area || stop.category}</p>
                  ))}
                </>
              ) : null}
            </>
          ) : <p className="form-hint">Pick an agent to see today’s route.</p>}
        </div>
      ) : null}

      {tab === 'ranking' ? (
        <div className="card">
          <h3>Monthly leaderboard</h3>
          <p className="form-hint">Points come from submitted visits, complete shops, streak, photo reviews, and the five-day bonus. First place gets the top performer badge.</p>
          {!leaderboard.length ? <p className="form-hint">No agents on the board yet.</p> : (
            <div className="table-container">
              <table className="data-table">
                <thead><tr><th>Rank</th><th>Agent</th><th>Points</th><th>Visits</th><th>Streak</th><th>Badge</th></tr></thead>
                <tbody>
                  {leaderboard.map((agent) => (
                    <tr key={agent.id}>
                      <td>#{agent.rank}</td>
                      <td>{agent.name}</td>
                      <td>{agent.points || 0}</td>
                      <td>{agent.submitted || 0}</td>
                      <td>{agent.currentStreak || 0}</td>
                      <td>{agent.badge === 'top' ? 'Top performer' : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}

      {tab === 'photos' ? (
        <div className="card">
          <h3>Photo quality check</h3>
          <p className="form-hint">Review a random pending visit photo, then approve or flag it. Flagged photos go back to the agent.</p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={async () => {
              const { data } = await api.get('/admin/agent-photo-reviews/random');
              setRandomReview(data.review || null);
              setReviewNote('');
              if (!data.review) toast.success('No pending photos right now.');
            }}
          >
            Random photo
          </button>
          {randomReview ? (
            <div style={{ marginTop: 16 }}>
              <p><strong>{randomReview.agentName}</strong> · {randomReview.shopName || randomReview.stepKey}</p>
              <img src={randomReview.photoUrl} alt="" style={{ width: '100%', maxWidth: 420, borderRadius: 12 }} />
              <input className="form-input" placeholder="Note for the agent" value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} style={{ marginTop: 8 }} />
              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                <button type="button" className="btn btn-primary" onClick={async () => { await api.patch(`/admin/agent-photo-reviews/${randomReview.id}`, { status: 'approved', note: reviewNote }); setRandomReview(null); load(); }}>Approve</button>
                <button type="button" className="btn btn-secondary" onClick={async () => { await api.patch(`/admin/agent-photo-reviews/${randomReview.id}`, { status: 'flagged', note: reviewNote }); setRandomReview(null); load(); }}>Flag</button>
              </div>
            </div>
          ) : null}
          <h4 style={{ marginTop: 16 }}>Pending queue</h4>
          {!reviews.length ? <p className="form-hint">No photos waiting for review.</p> : reviews.map((row) => (
            <button key={row.id} type="button" className="btn btn-link" style={{ display: 'block' }} onClick={() => setRandomReview(row)}>
              {row.agentName} · {row.stepKey} · {row.shopName || 'Visit'}
            </button>
          ))}
        </div>
      ) : null}

      {tab === 'alerts' ? (
        <div className="card">
          <h3>Geo-fence alerts</h3>
          <p className="form-hint">Shown when a visit starts or continues outside the assigned mapped shops or area.</p>
          {!alerts.length ? <p className="form-hint">No geo-fence alerts.</p> : alerts.map((alert) => (
            <div key={alert.id} style={{ marginBottom: 12 }}>
              <strong>{alert.title}</strong>
              <p>{alert.agentName} · {alert.body}</p>
              <p className="form-hint">{fmt(alert.createdAt)} · {alert.status}</p>
              {alert.status === 'open' ? (
                <button type="button" className="btn btn-secondary" onClick={async () => { await api.patch(`/admin/agent-alerts/${alert.id}`, { status: 'acknowledged' }); load(); }}>Acknowledge</button>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      {tab === 'performance' ? (
        <div className="table-container">
          <table className="data-table">
            <thead>
              <tr><th>Agent</th><th>Visits</th><th>Submitted</th><th>Completion</th><th>Avg time</th><th>Status</th></tr>
            </thead>
            <tbody>
              {performance.map((agent) => (
                <tr key={agent.id}>
                  <td>{agent.name}<div className="user-email">{agent.phone}</div></td>
                  <td>{agent.visits || 0}</td>
                  <td>{agent.submitted || 0}</td>
                  <td>{agent.completionRate || 0}%</td>
                  <td>{agent.avgMinutes || 0} min</td>
                  <td>{agent.active ? 'On' : 'Off'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {tab === 'matrix' && matrix ? (
        <div className="card">
          <h3>Agent × category</h3>
          <div className="table-container">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Category</th>
                  {(matrix.agents || []).map((agent) => <th key={agent.userId}>{agent.name}</th>)}
                </tr>
              </thead>
              <tbody>
                {(matrix.categories || []).map((category) => (
                  <tr key={category}>
                    <td>{category}</td>
                    {(matrix.agents || []).map((agent) => {
                      const cell = matrix.cells?.[category]?.[agent.userId] || {};
                      return <td key={agent.userId}>{cell.planned || 0} / {cell.onboarded || 0} / {cell.complete || 0}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h4>Categories with no agent</h4>
          <p>{(matrix.unassignedCategories || []).join(', ') || 'None'}</p>
        </div>
      ) : null}

      {tab === 'shops' ? (
        <div className="table-container">
          <table className="data-table">
            <thead><tr><th>Shop</th><th>Agent</th><th>Status</th><th>Interest</th><th>Items</th><th>Next visit</th></tr></thead>
            <tbody>
              {shops.map((shop) => (
                <tr key={shop.id}>
                  <td>{shop.name}</td>
                  <td>{shop.agentName}</td>
                  <td>{shop.onboardingStatus}</td>
                  <td>{shop.interest || '—'}</td>
                  <td>{shop.itemCount}</td>
                  <td>{fmt(shop.nextVisitAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {tab === 'follow' ? (
        <div className="table-container">
          <table className="data-table">
            <thead><tr><th>Shop</th><th>Agent</th><th>Interest</th><th>Next visit</th><th>Phone</th></tr></thead>
            <tbody>
              {follow.map((item) => (
                <tr key={item.visitId}>
                  <td>{item.shopName}</td>
                  <td>{item.agentName}</td>
                  <td>{item.interest}</td>
                  <td>{fmt(item.nextVisitAt)}</td>
                  <td>{item.shopkeeperPhone}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
