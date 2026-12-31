package main

import (
	"sort"
	"strings"
	"time"
)

// ---------- work filter (mirrors src/main/dida/filter.js) ----------

func cleanList(v any, max int) []any {
	out := []any{}
	seen := map[string]bool{}
	for _, raw := range anyToStrings(v) {
		s := strings.TrimSpace(raw)
		if len([]rune(s)) > 60 {
			s = string([]rune(s)[:60])
		}
		if s == "" {
			continue
		}
		k := strings.ToLower(s)
		if seen[k] {
			continue
		}
		seen[k] = true
		out = append(out, s)
		if len(out) >= max {
			break
		}
	}
	return out
}

func cleanTagsList(v any) []any {
	arr := anyToStrings(v)
	out := make([]string, 0, len(arr))
	for _, t := range arr {
		t = strings.TrimLeft(t, "#")
		t = strings.TrimSpace(t)
		if t != "" {
			out = append(out, t)
		}
	}
	raw := make([]any, len(out))
	for i, t := range out {
		raw[i] = t
	}
	return cleanList(raw, 60)
}

func normalizeFilter(input M) M {
	mode := "exclude"
	if str(input["projectMode"]) == "include" {
		mode = "include"
	}
	return M{
		"projectMode":     mode,
		"projects":        cleanList(input["projects"], 60),
		"excludeKeywords": cleanList(input["excludeKeywords"], 60),
		"includeKeywords": cleanList(input["includeKeywords"], 60),
		"excludeTags":     cleanTagsList(input["excludeTags"]),
		"includeTags":     cleanTagsList(input["includeTags"]),
		"hideUndated":     truthy(input["hideUndated"]),
	}
}

func evaluateTask(task M, rules M) (bool, string, string) {
	if task == nil || str(task["source"]) != "dida" {
		return true, "", ""
	}
	projectID := str(task["listId"])
	selected := map[string]bool{}
	for _, p := range anyToStrings(rules["projects"]) {
		selected[p] = true
	}
	if str(rules["projectMode"]) == "include" {
		if !selected[projectID] {
			if len(anyToStrings(rules["projects"])) > 0 {
				return false, "不在选中的清单里", "project"
			}
			return false, "未选择任何要显示的清单", "project"
		}
	} else if selected[projectID] {
		return false, "所在清单已被隐藏", "project"
	}
	tagList := anyToStrings(task["tags"])
	tagsLower := make([]string, len(tagList))
	for i, t := range tagList {
		tagsLower[i] = strings.ToLower(t)
	}
	for _, ex := range anyToStrings(rules["excludeTags"]) {
		for i, t := range tagsLower {
			if t == strings.ToLower(ex) {
				return false, "含排除标签 #" + tagList[i], "excludeTag"
			}
		}
	}
	if inc := anyToStrings(rules["includeTags"]); len(inc) > 0 {
		hit := false
		for _, i := range inc {
			for _, t := range tagsLower {
				if t == strings.ToLower(i) {
					hit = true
				}
			}
		}
		if !hit {
			return false, "没有包含指定的标签", "includeTag"
		}
	}
	hay := strings.ToLower(str(task["title"]) + "\n" + str(task["notes"]) + "\n" + strings.Join(tagList, " "))
	for _, k := range anyToStrings(rules["excludeKeywords"]) {
		if k != "" && strings.Contains(hay, strings.ToLower(k)) {
			return false, "含排除关键词「" + k + "」", "excludeKeyword"
		}
	}
	if inc := anyToStrings(rules["includeKeywords"]); len(inc) > 0 {
		hit := false
		for _, k := range inc {
			if k != "" && strings.Contains(hay, strings.ToLower(k)) {
				hit = true
				break
			}
		}
		if !hit {
			return false, "不含任何包含关键词", "includeKeyword"
		}
	}
	if truthy(rules["hideUndated"]) && str(task["due"]) == "" {
		return false, "没有截止日期", "undated"
	}
	return true, "", ""
}

func applyFilter(tasks []M, rawRules M) (visible []M, hidden []M) {
	rules := normalizeFilter(rawRules)
	visible = []M{}
	hidden = []M{}
	for _, t := range tasks {
		if ok, reason, code := evaluateTask(t, rules); ok {
			visible = append(visible, t)
		} else {
			hidden = append(hidden, M{"task": t, "reason": reason, "code": code})
		}
	}
	return
}

// ---------- derived state ----------

