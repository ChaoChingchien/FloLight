package main

import (
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
)

// M is a generic JSON object, used so the lite build can read / write the same
// data.json / config.json files as the Electron build (and share sync snapshots).
type M = map[string]any

func nowMs() int64 { return time.Now().UnixMilli() }

func newID() string {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b) // UUID-ish, unique enough and sync-stable
}

func str(v any) string {
	if s, ok := v.(string); ok {
		return s
	}
	return ""
}

func truthy(v any) bool {
	switch x := v.(type) {
	case bool:
		return x
	case string:
		return x != ""
	case float64:
		return x != 0
	case nil:
		return false
	default:
		return true
	}
}

func numf(v any) float64 {
	switch x := v.(type) {
	case float64:
		return x
	case int:
		return float64(x)
	case int64:
		return float64(x)
	case json.Number:
		f, _ := x.Float64()
		return f
	}
	return 0
}

func intOf(v any) int { return int(numf(v)) }

func cloneM(m M) M {
	b, _ := json.Marshal(m)
	var out M
	_ = json.Unmarshal(b, &out)
	return out
}

func cloneAny(v any) any {
	b, _ := json.Marshal(v)
	var out any
	_ = json.Unmarshal(b, &out)
	return out
}

func cleanSpaces(s string) string { return strings.Join(strings.Fields(s), " ") }

func pad2(n int) string { return fmt.Sprintf("%02d", n) }

func dateStr(t time.Time) string {
	return fmt.Sprintf("%d-%s-%s", t.Year(), pad2(int(t.Month())), pad2(t.Day()))
}

func todayStr() string { return dateStr(time.Now()) }

func addDaysStr(n int) string {
	d := time.Now()
	d = d.AddDate(0, 0, n)
	return dateStr(d)
}

