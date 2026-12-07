// O modulo nativo nao existe no Jest. Os testes que olham a instrumentacao
// trocam `useObserve` por um espião proprio; este mock evita que a importacao
// quebre as telas que ainda nao declaram um.
const markInteractive = jest.fn();

module.exports = {
  Observe: {
    configure: jest.fn(),
    reportError: jest.fn(),
  },
  ObserveErrorBoundary: ({ children }) => children ?? null,
  ObserveInteractiveMarker: () => null,
  ObserveRoot: Object.assign(({ children }) => children ?? null, {
    wrap: (Component) => Component,
  }),
  useObserve: () => ({ markInteractive }),
};