func (s *Store) cfgGet(path string) any {
	parts := strings.Split(path, ".")
	s.mu.Lock()
	defer s.mu.Unlock()
	var node any = s.cfg
	for _, p := range parts {
		m, ok := node.(M)
		if !ok {
			return nil
		}
		node = m[p]
	}
	return node
}

func (s *Store) myName() string {
	return strings.TrimSpace(str(s.cfgGet("team.myName")))
}

func (s *Store) localOpenTasksLocked() []M {
	out := []M{}
	for _, t := range s.tasks {
		if !truthy(t["deleted"]) && !truthy(t["done"]) {
			out = append(out, t)
		}
	}
	return out
}

func (s *Store) startOfToday() float64 {
	now := time.Now()
	d := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
	return float64(d.UnixMilli())
}

func (s *Store) buildInsights() M {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.buildInsightsLocked()
}

func (s *Store) buildInsightsLocked() M {
	live := []M{}
	for _, t := range s.tasks {
		if !truthy(t["deleted"]) {
			live = append(live, t)
		}
	}
	counts := map[string]int{}
	for _, t := range live {
		if truthy(t["done"]) && numf(t["doneAt"]) > 0 {
			counts[dateStr(time.UnixMilli(int64(numf(t["doneAt"]))))]++
		}
	}
	weekdays := []string{"日", "一", "二", "三", "四", "五", "六"}
	week := []M{}
	today := todayStr()
	for i := 6; i >= 0; i-- {
		d := time.Now().AddDate(0, 0, -i)
		key := dateStr(d)
		label := "周" + weekdays[int(d.Weekday())]
		if i == 0 {
			label = "今天"
		}
		week = append(week, M{"date": key, "label": label, "count": float64(counts[key])})
	}
	openCount, doneCount, todayDone, overdue := 0, 0, 0, 0
	for _, t := range live {
		if truthy(t["done"]) {
			doneCount++
			if numf(t["doneAt"]) > 0 && dateStr(time.UnixMilli(int64(numf(t["doneAt"])))) == today {
				todayDone++
			}
			continue
		}
		openCount++
		if due := str(t["due"]); due != "" && due < today {
			overdue++
		}
	}
	projs := make([]M, 0)
	for _, p := range s.projects {
		if truthy(p["deleted"]) {
			continue
		}
		projs = append(projs, p)
	}
	sort.SliceStable(projs, func(i, j int) bool {
		if numf(projs[i]["order"]) != numf(projs[j]["order"]) {
			return numf(projs[i]["order"]) < numf(projs[j]["order"])
		}
		return numf(projs[i]["createdAt"]) < numf(projs[j]["createdAt"])
	})
	pstats := make([]M, 0, len(projs))
	for _, p := range projs {
		pid := str(p["id"])
		open, done, total := 0, 0, 0
		for _, t := range live {
			if str(t["projectId"]) != pid {
				continue
			}
			total++
			if truthy(t["done"]) {
				done++
			} else {
				open++
			}
		}
		pstats = append(pstats, M{"id": pid, "name": str(p["name"]), "color": str(p["color"]), "open": float64(open), "done": float64(done), "total": float64(total)})
	}
	return M{
		"week": week, "open": float64(openCount), "done": float64(doneCount),
		"todayDone": float64(todayDone), "overdue": float64(overdue), "projectStats": pstats,
	}
}

