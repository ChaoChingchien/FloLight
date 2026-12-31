package main

import "math"

// 窗口坐标与尺寸约定（轻量版内部统一，不依赖 Wails SetPos/SetMinSize 的不一致行为）：
//   - cfg.window.width / height：展开态窗口尺寸，单位 DIP（CSS 像素）。
//   - cfg.window.x / y：展开态窗口左上角位置，单位物理屏幕像素（GetWindowRect 的 Left/Top）。
//   - cfg.window.x/y 与 width/height 只描述展开态，胶囊拖动和设置页居中不会覆盖它。

const (
	// 胶囊窗口含与展开卡片相同的 10px 透明外距，可见胶囊本体为 204×48 DIP，可见左上角与卡片重合
	pillWidth  = 224
	pillHeight = 68

	widgetMinW = 300
	widgetMinH = 380
	widgetMaxW = 640
	widgetMaxH = 900

	widgetDefaultW = 364
	widgetDefaultH = 560

	settingsDefaultW = 1060
	settingsDefaultH = 760
)

const windowClassName = "FloLightWidgetWindow"

type rectLTRB struct {
	Left, Top, Right, Bottom int
}

func (r rectLTRB) width() int  { return r.Right - r.Left }
func (r rectLTRB) height() int { return r.Bottom - r.Top }

func normScale(scale float64) float64 {
	if scale < 0.5 || scale > 4.0 || math.IsNaN(scale) {
		return 1.0
	}
	return scale
}

func dipToPx(v int, scale float64) int {
	return int(math.Round(float64(v) * normScale(scale)))
}

func pxToDIP(px int, scale float64) int {
	return int(math.Round(float64(px) / normScale(scale)))
}

func clampInt(v, lo, hi int) int {
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}

func clampExpandedDIP(w, h int) (int, int) {
	if w < widgetMinW || w > widgetMaxW || h < widgetMinH || h > widgetMaxH {
		// 超出合理范围（例如旧版本误把胶囊尺寸或未缩放像素写进配置）时回退默认尺寸或夹取
		if w < 240 || w > 1200 {
			w = widgetDefaultW
		}
		if h < 300 || h > 1600 {
			h = widgetDefaultH
		}
	}
	return clampInt(w, widgetMinW, widgetMaxW), clampInt(h, widgetMinH, widgetMaxH)
}

// clampOriginInRect 把左上角 (x,y) 限制在 work 内，保证宽高为 (w,h) 的窗口完整可见。
func clampOriginInRect(x, y, w, h int, work rectLTRB) (int, int) {
	maxX := work.Right - w
	if maxX < work.Left {
		maxX = work.Left
	}
	maxY := work.Bottom - h
	if maxY < work.Top {
		maxY = work.Top
	}
	return clampInt(x, work.Left, maxX), clampInt(y, work.Top, maxY)
}

func centerOriginInRect(w, h int, work rectLTRB) (int, int) {
	x := work.Left + (work.width()-w)/2
	y := work.Top + (work.height()-h)/2
	return clampOriginInRect(x, y, w, h, work)
}

type geomPlanInput struct {
	Scale      float64
	CurXPx     int
	CurYPx     int
	SavedXPx   int
	SavedYPx   int
	HasSavedXY bool
	SavedOnMon bool
	SavedW     int
	SavedH     int
	Work       rectLTRB
}

// planPillBounds 计算收起胶囊的物理像素位置与尺寸。useCurPos=true 时以当前胶囊/窗口左上角为锚点。
func planPillBounds(in geomPlanInput, useCurPos bool) (xPx, yPx, wPx, hPx int) {
	wPx, hPx = dipToPx(pillWidth, in.Scale), dipToPx(pillHeight, in.Scale)
	var anchorX, anchorY int
	if useCurPos {
		anchorX, anchorY = in.CurXPx, in.CurYPx
	} else if in.HasSavedXY && in.SavedOnMon {
		anchorX, anchorY = in.SavedXPx, in.SavedYPx
	} else {
		cx, cy := centerOriginInRect(wPx, hPx, in.Work)
		return cx, cy, wPx, hPx
	}
	xPx, yPx = clampOriginInRect(anchorX, anchorY, wPx, hPx, in.Work)
	return xPx, yPx, wPx, hPx
}

