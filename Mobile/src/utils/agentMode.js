import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'kinbech_agent_mode';
const listeners = new Set();
let on = false;
let loaded = false;

function emit() {
  listeners.forEach((listener) => {
    try {
      listener(on);
    } catch {
      /* ignore */
    }
  });
}

export function isFieldAgentUser(user) {
  return Boolean(user?.fieldAgentsEnabled && user?.fieldAgent?.active);
}

export function getAgentMode() {
  return on;
}

export async function loadAgentMode() {
  if (loaded) return on;
  try {
    on = (await AsyncStorage.getItem(KEY)) === '1';
  } catch {
    on = false;
  }
  loaded = true;
  emit();
  return on;
}

export async function setAgentMode(next) {
  on = Boolean(next);
  loaded = true;
  await AsyncStorage.setItem(KEY, on ? '1' : '0').catch(() => {});
  emit();
  return on;
}

export function subscribeAgentMode(listener) {
  listeners.add(listener);
  loadAgentMode().then(() => listener(on));
  return () => listeners.delete(listener);
}
