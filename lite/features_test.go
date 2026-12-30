package main

import (
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestLegacyDataDirMigration(t *testing.T) {
	tmp := t.TempDir()
	t.Setenv("APPDATA", tmp)
	t.Setenv("FLOATDO_DATA_DIR", "")
	oldDir := filepath.Join(tmp, "FloatDo")
	if err := os.MkdirAll(oldDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(oldDir, "config.json"), []byte(`{"theme":"dark"}`), 0o600); err != nil {
		t.Fatal(err)
	}
	bk := newBackend()
	defer func() { b = nil }()
	wantDir := filepath.Join(tmp, "FloLight")
	if bk.store.dir != wantDir {
		t.Fatalf("data dir = %q, want %q", bk.store.dir, wantDir)
	}
	if got := str(bk.store.cfgGet("theme")); got != "dark" {
		t.Fatalf("legacy config was not migrated, theme=%q", got)
	}
}

func TestDragTargetPhysicalUsesCursorDeltaNotCSSDelta(t *testing.T) {
	// 200% DPI 下鼠标物理移动 200px，但 CSS screenX 只走了 100px（dx=100）：
	// 按物理位移计算必须移动 200px，而不是 100px。
	nx, ny := dragTargetPhysical(100, 50, 400, 300, 600, 380)
	if nx != 300 || ny != 130 {
		t.Fatalf("dragTargetPhysical = (%d,%d), want (300,130)", nx, ny)
	}
	nx2, ny2 := dragTargetPhysical(100, 50, 400, 300, 350, 290)
	if nx2 != 50 || ny2 != 40 {
		t.Fatalf("reverse drag = (%d,%d), want (50,40)", nx2, ny2)
	}
}

func TestWinPosTrackerSavesAfterNativeDragSettles(t *testing.T) {
	var tr winPosTracker
	// 初始同步，不应写
	if save, _, _ := tr.tick(100, 100, 90, 40); save {
		t.Fatal("should not save on initial tick")
	}
	// 连续拖动过程中位置不断变化，不应保存
	for i := 1; i <= 5; i++ {
		if save, _, _ := tr.tick(100+i*40, 100+i*20, 90, 40); save {
			t.Fatal("should not save while position still moving")
		}
	}
	// 停下后的第 1 个 tick 仍不保存，第 2 个 tick（位置稳定）保存一次
	if save, _, _ := tr.tick(300, 200, 90, 40); save {
		t.Fatal("should wait one more tick before saving")
	}
	save, x, y := tr.tick(300, 200, 90, 40)
	if !save || x != 300 || y != 200 {
		t.Fatalf("expected settled save at (300,200), got save=%v (%d,%d)", save, x, y)
	}
	// 之后保持不动不再重复写
	if save, _, _ := tr.tick(300, 200, 300, 200); save {
		t.Fatal("should not rewrite unchanged position")
	}
}

func TestWidgetCSSDeclaresWailsNativeDragRegions(t *testing.T) {
	css, err := os.ReadFile(filepath.Join("..", "src", "renderer", "widget", "widget.css"))
	if err != nil {
		t.Skipf("source css not available next to package: %v", err)
	}
	text := string(css)
	if !strings.Contains(text, ".hd,") || !strings.Contains(text, "--wails-draggable: drag") {
		t.Fatal("widget.css missing --wails-draggable: drag on .hd/.pill")
	}
	if !strings.Contains(text, "--wails-draggable: no-drag") {
		t.Fatal("widget.css missing --wails-draggable: no-drag on interactive buttons")
	}
}

func TestAlwaysOnTopConfigHelper(t *testing.T) {
	st := NewStore(t.TempDir())
	if !st.alwaysOnTopEnabled() {
		t.Fatal("default alwaysOnTopEnabled should be true")
	}
	if err := st.setConfigPath("alwaysOnTop", false); err != nil {
		t.Fatal(err)
	}
	if st.alwaysOnTopEnabled() {
		t.Fatal("alwaysOnTopEnabled should read config.json value false")
	}
	st2 := NewStore(st.dir)
	if st2.alwaysOnTopEnabled() {
		t.Fatal("alwaysOnTop=false should persist across restart")
	}
}

func TestDPAPISecretsEncryptAndLegacyMigration(t *testing.T) {
	if !dpapiAvailable() {
		t.Skip("DPAPI not available on this platform")
	}
	dir := t.TempDir()
	s := NewStore(dir)
	if !s.secure {
		t.Fatal("secure flag should be true when DPAPI is available")
	}
	if err := s.setSecret("ai.apiKey", "sk-live-secret"); err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(s.secretsFile)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(raw), "sk-live-secret") {
		t.Fatalf("secrets.json should not contain plaintext key: %s", raw)
	}
	if !strings.Contains(string(raw), `"format":"dpapi"`) {
		t.Fatalf("secrets.json should be DPAPI encrypted: %s", raw)
	}
	s2 := NewStore(dir)
	if got := s2.getSecret("ai.apiKey"); got != "sk-live-secret" {
		t.Fatalf("decrypted secret = %q", got)
	}

	// 旧版明文 secrets.json：自动读取并迁移为加密格式
	dir2 := t.TempDir()
	legacy := filepath.Join(dir2, "secrets.json")
	if err := os.WriteFile(legacy, []byte(`{"ai.apiKey":"legacy-key-123"}`), 0o600); err != nil {
		t.Fatal(err)
	}
	s3 := NewStore(dir2)
	if got := s3.getSecret("ai.apiKey"); got != "legacy-key-123" {
		t.Fatalf("legacy plaintext secret not readable: %q", got)
	}
	raw3, _ := os.ReadFile(legacy)
	if strings.Contains(string(raw3), "legacy-key-123") || !strings.Contains(string(raw3), "dpapi") {
		t.Fatalf("legacy secrets.json should be migrated to DPAPI after save: %s", raw3)
	}
}