// planExpandedBounds 计算展开窗口的物理像素左上角与 DIP 尺寸。
// fromPill=true 时以当前胶囊位置为基准，否则使用保存的展开位置（不在任何显示器上则居中到当前工作区）。
func planExpandedBounds(in geomPlanInput, fromPill bool) (xPx, yPx, wDIP, hDIP int) {
	wDIP, hDIP = clampExpandedDIP(in.SavedW, in.SavedH)
	wPx, hPx := dipToPx(wDIP, in.Scale), dipToPx(hDIP, in.Scale)
	var ax, ay int
	if fromPill {
		ax, ay = in.CurXPx, in.CurYPx
	} else if in.HasSavedXY && in.SavedOnMon {
		ax, ay = in.SavedXPx, in.SavedYPx
	} else {
		cx, cy := centerOriginInRect(wPx, hPx, in.Work)
		return cx, cy, wDIP, hDIP
	}
	xPx, yPx = clampOriginInRect(ax, ay, wPx, hPx, in.Work)
	return xPx, yPx, wDIP, hDIP
}

// planSettingsBounds 计算单窗口设置页尺寸（物理像素 + 用于 WM_GETMINMAXINFO 的 DIP 最小尺寸）与居中位置。
func planSettingsBounds(scale float64, work rectLTRB) (xPx, yPx, wPx, hPx, minWDIP, minHDIP int) {
	maxWDIP := pxToDIP(work.width(), scale) - 48
	maxHDIP := pxToDIP(work.height(), scale) - 48
	wDIP := settingsDefaultW
	hDIP := settingsDefaultH
	if maxWDIP >= 720 && wDIP > maxWDIP {
		wDIP = maxWDIP
	}
	if maxHDIP >= 520 && hDIP > maxHDIP {
		hDIP = maxHDIP
	}
	minWDIP = minInt(860, wDIP)
	minHDIP = minInt(620, hDIP)
	wPx, hPx = dipToPx(wDIP, scale), dipToPx(hDIP, scale)
	if wPx > work.width()-16 {
		wPx = maxInt(work.width()-16, 200)
	}
	if hPx > work.height()-16 {
		hPx = maxInt(work.height()-16, 160)
	}
	xPx, yPx = centerOriginInRect(wPx, hPx, work)
	return
}

// packPointParam 将 Win32 POINT(int32 X, int32 Y) 按 Win64 x64 调用约定打包进一个寄存器值。
// MonitorFromPoint 的第一个参数是结构体按值传参，传指针地址会被系统当成坐标导致永远找不到显示器。
func packPointParam(x, y int) uintptr {
	return uintptr(uint32(int32(x))) | (uintptr(uint32(int32(y))) << 32)
}

func minInt(a, b int) int {
	if a < b {
		return a
	}
	return b
}

func maxInt(a, b int) int {
	if a > b {
		return a
	}
	return b
}

// geomTracker 只在展开态且非设置页时持久化窗口几何（原生 HTCAPTION 拖动、原生边框/手柄缩放不会回调前端事件）。
// 每次都和“当前刚读出的配置值”比较，避免内部缓存过期把程序刚设置的新位置又覆盖回去。
type geomTracker struct {
	lastX, lastY, lastW, lastH int
	stable                     int
	init                       bool
}

func (t *geomTracker) observe(curX, curY, curW, curH, cfgX, cfgY, cfgW, cfgH int, collapsed, inSettings, visible bool) (savePos, saveSize bool) {
	if !t.init || curX != t.lastX || curY != t.lastY || curW != t.lastW || curH != t.lastH {
		t.lastX, t.lastY, t.lastW, t.lastH = curX, curY, curW, curH
		t.stable = 0
		if !t.init {
			t.init = true
		}
		return false, false
	}
	t.stable++
	if t.stable < 2 || collapsed || inSettings || !visible {
		return false, false
	}
	if curW >= widgetMinW-10 && curH >= widgetMinH-10 {
		if curW != cfgW || curH != cfgH {
			saveSize = true
		}
	}
	if curX != cfgX || curY != cfgY {
		savePos = true
	}
	return savePos, saveSize
}
