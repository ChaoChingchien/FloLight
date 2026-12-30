// goshot captures the primary screen to a PNG (pure Go + Win32 GDI, no external dependencies).
package main

import (
	"encoding/binary"
	"image"
	"image/png"
	"os"
	"syscall"
	"time"
	"unsafe"
)

var (
	user32 = syscall.NewLazyDLL("user32.dll")
	gdi32  = syscall.NewLazyDLL("gdi32.dll")

	procGetDC              = user32.NewProc("GetDC")
	procReleaseDC          = user32.NewProc("ReleaseDC")
	procGetSystemMetrics   = user32.NewProc("GetSystemMetrics")
	procGetCursorPos       = user32.NewProc("GetCursorPos")
	procSetCursorPos       = user32.NewProc("SetCursorPos")
	procMouseEvent         = user32.NewProc("mouse_event")
	procSetForegroundWnd   = user32.NewProc("SetForegroundWindow")
	procFindWindowW        = user32.NewProc("FindWindowW")
	procGetWindowRect      = user32.NewProc("GetWindowRect")
	procEnumWindows          = user32.NewProc("EnumWindows")
	procGetWindowThreadPID   = user32.NewProc("GetWindowThreadProcessId")
	procIsWindowVisible      = user32.NewProc("IsWindowVisible")
	procPostMessageW          = user32.NewProc("PostMessageW")
	procShowWindow         = user32.NewProc("ShowWindow")
	procKeybdEvent         = user32.NewProc("keybd_event")
	procSendInput           = user32.NewProc("SendInput")
	procSetProcessDPIAware = user32.NewProc("SetProcessDPIAware")
	procOpenClipboard      = user32.NewProc("OpenClipboard")
	procCloseClipboard     = user32.NewProc("CloseClipboard")
	procEmptyClipboard     = user32.NewProc("EmptyClipboard")
	procSetClipboardData   = user32.NewProc("SetClipboardData")
	procMapVirtualKey      = user32.NewProc("MapVirtualKeyW")
	kernel32               = syscall.NewLazyDLL("kernel32.dll")
	procGlobalAlloc        = kernel32.NewProc("GlobalAlloc")
	procGlobalLock         = kernel32.NewProc("GlobalLock")
	procGlobalUnlock       = kernel32.NewProc("GlobalUnlock")
	procCreateCompatibleDC = gdi32.NewProc("CreateCompatibleDC")
	procCreateCompatBitmap = gdi32.NewProc("CreateCompatibleBitmap")
	procSelectObject       = gdi32.NewProc("SelectObject")
	procBitBlt             = gdi32.NewProc("BitBlt")
	procDeleteObject       = gdi32.NewProc("DeleteObject")
	procDeleteDC           = gdi32.NewProc("DeleteDC")
	procGetDIBits          = gdi32.NewProc("GetDIBits")
)