func TestDPAPIDecryptFailureDoesNotOverwrite(t *testing.T) {
	dir := t.TempDir()
	bad := `{"format":"dpapi","v":1,"data":"not-valid-dpapi-blob!!!"}`
	secretsPath := filepath.Join(dir, "secrets.json")
	if err := os.WriteFile(secretsPath, []byte(bad), 0o600); err != nil {
		t.Fatal(err)
	}
	s := NewStore(dir)
	if !s.secretsDecryptFailed {
		t.Fatal("expected secretsDecryptFailed=true for unreadable DPAPI file")
	}
	s.flush()
	after, err := os.ReadFile(secretsPath)
	if err != nil {
		t.Fatal(err)
	}
	if string(after) != bad {
		t.Fatalf("corrupted/foreign DPAPI secrets.json was overwritten on flush: %s", after)
	}
}

func TestMCPStartDoesNotOverwriteCorruptedSecrets(t *testing.T) {
	if !dpapiAvailable() {
		t.Skip("DPAPI not available")
	}
	dir := t.TempDir()
	bad := `{"format":"dpapi","v":1,"data":"AAAA-not-valid-blob"}`
	secretsPath := filepath.Join(dir, "secrets.json")
	if err := os.WriteFile(secretsPath, []byte(bad), 0o600); err != nil {
		t.Fatal(err)
	}
	st := NewStore(dir)
	if !st.secretsDecryptFailed {
		t.Fatal("expected secretsDecryptFailed")
	}
	bk := &Backend{store: st, focus: M{"active": false}, syncStatus: "idle", teamStatus: "idle"}
	b = bk
	port := freeTCPPort(t)
	callJSON(t, bk, "config:set", "mcp.port", float64(port))
	t.Cleanup(func() { bk.stopMCP() })
	callJSON(t, bk, "config:set", "modules.mcp", true)
	after, err := os.ReadFile(secretsPath)
	if err != nil || string(after) != bad {
		t.Fatalf("corrupted secrets.json must be preserved even when mcp starts: %v %s", err, after)
	}
	// config.json 里也不应残留 mcp.token 字段
	if cfgRaw, err := os.ReadFile(st.configFile); err == nil {
		var cfg M
		_ = json.Unmarshal(cfgRaw, &cfg)
		if m, ok := cfg["mcp"].(M); ok {
			if _, exists := m["token"]; exists {
				t.Fatalf("mcp.token key must not exist in config.json: %s", cfgRaw)
			}
		}
	}
}

