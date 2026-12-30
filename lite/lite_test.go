package main

import (
	"encoding/json"
	"io/fs"
	"os"
	"strings"
	"testing"
	"time"
)

func TestEmbedCheck(t *testing.T) {
	sub, _ := fs.Sub(embeddedAssets, "frontend/dist")
	for _, p := range []string{"widget/index.html", "widget/bridge.js", "widget/widget.js", "widget/widget.css", "settings/index.html", "settings/bridge.js"} {
		b, err := fs.ReadFile(sub, p)
		if err != nil {
			t.Errorf("missing %s: %v", p, err)
		} else {
			t.Logf("%s: %d bytes", p, len(b))
		}
	}
}

func newTestBackend(t *testing.T) *Backend {
	t.Helper()
	st := NewStore(t.TempDir())
	bk := &Backend{store: st, focus: M{"active": false, "endsAt": 0.0, "startedAt": 0.0, "durationMin": 0.0}, syncStatus: "idle", teamStatus: "idle"}
	b = bk
	return bk
}

func callJSON(t *testing.T, bk *Backend, channel string, args ...any) M {
	t.Helper()
	raw, _ := json.Marshal(args)
	out := bk.Call(channel, string(raw))
	var m M
	if err := json.Unmarshal([]byte(out), &m); err != nil {
		t.Fatalf("%s: bad json %q", channel, out)
	}
	return m
}

func TestBuildStateNoDeadlock(t *testing.T) {
	bk := newTestBackend(t)
	done := make(chan M, 1)
	go func() { done <- bk.store.buildState() }()
	select {
	case s := <-done:
		if s == nil {
			t.Fatal("nil state")
		}
		t.Logf("tasks=%d modules=%d", len(toMList(s["tasks"])), len(s["moduleList"].([]M)))
	case <-time.After(3 * time.Second):
		t.Fatal("buildState deadlocked")
	}
}

func TestCallTaskProjectTagsChecklistFlow(t *testing.T) {
	bk := newTestBackend(t)
	// 默认配置里扩展模块都关着；打开 projects / kanban / tags / subtasks / insights / carry
	for _, id := range []string{"projects", "kanban", "tags", "subtasks", "insights", "carry"} {
		res := callJSON(t, bk, "config:set", "modules."+id, true)
		if !truthy(res["ok"]) {
			t.Fatalf("enable %s: %v", id, res["error"])
		}
	}
	add := callJSON(t, bk, "task:add", M{"title": "交合同", "projectId": "p1", "status": "todo", "tags": []any{"#工作", "P1"}, "checklist": []any{M{"text": "法务确认", "done": false}}})
	if !truthy(add["ok"]) || str(add["id"]) == "" {
		t.Fatalf("task:add failed: %v", add)
	}
	id := str(add["id"])
	res := callJSON(t, bk, "task:update", id, M{"status": "doing", "checklist": []any{M{"id": "c1", "text": "法务确认", "done": true}}})
	if !truthy(res["ok"]) {
		t.Fatalf("task:update failed: %v", res)
	}
	res = callJSON(t, bk, "task:toggle", id, true)
	if !truthy(res["ok"]) {
		t.Fatalf("task:toggle failed: %v", res)
	}
	stateRes := callJSON(t, bk, "state:get")
	state := stateRes["state"].(M)
	tasks := toMList(state["tasks"])
	if len(tasks) != 0 {
		t.Fatalf("completed task should not be in open tasks: %d", len(tasks))
	}
	boardDone := toMList(state["boardDone"])
	if len(boardDone) != 1 || str(boardDone[0]["title"]) != "交合同" || str(boardDone[0]["projectId"]) != "p1" {
		t.Fatalf("boardDone mismatch: %v", boardDone)
	}
	// 取消完成，回到未完成
	callJSON(t, bk, "task:toggle", id, false)
	state = callJSON(t, bk, "state:get")["state"].(M)
	t0 := toMList(state["tasks"])[0]
	if str(t0["status"]) != "doing" || len(anyToStrings(t0["tags"])) != 2 || len(toMList(t0["checklist"])) != 1 {
		t.Fatalf("task fields lost: %v", t0)
	}
	if state["insights"] == nil {
		t.Fatal("insights should be present when module is on")
	}
	ins := state["insights"].(M)
	if len(toMList(ins["week"])) != 7 || intOf(ins["open"]) != 1 {
		t.Fatalf("insights mismatch: %v", ins)
	}
	// 关掉 insights 后 state 里不再出现
	callJSON(t, bk, "config:set", "modules.insights", false)
	state = callJSON(t, bk, "state:get")["state"].(M)
	if state["insights"] != nil {
		t.Fatal("insights should be nil when module is off")
	}
}

