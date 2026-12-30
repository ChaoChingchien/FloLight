//go:build windows

package main

import (
	"bytes"
	_ "embed"
	"os"
	"path/filepath"
	"runtime"
	"sync"
	"syscall"
	"unsafe"
)

// 纯 Go（无 CGO）Win32 系统托盘 + 全局快捷键：
// 在独立线程上创建隐藏窗口并跑消息循环，处理托盘图标回调、右键菜单与 WM_HOTKEY。

//go:embed icon.ico
var trayIconBytes []byte

var (
	shell32DLL         = syscall.NewLazyDLL("shell32.dll")
	kernel32DLLTray    = syscall.NewLazyDLL("kernel32.dll")
	procRegisterClass  = user32.NewProc("RegisterClassExW")
	procCreateWindow   = user32.NewProc("CreateWindowExW")
	procDefWindowProc  = user32.NewProc("DefWindowProcW")
	procGetMessage     = user32.NewProc("GetMessageW")
	procTranslateMsg   = user32.NewProc("TranslateMessage")
	procDispatchMsg    = user32.NewProc("DispatchMessageW")
	procPostQuitMsg    = user32.NewProc("PostQuitMessage")
	procPostMessage    = user32.NewProc("PostMessageW")
	procRegisterHotKey = user32.NewProc("RegisterHotKey")
	procUnregisterHK   = user32.NewProc("UnregisterHotKey")
	procCreateMenu     = user32.NewProc("CreatePopupMenu")
	procAppendMenu     = user32.NewProc("AppendMenuW")
	procTrackMenu      = user32.NewProc("TrackPopupMenu")
	procDestroyMenu    = user32.NewProc("DestroyMenu")
	procSetForeground  = user32.NewProc("SetForegroundWindow")
	procLoadImage      = user32.NewProc("LoadImageW")
	procLoadIcon       = user32.NewProc("LoadIconW")
	procDestroyIcon    = user32.NewProc("DestroyIcon")
	procShellNotify    = shell32DLL.NewProc("Shell_NotifyIconW")
	procModuleHandle   = kernel32DLLTray.NewProc("GetModuleHandleW")
)

const (
	wmAppTray         = 0x8000 + 1
	wmAppReloadHotkey = 0x8000 + 2
	wmAppQuit         = 0x8000 + 3
	wmHotkeyMsg       = 0x0312
	wmLButtonUp       = 0x0202
	wmLButtonDblClk   = 0x0203
	wmRButtonUp       = 0x0205
	wmContextMenu     = 0x007B
)