var dateRe = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}$`)

func isDateStr(s string) bool {
	if !dateRe.MatchString(s) {
		return false
	}
	_, err := time.ParseInLocation("2006-01-02", s, time.Local)
	return err == nil
}

func containsStr(list []string, s string) bool {
	for _, x := range list {
		if x == s {
			return true
		}
	}
	return false
}

func strSlice(v any) []string {
	arr, ok := v.([]any)
	if !ok {
		return []string{}
	}
	out := make([]string, 0, len(arr))
	for _, x := range arr {
		if s, ok := x.(string); ok {
			out = append(out, s)
		}
	}
	return out
}

// toMList accepts both freshly built []M slices and JSON-decoded []any lists.
func toMList(v any) []M {
	if list, ok := v.([]M); ok {
		return list
	}
	return anySlice(v)
}

func anySlice(v any) []M {
	arr, ok := v.([]any)
	if !ok {
		return []M{}
	}
	out := make([]M, 0, len(arr))
	for _, x := range arr {
		if m, ok := x.(M); ok {
			out = append(out, m)
		}
	}
	return out
}

// ---------- modules ----------

type Module struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Kind      string `json:"kind"`
	Tab       any    `json:"tab"`
	DefaultOn bool   `json:"defaultOn"`
	Desc      string `json:"desc"`
}

var modules = []Module{
	{"dida", "滴答清单", "base", "dida", true, "连接滴答清单 / TickTick，把工作清单里的未完成任务浮到桌面上，勾选完成自动回写。关掉后：浮窗不再拉取、不再显示滴答任务与筛选入口。"},
	{"sync", "多端同步", "base", "sync", true, "通过同步文件夹、群晖 WebDAV、S3 兼容存储或 Google Drive 在多台电脑 / 手机之间同步本地待办与笔记。关掉后：不再上传下载，其它设备照常工作。"},
	{"ai", "AI 助手", "base", "ai", true, "接入 Magpie / OpenAI 兼容大模型：今日简报、任务拆解、笔记整理、录音纪要与自由提问。关掉后：浮窗的「AI」视图、笔记里的「AI 整理」和设置入口全部隐藏。"},
	{"notes", "笔记", "base", nil, true, "浮窗里的第二个视图：随手记、自动保存、置顶，跟待办一起同步。关掉后：只剩待办，笔记数据保留。"},
	{"team", "团队协作", "base", "team", true, "同事接入同一份团队文件，互相派发任务并回传完成回执（复用多端同步的存储）。关掉后：浮窗不显示「来自某某」的派发，也不再有团队同步。"},
	{"focus", "专注计时（番茄钟）", "ext", nil, false, "在浮窗里开始一段专注倒计时（15 / 25 / 45 / 60 分钟），结束时系统通知，并统计今天完成了几个专注。"},
	{"habits", "习惯打卡", "ext", nil, false, "在浮窗里维护每日习惯（喝水、站起来走走、复盘…），一键打卡，看连续打卡天数与最近 7 天记录。"},
	{"repeat", "重复任务", "ext", nil, false, "给本地待办设置重复（每天 / 工作日 / 每周 / 每月）；完成后自动生成下一次，适合周报、例会、固定巡检这类任务。"},
	{"matrix", "四象限矩阵", "ext", nil, false, "把当前待办按「重要 × 紧急」分到四个象限，一眼看清先做哪件事；在象限里也能直接勾选完成。"},
	{"projects", "多项目", "ext", nil, false, "给本地待办分组到不同项目：浮窗顶部出现项目筛选条，可新建 / 删除项目，任务可归属项目；新任务自动归到当前选中的项目。关掉后：项目条消失，任务按原样保留。"},
	{"kanban", "看板视图", "ext", nil, false, "浮窗新增「看板」视图：本机待办按「待办 / 进行中 / 已完成」三列展示，可拖拽或点按钮推进；配合「多项目」可只看某个项目的看板。"},
	{"subtasks", "子任务清单", "ext", nil, false, "给一条待办拆出可逐项勾选的步骤：任务行显示「已完成/总数」，编辑任务时增删步骤，全部勾完不会自动完成任务。关掉后：步骤数据保留、界面不显示。"},
	{"tags", "标签", "ext", nil, false, "给本地待办打 #标签：快速添加时直接写 #工作 #P1 会自动识别，编辑任务时可增删标签，上方出现标签筛选。关掉后：标签数据保留、不显示。"},
	{"insights", "统计复盘", "ext", nil, false, "浮窗新增「统计」视图：近 7 天完成趋势、当前未完成 / 逾期 / 今日完成数量，以及各项目的进度。"},
	{"carry", "逾期顺延", "ext", nil, false, "逾期的本机待办行上出现「今天 / 明天」快捷按钮，一键把日期挪到今天或明天，不用打开编辑器。"},
	{"mcp", "本地 MCP 服务", "ext", nil, false, "在本机 127.0.0.1 上开启 MCP（Model Context Protocol）接口，仅接受 Bearer Token 鉴权，让支持 MCP 的 AI 客户端读取 / 新增待办、读取笔记、查看团队派发。关掉后：服务立即停止、端口释放。"},
}

func moduleDefaultOn(id string) bool {
	for _, m := range modules {
		if m.ID == id {
			return m.DefaultOn && m.Kind == "base"
		}
	}
	return false
}

func (s *Store) moduleOn(id string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.moduleOnLocked(id)
}

func (s *Store) moduleOnLocked(id string) bool {
	mods, _ := s.cfg["modules"].(M)
	if mods != nil {
		if v, ok := mods[id].(bool); ok {
			return v
		}
	}
	return moduleDefaultOn(id)
}

func (s *Store) resolveModules() M {
	out := M{}
	for _, m := range modules {
		out[m.ID] = s.moduleOn(m.ID)
	}
	return out
}

func (s *Store) resolveModulesLocked() M {
	out := M{}
	for _, m := range modules {
		out[m.ID] = s.moduleOnLocked(m.ID)
	}
	return out
}

func (s *Store) moduleList() []M {
	out := make([]M, 0, len(modules))
	for _, m := range modules {
		out = append(out, M{
			"id": m.ID, "name": m.Name, "kind": m.Kind, "tab": m.Tab,
			"defaultOn": m.DefaultOn, "desc": m.Desc, "on": s.moduleOn(m.ID),
		})
	}
	return out
}

// ---------- defaults ----------

var projectColors = []string{"#D9552A", "#3B82F6", "#10B981", "#8B5CF6", "#F59E0B", "#EC4899", "#14B8A6", "#64748B"}

func cleanProjectColor(v string) string {
	if len(v) == 7 && v[0] == '#' {
		ok := true
		for _, c := range v[1:] {
			if !((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F')) {
				ok = false
				break
			}
		}
		if ok {
			return v
		}
	}
	return projectColors[0]
}

func defaultFilter() M {
	return M{
		"projectMode": "exclude", "projects": []any{}, "excludeKeywords": []any{},
		"includeKeywords": []any{}, "excludeTags": []any{}, "includeTags": []any{}, "hideUndated": false,
	}
}

func defaultConfig() M {
	mods := M{}
	for _, m := range modules {
		mods[m.ID] = m.DefaultOn && m.Kind == "base"
	}
	return M{
		"theme": "light", "opacity": 1.0, "alwaysOnTop": true, "autoLaunch": false,
		"reminders": true, "shortcutEnabled": true, "shortcut": "CommandOrControl+Alt+T",
		"window": M{"x": nil, "y": nil, "width": 364.0, "height": 560.0},
		"widget": M{"collapsed": false, "tab": "all"},
		"dida": M{
			"region": "cn", "clientId": "", "redirectUri": "http://127.0.0.1:53682/callback",
			"autoRefreshMin": 10.0, "connected": false, "authMode": "", "tokenObtainedAt": 0.0, "tokenExpiresAt": 0.0,
		},
		"filter": defaultFilter(),
		"ai": M{
			"provider": "openai", "baseUrl": "https://api.openai.com/v1",
			"model": "gpt-4o-mini", "transcribeModel": "whisper-1",
		},
		"team": M{
			"enabled": false, "myName": "", "path": "", "intervalMin": 5.0,
			"provider": "inherit",
			"webdav":   M{"url": "", "username": "", "allowSelfSigned": false},
			"s3":       M{"endpoint": "", "region": "auto", "bucket": "", "forcePathStyle": true},
		},
		"mcp":  M{"port": 38471.0},
		"modules": mods,
		"sync": M{
			"provider": "off", "intervalMin": 5.0,
			"folder":     M{"dir": ""},
			"webdav":     M{"url": "", "username": "", "remotePath": "/floatdo/floatdo-sync.json", "allowSelfSigned": false},
			"s3":         M{"endpoint": "", "region": "auto", "bucket": "", "prefix": "floatdo/", "forcePathStyle": true},
			"gdrive":     M{"clientId": "", "redirectUri": "http://127.0.0.1:53683/callback", "tokenObtainedAt": 0.0, "tokenExpiresIn": 0.0},
		},
	}
}

func mergeDefaults(def, loaded any) any {
	dm, ok := def.(M)
	if !ok {
		if loaded == nil {
			return cloneAny(def)
		}
		return loaded
	}
	lm, ok := loaded.(M)
	if !ok {
		return cloneAny(def)
	}
	out := cloneM(dm)
	for k, v := range lm {
		if dv, exists := out[k]; exists {
			if _, isMap := dv.(M); isMap {
				out[k] = mergeDefaults(dv, v)
				continue
			}
		}
		out[k] = v
	}
	return out
}

var allowedConfigPrefixes = []string{
	"theme", "opacity", "alwaysOnTop", "autoLaunch", "reminders", "shortcutEnabled", "shortcut",
	"widget", "filter", "dida.region", "dida.clientId", "dida.redirectUri", "dida.autoRefreshMin",
	"dida.authMode", "ai.provider", "ai.baseUrl", "ai.model", "ai.transcribeModel",
	"team.enabled", "team.myName", "team.path", "team.intervalMin", "team.provider", "team.webdav", "team.s3", "modules",
	"mcp.port",
	"sync.provider", "sync.intervalMin", "sync.folder", "sync.webdav", "sync.s3", "sync.gdrive",
}

func allowedConfigPath(p string) bool {
	for _, pre := range allowedConfigPrefixes {
		if p == pre || strings.HasPrefix(p, pre+".") {
			return true
		}
	}
	return false
}

var secretKeys = []string{
	"dida.clientSecret", "dida.accessToken", "dida.refreshToken", "sync.webdav.password",
	"sync.s3.accessKeyId", "sync.s3.secretKey", "sync.gdrive.clientSecret", "sync.gdrive.accessToken",
	"sync.gdrive.refreshToken", "ai.apiKey", "mcp.token",
	"team.webdav.password", "team.s3.accessKeyId", "team.s3.secretKey",
}

func defaultData() ([]M, []M, []M, []M, M, M, M) {
	return []M{}, []M{}, []M{}, []M{}, M{"dispatches": []any{}}, M{"tasks": []any{}, "lists": []any{}, "fetchedAt": 0.0}, M{}
}

// ---------- Store ----------

type Store struct {
	mu          sync.Mutex
	dir         string
	configFile  string
	dataFile    string
	secretsFile string
	cfg         M
	tasks       []M
	notes       []M
	projects    []M
	habits      []M
	team        M
	dida        M
	meta        M
	secrets              M
	secure               bool
	secretsDecryptFailed bool
}

func NewStore(dir string) *Store {
	s := &Store{
		dir: dir, configFile: filepath.Join(dir, "config.json"), dataFile: filepath.Join(dir, "data.json"),
		secretsFile: filepath.Join(dir, "secrets.json"),
	}
	s.load()
	return s
}

func (s *Store) load() {
	_ = os.MkdirAll(s.dir, 0o755)
	s.cfg = defaultConfig()
	if raw, err := os.ReadFile(s.configFile); err == nil {
		var loaded M
		if json.Unmarshal(raw, &loaded) == nil {
			s.cfg = mergeDefaults(defaultConfig(), loaded).(M)
		}
	}
	// normalize constrained values
	if f, ok := s.cfg["filter"].(M); ok {
		s.cfg["filter"] = normalizeFilter(f)
	}
	if op := numf(s.cfg["opacity"]); op < 0.45 {
		s.cfg["opacity"] = 0.45
	} else if op > 1 {
		s.cfg["opacity"] = 1.0
	}
	if t := str(s.cfg["theme"]); t != "light" && t != "dark" && t != "system" {
		s.cfg["theme"] = "light"
	}
	if w, ok := s.cfg["widget"].(M); ok {
		if tab := str(w["tab"]); tab != "all" && tab != "today" && tab != "important" {
			w["tab"] = "all"
		}
		w["collapsed"] = truthy(w["collapsed"])
	}
	if win, ok := s.cfg["window"].(M); ok {
		wd := numf(win["width"])
		if wd < 300 {
			wd = 300
		} else if wd > 640 {
			wd = 640
		}
		win["width"] = wd
		hd := numf(win["height"])
		if hd < 380 {
			hd = 380
		} else if hd > 900 {
			hd = 900
		}
		win["height"] = hd
	}

	s.tasks, s.notes, s.projects, s.habits, s.team, s.dida, s.meta = defaultData()
	if raw, err := os.ReadFile(s.dataFile); err == nil {
		var loaded M
		if json.Unmarshal(raw, &loaded) == nil {
			for _, t := range toMList(loaded["tasks"]) {
				if n := normTask(t); n != nil {
					s.tasks = append(s.tasks, n)
				}
			}
			for _, n := range toMList(loaded["notes"]) {
				if x := normNote(n); x != nil {
					s.notes = append(s.notes, x)
				}
			}
			for _, p := range toMList(loaded["projects"]) {
				if x := normProject(p); x != nil {
					s.projects = append(s.projects, x)
				}
			}
			for _, h := range toMList(loaded["habits"]) {
				if x := normHabit(h); x != nil {
					s.habits = append(s.habits, x)
				}
			}
			if team, ok := loaded["team"].(M); ok {
				s.team = M{"dispatches": []any{}}
				for _, d := range toMList(team["dispatches"]) {
					if x := normDispatch(d); x != nil {
						s.team["dispatches"] = append(s.team["dispatches"].([]any), x)
					}
				}
			}
			if dida, ok := loaded["dida"].(M); ok {
				s.dida = M{"tasks": []any{}, "lists": []any{}, "fetchedAt": numf(dida["fetchedAt"])}
				for _, t := range toMList(dida["tasks"]) {
					if str(t["id"]) != "" {
						s.dida["tasks"] = append(s.dida["tasks"].([]any), t)
					}
				}
				for _, l := range toMList(dida["lists"]) {
					if str(l["id"]) != "" {
						s.dida["lists"] = append(s.dida["lists"].([]any), l)
					}
				}
			}
			if m, ok := loaded["meta"].(M); ok {
				s.meta = m
			}
		}
	}
	s.secrets = M{}
	s.secure = dpapiAvailable()
	s.secretsDecryptFailed = false
	legacyPlain := false
	if raw, err := os.ReadFile(s.secretsFile); err == nil {
		var loaded M
		if json.Unmarshal(raw, &loaded) == nil {
			if str(loaded["format"]) == "dpapi" {
				decrypted := false
				if data, derr := base64.StdEncoding.DecodeString(str(loaded["data"])); derr == nil {
					if plain, uerr := dpapiUnprotect(data); uerr == nil {
						var dec M
						if json.Unmarshal(plain, &dec) == nil {
							s.secrets = dec
							decrypted = true
						}
					}
				}
				if !decrypted {
					// 解密失败时保留原 secrets.json，避免退出 flush() 用空 map 覆盖破坏原文件。
					s.secretsDecryptFailed = true
					s.secure = false
				}
			} else if len(loaded) > 0 {
				// 旧版明文 secrets.json：直接读取；下一次保存时自动迁移为 DPAPI 加密格式。
				s.secrets = loaded
				legacyPlain = true
			}
		}
	}
	// 将旧版 config.json 中明文保存的 mcp.token 自动迁入 secrets.json 并删除原明文字段。
	if m, ok := s.cfg["mcp"].(M); ok && m != nil {
		if _, exists := m["token"]; exists {
			if !s.secretsDecryptFailed {
				if oldTok := strings.TrimSpace(str(m["token"])); oldTok != "" {
					if str(s.secrets["mcp.token"]) == "" {
						s.secrets["mcp.token"] = oldTok
						legacyPlain = true
					}
				}
			}
			// 旧明文 token 不留在 config.json（即使解密失败也先从配置里剔除，避免下次明文写入）。
			delete(m, "token")
			s.saveConfigLocked()
		}
	}
	if legacyPlain && dpapiAvailable() && !s.secretsDecryptFailed {
		s.saveSecretsLocked()
	}
}

func (s *Store) writeAtomic(path string, data []byte) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, path)
}

func (s *Store) saveConfigLocked() {
	b, _ := json.MarshalIndent(s.cfg, "", "  ")
	_ = s.writeAtomic(s.configFile, b)
}

func (s *Store) saveDataLocked() {
	s.ensureDailyBackupLocked()
	out := M{
		"version": 1, "tasks": s.tasks, "notes": s.notes, "projects": s.projects,
		"habits": s.habits, "team": s.team, "dida": s.dida, "meta": s.meta,
	}
	b, _ := json.Marshal(out)
	_ = s.writeAtomic(s.dataFile, b)
}

// ensureDailyBackupLocked 在写入 data.json 之前，按天在 backups/ 保留最近 7 份快照。
// 同一天只保留当天第一次写入前的那份（当天结束时若需要可手动导出备份）。
func (s *Store) ensureDailyBackupLocked() {
	if _, err := os.Stat(s.dataFile); err != nil {
		return // 还没有数据文件，无需备份
	}
	dir := filepath.Join(s.dir, "backups")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return
	}
	target := filepath.Join(dir, "data-"+todayStr()+".json")
	if _, err := os.Stat(target); os.IsNotExist(err) {
		if raw, rerr := os.ReadFile(s.dataFile); rerr == nil {
			_ = os.WriteFile(target, raw, 0o600)
		}
	}
	pruneDataBackups(dir, 7)
}

// pruneDataBackups 只保留 backups/ 里按文件名排序最新的 keep 份 data-YYYY-MM-DD.json。
func pruneDataBackups(dir string, keep int) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return
	}
	names := []string{}
	for _, e := range entries {
		n := e.Name()
		if e.IsDir() || !strings.HasPrefix(n, "data-") || !strings.HasSuffix(n, ".json") {
			continue
		}
		names = append(names, n)
	}
	sort.Strings(names)
	if len(names) <= keep {
		return
	}
	for _, n := range names[:len(names)-keep] {
		_ = os.Remove(filepath.Join(dir, n))
	}
}

func (s *Store) saveSecretsLocked() {
	if s.secretsDecryptFailed {
		return
	}
	plain, _ := json.Marshal(s.secrets)
	if dpapiAvailable() {
		if enc, err := dpapiProtect(plain); err == nil {
			wrap := M{
				"format": "dpapi", "v": float64(1),
				"data": base64.StdEncoding.EncodeToString(enc),
			}
			b, _ := json.Marshal(wrap)
			if s.writeAtomic(s.secretsFile, b) == nil {
				s.secure = true
				return
			}
		}
	}
	// DPAPI 不可用或加密失败时退回旧明文格式（设置页「数据」会显示安全提示）。
	s.secure = false
	_ = s.writeAtomic(s.secretsFile, plain)
}

func (s *Store) flush() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.saveConfigLocked()
	s.saveDataLocked()
	s.saveSecretsLocked()
}

func (s *Store) getSecret(k string) string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return str(s.secrets[k])
}

func (s *Store) hasSecret(k string) bool { return s.getSecret(k) != "" }

func (s *Store) setSecret(k, v string) error {
	if !containsStr(secretKeys, k) {
		return fmt.Errorf("不允许保存的凭据项：%s", k)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if v == "" {
		delete(s.secrets, k)
	} else {
		if len(v) > 4096 {
			v = v[:4096]
		}
		// 用户主动重新写入密钥后允许恢复持久化保存。
		s.secretsDecryptFailed = false
		s.secrets[k] = v
	}
	s.saveSecretsLocked()
	return nil
}

func (s *Store) touchLocked() { s.meta["localUpdatedAt"] = float64(nowMs()) }

// ---------- normalization (mirrors src/main/sync/merge.js) ----------

func normTags(raw any) []any {
	out := []any{}
	seen := map[string]bool{}
	for _, x := range anyToStrings(raw) {
		t := strings.TrimLeft(strings.TrimSpace(x), "#")
		t = strings.Join(strings.Fields(t), "")
		if len([]rune(t)) > 20 {
			t = string([]rune(t)[:20])
		}
		if t != "" && !seen[t] {
			seen[t] = true
			out = append(out, t)
		}
		if len(out) >= 8 {
			break
		}
	}
	return out
}

func anyToStrings(v any) []string {
	arr, ok := v.([]any)
	if !ok {
		return nil
	}
	out := make([]string, 0, len(arr))
	for _, x := range arr {
		if s, ok := x.(string); ok {
			out = append(out, s)
		}
	}
	return out
}

func normChecklist(raw any) []any {
	out := []any{}
	for _, x := range toMList(raw) {
		text := cleanSpaces(str(x["text"]))
		if r := []rune(text); len(r) > 200 {
			text = string(r[:200])
		}
		if text == "" {
			continue
		}
		id := str(x["id"])
		if id == "" {
			id = fmt.Sprintf("c%d", len(out)+1)
		}
		if len(id) > 40 {
			id = id[:40]
		}
		out = append(out, M{"id": id, "text": text, "done": truthy(x["done"])})
		if len(out) >= 30 {
			break
		}
	}
	return out
}

var dueTimeRe = regexp.MustCompile(`^([01]?\d|2[0-3]):([0-5]\d)$`)

// normDueTime 把 "9:30" / "09:30" 规整成 "09:30"；无效返回 ""。
func normDueTime(v string) string {
	m := dueTimeRe.FindStringSubmatch(strings.TrimSpace(v))
	if m == nil {
		return ""
	}
	h := 0
	for _, c := range m[1] {
		h = h*10 + int(c-'0')
	}
	return fmt.Sprintf("%02d:%s", h, m[2])
}

// computeDueAt 根据日期 + 时刻（本地时区）生成 RFC3339 时间字符串。
func computeDueAt(due, dueTime string) string {
	if !isDateStr(due) || dueTime == "" {
		return ""
	}
	t, err := time.ParseInLocation("2006-01-02 15:04", due+" "+dueTime, time.Local)
	if err != nil {
		return ""
	}
	return t.Format(time.RFC3339)
}

func normTask(raw M) M {
	if raw == nil {
		return nil
	}
	id := str(raw["id"])
	if id == "" {
		return nil
	}
	if len(id) > 80 {
		id = id[:80]
	}
	title := str(raw["title"])
	if len([]rune(title)) > 500 {
		title = string([]rune(title)[:500])
	}
	deleted := truthy(raw["deleted"])
	if title == "" && !deleted {
		return nil
	}
	notes := str(raw["notes"])
	if len([]rune(notes)) > 5000 {
		notes = string([]rune(notes)[:5000])
	}
	due := ""
	if d := str(raw["due"]); isDateStr(d) {
		due = d
	}
	dueTime := normDueTime(str(raw["dueTime"]))
	dueAtStr := ""
	if due != "" && dueTime != "" {
		dueAtStr = computeDueAt(due, dueTime)
	}
	assignee := strings.TrimSpace(str(raw["assignee"]))
	if len([]rune(assignee)) > 40 {
		assignee = string([]rune(assignee)[:40])
	}
	repeat := str(raw["repeat"])
	if !containsStr([]string{"daily", "weekdays", "weekly", "monthly"}, repeat) {
		repeat = ""
	}
	priority := intOf(raw["priority"])
	if priority < 0 || priority > 3 {
		priority = 0
	}
	status := str(raw["status"])
	if status != "todo" && status != "doing" {
		status = ""
	}
	projectID := str(raw["projectId"])
	if len(projectID) > 80 {
		projectID = projectID[:80]
	}
	var dueAny any
	if due != "" {
		dueAny = due
	}
	var dueTimeAny any
	if dueTime != "" {
		dueTimeAny = dueTime
	}
	var dueAtAny any
	if dueAtStr != "" {
		dueAtAny = dueAtStr
	}
	var doneAt any
	if raw["doneAt"] != nil {
		doneAt = numf(raw["doneAt"])
	}
	var deletedAt any
	if raw["deletedAt"] != nil {
		deletedAt = numf(raw["deletedAt"])
	}
	var repeatAny any
	if repeat != "" {
		repeatAny = repeat
	}
	// 保留未知字段（高版本客户端写入的新字段），避免本端合并 / 推送时互相抹除。
	out := cloneM(raw)
	if out == nil {
		out = M{}
	}
	out["id"] = id
	out["title"] = title
	out["notes"] = notes
	out["done"] = truthy(raw["done"])
	out["doneAt"] = doneAt
	out["due"] = dueAny
	out["dueTime"] = dueTimeAny
	out["dueAt"] = dueAtAny
	out["priority"] = float64(priority)
	out["assignee"] = assignee
	out["repeat"] = repeatAny
	out["projectId"] = projectID
	out["status"] = status
	out["tags"] = normTags(raw["tags"])
	out["checklist"] = normChecklist(raw["checklist"])
	out["createdAt"] = numf(raw["createdAt"])
	out["updatedAt"] = numf(raw["updatedAt"])
	out["deleted"] = deleted
	out["deletedAt"] = deletedAt
	out["order"] = numf(raw["order"])
	return out
}

func normNote(raw M) M {
	id := str(raw["id"])
	if id == "" {
		return nil
	}
	if len(id) > 80 {
		id = id[:80]
	}
	title := str(raw["title"])
	if len([]rune(title)) > 200 {
		title = string([]rune(title)[:200])
	}
	body := str(raw["body"])
	if len([]rune(body)) > 20000 {
		body = string([]rune(body)[:20000])
	}
	deleted := truthy(raw["deleted"])
	if title == "" && body == "" && !deleted && numf(raw["createdAt"]) == 0 {
		return nil
	}
	var deletedAt any
	if raw["deletedAt"] != nil {
		deletedAt = numf(raw["deletedAt"])
	}
	out := cloneM(raw)
	if out == nil {
		out = M{}
	}
	out["id"] = id
	out["title"] = title
	out["body"] = body
	out["pinned"] = truthy(raw["pinned"])
	out["createdAt"] = numf(raw["createdAt"])
	out["updatedAt"] = numf(raw["updatedAt"])
	out["deleted"] = deleted
	out["deletedAt"] = deletedAt
	return out
}

func normProject(raw M) M {
	id := str(raw["id"])
	if id == "" {
		return nil
	}
	if len(id) > 80 {
		id = id[:80]
	}
	name := cleanSpaces(str(raw["name"]))
	if len([]rune(name)) > 60 {
		name = string([]rune(name)[:60])
	}
	deleted := truthy(raw["deleted"])
	if name == "" && !deleted {
		return nil
	}
	var deletedAt any
	if raw["deletedAt"] != nil {
		deletedAt = numf(raw["deletedAt"])
	}
	out := cloneM(raw)
	if out == nil {
		out = M{}
	}
	out["id"] = id
	out["name"] = name
	out["color"] = cleanProjectColor(str(raw["color"]))
	out["createdAt"] = numf(raw["createdAt"])
	out["updatedAt"] = numf(raw["updatedAt"])
	out["deleted"] = deleted
	out["deletedAt"] = deletedAt
	out["order"] = numf(raw["order"])
	return out
}

func normHabit(raw M) M {
	id := str(raw["id"])
	name := cleanSpaces(str(raw["name"]))
	if id == "" || name == "" {
		return nil
	}
	recs := []any{}
	for _, r := range anyToStrings(raw["records"]) {
		if r != "" {
			recs = append(recs, r)
		}
	}
	return M{"id": id, "name": name, "records": recs, "createdAt": numf(raw["createdAt"]), "updatedAt": numf(raw["updatedAt"])}
}

func normDispatch(raw M) M {
	id := str(raw["id"])
	title := cleanSpaces(str(raw["title"]))
	if id == "" || title == "" {
		return nil
	}
	status := str(raw["status"])
	if status != "done" {
		status = "open"
	}
	due := str(raw["due"])
	var dueAny any
	if isDateStr(due) {
		dueAny = due
	}
	var doneAt any
	if raw["doneAt"] != nil {
		doneAt = numf(raw["doneAt"])
	}
	out := cloneM(raw)
	if out == nil {
		out = M{}
	}
	out["id"] = id
	out["title"] = title
	out["notes"] = str(raw["notes"])
	out["assignee"] = str(raw["assignee"])
	out["from"] = str(raw["from"])
	out["due"] = dueAny
	out["priority"] = float64(intOf(raw["priority"]))
	out["status"] = status
	out["createdAt"] = numf(raw["createdAt"])
	out["updatedAt"] = numf(raw["updatedAt"])
	out["doneAt"] = doneAt
	out["deleted"] = truthy(raw["deleted"])
	out["deletedAt"] = raw["deletedAt"]
	return out
}

// ---------- merge (LWW, same semantics as JS) ----------

func mergeByKey(local, remote []M, norm func(M) M, fields []string) (out []M, tookRemote, needsPush bool) {
	lm := map[string]M{}
	rm := map[string]M{}
	for _, x := range local {
		if n := norm(x); n != nil {
			lm[str(n["id"])] = n
		}
	}
	for _, x := range remote {
		if n := norm(x); n != nil {
			rm[str(n["id"])] = n
		}
	}
	ids := map[string]bool{}
	for k := range lm {
		ids[k] = true
	}
	for k := range rm {
		ids[k] = true
	}
	for id := range ids {
		l, hasL := lm[id]
		r, hasR := rm[id]
		switch {
		case hasL && !hasR:
			out = append(out, l)
			needsPush = true
		case !hasL && hasR:
			out = append(out, r)
			tookRemote = true
		default:
			lu, ru := numf(l["updatedAt"]), numf(r["updatedAt"])
			if ru > lu {
				out = append(out, r)
				tookRemote = true
			} else {
				out = append(out, l)
				diff := lu > ru
				for _, f := range fields {
					if !diff && !jsonEqual(l[f], r[f]) {
						diff = true
					}
				}
				if diff {
					needsPush = true
				}
			}
		}
	}
	sort.Slice(out, func(i, j int) bool {
		ci, cj := numf(out[i]["createdAt"]), numf(out[j]["createdAt"])
		if ci != cj {
			return ci < cj
		}
		return str(out[i]["id"]) < str(out[j]["id"])
	})
	return
}

func jsonEqual(a, b any) bool {
	ab, _ := json.Marshal(a)
	bb, _ := json.Marshal(b)
	return string(ab) == string(bb)
}

var taskMergeFields = []string{
	"deleted", "done", "title", "due", "dueTime", "dueAt", "priority", "assignee", "repeat", "projectId", "status", "tags", "checklist",
}

func mergeTasks(local, remote []M) ([]M, bool, bool) {
	return mergeByKey(local, remote, normTask, taskMergeFields)
}

func mergeNotes(local, remote []M) ([]M, bool, bool) {
	return mergeByKey(local, remote, normNote, []string{"deleted", "title", "body", "pinned"})
}

func mergeProjects(local, remote []M) ([]M, bool, bool) {
	return mergeByKey(local, remote, normProject, []string{"deleted", "name", "color"})
}

func pruneTombstones(list []M, now int64, days int) []M {
	cut := float64(now - int64(days)*24*3600*1000)
	out := make([]M, 0, len(list))
	for _, t := range list {
		if truthy(t["deleted"]) {
			ts := numf(t["deletedAt"])
			if ts == 0 {
				ts = numf(t["updatedAt"])
			}
			if ts < cut {
				continue
			}
		}
		out = append(out, t)
	}
	return out
}

// snapshotSchemaVersion 当前轻量版写出的快照结构版本。
// schemaVersion=2：任务包含 dueTime/dueAt、tags/checklist 等字段，且合并时会保留未知字段。
const snapshotSchemaVersion = 2

var knownSnapshotKeys = map[string]bool{
	"app": true, "version": true, "schemaVersion": true, "updatedAt": true,
	"tasks": true, "notes": true, "projects": true,
}

// withSnapshotExtras 在推送前把远端快照里的未知顶层字段（以及更高的 schemaVersion）带到本地构造的快照上，
// 避免不同版本的客户端互相抹除新字段。
func withSnapshotExtras(snap, extra M) M {
	if snap == nil || extra == nil {
		return snap
	}
	for k, v := range extra {
		if knownSnapshotKeys[k] {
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

func buildSnapshot(tasks []M, now int64, notes []M, projects []M) M {
	ct := make([]M, 0, len(tasks))
	for _, t := range tasks {
		if n := normTask(t); n != nil {
			ct = append(ct, n)
		}
	}
	cn := make([]M, 0, len(notes))
	for _, n := range notes {
		if x := normNote(n); x != nil {
			cn = append(cn, x)
		}
	}
	cp := make([]M, 0, len(projects))
	for _, p := range projects {
		if x := normProject(p); x != nil {
			cp = append(cp, x)
		}
	}
	return M{
		"app": "floatdo", "version": float64(1), "schemaVersion": float64(snapshotSchemaVersion),
		"updatedAt": float64(now),
		"tasks": pruneTombstones(ct, now, 30), "notes": pruneTombstones(cn, now, 30), "projects": pruneTombstones(cp, now, 30),
	}
}

func normalizeSnapshot(raw M) M {
	if raw == nil {
		return nil
	}
	if _, ok := raw["tasks"].([]any); !ok {
		return nil
	}
	uniq := func(arr []M, norm func(M) M) []M {
		out := []M{}
		seen := map[string]bool{}
		for _, x := range arr {
			n := norm(x)
			if n == nil || seen[str(n["id"])] {
				continue
			}
			seen[str(n["id"])] = true
			out = append(out, n)
		}
		return out
	}
	out := cloneM(raw)
	if out == nil {
		out = M{}
	}
	sv := numf(raw["schemaVersion"])
	if sv < float64(snapshotSchemaVersion) {
		sv = float64(snapshotSchemaVersion)
	}
	out["app"] = "floatdo"
	out["version"] = float64(1)
	out["schemaVersion"] = sv
	out["updatedAt"] = numf(raw["updatedAt"])
	out["tasks"] = uniq(toMList(raw["tasks"]), normTask)
	out["notes"] = uniq(toMList(raw["notes"]), normNote)
	out["projects"] = uniq(toMList(raw["projects"]), normProject)
	return out
}

// ---------- local tasks / notes / projects / habits / dispatches ----------

func (s *Store) findTaskLocked(id string) M {
	for _, t := range s.tasks {
		if str(t["id"]) == id && !truthy(t["deleted"]) {
			return t
		}
	}
	return nil
}

func (s *Store) addTask(payload M) (M, error) {
	title := cleanSpaces(str(payload["title"]))
	if title == "" {
		return nil, fmt.Errorf("任务内容不能为空")
	}
	if len([]rune(title)) > 300 {
		title = string([]rune(title)[:300])
	}
	now := float64(nowMs())
	due := ""
	if d := str(payload["due"]); isDateStr(d) {
		due = d
	}
	dueTime := normDueTime(str(payload["dueTime"]))
	var dueAny any
	if due != "" {
		dueAny = due
	}
	var dueTimeAny any
	if dueTime != "" {
		dueTimeAny = dueTime
	}
	var dueAtAny any
	if dueAt := computeDueAt(due, dueTime); dueAt != "" {
		dueAtAny = dueAt
	}
	priority := intOf(payload["priority"])
	if priority < 0 || priority > 3 {
		priority = 0
	}
	repeat := str(payload["repeat"])
	if !containsStr([]string{"daily", "weekdays", "weekly", "monthly"}, repeat) {
		repeat = ""
	}
	var repeatAny any
	if repeat != "" {
		repeatAny = repeat
	}
	status := str(payload["status"])
	if status != "todo" && status != "doing" {
		status = ""
	}
	projectID := str(payload["projectId"])
	if len(projectID) > 80 {
		projectID = projectID[:80]
	}
	notes := str(payload["notes"])
	if len([]rune(notes)) > 2000 {
		notes = string([]rune(notes)[:2000])
	}
	task := M{
		"id": newID(), "title": title, "notes": notes, "done": false, "doneAt": nil, "due": dueAny,
		"dueTime": dueTimeAny, "dueAt": dueAtAny, "allDay": dueTime == "" && due != "",
		"priority": float64(priority), "assignee": cleanSpaces(str(payload["assignee"])), "repeat": repeatAny,
		"projectId": projectID, "status": status, "tags": normTags(payload["tags"]), "checklist": normChecklist(payload["checklist"]),
		"createdAt": now, "updatedAt": now, "deleted": false, "deletedAt": nil, "order": float64(len(s.tasks) + 1),
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if order, ok := task["order"]; ok {
		maxOrder := 0.0
		for _, x := range s.tasks {
			if o := numf(x["order"]); o > maxOrder {
				maxOrder = o
			}
		}
		if maxOrder > 0 {
			task["order"] = maxOrder + 1
		}
		_ = order
	}
	s.tasks = append(s.tasks, task)
	s.touchLocked()
	s.saveDataLocked()
	return task, nil
}

func (s *Store) updateTask(id string, patch M) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	t := s.findTaskLocked(id)
	if t == nil {
		return fmt.Errorf("任务不存在或已删除")
	}
	if _, ok := patch["title"]; ok {
		title := cleanSpaces(str(patch["title"]))
		if title == "" {
			return fmt.Errorf("任务内容不能为空")
		}
		if len([]rune(title)) > 300 {
			title = string([]rune(title)[:300])
		}
		t["title"] = title
	}
	if _, ok := patch["notes"]; ok {
		n := str(patch["notes"])
		if len([]rune(n)) > 2000 {
			n = string([]rune(n)[:2000])
		}
		t["notes"] = n
	}
	if _, ok := patch["due"]; ok {
		d := str(patch["due"])
		if isDateStr(d) {
			t["due"] = d
		} else {
			t["due"] = nil
		}
	}
	if _, ok := patch["dueTime"]; ok {
		dt := normDueTime(str(patch["dueTime"]))
		if dt != "" {
			t["dueTime"] = dt
		} else {
			t["dueTime"] = nil
		}
	}
	if _, dueChanged := patch["due"]; dueChanged || func() bool { _, ok := patch["dueTime"]; return ok }() {
		dueStr := str(t["due"])
		dtStr := str(t["dueTime"])
		if !isDateStr(dueStr) {
			t["dueTime"] = nil
			dtStr = ""
		}
		if dueAt := computeDueAt(dueStr, dtStr); dueAt != "" {
			t["dueAt"] = dueAt
			t["allDay"] = false
		} else {
			t["dueAt"] = nil
			t["allDay"] = isDateStr(dueStr) && dtStr == ""
		}
	}
	if _, ok := patch["priority"]; ok {
		p := intOf(patch["priority"])
		if p < 0 || p > 3 {
			p = 0
		}
		t["priority"] = float64(p)
	}
	if _, ok := patch["assignee"]; ok {
		a := cleanSpaces(str(patch["assignee"]))
		if len([]rune(a)) > 40 {
			a = string([]rune(a)[:40])
		}
		t["assignee"] = a
	}
	if _, ok := patch["repeat"]; ok {
		r := str(patch["repeat"])
		if containsStr([]string{"daily", "weekdays", "weekly", "monthly"}, r) {
			t["repeat"] = r
		} else {
			t["repeat"] = nil
		}
	}
	if _, ok := patch["projectId"]; ok {
		p := str(patch["projectId"])
		if len(p) > 80 {
			p = p[:80]
		}
		t["projectId"] = p
	}
	if _, ok := patch["status"]; ok {
		st := str(patch["status"])
		if st == "todo" || st == "doing" {
			t["status"] = st
		} else {
			t["status"] = ""
		}
	}
	if _, ok := patch["tags"]; ok {
		t["tags"] = normTags(patch["tags"])
	}
	if _, ok := patch["checklist"]; ok {
		t["checklist"] = normChecklist(patch["checklist"])
	}
	t["updatedAt"] = float64(nowMs())
	s.touchLocked()
	s.saveDataLocked()
	return nil
}

func (s *Store) setTaskDone(id string, done bool) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	t := s.findTaskLocked(id)
	if t == nil {
		return fmt.Errorf("任务不存在或已删除")
	}
	now := float64(nowMs())
	t["done"] = done
	if done {
		t["doneAt"] = now
	} else {
		t["doneAt"] = nil
	}
	t["updatedAt"] = now
	s.touchLocked()
	s.saveDataLocked()
	return nil
}

func (s *Store) deleteTask(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	t := s.findTaskLocked(id)
	if t == nil {
		return fmt.Errorf("任务不存在或已删除")
	}
	now := float64(nowMs())
	t["deleted"] = true
	t["deletedAt"] = now
	t["updatedAt"] = now
	s.touchLocked()
	s.saveDataLocked()
	return nil
}

func (s *Store) addNote(payload M) (M, error) {
	title := cleanSpaces(str(payload["title"]))
	body := str(payload["body"])
	if title == "" && strings.TrimSpace(body) == "" {
		return nil, fmt.Errorf("笔记内容不能为空")
	}
	if title == "" {
		t := []rune(cleanSpaces(body))
		if len(t) > 30 {
			t = t[:30]
		}
		title = string(t)
	}
	now := float64(nowMs())
	note := M{"id": newID(), "title": title, "body": body, "pinned": false, "createdAt": now, "updatedAt": now, "deleted": false, "deletedAt": nil}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.notes = append(s.notes, note)
	s.touchLocked()
	s.saveDataLocked()
	return note, nil
}

func (s *Store) findNoteLocked(id string) M {
	for _, n := range s.notes {
		if str(n["id"]) == id && !truthy(n["deleted"]) {
			return n
		}
	}
	return nil
}

func (s *Store) updateNote(id string, patch M) (M, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	n := s.findNoteLocked(id)
	if n == nil {
		return nil, fmt.Errorf("笔记不存在或已删除")
	}
	if _, ok := patch["title"]; ok {
		t := cleanSpaces(str(patch["title"]))
		if len([]rune(t)) > 200 {
			t = string([]rune(t)[:200])
		}
		n["title"] = t
	}
	if _, ok := patch["body"]; ok {
		b := str(patch["body"])
		if len([]rune(b)) > 20000 {
			b = string([]rune(b)[:20000])
		}
		n["body"] = b
	}
	if _, ok := patch["pinned"]; ok {
		n["pinned"] = truthy(patch["pinned"])
	}
	n["updatedAt"] = float64(nowMs())
	s.touchLocked()
	s.saveDataLocked()
	return n, nil
}

func (s *Store) deleteNote(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	n := s.findNoteLocked(id)
	if n == nil {
		return fmt.Errorf("笔记不存在或已删除")
	}
	now := float64(nowMs())
	n["deleted"] = true
	n["deletedAt"] = now
	n["updatedAt"] = now
	s.touchLocked()
	s.saveDataLocked()
	return nil
}

func (s *Store) addProject(payload M) (M, error) {
	name := cleanSpaces(str(payload["name"]))
	if name == "" {
		return nil, fmt.Errorf("项目名称不能为空")
	}
	if len([]rune(name)) > 60 {
		name = string([]rune(name)[:60])
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	liveCount := 0
	for _, p := range s.projects {
		if truthy(p["deleted"]) {
			continue
		}
		liveCount++
		if str(p["name"]) == name {
			return nil, fmt.Errorf("已经有同名的项目了")
		}
	}
	color := str(payload["color"])
	if color == "" {
		color = projectColors[liveCount%len(projectColors)]
	}
	now := float64(nowMs())
	proj := M{
		"id": newID(), "name": name, "color": cleanProjectColor(color), "createdAt": now, "updatedAt": now,
		"deleted": false, "deletedAt": nil, "order": float64(len(s.projects) + 1),
	}
	s.projects = append(s.projects, proj)
	s.touchLocked()
	s.saveDataLocked()
	return proj, nil
}

func (s *Store) updateProject(id string, patch M) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	var p M
	for _, x := range s.projects {
		if str(x["id"]) == id && !truthy(x["deleted"]) {
			p = x
			break
		}
	}
	if p == nil {
		return fmt.Errorf("项目不存在或已删除")
	}
	if _, ok := patch["name"]; ok {
		name := cleanSpaces(str(patch["name"]))
		if name == "" {
			return fmt.Errorf("项目名称不能为空")
		}
		if len([]rune(name)) > 60 {
			name = string([]rune(name)[:60])
		}
		for _, x := range s.projects {
			if str(x["id"]) != id && !truthy(x["deleted"]) && str(x["name"]) == name {
				return fmt.Errorf("已经有同名的项目了")
			}
		}
		p["name"] = name
	}
	if _, ok := patch["color"]; ok {
		p["color"] = cleanProjectColor(str(patch["color"]))
	}
	p["updatedAt"] = float64(nowMs())
	s.touchLocked()
	s.saveDataLocked()
	return nil
}

func (s *Store) deleteProject(id string) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var p M
	for _, x := range s.projects {
		if str(x["id"]) == id && !truthy(x["deleted"]) {
			p = x
			break
		}
	}
	if p == nil {
		return 0, fmt.Errorf("项目不存在或已删除")
	}
	now := float64(nowMs())
	p["deleted"] = true
	p["deletedAt"] = now
	p["updatedAt"] = now
	moved := 0
	for _, t := range s.tasks {
		if !truthy(t["deleted"]) && str(t["projectId"]) == id {
			t["projectId"] = ""
			t["updatedAt"] = now
			moved++
		}
	}
	s.touchLocked()
	s.saveDataLocked()
	return moved, nil
}

func (s *Store) addHabit(name string) (M, error) {
	n := cleanSpaces(name)
	if n == "" {
		return nil, fmt.Errorf("习惯名称不能为空")
	}
	if len([]rune(n)) > 40 {
		n = string([]rune(n)[:40])
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, h := range s.habits {
		if str(h["name"]) == n {
			return nil, fmt.Errorf("已经有同名的习惯了")
		}
	}
	now := float64(nowMs())
	habit := M{"id": newID(), "name": n, "records": []any{}, "createdAt": now, "updatedAt": now}
	s.habits = append(s.habits, habit)
	s.saveDataLocked()
	return habit, nil
}

func (s *Store) toggleHabit(id, date string) (M, error) {
	if !isDateStr(date) {
		date = todayStr()
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, h := range s.habits {
		if str(h["id"]) == id {
			recs := anyToStrings(h["records"])
			found := -1
			for i, r := range recs {
				if r == date {
					found = i
					break
				}
			}
			if found >= 0 {
				recs = append(recs[:found], recs[found+1:]...)
			} else {
				recs = append(recs, date)
			}
			sort.Strings(recs)
			arr := make([]any, len(recs))
			for i, r := range recs {
				arr[i] = r
			}
			h["records"] = arr
			h["updatedAt"] = float64(nowMs())
			s.saveDataLocked()
			return h, nil
		}
	}
	return nil, fmt.Errorf("习惯不存在")
}

func (s *Store) deleteHabit(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	for i, h := range s.habits {
		if str(h["id"]) == id {
			s.habits = append(s.habits[:i], s.habits[i+1:]...)
			s.saveDataLocked()
			return nil
		}
	}
	return fmt.Errorf("习惯不存在或已删除")
}

func (s *Store) clearCompleted() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := float64(nowMs())
	n := 0
	for _, t := range s.tasks {
		if !truthy(t["deleted"]) && truthy(t["done"]) {
			t["deleted"] = true
			t["deletedAt"] = now
			t["updatedAt"] = now
			n++
		}
	}
	if n > 0 {
		s.touchLocked()
		s.saveDataLocked()
	}
	return n
}
