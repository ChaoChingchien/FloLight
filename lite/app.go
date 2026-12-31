package main

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"
	"unsafe"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

const appVersion = "1.1.0-lite"

// buildStamp 由 scripts/build-lite.js 在构建时通过 -ldflags -X main.buildStamp=... 注入。
var buildStamp = "dev"

// qaDispatchHook 仅由带 liteqa 构建标签的测试文件注入；正式构建恒为 nil。
var qaDispatchHook func(*Backend, string, []json.RawMessage) (string, bool)

// Backend is the single Go object bound to the frontend. All API calls go through Call().
type Backend struct {
	ctx   context.Context
	store *Store

	mu sync.Mutex

	focus     M
	focusStop chan struct{}

	recentDone []M

	syncStatus     string
	syncLastError  string
	syncLastSyncAt float64
	syncRunning    bool

	didaSyncing     bool
	didaLastSyncAt  float64
	didaLastError   string
	didaNeedsAuth   bool
	didaAuthPending bool
	didaAuthCancel  chan struct{}
	didaAuthState   string

	teamStatus        string
	teamLastError     string
	teamLastSyncAt    float64
	teamLastAttemptAt float64
	teamRunning       bool
	teamBaselineDone  bool

	dragStartX, dragStartY     int
	dragHwnd                   uintptr
	cursorStartX, cursorStartY int
	resizeStartW, resizeStartH int
	hidden                     bool
	quitting                   bool
	inSettings                 bool

	/** 托盘窗口线程注册全局快捷键的结果，供设置页显示 */
	hotkeyRegistered bool
	/** 已提醒过的到期任务 key：taskId@dueAt */
	reminded map[string]bool
	tray     *trayManager
	notifyFn func(title, body string)

	mcpMu sync.Mutex
	mcp   *mcpServer
}

var b *Backend

func newBackend() *Backend {
	dataDir := os.Getenv("FLOATDO_DATA_DIR")
	if dataDir == "" {
		base, err := os.UserConfigDir()
		if err != nil || base == "" {
			home, _ := os.UserHomeDir()
			base = filepath.Join(home, "AppData", "Roaming")
		}
		dataDir = filepath.Join(base, "FloLight")
		// 从旧品牌「浮签 FloatDo」迁移数据（只复制一次，跳过 WebView2 缓存）
		oldDir := filepath.Join(base, "FloatDo")
		if _, statErr := os.Stat(dataDir); os.IsNotExist(statErr) {
			if _, oldErr := os.Stat(oldDir); oldErr == nil {
				copyDirFiltered(oldDir, dataDir, map[string]bool{"webview2": true, "session": true, "Cache": true})
			}
		}
	}
	store := NewStore(dataDir)
	bk := &Backend{
		store:      store,
		focus:      M{"active": false, "endsAt": 0.0, "startedAt": 0.0, "durationMin": 0.0},
		syncStatus: "idle", teamStatus: "idle",
	}
	b = bk
	return bk
}

// alwaysOnTopEnabled 读取配置里的始终置顶开关，缺省为 true。
func (s *Store) alwaysOnTopEnabled() bool {
	if v, ok := s.cfgGet("alwaysOnTop").(bool); ok {
		return v
	}
	return true
}

func (a *Backend) startup(ctx context.Context) {
	a.ctx = ctx
	applyTransparentWindowFrame()
	// WebView2 首次加载 / 系统主题回调完成后 DWM 属性再补一次，确保胶囊外不出现方框描边
	go func() {
		time.Sleep(600 * time.Millisecond)
		applyTransparentWindowFrame()
	}()
	a.restoreWindow()
	a.startTray()
	a.startMCPIfEnabled()
	// 启动时按配置校正开机自启项（程序被移动过也能指向最新路径）
	if truthy(a.store.cfgGet("autoLaunch")) {
		_ = setAutoLaunch(true)
	} else if autoLaunchRegistered() {
		_ = setAutoLaunch(false)
	}
	if a.store.secretsDecryptFailed {
		a.toast("secrets.json 无法在本机解密，原文件已保留，请重新填写密钥", "error", 6000)
	}
	go a.backgroundLoop()
	go a.reminderLoop()
	go a.windowStateWatchLoop()
}

func (a *Backend) isInSettings() bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.inSettings
}

func (a *Backend) setInSettings(v bool) {
	a.mu.Lock()
	a.inSettings = v
	a.mu.Unlock()
}

// onDomReady 每次页面（浮窗或设置页）DOM 就绪后调用：补透明属性并同步 Wails 前端边缘缩放开关。
func (a *Backend) onDomReady(ctx context.Context) {
	applyTransparentWindowFrame()
	if a.isInSettings() {
		syncResizeJS(ctx, true)
	} else {
		syncResizeJS(ctx, !truthy(a.store.cfgGet("widget.collapsed")))
	}
	// Wails navigationCompleted 在调用 OnDomReady 后还会把 enableResize 设回 true，延迟再按实际状态复校一次
	go func() {
		time.Sleep(250 * time.Millisecond)
		applyTransparentWindowFrame()
		if a.isInSettings() {
			syncResizeJS(ctx, true)
		} else {
			syncResizeJS(ctx, !truthy(a.store.cfgGet("widget.collapsed")))
		}
	}()
	qaOnDomReady(a, ctx)
}

// readWindowSnapshot 在 store 锁内读取展开窗口几何配置。
func (a *Backend) readWindowSnapshot() (x, y, w, h int, hasXY bool) {
	a.store.mu.Lock()
	defer a.store.mu.Unlock()
	win, _ := a.store.cfg["window"].(M)
	if win == nil {
		return 0, 0, widgetDefaultW, widgetDefaultH, false
	}
	w, h = int(numf(win["width"])), int(numf(win["height"]))
	if w == 0 {
		w = widgetDefaultW
	}
	if h == 0 {
		h = widgetDefaultH
	}
	if win["x"] != nil && win["y"] != nil {
		x, y = int(numf(win["x"])), int(numf(win["y"]))
		hasXY = true
	}
	return
}

func (a *Backend) saveWindowBounds(xPx, yPx, wDIP, hDIP int) {
	a.store.mu.Lock()
	defer a.store.mu.Unlock()
	win, _ := a.store.cfg["window"].(M)
	if win == nil {
		win = M{}
		a.store.cfg["window"] = win
	}
	win["x"], win["y"] = float64(xPx), float64(yPx)
	win["width"], win["height"] = float64(wDIP), float64(hDIP)
	delete(win, "settingsOpen")
	a.store.saveConfigLocked()
}

