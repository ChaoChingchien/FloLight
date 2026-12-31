//go:build liteqa

package main

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unsafe"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

// init 仅在 -tags liteqa 构建时生效；正式 `npm run lite` 不含此文件。
func init() {
	qaDispatchHook = func(a *Backend, channel string, args []json.RawMessage) (string, bool) {
		switch channel {
		case "qa:report":
			if len(args) < 1 {
				return errJSON("missing report"), true
			}
			var rep struct {
				Name string          `json:"name"`
				Data json.RawMessage `json:"data"`
			}
			if err := json.Unmarshal(args[0], &rep); err != nil || rep.Name == "" {
				return errJSON("bad report"), true
			}
			safe := strings.Map(func(r rune) rune {
				if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '-' || r == '_' {
					return r
				}
				return '_'
			}, rep.Name)
			outDir := os.Getenv("FLOATDO_QA_OUT")
			if outDir == "" {
				return errJSON("no out dir"), true
			}
			_ = os.MkdirAll(outDir, 0o755)
			if err := os.WriteFile(filepath.Join(outDir, safe+".json"), rep.Data, 0o600); err != nil {
				return errJSON(err.Error()), true
			}
			return okJSON(), true

		case "qa:wininfo":
			hwnd := findMainWindowHWND()
			x, y := windowRectPos(hwnd)
			wPx, hPx := windowSizePx(hwnd)
			wDIP, hDIP := windowSizeDIP(hwnd)
			work := monitorWorkRectPhysical(hwnd)
			sc := windowScale(hwnd)
			vis, _, _ := procIsWindowVisibleFrame.Call(hwnd)
			var border uint32
			var backdrop int32
			procDwmGetAttrQ := dwmapiDLL.NewProc("DwmGetWindowAttribute")
			procDwmGetAttrQ.Call(hwnd, 34, uintptr(unsafe.Pointer(&border)), 4)
			procDwmGetAttrQ.Call(hwnd, 38, uintptr(unsafe.Pointer(&backdrop)), 4)
			var cr [4]int32
			procGetClientRectQ := user32.NewProc("GetClientRect")
			procC2SQ := user32.NewProc("ClientToScreen")
			procGetClientRectQ.Call(hwnd, uintptr(unsafe.Pointer(&cr)))
			ptTL := point{X: 0, Y: 0}
			ptBR := point{X: cr[2], Y: cr[3]}
			procC2SQ.Call(hwnd, uintptr(unsafe.Pointer(&ptTL)))
			procC2SQ.Call(hwnd, uintptr(unsafe.Pointer(&ptBR)))
			a.store.mu.Lock()
			var winCopy M
			if wm, ok := a.store.cfg["window"].(M); ok {
				winCopy = cloneM(wm)
			}
			a.store.mu.Unlock()
			info := M{
				"ncLeft": float64(ptTL.X) - float64(x), "ncTop": float64(ptTL.Y) - float64(y),
				"ncRight": float64(x+wPx) - float64(ptBR.X), "ncBottom": float64(y+hPx) - float64(ptBR.Y),
				"x": x, "y": y, "wPx": wPx, "hPx": hPx, "wDIP": wDIP, "hDIP": hDIP, "scale": sc,
				"work":    M{"left": work.Left, "top": work.Top, "right": work.Right, "bottom": work.Bottom},
				"style":   readWindowStyle(hwnd),
				"visible": vis != 0, "hwnd": float64(hwnd), "borderColor": float64(border), "backdrop": float64(backdrop),
				"winCfg": winCopy, "collapsed": truthy(a.store.cfgGet("widget.collapsed")),
			}
			return okJSON("info", info), true

		case "qa:tempdir":
			dir, err := os.MkdirTemp("", "floatdo-qa-team-")
			if err != nil {
				return errJSON(err.Error()), true
			}
			return okJSON("dir", dir), true

		case "qa:readteam":
			var b struct {
				Dir string `json:"dir"`
			}
			if len(args) < 1 || json.Unmarshal(args[0], &b) != nil || b.Dir == "" {
				return errJSON("bad dir"), true
			}
			raw, err := os.ReadFile(filepath.Join(b.Dir, teamFileName))
			if err != nil {
				return okJSON("snapshot", M{"dispatches": []any{}}, "missing", true), true
			}
			var snap M
			if json.Unmarshal(raw, &snap) != nil {
				return errJSON("bad team json"), true
			}
			return okJSON("snapshot", snap), true

		case "qa:seedincoming":
			var b struct {
				Dir      string `json:"dir"`
				Title    string `json:"title"`
				Assignee string `json:"assignee"`
				From     string `json:"from"`
			}
			if len(args) < 1 || json.Unmarshal(args[0], &b) != nil || b.Dir == "" {
				return errJSON("bad seed"), true
			}
			full := filepath.Join(b.Dir, teamFileName)
			snap := M{"app": "floatdo-team", "version": 1.0, "schemaVersion": 2.0, "dispatches": []any{}}
			if raw, err := os.ReadFile(full); err == nil {
				_ = json.Unmarshal(raw, &snap)
			}
			now := float64(nowMs())
			item := M{
				"id": newID(), "title": b.Title, "notes": "同事远程派来", "assignee": b.Assignee, "from": b.From,
				"due": nil, "priority": 2.0, "status": "open", "createdAt": now, "updatedAt": now, "doneAt": nil, "deleted": false,
			}
			list, _ := snap["dispatches"].([]any)
			snap["dispatches"] = append(list, item)
			snap["updatedAt"] = now
			body, _ := json.Marshal(snap)
			_ = os.MkdirAll(b.Dir, 0o755)
			if err := os.WriteFile(full, body, 0o600); err != nil {
				return errJSON(err.Error()), true
			}
			return okJSON("id", item["id"]), true

		case "qa:setwin":
			hwnd := findMainWindowHWND()
			if hwnd == 0 || len(args) < 1 {
				return errJSON("no hwnd"), true
			}
			var b struct {
				XPx int `json:"xPx"`
				YPx int `json:"yPx"`
				WPx int `json:"wPx"`
				HPx int `json:"hPx"`
			}
			if err := json.Unmarshal(args[0], &b); err != nil {
				return errJSON(err.Error()), true
			}
			procSetWindowPosGeom.Call(hwnd, 0, uintptr(b.XPx), uintptr(b.YPx), uintptr(b.WPx), uintptr(b.HPx), swpNoZOrder|swpNoActivate)
			return okJSON(), true
		}
		return "", false
	}
}

func qaOnDomReady(a *Backend, ctx context.Context) {
	scriptPath := os.Getenv("FLOATDO_QA_SCRIPT")
	if scriptPath == "" {
		return
	}
	go func() {
		time.Sleep(1200 * time.Millisecond)
		b, err := os.ReadFile(scriptPath)
		if err != nil {
			return
		}
		runtime.WindowExecJS(ctx, "(function(){ if (window.__flolightQaStarted) return; window.__flolightQaStarted = true;\n"+string(b)+"\n})();")
	}()
}
