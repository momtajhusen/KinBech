import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { MapContainer, Marker, TileLayer } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import DirectionsRounded from '@mui/icons-material/DirectionsRounded';
import ShieldRounded from '@mui/icons-material/ShieldRounded';
import WarningAmberRounded from '@mui/icons-material/WarningAmberRounded';
import { api } from '../services/api';
import Footer from '../components/Footer';

const TYPE_LABELS = {
  police: 'Police post',
  mall: 'Mall',
  supermarket: 'Supermarket',
  public: 'Busy public place',
  bank: 'Bank',
  other: 'Public place',
};

const pin = L.divIcon({
  className: '',
  html: '<span style="display:block;width:24px;height:24px;border-radius:50%;background:#047857;border:4px solid #fff;box-shadow:0 0 0 8px rgba(4,120,87,.2)"></span>',
  iconSize: [24, 24],
  iconAnchor: [12, 12],
});

/** Opened from a "safe meetup spot" link someone shared from a KinBech chat. */
export default function MeetupSpotPage() {
  const { id } = useParams();
  const [spot, setSpot] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.getMeetupSpot(id)
      .then((data) => setSpot(data.spot))
      .catch((err) => setError(err.message || 'This meetup spot is not available'));
  }, [id]);

  if (error) {
    return (
      <main className="page-main" style={{ padding: '6rem 1.5rem', textAlign: 'center' }}>
        <h1>Meetup spot not found</h1>
        <p>{error}</p>
        <Link to="/safety" className="btn btn-primary">Meetup safety tips</Link>
      </main>
    );
  }
  if (!spot) return <main className="page-main" style={{ padding: '6rem 1.5rem', textAlign: 'center' }}>Loading…</main>;

  return (
    <>
      <main className="page-main" style={{ maxWidth: 760, margin: '0 auto', padding: '6rem 1.25rem 3rem' }}>
        <p style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#047857', fontWeight: 700, margin: 0 }}>
          <ShieldRounded fontSize="small" /> KinBech safe meetup spot
        </p>
        <h1 style={{ margin: '0.4rem 0' }}>{spot.name}</h1>
        <p style={{ margin: 0, opacity: 0.8 }}>
          {spot.area}, {spot.district} · {TYPE_LABELS[spot.type] || TYPE_LABELS.other}
        </p>
        {spot.address ? <p style={{ margin: '0.25rem 0 0', opacity: 0.8 }}>{spot.address}</p> : null}

        {spot.flagged ? (
          <div role="alert" style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginTop: 16, padding: 12, borderRadius: 12, background: '#FEF3C7', color: '#92400E' }}>
            <WarningAmberRounded />
            <span>
              <strong>KinBech no longer recommends this spot.</strong> {spot.flagReason} Pick another busy public place before you meet.
            </span>
          </div>
        ) : null}

        <div style={{ height: 340, borderRadius: 16, overflow: 'hidden', margin: '1.25rem 0' }}>
          <MapContainer center={[spot.lat, spot.lng]} zoom={16} scrollWheelZoom={false} style={{ height: '100%' }}>
            <TileLayer attribution="&copy; OpenStreetMap" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
            <Marker position={[spot.lat, spot.lng]} icon={pin} />
          </MapContainer>
        </div>

        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          <a className="btn btn-primary" href={spot.directionsUrl} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <DirectionsRounded fontSize="small" /> Get directions
          </a>
          <span>
            Safety score <strong>{spot.safetyScore}/100</strong>
            {spot.votes.safe + spot.votes.unsafe ? ` · ${spot.votes.safe + spot.votes.unsafe} meetup reviews` : ''}
          </span>
          <span>{spot.open24h ? 'Open 24 hours' : spot.hours ? `Hours: ${spot.hours}` : ''}</span>
        </div>

        <ul style={{ marginTop: '1.5rem', lineHeight: 1.7 }}>
          <li>Meet in daylight where other people are around.</li>
          <li>Check the item fully before you pay. Never pay in advance.</li>
          <li>Tell a friend where you are going.</li>
        </ul>
        <Link to="/safety">More safety tips</Link>
      </main>
      <Footer />
    </>
  );
}