// windowStateWatchLoop 持久化原生 HTCAPTION 拖动、原生边框缩放或手柄缩放后的窗口位置与尺寸。
// 收起胶囊与设置页居中不会写入展开窗口几何，避免关掉设置页后浮窗跳到屏幕中央或位置错乱。
func (a *Backend) windowStateWatchLoop() {
	var tr geomTracker
	ticker := time.NewTicker(400 * time.Millisecond)
	defer ticker.Stop()
	for range ticker.C {
		if a.isQuitting() {
			return
		}
		if a.ctx == nil {
			continue
		}
		hwnd := findMainWindowHWND()
		if hwnd == 0 {
			continue
		}
		vis, _, _ := procIsWindowVisibleFrame.Call(hwnd)
		curX, curY := windowRectPos(hwnd)
		curW, curH := windowSizeDIP(hwnd)
		collapsed := truthy(a.store.cfgGet("widget.collapsed"))
		inSettings := a.isInSettings()
		a.store.mu.Lock()
		win, _ := a.store.cfg["window"].(M)
		cfgX, cfgY, cfgW, cfgH := 0, 0, widgetDefaultW, widgetDefaultH
		if win != nil {
			cfgX, cfgY = int(numf(win["x"])), int(numf(win["y"]))
			if win["width"] != nil {
				cfgW = int(numf(win["width"]))
			}
			if win["height"] != nil {
				cfgH = int(numf(win["height"]))
			}
			if truthy(win["settingsOpen"]) {
				inSettings = true
			}
		}
		savePos, saveSize := tr.observe(curX, curY, curW, curH, cfgX, cfgY, cfgW, cfgH, collapsed, inSettings, vis != 0)
		if (savePos || saveSize) && !collapsed && !inSettings {
			if win == nil {
				win = M{}
				a.store.cfg["window"] = win
			}
			if savePos {
				win["x"], win["y"] = float64(curX), float64(curY)
			}
			if saveSize && curW >= widgetMinW-10 && curH >= widgetMinH-10 {
				win["width"], win["height"] = float64(curW), float64(curH)
			}
			a.store.saveConfigLocked()
		}
		a.store.mu.Unlock()
	}
}

func (a *Backend) restoreWindow() {
	runtime.WindowSetAlwaysOnTop(a.ctx, a.store.alwaysOnTopEnabled())
	hwnd := findMainWindowHWND()
	if hwnd == 0 {
		return
	}
	if truthy(a.store.cfgGet("widget.collapsed")) {
		a.applyPillWindow(hwnd, false)
	} else {
		a.applyExpandedWindow(hwnd, false)
	}
}

func (a *Backend) onBeforeClose(ctx context.Context) bool {
	if a.isQuitting() {
		a.store.flush()
		return false
	}
	// 点关闭按钮只是隐藏到托盘，程序继续在后台同步 / 提醒；退出请用托盘菜单「退出浮光」或设置里的退出。
	go func() {
		time.Sleep(20 * time.Millisecond)
		a.hideToTray()
	}()
	return true
}

func (a *Backend) onShutdown(ctx context.Context) {
	a.stopMCP()
	if a.tray != nil {
		a.tray.removeIcon()
	}
	a.store.flush()
}

func (a *Backend) isQuitting() bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.quitting
}

func (a *Backend) showWindow() {
	if a.ctx == nil {
		return
	}
	runtime.WindowShow(a.ctx)
	runtime.WindowUnminimise(a.ctx)
	runtime.WindowSetAlwaysOnTop(a.ctx, a.store.alwaysOnTopEnabled())
	a.mu.Lock()
	a.hidden = false
	a.mu.Unlock()
}

func (a *Backend) hideToTray() {
	if a.ctx == nil {
		return
	}
	runtime.WindowHide(a.ctx)
	a.mu.Lock()
	a.hidden = true
	a.mu.Unlock()
}

func (a *Backend) toggleWindow() {
	a.mu.Lock()
	h := a.hidden
	a.mu.Unlock()
	if h {
		a.showWindow()
	} else {
		a.hideToTray()
	}
}

func (a *Backend) openSettingsFromUI(tab string) {
	if a.ctx == nil {
		return
	}
	if tab == "" {
		tab = "general"
	}
	runtime.WindowExecJS(a.ctx, "window.floatdo && window.floatdo.openSettings('"+tab+"')")
}

func (a *Backend) notify(title, body string) {
	if a.notifyFn != nil {
		a.notifyFn(title, body)
		return
	}
	go systemNotify(title, body)
}

func (a *Backend) quitApp() {
	a.mu.Lock()
	a.quitting = true
	a.mu.Unlock()
	a.stopMCP()
	if a.tray != nil {
		a.tray.removeIcon()
	}
	a.store.flush()
	if a.ctx != nil {
		runtime.Quit(a.ctx)
	}
}

// ---------- helpers ----------

func errJSON(msg string) string {
	b, _ := json.Marshal(M{"ok": false, "error": msg})
	return string(b)
}

func okJSON(pairs ...any) string {
	m := M{"ok": true}
	for i := 0; i+1 < len(pairs); i += 2 {
		m[fmt.Sprint(pairs[i])] = pairs[i+1]
	}
	b, _ := json.Marshal(m)
	return string(b)
}

func (a *Backend) emit(event string, payload any) {
	if a.ctx == nil {
		return
	}
	if s, ok := payload.(string); ok {
		runtime.EventsEmit(a.ctx, event, s)
		return
	}
	bb, err := json.Marshal(payload)
	if err != nil {
		return
	}
	runtime.EventsEmit(a.ctx, event, string(bb))
}

func (a *Backend) broadcast() {
	a.emit("state", a.store.buildState())
}

func (a *Backend) toast(msg, typ string, dur int) {
	if typ == "" {
		typ = "info"
	}
	if dur == 0 {
		dur = 2800
	}
	a.emit("toast", M{"message": msg, "type": typ, "duration": dur})
}

func argM(args []json.RawMessage, i int) M {
	if i >= len(args) {
		return M{}
	}
	var m M
	if json.Unmarshal(args[i], &m) != nil {
		return M{}
	}
	if m == nil {
		m = M{}
	}
	return m
}

func argStr(args []json.RawMessage, i int) string {
	if i >= len(args) {
		return ""
	}
	var s string
	if json.Unmarshal(args[i], &s) == nil {
		return s
	}
	return strings.Trim(string(args[i]), `"`)
}

func argBool(args []json.RawMessage, i int) bool {
	if i >= len(args) {
		return false
	}
	var v bool
	if json.Unmarshal(args[i], &v) == nil {
		return v
	}
	return false
}