// buildStateLocked mirrors buildState() in src/main/main.js.
func (s *Store) buildStateLocked() M {
	cfg := s.cfg
	now := nowMs()
	mods := s.resolveModulesLocked()
	cfgFilter, _ := cfg["filter"].(M)
	didaTasks := toMList(s.dida["tasks"])
	var visibleDida, hiddenDida []M
	if mods["dida"].(bool) {
		visibleDida, hiddenDida = applyFilter(didaTasks, cfgFilter)
	} else {
		visibleDida, hiddenDida = []M{}, []M{}
	}
	dayStart := s.startOfToday()

	localOpen := []M{}
	tasks := []M{}
	for _, t := range s.localOpenTasksLocked() {
		row := cloneM(t)
		row["source"] = "local"
		row["listName"] = nil
		row["listColor"] = nil
		localOpen = append(localOpen, row)
		tasks = append(tasks, row)
	}
	tasks = append(tasks, visibleDida...)

	todayDone := []M{}
	for _, t := range s.tasks {
		if !truthy(t["deleted"]) && truthy(t["done"]) && numf(t["doneAt"]) >= dayStart {
			todayDone = append(todayDone, M{
				"id": t["id"], "title": t["title"], "source": "local", "listName": "本地待办", "listColor": "#D9552A",
				"priority": t["priority"], "completedAt": t["doneAt"], "canUndo": true,
			})
		}
	}
	for _, r := range b.recentDone {
		if numf(r["completedAt"]) >= dayStart {
			todayDone = append(todayDone, M{
				"id": r["id"], "title": r["title"], "source": "dida", "listName": r["listName"], "listColor": r["listColor"],
				"priority": 0.0, "completedAt": r["completedAt"], "canUndo": false,
			})
		}
	}
	sort.SliceStable(todayDone, func(i, j int) bool { return numf(todayDone[i]["completedAt"]) > numf(todayDone[j]["completedAt"]) })

	myName := strings.TrimSpace(str(cfg["team"].(M)["myName"]))
	teamVisible := []M{}
	if mods["team"].(bool) {
		for _, d := range toMList(s.team["dispatches"]) {
			if !truthy(d["deleted"]) {
				teamVisible = append(teamVisible, d)
			}
		}
	}
	if myName != "" && mods["team"].(bool) {
		for _, d := range teamVisible {
			if str(d["status"]) == "open" && str(d["assignee"]) == myName {
				tasks = append(tasks, M{
					"id": "team:" + str(d["id"]), "source": "team", "title": str(d["title"]), "notes": str(d["notes"]),
					"done": false, "doneAt": nil, "due": d["due"], "priority": d["priority"], "assignee": "", "from": str(d["from"]),
					"listName": nil, "listColor": nil, "createdAt": d["createdAt"], "updatedAt": d["updatedAt"],
				})
			}
		}
		doneToday := []M{}
		for _, d := range teamVisible {
			if str(d["status"]) == "done" && str(d["assignee"]) == myName && numf(d["doneAt"]) >= dayStart {
				doneToday = append(doneToday, M{
					"id": "team:" + str(d["id"]), "title": str(d["title"]), "source": "team", "listName": "团队派发",
					"listColor": "#5b7cfa", "priority": 0.0, "completedAt": d["doneAt"], "canUndo": false,
				})
			}
		}
		if len(doneToday) > 0 {
			todayDone = append(todayDone, doneToday...)
			sort.SliceStable(todayDone, func(i, j int) bool { return numf(todayDone[i]["completedAt"]) > numf(todayDone[j]["completedAt"]) })
		}
	}

	// notes
	notes := []M{}
	if mods["notes"].(bool) {
		for _, n := range s.notes {
			if !truthy(n["deleted"]) {
				notes = append(notes, M{"id": n["id"], "title": n["title"], "body": n["body"], "pinned": truthy(n["pinned"]), "createdAt": n["createdAt"], "updatedAt": n["updatedAt"]})
			}
		}
		sort.SliceStable(notes, func(i, j int) bool {
			pi, pj := 0, 0
			if truthy(notes[i]["pinned"]) {
				pi = 1
			}
			if truthy(notes[j]["pinned"]) {
				pj = 1
			}
			if pi != pj {
				return pi > pj
			}
			return numf(notes[i]["updatedAt"]) > numf(notes[j]["updatedAt"])
		})
	}

	// habits
	habits := []M{}
	if mods["habits"].(bool) {
		for _, h := range s.habits {
			habits = append(habits, M{"id": h["id"], "name": h["name"], "records": h["records"], "createdAt": h["createdAt"]})
		}
	}

	// projects (project module)
	projects := []M{}
	if mods["projects"].(bool) {
		list := []M{}
		for _, p := range s.projects {
			if !truthy(p["deleted"]) {
				list = append(list, p)
			}
		}
		sort.SliceStable(list, func(i, j int) bool {
			if numf(list[i]["order"]) != numf(list[j]["order"]) {
				return numf(list[i]["order"]) < numf(list[j]["order"])
			}
			return numf(list[i]["createdAt"]) < numf(list[j]["createdAt"])
		})
		for _, p := range list {
			projects = append(projects, M{"id": p["id"], "name": p["name"], "color": p["color"]})
		}
	}

	// boardDone (kanban module)
	boardDone := []M{}
	if mods["kanban"].(bool) {
		doneList := []M{}
		for _, t := range s.tasks {
			if !truthy(t["deleted"]) && truthy(t["done"]) {
				doneList = append(doneList, t)
			}
		}
		sort.SliceStable(doneList, func(i, j int) bool { return numf(doneList[i]["doneAt"]) > numf(doneList[j]["doneAt"]) })
		if len(doneList) > 30 {
			doneList = doneList[:30]
		}
		for _, t := range doneList {
			row := cloneM(t)
			row["source"] = "local"
			row["listName"] = nil
			row["listColor"] = nil
			boardDone = append(boardDone, row)
		}
	}

	var insights any = nil
	if mods["insights"].(bool) {
		insights = s.buildInsightsLocked()
	}

	// team object
	members := []string{}
	if myName != "" {
		members = append(members, myName)
	}
	for _, d := range teamVisible {
		for _, name := range []string{str(d["from"]), str(d["assignee"])} {
			if name != "" && !containsStr(members, name) {
				members = append(members, name)
			}
		}
	}
	byMe, toMe, openDispatches := 0, 0, 0
	for _, d := range teamVisible {
		if myName != "" && str(d["from"]) == myName {
			byMe++
		}
		if myName != "" && str(d["assignee"]) == myName {
			toMe++
		}
		if str(d["status"]) == "open" {
			openDispatches++
		}
	}
	disp := make([]M, len(teamVisible))
	for i, d := range teamVisible {
		disp[i] = cloneM(d)
	}
	sort.SliceStable(disp, func(i, j int) bool { return numf(disp[i]["createdAt"]) > numf(disp[j]["createdAt"]) })

	localDoneCount := 0
	for _, t := range s.tasks {
		if !truthy(t["deleted"]) && truthy(t["done"]) {
			localDoneCount++
		}
	}
	noteCount := 0
	for _, n := range s.notes {
		if !truthy(n["deleted"]) {
			noteCount++
		}
	}

	syncCfg, _ := cfg["sync"].(M)
	didaCfg, _ := cfg["dida"].(M)

	return M{
		"now":         float64(now),
		"tasks":       tasks,
		"todayDone":   todayDone,
		"notes":       notes,
		"habits":      habits,
		"focus":       s.focusStateLocked(),
		"modules":     mods,
		"moduleList":  s.moduleListLocked(),
		"projects":    projects,
		"boardDone":   boardDone,
		"insights":    insights,
		"hiddenCount": float64(len(hiddenDida)),
		"team": func() M {
			teamCfg, _ := cfg["team"].(M)
			tp := str(teamCfg["provider"])
			if tp != "folder" && tp != "webdav" && tp != "s3" {
				tp = "inherit"
			}
			effProvider := str(syncCfg["provider"])
			if tp != "inherit" {
				effProvider = tp
			}
			tw, _ := teamCfg["webdav"].(M)
			ts, _ := teamCfg["s3"].(M)
			supported := containsStr([]string{"folder", "webdav", "s3"}, effProvider)
			return M{
				"enabled": truthy(teamCfg["enabled"]), "myName": myName, "path": str(teamCfg["path"]),
				"intervalMin": teamCfg["intervalMin"], "teamProvider": tp, "provider": effProvider, "syncProvider": str(syncCfg["provider"]),
				"webdav": M{"url": str(tw["url"]), "username": str(tw["username"]), "allowSelfSigned": truthy(tw["allowSelfSigned"]), "hasPassword": s.hasSecretLocked("team.webdav.password")},
				"s3": M{"endpoint": str(ts["endpoint"]), "region": str(ts["region"]), "bucket": str(ts["bucket"]), "forcePathStyle": truthy(ts["forcePathStyle"]),
					"hasAccessKeyId": s.hasSecretLocked("team.s3.accessKeyId"), "hasSecretKey": s.hasSecretLocked("team.s3.secretKey")},
				"supported":   supported,
				"hasProvider": supported,
				"status":      b.teamStatus, "lastError": b.teamLastError, "lastSyncAt": b.teamLastSyncAt, "running": b.teamRunning,
				"dispatches": disp, "members": members,
				"stats": M{"byMe": float64(byMe), "toMe": float64(toMe), "open": float64(openDispatches)},
			}
		}(),
		"stats": M{
			"localOpen": float64(len(localOpen)), "localDone": float64(localDoneCount), "notes": float64(noteCount),
			"didaTotal": float64(len(didaTasks)), "hidden": float64(len(hiddenDida)),
		},
		"dida": M{
			"connected": s.didaConnectedLocked(), "hasToken": s.hasSecretLocked("dida.accessToken"),
			"hasCredentials": str(didaCfg["clientId"]) != "" && s.hasSecretLocked("dida.clientSecret"),
			"region":         str(didaCfg["region"]), "clientId": str(didaCfg["clientId"]), "redirectUri": str(didaCfg["redirectUri"]),
			"hasClientSecret": s.hasSecretLocked("dida.clientSecret"), "authMode": str(didaCfg["authMode"]),
			"autoRefreshMin": didaCfg["autoRefreshMin"], "tokenExpiresAt": didaCfg["tokenExpiresAt"],
			"lists": s.dida["lists"], "totalTasks": float64(len(didaTasks)),
			"visibleCount": float64(len(visibleDida)), "hiddenCount": float64(len(hiddenDida)),
			"syncing": b.didaSyncing, "lastSyncAt": b.didaLastSyncAt, "lastError": b.didaLastError,
			"needsAuth": b.didaNeedsAuth, "authPending": b.didaAuthPending, "fetchedAt": s.dida["fetchedAt"],
		},
		"sync": M{
			"provider": str(syncCfg["provider"]), "status": b.syncStatus, "lastSyncAt": b.syncLastSyncAt,
			"lastError": b.syncLastError, "running": b.syncRunning, "intervalMin": syncCfg["intervalMin"],
			"gdrive": M{"connected": false, "authPending": false, "hasRefreshToken": s.hasSecretLocked("sync.gdrive.refreshToken")},
		},
		"config": cfg,
		"theme":  s.effectiveThemeLocked(),
		"ai":     s.aiPublicInfoLocked(),
		"secrets": M{
			"didaClientSecret": s.hasSecretLocked("dida.clientSecret"), "webdavPassword": s.hasSecretLocked("sync.webdav.password"),
			"s3AccessKeyId": s.hasSecretLocked("sync.s3.accessKeyId"), "s3SecretKey": s.hasSecretLocked("sync.s3.secretKey"),
			"gdriveClientSecret": s.hasSecretLocked("sync.gdrive.clientSecret"), "gdriveRefreshToken": s.hasSecretLocked("sync.gdrive.refreshToken"),
			"aiApiKey": s.hasSecretLocked("ai.apiKey"),
		},
		"secureStorage": s.secure,
		"mcp":           b.mcpPublicLocked(cfg, mods["mcp"].(bool)),
		"runtime": M{
			"platform": "win32", "version": appVersion, "buildStamp": buildStamp, "dataDir": s.dir, "lite": true,
			"launchAtLogin": truthy(cfg["autoLaunch"]), "shortcutRegistered": b.hotkeyRegistered,
		},
	}
}