func TestDailyBackupRollingSeven(t *testing.T) {
	dir := t.TempDir()
	s := NewStore(dir)
	if _, err := s.addTask(M{"title": "第一条"}); err != nil {
		t.Fatal(err)
	}
	if _, err := s.addTask(M{"title": "第二条"}); err != nil {
		t.Fatal(err)
	}
	bdir := filepath.Join(dir, "backups")
	entries, err := os.ReadDir(bdir)
	if err != nil || len(entries) != 1 {
		t.Fatalf("expected 1 daily backup, got %v err=%v", entries, err)
	}
	todayBackup := filepath.Join(bdir, "data-"+todayStr()+".json")
	raw, err := os.ReadFile(todayBackup)
	if err != nil {
		t.Fatal(err)
	}
	var snap M
	if json.Unmarshal(raw, &snap) != nil || len(toMList(snap["tasks"])) != 1 {
		t.Fatalf("backup should hold the pre-write snapshot with 1 task, got %s", raw)
	}
	// 造 10 份历史备份，prune 后只保留最新的 7 份
	for i := 1; i <= 10; i++ {
		name := fmt.Sprintf("data-2026-01-%02d.json", i)
		if err := os.WriteFile(filepath.Join(bdir, name), []byte("{}"), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	pruneDataBackups(bdir, 7)
	entries, _ = os.ReadDir(bdir)
	if len(entries) != 7 {
		t.Fatalf("expected 7 backups after prune, got %d", len(entries))
	}
	if _, err := os.Stat(filepath.Join(bdir, "data-2026-01-01.json")); !os.IsNotExist(err) {
		t.Fatal("oldest backup should have been pruned")
	}
	if _, err := os.Stat(filepath.Join(bdir, "data-2026-01-10.json")); err != nil {
		t.Fatal("newest backup should be kept")
	}
}

func TestSnapshotSchemaVersionAndUnknownFields(t *testing.T) {
	task := M{"id": "t1", "title": "保留字段", "createdAt": 1.0, "updatedAt": 2.0, "futureFlag": "keep-me"}
	n := normTask(task)
	if str(n["futureFlag"]) != "keep-me" {
		t.Fatalf("normTask dropped unknown field: %v", n)
	}
	snap := buildSnapshot([]M{task}, nowMs(), nil, nil)
	if numf(snap["schemaVersion"]) != float64(snapshotSchemaVersion) {
		t.Fatalf("schemaVersion missing: %v", snap["schemaVersion"])
	}
	raw := M{
		"app": "floatdo", "version": 1.0, "updatedAt": 1.0, "futureTop": "keep-top",
		"tasks":    []any{M{"id": "t1", "title": "远端", "updatedAt": 2.0, "futureFlag": "keep-me"}},
		"notes":    []any{},
		"projects": []any{},
	}
	ns := normalizeSnapshot(raw)
	if str(ns["futureTop"]) != "keep-top" {
		t.Fatalf("normalizeSnapshot dropped top-level unknown field: %v", ns)
	}
	if got := toMList(ns["tasks"])[0]; str(got["futureFlag"]) != "keep-me" {
		t.Fatalf("normalizeSnapshot dropped task unknown field: %v", got)
	}
	merged, _, _ := mergeTasks([]M{task}, []M{M{"id": "t1", "title": "远端", "updatedAt": 5.0, "futureFlag": "remote-field"}})
	if str(merged[0]["futureFlag"]) != "remote-field" {
		t.Fatalf("mergeTasks dropped unknown field: %v", merged[0])
	}
	out := withSnapshotExtras(buildSnapshot(merged, nowMs(), nil, nil), ns)
	if str(out["futureTop"]) != "keep-top" {
		t.Fatalf("withSnapshotExtras did not keep remote top-level field: %v", out)
	}
	// 团队快照同样保留未知字段与 schemaVersion
	ts := normalizeTeamSnapshot(M{"app": "floatdo-team", "version": 1.0, "schemaVersion": 3.0, "updatedAt": 1.0, "futureTop": "x", "dispatches": []any{M{"id": "d1", "title": "task", "updatedAt": 1.0, "futureDispatch": "y"}}})
	if str(ts["futureTop"]) != "x" || numf(ts["schemaVersion"]) != 3 {
		t.Fatalf("team snapshot did not preserve extras: %v", ts)
	}
	if str(toMList(ts["dispatches"])[0]["futureDispatch"]) != "y" {
		t.Fatalf("team dispatch unknown field lost: %v", ts["dispatches"])
	}
	tb := buildTeamSnapshot(toMList(ts["dispatches"]), nowMs())
	if numf(tb["schemaVersion"]) != float64(snapshotSchemaVersion) {
		t.Fatalf("team snapshot schemaVersion missing: %v", tb)
	}
	tb = withTeamSnapshotExtras(tb, ts)
	if str(tb["futureTop"]) != "x" || numf(tb["schemaVersion"]) != 3 {
		t.Fatalf("team extras not carried: %v", tb)
	}
}

func TestFolderSyncPreservesUnknownSnapshotFields(t *testing.T) {
	bk := newTestBackend(t)
	dir := t.TempDir()
	callJSON(t, bk, "config:set", "sync.provider", "folder")
	callJSON(t, bk, "config:set", "sync.folder.dir", dir)
	callJSON(t, bk, "task:add", M{"title": "本地任务"})
	remote := M{
		"app": "floatdo", "version": 1.0, "schemaVersion": 3.0, "updatedAt": 1.0, "futureTop": "keep-me",
		"tasks":    []any{M{"id": "r1", "title": "远端任务", "createdAt": 10.0, "updatedAt": 10.0, "futureField": "abc"}},
		"notes":    []any{},
		"projects": []any{},
	}
	if err := folderPush(dir, "", remote); err != nil {
		t.Fatal(err)
	}
	res := callJSON(t, bk, "sync:now")
	if !truthy(res["ok"]) {
		t.Fatalf("sync:now failed: %v", res)
	}
	snap, err := folderPull(dir, "")
	if err != nil || snap == nil {
		t.Fatalf("folderPull: %v %v", snap, err)
	}
	if str(snap["futureTop"]) != "keep-me" {
		t.Fatalf("unknown top-level field lost after push: %v", snap)
	}
	if numf(snap["schemaVersion"]) != 3 {
		t.Fatalf("schemaVersion should keep the highest value, got %v", snap["schemaVersion"])
	}
	found := false
	for _, task := range toMList(snap["tasks"]) {
		if str(task["id"]) == "r1" && str(task["futureField"]) == "abc" {
			found = true
		}
	}
	if !found {
		t.Fatalf("unknown task field lost after push: %v", snap["tasks"])
	}
}

func TestSyncPushDoesNotHoldStoreLock(t *testing.T) {
	bk := newTestBackend(t)
	putStarted := make(chan struct{})
	release := make(chan struct{})
	var startOnce, releaseOnce sync.Once
	defer releaseOnce.Do(func() { close(release) })

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodGet:
			w.WriteHeader(http.StatusNotFound)
		case "MKCOL":
			w.WriteHeader(http.StatusCreated)
		case http.MethodPut:
			startOnce.Do(func() { close(putStarted) })
			<-release
			w.WriteHeader(http.StatusOK)
		default:
			w.WriteHeader(http.StatusOK)
		}
	}))
	defer srv.Close()

	callJSON(t, bk, "config:set", "sync.provider", "webdav")
	callJSON(t, bk, "config:set", "sync.webdav.url", srv.URL)
	callJSON(t, bk, "config:set", "sync.webdav.remotePath", "/floatdo-sync.json")
	callJSON(t, bk, "task:add", M{"title": "同步时也能读"})

	done := make(chan string, 1)
	go func() { done <- bk.Call("sync:now", "[]") }()

	select {
	case <-putStarted:
	case <-time.After(5 * time.Second):
		t.Fatal("push did not start")
	}
	// PUT 阻塞期间，界面侧读写必须立刻返回（store.mu 已释放），且新写入不能被旧快照覆盖
	writeDone := make(chan string, 1)
	go func() {
		_ = bk.Call("state:get", "[]")
		writeDone <- bk.Call("task:add", `[{"title":"同步期间新增任务"}]`)
	}()
	select {
	case out := <-writeDone:
		var wm M
		if err := json.Unmarshal([]byte(out), &wm); err != nil || !truthy(wm["ok"]) {
			t.Fatalf("task:add during sync failed: %s", out)
		}
	case <-time.After(1 * time.Second):
		t.Fatal("state:get/task:add blocked while sync push was in flight (store.mu still held)")
	}
	releaseOnce.Do(func() { close(release) })
	select {
	case out := <-done:
		var m M
		if err := json.Unmarshal([]byte(out), &m); err != nil || !truthy(m["ok"]) {
			t.Fatalf("sync:now failed: %s", out)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("sync:now did not finish")
	}
	state := callJSON(t, bk, "state:get")["state"].(M)
	foundNew := false
	for _, tsk := range toMList(state["tasks"]) {
		if str(tsk["title"]) == "同步期间新增任务" {
			foundNew = true
		}
	}
	if !foundNew {
		t.Fatal("task added during sync push was overwritten by stale snapshot")
	}
}

