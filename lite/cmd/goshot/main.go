// goshot captures the primary screen to a PNG (pure Go + Win32 GDI, no external dependencies).
package main

import (
	"encoding/binary"
	"image"
	"image/png"
	"os"
	"syscall"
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
	procShowWindow         = user32.NewProc("ShowWindow")
	procKeybdEvent         = user32.NewProc("keybd_event")
	procSetProcessDPIAware = user32.NewProc("SetProcessDPIAware")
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
		// not implemented (use clipboard/paste)
	case "key":
		vk := parseInt(os.Args[2])
		procKeybdEvent.Call(uintptr(vk), 0, 0, 0)
		procKeybdEvent.Call(uintptr(vk), 0, 2, 0)
	case "focus":
		title, _ := syscall.UTF16PtrFromString(os.Args[2])
		hwnd, _, _ := procFindWindowW.Call(0, uintptr(unsafe.Pointer(title)))
		if hwnd != 0 {
			procShowWindow.Call(hwnd, 5)
			procSetForegroundWnd.Call(hwnd)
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
