package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"
)

const teamFileName = "floatdo-team.json"

type teamProvider struct {
	kind     string // folder / webdav / s3
	dir      string
	fileName string
	webdav   M
	s3       M
}

func (a *Backend) makeTeamProvider() (teamProvider, error) {
	if !a.store.moduleOn("team") {
		return teamProvider{}, &appErr{"「团队协作」模块未启用：请到「设置 → 模块」里打开"}
	}
	a.store.mu.Lock()
	defer a.store.mu.Unlock()
	syncCfg, _ := a.store.cfg["sync"].(M)
	providerName := str(syncCfg["provider"])
	teamPath := strings.TrimSpace(str(a.store.cfg["team"].(M)["path"]))
	switch providerName {
	case "folder":
		folder, _ := syncCfg["folder"].(M)
		dir := teamPath
		if dir == "" {
			dir = str(folder["dir"])
		}
		if dir == "" {
			return teamProvider{}, &appErr{"请先在「多端同步」里填写同步文件夹，或在团队协作里填写「团队文件夹」"}
		}
		return teamProvider{kind: "folder", dir: dir, fileName: teamFileName}, nil
	case "webdav":
		wd, _ := syncCfg["webdav"].(M)
		if str(wd["url"]) == "" {
			return teamProvider{}, &appErr{"请先在「多端同步」里配置 WebDAV 地址与账号，团队协作会复用它们"}
		}
		settings := cloneM(wd)
		settings["password"] = str(a.store.secrets["sync.webdav.password"])
		if teamPath == "" {
			teamPath = "/floatdo/floatdo-team.json"
		}
		settings["remotePath"] = teamPath
		return teamProvider{kind: "webdav", webdav: settings, fileName: teamFileName}, nil
	case "s3":
		s3cfg, _ := syncCfg["s3"].(M)
		prefix := teamPath
		if prefix == "" {
			prefix = "team/"
		}
		prefix = strings.TrimLeft(prefix, "/")
		if prefix != "" && !strings.HasSuffix(prefix, "/") {
			prefix += "/"
		}
		settings := cloneM(s3cfg)
		settings["prefix"] = prefix
		settings["accessKeyId"] = str(a.store.secrets["sync.s3.accessKeyId"])
		settings["secretKey"] = str(a.store.secrets["sync.s3.secretKey"])
		return teamProvider{kind: "s3", s3: settings, fileName: teamFileName}, nil
	case "gdrive":
		return teamProvider{}, &appErr{"团队协作暂不支持 Google Drive 直连，请把「多端同步」改为 文件夹 / WebDAV / S3 兼容"}
	}
	return teamProvider{}, &appErr{"团队协作需要先在「多端同步」里选好同步方式（文件夹 / WebDAV / S3 兼容）"}
}

func (p teamProvider) pull() (M, error) {
	switch p.kind {
	case "folder":
		raw, err := os.ReadFile(filepath.Join(p.dir, p.fileName))
		if err != nil {
			if os.IsNotExist(err) {
				return nil, nil
			}
			return nil, &appErr{"读取团队文件失败：" + err.Error()}
		}
		if strings.TrimSpace(string(raw)) == "" {
			return nil, nil
		}
		var m M
		if json.Unmarshal(raw, &m) != nil {
			return nil, &appErr{"团队文件不是有效的 JSON"}
		}
		return m, nil
	case "webdav":
		base := strings.TrimRight(strings.TrimSpace(str(p.webdav["url"])), "/")
		if !strings.HasPrefix(base, "http://") && !strings.HasPrefix(base, "https://") {
			return nil, &appErr{"请填写 WebDAV 地址"}
		}
		remote := "/" + strings.TrimLeft(strings.TrimSpace(str(p.webdav["remotePath"])), "/")
		res, data, err := webdavRequest("GET", base+"/"+encodeSegments(remote), nil, nil, str(p.webdav["username"]), str(p.webdav["password"]), truthy(p.webdav["allowSelfSigned"]))
		if err != nil {
			return nil, err
		}
		if res.StatusCode == 404 {
			return nil, nil
		}
		if res.StatusCode < 200 || res.StatusCode >= 300 {
			return nil, webdavExplain(res.StatusCode, "读取团队文件")
		}
		if strings.TrimSpace(string(data)) == "" {
			return nil, nil
		}
		var m M
		if json.Unmarshal(data, &m) != nil {
			return nil, &appErr{"团队文件不是有效的 JSON"}
		}
		return m, nil
	case "s3":
		prefix := strings.TrimLeft(str(p.s3["prefix"]), "/")
		if prefix != "" && !strings.HasSuffix(prefix, "/") {
			prefix += "/"
		}
		status, data, err := s3Do(p.s3, "GET", prefix+p.fileName, nil, "")
		if err != nil {
			return nil, err
		}
		if status == 404 {
			return nil, nil
		}
		if status < 200 || status >= 300 {
			return nil, s3Explain(status, data, "读取团队文件")
		}
		var m M
		if json.Unmarshal(data, &m) != nil {
			return nil, &appErr{"团队文件不是有效的 JSON"}
		}
		return m, nil
	}
	return nil, &appErr{"未知的团队存储"}
}

