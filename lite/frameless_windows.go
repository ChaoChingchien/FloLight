//go:build windows

package main

import (
	"os"
	"sync/atomic"
	"syscall"
	"unsafe"
)

var (
	dwmapiDLL                   = syscall.NewLazyDLL("dwmapi.dll")
	procDwmSetAttr              = dwmapiDLL.NewProc("DwmSetWindowAttribute")
	procDwmExtendFrame          = dwmapiDLL.NewProc("DwmExtendFrameIntoClientArea")
	procSetWindowLongPtrFrame   = user32.NewProc("SetWindowLongPtrW")
	procFindWindowWFrame        = user32.NewProc("FindWindowW")
	procIsWindowFrame           = user32.NewProc("IsWindow")
	procGetTopWindowFrame       = user32.NewProc("GetTopWindow")
	procGetWindowFrame          = user32.NewProc("GetWindow")
	procGetWindowThreadPIDFrame = user32.NewProc("GetWindowThreadProcessId")
	procIsWindowVisibleFrame    = user32.NewProc("IsWindowVisible")
	procGetWindowRectFrame      = user32.NewProc("GetWindowRect")
	procSetWindowPosFrame       = user32.NewProc("SetWindowPos")

	mainWindowHWNDCache atomic.Uintptr
)

func isMainWindowOfPID(hwnd uintptr, pid uint32) bool {
	if hwnd == 0 {
		return false
	}
	var wpid uint32
	procGetWindowThreadPIDFrame.Call(hwnd, uintptr(unsafe.Pointer(&wpid)))
	if wpid != pid {
		return false
	}
	buf := make([]uint16, 64)
	n, _, _ := procGetClassNameW.Call(hwnd, uintptr(unsafe.Pointer(&buf[0])), 64)
	if n == 0 {
		return false
	}
	return syscall.UTF16ToString(buf[:n]) == windowClassName
}

// findMainWindowHWND 按精确窗口类名查找本进程主窗口句柄（不含托盘消息窗口，也不会误选弹出的对话框）。
// 严禁在此使用 EnumWindows + syscall.NewCallback：Go 的 Windows 回调 trampoline 只分配不释放（上限约 2000 个），
// windowStateWatchLoop 每 400ms 调一次，约 13 分钟就会耗尽并触发 fatal error: too many callback functions 崩溃。
// 这里改为「原子缓存校验 + FindWindowW + GetWindow 沿 Z 序遍历兜底」，全程零回调分配。
func findMainWindowHWND() uintptr {
	pid := uint32(os.Getpid())
	if cached := mainWindowHWNDCache.Load(); cached != 0 {
		isWin, _, _ := procIsWindowFrame.Call(cached)
		if isWin != 0 && isMainWindowOfPID(cached, pid) {
			return cached
		}
		mainWindowHWNDCache.Store(0)
	}

	clsPtr, _ := syscall.UTF16PtrFromString(windowClassName)
	hwnd, _, _ := procFindWindowWFrame.Call(uintptr(unsafe.Pointer(clsPtr)), 0)
	if isMainWindowOfPID(hwnd, pid) {
		mainWindowHWNDCache.Store(hwnd)
		return hwnd
	}

	// 兜底：沿 Z 序遍历顶层窗口（纯 Win32 调用，无回调），兼容 FindWindowW 未命中的特殊窗口状态
	const gwHWNDNext = 2
	cur, _, _ := procGetTopWindowFrame.Call(0)
	for cur != 0 {
		if isMainWindowOfPID(cur, pid) {
			mainWindowHWNDCache.Store(cur)
			return cur
		}
		cur, _, _ = procGetWindowFrame.Call(cur, gwHWNDNext)
	}
	return 0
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
		swpNoSize     = 0x0001
		swpNoZOrder   = 0x0004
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

	// 彻底剥掉 WS_CAPTION（WS_BORDER|WS_DLGFRAME）：WS_OVERLAPPEDWINDOW 即便 WM_NCCALCSIZE=0 也常被 Windows 11 画 1px 外框线。
	// 保留 WS_THICKFRAME 供原生缩放循环与 WM_GETMINMAXINFO 约束使用。
	styleIdx := int64(-16) // GWL_STYLE
	procGetStyle := user32.NewProc("GetWindowLongPtrW")
	curStyle, _, _ := procGetStyle.Call(hwnd, uintptr(styleIdx))
	newStyle := uintptr(uint32(curStyle) &^ 0x00C00000)
	if newStyle != curStyle {
		procSetWindowLongPtrFrame.Call(hwnd, uintptr(styleIdx), newStyle)
	}
	// 玻璃延展边距必须显式设为 {0,0,0,0}（不往客户区铺玻璃底）：
	// 实测 Windows 11 下传 {-1,-1,-1,-1} 会在 WebView2 alpha=0 的透明像素下垫一层纯白玻璃底（圆角外露出白方块）；
	// 设回 {0,0,0,0} 才能透出后面的桌面像素。类背景刷保持 NULL_BRUSH、DWMSBT_NONE。
	margins := [4]int32{0, 0, 0, 0}
	procDwmExtendFrame.Call(hwnd, uintptr(unsafe.Pointer(&margins[0])))
	// SWP_FRAMECHANGED 触发非客户区重算（不改位置尺寸 Z 序、不抢焦点）
	const swpNoMoveNoSizeNoZNoAct = 0x0001 | 0x0002 | 0x0004 | 0x0010 | 0x0020
	procSetWindowPosFrame.Call(hwnd, 0, 0, 0, 0, 0, swpNoMoveNoSizeNoZNoAct)
}

func readWindowStyle(hwnd uintptr) float64 {
	procGetStyle := user32.NewProc("GetWindowLongPtrW")
	idx := int64(-16)
	v, _, _ := procGetStyle.Call(hwnd, uintptr(idx))
	return float64(v)
}
