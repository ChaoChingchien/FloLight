//go:build windows

package main

import (
	"syscall"
	"testing"
	"unsafe"
)

var (
	testProcRegisterClassEx = user32.NewProc("RegisterClassExW")
	testProcCreateWindowEx  = user32.NewProc("CreateWindowExW")
	testProcDestroyWindow   = user32.NewProc("DestroyWindow")
	testProcDefWindowProc   = user32.NewProc("DefWindowProcW")
	testProcGetModuleHandle = syscall.NewLazyDLL("kernel32.dll").NewProc("GetModuleHandleW")
	testWndProcCB           = syscall.NewCallback(func(hwnd, msg, wparam, lparam uintptr) uintptr {
		r, _, _ := testProcDefWindowProc.Call(hwnd, msg, wparam, lparam)
		return r
	})
)

type testWndClassExW struct {
	cbSize        uint32
	style         uint32
	lpfnWndProc   uintptr
	cbClsExtra    int32
	cbWndExtra    int32
	hInstance     uintptr
	hIcon         uintptr
	hCursor       uintptr
	hbrBackground uintptr
	lpszMenuName  *uint16
	lpszClassName *uint16
	hIconSm       uintptr
}

// TestFindMainWindowHWNDNoCallbackLeak 回归测试：
// windowStateWatchLoop 每 400ms 调用一次 findMainWindowHWND，旧实现每次 EnumWindows 都 NewCallback，
// 约 2000 次（13 分钟）后进程必因 "too many callback functions" 崩溃。
// 这里在冷缓存下连续调用 5000 次（每次强制走完整查找路径），验证零回调分配不崩溃。
func TestFindMainWindowHWNDNoCallbackLeak(t *testing.T) {
	mainWindowHWNDCache.Store(0)
	defer mainWindowHWNDCache.Store(0)

	for i := 0; i < 5000; i++ {
		mainWindowHWNDCache.Store(0)
		_ = findMainWindowHWND()
	}

	// 创建一个带主窗口类名的真实 Win32 顶层窗口，验证查找、缓存与句柄失效重查都正确
	clsPtr, err := syscall.UTF16PtrFromString(windowClassName)
	if err != nil {
		t.Fatal(err)
	}
	hInst, _, _ := testProcGetModuleHandle.Call(0)
	wc := testWndClassExW{
		cbSize:        uint32(unsafe.Sizeof(testWndClassExW{})),
		lpfnWndProc:   testWndProcCB,
		hInstance:     hInst,
		lpszClassName: clsPtr,
	}
	atom, _, _ := testProcRegisterClassEx.Call(uintptr(unsafe.Pointer(&wc)))
	if atom == 0 {
		t.Skip("窗口类已存在（可能被并行测试注册），跳过建窗断言")
	}
	hwnd, _, _ := testProcCreateWindowEx.Call(
		0, uintptr(unsafe.Pointer(clsPtr)), uintptr(unsafe.Pointer(clsPtr)),
		0x00000000, // WS_OVERLAPPED，隐藏状态即可参与顶层窗口枚举
		0, 0, 120, 40, 0, 0, hInst, 0,
	)
	if hwnd == 0 {
		t.Fatal("CreateWindowExW failed")
	}
	defer testProcDestroyWindow.Call(hwnd)

	mainWindowHWNDCache.Store(0)
	got := findMainWindowHWND()
	if got != hwnd {
		t.Fatalf("findMainWindowHWND() = %x, want %x", got, hwnd)
	}
	// 缓存命中路径同样必须返回有效句柄
	if got2 := findMainWindowHWND(); got2 != hwnd {
		t.Fatalf("cached findMainWindowHWND() = %x, want %x", got2, hwnd)
	}

	// 销毁窗口后缓存不得返回已失效的旧句柄
	testProcDestroyWindow.Call(hwnd)
	mainWindowHWNDCache.Store(hwnd) // 故意留旧值，测试自动失效逻辑
	got3 := findMainWindowHWND()
	if got3 == hwnd {
		t.Fatalf("findMainWindowHWND returned stale destroyed HWND %x", hwnd)
	}
}
