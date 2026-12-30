//go:build windows

package main

import (
	"os"
	"syscall"
	"unsafe"
)

var (
	dwmapiDLL                   = syscall.NewLazyDLL("dwmapi.dll")
	procDwmSetAttr              = dwmapiDLL.NewProc("DwmSetWindowAttribute")
	procEnumWindowsFrame        = user32.NewProc("EnumWindows")
	procGetWindowThreadPIDFrame = user32.NewProc("GetWindowThreadProcessId")
	procIsWindowVisibleFrame    = user32.NewProc("IsWindowVisible")
	procGetWindowRectFrame      = user32.NewProc("GetWindowRect")
	procSetWindowPosFrame       = user32.NewProc("SetWindowPos")
)

// findMainWindowHWND 按精确窗口类名查找本进程主窗口句柄（不含托盘消息窗口，也不会误选弹出的对话框）。
func findMainWindowHWND() uintptr {
	pid := uint32(os.Getpid())
	wantClass := windowClassName
	var found uintptr
	cb := syscall.NewCallback(func(hwnd uintptr, lparam uintptr) uintptr {
		var wpid uint32
		procGetWindowThreadPIDFrame.Call(hwnd, uintptr(unsafe.Pointer(&wpid)))
		if wpid != pid {
			return 1
		}
		buf := make([]uint16, 64)
		n, _, _ := procGetClassNameW.Call(hwnd, uintptr(unsafe.Pointer(&buf[0])), 64)
		if n == 0 {
			return 1
		}
		cls := syscall.UTF16ToString(buf[:n])
		if cls == wantClass {
			found = hwnd
			return 0
		}
		return 1
	})
	procEnumWindowsFrame.Call(cb, 0)
	return found
}

func windowRectPos(hwnd uintptr) (int, int) {
	var r [4]int32
	if hwnd == 0 {
		return 0, 0
	}
	procGetWindowRectFrame.Call(hwnd, uintptr(unsafe.Pointer(&r)))
	return int(r[0]), int(r[1])
}

// moveWindowPhysical 直接用物理屏幕像素移动窗口，保持当前 Z 序（不摘掉置顶）且不抢焦点。
func moveWindowPhysical(hwnd uintptr, x, y int) {
	const (
		swpNoSize    = 0x0001
		swpNoZOrder  = 0x0004
		swpNoActivate = 0x0010
	)
	if hwnd == 0 {
		return
	}
	procSetWindowPosFrame.Call(hwnd, 0, uintptr(x), uintptr(y), 0, 0, swpNoSize|swpNoZOrder|swpNoActivate)
}

// applyTransparentWindowFrame 去掉 Windows 11 在无边框窗口四周画的 DWM 方框描边与系统背景材质。
func applyTransparentWindowFrame() {
	hwnd := findMainWindowHWND()
	if hwnd == 0 {
		return
	}
	// DWMWA_BORDER_COLOR (34) = DWMWA_COLOR_NONE (0xFFFFFFFE)
	borderNone := uint32(0xFFFFFFFE)
	procDwmSetAttr.Call(hwnd, 34, uintptr(unsafe.Pointer(&borderNone)), 4)
	// DWMWA_SYSTEMBACKDROP_TYPE (38) = DWMSBT_NONE (1)：不铺 Mica / Acrylic 的方形底色
	backdropNone := int32(1)
	procDwmSetAttr.Call(hwnd, 38, uintptr(unsafe.Pointer(&backdropNone)), 4)
	// 类背景刷改成 NULL_BRUSH，避免窗口背景擦除在胶囊/卡片透明边距或 1px 底部留白处刷出方框
	clearClassBackgroundBrush(hwnd)
	// DWMWA_WINDOW_CORNER_PREFERENCE (33) = DWMWCP_DONOTROUND (1)：胶囊圆角由 CSS 自绘，DWM 不再二次切圆角
	cornerDontRound := int32(1)
	procDwmSetAttr.Call(hwnd, 33, uintptr(unsafe.Pointer(&cornerDontRound)), 4)
}