func (p teamProvider) push(snap M) error {
	body, _ := json.Marshal(snap)
	switch p.kind {
	case "folder":
		if err := os.MkdirAll(p.dir, 0o755); err != nil {
			return &appErr{"无法创建团队文件夹：" + err.Error()}
		}
		tmp := filepath.Join(p.dir, p.fileName+".tmp")
		if err := os.WriteFile(tmp, body, 0o644); err != nil {
			return &appErr{"写入团队文件失败：" + err.Error()}
		}
		return os.Rename(tmp, filepath.Join(p.dir, p.fileName))
	case "webdav":
		base := strings.TrimRight(strings.TrimSpace(str(p.webdav["url"])), "/")
		remote := "/" + strings.TrimLeft(strings.TrimSpace(str(p.webdav["remotePath"])), "/")
		parts := strings.Split(strings.Trim(remote, "/"), "/")
		for i := 1; i < len(parts); i++ {
			dir := "/" + strings.Join(parts[:i], "/")
			_, _, _ = webdavRequest("MKCOL", base+"/"+encodeSegments(dir), nil, nil, str(p.webdav["username"]), str(p.webdav["password"]), truthy(p.webdav["allowSelfSigned"]))
		}
		res, _, err := webdavRequest("PUT", base+"/"+encodeSegments(remote), map[string]string{"Content-Type": "application/json; charset=utf-8"}, body, str(p.webdav["username"]), str(p.webdav["password"]), truthy(p.webdav["allowSelfSigned"]))
		if err != nil {
			return err
		}
		if res.StatusCode < 200 || res.StatusCode >= 300 {
			return webdavExplain(res.StatusCode, "上传团队文件")
		}
		return nil
	case "s3":
		prefix := strings.TrimLeft(str(p.s3["prefix"]), "/")
		if prefix != "" && !strings.HasSuffix(prefix, "/") {
			prefix += "/"
		}
		status, data, err := s3Do(p.s3, "PUT", prefix+p.fileName, body, "application/json; charset=utf-8")
		if err != nil {
			return err
		}
		if status < 200 || status >= 300 {
			return s3Explain(status, data, "上传团队文件")
		}
		return nil
	}
	return &appErr{"未知的团队存储"}
}

func (p teamProvider) test() (string, error) {
	switch p.kind {
	case "folder":
		if err := os.MkdirAll(p.dir, 0o755); err != nil {
			return "", &appErr{"无法创建团队文件夹：" + err.Error()}
		}
		probe := filepath.Join(p.dir, fmt.Sprintf(".floatdo-probe-%d.json", nowMs()))
		if err := os.WriteFile(probe, []byte(`{"probe":1}`), 0o644); err != nil {
			return "", &appErr{"写入测试文件失败：" + err.Error()}
		}
		_ = os.Remove(probe)
		return "团队文件夹可读写：" + p.dir, nil
	case "webdav":
		base := strings.TrimRight(strings.TrimSpace(str(p.webdav["url"])), "/")
		remote := "/" + strings.TrimLeft(strings.TrimSpace(str(p.webdav["remotePath"])), "/")
		probe := "/" + strings.TrimLeft(strings.TrimSpace(str(p.webdav["remotePath"])), "/")
		if idx := strings.LastIndex(probe, "/"); idx >= 0 {
			probe = probe[:idx+1] + fmt.Sprintf(".floatdo-probe-%d.json", nowMs())
		}
		res, _, err := webdavRequest("PUT", base+"/"+encodeSegments(probe), map[string]string{"Content-Type": "application/json"}, []byte(`{"probe":1}`), str(p.webdav["username"]), str(p.webdav["password"]), truthy(p.webdav["allowSelfSigned"]))
		if err != nil {
			return "", err
		}
		if res.StatusCode < 200 || res.StatusCode >= 300 {
			return "", webdavExplain(res.StatusCode, "写入测试文件")
		}
		return "团队 WebDAV 可读写：" + remote, nil
	case "s3":
		prefix := strings.TrimLeft(str(p.s3["prefix"]), "/")
		if prefix != "" && !strings.HasSuffix(prefix, "/") {
			prefix += "/"
		}
		probe := prefix + fmt.Sprintf(".floatdo-probe-%d.json", nowMs())
		status, data, err := s3Do(p.s3, "PUT", probe, []byte(`{"probe":1}`), "application/json")
		if err != nil {
			return "", err
		}
		if status < 200 || status >= 300 {
			return "", s3Explain(status, data, "写入测试对象")
		}
		_, _, _ = s3Do(p.s3, "DELETE", probe, nil, "")
		return "团队 S3 可读写：" + prefix + teamFileName, nil
	}
	return "", &appErr{"未知的团队存储"}
}