func argAny(args []json.RawMessage, i int) any {
	if i >= len(args) {
		return nil
	}
	var v any
	_ = json.Unmarshal(args[i], &v)
	return v
}

// Call is the single IPC entry point used by src/renderer/shared/bridge.js.
func (a *Backend) Call(channel string, argsJSON string) (out string) {
	defer func() {
		if r := recover(); r != nil {
			out = errJSON(fmt.Sprintf("内部错误：%v", r))
		}
	}()
	var args []json.RawMessage
	if strings.TrimSpace(argsJSON) != "" {
		_ = json.Unmarshal([]byte(argsJSON), &args)
	}
	res, err := a.dispatch(channel, args)
	if err != nil {
		return errJSON(err.Error())
	}
	if res == "" {
		return okJSON()
	}
	return res
}

func (a *Backend) requireModule(id string) error {
	if !a.store.moduleOn(id) {
		name := id
		for _, m := range modules {
			if m.ID == id {
				name = m.Name
			}
		}
		return &appErr{"「" + name + "」模块未启用：请到「设置 → 模块」里打开"}
	}
	return nil
}

func (a *Backend) dispatch(channel string, args []json.RawMessage) (string, error) {
	if qaDispatchHook != nil {
		if out, handled := qaDispatchHook(a, channel, args); handled {
			return out, nil
		}
	}
	switch channel {
	case "state:get":
		return okJSON("state", a.store.buildState()), nil

	// ---- tasks ----
	case "task:add":
		return a.handleTaskAdd(argM(args, 0))
	case "task:update":
		return a.handleTaskUpdate(argStr(args, 0), argM(args, 1))
	case "task:toggle":
		return a.handleTaskToggle(argStr(args, 0), argBool(args, 1))
	case "task:delete":
		return a.handleTaskDelete(argStr(args, 0))

	// ---- notes ----
	case "note:add":
		n, err := a.store.addNote(argM(args, 0))
		if err != nil {
			return "", &appErr{err.Error()}
		}
		a.broadcast()
		a.scheduleAutoSync()
		return okJSON("id", n["id"]), nil
	case "note:update":
		if _, err := a.store.updateNote(argStr(args, 0), argM(args, 1)); err != nil {
			return "", &appErr{err.Error()}
		}
		a.broadcast()
		a.scheduleAutoSync()
		return okJSON(), nil
	case "note:delete":
		if err := a.store.deleteNote(argStr(args, 0)); err != nil {
			return "", &appErr{err.Error()}
		}
		a.broadcast()
		a.scheduleAutoSync()
		return okJSON(), nil

	// ---- projects ----
	case "project:add":
		if err := a.requireModule("projects"); err != nil {
			return "", err
		}
		p, err := a.store.addProject(argM(args, 0))
		if err != nil {
			return "", &appErr{err.Error()}
		}
		a.broadcast()
		a.scheduleAutoSync()
		return okJSON("id", p["id"], "toast", "已创建项目「"+str(p["name"])+"」"), nil
	case "project:update":
		if err := a.requireModule("projects"); err != nil {
			return "", err
		}
		if err := a.store.updateProject(argStr(args, 0), argM(args, 1)); err != nil {
			return "", &appErr{err.Error()}
		}
		a.broadcast()
		a.scheduleAutoSync()
		return okJSON(), nil
	case "project:delete":
		if err := a.requireModule("projects"); err != nil {
			return "", err
		}
		moved, err := a.store.deleteProject(argStr(args, 0))
		if err != nil {
			return "", &appErr{err.Error()}
		}
		a.broadcast()
		a.scheduleAutoSync()
		msg := "已删除项目"
		if moved > 0 {
			msg = fmt.Sprintf("已删除项目，%d 项任务回到「未归属」", moved)
		}
		return okJSON("toast", msg), nil

	// ---- config / secrets ----
	case "config:set":
		return a.handleConfigSet(argStr(args, 0), argAny(args, 1))
	case "secret:set":
		key := argStr(args, 0)
		if !containsStr(secretKeys, key) {
			return "", &appErr{"不允许修改的凭据项"}
		}
		if err := a.store.setSecret(key, argStr(args, 1)); err != nil {
			return "", &appErr{err.Error()}
		}
		if key == "mcp.token" {
			// 通过凭据接口更新 MCP Token 时，重启本地服务让新 Token 立即生效
			a.restartMCP()
		}
		a.broadcast()
		return okJSON(), nil

	// ---- widget window ----
	case "widget:collapse":
		return a.handleCollapse(argBool(args, 0))
	case "widget:hide":
		a.hideToTray()
		return okJSON(), nil
	case "widget:setTab":
		tab := argStr(args, 0)
		if tab != "all" && tab != "today" && tab != "important" {
			return "", &appErr{"无效的筛选页签"}
		}
		_ = a.store.setConfigPath("widget.tab", tab)
		a.broadcast()
		return okJSON(), nil
	case "widget:dragStart":
		return a.handleDragStart(), nil
	case "widget:dragTo":
		return a.handleDragTo(numf(argAny(args, 0)), numf(argAny(args, 1))), nil
	case "widget:dragEnd":
		return a.handleDragEnd(), nil
	case "widget:resizeStart":
		return a.handleResizeStart(), nil
	case "widget:resizeTo":
		return a.handleResizeTo(numf(argAny(args, 0)), numf(argAny(args, 1))), nil
	case "widget:resizeEnd":
		return a.handleResizeEnd(), nil
	case "widget:resizeNative":
		startNativeWindowResize(findMainWindowHWND(), htBottomRight)
		return okJSON(), nil

	case "settings:open":
		return a.handleSettingsOpen(argStr(args, 0)), nil
	case "settings:close":
		return a.handleSettingsClose(), nil

	// ---- data ----
	case "data:export":
		return a.handleExport()
	case "data:import":
		return a.handleImport()
	case "data:clearCompleted":
		n := a.store.clearCompleted()
		if n > 0 {
			a.broadcast()
			a.scheduleAutoSync()
		}
		return okJSON("toast", fmt.Sprintf("已清理 %d 项已完成任务", n)), nil
	case "clipboard:write":
		runtime.ClipboardSetText(a.ctx, argStr(args, 0))
		return okJSON(), nil
	case "dialog:chooseFolder":
		dir, err := runtime.OpenDirectoryDialog(a.ctx, runtime.OpenDialogOptions{Title: "选择同步文件夹", DefaultDirectory: argStr(args, 0)})
		if err != nil || dir == "" {
			return okJSON("canceled", true), nil
		}
		return okJSON("path", dir), nil
	case "app:openDataDir":
		_ = exec.Command("explorer", a.store.dir).Start()
		return okJSON(), nil
	case "app:quit":
		go func() {
			time.Sleep(120 * time.Millisecond)
			a.quitApp()
		}()
		return okJSON(), nil
	case "search:query":
		return okJSON("results", a.store.search(str(argAny(args, 0)))), nil
	case "mcp:status":
		return okJSON("mcp", a.mcpInfo()), nil
	case "mcp:rotateToken":
		return a.handleMcpRotateToken()

	// ---- focus / habits ----
	case "focus:start":
		if err := a.requireModule("focus"); err != nil {
			return "", err
		}
		return a.handleFocusStart(argM(args, 0))
	case "focus:cancel":
		return a.handleFocusCancel()
	case "habit:add":
		if err := a.requireModule("habits"); err != nil {
			return "", err
		}
		hb, err := a.store.addHabit(str(argM(args, 0)["name"]))
		if err != nil {
			return "", &appErr{err.Error()}
		}
		a.broadcast()
		return okJSON("id", hb["id"]), nil
	case "habit:toggle":
		if err := a.requireModule("habits"); err != nil {
			return "", err
		}
		hb, err := a.store.toggleHabit(argStr(args, 0), argStr(args, 1))
		if err != nil {
			return "", &appErr{err.Error()}
		}
		a.broadcast()
		return okJSON("records", hb["records"]), nil
	case "habit:delete":
		if err := a.requireModule("habits"); err != nil {
			return "", err
		}
		if err := a.store.deleteHabit(argStr(args, 0)); err != nil {
			return "", &appErr{err.Error()}
		}
		a.broadcast()
		return okJSON(), nil

	// ---- filter preview ----
	case "filter:preview":
		rules := normalizeFilter(argM(args, 0))
		items := []M{}
		visible, hidden := 0, 0
		for _, t := range toMList(a.store.dida["tasks"]) {
			ok, reason, code := evaluateTask(t, rules)
			var r any
			var c any
			if ok {
				visible++
			} else {
				hidden++
				r, c = reason, code
			}
			items = append(items, M{"id": t["id"], "title": t["title"], "listId": t["listId"], "listName": t["listName"], "listColor": t["listColor"], "visible": ok, "reason": r, "code": c})
		}
		return okJSON("items", items, "visible", visible, "hidden", hidden), nil

	// ---- dida ----
	case "dida:saveCredentials":
		return a.handleDidaSaveCredentials(argM(args, 0))
	case "dida:authorize":
		return a.handleDidaAuthorize()
	case "dida:cancelAuth":
		a.cancelDidaAuth()
		a.broadcast()
		return okJSON(), nil
	case "dida:submitCallback":
		return a.handleDidaSubmitCallback(argStr(args, 0))
	case "dida:tokenLogin":
		return a.handleDidaTokenLogin(argAny(args, 0))
	case "dida:openWeb":
		u := "https://dida365.com/webapp/"
		if str(a.store.cfgGet("dida.region")) == "intl" {
			u = "https://ticktick.com/webapp/"
		}
		runtime.BrowserOpenURL(a.ctx, u)
		return okJSON("url", u), nil
	case "dida:syncNow":
		return a.handleDidaSyncNow()
	case "dida:disconnect":
		return a.handleDidaDisconnect()

	// ---- sync ----
	case "sync:save":
		return a.handleSyncSave(argStr(args, 0), argM(args, 1), argM(args, 2))
	case "sync:test":
		return a.handleSyncTest(argStr(args, 0))
	case "sync:now":
		return a.handleSyncNow()
	case "sync:gdriveAuthorize":
		return "", &appErr{"轻量版暂未内置 Google Drive 直连，请使用「本地文件夹 / 群晖 WebDAV / S3 兼容存储」"}
	case "sync:gdriveDisconnect":
		return okJSON(), nil

	// ---- team ----
	case "team:save":
		return a.handleTeamSave(argM(args, 0))
	case "team:test":
		return a.handleTeamTest()
	case "team:sync":
		return a.handleTeamSync()
	case "dispatch:add":
		return a.handleDispatchAdd(argM(args, 0))
	case "dispatch:update":
		return a.handleDispatchUpdate(argStr(args, 0), argM(args, 1))
	case "dispatch:complete":
		return a.handleDispatchComplete(argStr(args, 0), argBool(args, 1))
	case "dispatch:delete":
		return a.handleDispatchDelete(argStr(args, 0))

	// ---- ai ----
	case "ai:chat":
		return a.handleAiChat(argM(args, 0))
	case "ai:brief":
		return a.handleAiBrief(argStr(args, 0))
	case "ai:breakdown":
		return a.handleAiBreakdown(argM(args, 0))
	case "ai:polish":
		return a.handleAiPolish(argM(args, 0))
	case "ai:test":
		return a.handleAiTest()
	case "ai:listModels":
		return a.handleAiListModels(argM(args, 0))
	case "ai:detectMagpie":
		return a.handleAiDetectMagpie()
	case "ai:audioPick":
		return a.handleAiAudioPick()
	case "ai:transcribe":
		return a.handleAiTranscribe(argM(args, 0))
	case "ai:meeting":
		return a.handleAiMeeting(argM(args, 0))
	}
	return "", &appErr{"轻量版暂不支持该操作：" + channel}
}

