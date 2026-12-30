package main

import (
	"fmt"
	"strings"
)

// Modifier flags for Win32 RegisterHotKey.
const (
	modAlt       uint32 = 0x0001
	modControl   uint32 = 0x0002
	modShift     uint32 = 0x0004
	modWin       uint32 = 0x0008
	modNoRepeat  uint32 = 0x4000
)

// parseShortcut parses Electron-style accelerator strings such as
// "CommandOrControl+Alt+T" or "Alt+Shift+Space" into Win32 modifier flags and a virtual-key code.
func parseShortcut(s string) (mods uint32, vk uint32, err error) {
	raw := strings.TrimSpace(s)
	if raw == "" {
		return 0, 0, fmt.Errorf("快捷键不能为空")
	}
	parts := strings.Split(raw, "+")
	if len(parts) < 2 {
		return 0, 0, fmt.Errorf("快捷键至少需要一个修饰键和一个普通键")
	}
	for i, part := range parts {
		p := strings.TrimSpace(part)
		if p == "" {
			return 0, 0, fmt.Errorf("快捷键格式不正确")
		}
		switch strings.ToLower(p) {
		case "commandorcontrol", "cmdorctrl", "ctrl", "control", "command", "cmd":
			mods |= modControl
			continue
		case "alt", "option":
			mods |= modAlt
			continue
		case "shift":
			mods |= modShift
			continue
		case "super", "win", "meta":
			mods |= modWin
			continue
		}
		if i != len(parts)-1 {
			return 0, 0, fmt.Errorf("无法识别的修饰键：%s", p)
		}
		code, ok := keyVirtualCode(p)
		if !ok {
			return 0, 0, fmt.Errorf("无法识别的按键：%s", p)
		}
		vk = code
	}
	if vk == 0 {
		return 0, 0, fmt.Errorf("快捷键缺少普通按键")
	}
	return mods, vk, nil
}

func keyVirtualCode(p string) (uint32, bool) {
	if len(p) == 1 {
		c := p[0]
		if c >= 'a' && c <= 'z' {
			c -= 'a' - 'A'
		}
		if (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') {
			return uint32(c), true
		}
	}
	up := strings.ToUpper(p)
	if strings.HasPrefix(up, "F") && len(up) >= 2 && len(up) <= 3 {
		n := 0
		ok := true
		for _, c := range up[1:] {
			if c < '0' || c > '9' {
				ok = false
				break
			}
			n = n*10 + int(c-'0')
		}
		if ok && n >= 1 && n <= 24 {
			return uint32(0x70 + n - 1), true
		}
	}
	named := map[string]uint32{
		"SPACE": 0x20, "TAB": 0x09, "ENTER": 0x0D, "RETURN": 0x0D, "ESC": 0x1B, "ESCAPE": 0x1B,
		"BACKSPACE": 0x08, "DELETE": 0x2E, "INSERT": 0x2D, "HOME": 0x24, "END": 0x23,
		"PAGEUP": 0x21, "PAGEDOWN": 0x22, "UP": 0x26, "DOWN": 0x28, "LEFT": 0x25, "RIGHT": 0x27,
		"MINUS": 0xBD, "=": 0xBB, ",": 0xBC, ".": 0xBE, "/": 0xBF, "`": 0xC0, "\\": 0xDC, ";": 0xBA, "'": 0xDE,
	}
	code, ok := named[up]
	return code, ok
}
