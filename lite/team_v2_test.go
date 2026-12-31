package main

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

func newTeamMemberBackend(t *testing.T, dir, myName, teamDir string) *Backend {
	t.Helper()
	st := NewStore(dir)
	bk := &Backend{store: st, focus: M{"active": false}, syncStatus: "idle", teamStatus: "idle"}
	_, err := bk.handleTeamSave(M{
		"enabled": true, "myName": myName, "provider": "folder", "path": teamDir, "intervalMin": 5.0,
	})
	if err != nil {
		t.Fatalf("setup team for %s failed: %v", myName, err)
	}
	return bk
}

func TestTeamIndependentFolderProviderWithoutPersonalSync(t *testing.T) {
	bk := newTestBackend(t)
	shared := t.TempDir()
	// 个人多端同步保持默认 off
	if got := str(bk.store.cfgGet("sync.provider")); got != "off" {
		t.Fatalf("expected personal sync off, got %s", got)
	}
	if _, err := bk.handleTeamSave(M{"enabled": true, "myName": "张三", "provider": "folder", "path": shared}); err != nil {
		t.Fatalf("handleTeamSave: %v", err)
	}
	p, err := bk.makeTeamProvider()
	if err != nil {
		t.Fatalf("makeTeamProvider with personal sync off: %v", err)
	}
	if p.kind != "folder" || p.dir != shared {
		t.Fatalf("unexpected team provider: %+v", p)
	}
	if _, err := bk.handleTeamTest(); err != nil {
		t.Fatalf("handleTeamTest: %v", err)
	}
	out, err := bk.handleTeamSync()
	if err != nil {
		t.Fatalf("handleTeamSync: %v", err)
	}
	if !strings.Contains(out, `"ok":true`) {
		t.Fatalf("unexpected sync output: %s", out)
	}
	// 独立团队密码凭据不允许写入 config.json
	if _, err := bk.dispatch("config:set", mustRawArgs(t, "team.webdav.password", "leak")); err == nil {
		t.Fatal("config:set team.webdav.password should be rejected")
	}
}

func mustRawArgs(t *testing.T, args ...any) []json.RawMessage {
	t.Helper()
	raw, _ := json.Marshal(args)
	var out []json.RawMessage
	if err := json.Unmarshal(raw, &out); err != nil {
		t.Fatalf("marshal args: %v", err)
	}
	return out
}