// ---------- task handlers ----------

func (a *Backend) handleTaskAdd(payload M) (string, error) {
	task, err := a.store.addTask(payload)
	if err != nil {
		return "", &appErr{err.Error()}
	}
	a.broadcast()
	a.scheduleAutoSync()
	return okJSON("id", task["id"]), nil
}

func (a *Backend) handleTaskUpdate(id string, patch M) (string, error) {
	if strings.HasPrefix(id, "dida:") {
		return "", &appErr{"滴答清单的任务请在滴答清单里修改"}
	}
	if strings.HasPrefix(id, "team:") {
		return "", &appErr{"团队派发的任务不能在这里改，请让发布人修改"}
	}
	if err := a.store.updateTask(id, patch); err != nil {
		return "", &appErr{err.Error()}
	}
	a.broadcast()
	a.scheduleAutoSync()
	return okJSON(), nil
}

func (a *Backend) handleTaskDelete(id string) (string, error) {
	if strings.HasPrefix(id, "dida:") {
		return "", &appErr{"滴答清单的任务请在滴答清单里删除，浮光不会改动它"}
	}
	if strings.HasPrefix(id, "team:") {
		return "", &appErr{"团队派发的任务请让发布人在「设置 → 团队协作」里撤回"}
	}
	if err := a.store.deleteTask(id); err != nil {
		return "", &appErr{err.Error()}
	}
	a.broadcast()
	a.scheduleAutoSync()
	return okJSON(), nil
}

