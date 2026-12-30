//go:build windows

package main

import (
	"testing"

	"golang.org/x/sys/windows/registry"
)

func TestAutoLaunchRegistry(t *testing.T) {
	old := runKeyPath
	runKeyPath = `Software\FloLightTestRun`
	t.Cleanup(func() {
		_ = registry.DeleteKey(registry.CURRENT_USER, runKeyPath)
		_ = registry.DeleteKey(registry.CURRENT_USER, `Software\FloLightTestRun`)
		runKeyPath = old
	})
	if err := setAutoLaunch(true); err != nil {
		t.Fatalf("setAutoLaunch(true): %v", err)
	}
	if !autoLaunchRegistered() {
		t.Fatal("autoLaunchRegistered should be true after enabling")
	}
	if err := setAutoLaunch(false); err != nil {
		t.Fatalf("setAutoLaunch(false): %v", err)
	}
	if autoLaunchRegistered() {
		t.Fatal("autoLaunchRegistered should be false after disabling")
	}
}

func TestShortcutParser(t *testing.T) {
	mods, vk, err := parseShortcut("CommandOrControl+Alt+T")
	if err != nil || mods != modControl|modAlt || vk != 'T' {
		t.Fatalf("parseShortcut = %x %x %v", mods, vk, err)
	}
	mods, vk, err = parseShortcut("Alt+Shift+Space")
	if err != nil || mods != modAlt|modShift || vk != 0x20 {
		t.Fatalf("parseShortcut space = %x %x %v", mods, vk, err)
	}
	_, vk, err = parseShortcut("Ctrl+F12")
	if err != nil || vk != 0x7B {
		t.Fatalf("F12 = %x %v", vk, err)
	}
	if _, _, err := parseShortcut("T"); err == nil {
		t.Fatal("single key without modifier should fail")
	}
	if _, _, err := parseShortcut("Ctrl+NotAKey"); err == nil {
		t.Fatal("unknown key should fail")
	}
	if _, _, err := parseShortcut(""); err == nil {
		t.Fatal("empty shortcut should fail")
	}
}