func normalizeTeamSnapshot(raw M) M {
	if raw == nil {
		return nil
	}
	if _, ok := raw["dispatches"].([]any); !ok {
		return nil
	}
	out := []M{}
	seen := map[string]bool{}
	for _, d := range toMList(raw["dispatches"]) {
		n := normDispatch(d)
		if n == nil || seen[str(n["id"])] {
			continue
		}
		seen[str(n["id"])] = true
		out = append(out, n)
	}
	now := nowMs()
	cut := float64(now - 60*24*3600*1000)
	kept := []M{}
	for _, d := range out {
		if truthy(d["deleted"]) {
			ts := numf(d["deletedAt"])
			if ts == 0 {
				ts = numf(d["updatedAt"])
			}
			if ts < cut {
				continue
			}
		}
		kept = append(kept, d)
	}
	res := cloneM(raw)
	if res == nil {
		res = M{}
	}
	sv := numf(raw["schemaVersion"])
	if sv < float64(snapshotSchemaVersion) {
		sv = float64(snapshotSchemaVersion)
	}
	res["app"] = "floatdo-team"
	res["version"] = float64(1)
	res["schemaVersion"] = sv
	res["updatedAt"] = numf(raw["updatedAt"])
	res["dispatches"] = kept
	return res
}

var knownTeamSnapshotKeys = map[string]bool{
	"app": true, "version": true, "schemaVersion": true, "updatedAt": true, "dispatches": true,
}

// withTeamSnapshotExtras 保留远端团队快照里的未知顶层字段与更高 schemaVersion。
func withTeamSnapshotExtras(snap, extra M) M {
	if snap == nil || extra == nil {
		return snap
	}
	for k, v := range extra {
		if knownTeamSnapshotKeys[k] {
			continue
		}
		if _, exists := snap[k]; !exists {
			snap[k] = cloneAny(v)
		}
	}
	if ev := numf(extra["schemaVersion"]); ev > numf(snap["schemaVersion"]) {
		snap["schemaVersion"] = ev
	}
	return snap
}

func buildTeamSnapshot(dispatches []M, now int64) M {
	clean := []M{}
	for _, d := range dispatches {
		if n := normDispatch(d); n != nil {
			clean = append(clean, n)
		}
	}
	cut := float64(now - 60*24*3600*1000)
	kept := []M{}
	for _, d := range clean {
		if truthy(d["deleted"]) {
			ts := numf(d["deletedAt"])
			if ts == 0 {
				ts = numf(d["updatedAt"])
			}
			if ts < cut {
				continue
			}
		}
		kept = append(kept, d)
	}
	return M{"app": "floatdo-team", "version": float64(1), "schemaVersion": float64(snapshotSchemaVersion), "updatedAt": float64(now), "dispatches": kept}
}

func (a *Backend) teamDispatchListLocked() []M {
	return toMList(a.store.team["dispatches"])
}

func (a *Backend) replaceDispatches(list []M) {
	a.store.mu.Lock()
	defer a.store.mu.Unlock()
	arr := make([]any, len(list))
	for i, d := range list {
		arr[i] = d
	}
	a.store.team["dispatches"] = arr
	a.store.meta["localUpdatedAt"] = float64(nowMs())
	a.store.saveDataLocked()
}

func (a *Backend) handleTeamSave(values M) (string, error) {
	_ = a.store.setConfigPath("team.enabled", truthy(values["enabled"]))
	name := cleanSpaces(str(values["myName"]))
	if len([]rune(name)) > 40 {
		name = string([]rune(name)[:40])
	}
	_ = a.store.setConfigPath("team.myName", name)
	path := strings.TrimSpace(str(values["path"]))
	if len([]rune(path)) > 300 {
		path = string([]rune(path)[:300])
	}
	_ = a.store.setConfigPath("team.path", path)
	interval := intOf(values["intervalMin"])
	if interval < 1 {
		interval = 5
	}
	if interval > 240 {
		interval = 240
	}
	_ = a.store.setConfigPath("team.intervalMin", float64(interval))
	a.mu.Lock()
	a.teamStatus, a.teamLastError = "idle", ""
	a.mu.Unlock()
	a.broadcast()
	if truthy(a.store.cfgGet("team.enabled")) && a.myName() != "" {
		a.scheduleTeamSync()
	}
	return okJSON(), nil
}