func TestTeamTwoColleaguesExchangeReceiptAndNotifications(t *testing.T) {
	shared := t.TempDir()
	alice := newTeamMemberBackend(t, t.TempDir(), "王主任", shared)
	bob := newTeamMemberBackend(t, t.TempDir(), "小李", shared)

	var mu sync.Mutex
	aliceNotifies := []string{}
	bobNotifies := []string{}
	alice.notifyFn = func(title, body string) { mu.Lock(); aliceNotifies = append(aliceNotifies, title+"|"+body); mu.Unlock() }
	bob.notifyFn = func(title, body string) { mu.Lock(); bobNotifies = append(bobNotifies, title+"|"+body); mu.Unlock() }

	// 王主任先建一条旧任务并同步，建立基线
	r1, err := alice.handleDispatchAdd(M{"title": "月底前提交科室总结", "assignee": "小李", "due": "2026-12-31", "priority": 2.0, "notes": "附数据表"})
	if err != nil {
		t.Fatalf("alice add: %v", err)
	}
	if _, err := alice.handleTeamSync(); err != nil {
		t.Fatalf("alice initial sync: %v", err)
	}
	if _, err := bob.handleTeamSync(); err != nil {
		t.Fatalf("bob baseline sync: %v", err)
	}
	// 首次同步是基线，不对已存在的任务重复弹系统通知（避免重启刷屏）
	mu.Lock()
	if len(bobNotifies) != 0 {
		t.Fatalf("baseline sync should not notify old tasks, got %v", bobNotifies)
	}
	mu.Unlock()

	// 小李在 buildState 里能看到派给自己的任务，并计入胶囊/待办统计
	bst := bob.store.buildState()
	teamTaskFound := false
	for _, task := range bst["tasks"].([]M) {
		if task["source"] == "team" && task["from"] == "王主任" {
			teamTaskFound = true
		}
	}
	if !teamTaskFound {
		t.Fatal("bob buildState tasks should include team dispatch assigned to him")
	}

	// 基线之后王主任再派一条新任务 -> 小李同步后收到新派发系统通知
	r2, err := alice.handleDispatchAdd(M{"title": "明天上午前核对医疗设备台账", "assignee": "小李", "priority": 3.0})
	if err != nil {
		t.Fatalf("alice add 2: %v", err)
	}
	d2id := ""
	// 从 r2 提取 id（okJSON 字符串）
	var parsed M
	_ = json.Unmarshal([]byte(r2), &parsed)
	d2id = str(parsed["id"])
	if d2id == "" {
		t.Fatalf("missing dispatch id in %s", r2)
	}
	if _, err := alice.handleTeamSync(); err != nil {
		t.Fatalf("alice push 2: %v", err)
	}
	if _, err := bob.handleTeamSync(); err != nil {
		t.Fatalf("bob pull 2: %v", err)
	}
	mu.Lock()
	foundNewNotice := false
	for _, n := range bobNotifies {
		if strings.Contains(n, "新任务") && strings.Contains(n, "王主任") && strings.Contains(n, "医疗设备台账") {
			foundNewNotice = true
		}
	}
	mu.Unlock()
	if !foundNewNotice {
		t.Fatalf("bob should receive system notification for new dispatch, got %v", bobNotifies)
	}

	// 小李通过待办勾选路径（task:toggle on team:<id>）完成回执
	if _, err := bob.handleTaskToggle("team:"+d2id, true); err != nil {
		t.Fatalf("bob toggle team task: %v", err)
	}
	if _, err := bob.handleTeamSync(); err != nil {
		t.Fatalf("bob push receipt: %v", err)
	}
	if _, err := alice.handleTeamSync(); err != nil {
		t.Fatalf("alice pull receipt: %v", err)
	}
	mu.Lock()
	foundReceiptNotice := false
	for _, n := range aliceNotifies {
		if strings.Contains(n, "回执") && strings.Contains(n, "小李") && strings.Contains(n, "医疗设备台账") {
			foundReceiptNotice = true
		}
	}
	mu.Unlock()
	if !foundReceiptNotice {
		t.Fatalf("alice should receive completion receipt notification, got %v", aliceNotifies)
	}
	for _, d := range toMList(alice.store.team["dispatches"]) {
		if str(d["id"]) == d2id {
			if str(d["status"]) != "done" || numf(d["doneAt"]) <= 0 {
				t.Fatalf("dispatch should be done with doneAt, got %v", d)
			}
		}
	}
	_ = r1

	// 权限校验：非发布人小李不能改/撤回王主任发布的任务；非当事人不能替别人勾完成
	if _, err := bob.handleDispatchUpdate(d2id, M{"title": "篡改编"}); err == nil {
		t.Fatal("non-publisher should not update dispatch")
	}
	if _, err := bob.handleDispatchDelete(d2id); err == nil {
		t.Fatal("non-publisher should not delete dispatch")
	}
	// 张三（无关第三人）不能替小李完成小李的任务
	zhangsan := newTeamMemberBackend(t, t.TempDir(), "张三", shared)
	if _, err := zhangsan.handleDispatchComplete(d2id, false); err == nil {
		t.Fatal("unrelated member should not toggle others' dispatch")
	}

	// 模块关闭后所有派发写接口与存储构造全部拒绝
	_ = bob.store.setConfigPath("modules", M{"team": false})
	if _, err := bob.handleDispatchUpdate(d2id, M{"title": "x"}); err == nil {
		t.Fatal("module off should block dispatch:update")
	}
	if _, err := bob.handleDispatchComplete(d2id, false); err == nil {
		t.Fatal("module off should block dispatch:complete")
	}
	if _, err := bob.handleDispatchDelete(d2id); err == nil {
		t.Fatal("module off should block dispatch:delete")
	}
	if _, err := bob.makeTeamProvider(); err == nil {
		t.Fatal("module off should block makeTeamProvider")
	}
}

