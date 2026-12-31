// runner.go 在独立 Windows 桌面（CreateDesktopW）验证浮光轻量版 UI 几何与拖动/边框规则。
// 不调用 SwitchDesktop、不发送任何键鼠输入，全程不触碰用户的桌面与鼠标键盘。
package main

import (
	"encoding/json"
	"fmt"
	"image"
	"image/png"
	"math"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"syscall"
	"time"
	"unicode/utf16"
	"unsafe"
)

var (
	u32 = syscall.NewLazyDLL("user32.dll")
	g32 = syscall.NewLazyDLL("gdi32.dll")
	k32 = syscall.NewLazyDLL("kernel32.dll")

	pCreateDesktopW     = u32.NewProc("CreateDesktopW")
	pCloseDesktop       = u32.NewProc("CloseDesktop")
	pSetThreadDesktop   = u32.NewProc("SetThreadDesktop")
	pSetDPIAware        = u32.NewProc("SetProcessDPIAware")
	pEnumWindows        = u32.NewProc("EnumWindows")
	pGetWindowThreadPID = u32.NewProc("GetWindowThreadProcessId")
	pGetClassNameW      = u32.NewProc("GetClassNameW")
	pGetWindowRect      = u32.NewProc("GetWindowRect")
	pGetWindowLongPtrW  = u32.NewProc("GetWindowLongPtrW")
	pGetDpiForWindow    = u32.NewProc("GetDpiForWindow")
	pGetDC              = u32.NewProc("GetDC")
	pReleaseDC          = u32.NewProc("ReleaseDC")
	pCreateCompatibleDC = g32.NewProc("CreateCompatibleDC")
	pCreateCompatBMP    = g32.NewProc("CreateCompatibleBitmap")
	pSelectObject       = g32.NewProc("SelectObject")
	pGetDIBits          = g32.NewProc("GetDIBits")
	pDeleteObject       = g32.NewProc("DeleteObject")
	pDeleteDC           = g32.NewProc("DeleteDC")
	pPrintWindow        = u32.NewProc("PrintWindow")
	pOpenProcess        = k32.NewProc("OpenProcess")
	pTerminateProcess   = k32.NewProc("TerminateProcess")
	pGetExitCodeProcess = k32.NewProc("GetExitCodeProcess")
	pCloseHandle        = k32.NewProc("CloseHandle")
)

func writeJSON(path string, v interface{}) {
	b, _ := json.MarshalIndent(v, "", "  ")
	_ = os.WriteFile(path, b, 0o600)
}

func readJSON(path string) map[string]interface{} {
	b, err := os.ReadFile(path)
	if err != nil {
		return nil
	}
	var m map[string]interface{}
	if json.Unmarshal(b, &m) != nil {
		return nil
	}
	return m
}

func killPID(pid uint32) {
	ph, _, _ := pOpenProcess.Call(1, 0, uintptr(pid))
	if ph != 0 {
		pTerminateProcess.Call(ph, 1)
		pCloseHandle.Call(ph)
	}
}

func processAlive(pid uint32) bool {
	ph, _, _ := pOpenProcess.Call(0x1000, 0, uintptr(pid))
	if ph == 0 {
		return false
	}
	defer pCloseHandle.Call(ph)
	var code uint32
	pGetExitCodeProcess.Call(ph, uintptr(unsafe.Pointer(&code)))
	return code == 259
}

func findWindowByClass(pid uint32, clsName string) uintptr {
	var found uintptr
	cb := syscall.NewCallback(func(hwnd uintptr, _ uintptr) uintptr {
		var wpid uint32
		pGetWindowThreadPID.Call(hwnd, uintptr(unsafe.Pointer(&wpid)))
		if wpid != pid {
			return 1
		}
		buf := make([]uint16, 64)
		n, _, _ := pGetClassNameW.Call(hwnd, uintptr(unsafe.Pointer(&buf[0])), 64)
		if n > 0 && syscall.UTF16ToString(buf[:n]) == clsName {
			found = hwnd
			return 0
		}
		return 1
	})
	pEnumWindows.Call(cb, 0)
	return found
}