func TestDueTimeFieldsAndReminders(t *testing.T) {
	if normDueTime("9:30") != "09:30" || normDueTime("15:00") != "15:00" || normDueTime("25:99") != "" {
		t.Fatal("normDueTime mismatch")
	}
	if got := computeDueAt("2026-12-31", "15:00"); !strings.HasPrefix(got, "2026-12-31T15:00:00") {
		t.Fatalf("computeDueAt = %q", got)
	}
	at := time.Date(2026, 12, 31, 15, 0, 0, 0, time.Local)
	if got := computeDueAt("2026-12-31", "15:00"); got != at.Format(time.RFC3339) {
		t.Fatalf("computeDueAt = %q want %q", got, at.Format(time.RFC3339))
	}

	bk := newTestBackend(t)
	add := callJSON(t, bk, "task:add", M{"title": "开会", "due": "2026-12-31", "dueTime": "9:30"})
	if !truthy(add["ok"]) {
		t.Fatalf("task:add failed: %v", add)
	}
	id := str(add["id"])
	state := callJSON(t, bk, "state:get")["state"].(M)
	var task M
	for _, x := range toMList(state["tasks"]) {
		if str(x["id"]) == id {
			task = x
		}
	}
	wantAt := time.Date(2026, 12, 31, 9, 30, 0, 0, time.Local).Format(time.RFC3339)
	if str(task["dueTime"]) != "09:30" || str(task["dueAt"]) != wantAt {
		t.Fatalf("dueTime/dueAt not stored: %v (want %s)", task, wantAt)
	}
	callJSON(t, bk, "task:update", id, M{"dueTime": "10:15"})
	state = callJSON(t, bk, "state:get")["state"].(M)
	for _, x := range toMList(state["tasks"]) {
		if str(x["id"]) == id && (str(x["dueTime"]) != "10:15" || !strings.Contains(str(x["dueAt"]), "T10:15:00")) {
			t.Fatalf("dueAt not recomputed on update: %v", x)
		}
	}
	// 清除时刻后 dueAt 应一并清空
	callJSON(t, bk, "task:update", id, M{"dueTime": ""})
	state = callJSON(t, bk, "state:get")["state"].(M)
	for _, x := range toMList(state["tasks"]) {
		if str(x["id"]) == id && (x["dueTime"] != nil || x["dueAt"] != nil) {
			t.Fatalf("dueTime/dueAt should be cleared: %v", x)
		}
	}

	now := time.Date(2026, 12, 31, 10, 10, 0, 0, time.Local).UnixMilli()
	tasks := []M{{"id": "a", "title": "开会", "dueAt": time.Date(2026, 12, 31, 10, 15, 0, 0, time.Local).Format(time.RFC3339)}}
	already := map[string]bool{}
	due := pickDueReminders(tasks, now, already, reminderLeadMs, reminderGraceMs)
	if len(due) != 1 {
		t.Fatalf("expected 1 due reminder, got %d", len(due))
	}
	title, body := reminderMessage(tasks[0], now)
	if !strings.Contains(title, "即将到期") || !strings.Contains(body, "10:15") || !strings.Contains(body, "5 分钟") {
		t.Fatalf("reminder message = %q / %q", title, body)
	}
	already[reminderKey(tasks[0])] = true
	if got := pickDueReminders(tasks, now, already, reminderLeadMs, reminderGraceMs); len(got) != 0 {
		t.Fatalf("already reminded should be skipped: %v", got)
	}
	// 超出窗口（提前 2 小时）不提醒；已完成的提醒不触发
	far := now + 2*60*60*1000
	_ = far
	later := []M{{"id": "b", "title": "太早", "dueAt": time.Date(2026, 12, 31, 12, 0, 0, 0, time.Local).Format(time.RFC3339)}}
	if got := pickDueReminders(later, now, map[string]bool{}, reminderLeadMs, reminderGraceMs); len(got) != 0 {
		t.Fatalf("too-early task should not remind: %v", got)
	}
	doneTask := []M{{"id": "c", "title": "完成", "done": true, "dueAt": tasks[0]["dueAt"]}}
	if got := pickDueReminders(doneTask, now, map[string]bool{}, reminderLeadMs, reminderGraceMs); len(got) != 0 {
		t.Fatalf("done task should not remind: %v", got)
	}
	// 改期后 key 变化应重新提醒
	rescheduled := []M{{"id": "a", "title": "开会", "dueAt": time.Date(2026, 12, 31, 10, 24, 0, 0, time.Local).Format(time.RFC3339)}}
	if got := pickDueReminders(rescheduled, now, already, reminderLeadMs, reminderGraceMs); len(got) != 0 {
		t.Fatalf("10:24 is 14 minutes away, outside 10-minute lead: %v", got)
	}
	rescheduled2 := []M{{"id": "a", "title": "开会", "dueAt": time.Date(2026, 12, 31, 10, 20, 0, 0, time.Local).Format(time.RFC3339)}}
	if got := pickDueReminders(rescheduled2, now, already, reminderLeadMs, reminderGraceMs); len(got) != 1 {
		t.Fatalf("rescheduled task should remind again: %v", got)
	}

	// tickReminders 会调用系统通知（测试里用 notifyFn 拦截）
	notified := []string{}
	bk.notifyFn = func(title, body string) { notified = append(notified, title) }
	soon := time.Now().Add(5 * time.Minute)
	add2 := callJSON(t, bk, "task:add", M{
		"title": "马上到点", "due": dateStr(soon),
		"dueTime": fmt.Sprintf("%02d:%02d", soon.Hour(), soon.Minute()),
	})
	if !truthy(add2["ok"]) {
		t.Fatalf("task:add soon failed: %v", add2)
	}
	bk.tickReminders()
	if len(notified) != 1 || !strings.Contains(notified[0], "马上到点") {
		t.Fatalf("tickReminders notifications = %v", notified)
	}
	bk.tickReminders()
	if len(notified) != 1 {
		t.Fatalf("reminder should only fire once, got %v", notified)
	}
}