func (s *Store) effectiveThemeLocked() string {
	t := str(s.cfg["theme"])
	if t == "dark" || t == "light" {
		return t
	}
	return "light"
}

func (s *Store) didaConnected() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.didaConnectedLocked()
}

func (s *Store) hasSecretLocked(k string) bool { return str(s.secrets[k]) != "" }

func (s *Store) didaConnectedLocked() bool {
	didaCfg, _ := s.cfg["dida"].(M)
	if !truthy(didaCfg["connected"]) {
		return false
	}
	exp := numf(didaCfg["tokenExpiresAt"])
	if exp > 0 && float64(nowMs()) > exp {
		return false
	}
	return s.hasSecretLocked("dida.accessToken")
}

func (s *Store) buildState() M {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.buildStateLocked()
}

func (s *Store) moduleListLocked() []M {
	out := make([]M, 0, len(modules))
	for _, m := range modules {
		on := s.moduleOnLocked(m.ID)
		out = append(out, M{
			"id": m.ID, "name": m.Name, "kind": m.Kind, "tab": m.Tab,
			"defaultOn": m.DefaultOn, "desc": m.Desc, "on": on,
		})
	}
	return out
}

func (s *Store) aiPublicInfoLocked() M {
	a, _ := s.cfg["ai"].(M)
	return M{
		"provider": str(a["provider"]), "baseUrl": str(a["baseUrl"]), "model": str(a["model"]),
		"transcribeModel": str(a["transcribeModel"]), "hasKey": s.hasSecretLocked("ai.apiKey"),
		"ready": s.aiConfiguredLocked(), "presets": aiPresets(),
	}
}

