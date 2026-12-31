package main

import (
	"embed"
	"io/fs"
	"os"
	"path/filepath"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/options/windows"
)

//go:embed all:frontend/dist
var embeddedAssets embed.FS

func main() {
	bk := newBackend()
	assets, err := fs.Sub(embeddedAssets, "frontend/dist")
	if err != nil {
		panic(err)
	}
	width, height := 364, 560
	if win, ok := bk.store.cfgGet("window").(M); ok && win != nil {
		if w := intOf(win["width"]); w >= 300 && w <= 640 {
			width = w
		}
		if h := intOf(win["height"]); h >= 380 && h <= 900 {
			height = h
		}
	}
	webviewData := filepath.Join(bk.store.dir, "webview2")
	_ = os.MkdirAll(webviewData, 0o755)
	alwaysOnTop := bk.store.alwaysOnTopEnabled()

	err = wails.Run(&options.App{
		Title:            "浮光",
		Width:            width,
		Height:           height,
		MinWidth:         300,
		MinHeight:        380,
		MaxWidth:         640,
		MaxHeight:        900,
		Frameless:        true,
		AlwaysOnTop:      alwaysOnTop,
		BackgroundColour: &options.RGBA{R: 0, G: 0, B: 0, A: 0},
		AssetServer:      &assetserver.Options{Assets: assets},
		OnStartup:        bk.startup,
		OnDomReady:       bk.onDomReady,
		OnBeforeClose:    bk.onBeforeClose,
		OnShutdown:       bk.onShutdown,
		SingleInstanceLock: &options.SingleInstanceLock{
			UniqueId: "cn.floatdo.flight.lite.singleinstance",
			OnSecondInstanceLaunch: func(_ options.SecondInstanceData) {
				// 已在运行时再次双击 EXE：唤起已有窗口而不是再起一个进程写同一份 data.json
				bk.showWindow()
			},
		},
		Bind: []interface{}{bk},
		Windows: &windows.Options{
			WindowClassName:                   windowClassName,
			WebviewIsTransparent:              true,
			WindowIsTranslucent:               true,
			BackdropType:                      windows.None, // 不用 Mica/亚克力，避免胶囊后面垫一块方形系统底色
			DisableFramelessWindowDecorations: true,         // 不画 Windows 窗口外框与 Aero 阴影，胶囊外只留透明像素
			WebviewUserDataPath:               webviewData,
			WebviewGpuIsDisabled:              false,
		},
	})
	if err != nil {
		println("ERR:", err.Error())
	}
}