func (a *Backend) handleTeamTest() (string, error) {
	if err := a.requireModule("team"); err != nil {
		return "", err
	}
	if a.myName() == "" {
		return "", &appErr{"请先填写「我的名字」"}
	}
	p, err := a.makeTeamProvider()
	if err != nil {
		return "", err
	}
	msg, err := p.test()
	if err != nil {
		return "", err
	}
	return okJSON("message", msg), nil
}

func (a *Backend) handleTeamSync() (string, error) {
	if err := a.requireModule("team"); err != nil {
		return "", err
	}
	if !truthy(a.store.cfgGet("team.enabled")) {
		return "", &appErr{"还没有开启团队协作，请先在「设置 → 团队协作」里打开"}
	}
	if a.myName() == "" {
		return "", &appErr{"请先填写「我的名字」，同事才能把任务派给你"}
	}
	a.mu.Lock()
	if a.teamRunning {
		a.mu.Unlock()
		return okJSON("skipped", true, "toast", "团队同步进行中，请稍候"), nil
	}
	a.teamRunning = true
	a.teamStatus = "syncing"
	a.teamLastError = ""
	a.mu.Unlock()
	a.broadcast()
	fail := func(err error) (string, error) {
		a.mu.Lock()
		a.teamRunning = false
		a.teamStatus = "error"
		a.teamLastError = err.Error()
		a.mu.Unlock()
		a.broadcast()
		return "", err
	}
	p, err := a.makeTeamProvider()
	if err != nil {
		return fail(err)
	}
	remote, err := p.pull()
	if err != nil {
		return fail(err)
	}
	var snapRemote M
	if remote != nil {
		snapRemote = normalizeTeamSnapshot(remote)
		if snapRemote == nil {
			return fail(&appErr{"团队文件格式不正确（不是浮光团队文件），已停止同步以免覆盖"})
		}
	}
	local := []M{}
	for _, d := range a.teamDispatchListLocked() {
		if n := normDispatch(d); n != nil {
			local = append(local, n)
		}
	}
	var merged []M
	var tookRemote, needsPush bool
	if snapRemote != nil {
		merged, tookRemote, needsPush = mergeByKey(local, toMList(snapRemote["dispatches"]), normDispatch, []string{"deleted", "title", "notes", "assignee", "from", "due", "priority", "status"})
	} else {
		merged, tookRemote, needsPush = local, false, len(local) > 0
	}
	pushed := false
	if snapRemote != nil {
		if tookRemote {
			a.replaceDispatches(merged)
		}
		if needsPush {
			snap := withTeamSnapshotExtras(buildTeamSnapshot(merged, nowMs()), snapRemote)
			if err := p.push(snap); err != nil {
				return fail(err)
			}
			a.replaceDispatches(toMList(snap["dispatches"]))
			pushed = true
		}
	} else if len(local) > 0 {
		snap := buildTeamSnapshot(local, nowMs())
		if err := p.push(snap); err != nil {
			return fail(err)
		}
		a.replaceDispatches(toMList(snap["dispatches"]))
		pushed = true
	}
	a.mu.Lock()
	a.teamRunning = false
	a.teamStatus = "ok"
	a.teamLastSyncAt = float64(nowMs())
	a.teamLastError = ""
	a.mu.Unlock()
	parts := []string{}
	if pushed {
		parts = append(parts, "已上传团队改动")
	}
	if tookRemote {
		parts = append(parts, "已合并团队新动态")
	}
	if len(parts) == 0 {
		parts = append(parts, "已是最新")
	}
	a.broadcast()
	return okJSON("pushed", pushed, "tookRemote", tookRemote, "toast", "团队同步完成："+strings.Join(parts, "，")), nil
}

