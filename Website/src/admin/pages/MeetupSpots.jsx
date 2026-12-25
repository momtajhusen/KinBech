import { useCallback, useEffect, useMemo, useState } from 'react';
import { MapContainer, Marker, Popup, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { AlertTriangle, Crosshair, Flag, MapPin, MessageSquareText, ShieldCheck, Store } from 'lucide-react';
import api from '../services/api';
import Modal, { ModalSwitch } from '../components/Modal';
import PromptModal from '../components/PromptModal';
import { confirmAction, toast } from '../components/Feedback';

const VALLEY_CENTER = [27.7, 85.33];
const TYPE_LABELS = {
  police: 'Police post',
  mall: 'Mall',
  supermarket: 'Supermarket',
  public: 'Busy public place',
  bank: 'Bank',
  other: 'Other',
};
const ISSUE_LABELS = {
  unsafe_area: 'Felt unsafe',
  poor_lighting: 'Poor lighting',
  closed: 'Was closed',
  hard_to_find: 'Hard to find',
  harassment: 'Harassment',
  other: 'Other',
};
const FILTERS = [
  { key: '', label: 'All' },
  { key: 'unverified', label: 'Pin not verified' },
  { key: 'needs_review', label: 'Needs review' },
  { key: 'flagged', label: 'Flagged' },
  { key: 'hidden', label: 'Hidden' },
];
const FLAG_PRESETS = ['Several users said it felt unsafe', 'Closed or no longer exists', 'Wrong location on the map', 'Not a public place'];
const EMPTY_FORM = {
  name: '',
  area: '',
  district: 'Kathmandu',
  address: '',
  type: 'public',
  lat: '',
  lng: '',
  hours: '',
  open24h: false,
  adminRating: 4,
  status: 'active',
};

const when = (value) =>
  value ? new Date(value).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—';

function scoreColor(spot) {
  if (spot.flagged || spot.status === 'hidden') return '#9CA3AF';
  if (spot.needsReview) return '#DC2626';
  if (spot.safetyScore >= 75) return '#047857';
  if (spot.safetyScore >= 60) return '#D97706';
  return '#DC2626';
}

const UNVERIFIED_RING = '#7C3AED';

const googleMapsUrl = (spot) => `https://www.google.com/maps/search/?api=1&query=${spot.lat},${spot.lng}`;

function pinIcon(spot, selected) {
  const size = selected ? 22 : 16;
  const ring = spot.pinVerified ? '#fff' : UNVERIFIED_RING;
  return L.divIcon({
    className: '',
    html: `<span style="display:block;width:${size}px;height:${size}px;border-radius:50%;background:${scoreColor(spot)};border:3px solid ${ring};box-shadow:0 1px 4px rgba(0,0,0,.4)"></span>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

const draftIcon = L.divIcon({
  className: '',
  html: '<span style="display:block;width:22px;height:22px;border-radius:50%;background:#2563EB;border:3px solid #fff;box-shadow:0 0 0 6px rgba(37,99,235,.25)"></span>',
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

function FlyTo({ spot }) {
  const map = useMap();
  useEffect(() => {
    if (spot?.lat != null) map.flyTo([spot.lat, spot.lng], Math.max(map.getZoom(), 15), { duration: 0.6 });
  }, [spot, map]);
  return null;
}

/** Leaflet measures its box on mount; inside a modal that box is still animating. */
function FixSize() {
  const map = useMap();
  useEffect(() => {
    const timer = setTimeout(() => map.invalidateSize(), 250);
    return () => clearTimeout(timer);
  }, [map]);
  return null;
}

function PickPoint({ onPick }) {
  useMapEvents({ click: (event) => onPick(event.latlng) });
  return null;
}

function Stat({ icon: Icon, title, value, color }) {
  return (
    <div className="stat-card" style={{ '--stat-accent': color }}>
      <div className="stat-icon" style={{ backgroundColor: `${color}18`, color }}>
        <Icon className="item-icon" aria-hidden />
      </div>
      <div className="stat-content">
        <h3>{title}</h3>
        <p className="stat-value">{value}</p>
      </div>
    </div>
  );
}

function SpotForm({ initial, areas, types, districts, onClose, onSaved }) {
  const [form, setForm] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (key) => (value) => setForm((prev) => ({ ...prev, [key]: value }));
  const point = Number.isFinite(Number(form.lat)) && form.lat !== '' && form.lng !== '' ? [Number(form.lat), Number(form.lng)] : null;

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      const body = { ...form, lat: Number(form.lat), lng: Number(form.lng), adminRating: Number(form.adminRating) };
      const response = initial.id
        ? await api.put(`/meetup-spots/admin/${initial.id}`, body)
        : await api.post('/meetup-spots/admin', body);
      onSaved(response.data.spot, !initial.id);
    } catch (err) {
      setError(err?.response?.data?.message || 'Could not save the spot');
      setBusy(false);
    }
  };

  return (
    <Modal
      icon={MapPin}
      title={initial.id ? 'Edit meetup spot' : 'Add meetup spot'}
      subtitle="Click the map to place the pin, or type the coordinates."
      size="lg"
      busy={busy}
      onClose={onClose}
      onSubmit={submit}
      footer={(
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save spot'}</button>
        </>
      )}
    >
      <div style={{ height: 260, borderRadius: 12, overflow: 'hidden', marginBottom: 12 }}>
        <MapContainer center={point || VALLEY_CENTER} zoom={point ? 16 : 12} scrollWheelZoom style={{ height: '100%' }}>
          <TileLayer attribution="&copy; OpenStreetMap" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
          <FixSize />
          <PickPoint onPick={(latlng) => setForm((prev) => ({ ...prev, lat: latlng.lat.toFixed(6), lng: latlng.lng.toFixed(6) }))} />
          {point ? (
            <Marker
              position={point}
              icon={draftIcon}
              draggable
              eventHandlers={{
                dragend: (event) => {
                  const ll = event.target.getLatLng();
                  setForm((prev) => ({ ...prev, lat: ll.lat.toFixed(6), lng: ll.lng.toFixed(6) }));
                },
              }}
            />
          ) : null}
        </MapContainer>
      </div>
      <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <div className="form-group">
          <label htmlFor="spot-name">Name</label>
          <input id="spot-name" className="form-input" maxLength={120} value={form.name} onChange={(e) => set('name')(e.target.value)} placeholder="e.g. Labim Mall" />
        </div>
        <div className="form-group">
          <label htmlFor="spot-area">Area / neighbourhood</label>
          <input id="spot-area" className="form-input" list="spot-areas" maxLength={60} value={form.area} onChange={(e) => set('area')(e.target.value)} placeholder="e.g. Pulchowk" />
          <datalist id="spot-areas">{areas.map((a) => <option key={a} value={a} />)}</datalist>
        </div>
        <div className="form-group">
          <label htmlFor="spot-district">District</label>
          <select id="spot-district" className="form-input" value={form.district} onChange={(e) => set('district')(e.target.value)}>
            {districts.map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
        </div>
        <div className="form-group">
          <label htmlFor="spot-type">Type</label>
          <select id="spot-type" className="form-input" value={form.type} onChange={(e) => set('type')(e.target.value)}>
            {types.map((t) => <option key={t} value={t}>{TYPE_LABELS[t] || t}</option>)}
          </select>
        </div>
        <div className="form-group" style={{ gridColumn: '1 / -1' }}>
          <label htmlFor="spot-address">Address</label>
          <input id="spot-address" className="form-input" maxLength={200} value={form.address} onChange={(e) => set('address')(e.target.value)} placeholder="Street, landmark" />
        </div>
        <div className="form-group">
          <label htmlFor="spot-lat">Latitude</label>
          <input id="spot-lat" className="form-input" inputMode="decimal" value={form.lat} onChange={(e) => set('lat')(e.target.value)} />
        </div>
        <div className="form-group">
          <label htmlFor="spot-lng">Longitude</label>
          <input id="spot-lng" className="form-input" inputMode="decimal" value={form.lng} onChange={(e) => set('lng')(e.target.value)} />
        </div>
        <div className="form-group">
          <label htmlFor="spot-hours">Opening hours (optional)</label>
          <input id="spot-hours" className="form-input" maxLength={80} value={form.hours} disabled={form.open24h} onChange={(e) => set('hours')(e.target.value)} placeholder="e.g. 10 AM – 8 PM" />
        </div>
        <div className="form-group">
          <label htmlFor="spot-rating">Safety rating (1–5)</label>
          <select id="spot-rating" className="form-input" value={form.adminRating} onChange={(e) => set('adminRating')(Number(e.target.value))}>
            {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{'★'.repeat(n)} {n}</option>)}
          </select>
          <p className="form-hint">Starting score; user answers after meetups move it up or down.</p>
        </div>
      </div>
      <ModalSwitch checked={form.open24h} onChange={set('open24h')} label="Open 24 hours" hint="Police posts usually are." />
      <ModalSwitch
        checked={form.status === 'active'}
        onChange={(on) => set('status')(on ? 'active' : 'hidden')}
        label="Show in the app"
        hint="Hidden spots stay here but buyers and sellers cannot pick them."
      />
      {error ? <div className="u360-error">{error}</div> : null}
    </Modal>
  );
}

function FeedbackModal({ spot, onClose }) {
  const [rows, setRows] = useState(null);
  useEffect(() => {
    api.get(`/meetup-spots/admin/${spot.id}/feedback`).then((r) => setRows(r.data.feedback)).catch(() => setRows([]));
  }, [spot.id]);
  return (
    <Modal icon={MessageSquareText} title={`Feedback · ${spot.name}`} subtitle={`${spot.votes.safe} safe · ${spot.votes.unsafe} unsafe · score ${spot.safetyScore}`} onClose={onClose}>
      {!rows ? (
        <div className="loading">Loading…</div>
      ) : rows.length ? (
        <ul className="u360-list" style={{ margin: 0 }}>
          {rows.map((row) => (
            <li key={row.id}>
              <div className="u360-li-main">
                <span className={`status-badge ${row.safe ? 'active' : 'rejected'}`}>{row.safe ? 'Safe' : 'Unsafe'}</span>{' '}
                {row.issue ? ISSUE_LABELS[row.issue] || row.issue : null}
              </div>
              {row.note ? <div>{row.note}</div> : null}
              <span className="u360-li-sub">
                {row.user?.name || 'User'} ({row.role}) · {when(row.at)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <div className="u360-empty">No answers yet.</div>
      )}
    </Modal>
  );
}

export default function MeetupSpots() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [area, setArea] = useState('');
  const [q, setQ] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [form, setForm] = useState(null);
  const [flagging, setFlagging] = useState(null);
  const [feedbackFor, setFeedbackFor] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await api.get('/meetup-spots/admin/list', { params: { status, area, q: q.trim() || undefined } });
      setData(response.data);
      setError('');
    } catch (err) {
      setError(err?.response?.data?.message || 'Could not load meetup spots');
    }
  }, [status, area, q]);

  useEffect(() => {
    const timer = setTimeout(load, q ? 300 : 0);
    return () => clearTimeout(timer);
  }, [load, q]);

  const spots = useMemo(() => data?.spots || [], [data]);
  const selected = spots.find((s) => s.id === selectedId) || null;
  const grouped = useMemo(() => {
    const map = new Map();
    spots.forEach((spot) => {
      if (!map.has(spot.area)) map.set(spot.area, []);
      map.get(spot.area).push(spot);
    });
    return [...map.entries()];
  }, [spots]);

  const replace = (spot) =>
    setData((prev) => (prev ? { ...prev, spots: prev.spots.map((s) => (s.id === spot.id ? spot : s)) } : prev));

  const onSaved = async (spot, created) => {
    setForm(null);
    toast.success(created ? `${spot.name} added` : `${spot.name} updated`, { title: 'Meetup spot saved' });
    setSelectedId(spot.id);
    await load();
  };

  const remove = async (spot) => {
    const ok = await confirmAction({
      title: `Delete ${spot.name}?`,
      message: 'Its feedback is removed too. Chat cards that already showed this spot keep their copy. To keep the history, hide or flag it instead.',
      confirmLabel: 'Delete spot',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await api.delete(`/meetup-spots/admin/${spot.id}`);
      toast.success(`${spot.name} deleted`);
      setSelectedId(null);
      await load();
    } catch {
      /* the API layer shows the error */
    }
  };

  const unflag = async (spot) => {
    try {
      const response = await api.post(`/meetup-spots/admin/${spot.id}/flag`, { flagged: false });
      replace(response.data.spot);
      toast.success(`${spot.name} is back in the app`, { title: 'Flag removed' });
      load();
    } catch {
      /* the API layer shows the error */
    }
  };

  const markReviewed = async (spot) => {
    try {
      const response = await api.post(`/meetup-spots/admin/${spot.id}/reviewed`);
      replace(response.data.spot);
      toast.success('Alert cleared until new unsafe answers come in.', { title: 'Marked reviewed' });
      load();
    } catch {
      /* the API layer shows the error */
    }
  };

  const verifyPin = async (spot, verified = true) => {
    const ids = spots.map((s) => s.id);
    const next = spots.slice(ids.indexOf(spot.id) + 1).concat(spots).find((s) => s.id !== spot.id && !s.pinVerified);
    try {
      const response = await api.post(`/meetup-spots/admin/${spot.id}/verify`, { verified });
      replace(response.data.spot);
      if (verified) {
        toast.success(next ? `Next: ${next.name}` : 'Every pin in this list is checked.', { title: `${spot.name} verified` });
        if (next) setSelectedId(next.id);
      } else {
        toast.success('It is back in the "Pin not verified" queue.', { title: 'Marked unverified' });
      }
      load();
    } catch {
      /* the API layer shows the error */
    }
  };

  const seed = async () => {
    setBusy(true);
    try {
      const response = await api.post('/meetup-spots/admin/seed');
      toast.success(`${response.data.added} built-in spots added (${response.data.total} in the list).`, { title: 'Built-in spots' });
      await load();
    } catch {
      /* the API layer shows the error */
    } finally {
      setBusy(false);
    }
  };

  if (error && !data) return <div className="card u360-empty">{error}</div>;
  if (!data) return <div className="loading">Loading meetup spots...</div>;
  const c = data.counts;

  return (
    <div>
      <div className="stats-grid">
        <Stat icon={MapPin} title="Spots" value={c.total} color="#2563EB" />
        <Stat icon={ShieldCheck} title="Live in app" value={c.live} color="#047857" />
        <Stat icon={AlertTriangle} title="Needs review" value={c.needsReview} color="#DC2626" />
        <Stat icon={Flag} title="Flagged" value={c.flagged} color="#D97706" />
        <Stat icon={Crosshair} title="Pins to verify" value={c.unverified ?? 0} color={UNVERIFIED_RING} />
      </div>

      <div className="card">
        <div className="card-header" style={{ flexWrap: 'wrap', gap: 8 }}>
          <div className="u360-chips">
            {FILTERS.map((f) => (
              <button key={f.key || 'all'} type="button" className={`u360-chip ${status === f.key ? 'on' : ''}`} onClick={() => setStatus(f.key)}>
                {f.label}
                {f.key === 'needs_review' && c.needsReview ? ` (${c.needsReview})` : ''}
                {f.key === 'unverified' && c.unverified ? ` (${c.unverified})` : ''}
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <select className="form-input" style={{ width: 200 }} value={area} onChange={(e) => setArea(e.target.value)}>
              <option value="">All areas</option>
              {data.areas.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
            <input className="form-input" style={{ width: 200 }} placeholder="Search name or address" value={q} onChange={(e) => setQ(e.target.value)} />
            <button type="button" className="btn btn-secondary" onClick={seed} disabled={busy}>Add built-in spots</button>
            <button type="button" className="btn btn-primary" onClick={() => setForm({ ...EMPTY_FORM, ...(area ? { area } : {}) })}>Add spot</button>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.1fr) minmax(0, 1fr)', gap: 16 }}>
          <div style={{ height: 560, borderRadius: 12, overflow: 'hidden' }}>
            <MapContainer center={VALLEY_CENTER} zoom={12} scrollWheelZoom style={{ height: '100%' }}>
              <TileLayer attribution="&copy; OpenStreetMap" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
              <FlyTo spot={selected} />
              {spots.filter((s) => s.lat != null).map((spot) => (
                <Marker key={spot.id} position={[spot.lat, spot.lng]} icon={pinIcon(spot, spot.id === selectedId)} eventHandlers={{ click: () => setSelectedId(spot.id) }}>
                  <Popup>
                    <strong>{spot.name}</strong>
                    <div>{spot.area} · {TYPE_LABELS[spot.type]}</div>
                    <div>Safety {spot.safetyScore}/100</div>
                    <div>{spot.pinVerified ? `Pin verified ${when(spot.pinVerifiedAt)}` : 'Pin not verified yet'}</div>
                  </Popup>
                </Marker>
              ))}
            </MapContainer>
          </div>

          <div style={{ maxHeight: 560, overflowY: 'auto' }}>
            {grouped.length ? grouped.map(([areaName, rows]) => (
              <div key={areaName} style={{ marginBottom: 12 }}>
                <h4 style={{ margin: '4px 0 6px' }}>{areaName} <span className="u360-li-sub">· {rows[0].district} · {rows.length}</span></h4>
                <ul className="u360-list" style={{ margin: 0 }}>
                  {rows.map((spot) => (
                    <li
                      key={spot.id}
                      onClick={() => setSelectedId(spot.id)}
                      style={{ cursor: 'pointer', outline: spot.id === selectedId ? '2px solid #2563EB' : 'none', borderRadius: 8 }}
                    >
                      <div className="u360-li-main" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span style={{ width: 10, height: 10, borderRadius: 5, background: scoreColor(spot), display: 'inline-block' }} />
                        <strong>{spot.name}</strong>
                        <span className="u360-li-sub">{TYPE_LABELS[spot.type]}</span>
                        {spot.flagged ? <span className="status-badge rejected">Flagged</span> : null}
                        {spot.needsReview ? <span className="status-badge rejected">Needs review</span> : null}
                        {spot.pinVerified ? null : <span className="status-badge" style={{ color: UNVERIFIED_RING }}>Pin not verified</span>}
                        {spot.status === 'hidden' ? <span className="status-badge">Hidden</span> : null}
                      </div>
                      <span className="u360-li-sub" style={{ display: 'block' }}>
                        {spot.address || '—'} · {spot.open24h ? 'Open 24h' : spot.hours || 'Hours not set'}
                      </span>
                      <span className="u360-li-sub" style={{ display: 'block' }}>
                        Safety {spot.safetyScore}/100 · admin {'★'.repeat(spot.adminRating)} · {spot.votes.safe} safe / {spot.votes.unsafe} unsafe · shared {spot.timesShared}×
                      </span>
                      {spot.flagged && spot.flagReason ? <span className="u360-li-sub" style={{ display: 'block', color: '#B45309' }}>Flag: {spot.flagReason}</span> : null}
                      {spot.id === selectedId ? (
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }} onClick={(e) => e.stopPropagation()}>
                          {spot.pinVerified ? (
                            <button type="button" className="btn btn-secondary btn-sm" onClick={() => verifyPin(spot, false)}>Mark pin unverified</button>
                          ) : (
                            <button type="button" className="btn btn-primary btn-sm" onClick={() => verifyPin(spot)}>Pin is correct</button>
                          )}
                          <a className="btn btn-secondary btn-sm" href={googleMapsUrl(spot)} target="_blank" rel="noreferrer">Check in Google Maps</a>
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setForm({ ...EMPTY_FORM, ...spot })}>Edit / move pin</button>
                          {spot.flagged ? (
                            <button type="button" className="btn btn-secondary btn-sm" onClick={() => unflag(spot)}>Unflag</button>
                          ) : (
                            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setFlagging(spot)}>Flag</button>
                          )}
                          {spot.needsReview ? (
                            <button type="button" className="btn btn-secondary btn-sm" onClick={() => markReviewed(spot)}>Mark reviewed</button>
                          ) : null}
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setFeedbackFor(spot)}>Feedback</button>
                          <a className="btn btn-secondary btn-sm" href={spot.shareUrl} target="_blank" rel="noreferrer">Public page</a>
                          <button type="button" className="btn btn-sm u360-danger-btn" onClick={() => remove(spot)}>Delete</button>
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            )) : (
              <div className="u360-empty">
                <Store className="item-icon" aria-hidden /> No spots match. Add one or load the built-in list.
              </div>
            )}
          </div>
        </div>
        <p className="form-hint">
          Pins: green = safe, amber = fair, red = low score or needs review, grey = flagged or hidden. A purple ring means the pin has not been
          checked yet. Built-in spots start unchecked because their coordinates are approximate: open each one, compare it in Google Maps, then
          press "Pin is correct", or use "Edit / move pin" to drag it to the right place (moving a pin marks it verified). A spot needs review
          after 2 unsafe answers (or 1 when its score is under 60). Flagged spots disappear from the picker; chat cards that already show them get
          a warning.
        </p>
      </div>

      {form ? (
        <SpotForm
          initial={form}
          areas={data.areas}
          types={data.types}
          districts={data.districts}
          onClose={() => setForm(null)}
          onSaved={onSaved}
        />
      ) : null}

      {flagging ? (
        <PromptModal
          icon={Flag}
          tone="warning"
          title={`Flag ${flagging.name}?`}
          subtitle="It is hidden from the meetup picker, and people who already shared it see this reason."
          field={{ label: 'Reason', required: true, presets: FLAG_PRESETS, maxLength: 300 }}
          confirmLabel="Flag spot"
          onClose={() => setFlagging(null)}
          onConfirm={async (reason) => {
            const response = await api.post(`/meetup-spots/admin/${flagging.id}/flag`, { flagged: true, reason });
            replace(response.data.spot);
            toast.success(`${flagging.name} is hidden from the picker`, { title: 'Spot flagged' });
            setFlagging(null);
            load();
          }}
        />
      ) : null}

      {feedbackFor ? <FeedbackModal spot={feedbackFor} onClose={() => setFeedbackFor(null)} /> : null}
    </div>
  );
}