func TestSearchAcrossTasksAndNotes(t *testing.T) {
	bk := newTestBackend(t)
	callJSON(t, bk, "task:add", M{"title": "交合同给客户", "notes": "法务确认条款"})
	callJSON(t, bk, "task:add", M{"title": "周报", "notes": "写合同进度", "tags": []any{"工作"}})
	callJSON(t, bk, "note:add", M{"title": "会议纪要", "body": "合同金额与付款节点"})
	callJSON(t, bk, "note:add", M{"title": "随手记", "body": "下午买咖啡"})

	res := callJSON(t, bk, "search:query", "合同")
	if !truthy(res["ok"]) {
		t.Fatalf("search failed: %v", res)
	}
	results := res["results"].(M)
	if got := len(toMList(results["tasks"])); got != 2 {
		t.Fatalf("expected 2 matching tasks, got %d: %v", got, results["tasks"])
	}
	if got := len(toMList(results["notes"])); got != 1 || str(toMList(results["notes"])[0]["title"]) != "会议纪要" {
		t.Fatalf("matching notes mismatch: %v", results["notes"])
	}
	empty := callJSON(t, bk, "search:query", "  ")
	if len(toMList(empty["results"].(M)["tasks"])) != 0 {
		t.Fatal("blank query should return no results")
	}
}