func main() {
	procSetProcessDPIAware.Call()
	mode := "shot"
	if len(os.Args) > 1 {
		mode = os.Args[1]
	}
	switch mode {
	case "shot":
		out := os.Args[2]
		if len(os.Args) >= 7 {
			shotCrop(out, parseInt(os.Args[3]), parseInt(os.Args[4]), parseInt(os.Args[5]), parseInt(os.Args[6]))
		} else {
			shot(out)
		}
	case "click":
		x, y := parseInt(os.Args[2]), parseInt(os.Args[3])
		procSetCursorPos.Call(uintptr(x), uintptr(y))
		// small move then left down/up
		procMouseEvent.Call(0x0001, 1, 0, 0, 0) // move
		procMouseEvent.Call(0x0002, 0, 0, 0, 0) // left down
		procMouseEvent.Call(0x0004, 0, 0, 0, 0) // left up
	case "dblclick":
		x, y := parseInt(os.Args[2]), parseInt(os.Args[3])
		procSetCursorPos.Call(uintptr(x), uintptr(y))
		for i := 0; i < 2; i++ {
			procMouseEvent.Call(0x0002, 0, 0, 0, 0)
			procMouseEvent.Call(0x0004, 0, 0, 0, 0)
		}
	case "type":
		// type ASCII text: each rune mapped with VkKeyScanW
		procVkKeyScan := user32.NewProc("VkKeyScanW")
		for _, r := range os.Args[2] {
			res, _, _ := procVkKeyScan.Call(uintptr(r))
			vk := uintptr(res) & 0xff
			shift := (uintptr(res) >> 8) & 1
			if shift == 1 {
				procKeybdEvent.Call(0x10, 0, 0, 0)
			}
			scan, _, _ := procMapVirtualKey.Call(vk, 0)
			procKeybdEvent.Call(vk, scan, 0, 0)
			procKeybdEvent.Call(vk, scan, 2, 0)
			if shift == 1 {
				procKeybdEvent.Call(0x10, 0, 2, 0)
			}
		}
	case "clip":
		// clip <text>: put UTF-16 text on the Windows clipboard
		text, _ := syscall.UTF16FromString(os.Args[2])
		procOpenClipboard.Call(0)
		procEmptyClipboard.Call()
		h, _, _ := procGlobalAlloc.Call(0x0042, uintptr(len(text)*2))
		ptr, _, _ := procGlobalLock.Call(h)
		dst := unsafe.Slice((*uint16)(unsafe.Pointer(ptr)), len(text))
		copy(dst, text)
		procGlobalUnlock.Call(h)
		procSetClipboardData.Call(13, h)
		procCloseClipboard.Call()
	case "paste":
		// paste: Ctrl+V with proper scan codes
		sV, _, _ := procMapVirtualKey.Call(0x56, 0)
		sC, _, _ := procMapVirtualKey.Call(0x11, 0)
		procKeybdEvent.Call(0x11, sC, 0, 0)
		procKeybdEvent.Call(0x56, sV, 0, 0)
		procKeybdEvent.Call(0x56, sV, 2, 0)
		procKeybdEvent.Call(0x11, sC, 2, 0)
	case "hk":
		vk := parseInt(os.Args[2])
		mask := parseInt(os.Args[3])
		down, up := buildComboInput(uint16(vk), mask)
		procSendInput.Call(3, uintptr(unsafe.Pointer(&down[0])), 32)
		time.Sleep(40 * time.Millisecond)
		procSendInput.Call(3, uintptr(unsafe.Pointer(&up[0])), 32)
	case "hk2":
		vk := parseInt(os.Args[2])
		mask := parseInt(os.Args[3])
		kb := func(v uint32, up bool) {
			sc, _, _ := procMapVirtualKey.Call(uintptr(v), 0)
			fl := uintptr(0)
			if up { fl = 2 }
			procKeybdEvent.Call(uintptr(v), sc, fl, 0)
		}
		if mask&1 != 0 { kb(0x11, false); time.Sleep(60*time.Millisecond) }
		if mask&2 != 0 { kb(0x12, false); time.Sleep(60*time.Millisecond) }
		if mask&4 != 0 { kb(0x10, false); time.Sleep(60*time.Millisecond) }
		kb(uint32(vk), false); time.Sleep(60*time.Millisecond); kb(uint32(vk), true); time.Sleep(40*time.Millisecond)
		if mask&4 != 0 { kb(0x10, true); time.Sleep(40*time.Millisecond) }
		if mask&2 != 0 { kb(0x12, true); time.Sleep(40*time.Millisecond) }
		if mask&1 != 0 { kb(0x11, true) }
	case "key":
		vk := parseInt(os.Args[2])
		scan, _, _ := procMapVirtualKey.Call(uintptr(vk), 0)
		procKeybdEvent.Call(uintptr(vk), scan, 0, 0)
		procKeybdEvent.Call(uintptr(vk), scan, 2, 0)
	case "focus":
		title, _ := syscall.UTF16PtrFromString(os.Args[2])
		hwnd, _, _ := procFindWindowW.Call(0, uintptr(unsafe.Pointer(title)))
		if hwnd != 0 {
			procShowWindow.Call(hwnd, 5)
			procSetForegroundWnd.Call(hwnd)
		}
	case "crop":
		in, _ := os.Open(os.Args[2])
		img, _ := png.Decode(in)
		_ = in.Close()
		x, y, w, h := parseInt(os.Args[4]), parseInt(os.Args[5]), parseInt(os.Args[6]), parseInt(os.Args[7])
		sub := img.(interface{ SubImage(image.Rectangle) image.Image }).SubImage(image.Rect(x, y, x+w, y+h))
		out, _ := os.Create(os.Args[3])
		_ = png.Encode(out, sub)
		_ = out.Close()
	case "focuspid":
		wantPID := uint32(parseInt(os.Args[2]))
		cb := syscall.NewCallback(func(hwnd uintptr, lparam uintptr) uintptr {
			var pid uint32
			procGetWindowThreadPID.Call(hwnd, uintptr(unsafe.Pointer(&pid)))
			vis, _, _ := procIsWindowVisible.Call(hwnd)
			if pid == wantPID && vis != 0 {
				procShowWindow.Call(hwnd, 5)
				procSetForegroundWnd.Call(hwnd)
			}
			return 1
		})
		procEnumWindows.Call(cb, 0)
	case "traymsg":
		// post message to hidden tray window (class FloLightTrayWindow) to test WM_HOTKEY handling
		cls, _ := syscall.UTF16PtrFromString("FloLightTrayWindow")
		hwnd, _, _ := procFindWindowW.Call(uintptr(unsafe.Pointer(cls)), 0)
		if hwnd != 0 {
			msg := uintptr(parseInt(os.Args[2]))
			wp := uintptr(parseInt(os.Args[3]))
			procPostMessageW.Call(hwnd, msg, wp, 0)
			println("posted to", hwnd)
		}
	case "winrect":
		wantPID := uint32(parseInt(os.Args[2]))
		cb := syscall.NewCallback(func(hwnd uintptr, lparam uintptr) uintptr {
			var pid uint32
			procGetWindowThreadPID.Call(hwnd, uintptr(unsafe.Pointer(&pid)))
			vis, _, _ := procIsWindowVisible.Call(hwnd)
			if pid == wantPID && vis != 0 {
				var r [4]int32
				procGetWindowRect.Call(hwnd, uintptr(unsafe.Pointer(&r)))
				println(r[0], r[1], r[2], r[3])
			}
			return 1
		})
		procEnumWindows.Call(cb, 0)
	case "rect":
		title, _ := syscall.UTF16PtrFromString(os.Args[2])
		hwnd, _, _ := procFindWindowW.Call(0, uintptr(unsafe.Pointer(title)))
		if hwnd != 0 {
			var r [4]int32
			procGetWindowRect.Call(hwnd, uintptr(unsafe.Pointer(&r)))
			println(r[0], r[1], r[2], r[3])
		}
	}
}

