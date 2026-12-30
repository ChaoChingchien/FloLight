//go:build !windows

package main

type trayManager struct {
	a    *Backend
	hwnd uintptr
}

func (a *Backend) startTray() {}

func (a *Backend) reloadHotkey() {}

func (tm *trayManager) removeIcon() {}

func (tm *trayManager) applyHotkey() {}