func freeTCPPort(t *testing.T) int {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := ln.Addr().(*net.TCPAddr).Port
	_ = ln.Close()
	return port
}

func TestMCPModuleLifecycleAndTools(t *testing.T) {
	bk := newTestBackend(t)
	port := freeTCPPort(t)
	if res := callJSON(t, bk, "config:set", "mcp.port", float64(port)); !truthy(res["ok"]) {
		t.Fatalf("set mcp.port: %v", res)
	}
	// 默认关闭
	state := callJSON(t, bk, "state:get")["state"].(M)
	if truthy(state["mcp"].(M)["enabled"]) {
		t.Fatal("mcp module should be off by default")
	}
	if res := callJSON(t, bk, "config:set", "modules.mcp", true); !truthy(res["ok"]) {
		t.Fatalf("enable mcp: %v", res)
	}
	t.Cleanup(func() { bk.stopMCP() })
	state = callJSON(t, bk, "state:get")["state"].(M)
	mcpState := state["mcp"].(M)
	token := str(mcpState["token"])
	if !truthy(mcpState["running"]) || token == "" {
		t.Fatalf("mcp should be running with a generated token: %v", mcpState)
	}
	url := fmt.Sprintf("http://127.0.0.1:%d/mcp", port)
	client := &http.Client{Timeout: 3 * time.Second}
	rpc := func(body string, withAuth bool) (*http.Response, M) {
		req, _ := http.NewRequest(http.MethodPost, url, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		if withAuth {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		resp, err := client.Do(req)
		if err != nil {
			t.Fatalf("mcp request failed: %v", err)
		}
		defer resp.Body.Close()
		raw, _ := io.ReadAll(resp.Body)
		var m M
		_ = json.Unmarshal(raw, &m)
		return resp, m
	}

	// MCP Token 不应明文出现在 config.json 中
	if cfgRaw, err := os.ReadFile(bk.store.configFile); err == nil && strings.Contains(string(cfgRaw), token) {
		t.Fatalf("mcp token leaked into config.json: %s", cfgRaw)
	}
	// config:set 不能直接明文写 mcp.token（已禁止走配置文件通道）
	if res := callJSON(t, bk, "config:set", "mcp.token", "should-be-rejected"); truthy(res["ok"]) {
		t.Fatalf("config:set mcp.token should be rejected now: %v", res)
	}
	// 非本机 Origin 应返回 403
	originReq, _ := http.NewRequest(http.MethodPost, url, strings.NewReader(`{"jsonrpc":"2.0","id":1,"method":"ping"}`))
	originReq.Header.Set("Authorization", "Bearer "+token)
	originReq.Header.Set("Origin", "https://evil.example")
	originResp, err := client.Do(originReq)
	if err != nil || originResp.StatusCode != http.StatusForbidden {
		t.Fatalf("expected 403 for non-localhost Origin, status=%v err=%v", originResp, err)
	}
	originResp.Body.Close()

	// 无 Token / 错 Token 都 401
	resp, _ := rpc(`{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}`, false)
	if resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected 401 without bearer token, got %d", resp.StatusCode)
	}
	req, _ := http.NewRequest(http.MethodPost, url, strings.NewReader(`{"jsonrpc":"2.0","id":1,"method":"ping"}`))
	req.Header.Set("Authorization", "Bearer wrong-token")
	resp2, err := client.Do(req)
	if err != nil || resp2.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected 401 with wrong token, status=%v err=%v", resp2, err)
	}
	resp2.Body.Close()

	// initialize
	_, init := rpc(`{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"test","version":"1"}}}`, true)
	if init["result"].(M)["protocolVersion"] != "2025-03-26" {
		t.Fatalf("initialize response wrong: %v", init)
	}
	// notifications/initialized -> 202
	notifReq, _ := http.NewRequest(http.MethodPost, url, strings.NewReader(`{"jsonrpc":"2.0","method":"notifications/initialized"}`))
	notifReq.Header.Set("Authorization", "Bearer "+token)
	notifResp, err := client.Do(notifReq)
	if err != nil || notifResp.StatusCode != http.StatusAccepted {
		t.Fatalf("notification should return 202, got %v err=%v", notifResp, err)
	}
	notifResp.Body.Close()

	// tools/list
	_, list := rpc(`{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}`, true)
	tools := toMList(list["result"].(M)["tools"])
	names := []string{}
	for _, tl := range tools {
		names = append(names, str(tl["name"]))
	}
	for _, want := range []string{"list_tasks", "add_task", "complete_task", "list_notes", "list_dispatches"} {
		if !containsStr(names, want) {
			t.Fatalf("tool %s missing from %v", want, names)
		}
	}

	// tools/call add_task
	addResp, add := rpc(`{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"add_task","arguments":{"title":"MCP 新增任务","due":"2026-12-31","dueTime":"09:30","priority":3}}}`, true)
	if addResp.StatusCode != 200 || add["result"] == nil {
		t.Fatalf("add_task failed: %v", add)
	}
	if str(add["result"].(M)["isError"]) == "true" || truthy(add["result"].(M)["isError"]) {
		t.Fatalf("add_task returned isError: %v", add)
	}
	state = callJSON(t, bk, "state:get")["state"].(M)
	found := false
	for _, tsk := range toMList(state["tasks"]) {
		if str(tsk["title"]) == "MCP 新增任务" && str(tsk["dueTime"]) == "09:30" {
			found = true
		}
	}
	if !found {
		t.Fatalf("MCP add_task did not create task: %v", state["tasks"])
	}
	// list_tasks
	_, lt := rpc(`{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"list_tasks","arguments":{}}}`, true)
	text := lt["result"].(M)["content"].([]any)[0].(M)["text"].(string)
	if !strings.Contains(text, "MCP 新增任务") {
		t.Fatalf("list_tasks missing new task: %s", text)
	}
	// complete_task
	var taskID string
	for _, tsk := range toMList(state["tasks"]) {
		if str(tsk["title"]) == "MCP 新增任务" {
			taskID = str(tsk["id"])
		}
	}
	_, done := rpc(fmt.Sprintf(`{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"complete_task","arguments":{"id":"%s"}}}`, taskID), true)
	if truthy(done["result"].(M)["isError"]) {
		t.Fatalf("complete_task failed: %v", done)
	}
	// list_notes
	callJSON(t, bk, "note:add", M{"title": "MCP 读笔记", "body": "笔记正文"})
	_, ln := rpc(`{"jsonrpc":"2.0","id":6,"method":"tools/call","params":{"name":"list_notes","arguments":{}}}`, true)
	if !strings.Contains(ln["result"].(M)["content"].([]any)[0].(M)["text"].(string), "MCP 读笔记") {
		t.Fatalf("list_notes missing note: %v", ln)
	}
	// list_dispatches
	_, ld := rpc(`{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"list_dispatches","arguments":{}}}`, true)
	if truthy(ld["result"].(M)["isError"]) {
		t.Fatalf("list_dispatches failed: %v", ld)
	}

	// 关闭模块：服务停止，端口释放
	if res := callJSON(t, bk, "config:set", "modules.mcp", false); !truthy(res["ok"]) {
		t.Fatalf("disable mcp: %v", res)
	}
	if _, err := client.Post(url, "application/json", strings.NewReader(`{}`)); err == nil {
		t.Fatal("MCP server should be stopped after disabling the module")
	}
}