func parseInt(s string) int {
	n := 0
	neg := false
	for i, c := range s {
		if i == 0 && c == '-' {
			neg = true
			continue
		}
		n = n*10 + int(c-'0')
	}
	if neg {
		return -n
	}
	return n
}

func shot(out string) { shotCrop(out, 0, 0, int(getMetrics(0)), int(getMetrics(1))) }

func shotCrop(out string, cx, cy, cw, ch int) {
	w := int(getMetrics(0))
	h := int(getMetrics(1))
	hdc, _, _ := procGetDC.Call(0)
	memDC, _, _ := procCreateCompatibleDC.Call(hdc)
	bmp, _, _ := procCreateCompatBitmap.Call(hdc, uintptr(w), uintptr(h))
	procSelectObject.Call(memDC, bmp)
	const srcCopy = 0x00CC0020
	procBitBlt.Call(memDC, 0, 0, uintptr(w), uintptr(h), hdc, 0, 0, srcCopy)

	var bi [40]byte
	binary.LittleEndian.PutUint32(bi[0:], 40)
	binary.LittleEndian.PutUint32(bi[4:], uint32(w))
	binary.LittleEndian.PutUint32(bi[8:], uint32(-h)) // top-down
	binary.LittleEndian.PutUint16(bi[12:], 1)
	binary.LittleEndian.PutUint16(bi[14:], 32)
	if cw <= 0 || ch <= 0 || cx < 0 || cy < 0 || cx+cw > w || cy+ch > h {
		cx, cy, cw, ch = 0, 0, w, h
	}
	img := image.NewRGBA(image.Rect(0, 0, cw, ch))
	buf := make([]byte, w*h*4)
	procGetDIBits.Call(memDC, bmp, 0, uintptr(h), uintptr(unsafe.Pointer(&buf[0])), uintptr(unsafe.Pointer(&bi[0])), 0)
	for yy := 0; yy < ch; yy++ {
		for xx := 0; xx < cw; xx++ {
			si := ((cy+yy)*w + cx + xx) * 4
			di := (yy*cw + xx) * 4
			img.Pix[di] = buf[si+2]
			img.Pix[di+1] = buf[si+1]
			img.Pix[di+2] = buf[si]
			img.Pix[di+3] = 255
		}
	}
	f, err := os.Create(out)
	if err != nil {
		panic(err)
	}
	defer f.Close()
	_ = png.Encode(f, img)
	procDeleteObject.Call(bmp)
	procDeleteDC.Call(memDC)
	procReleaseDC.Call(0, hdc)
}

func getMetrics(i int) uintptr {
	r, _, _ := procGetSystemMetrics.Call(uintptr(i))
	return r
}


type kbInput struct {
	wVk       uint16
	wScan     uint16
	dwFlags   uint32
	time      uint32
	dwExtra   uintptr
}

type inputEvent struct {
	typ uint32
	_   uint32
	ki  kbInput
}

func buildComboInput(vk uint16, mask int) ([3]inputEvent, [3]inputEvent) {
	sC, _, _ := procMapVirtualKey.Call(0x11, 0)
	sA, _, _ := procMapVirtualKey.Call(0x12, 0)
	sS, _, _ := procMapVirtualKey.Call(0x10, 0)
	var d, u []inputEvent
	push := func(vk uint16, scan uint32, flags uint32) {
		ev := inputEvent{typ: 1, ki: kbInput{wVk: vk, wScan: uint16(scan), dwFlags: flags}}
		d = append(d, ev)
	}
	rel := func(vk uint16, scan uint32, flags uint32) {
		ev := inputEvent{typ: 1, ki: kbInput{wVk: vk, wScan: uint16(scan), dwFlags: flags | 2}}
		u = append([]inputEvent{ev}, u...)
	}
	if mask&1 != 0 {
		push(0x11, uint32(sC), 0); rel(0x11, uint32(sC), 0)
	}
	if mask&2 != 0 {
		push(0x12, uint32(sA), 0); rel(0x12, uint32(sA), 0)
	}
	if mask&4 != 0 {
		push(0x10, uint32(sS), 0); rel(0x10, uint32(sS), 0)
	}
	sK, _, _ := procMapVirtualKey.Call(uintptr(vk), 0)
	push(vk, uint32(sK), 0); rel(vk, uint32(sK), 0)
	var dd, uu [3]inputEvent
	copy(dd[:], d)
	copy(uu[:], u)
	return dd, uu
}
