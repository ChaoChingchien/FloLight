//go:build !windows

package main

func findMainWindowHWND() uintptr        { return 0 }
func windowRectPos(hwnd uintptr) (int, int) { return 0, 0 }
func moveWindowPhysical(hwnd uintptr, x, y int) {}
func applyTransparentWindowFrame() {}