func TestTeamConcurrentLocalDispatchSurvivesNetworkPull(t *testing.T) {
	remoteItem := M{
		"id": "remote-a", "title": "远端同事新派的任务", "notes": "", "assignee": "张三", "from": "李四",
		"due": nil, "priority": 1.0, "status": "open", "createdAt": float64(nowMs()), "updatedAt": float64(nowMs()),
		"doneAt": nil, "deleted": false, "deletedAt": nil,
	}
	snapBody, _ := json.Marshal(buildTeamSnapshot([]M{remoteItem}, nowMs()))

	pullStarted := make(chan struct{})
	releasePull := make(chan struct{})
	var mu sync.Mutex
	var putBodies [][]byte
	mkcolPaths := []string{}

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodGet:
			close(pullStarted)
			select {
			case <-releasePull:
			case <-time.After(5 * time.Second):
			}
			w.WriteHeader(200)
			_, _ = w.Write(snapBody)
		case http.MethodPut:
			b, _ := io.ReadAll(r.Body)
			mu.Lock()
			if strings.Contains(r.URL.Path, "floatdo-team.json") {
				putBodies = append(putBodies, b)
			}
			mu.Unlock()
			w.WriteHeader(201)
		case "MKCOL":
			mu.Lock()
			mkcolPaths = append(mkcolPaths, r.URL.Path)
			mu.Unlock()
			w.WriteHeader(201)
		case http.MethodDelete:
			w.WriteHeader(204)
		default:
			w.WriteHeader(200)
		}
	}))
	defer srv.Close()

	bk := newTestBackend(t)
	_, err := bk.handleTeamSave(M{
		"enabled": true, "myName": "张三", "provider": "webdav", "path": "/dept/team/floatdo-team.json",
		"webdav": M{"url": srv.URL, "username": "u"},
		"secrets": M{"webdavPassword": "s3cr3t"},
	})
	if err != nil {
		t.Fatalf("handleTeamSave webdav: %v", err)
	}
	// 密码不能落 config.json
	rawCfg, _ := json.Marshal(bk.store.cfg)
	if strings.Contains(string(rawCfg), "s3cr3t") {
		t.Fatal("webdav password leaked into config")
	}
	if str(bk.store.secrets["team.webdav.password"]) != "s3cr3t" {
		t.Fatal("webdav password not saved in secrets")
	}

	// 测试 WebDAV test 会先发 MKCOL 建目录
	if _, err := bk.handleTeamTest(); err != nil {
		t.Fatalf("handleTeamTest webdav: %v", err)
	}
	mu.Lock()
	joinedMK := strings.Join(mkcolPaths, ",")
	mu.Unlock()
	if !strings.Contains(joinedMK, "/dept") || !strings.Contains(joinedMK, "/dept/team") {
		t.Fatalf("expected MKCOL parent directories before probe PUT, got %s", joinedMK)
	}

	// 后台触发首次同步：pull 拉远端 A 期间，本地又新增派发 B
	type syncRes struct {
		out string
		err error
	}
	ch := make(chan syncRes, 1)
	go func() {
		out, err := bk.handleTeamSync()
		ch <- syncRes{out, err}
	}()
	<-pullStarted
	if _, err := bk.handleDispatchAdd(M{"title": "同步途中本地新增的派发B", "assignee": "李四"}); err != nil {
		t.Fatalf("add local B during sync: %v", err)
	}
	close(releasePull)
	res := <-ch
	if res.err != nil {
		t.Fatalf("handleTeamSync err: %v (%s)", res.err, res.out)
	}

	ids := map[string]bool{}
	for _, d := range toMList(bk.store.team["dispatches"]) {
		ids[str(d["id"])] = true
	}
	if !ids["remote-a"] {
		t.Fatal("remote item A missing after sync")
	}
	foundB := false
	for _, d := range toMList(bk.store.team["dispatches"]) {
		if str(d["title"]) == "同步途中本地新增的派发B" {
			foundB = true
		}
	}
	if !foundB {
		t.Fatal("local dispatch B added during pull was LOST (overwritten by stale snapshot)")
	}

	mu.Lock()
	defer mu.Unlock()
	// 至少最后一次推送的快照里同时包含 A 和 B
	if len(putBodies) == 0 {
		t.Fatal("expected team snapshot to be pushed")
	}
	var lastPush M
	_ = json.Unmarshal(putBodies[len(putBodies)-1], &lastPush)
	hasA, hasB := false, false
	for _, d := range toMList(lastPush["dispatches"]) {
		if str(d["id"]) == "remote-a" {
			hasA = true
		}
		if str(d["title"]) == "同步途中本地新增的派发B" {
			hasB = true
		}
	}
	if !hasA || !hasB {
		t.Fatalf("pushed snapshot should contain both A and B: A=%v B=%v", hasA, hasB)
	}
}

func TestShouldTeamSyncAndTeamNotificationsPure(t *testing.T) {
	if !shouldTeamSync(10000, 0, 5) {
		t.Fatal("first run (lastAttempt=0) should sync immediately")
	}
	base := int64(100 * 60000)
	if shouldTeamSync(base+4*60000, base, 5) {
		t.Fatal("4 min after last attempt should NOT sync when interval is 5 min")
	}
	if !shouldTeamSync(base+5*60000, base, 5) {
		t.Fatal("5 min after last attempt SHOULD sync when interval is 5 min")
	}
	if shouldTeamSync(base+60000, base, 0) {
		t.Fatal("intervalMin<=0 falls back to default 5 min, so 1 min later should not sync")
	}

	nowMsVal := float64(nowMs())
	before := []M{
		{"id": "1", "status": "open", "assignee": "小李", "from": "王主任", "updatedAt": nowMsVal},
		{"id": "3", "status": "open", "assignee": "小张", "from": "王主任", "updatedAt": nowMsVal},
	}
	after := []M{
		{"id": "1", "status": "open", "assignee": "小李", "from": "王主任", "updatedAt": nowMsVal},
		{"id": "2", "status": "open", "assignee": "小李", "from": "王主任", "updatedAt": nowMsVal},
		{"id": "3", "status": "done", "assignee": "小张", "from": "王主任", "doneAt": nowMsVal, "updatedAt": nowMsVal},
	}
	assigned, _ := teamNewNotifications(before, after, "小李")
	if len(assigned) != 1 || str(assigned[0]["id"]) != "2" {
		t.Fatalf("expected only new assignment id=2, got %+v", assigned)
	}
	assignedA, receiptsA := teamNewNotifications(before, after, "王主任")
	if len(assignedA) != 0 || len(receiptsA) != 1 || str(receiptsA[0]["id"]) != "3" {
		t.Fatalf("expected receipt id=3 for publisher 王主任, got %+v %+v", assignedA, receiptsA)
	}
}