func (a *Backend) handleTaskToggle(id string, done bool) (string, error) {
	if strings.HasPrefix(id, "team:") {
		did := strings.TrimPrefix(id, "team:")
		status := "open"
		if done {
			status = "done"
		}
		if err := a.setDispatchStatus(did, status); err != nil {
			return "", &appErr{err.Error()}
		}
		var from string
		for _, d := range toMList(a.store.team["dispatches"]) {
			if str(d["id"]) == did {
				from = str(d["from"])
			}
		}
		a.broadcast()
		a.scheduleTeamSync()
		toast := ""
		if done {
			if from != "" {
				toast = "已完成，回执会同步给 " + from
			} else {
				toast = "已完成，回执稍后同步给同事"
			}
		}
		return okJSON("toast", toast), nil
	}
	if strings.HasPrefix(id, "dida:") {
		if !done {
			return okJSON(), nil
		}
		return a.completeDidaTask(id)
	}
	if err := a.store.setTaskDone(id, done); err != nil {
		return "", &appErr{err.Error()}
	}
	spawned := any(nil)
	toast := ""
	if done && a.store.moduleOn("repeat") {
		var t M
		for _, x := range a.store.tasks {
			if str(x["id"]) == id && !truthy(x["deleted"]) {
				t = x
				break
			}
		}
		if t != nil && str(t["repeat"]) != "" {
			if next := nextRepeatDue(str(t["due"]), str(t["repeat"]), todayStr()); next != "" {
				nt, err := a.store.addTask(M{
					"title": t["title"], "notes": t["notes"], "priority": t["priority"], "assignee": t["assignee"],
					"repeat": t["repeat"], "due": next, "projectId": t["projectId"], "tags": t["tags"], "checklist": t["checklist"],
				})
				if err == nil {
					spawned = M{"id": nt["id"], "due": next}
					toast = "已完成，已排好下一次（" + next + "）"
				}
			}
		}
	}
	a.broadcast()
	a.scheduleAutoSync()
	return okJSON("spawned", spawned, "toast", toast), nil
}

// addOneMonthClamped adds one calendar month, clamping to the last day of the target month (Jan 31 → Feb 28).
func addOneMonthClamped(t time.Time) time.Time {
	y, m, d := t.Date()
	first := time.Date(y, m+1, 1, 0, 0, 0, 0, time.Local)
	lastDay := first.AddDate(0, 1, -1).Day()
	if d > lastDay {
		d = lastDay
	}
	return time.Date(first.Year(), first.Month(), d, 0, 0, 0, 0, time.Local)
}

// nextRepeatDue mirrors src/main/util/dates.js
func nextRepeatDue(due, repeat, today string) string {
	if repeat == "" {
		return ""
	}
	base := due
	if !isDateStr(base) {
		base = today
	}
	parse := func(s string) time.Time {
		t, _ := time.ParseInLocation("2006-01-02", s, time.Local)
		return t
	}
	t := parse(base)
	var next time.Time
	switch repeat {
	case "daily":
		next = t.AddDate(0, 0, 1)
	case "weekdays":
		next = t.AddDate(0, 0, 1)
		for next.Weekday() == time.Saturday || next.Weekday() == time.Sunday {
			next = next.AddDate(0, 0, 1)
		}
	case "weekly":
		next = t.AddDate(0, 0, 7)
	case "monthly":
		next = addOneMonthClamped(t)
	default:
		return ""
	}
	if today != "" {
		todayT := parse(today)
		for !next.After(todayT) {
			switch repeat {
			case "daily":
				next = next.AddDate(0, 0, 1)
			case "weekdays":
				next = next.AddDate(0, 0, 1)
				for next.Weekday() == time.Saturday || next.Weekday() == time.Sunday {
					next = next.AddDate(0, 0, 1)
				}
			case "weekly":
				next = next.AddDate(0, 0, 7)
			case "monthly":
				next = addOneMonthClamped(next)
			}
		}
	}
	return dateStr(next)
}

// ---------- focus ----------

func (a *Backend) handleFocusStart(payload M) (string, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if truthy(a.focus["active"]) {
		return "", &appErr{"正在专注中，先结束当前这一段"}
	}
	mins := intOf(payload["minutes"])
	if mins != 15 && mins != 25 && mins != 45 && mins != 60 {
		mins = 25
	}
	now := nowMs()
	a.focus = M{"active": true, "startedAt": float64(now), "endsAt": float64(now + int64(mins)*60000), "durationMin": float64(mins)}
	stop := make(chan struct{})
	a.focusStop = stop
	go func() {
		timer := time.NewTimer(time.Duration(mins) * time.Minute)
		defer timer.Stop()
		select {
		case <-timer.C:
			a.focusComplete(mins)
		case <-stop:
		}
	}()
	a.broadcast()
	return okJSON("toast", fmt.Sprintf("开始专注 %d 分钟，加油", mins)), nil
}

func (a *Backend) focusComplete(mins int) {
	a.mu.Lock()
	if !truthy(a.focus["active"]) {
		a.mu.Unlock()
		return
	}
	a.focus = M{"active": false, "endsAt": 0.0, "startedAt": 0.0, "durationMin": 0.0}
	meta, _ := a.store.meta["focus"].(M)
	today := todayStr()
	count, minutes := 0, 0
	if meta != nil && str(meta["date"]) == today {
		count, minutes = intOf(meta["count"]), intOf(meta["minutes"])
	}
	count++
	minutes += mins
	a.store.mu.Lock()
	a.store.meta["focus"] = M{"date": today, "count": float64(count), "minutes": float64(minutes)}
	a.store.saveDataLocked()
	a.store.mu.Unlock()
	a.mu.Unlock()
	msg := fmt.Sprintf("专注完成：%d 分钟。今天已完成 %d 个专注", mins, count)
	a.toast(msg, "success", 4200)
	a.notify("专注完成", fmt.Sprintf("%d 分钟专注结束，今天已完成 %d 个专注", mins, count))
	a.broadcast()
}

func (a *Backend) handleFocusCancel() (string, error) {
	a.mu.Lock()
	active := truthy(a.focus["active"])
	if active {
		if a.focusStop != nil {
			close(a.focusStop)
			a.focusStop = nil
		}
		a.focus = M{"active": false, "endsAt": 0.0, "startedAt": 0.0, "durationMin": 0.0}
	}
	a.mu.Unlock()
	if active {
		a.broadcast()
		return okJSON("toast", "已结束这一段专注"), nil
	}
	return okJSON(), nil
}

