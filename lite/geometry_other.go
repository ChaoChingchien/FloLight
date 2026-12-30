//go:build !windows

package main

import (
	"context"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

func windowScale(hwnd uintptr) float64                 { return 1.0 }
func windowSizePx(hwnd uintptr) (int, int)             { return 0, 0 }
func windowSizeDIP(hwnd uintptr) (int, int)            { return 0, 0 }
func monitorWorkRectPhysical(hwnd uintptr) rectLTRB    { return rectLTRB{0, 0, 1920, 1040} }
func pointOnAnyMonitor(x, y int) bool                  { return true }
func monitorWorkRectAtPoint(x, y int) rectLTRB         { return rectLTRB{0, 0, 1920, 1040} }
func setWindowSizeDIPPhysical(hwnd uintptr, w, h int)  {}
func setWindowBoundsDIP(hwnd uintptr, x, y, w, h int)  {}
func setWindowBoundsPx(hwnd uintptr, x, y, w, h int)   {}
func startNativeWindowResize(hwnd uintptr, ht uintptr) {}
func clearClassBackgroundBrush(hwnd uintptr)           {}
func syncResizeJS(ctx context.Context, enabled bool) {
	if ctx != nil {
		val := "false"
		if enabled {
			val = "true"
		}
		runtime.WindowExecJS(ctx, "if (window.wails && window.wails.flags) { window.wails.flags.enableResize = "+val+"; window.wails.flags.resizeEdge = undefined; window.wails.flags.shouldDrag = false; if (!"+val+") document.documentElement.style.cursor = ''; }")
	}
}
