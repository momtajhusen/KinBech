import { useEffect, useRef, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

/**
 * Reachability of the KinBech API, learned from real requests: a network failure marks the app
 * offline, any server answer marks it online. While offline a cheap /health probe runs every few
 * seconds (and on app resume) so the app notices the network coming back without user action.
 */
const PROBE_INTERVAL_MS = 8000;

let online = true;
let probe = null;
let probeTimer = null;
let probing = false;
const listeners = new Set();
const reconnectListeners = new Set();

function notify() {
  listeners.forEach((listener) => listener());
}

async function runProbe() {
  if (online || probing || !probe) return;
  probing = true;
  try {
    if (await probe()) setOnline(true);
  } catch {
    /* still offline */
  } finally {
    probing = false;
  }
}

function startProbing() {
  if (probeTimer) return;
  probeTimer = setInterval(runProbe, PROBE_INTERVAL_MS);
}

function stopProbing() {
  if (!probeTimer) return;
  clearInterval(probeTimer);
  probeTimer = null;
}

AppState.addEventListener('change', (state) => {
  if (state === 'active') runProbe();
});

export function setConnectivityProbe(fn) {
  probe = fn;
}

export function isOnline() {
  return online;
}

export function setOnline(next) {
  const value = Boolean(next);
  if (value === online) return;
  online = value;
  if (online) {
    stopProbing();
    reconnectListeners.forEach((listener) => {
      try {
        listener();
      } catch {
        /* one screen failing to refresh should not stop the others */
      }
    });
  } else {
    startProbing();
  }
  notify();
}

export function onReconnect(listener) {
  reconnectListeners.add(listener);
  return () => reconnectListeners.delete(listener);
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useIsOnline() {
  return useSyncExternalStore(subscribe, isOnline, isOnline);
}

/** Calls the latest `callback` whenever the API becomes reachable again. */
export function useOnReconnect(callback) {
  const ref = useRef(callback);
  ref.current = callback;
  useEffect(() => onReconnect(() => ref.current?.()), []);
}