// ---------- config ----------

func (a *Backend) handleConfigSet(path string, value any) (string, error) {
	prevRegion := str(a.store.cfgGet("dida.region"))
	prevClientID := str(a.store.cfgGet("dida.clientId"))
	if err := a.store.setConfigPath(path, value); err != nil {
		return "", &appErr{err.Error()}
	}
	if path == "dida.region" && str(a.store.cfgGet("dida.region")) != prevRegion {
		a.resetDidaConnection()
	}
	if path == "dida.clientId" && str(a.store.cfgGet("dida.clientId")) != prevClientID {
		a.resetDidaConnection()
	}
	if strings.HasPrefix(path, "modules.") {
		mid := strings.TrimPrefix(path, "modules.")
		if mid == "focus" && !a.store.moduleOn("focus") {
			a.handleFocusCancel()
		}
		if mid == "dida" && !a.store.moduleOn("dida") {
			a.cancelDidaAuth()
		}
	}
	if path == "alwaysOnTop" && a.ctx != nil {
		runtime.WindowSetAlwaysOnTop(a.ctx, a.store.alwaysOnTopEnabled())
	}
	if path == "autoLaunch" {
		if err := setAutoLaunch(truthy(a.store.cfgGet("autoLaunch"))); err != nil {
			a.toast("设置开机自启失败："+err.Error(), "error", 3200)
		}
	}
	if path == "shortcutEnabled" || path == "shortcut" {
		a.reloadHotkey()
	}
	if path == "mcp.port" {
		a.restartMCP()
	}
	if strings.HasPrefix(path, "modules.") {
		if strings.TrimPrefix(path, "modules.") == "mcp" {
			if a.store.moduleOn("mcp") {
				a.startMCP()
			} else {
				a.stopMCP()
			}
		}
	}
	if path == "reminders" && truthy(a.store.cfgGet("reminders")) {
		go a.tickReminders()
	}
	if path == "sync.provider" {
		a.mu.Lock()
		a.syncStatus, a.syncLastError, a.syncRunning = "idle", "", false
		a.mu.Unlock()
	}
	a.broadcast()
	return okJSON(), nil
}

// ---------- window: collapse / drag / resize / settings ----------

func (a *Backend) applyExpandedWindow(hwnd uintptr, fromPill bool) {
	if hwnd == 0 || a.ctx == nil {
		return
	}
	curX, curY := windowRectPos(hwnd)
	savedX, savedY, savedW, savedH, hasXY := a.readWindowSnapshot()
	work := monitorWorkRectPhysical(hwnd)
	savedOnMon := false
	if hasXY && pointOnAnyMonitor(savedX, savedY) {
		savedOnMon = true
		if !fromPill {
			work = monitorWorkRectAtPoint(savedX, savedY)
		}
	}
	in := geomPlanInput{
		Scale: windowScale(hwnd), CurXPx: curX, CurYPx: curY,
		SavedXPx: savedX, SavedYPx: savedY, HasSavedXY: hasXY, SavedOnMon: savedOnMon,
		SavedW: savedW, SavedH: savedH, Work: work,
	}
	// 先用 Wails 接口更新 WM_GETMINMAXINFO 的最小/最大尺寸字段（供原生边缘缩放使用），
	// 再用 Win32 SetWindowPos 落精确尺寸，绕开 Wails SetMinSize/SetMaxSize 内部未缩放的 MoveWindow 副作用。
	runtime.WindowSetMinSize(a.ctx, widgetMinW, widgetMinH)
	runtime.WindowSetMaxSize(a.ctx, widgetMaxW, widgetMaxH)
	xPx, yPx, wDIP, hDIP := planExpandedBounds(in, fromPill)
	setWindowBoundsDIP(hwnd, xPx, yPx, wDIP, hDIP)
	a.saveWindowBounds(xPx, yPx, wDIP, hDIP)
	runtime.WindowSetAlwaysOnTop(a.ctx, a.store.alwaysOnTopEnabled())
	syncResizeJS(a.ctx, true)
}

func (a *Backend) applyPillWindow(hwnd uintptr, useCurPos bool) {
	if hwnd == 0 || a.ctx == nil {
		return
	}
	curX, curY := windowRectPos(hwnd)
	savedX, savedY, _, _, hasXY := a.readWindowSnapshot()
	work := monitorWorkRectPhysical(hwnd)
	savedOnMon := false
	if hasXY && pointOnAnyMonitor(savedX, savedY) {
		savedOnMon = true
		if !useCurPos {
			work = monitorWorkRectAtPoint(savedX, savedY)
		}
	}
	in := geomPlanInput{
		Scale: windowScale(hwnd), CurXPx: curX, CurYPx: curY,
		SavedXPx: savedX, SavedYPx: savedY, HasSavedXY: hasXY, SavedOnMon: savedOnMon,
		Work: work,
	}
	xPx, yPx, wPx, hPx := planPillBounds(in, useCurPos)
	// Windows 在 SetWindowPos 时也会查询 WM_GETMINMAXINFO 并按 PtMinTrackSize 夹取尺寸：
	// 必须先把 Wails 的最小尺寸字段设为胶囊窗口尺寸（224×68 DIP，可见胶囊 204×48），SetWindowPos 才不会被夹回 300×380。
	// Wails SetMinSize 内部那次未缩放 MoveWindow 的临时尺寸会被下一行精确 SetWindowPos 覆盖。
	runtime.WindowSetMinSize(a.ctx, pillWidth, pillHeight)
	setWindowBoundsPx(hwnd, xPx, yPx, wPx, hPx)
	syncResizeJS(a.ctx, false)
}

func (a *Backend) handleCollapse(flag bool) (string, error) {
	if a.ctx == nil {
		return "", &appErr{"窗口尚未就绪"}
	}
	hwnd := findMainWindowHWND()
	if hwnd == 0 {
		return "", &appErr{"窗口尚未就绪"}
	}
	wasCollapsed := truthy(a.store.cfgGet("widget.collapsed"))

	if flag {
		// 记住展开态的位置和尺寸（仅在之前是展开态时更新；胶囊位置与设置页尺寸不污染展开配置）
		if !wasCollapsed {
			x, y := windowRectPos(hwnd)
			w, h := windowSizeDIP(hwnd)
			w, h = clampExpandedDIP(w, h)
			a.saveWindowBounds(x, y, w, h)
		}
		_ = a.store.setConfigPath("widget.collapsed", true)
		a.applyPillWindow(hwnd, true)
	} else {
		_ = a.store.setConfigPath("widget.collapsed", false)
		a.applyExpandedWindow(hwnd, true)
	}
	a.broadcast()
	return okJSON(), nil
}