func TestCallProjectCRUDAndDeleteMovesTasks(t *testing.T) {
	bk := newTestBackend(t)
	callJSON(t, bk, "config:set", "modules.projects", true)
	if res := callJSON(t, bk, "project:add", M{"name": "A 项目"}); !truthy(res["ok"]) || str(res["id"]) == "" {
		t.Fatalf("project:add failed: %v", res)
	}
	pid := ""
	state := callJSON(t, bk, "state:get")["state"].(M)
	for _, p := range toMList(state["projects"]) {
		pid = str(p["id"])
	}
	if pid == "" {
		t.Fatal("project missing in state")
	}
	add := callJSON(t, bk, "task:add", M{"title": "归属任务", "projectId": pid})
	tid := str(add["id"])
	del := callJSON(t, bk, "project:delete", pid)
	if !truthy(del["ok"]) {
		t.Fatalf("project:delete failed: %v", del)
	}
	state = callJSON(t, bk, "state:get")["state"].(M)
	if len(toMList(state["projects"])) != 0 {
		t.Fatal("project should be tombstoned")
	}
	for _, tsk := range toMList(state["tasks"]) {
		if str(tsk["id"]) == tid && str(tsk["projectId"]) != "" {
			t.Fatalf("task should be unassigned after project delete: %v", tsk)
		}
	}
	// 关闭 projects 后项目相关 IPC 返回未启用
	callJSON(t, bk, "config:set", "modules.projects", false)
	if res := callJSON(t, bk, "project:add", M{"name": "B"}); truthy(res["ok"]) {
		t.Fatal("project:add should fail when module is off")
	}
}

func TestFolderSyncRoundTripAndMerge(t *testing.T) {
	bk := newTestBackend(t)
	dir := t.TempDir()
	callJSON(t, bk, "config:set", "sync.provider", "folder")
	callJSON(t, bk, "config:set", "sync.folder.dir", dir)
	callJSON(t, bk, "task:add", M{"title": "本地任务一"})
	callJSON(t, bk, "task:add", M{"title": "本地任务二", "tags": []any{"x"}})
	res := callJSON(t, bk, "sync:now")
	if !truthy(res["ok"]) {
		t.Fatalf("sync:now failed: %v", res)
	}
	snap, err := folderPull(dir, "")
	if err != nil || snap == nil {
		t.Fatalf("folderPull: %v %v", snap, err)
	}
	if len(toMList(snap["tasks"])) != 2 {
		t.Fatalf("expected 2 tasks in snapshot, got %d", len(toMList(snap["tasks"])))
	}
	// 远端新增一条、修改一条，再同步应合并进来
	remoteTasks := toMList(snap["tasks"])
	remoteTasks = append(remoteTasks, M{"id": "remote-1", "title": "同事设备上的任务", "createdAt": float64(nowMs()), "updatedAt": float64(nowMs()), "done": false, "deleted": false})
	remoteTasks[0]["title"] = "远端改过的标题"
	remoteTasks[0]["updatedAt"] = numf(remoteTasks[0]["updatedAt"]) + 5000
	if err := folderPush(dir, "", buildSnapshot(remoteTasks, nowMs(), nil, nil)); err != nil {
		t.Fatal(err)
	}
	res = callJSON(t, bk, "sync:now")
	if !truthy(res["ok"]) || !truthy(res["tookRemote"]) {
		t.Fatalf("second sync should take remote changes: %v", res)
	}
	state := callJSON(t, bk, "state:get")["state"].(M)
	titles := []string{}
	for _, tsk := range toMList(state["tasks"]) {
		titles = append(titles, str(tsk["title"]))
	}
	if !containsStr(titles, "同事设备上的任务") || !containsStr(titles, "远端改过的标题") {
		t.Fatalf("merged titles missing: %v", titles)
	}
}