type wndClassExW struct {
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

type msgW struct {
	hwnd    uintptr
	message uint32
	wParam  uintptr
	lParam  uintptr
	time    uint32
	pt      point
	lPrivate uint32
}

type notifyIconDataW struct {
	cbSize           uint32
	hWnd             uintptr
	uID              uint32
	uFlags           uint32
	uCallbackMessage uint32
	hIcon            uintptr
	szTip            [128]uint16
	dwState          uint32
	dwStateMask      uint32
	szInfo           [256]uint16
	uVersion         uint32
	szInfoTitle      [64]uint16
	dwInfoFlags      uint32
	guidItem         [16]byte
	hBalloonIcon     uintptr
}

type trayManager struct {
	a      *Backend
	mu     sync.Mutex
	hwnd   uintptr
	hIcon  uintptr
	added  bool
	hkOK   bool
}

var (
	trayRef     *trayManager
	trayProcRef = syscall.NewCallback(trayWndProc)
)

func utf16Into(dst []uint16, s string) {
	u, err := syscall.UTF16FromString(s)
	if err != nil || len(u) == 0 {
		return
	}
	if len(u) > len(dst) {
		u = u[:len(dst)]
		u[len(u)-1] = 0
	}
	copy(dst, u)
}

func trayWndProc(hwnd, msg, wparam, lparam uintptr) uintptr {
	tm := trayRef
	switch msg {
	case wmAppTray:
		ev := uint32(lparam) & 0xffff
		if tm != nil {
			switch ev {
			case wmRButtonUp, wmContextMenu:
				tm.showMenu(hwnd)
			case wmLButtonUp, wmLButtonDblClk:
				tm.a.toggleWindow()
			}
		}
		return 0
	case wmHotkeyMsg:
		if tm != nil {
			tm.a.toggleWindow()
		}
		return 0
	case wmAppReloadHotkey:
		if tm != nil {
			tm.applyHotkey()
		}
		return 0
	case wmAppQuit:
		procPostQuitMsg.Call(0)
		return 0
	}
	r, _, _ := procDefWindowProc.Call(hwnd, msg, wparam, lparam)
	return r
}

func (a *Backend) startTray() {
	if runtime.GOOS != "windows" {
		return
	}
	tm := &trayManager{a: a}
	trayRef = tm
	a.tray = tm
	go tm.loop()
}

func (tm *trayManager) loop() {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	hInst, _, _ := procModuleHandle.Call(0)
	className, _ := syscall.UTF16PtrFromString("FloLightTrayWindow")
	wc := wndClassExW{
		cbSize:        uint32(unsafe.Sizeof(wndClassExW{})),
		lpfnWndProc:   trayProcRef,
		hInstance:     hInst,
		lpszClassName: className,
	}
	procRegisterClass.Call(uintptr(unsafe.Pointer(&wc)))
	title, _ := syscall.UTF16PtrFromString("FloLightTray")
	hwnd, _, _ := procCreateWindow.Call(
		0, uintptr(unsafe.Pointer(className)), uintptr(unsafe.Pointer(title)),
		0, 0, 0, 0, 0, 0, 0, hInst, 0,
	)
	if hwnd == 0 {
		return
	}
	tm.mu.Lock()
	tm.hwnd = hwnd
	tm.mu.Unlock()
	tm.addIcon(hwnd)
	tm.applyHotkey()

	var msg msgW
	for {
		r, _, _ := procGetMessage.Call(uintptr(unsafe.Pointer(&msg)), 0, 0, 0)
		if int32(r) <= 0 {
			break
		}
		procTranslateMsg.Call(uintptr(unsafe.Pointer(&msg)))
		procDispatchMsg.Call(uintptr(unsafe.Pointer(&msg)))
	}
}

func trayIconPath() string {
	dir := os.TempDir()
	if b != nil && b.store != nil && b.store.dir != "" {
		dir = b.store.dir
	}
	return filepath.Join(dir, "FloLight-tray.ico")
}

func loadTrayHIcon() uintptr {
	// 把内嵌的 icon.ico 落到数据目录（内容变更时自动覆盖），用 LoadImageW 读成 HICON；失败则退回系统默认图标。
	p := trayIconPath()
	if existing, err := os.ReadFile(p); err != nil || !bytes.Equal(existing, trayIconBytes) {
		_ = os.MkdirAll(filepath.Dir(p), 0o755)
		_ = os.WriteFile(p, trayIconBytes, 0o644)
	}
	pp, _ := syscall.UTF16PtrFromString(p)
	h, _, _ := procLoadImage.Call(0, uintptr(unsafe.Pointer(pp)), 1 /*IMAGE_ICON*/, 0, 0, 0x10 /*LR_LOADFROMFILE*/)
	if h != 0 {
		return h
	}
	hi, _, _ := procLoadIcon.Call(0, 32512)
	return hi
}

func (tm *trayManager) addIcon(hwnd uintptr) {
	icon := loadTrayHIcon()
	nid := notifyIconDataW{
		cbSize:           uint32(unsafe.Sizeof(notifyIconDataW{})),
		hWnd:             hwnd,
		uID:              1,
		uFlags:           0x1 | 0x2 | 0x4, // NIF_MESSAGE | NIF_ICON | NIF_TIP
		uCallbackMessage: wmAppTray,
		hIcon:            icon,
	}
	utf16Into(nid.szTip[:], "浮光 FloLight")
	r, _, _ := procShellNotify.Call(0 /*NIM_ADD*/, uintptr(unsafe.Pointer(&nid)))
	tm.mu.Lock()
	tm.hIcon = icon
	tm.added = r != 0
	tm.mu.Unlock()
}

func (tm *trayManager) removeIcon() {
	tm.mu.Lock()
	hwnd, added, hIcon, hkOK := tm.hwnd, tm.added, tm.hIcon, tm.hkOK
	tm.added = false
	tm.hIcon = 0
	tm.hkOK = false
	tm.mu.Unlock()
	if hwnd == 0 {
		return
	}
	if hkOK {
		procUnregisterHK.Call(hwnd, 1)
	}
	if added {
		nid := notifyIconDataW{cbSize: uint32(unsafe.Sizeof(notifyIconDataW{})), hWnd: hwnd, uID: 1}
		procShellNotify.Call(2 /*NIM_DELETE*/, uintptr(unsafe.Pointer(&nid)))
	}
	if hIcon != 0 {
		procDestroyIcon.Call(hIcon)
	}
	procPostMessage.Call(hwnd, wmAppQuit, 0, 0)
}

// applyHotkey 在托盘窗口线程上重新注册全局快捷键。
func (tm *trayManager) applyHotkey() {
	tm.mu.Lock()
	hwnd := tm.hwnd
	wasOK := tm.hkOK
	tm.mu.Unlock()
	if hwnd == 0 {
		return
	}
	if wasOK {
		procUnregisterHK.Call(hwnd, 1)
	}
	ok := false
	if truthy(tm.a.store.cfgGet("shortcutEnabled")) {
		if mods, vk, err := parseShortcut(str(tm.a.store.cfgGet("shortcut"))); err == nil {
			r, _, _ := procRegisterHotKey.Call(hwnd, 1, uintptr(mods|modNoRepeat), uintptr(vk))
			ok = r != 0
		}
	}
	tm.mu.Lock()
	tm.hkOK = ok
	tm.mu.Unlock()
	tm.a.mu.Lock()
	tm.a.hotkeyRegistered = ok
	tm.a.mu.Unlock()
	tm.a.broadcast()
}

// reloadHotkey 供任意线程调用：投递消息让托盘线程重新注册快捷键。
func (a *Backend) reloadHotkey() {
	if a.tray == nil {
		return
	}
	a.tray.mu.Lock()
	hwnd := a.tray.hwnd
	a.tray.mu.Unlock()
	if hwnd != 0 {
		procPostMessage.Call(hwnd, wmAppReloadHotkey, 0, 0)
	}
}

func appendMenuItem(hmenu uintptr, id uintptr, text string) {
	p, _ := syscall.UTF16PtrFromString(text)
	procAppendMenu.Call(hmenu, 0 /*MF_STRING*/, id, uintptr(unsafe.Pointer(p)))
}

func (tm *trayManager) showMenu(hwnd uintptr) {
	hmenu, _, _ := procCreateMenu.Call()
	if hmenu == 0 {
		return
	}
	appendMenuItem(hmenu, 1, "显示 / 隐藏浮光")
	collapsed := truthy(tm.a.store.cfgGet("widget.collapsed"))
	if collapsed {
		appendMenuItem(hmenu, 2, "展开浮光")
	} else {
		appendMenuItem(hmenu, 2, "收起为计数条")
	}
	appendMenuItem(hmenu, 3, "立即同步")
	appendMenuItem(hmenu, 4, "设置…")
	procAppendMenu.Call(hmenu, 0x800 /*MF_SEPARATOR*/, 0, 0)
	appendMenuItem(hmenu, 5, "退出浮光")
	x, y := cursorPos()
	procSetForeground.Call(hwnd)
	cmd, _, _ := procTrackMenu.Call(hmenu, 0x0100|0x0002 /*TPM_RETURNCMD|TPM_RIGHTBUTTON*/, uintptr(x), uintptr(y), 0, hwnd, 0)
	procDestroyMenu.Call(hmenu)
	procPostMessage.Call(hwnd, 0, 0, 0)

	a := tm.a
	switch cmd {
	case 1:
		a.toggleWindow()
	case 2:
		a.showWindow()
		_, _ = a.handleCollapse(!collapsed)
	case 3:
		go func() {
			if _, err := a.handleSyncNow(); err != nil {
				a.toast(err.Error(), "error", 3200)
			}
		}()
	case 4:
		a.showWindow()
		a.openSettingsFromUI("general")
	case 5:
		go a.quitApp()
	}
}
