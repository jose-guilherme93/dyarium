/**
 * Dublê de `expo-updates` para os testes.
 *
 * O modulo real depende do binario nativo (e o `useUpdates` escuta um emissor
 * nativo que nao existe no Jest). Aqui o estado e um snapshot observavel, com a
 * mesma forma do hook real, para a interface reagir como reage no aparelho.
 *
 * `__reset()` volta ao padrao e limpa as chamadas; use no `beforeEach`.
 */

const React = require('react');

let listeners = new Set();

let state = {
  isEnabled: false,
  updateId: undefined,
  channel: undefined,
  runtimeVersion: undefined,
  createdAt: undefined,
  isEmbeddedLaunch: true,
  isEmergencyLaunch: false,
  emergencyLaunchReason: null,
  launchDuration: 0,
};

let snapshot = {
  currentlyRunning: {
    updateId: undefined,
    channel: undefined,
    isEmbeddedLaunch: true,
    isEmergencyLaunch: false,
    emergencyLaunchReason: null,
  },
  isStartupProcedureRunning: false,
  availableUpdate: undefined,
  downloadedUpdate: undefined,
  isUpdateAvailable: false,
  isUpdatePending: false,
  isChecking: false,
  isDownloading: false,
  isRestarting: false,
  restartCount: 0,
};

function publish(patch) {
  snapshot = { ...snapshot, ...patch };
  for (const listener of listeners) listener();
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const checkForUpdateAsync = jest.fn(async () => ({
  isAvailable: false,
  isRollBackToEmbedded: false,
  manifest: undefined,
}));

const fetchUpdateAsync = jest.fn(async () => ({
  isNew: false,
  isRollBackToEmbedded: false,
  manifest: undefined,
}));

const reloadAsync = jest.fn(async () => undefined);

const api = {
  checkForUpdateAsync,
  fetchUpdateAsync,
  reloadAsync,
  useUpdates: () => {
    return React.useSyncExternalStore(subscribe, () => snapshot);
  },
  __publish: publish,
  __reset() {
    listeners = new Set();
    snapshot = {
      currentlyRunning: {
        updateId: undefined,
        channel: undefined,
        isEmbeddedLaunch: true,
        isEmergencyLaunch: false,
        emergencyLaunchReason: null,
      },
      isStartupProcedureRunning: false,
      availableUpdate: undefined,
      downloadedUpdate: undefined,
      isUpdateAvailable: false,
      isUpdatePending: false,
      isChecking: false,
      isDownloading: false,
      isRestarting: false,
      restartCount: 0,
    };
    checkForUpdateAsync.mockReset();
    checkForUpdateAsync.mockResolvedValue({
      isAvailable: false,
      isRollBackToEmbedded: false,
      manifest: undefined,
    });
    fetchUpdateAsync.mockReset();
    fetchUpdateAsync.mockResolvedValue({
      isNew: false,
      isRollBackToEmbedded: false,
      manifest: undefined,
    });
    reloadAsync.mockReset();
    reloadAsync.mockResolvedValue(undefined);
    state = { ...state, isEnabled: false };
  },
  __setEnabled(enabled) {
    state = { ...state, isEnabled: enabled };
  },
};

for (const key of Object.keys(state)) {
  Object.defineProperty(api, key, {
    enumerable: true,
    get: () => state[key],
  });
}

module.exports = api;