func TestInsightsCounts(t *testing.T) {
	bk := newTestBackend(t)
	callJSON(t, bk, "config:set", "modules.insights", true)
	callJSON(t, bk, "project:add", M{"name": "P"}) // projects 模块关着会失败，先开
	callJSON(t, bk, "config:set", "modules.projects", true)
	pr := callJSON(t, bk, "project:add", M{"name": "P"})
	pid := str(pr["id"])
	a := callJSON(t, bk, "task:add", M{"title": "完成项", "projectId": pid})
	callJSON(t, bk, "task:add", M{"title": "逾期项", "due": addDaysStr(-2)})
	callJSON(t, bk, "task:add", M{"title": "普通项", "projectId": pid})
	callJSON(t, bk, "task:toggle", str(a["id"]), true)
	ins := callJSON(t, bk, "state:get")["state"].(M)["insights"].(M)
	if intOf(ins["open"]) != 2 || intOf(ins["done"]) != 1 || intOf(ins["todayDone"]) != 1 || intOf(ins["overdue"]) != 1 {
		t.Fatalf("insights counts wrong: %v", ins)
	}
	ps := toMList(ins["projectStats"])
	if len(ps) != 1 || intOf(ps[0]["done"]) != 1 || intOf(ps[0]["open"]) != 1 || intOf(ps[0]["total"]) != 2 {
		t.Fatalf("project stats wrong: %v", ps)
	}
	week := toMList(ins["week"])
	if len(week) != 7 || intOf(week[6]["count"]) != 1 {
		t.Fatalf("week stats wrong: %v", week)
	}
}

func TestNextRepeatDue(t *testing.T) {
	cases := []struct{ due, rule, today, want string }{
		{"2026-12-29", "daily", "2026-12-29", "2026-12-30"},
		{"2026-12-29", "weekly", "2026-12-29", "2027-01-05"},
		{"2026-12-29", "monthly", "2026-12-29", "2027-01-29"},
		{"2027-01-01", "weekdays", "2027-01-01", "2027-01-04"},
		{"2027-01-31", "monthly", "2027-01-31", "2027-02-28"},
		{"", "daily", "2026-12-29", "2026-12-30"},
		{"2026-12-29", "", "2026-12-29", ""},
	}
	for _, c := range cases {
		if got := nextRepeatDue(c.due, c.rule, c.today); got != c.want {
			t.Errorf("nextRepeatDue(%q,%q,%q) = %q, want %q", c.due, c.rule, c.today, got, c.want)
		}
	}
}

func TestAlwaysOnTopConfigSwitch(t *testing.T) {
	bk := newTestBackend(t)
	if v, _ := bk.store.cfgGet("alwaysOnTop").(bool); !v {
		t.Fatal("default alwaysOnTop should be true")
	}
	res := callJSON(t, bk, "config:set", "alwaysOnTop", false)
	if !truthy(res["ok"]) {
		t.Fatalf("config:set alwaysOnTop failed: %v", res)
	}
	state := callJSON(t, bk, "state:get")["state"].(M)
	if truthy(state["config"].(M)["alwaysOnTop"]) {
		t.Fatal("state should carry alwaysOnTop=false")
	}
	raw, err := os.ReadFile(bk.store.configFile)
	if err != nil || !strings.Contains(string(raw), `"alwaysOnTop": false`) {
		t.Fatalf("config.json should persist alwaysOnTop=false: %v %s", err, string(raw))
	}
}