func (a *Backend) handleDispatchAdd(payload M) (string, error) {
	if err := a.requireModule("team"); err != nil {
		return "", err
	}
	if !truthy(a.store.cfgGet("team.enabled")) {
		return "", &appErr{"请先在「设置 → 团队协作」开启团队协作"}
	}
	myName := a.myName()
	if myName == "" {
		return "", &appErr{"请先在「设置 → 团队协作」填写「我的名字」"}
	}
	title := cleanSpaces(str(payload["title"]))
	if title == "" {
		return "", &appErr{"请填写要派发的任务内容"}
	}
	if len([]rune(title)) > 200 {
		title = string([]rune(title)[:200])
	}
	assignee := cleanSpaces(str(payload["assignee"]))
	if assignee == "" {
		return "", &appErr{"请填写负责人（同事的名字）"}
	}
	if len([]rune(assignee)) > 40 {
		assignee = string([]rune(assignee)[:40])
	}
	now := float64(nowMs())
	due := ""
	if d := str(payload["due"]); isDateStr(d) {
		due = d
	}
	var dueAny any
	if due != "" {
		dueAny = due
	}
	notes := str(payload["notes"])
	if len([]rune(notes)) > 2000 {
		notes = string([]rune(notes)[:2000])
	}
	d := M{
		"id": newID(), "title": title, "notes": notes, "assignee": assignee, "from": myName, "due": dueAny,
		"priority": float64(intOf(payload["priority"])), "status": "open", "createdAt": now, "updatedAt": now,
		"doneAt": nil, "deleted": false, "deletedAt": nil,
	}
	a.store.mu.Lock()
	a.store.team["dispatches"] = append(a.store.team["dispatches"].([]any), d)
	a.store.saveDataLocked()
	a.store.mu.Unlock()
	a.broadcast()
	a.scheduleTeamSync()
	return okJSON("id", d["id"], "toast", "已派发给 "+assignee+"，稍后自动同步给团队"), nil
}

func (a *Backend) findDispatchLocked(id string) M {
	for _, d := range toMList(a.store.team["dispatches"]) {
		if str(d["id"]) == id && !truthy(d["deleted"]) {
			return d
		}
	}
	return nil
}

func (a *Backend) handleDispatchUpdate(id string, patch M) (string, error) {
	a.store.mu.Lock()
	d := a.findDispatchLocked(id)
	if d == nil {
		a.store.mu.Unlock()
		return "", &appErr{"派发不存在或已撤回"}
	}
	if _, ok := patch["title"]; ok {
		title := cleanSpaces(str(patch["title"]))
		if title == "" {
			a.store.mu.Unlock()
			return "", &appErr{"派发内容不能为空"}
		}
		d["title"] = title
	}
	if _, ok := patch["notes"]; ok {
		n := str(patch["notes"])
		if len([]rune(n)) > 2000 {
			n = string([]rune(n)[:2000])
		}
		d["notes"] = n
	}
	if _, ok := patch["assignee"]; ok {
		d["assignee"] = cleanSpaces(str(patch["assignee"]))
	}
	if _, ok := patch["due"]; ok {
		dd := str(patch["due"])
		if isDateStr(dd) {
			d["due"] = dd
		} else {
			d["due"] = nil
		}
	}
	if _, ok := patch["priority"]; ok {
		p := intOf(patch["priority"])
		if p < 0 || p > 3 {
			p = 0
		}
		d["priority"] = float64(p)
	}
	d["updatedAt"] = float64(nowMs())
	a.store.saveDataLocked()
	a.store.mu.Unlock()
	a.broadcast()
	a.scheduleTeamSync()
	return okJSON(), nil
}

func (a *Backend) setDispatchStatus(id, status string) error {
	a.store.mu.Lock()
	defer a.store.mu.Unlock()
	d := a.findDispatchLocked(id)
	if d == nil {
		return &appErr{"派发不存在或已撤回"}
	}
	now := float64(nowMs())
	d["status"] = status
	if status == "done" {
		d["doneAt"] = now
	} else {
		d["doneAt"] = nil
	}
	d["updatedAt"] = now
	a.store.saveDataLocked()
	return nil
}

func (a *Backend) handleDispatchComplete(id string, done bool) (string, error) {
	status := "open"
	if done {
		status = "done"
	}
	if err := a.setDispatchStatus(id, status); err != nil {
		return "", err
	}
	a.broadcast()
	a.scheduleTeamSync()
	return okJSON(), nil
}

func (a *Backend) handleDispatchDelete(id string) (string, error) {
	a.store.mu.Lock()
	d := a.findDispatchLocked(id)
	if d == nil {
		a.store.mu.Unlock()
		return "", &appErr{"派发不存在或已撤回"}
	}
	now := float64(nowMs())
	d["deleted"] = true
	d["deletedAt"] = now
	d["updatedAt"] = now
	a.store.saveDataLocked()
	a.store.mu.Unlock()
	a.broadcast()
	a.scheduleTeamSync()
	return okJSON("toast", "已撤回该派发"), nil
}

var _ = time.Now
