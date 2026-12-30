//go:build !windows

package main

// 非 Windows 构建的占位实现：轻量桌面版目标平台是 Windows。
func setAutoLaunch(enabled bool) error { return nil }

func autoLaunchRegistered() bool { return false }

func systemNotify(title, body string) {}
