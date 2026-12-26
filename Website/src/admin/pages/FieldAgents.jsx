import { useCallback, useEffect, useState } from 'react';
import { Download, Plus, ToggleLeft, ToggleRight } from 'lucide-react';
import api from '../services/api';
import { toast } from '../components/Feedback';
import { useAuth } from '../context/AuthContext';

const TABS = [
  ['agents', 'Field agents'],
  ['assign', 'Assign'],
  ['plan', 'Market plan'],
  ['matrix', 'Matrix'],
  ['shops', 'Onboarded shops'],
  ['follow', 'Follow-up'],
];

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
  const [plan, setPlan] = useState({ name: '', category: '', area: '', phone: '', assignedTo: '' });
  const [assign, setAssign] = useState({ agentId: '', categories: '', areas: '', targetShops: '' });
  const [csv, setCsv] = useState('');
  const [overlap, setOverlap] = useState([]);
  const [categories, setCategories] = useState([]);
  const [filters, setFilters] = useState({ category: '', area: '', status: '', assigned: '' });

  const load = useCallback(async () => {
    const [a, t, s, f, m, c] = await Promise.all([
      api.get('/agents'),
      api.get('/admin/market-targets', { params: filters }),
      api.get('/admin/onboarded-shops'),
      api.get('/admin/follow-ups'),
      api.get('/admin/agent-matrix'),
      api.get('/admin/agent-categories'),
    ]);
    setAgents(a.data.agents || []);
    setSettings(a.data.settings || null);
    setTargets(t.data.targets || []);
    setCoverage(t.data.coverage || []);
    setShops(s.data.shops || []);
    setFollow(f.data.items || []);
    setMatrix(m.data);
    setCategories(c.data.categories || []);
  }, [filters]);

  useEffect(() => {
    load().catch(() => {});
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
                <tr><th>Agent</th><th>Area</th><th>Today</th><th>Week</th><th>Shops</th><th>Complete</th><th>Status</th></tr>
              </thead>
              <tbody>
                {agents.map((agent) => (
                  <tr key={agent.id}>
                    <td><button type="button" className="btn btn-link" onClick={() => openAgent(agent.id)}>{agent.name}</button><div className="user-email">{agent.phone}</div></td>
                    <td>{agent.area || '—'}</td>
                    <td>{agent.stats?.todayVisits || 0}</td>
                    <td>{agent.stats?.weekVisits || 0}</td>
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
