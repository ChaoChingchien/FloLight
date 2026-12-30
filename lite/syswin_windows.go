//go:build windows

package main

import (
	"os"
	"path/filepath"
	"sync"

	toast "git.sr.ht/~jackmordaunt/go-toast/v2"
	"golang.org/x/sys/windows/registry"
)

var runKeyPath = `Software\Microsoft\Windows\CurrentVersion\Run`

const runValueName = "FloLight"

// setAutoLaunch 通过当前用户注册表 HKCU\...\Run 实现开机自启。
func setAutoLaunch(enabled bool) error {
	if enabled {
		exe, err := os.Executable()
		if err != nil {
			return err
		}
		k, _, err := registry.CreateKey(registry.CURRENT_USER, runKeyPath, registry.SET_VALUE)
		if err != nil {
			return err
		}
		defer k.Close()
		return k.SetStringValue(runValueName, `"`+exe+`"`)
	}
	k, err := registry.OpenKey(registry.CURRENT_USER, runKeyPath, registry.SET_VALUE)
	if err != nil {
		return nil
	}
	defer k.Close()
	if err := k.DeleteValue(runValueName); err != nil && err != registry.ErrNotExist {
		return err
	}
	return nil
}

// autoLaunchRegistered 返回注册表里是否已存在浮光的自启项。
func autoLaunchRegistered() bool {
	k, err := registry.OpenKey(registry.CURRENT_USER, runKeyPath, registry.QUERY_VALUE)
	if err != nil {
		return false
	}
	defer k.Close()
	v, _, err := k.GetStringValue(runValueName)
	return err == nil && v != ""
}

var toastOnce sync.Once

func initToast() {
	toastOnce.Do(func() {
		exe, _ := os.Executable()
		icon := filepath.Join(os.TempDir(), "FloLight-tray.ico")
		_ = toast.SetAppData(toast.AppData{
			AppID:         "FloLight",
			ActivationExe: exe,
			IconPath:      icon,
		})
	})
}

// systemNotify 发送 Windows 系统通知（go-toast/v2）。
func systemNotify(title, body string) {
	initToast()
	n := toast.Notification{
		AppID: "FloLight",
		Title: title,
		Body:  body,
		Audio: toast.Default,
	}
	_ = n.Push()
}