func grabPrintWindow(hwnd uintptr, outPath string) {
	var r [4]int32
	pGetWindowRect.Call(hwnd, uintptr(unsafe.Pointer(&r)))
	w, h := int(r[2]-r[0]), int(r[3]-r[1])
	if w <= 0 || h <= 0 {
		return
	}
	hdc, _, _ := pGetDC.Call(hwnd)
	memDC, _, _ := pCreateCompatibleDC.Call(hdc)
	bmp, _, _ := pCreateCompatBMP.Call(hdc, uintptr(w), uintptr(h))
	old, _, _ := pSelectObject.Call(memDC, bmp)
	pPrintWindow.Call(hwnd, memDC, 2)
	pSelectObject.Call(memDC, old)
	bi := make([]byte, 40)
	put32 := func(off int, v uint32) {
		bi[off], bi[off+1], bi[off+2], bi[off+3] = byte(v), byte(v>>8), byte(v>>16), byte(v>>24)
	}
	put32(0, 40)
	put32(4, uint32(w))
	put32(8, uint32(h))
	bi[12], bi[14] = 1, 32
	buf := make([]byte, w*h*4)
	pGetDIBits.Call(memDC, bmp, 0, uintptr(h), uintptr(unsafe.Pointer(&buf[0])), uintptr(unsafe.Pointer(&bi[0])), 0)
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			si, di := ((h-1-y)*w+x)*4, (y*w+x)*4
			img.Pix[di], img.Pix[di+1], img.Pix[di+2], img.Pix[di+3] = buf[si+2], buf[si+1], buf[si], 255
		}
	}
	f, _ := os.Create(outPath)
	_ = png.Encode(f, img)
	_ = f.Close()
	pDeleteObject.Call(bmp)
	pDeleteDC.Call(memDC)
	pReleaseDC.Call(hwnd, hdc)
}

