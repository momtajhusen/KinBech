import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../services/api';

export default function ShareLinkPage() {
  const { code } = useParams();
  const navigate = useNavigate();
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    let active = true;
    api
      .resolveShareCode(code)
      .then((data) => {
        if (!active) return;
        if (data?.id) navigate(`/listing/${data.id}`, { replace: true });
        else setMissing(true);
      })
      .catch(() => {
        if (active) setMissing(true);
      });
    return () => {
      active = false;
    };
  }, [code, navigate]);

  if (!missing) {
    return (
      <main className="page-main page-loading" aria-busy="true" aria-label="Opening listing">
        <span className="explore-spinner" />
      </main>
    );
  }

  return (
    <main className="page-main" style={{ padding: 48, textAlign: 'center' }}>
      <p>This link is no longer available.</p>
      <Link to="/explore">Browse listings</Link>
    </main>
  );
}
