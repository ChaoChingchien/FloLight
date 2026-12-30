//go:build windows

package main

import (
	"context"
	"syscall"
	"unsafe"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

const (
	swpNoSize     = 0x0001
	swpNoMove     = 0x0002
	swpNoZOrder   = 0x0004
	swpNoActivate = 0x0010

	monitorDefaultToNearest = 2
	monitorDefaultToNull    = 0

	wmNCLButtonDown = 0x00A1
	htBottomRight   = 17

	nullBrushStock = 5
	gclpHbrBackgrd = -10
)

var (
	procGetDpiForWindow    = user32.NewProc("GetDpiForWindow")
	procMonitorFromWindow  = user32.NewProc("MonitorFromWindow")
	procMonitorFromPoint   = user32.NewProc("MonitorFromPoint")
	procGetMonitorInfoW    = user32.NewProc("GetMonitorInfoW")
	procSetWindowPosGeom   = user32.NewProc("SetWindowPos")
	procReleaseCaptureGeom = user32.NewProc("ReleaseCapture")
	procPostMsgGeom        = user32.NewProc("PostMessageW")
	procGetClassNameW      = user32.NewProc("GetClassNameW")
	procSetClassLongPtrW   = user32.NewProc("SetClassLongPtrW")
	procGetStockObject     = syscall.NewLazyDLL("gdi32.dll").NewProc("GetStockObject")
)

type monitorInfoWin struct {
	CbSize    uint32
	RcMonitor rectLTRB
	RcWork    rectLTRB
	DwFlags   uint32
}

// windowScale 返回窗口所在显示器的 DPI 缩放（1.0 = 100%，2.0 = 200%）。
func windowScale(hwnd uintptr) float64 {
	if hwnd == 0 {
		return 1.0
	}
	dpi, _, _ := procGetDpiForWindow.Call(hwnd)
	if dpi == 0 {
		return 1.0
	}
	return normScale(float64(dpi) / 96.0)
}

func windowSizePx(hwnd uintptr) (int, int) {
	var r [4]int32
	if hwnd == 0 {
		return 0, 0
	}
	procGetWindowRectFrame.Call(hwnd, uintptr(unsafe.Pointer(&r)))
	return int(r[2] - r[0]), int(r[3] - r[1])
}

func windowSizeDIP(hwnd uintptr) (int, int) {
	wPx, hPx := windowSizePx(hwnd)
	sc := windowScale(hwnd)
	return pxToDIP(wPx, sc), pxToDIP(hPx, sc)
}

func monitorWorkRectPhysical(hwnd uintptr) rectLTRB {
	mon, _, _ := procMonitorFromWindow.Call(hwnd, monitorDefaultToNearest)
	return monitorWorkRectOfHandle(mon)
}

func monitorWorkRectOfHandle(mon uintptr) rectLTRB {
	if mon == 0 {
		sw, sh := screenSize()
		return rectLTRB{0, 0, sw, sh}
	}
	mi := monitorInfoWin{CbSize: uint32(unsafe.Sizeof(monitorInfoWin{}))}
	ok, _, _ := procGetMonitorInfoW.Call(mon, uintptr(unsafe.Pointer(&mi)))
	if ok == 0 {
		sw, sh := screenSize()
		return rectLTRB{0, 0, sw, sh}
	}
	return mi.RcWork
}

func monitorWorkRectAtPoint(x, y int) rectLTRB {
	mon, _, _ := procMonitorFromPoint.Call(packPointParam(x, y), monitorDefaultToNearest)
	return monitorWorkRectOfHandle(mon)
}

func pointOnAnyMonitor(x, y int) bool {
	mon, _, _ := procMonitorFromPoint.Call(packPointParam(x, y), monitorDefaultToNull)
	return mon != 0
}

func setWindowSizeDIPPhysical(hwnd uintptr, wDIP, hDIP int) {
	if hwnd == 0 {
		return
	}
	sc := windowScale(hwnd)
	wPx, hPx := dipToPx(wDIP, sc), dipToPx(hDIP, sc)
	procSetWindowPosGeom.Call(hwnd, 0, 0, 0, uintptr(wPx), uintptr(hPx), swpNoMove|swpNoZOrder|swpNoActivate)
}

// setWindowBoundsDIP 一次 SetWindowPos 同时设置物理像素位置和 DIP 尺寸。
func setWindowBoundsDIP(hwnd uintptr, xPx, yPx, wDIP, hDIP int) {
	if hwnd == 0 {
		return
	}
	sc := windowScale(hwnd)
	wPx, hPx := dipToPx(wDIP, sc), dipToPx(hDIP, sc)
	procSetWindowPosGeom.Call(hwnd, 0, uintptr(xPx), uintptr(yPx), uintptr(wPx), uintptr(hPx), swpNoZOrder|swpNoActivate)
}

func setWindowBoundsPx(hwnd uintptr, xPx, yPx, wPx, hPx int) {
	if hwnd == 0 {
		return
	}
	procSetWindowPosGeom.Call(hwnd, 0, uintptr(xPx), uintptr(yPx), uintptr(wPx), uintptr(hPx), swpNoZOrder|swpNoActivate)
}

// startNativeWindowResize 启动 Windows 原生缩放循环（用于右下角手柄），1:1 跟手且自动受 WM_GETMINMAXINFO 约束。
func startNativeWindowResize(hwnd uintptr, hitTest uintptr) {
	if hwnd == 0 {
		return
	}
	procReleaseCaptureGeom.Call()
	procPostMsgGeom.Call(hwnd, wmNCLButtonDown, hitTest, 0)
}

func clearClassBackgroundBrush(hwnd uintptr) {
	if hwnd == 0 {
		return
	}
	// NULL_BRUSH 让 WM_ERASEBKGND 不再往透明窗口区域刷任何不透明底色
	hbr, _, _ := procGetStockObject.Call(nullBrushStock)
	if hbr != 0 {
		idx := int64(gclpHbrBackgrd)
		procSetClassLongPtrW.Call(hwnd, uintptr(idx), hbr)
	}
}

// syncResizeJS 控制 Wails 前端 6px 边缘缩放开关：展开态开启，胶囊收起态关闭（避免胶囊边框被拖变形）。
func syncResizeJS(ctx context.Context, enabled bool) {
	if ctx == nil {
		return
	}
	val := "false"
	if enabled {
		val = "true"
	}
	runtime.WindowExecJS(ctx, "if (window.wails && window.wails.flags) { window.wails.flags.enableResize = "+val+"; window.wails.flags.resizeEdge = undefined; window.wails.flags.shouldDrag = false; if (!"+val+") document.documentElement.style.cursor = ''; }")
}
