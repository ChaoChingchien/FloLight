//go:build !windows

package main

import "errors"

// Non-Windows builds keep the plain JSON file (the lite desktop build targets Windows).
func dpapiAvailable() bool { return false }

func dpapiProtect(plain []byte) ([]byte, error) {
	return nil, errors.New("DPAPI 仅在 Windows 上可用")
}

func dpapiUnprotect(enc []byte) ([]byte, error) {
	return nil, errors.New("DPAPI 仅在 Windows 上可用")
}