var (
	user32           = syscall.NewLazyDLL("user32.dll")
	procGetCursorPos = user32.NewProc("GetCursorPos")
)

type point struct{ X, Y int32 }

func cursorPos() (int, int) {
	var p point
	procGetCursorPos.Call(uintptr(unsafe.Pointer(&p)))
	return int(p.X), int(p.Y)
}

func (a *Backend) myName() string { return a.store.myName() }

func (a *Backend) handleDragStart() string {
	hwnd := findMainWindowHWND()
	if hwnd == 0 {
		return okJSON()
	}
	a.dragHwnd = hwnd
	x, y := windowRectPos(hwnd)
	a.dragStartX, a.dragStartY = x, y
	a.cursorStartX, a.cursorStartY = cursorPos()
	return okJSON()
}

// handleDragTo 兼容手动 IPC 拖动：delta 一律按物理鼠标位移（GetCursorPos）计算，再用 Win32 SetWindowPos
// 直接落物理坐标，不受 CSS 像素 / DIP 比例（如 200% DPI）影响，也不会把窗口改成非置顶。
func (a *Backend) handleDragTo(dx, dy float64) string {
	hwnd := a.dragHwnd
	if hwnd == 0 {
		hwnd = findMainWindowHWND()
	}
	if hwnd == 0 {
		return okJSON()
	}
	cx, cy := cursorPos()
	nx, ny := dragTargetPhysical(a.dragStartX, a.dragStartY, a.cursorStartX, a.cursorStartY, cx, cy)
	_ = dx
	_ = dy
	moveWindowPhysical(hwnd, nx, ny)
	return okJSON()
}

// dragTargetPhysical 根据「物理鼠标位移」计算窗口新位置（与前端传入的 CSS 像素 dx/dy 无关）。
func dragTargetPhysical(startWinX, startWinY, startCurX, startCurY, nowCurX, nowCurY int) (int, int) {
	return startWinX + (nowCurX - startCurX), startWinY + (nowCurY - startCurY)
}

func (a *Backend) handleDragEnd() string {
	hwnd := a.dragHwnd
	if hwnd == 0 {
		hwnd = findMainWindowHWND()
	}
	a.dragHwnd = 0
	if hwnd == 0 {
		return okJSON()
	}
	x, y := windowRectPos(hwnd)
	a.store.mu.Lock()
	if win, ok := a.store.cfg["window"].(M); ok {
		win["x"] = float64(x)
		win["y"] = float64(y)
		a.store.saveConfigLocked()
	}
	a.store.mu.Unlock()
	return okJSON()
}

func (a *Backend) handleResizeStart() string {
	w, h := runtime.WindowGetSize(a.ctx)
	a.resizeStartW, a.resizeStartH = w, h
	return okJSON()
}

func (a *Backend) handleResizeTo(dw, dh float64) string {
	w := a.resizeStartW + int(dw)
	h := a.resizeStartH + int(dh)
	if w < 300 {
		w = 300
	}
	if w > 640 {
		w = 640
	}
	if h < 380 {
		h = 380
	}
	if h > 900 {
		h = 900
	}
	runtime.WindowSetSize(a.ctx, w, h)
	return okJSON()
}

func (a *Backend) handleResizeEnd() string {
	w, h := runtime.WindowGetSize(a.ctx)
	a.store.mu.Lock()
	if win, ok := a.store.cfg["window"].(M); ok {
		win["width"] = float64(w)
		win["height"] = float64(h)
		a.store.saveConfigLocked()
	}
	a.store.mu.Unlock()
	return okJSON()
}

func (a *Backend) handleSettingsOpen(tab string) string {
	hwnd := findMainWindowHWND()
	alreadyInSettings := a.isInSettings()
	collapsed := truthy(a.store.cfgGet("widget.collapsed"))
	// 只有从展开浮窗首次进入设置页才保存浮窗位置尺寸；收起态或重复切换页签不覆盖。
	if !alreadyInSettings && !collapsed && hwnd != 0 {
		x, y := windowRectPos(hwnd)
		w, h := windowSizeDIP(hwnd)
		w, h = clampExpandedDIP(w, h)
		a.saveWindowBounds(x, y, w, h)
	}
	a.store.mu.Lock()
	win, _ := a.store.cfg["window"].(M)
	if win == nil {
		win = M{}
		a.store.cfg["window"] = win
	}
	win["settingsOpen"] = true
	a.store.saveConfigLocked()
	a.store.mu.Unlock()
	a.setInSettings(true)

	work := monitorWorkRectPhysical(hwnd)
	sc := windowScale(hwnd)
	xPx, yPx, wPx, hPx, minWDIP, minHDIP := planSettingsBounds(sc, work)
	// 先更新原生最小/最大尺寸字段，再用物理像素 SetWindowPos 设置精确尺寸并居中。
	runtime.WindowSetMaxSize(a.ctx, 2400, 1600)
	runtime.WindowSetMinSize(a.ctx, minWDIP, minHDIP)
	setWindowBoundsPx(hwnd, xPx, yPx, wPx, hPx)
	runtime.WindowSetAlwaysOnTop(a.ctx, a.store.alwaysOnTopEnabled())
	syncResizeJS(a.ctx, true)
	return okJSON()
}

func (a *Backend) handleSettingsClose() string {
	// 先保持 inSettings=true 恢复窗口几何，防止监听器在恢复完成前把设置页尺寸写进展开配置。
	a.restoreWindow()
	a.setInSettings(false)
	a.store.mu.Lock()
	win, _ := a.store.cfg["window"].(M)
	if win != nil {
		delete(win, "settingsOpen")
		a.store.saveConfigLocked()
	}
	a.store.mu.Unlock()
	a.broadcast()
	return okJSON()
}

func screenSize() (int, int) {
	procGetSystemMetrics := user32.NewProc("GetSystemMetrics")
	sw, _, _ := procGetSystemMetrics.Call(0)
	sh, _, _ := procGetSystemMetrics.Call(1)
	return int(sw), int(sh)
}

// ---------- data export / import ----------