func spawnOnDesktop(exe string, env map[string]string, tag string, workRoot string) (pid uint32, closeFn func(), ok bool) {
	deskName := fmt.Sprintf("FloLightQADesk-%s-%d", tag, time.Now().UnixNano()%100000)
	du16, _ := syscall.UTF16FromString(deskName)
	hDesk, _, _ := pCreateDesktopW.Call(uintptr(unsafe.Pointer(&du16[0])), 0, 0, 0, 0x10000000, 0)
	if hDesk == 0 {
		return 0, func() {}, false
	}
	// 为子进程构造独立环境块（绝不使用全局 os.Setenv，避免不同测试轮次之间环境变量串扰）
	merged := map[string]string{}
	for _, kv := range os.Environ() {
		if i := strings.IndexByte(kv, '='); i > 0 {
			merged[kv[:i]] = kv[i+1:]
		}
	}
	delete(merged, "FLOATDO_QA_SCRIPT")
	delete(merged, "FLOATDO_QA_OUT")
	for k, v := range env {
		merged[k] = v
	}
	keys := []string{}
	for k := range merged {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	var sb strings.Builder
	for _, k := range keys {
		sb.WriteString(k)
		sb.WriteByte('=')
		sb.WriteString(merged[k])
		sb.WriteByte(0)
	}
	u16 := utf16.Encode([]rune(sb.String()))
	u16 = append(u16, 0)
	si := &syscall.StartupInfo{}
	si.Cb = uint32(unsafe.Sizeof(*si))
	si.Desktop = &du16[0]
	pi := &syscall.ProcessInformation{}
	exeU16, _ := syscall.UTF16PtrFromString(exe)
	if err := syscall.CreateProcess(exeU16, nil, nil, nil, false, syscall.CREATE_UNICODE_ENVIRONMENT, &u16[0], nil, si, pi); err != nil {
		pCloseDesktop.Call(hDesk)
		return 0, func() {}, false
	}
	pCloseHandle.Call(uintptr(pi.Thread))
	pSetThreadDesktop.Call(hDesk)
	return pi.ProcessId, func() {
		killPID(pi.ProcessId)
		pCloseHandle.Call(uintptr(pi.Process))
		pCloseDesktop.Call(hDesk)
	}, true
}

func approx(a, b, tol float64) bool { return math.Abs(a-b) <= tol }

func main() {
	pSetDPIAware.Call()
	if len(os.Args) < 4 {
		fmt.Println("usage: runner <qaExe> <scriptJs> <outDir>")
		os.Exit(2)
	}
	qaExe, scriptJs, outDir := os.Args[1], os.Args[2], os.Args[3]
	_ = os.MkdirAll(outDir, 0o755)
	workRoot := filepath.Join(os.TempDir(), fmt.Sprintf("flolight-qa-%d", os.Getpid()))
	defer os.RemoveAll(workRoot)
	_ = os.MkdirAll(workRoot, 0o755)

	summary := map[string]interface{}{}

	// ---------- Run 1: 交互 E2E（DOM 合成事件，不用 OS 键鼠） ----------
	d1 := filepath.Join(workRoot, "data-e2e")
	_ = os.MkdirAll(d1, 0o755)
	now := float64(time.Now().UnixMilli())
	tasks := []map[string]interface{}{}
	titles := []string{"准备 Q4 汇报材料", "核对合同条款", "给妈妈回电话", "周报初稿", "评审新版方案", "整理桌面"}
	for i, title := range titles {
		due := "2026-12-31"
		tasks = append(tasks, map[string]interface{}{
			"id": fmt.Sprintf("t%d", i+1), "title": title, "notes": "", "done": false, "due": due,
			"priority": i % 3, "createdAt": now, "updatedAt": now, "deleted": false,
		})
	}
	notes := []map[string]interface{}{
		{"id": "n1", "title": "汇报提纲", "body": "重点汇报合同与交付进度", "pinned": false, "createdAt": now, "updatedAt": now, "deleted": false},
	}
	cfg1 := map[string]interface{}{
		"theme": "light", "alwaysOnTop": true, "reminders": true,
		"widget":  map[string]interface{}{"collapsed": false, "tab": "all"},
		"window":  map[string]interface{}{"x": 90, "y": 60, "width": 364, "height": 600},
		"modules": map[string]interface{}{"projects": true, "tags": true},
	}
	cfg1b, _ := json.Marshal(cfg1)
	_ = os.WriteFile(filepath.Join(d1, "config.json"), cfg1b, 0o600)
	data1 := map[string]interface{}{"version": 1, "tasks": tasks, "notes": notes, "projects": []interface{}{map[string]interface{}{"id": "p1", "name": "Q4 复盘", "color": "#D9552A", "order": 1, "createdAt": now, "updatedAt": now}}}
	d1b, _ := json.Marshal(data1)
	_ = os.WriteFile(filepath.Join(d1, "data.json"), d1b, 0o600)

	pid1, cleanup1, ok1 := spawnOnDesktop(qaExe, map[string]string{
		"FLOATDO_DATA_DIR": d1, "FLOATDO_QA_OUT": outDir, "FLOATDO_QA_SCRIPT": scriptJs,
	}, "e2e", workRoot)
	if !ok1 {
		fmt.Println("FAIL spawn e2e")
		os.Exit(1)
	}
	start := time.Now()
	for time.Since(start) < 110*time.Second {
		if readJSON(filepath.Join(outDir, "collapsed-final.json")) != nil {
			break
		}
		for _, n := range []string{"qa-error-0", "qa-error-1", "qa-error-2"} {
			if m := readJSON(filepath.Join(outDir, n+".json")); m != nil {
				fmt.Println("QA script error:", m)
				cleanup1()
				os.Exit(1)
			}
		}
		if !processAlive(pid1) {
			fmt.Println("FAIL qa process exited during e2e")
			cleanup1()
			os.Exit(1)
		}
		time.Sleep(500 * time.Millisecond)
	}
	time.Sleep(600 * time.Millisecond)

	p0 := readJSON(filepath.Join(outDir, "phase0.json"))
	p1 := readJSON(filepath.Join(outDir, "phase1.json"))
	p2 := readJSON(filepath.Join(outDir, "phase2.json"))
	cf := readJSON(filepath.Join(outDir, "collapsed-final.json"))
	summary["phase0Ok"] = p0 != nil && p0["ok"] == true
	summary["phase1Ok"] = p1 != nil && p1["ok"] == true
	summary["phase2Ok"] = p2 != nil && p2["ok"] == true
	summary["pillSizeExact"] = cf != nil && cf["sizeExact"] == true
	summary["nonClientFrameGone"] = cf != nil && cf["nonClientFrameGone"] == true
	summary["backdropNone"] = cf != nil && cf["backdropNone"] == true
	summary["noCaptionStyle"] = cf != nil && cf["noCaptionStyle"] == true
	tc := readJSON(filepath.Join(outDir, "team-check.json"))
	summary["teamViewOk"] = tc != nil && tc["ok"] == true
	summary["processStillAliveAfterFlow"] = processAlive(pid1)
	if cf != nil {
		if hv, ok := cf["hwnd"].(float64); ok {
			grabPrintWindow(uintptr(hv), filepath.Join(outDir, "collapsed-capsule.png"))
		}
	}
	cleanup1()

	// ---------- Run 2: 冷启动（配置已是收起态 + alwaysOnTop=false） ----------
	d2 := filepath.Join(workRoot, "data-startup")
	_ = os.MkdirAll(d2, 0o755)
	cfg2 := map[string]interface{}{
		"alwaysOnTop": false,
		"widget":      map[string]interface{}{"collapsed": true, "tab": "all"},
		"window":      map[string]interface{}{"x": 200, "y": 150, "width": 380, "height": 580},
	}
	c2b, _ := json.Marshal(cfg2)
	_ = os.WriteFile(filepath.Join(d2, "config.json"), c2b, 0o600)
	outStartDir := filepath.Join(workRoot, "out-start")
	_ = os.MkdirAll(outStartDir, 0o755)
	pid2, cleanup2, ok2 := spawnOnDesktop(qaExe, map[string]string{
		"FLOATDO_DATA_DIR": d2, "FLOATDO_QA_OUT": outStartDir,
	}, "start", workRoot)
	if !ok2 {
		fmt.Println("FAIL spawn startup")
		os.Exit(1)
	}
	defer cleanup2()
	var hwnd2 uintptr
	for i := 0; i < 30; i++ {
		hwnd2 = findWindowByClass(pid2, "FloLightWidgetWindow")
		if hwnd2 != 0 {
			break
		}
		time.Sleep(400 * time.Millisecond)
	}
	time.Sleep(2000 * time.Millisecond)
	startRes := map[string]interface{}{"hwndFound": hwnd2 != 0}
	if hwnd2 != 0 {
		var r [4]int32
		pGetWindowRect.Call(hwnd2, uintptr(unsafe.Pointer(&r)))
		dpi, _, _ := pGetDpiForWindow.Call(hwnd2)
		sc := float64(dpi) / 96.0
		w, h := float64(r[2]-r[0]), float64(r[3]-r[1])
		ex, _, _ := pGetWindowLongPtrW.Call(hwnd2, ^uintptr(19)) // GWL_EXSTYLE
		topmost := (uintptr(ex) & 0x8) != 0
		x, y := float64(r[0]), float64(r[1])
		startRes["scale"] = sc
		startRes["wPx"], startRes["hPx"], startRes["x"], startRes["y"] = w, h, x, y
		startRes["topmost"] = topmost
			startRes["ok"] = approx(w, 224*sc, 4) && approx(h, 68*sc, 4) && !topmost && approx(x, 200, 2) && approx(y, 150, 2)
	}
	writeJSON(filepath.Join(outDir, "startup-check.json"), startRes)
	summary["coldStartCollapsedNoTopmostOk"] = startRes["ok"] == true
	summary["gripNativeResizeOk"] = p0 != nil && p0["gripResizeOk"] == true
	summary["pillTopLeftAligned"] = p0 != nil && p0["pillVisualTopLeftUnchanged"] == true

	allOK := true
	for _, k := range []string{"phase0Ok", "phase1Ok", "phase2Ok", "pillSizeExact", "nonClientFrameGone", "backdropNone", "noCaptionStyle", "teamViewOk", "processStillAliveAfterFlow", "coldStartCollapsedNoTopmostOk", "gripNativeResizeOk", "pillTopLeftAligned"} {
		if summary[k] != true {
			allOK = false
		}
	}
	summary["allPassed"] = allOK
	writeJSON(filepath.Join(outDir, "qa-summary.json"), summary)
	b, _ := json.MarshalIndent(summary, "", "  ")
	fmt.Println(string(b))
	if !allOK {
		os.Exit(1)
	}
}
