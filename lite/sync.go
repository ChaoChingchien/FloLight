package main

import (
	"encoding/json"
	"fmt"
	"strings"
)

var providerValueKeys = map[string][]string{
	"folder": {"dir"},
	"webdav": {"url", "username", "remotePath", "allowSelfSigned"},
	"s3":     {"endpoint", "region", "bucket", "prefix", "forcePathStyle"},
	"gdrive": {"clientId", "redirectUri"},
}

func (a *Backend) handleSyncSave(providerName string, values, secrets M) (string, error) {
	keys, ok := providerValueKeys[providerName]
	if !ok {
		return "", &appErr{"未知的同步方式"}
	}
	if providerName == "webdav" {
		if rp, exists := values["remotePath"]; exists {
			if s := strings.TrimSpace(str(rp)); !strings.HasPrefix(s, "/") {
				return "", &appErr{"远程路径需以 / 开头，例如 /home/floatdo/floatdo-sync.json"}
			}
		}
	}
	for _, k := range keys {
		if v, exists := values[k]; exists {
			if err := a.store.setConfigPath("sync."+providerName+"."+k, v); err != nil {
				return "", &appErr{err.Error()}
			}
		}
	}
	allowedSecrets := map[string][]string{
		"webdav": {"sync.webdav.password"},
		"s3":     {"sync.s3.accessKeyId", "sync.s3.secretKey"},
		"gdrive": {"sync.gdrive.clientSecret"},
		"folder": {},
	}[providerName]
	for _, key := range allowedSecrets {
		if v, exists := secrets[key]; exists {
			if s, ok := v.(string); ok && s != "" {
				_ = a.store.setSecret(key, s)
			}
		}
	}
	a.mu.Lock()
	a.syncStatus, a.syncLastError = "idle", ""
	a.mu.Unlock()
	a.broadcast()
	return okJSON(), nil
}

func (a *Backend) handleSyncTest(providerName string) (string, error) {
	if _, ok := providerValueKeys[providerName]; !ok {
		return "", &appErr{"未知的同步方式"}
	}
	p, err := a.store.makeProvider(providerName)
	if err != nil {
		return "", err
	}
	msg, err := p.Test()
	if err != nil {
		return "", err
	}
	return okJSON("message", msg), nil
}

// handleSyncNow mirrors syncNow() in main.js for folder / webdav / s3.
func (a *Backend) handleSyncNow() (string, error) {
	if !a.store.moduleOn("sync") {
		return "", &appErr{"「多端同步」模块未启用：请到「设置 → 模块」里打开"}
	}
	providerName := str(a.store.cfgGet("sync.provider"))
	if providerName == "off" || providerName == "" {
		return "", &appErr{"还没有选择同步方式，请先在「同步」里配置"}
	}
	a.mu.Lock()
	if a.syncRunning {
		a.mu.Unlock()
		return okJSON("skipped", true, "toast", "正在同步中，请稍候"), nil
	}
	a.syncRunning = true
	a.syncStatus = "syncing"
	a.syncLastError = ""
	a.mu.Unlock()
	a.broadcast()
	defer func() {
		a.mu.Lock()
		a.syncRunning = false
		a.mu.Unlock()
		a.broadcast()
	}()

	fail := func(err error) (string, error) {
		a.mu.Lock()
		a.syncStatus = "error"
		a.syncLastError = err.Error()
		a.mu.Unlock()
		return "", err
	}
	p, err := a.store.makeProvider(providerName)
	if err != nil {
		return fail(err)
	}
	remote, err := p.Pull()
	if err != nil {
		return fail(err)
	}

	a.store.mu.Lock()
	localTasks := make([]M, 0, len(a.store.tasks))
	for _, t := range a.store.tasks {
		if n := normTask(t); n != nil {
			localTasks = append(localTasks, n)
		}
	}
	localNotes := make([]M, 0, len(a.store.notes))
	for _, n := range a.store.notes {
		if x := normNote(n); x != nil {
			localNotes = append(localNotes, x)
		}
	}
	localProjects := make([]M, 0, len(a.store.projects))
	for _, pr := range a.store.projects {
		if x := normProject(pr); x != nil {
			localProjects = append(localProjects, x)
		}
	}
	a.store.mu.Unlock()

	mt, tookT, pushT := mergeTasks(localTasks, toMList(remote["tasks"]))
	mn, tookN, pushN := mergeNotes(localNotes, toMList(remote["notes"]))
	mp, tookP, pushP := mergeProjects(localProjects, toMList(remote["projects"]))
	tookRemote := tookT || tookN || tookP
	needsPush := pushT || pushN || pushP
	pushed := false

	a.store.mu.Lock()
	if remote != nil {
		if tookT {
			a.store.tasks = mt
		}
		if tookN {
			a.store.notes = mn
		}
		if tookP {
			a.store.projects = mp
		}
		if tookRemote {
			a.store.meta["localUpdatedAt"] = float64(nowMs())
		}
		if needsPush {
			snap := buildSnapshot(mt, nowMs(), mn, mp)
			err = p.Push(snap)
			if err != nil {
				a.store.mu.Unlock()
				return fail(err)
			}
			pushed = true
			a.store.tasks = toMList(snap["tasks"])
			a.store.notes = toMList(snap["notes"])
			a.store.projects = toMList(snap["projects"])
		}
	} else if len(localTasks) > 0 || len(localNotes) > 0 || len(localProjects) > 0 {
		snap := buildSnapshot(localTasks, nowMs(), localNotes, localProjects)
		err = p.Push(snap)
		if err != nil {
			a.store.mu.Unlock()
			return fail(err)
		}
		pushed = true
		a.store.tasks = toMList(snap["tasks"])
		a.store.notes = toMList(snap["notes"])
		a.store.projects = toMList(snap["projects"])
	}
	if tookRemote || pushed {
		a.store.saveDataLocked()
	}
	a.store.mu.Unlock()

	a.mu.Lock()
	a.syncStatus = "ok"
	a.syncLastSyncAt = float64(nowMs())
	a.syncLastError = ""
	a.mu.Unlock()
	a.store.mu.Lock()
	a.store.meta["syncLastAt"] = a.syncLastSyncAt
	a.store.saveDataLocked()
	a.store.mu.Unlock()

	parts := []string{}
	if pushed {
		parts = append(parts, "已上传本地改动")
	}
	if tookRemote {
		parts = append(parts, "已合并云端改动")
	}
	if len(parts) == 0 {
		parts = append(parts, "已是最新")
	}
	a.broadcast()
	return okJSON("pushed", pushed, "tookRemote", tookRemote, "toast", "同步完成："+strings.Join(parts, "，")), nil
}

func (a *Backend) syncStateForUI() M {
	a.mu.Lock()
	defer a.mu.Unlock()
	return M{"status": a.syncStatus, "lastError": a.syncLastError, "running": a.syncRunning}
}

var _ = json.Marshal
var _ = fmt.Sprintf
