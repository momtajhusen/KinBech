import { AppState } from 'react-native';
import { io } from 'socket.io-client';
import { getAuthToken, getWorkingApiBaseUrl } from './api';
import { getApiBaseUrl } from '../config/apiUrl';

const EVENTS = ['chat:update', 'chat:typing', 'call:update', 'notification:new'];

let socket = null;
let owner = '';
let live = false;
let appStateSub = null;
const listeners = new Map();
const statusListeners = new Set();

function setLive(next) {
  if (live === next) return;
  live = next;
  statusListeners.forEach((fn) => fn(live));
}

function dispatch(event, payload) {
  listeners.get(event)?.forEach((fn) => {
    try {
      fn(payload || {});
    } catch {
      /* one listener should not stop the others */
    }
  });
}

function open() {
  if (socket || !owner) return;
  const base = String(getWorkingApiBaseUrl() || getApiBaseUrl() || '').replace(/\/v1\/?$/, '').replace(/\/$/, '');
  if (!base || !getAuthToken()) return;
  socket = io(base, {
    path: '/socket.io',
    transports: ['websocket'],
    auth: (cb) => cb({ token: getAuthToken(), channel: 'user' }),
    reconnectionDelay: 2000,
    reconnectionDelayMax: 30000,
  });
  const current = socket;
  current.on('user:ready', () => {
    if (socket !== current) return;
    setLive(true);
    dispatch('realtime:resync');
  });
  current.on('disconnect', () => {
    if (socket === current) setLive(false);
  });
  current.on('connect_error', () => {
    if (socket !== current) return;
    setLive(false);
    // Middleware rejections are not retried by Socket.IO itself.
    if (!current.active) {
      setTimeout(() => {
        if (socket === current && AppState.currentState === 'active') current.connect();
      }, 30000);
    }
  });
  EVENTS.forEach((event) => current.on(event, (payload) => dispatch(event, payload)));
}

function close() {
  const current = socket;
  socket = null;
  setLive(false);
  current?.close();
}

/** Keeps one live connection while the app is in the foreground. */
export function startRealtime(userKey) {
  stopRealtime();
  owner = String(userKey || '');
  if (!owner) return stopRealtime;
  if (AppState.currentState !== 'background') open();
  appStateSub = AppState.addEventListener('change', (state) => {
    if (state === 'active') open();
    else if (state === 'background') close();
  });
  return stopRealtime;
}

export function stopRealtime() {
  owner = '';
  appStateSub?.remove();
  appStateSub = null;
  close();
}

export function onRealtime(event, fn) {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event).add(fn);
  return () => listeners.get(event)?.delete(fn);
}

/**
 * Runs `refresh` on matching live events, and on a slow timer only while the app is active.
 * The timer is a safety net while connected and a fallback while disconnected.
 */
export function watchLive({ events, refresh, match, liveMs = 60000, fallbackMs = 15000, background = false }) {
  let timer = null;
  let debounce = null;
  let stopped = false;

  const schedule = () => {
    clearTimeout(timer);
    if (stopped || (!background && AppState.currentState === 'background')) return;
    timer = setTimeout(() => {
      refresh();
      schedule();
    }, live ? liveMs : fallbackMs);
  };
  const soon = () => {
    if (stopped || debounce) return;
    debounce = setTimeout(() => {
      debounce = null;
      if (!stopped) refresh();
    }, 150);
  };

  const offs = events.map((event) => onRealtime(event, (payload) => {
    if (!match || match(payload)) soon();
  }));
  offs.push(onRealtime('realtime:resync', soon));
  statusListeners.add(schedule);
  const appState = AppState.addEventListener('change', (state) => {
    if (state === 'active') {
      soon();
      schedule();
    } else if (state === 'background' && !background) {
      clearTimeout(timer);
    }
  });
  schedule();

  return () => {
    stopped = true;
    clearTimeout(timer);
    clearTimeout(debounce);
    offs.forEach((off) => off());
    statusListeners.delete(schedule);
    appState.remove();
  };
}