func (s *Store) focusStateLocked() M {
	meta, _ := s.meta["focus"].(M)
	count, minutes := 0, 0
	if meta != nil && str(meta["date"]) == todayStr() {
		count = intOf(meta["count"])
		minutes = intOf(meta["minutes"])
	}
	return M{
		"active": truthy(b.focus["active"]), "endsAt": numf(b.focus["endsAt"]), "startedAt": numf(b.focus["startedAt"]),
		"durationMin": numf(b.focus["durationMin"]), "countToday": float64(count), "minutesToday": float64(minutes),
	}
}

func (s *Store) aiConfiguredLocked() bool {
	a, _ := s.cfg["ai"].(M)
	url := strings.TrimSpace(str(a["baseUrl"]))
	model := strings.TrimSpace(str(a["model"]))
	if url == "" || model == "" {
		return false
	}
	if s.hasSecretLocked("ai.apiKey") {
		return true
	}
	l := strings.ToLower(url)
	return strings.HasPrefix(l, "http://127.0.0.1") || strings.HasPrefix(l, "http://localhost") || strings.HasPrefix(l, "http://[::1]")
}

func (s *Store) setConfigPath(path string, value any) error {
	if !allowedConfigPath(path) {
		return &appErr{"不允许修改的设置项：" + path}
	}
	// 团队凭据强制走 DPAPI secrets.json，禁止通过 config:set 写入 config.json 明文
	if strings.HasPrefix(path, "team.") {
		leafName := path[strings.LastIndexByte(path, '.')+1:]
		if leafName == "password" || leafName == "secretKey" || leafName == "accessKeyId" || leafName == "token" {
			return &appErr{"团队凭据请使用 secret:set 保存，不能写入 config.json：" + path}
		}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if path == "filter" {
		if m, ok := value.(M); ok {
			s.cfg["filter"] = normalizeFilter(m)
		}
		s.saveConfigLocked()
		return nil
	}
	parts := strings.Split(path, ".")
	node := s.cfg
	for i := 0; i < len(parts)-1; i++ {
		next, ok := node[parts[i]].(M)
		if !ok {
			return &appErr{"未知的设置项：" + path}
		}
		node = next
	}
	leaf := parts[len(parts)-1]
	def := defaultConfig()
	defNode := def
	for i := 0; i < len(parts)-1; i++ {
		defNode, _ = defNode[parts[i]].(M)
	}
	defVal, exists := defNode[leaf]
	if !exists {
		return &appErr{"未知的设置项：" + path}
	}
	var v any = value
	switch defVal.(type) {
	case bool:
		v = truthy(value)
	case float64:
		f := numf(value)
		if !jsonNumValid(value) {
			return &appErr{"设置项需要是数字：" + path}
		}
		if leaf == "opacity" {
			if f < 0.45 {
				f = 0.45
			}
			if f > 1 {
				f = 1
			}
		}
		if leaf == "intervalMin" || leaf == "autoRefreshMin" {
			if f < 1 {
				f = 1
			}
			if f > 240 {
				f = 240
			}
		}
		if leaf == "tokenObtainedAt" || leaf == "tokenExpiresAt" || leaf == "tokenExpiresIn" {
			if f < 0 {
				f = 0
			}
		}
		v = f
	case string:
		s := strings.TrimSpace(str(value))
		if len([]rune(s)) > 1500 {
			s = string([]rune(s)[:1500])
		}
		v = s
	case []any:
		v = cleanList(value, 200)
	}
	if path == "theme" {
		s2 := str(v)
		if s2 != "light" && s2 != "dark" && s2 != "system" {
			return &appErr{"主题只能是 light、dark 或 system"}
		}
	}
	if path == "widget.tab" {
		t := str(v)
		if t != "all" && t != "today" && t != "important" {
			return &appErr{"无效的筛选页签"}
		}
	}
	if path == "sync.s3.region" && str(v) == "" {
		v = "auto"
	}
	if path == "sync.s3.prefix" {
		v = strings.TrimLeft(str(v), "/")
	}
	if path == "team.provider" {
		tp := str(v)
		if tp != "inherit" && tp != "folder" && tp != "webdav" && tp != "s3" {
			return &appErr{"团队存储方式只能是 inherit、folder、webdav 或 s3"}
		}
	}
	if path == "team.s3.region" && str(v) == "" {
		v = "auto"
	}
	if path == "team.myName" {
		v = cleanSpaces(str(v))
		if len([]rune(str(v))) > 40 {
			v = string([]rune(str(v))[:40])
		}
	}
	node[leaf] = v
	s.saveConfigLocked()
	return nil
}

func jsonNumValid(v any) bool {
	switch v.(type) {
	case float64, int, int64, int32:
		return true
	}
	return false
}