func (a *Backend) handleExport() (string, error) {
	path, err := runtime.SaveFileDialog(a.ctx, runtime.SaveDialogOptions{
		Title:           "导出浮光备份",
		DefaultFilename: "floatdo-backup-" + todayStr() + ".json",
		Filters:         []runtime.FileFilter{{DisplayName: "JSON", Pattern: "*.json"}},
	})
	if err != nil || path == "" {
		return okJSON("canceled", true), nil
	}
	a.store.mu.Lock()
	payload := M{
		"app": "floatdo", "kind": "backup", "version": 1, "exportedAt": time.Now().Format(time.RFC3339),
		"tasks": a.store.tasks, "notes": a.store.notes, "projects": a.store.projects, "habits": a.store.habits,
		"team": a.store.team, "dida": a.store.dida, "config": a.store.cfg,
	}
	raw, _ := json.MarshalIndent(payload, "", "  ")
	a.store.mu.Unlock()
	if err := os.WriteFile(path, raw, 0o600); err != nil {
		return "", &appErr{"写入备份文件失败：" + err.Error()}
	}
	return okJSON("toast", "备份已导出（不包含任何密钥与授权令牌）"), nil
}

func (a *Backend) handleImport() (string, error) {
	path, err := runtime.OpenFileDialog(a.ctx, runtime.OpenDialogOptions{
		Title:   "导入浮光备份",
		Filters: []runtime.FileFilter{{DisplayName: "JSON", Pattern: "*.json"}},
	})
	if err != nil || path == "" {
		return okJSON("canceled", true), nil
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return "", &appErr{"读取备份文件失败：" + err.Error()}
	}
	var data M
	if json.Unmarshal(raw, &data) != nil {
		return "", &appErr{"这个文件不是有效的 JSON 备份"}
	}
	if _, ok := data["tasks"].([]any); !ok {
		return "", &appErr{"备份文件格式不正确：缺少 tasks 列表"}
	}
	a.store.mu.Lock()
	mt, _, _ := mergeTasks(a.store.tasks, toMList(data["tasks"]))
	a.store.tasks = mt
	mn, _, _ := mergeNotes(a.store.notes, toMList(data["notes"]))
	a.store.notes = mn
	mp, _, _ := mergeProjects(a.store.projects, toMList(data["projects"]))
	a.store.projects = mp
	if team, ok := data["team"].(M); ok {
		if incoming := toMList(team["dispatches"]); len(incoming) > 0 {
			live := M{"dispatches": []any{}}
			for _, d := range a.store.team["dispatches"].([]any) {
				live["dispatches"] = append(live["dispatches"].([]any), d)
			}
			md, _, _ := mergeByKey(toMList(live["dispatches"]), incoming, normDispatch, []string{"deleted", "title", "notes", "assignee", "status", "due", "priority"})
			arr := make([]any, len(md))
			for i, d := range md {
				arr[i] = d
			}
			a.store.team["dispatches"] = arr
		}
	}
	a.store.meta["localUpdatedAt"] = float64(nowMs())
	a.store.saveDataLocked()
	nTasks := 0
	for _, t := range a.store.tasks {
		if !truthy(t["deleted"]) {
			nTasks++
		}
	}
	nNotes := 0
	for _, n := range a.store.notes {
		if !truthy(n["deleted"]) {
			nNotes++
		}
	}
	a.store.mu.Unlock()
	a.broadcast()
	a.scheduleAutoSync()
	msg := fmt.Sprintf("已导入并合并本地待办 %d 项", nTasks)
	if nNotes > 0 {
		msg += fmt.Sprintf("、笔记 %d 篇", nNotes)
	}
	return okJSON("toast", msg), nil
}

// ---------- background loop ----------

func (a *Backend) reminderLoop() {
	ticker := time.NewTicker(20 * time.Second)
	defer ticker.Stop()
	for range ticker.C {
		if a.ctx == nil {
			continue
		}
		a.tickReminders()
	}
}

func (a *Backend) backgroundLoop() {
	ticker := time.NewTicker(60 * time.Second)
	defer ticker.Stop()
	for range ticker.C {
		if a.ctx == nil {
			continue
		}
		if a.store.moduleOn("sync") && str(a.store.cfgGet("sync.provider")) != "off" {
			interval := intOf(a.store.cfgGet("sync.intervalMin"))
			if interval <= 0 {
				interval = 5
			}
			if nowMs()-int64(a.getSyncLastAttempt()) >= int64(interval)*60000 {
				go a.handleSyncNow()
			}
		}
		if a.store.moduleOn("dida") && a.store.didaConnected() {
			interval := intOf(a.store.cfgGet("dida.autoRefreshMin"))
			if interval <= 0 {
				interval = 10
			}
			if nowMs()-int64(a.didaLastSyncAt) >= int64(interval)*60000 {
				go a.handleDidaSyncNow()
			}
		}
		if a.store.moduleOn("team") && truthy(a.store.cfgGet("team.enabled")) && a.myName() != "" {
			a.mu.Lock()
			due := shouldTeamSync(nowMs(), int64(a.teamLastAttemptAt), intOf(a.store.cfgGet("team.intervalMin")))
			a.mu.Unlock()
			if due {
				go a.handleTeamSync()
			}
		}
	}
}

func (a *Backend) getSyncLastAttempt() float64 {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.syncLastSyncAt
}

// scheduleAutoSync debounces auto sync after local edits.
func (a *Backend) scheduleAutoSync() {
	if !a.store.moduleOn("sync") || str(a.store.cfgGet("sync.provider")) == "off" {
		return
	}
	go func() {
		time.Sleep(1500 * time.Millisecond)
		_, _ = a.handleSyncNow()
	}()
}

func (a *Backend) scheduleTeamSync() {
	if !a.store.moduleOn("team") || !truthy(a.store.cfgGet("team.enabled")) || a.myName() == "" {
		return
	}
	go func() {
		time.Sleep(1200 * time.Millisecond)
		_, _ = a.handleTeamSync()
	}()
}

func copyDirFiltered(src, dst string, skip map[string]bool) {
	entries, err := os.ReadDir(src)
	if err != nil {
		return
	}
	_ = os.MkdirAll(dst, 0o755)
	for _, e := range entries {
		if skip[e.Name()] {
			continue
		}
		sp, dp := filepath.Join(src, e.Name()), filepath.Join(dst, e.Name())
		if e.IsDir() {
			copyDirFiltered(sp, dp, skip)
		} else if data, rerr := os.ReadFile(sp); rerr == nil {
			_ = os.WriteFile(dp, data, 0o600)
		}
	}
}

func fileExists(p string) bool {
	_, err := os.Stat(p)
	return err == nil
}

var _ = fmt.Sprintf
var _ = httpClient
