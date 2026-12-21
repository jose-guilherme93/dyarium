package api

import "sync"

// TokenSource holds the current bearer token. It starts in setup mode when the
// instance has not been claimed yet; Claim switches it to the operator-chosen
// token without a restart.
type TokenSource struct {
	mu      sync.RWMutex
	token   string
	pending bool
}

// NewTokenSource builds a TokenSource. pending is true while the operator has
// not completed the first-run setup.
func NewTokenSource(token string, pending bool) *TokenSource {
	return &TokenSource{token: token, pending: pending}
}

// Get returns the token currently in use.
func (t *TokenSource) Get() string {
	t.mu.RLock()
	defer t.mu.RUnlock()
	return t.token
}

// SetupPending reports whether the first-run setup is still open.
func (t *TokenSource) SetupPending() bool {
	t.mu.RLock()
	defer t.mu.RUnlock()
	return t.pending
}

// ClaimOnce persists the operator-chosen token and closes the setup window,
// exactly once. persist runs while the claim is held; if it fails, the setup
// stays open and the token in use does not change, so the operator can try
// again. Two concurrent claims (two tabs, a double submit) cannot both win, and
// the token kept in memory is always the one persist wrote.
func (t *TokenSource) ClaimOnce(token string, persist func() error) (bool, error) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if !t.pending {
		return false, nil
	}
	if err := persist(); err != nil {
		return false, err
	}
	t.token = token
	t.pending = false
	return true, nil
}
