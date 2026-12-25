import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import CardGiftcardRounded from '@mui/icons-material/CardGiftcardRounded';
import CheckRounded from '@mui/icons-material/CheckRounded';
import ContentCopyRounded from '@mui/icons-material/ContentCopyRounded';
import OpenInNewRounded from '@mui/icons-material/OpenInNewRounded';
import ShopRounded from '@mui/icons-material/ShopRounded';
import { api } from '../services/api';
import { GooglePlayBadge } from '../components/Download';
import Footer from '../components/Footer';
import { PLAY_STORE_URL } from '../content/brand';

const PENDING_KEY = 'kinbech_pending_referral';
const APP_PACKAGE = 'com.codersalpha.kinbech';

const GOALS = {
  listing: { en: 'post your first listing' },
  purchase: { en: 'complete your first purchase' },
  either: { en: 'post your first listing or make your first purchase' },
};

function cleanCode(raw) {
  const code = String(raw || '').trim().toUpperCase();
  return /^[A-Z0-9]{4,20}$/.test(code) ? code : '';
}

/** Play Store link that carries the code as the install referrer. */
function playUrlFor(code) {
  return `${PLAY_STORE_URL}&referrer=${encodeURIComponent(`kb_ref=${code}`)}`;
}

/** Android opens the installed app at kinbech://ref/CODE, or falls back to the Play Store. */
function openAppUrlFor(code) {
  const fallback = encodeURIComponent(playUrlFor(code));
  return `intent://ref/${code}#Intent;scheme=kinbech;package=${APP_PACKAGE};S.browser_fallback_url=${fallback};end`;
}

function isAndroid() {
  return typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent || '');
}

export default function ReferralPage() {
  const { code: rawCode } = useParams();
  const code = cleanCode(rawCode);
  const [invite, setInvite] = useState(null);
  const [state, setState] = useState(code ? 'loading' : 'invalid');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!code) return undefined;
    try {
      localStorage.setItem(PENDING_KEY, JSON.stringify({ code, savedAt: Date.now() }));
    } catch {
      /* private mode: the code is still on screen and in the app links */
    }
    let alive = true;
    api
      .getReferralInvite(code)
      .then((data) => {
        if (!alive) return;
        setInvite(data);
        setState('ready');
      })
      .catch(() => alive && setState('invalid'));
    return () => {
      alive = false;
    };
  }, [code]);

  useEffect(() => {
    document.title = invite?.firstName
      ? `${invite.firstName} invited you to KinBech`
      : 'You are invited to KinBech';
  }, [invite]);

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* the code stays selectable */
    }
  };

  const goal = GOALS[invite?.milestone] || GOALS.listing;
  const credits = Number(invite?.inviteeCredits) || 0;
  const inviter = invite?.firstName || 'A friend';

  return (
    <>
      <main className="page-main referral-page">
        <div className="container referral-wrap">
          {state === 'invalid' ? (
            <section className="referral-card">
              <div className="referral-gift"><CardGiftcardRounded /></div>
              <h1>This invite link is not valid</h1>
              <p className="referral-sub">
                The code may be mistyped or no longer active. You can still join KinBech for free.
              </p>
              <div className="referral-actions">
                <GooglePlayBadge />
              </div>
            </section>
          ) : (
            <section className="referral-card" aria-busy={state === 'loading'}>
              {invite?.avatarUrl ? (
                <img className="referral-avatar" src={invite.avatarUrl} alt="" />
              ) : (
                <div className="referral-gift"><CardGiftcardRounded /></div>
              )}
              <h1>
                {state === 'loading' ? 'You are invited to KinBech' : `${inviter} invited you to KinBech`}
              </h1>
              <p className="referral-ne">तपाईंलाई KinBech मा निम्तो छ</p>
              <p className="referral-sub">
                Buy and sell nearby in Nepal, chat safely, and meet up locally.
                {credits > 0
                  ? ` Join with this code and you both get ${credits === 1 ? 'a free boost' : `${credits} free boosts`} after you ${goal.en}.`
                  : ''}
              </p>

              <div className="referral-code">
                <span className="referral-code-label">Invite code</span>
                <strong>{code}</strong>
                <button type="button" className="referral-copy" onClick={copyCode}>
                  {copied ? <CheckRounded fontSize="small" /> : <ContentCopyRounded fontSize="small" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>

              <div className="referral-actions">
                {isAndroid() ? (
                  <a className="btn btn-primary referral-open" href={openAppUrlFor(code)} onClick={copyCode}>
                    <OpenInNewRounded fontSize="small" /> Open in KinBech app
                  </a>
                ) : null}
                <a
                  className={`btn ${isAndroid() ? 'btn-outline' : 'btn-primary'} referral-open`}
                  href={playUrlFor(code)}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={copyCode}
                >
                  <ShopRounded fontSize="small" /> Get it on Google Play
                </a>
              </div>

              <ol className="referral-steps">
                <li>Install KinBech and sign in with your phone or Google.</li>
                <li>
                  The code fills in when you open this link in the app. If not, go to Profile → Invite and enter{' '}
                  <b>{code}</b>.
                </li>
                <li>
                  {goal.en.charAt(0).toUpperCase() + goal.en.slice(1)}, and the reward is added for both of you.
                </li>
              </ol>
            </section>
          )}
        </div>
      </main>
      <Footer />
    </>
  );
}
