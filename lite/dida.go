package main

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

type didaRegion struct {
	APIBase   string
	AuthBase  string
	AuthURL   string
	Label     string
}

var didaRegions = map[string]didaRegion{
	"cn":    {"https://api.dida365.com/open/v1", "https://dida365.com", "https://dida365.com/oauth/authorize", "滴答清单（国内版）"},
	"intl":  {"https://api.ticktick.com/open/v1", "https://ticktick.com", "https://ticktick.com/oauth/authorize", "TickTick（国际版）"},
}

func intIn(v int, list []int) bool {
	for _, x := range list {
		if x == v {
			return true
		}
	}
	return false
}

func didaRegionOf(region string) didaRegion {
	if r, ok := didaRegions[region]; ok {
		return r
	}
	return didaRegions["cn"]
}

type didaErr struct {
	Status int
	Code   string
	Msg    string
}

func (e *didaErr) Error() string { return e.Msg }

type didaClient struct {
	region string
	token  string
	base   string
}

func newDidaClient(region, token string) *didaClient {
	r := didaRegionOf(region)
	return &didaClient{region: r.Label, token: token, base: r.APIBase}
}

func (c *didaClient) req(method, path string, body any) (any, error) {
	if c.token == "" {
		return nil, &didaErr{401, "NO_TOKEN", "尚未连接滴答清单，请先完成授权"}
	}
	var reader io.Reader
	if body != nil {
		bb, _ := json.Marshal(body)
		reader = strings.NewReader(string(bb))
	}
	req, err := http.NewRequest(method, c.base+path, reader)
	if err != nil {
		return nil, &didaErr{0, "REQUEST", "请求创建失败：" + err.Error()}
	}
	req.Header.Set("Authorization", "Bearer "+c.token)
	req.Header.Set("Accept", "application/json")
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	res, err := httpClient(25*time.Second, false).Do(req)
	if err != nil {
		return nil, &didaErr{0, "NETWORK", "无法连接滴答清单：" + err.Error()}
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(res.Body, 32<<20))
	var data any
	if len(raw) > 0 {
		_ = json.Unmarshal(raw, &data)
	}
	if res.StatusCode >= 200 && res.StatusCode < 300 {
		return data, nil
	}
	code := fmt.Sprintf("HTTP_%d", res.StatusCode)
	if m, ok := data.(map[string]any); ok {
		if ec := str(m["errorCode"]); ec != "" {
			code = ec
		} else if e := str(m["error"]); e != "" {
			code = e
		}
	}
	msg := ""
	switch {
	case res.StatusCode == 401:
		msg = "滴答清单授权已过期或被撤销，请重新授权"
	case code == "exceed_query_limit":
		msg = "滴答清单接口限流（每分钟 100 次），请约一分钟后再试"
	case res.StatusCode == 403:
		msg = "滴答清单拒绝访问：应用没有该操作的权限（HTTP 403）"
	case res.StatusCode == 404:
		msg = "清单或任务不存在（可能已在滴答清单中删除）"
	default:
		msg = fmt.Sprintf("滴答清单接口出错（HTTP %d%s）", res.StatusCode, map[bool]string{true: "，" + code, false: ""}[code != ""])
	}
	return nil, &didaErr{res.StatusCode, code, msg}
}

func (c *didaClient) listProjects() ([]M, error) {
	data, err := c.req("GET", "/project", nil)
	if err != nil {
		return nil, err
	}
	arr, _ := data.([]any)
	out := []M{}
	for _, x := range arr {
		if m, ok := x.(M); ok {
			out = append(out, m)
		}
	}
	return out, nil
}

func (c *didaClient) getProjectData(id string) (M, error) {
	data, err := c.req("GET", "/project/"+url.PathEscape(id)+"/data", nil)
	if err != nil {
		return nil, err
	}
	if m, ok := data.(M); ok {
		return m, nil
	}
	return M{"tasks": []any{}}, nil
}

func (c *didaClient) completeTask(projectID, taskID string) (any, error) {
	return c.req("POST", "/project/"+url.PathEscape(projectID)+"/task/"+url.PathEscape(taskID)+"/complete", nil)
}

func parseDidaDate(s string) (time.Time, bool) {
	s = strings.TrimSpace(s)
	layouts := []string{
		"2006-01-02T15:04:05.000-0700", "2006-01-02T15:04:05-0700",
		"2006-01-02T15:04:05.000Z0700", "2006-01-02T15:04:05Z0700",
		time.RFC3339, "2006-01-02T15:04:05.000Z07:00", "2006-01-02",
	}
	for _, l := range layouts {
		if t, err := time.Parse(l, s); err == nil {
			return t.Local(), true
		}
	}
	return time.Time{}, false
}

func mapDidaTask(raw M, list M, now int64) M {
	id := str(raw["id"])
	if id == "" {
		return nil
	}
	tags := []any{}
	for _, t := range anyToStrings(raw["tags"]) {
		if strings.TrimSpace(t) != "" {
			tags = append(tags, strings.TrimSpace(t))
		}
	}
	allDay := truthy(raw["isAllDay"])
	var due, dueAt, dueTime any
	if rawDue := str(raw["dueDate"]); rawDue != "" {
		if allDay {
			d := rawDue
			if len(d) > 10 {
				d = d[:10]
			}
			if isDateStr(d) {
				due = d
			}
		} else if dt, ok := parseDidaDate(rawDue); ok {
			due = dateStr(dt)
			dueAt = dt.UTC().Format(time.RFC3339Nano)
			dueTime = fmt.Sprintf("%s:%s", pad2(dt.Hour()), pad2(dt.Minute()))
		}
	}
	created := float64(now)
	if t, ok := parseDidaDate(str(raw["createdTime"])); ok {
		created = float64(t.UnixMilli())
	}
	modified := float64(now)
	if t, ok := parseDidaDate(str(raw["modifiedTime"])); ok {
		modified = float64(t.UnixMilli())
	}
	prio := 0
	switch intOf(raw["priority"]) {
	case 1:
		prio = 1
	case 3:
		prio = 2
	case 5:
		prio = 3
	}
	projectID := str(raw["projectId"])
	if list != nil {
		if rid := str(list["realId"]); rid != "" {
			projectID = rid
		} else if lid := str(list["id"]); lid != "" {
			projectID = lid
		}
	}
	title := str(raw["title"])
	if title == "" {
		title = "(无标题)"
	}
	if len([]rune(title)) > 500 {
		title = string([]rune(title)[:500])
	}
	content := str(raw["content"])
	if len([]rune(content)) > 2000 {
		content = string([]rune(content)[:2000])
	}
	listID, listName, listColor := projectID, "未分组", "#8A8F98"
	if list != nil {
		listID = str(list["id"])
		if n := str(list["name"]); n != "" {
			listName = n
		}
		if c := str(list["color"]); c != "" {
			listColor = c
		}
	}
	return M{
		"id": "dida:" + id, "source": "dida", "remoteId": id, "remoteProjectId": projectID,
		"title": title, "notes": content, "done": false, "due": due, "dueAt": dueAt, "dueTime": dueTime,
		"allDay": allDay, "priority": float64(prio), "tags": tags, "listId": listID, "listName": listName,
		"listColor": listColor, "repeat": truthy(raw["repeatFlag"]), "sortOrder": float64(intOf(raw["sortOrder"])),
		"createdAt": created, "updatedAt": modified,
	}
}

func fetchAllDida(c *didaClient) ([]M, []M, error) {
	projects, err := c.listProjects()
	if err != nil {
		return nil, nil, err
	}
	lists := []M{}
	tasks := []M{}
	first := true
	for _, p := range projects {
		id := str(p["id"])
		if id == "" || truthy(p["closed"]) {
			continue
		}
		if strings.ToUpper(str(p["kind"])) == "NOTE" {
			continue
		}
		if !first {
			time.Sleep(60 * time.Millisecond)
		}
		first = false
		data, err := c.getProjectData(id)
		if err != nil {
			if de, ok := err.(*didaErr); ok && (de.Status == 404 || de.Status == 403) {
				continue
			}
			return nil, nil, err
		}
		name := str(p["name"])
		if name == "" {
			name = "未命名清单"
		}
		color := str(p["color"])
		if color == "" {
			color = "#8A8F98"
		}
		list := M{"id": id, "name": name, "color": color, "kind": "TASK"}
		lists = append(lists, list)
		for _, raw := range toMList(data["tasks"]) {
			if intOf(raw["status"]) == 2 || strings.ToUpper(str(raw["kind"])) == "NOTE" {
				continue
			}
			if mapped := mapDidaTask(raw, list, nowMs()); mapped != nil {
				tasks = append(tasks, mapped)
			}
		}
	}
	// Inbox is fetched separately; failures tolerated.
	if inbox, err := c.req("GET", "/project/inbox/data", nil); err == nil {
		im, _ := inbox.(M)
		if im != nil {
			rawTasks := []M{}
			for _, t := range toMList(im["tasks"]) {
				if intOf(t["status"]) != 2 && strings.ToUpper(str(t["kind"])) != "NOTE" {
					rawTasks = append(rawTasks, t)
				}
			}
			var realInboxID string
			if proj, ok := im["project"].(M); ok {
				realInboxID = str(proj["id"])
			}
			if realInboxID == "" && len(rawTasks) > 0 {
				realInboxID = str(rawTasks[0]["projectId"])
			}
			if len(rawTasks) > 0 || realInboxID != "" {
				list := M{"id": "inbox", "name": "收集箱", "color": "#8A8F98", "kind": "TASK", "inbox": true, "realId": realInboxID}
				lists = append([]M{list}, lists...)
				for _, raw := range rawTasks {
					if mapped := mapDidaTask(raw, list, nowMs()); mapped != nil {
						tasks = append(tasks, mapped)
					}
				}
			}
		}
	} else if de, ok := err.(*didaErr); !ok || !intIn(de.Status, []int{400, 403, 404, 405, 500}) {
		return nil, nil, err
	}
	return lists, tasks, nil
}

// ---------- state helpers ----------

func (a *Backend) resetDidaConnection() {
	a.cancelDidaAuth()
	_ = a.store.setSecret("dida.accessToken", "")
	_ = a.store.setSecret("dida.refreshToken", "")
	a.store.mu.Lock()
	cfgDida := a.store.cfg["dida"].(M)
	cfgDida["connected"] = false
	cfgDida["authMode"] = ""
	cfgDida["tokenObtainedAt"] = 0.0
	cfgDida["tokenExpiresAt"] = 0.0
	a.store.dida = M{"tasks": []any{}, "lists": []any{}, "fetchedAt": 0.0}
	a.store.saveConfigLocked()
	a.store.saveDataLocked()
	a.store.mu.Unlock()
	a.mu.Lock()
	a.recentDone = nil
	a.didaNeedsAuth = false
	a.didaLastError = ""
	a.didaLastSyncAt = 0
	a.mu.Unlock()
}

func (a *Backend) handleDidaSaveCredentials(values M) (string, error) {
	if err := a.requireModule("dida"); err != nil {
		return "", err
	}
	prevRegion := str(a.store.cfgGet("dida.region"))
	if v, ok := values["region"]; ok {
		_ = a.store.setConfigPath("dida.region", v)
	}
	if v, ok := values["clientId"]; ok {
		_ = a.store.setConfigPath("dida.clientId", v)
	}
	if v, ok := values["redirectUri"]; ok {
		_ = a.store.setConfigPath("dida.redirectUri", v)
	}
	if v, ok := values["clientSecret"]; ok {
		if s, ok := v.(string); ok && s != "" {
			_ = a.store.setSecret("dida.clientSecret", s)
		}
	}
	if str(a.store.cfgGet("dida.region")) != prevRegion {
		a.resetDidaConnection()
	}
	a.broadcast()
	return okJSON(), nil
}

func (a *Backend) handleDidaTokenLogin(payload any) (string, error) {
	if err := a.requireModule("dida"); err != nil {
		return "", err
	}
	p, _ := payload.(M)
	if p == nil {
		if s, ok := payload.(string); ok {
			p = M{"token": s}
		} else {
			p = M{}
		}
	}
	token := strings.TrimSpace(str(p["token"]))
	token = strings.TrimSpace(strings.TrimPrefix(strings.TrimPrefix(token, "Bearer"), "bearer"))
	if token == "" {
		return "", &appErr{"请先粘贴滴答清单网页版里生成的 API 口令"}
	}
	if strings.ContainsAny(token, " \t\r\n") {
		return "", &appErr{"API 口令中间不应该有空格或换行，请确认复制完整"}
	}
	if len(token) < 8 {
		return "", &appErr{"API 口令看起来不完整，请重新复制"}
	}
	region := str(p["region"])
	if region != "intl" && region != "cn" {
		region = str(a.store.cfgGet("dida.region"))
	}
	if region == "" {
		region = "cn"
	}
	if region != str(a.store.cfgGet("dida.region")) {
		a.resetDidaConnection()
		_ = a.store.setConfigPath("dida.region", region)
	}
	client := newDidaClient(region, token)
	projects, err := client.listProjects()
	if err != nil {
		if de, ok := err.(*didaErr); ok {
			if de.Status == 401 {
				return "", &appErr{"API 口令无效或已过期（401）：请确认复制完整，或到滴答清单网页版重新生成一个"}
			}
			if de.Status == 403 {
				return "", &appErr{"这个 API 口令没有任务读写权限（403）：请确认它来自滴答清单网页版「设置 → 账户与安全 → API 口令」"}
			}
		}
		return "", err
	}
	_ = a.store.setSecret("dida.accessToken", token)
	_ = a.store.setSecret("dida.refreshToken", "")
	a.store.mu.Lock()
	cfgDida := a.store.cfg["dida"].(M)
	cfgDida["connected"] = true
	cfgDida["authMode"] = "token"
	cfgDida["tokenObtainedAt"] = float64(nowMs())
	cfgDida["tokenExpiresAt"] = 0.0
	a.store.saveConfigLocked()
	a.store.mu.Unlock()
	a.mu.Lock()
	a.didaNeedsAuth = false
	a.didaLastError = ""
	a.mu.Unlock()
	a.broadcast()
	toast := "已用 API 口令连接滴答清单"
	if _, rerr := a.refreshDida(); rerr == nil {
		toast = fmt.Sprintf("已用 API 口令连接滴答清单：拉取到 %d 项待办", len(toMList(a.store.dida["tasks"])))
	}
	return okJSON("projects", len(projects), "toast", toast), nil
}

func (a *Backend) refreshDida() (M, error) {
	a.mu.Lock()
	if a.didaSyncing {
		a.mu.Unlock()
		return M{"ok": true, "skipped": true, "toast": "正在刷新滴答清单，请稍候"}, nil
	}
	a.didaSyncing = true
	a.mu.Unlock()
	a.broadcast()
	defer func() {
		a.mu.Lock()
		a.didaSyncing = false
		a.mu.Unlock()
		a.broadcast()
	}()
	token := a.store.getSecret("dida.accessToken")
	if token == "" {
		return nil, &appErr{"尚未连接滴答清单，请先完成授权"}
	}
	cfgDida, _ := a.store.cfgGet("dida").(M)
	if exp := numf(cfgDida["tokenExpiresAt"]); exp > 0 && float64(nowMs()) > exp {
		a.mu.Lock()
		a.didaNeedsAuth = true
		a.mu.Unlock()
		return nil, &appErr{"滴答清单授权已过期，请重新授权"}
	}
	client := newDidaClient(str(cfgDida["region"]), token)
	lists, tasks, err := fetchAllDida(client)
	if err != nil {
		a.mu.Lock()
		a.didaLastError = err.Error()
		if de, ok := err.(*didaErr); ok && de.Status == 401 {
			a.didaNeedsAuth = true
		}
		a.mu.Unlock()
		return nil, err
	}
	doneIDs := map[string]bool{}
	a.mu.Lock()
	for _, r := range a.recentDone {
		doneIDs[str(r["id"])] = true
	}
	a.mu.Unlock()
	kept := make([]M, 0, len(tasks))
	for _, t := range tasks {
		if !doneIDs[str(t["id"])] {
			kept = append(kept, t)
		}
	}
	a.store.mu.Lock()
	larr := make([]any, len(lists))
	for i, l := range lists {
		larr[i] = l
	}
	tarr := make([]any, len(kept))
	for i, t := range kept {
		tarr[i] = t
	}
	a.store.dida = M{"tasks": tarr, "lists": larr, "fetchedAt": float64(nowMs())}
	a.store.meta["localUpdatedAt"] = float64(nowMs())
	a.store.saveDataLocked()
	a.store.mu.Unlock()
	a.mu.Lock()
	a.didaLastError = ""
	a.didaLastSyncAt = float64(nowMs())
	a.didaNeedsAuth = false
	a.mu.Unlock()
	fr := normalizeFilter(a.store.cfgGet("filter").(M))
	_, hidden := applyFilter(kept, fr)
	extra := ""
	if len(hidden) > 0 {
		extra = fmt.Sprintf("，按工作筛选隐藏 %d 项", len(hidden))
	}
	return M{"ok": true, "total": float64(len(kept)), "visible": float64(len(kept) - len(hidden)), "hidden": float64(len(hidden)), "toast": fmt.Sprintf("已刷新滴答清单：%d 项待办%s", len(kept), extra)}, nil
}

func (a *Backend) handleDidaSyncNow() (string, error) {
	if err := a.requireModule("dida"); err != nil {
		return "", err
	}
	res, err := a.refreshDida()
	if err != nil {
		return "", err
	}
	a.broadcast()
	b, _ := json.Marshal(res)
	return string(b), nil
}

func (a *Backend) completeDidaTask(id string) (string, error) {
	a.store.mu.Lock()
	var t M
	for _, x := range toMList(a.store.dida["tasks"]) {
		if str(x["id"]) == id {
			t = x
			break
		}
	}
	a.store.mu.Unlock()
	if t == nil {
		return "", &appErr{"任务已不存在，请刷新滴答清单"}
	}
	token := a.store.getSecret("dida.accessToken")
	if token == "" || !a.store.didaConnected() {
		a.mu.Lock()
		a.didaNeedsAuth = true
		a.mu.Unlock()
		return "", &appErr{"滴答清单未连接或授权已过期，请到「设置 → 滴答清单」重新连接"}
	}
	cfgDida, _ := a.store.cfgGet("dida").(M)
	client := newDidaClient(str(cfgDida["region"]), token)
	if _, err := client.completeTask(str(t["remoteProjectId"]), str(t["remoteId"])); err != nil {
		a.mu.Lock()
		a.didaLastError = err.Error()
		if de, ok := err.(*didaErr); ok && de.Status == 401 {
			a.didaNeedsAuth = true
		}
		a.mu.Unlock()
		return "", &appErr{"未完成：" + err.Error()}
	}
	a.store.mu.Lock()
	kept := []any{}
	for _, x := range toMList(a.store.dida["tasks"]) {
		if str(x["id"]) != id {
			kept = append(kept, x)
		}
	}
	a.store.dida["tasks"] = kept
	a.store.saveDataLocked()
	a.store.mu.Unlock()
	now := nowMs()
	a.mu.Lock()
	a.recentDone = append([]M{{"id": id, "title": t["title"], "listName": t["listName"], "listColor": t["listColor"], "completedAt": float64(now)}}, a.recentDone...)
	if len(a.recentDone) > 50 {
		a.recentDone = a.recentDone[:50]
	}
	a.mu.Unlock()
	title := str(t["title"])
	if len([]rune(title)) > 22 {
		title = string([]rune(title)[:22])
	}
	a.broadcast()
	return okJSON("toast", "已完成「"+title+"」，并同步到滴答清单"), nil
}

func (a *Backend) handleDidaDisconnect() (string, error) {
	a.resetDidaConnection()
	a.broadcast()
	return okJSON("toast", "已断开滴答清单"), nil
}

// ---------- OAuth (loopback or manual callback) ----------

func (a *Backend) handleDidaAuthorize() (string, error) {
	if err := a.requireModule("dida"); err != nil {
		return "", err
	}
	clientID := str(a.store.cfgGet("dida.clientId"))
	secret := a.store.getSecret("dida.clientSecret")
	if clientID == "" || secret == "" {
		return "", &appErr{"请先填写 Client ID 和 Client Secret，并保存"}
	}
	region := str(a.store.cfgGet("dida.region"))
	info := didaRegionOf(region)
	redirect := str(a.store.cfgGet("dida.redirectUri"))
	state := newID()[:16]
	u, _ := url.Parse(info.AuthBase + "/oauth/authorize")
	q := u.Query()
	q.Set("scope", "tasks:read tasks:write")
	q.Set("client_id", clientID)
	q.Set("state", state)
	q.Set("redirect_uri", redirect)
	q.Set("response_type", "code")
	u.RawQuery = q.Encode()

	a.cancelDidaAuth()
	cancel := make(chan struct{})
	a.mu.Lock()
	a.didaAuthPending = true
	a.didaAuthState = state
	a.didaAuthCancel = cancel
	a.mu.Unlock()

	// Try to listen on the loopback callback; if the port is busy or not loopback, fall back to manual paste.
	if pu, err := url.Parse(redirect); err == nil && (pu.Hostname() == "127.0.0.1" || pu.Hostname() == "localhost") {
		ln, lerr := net.Listen("tcp", pu.Host)
		if lerr == nil {
			srv := &http.Server{}
			mux := http.NewServeMux()
			mux.HandleFunc(pu.Path, func(w http.ResponseWriter, r *http.Request) {
				code := r.URL.Query().Get("code")
				st := r.URL.Query().Get("state")
				w.Header().Set("Content-Type", "text/html; charset=utf-8")
				if code == "" || st != state {
					w.WriteHeader(400)
					_, _ = w.Write([]byte("<h3>浮签：授权失败或已取消，可以关闭此页面。</h3>"))
					return
				}
				_, _ = w.Write([]byte("<h3>浮签已收到授权，可以关闭此页面回到浮签。</h3>"))
				go func() {
					defer srv.Close()
					a.finishDidaOAuth(code)
				}()
			})
			srv.Handler = mux
			go func() {
				_ = srv.Serve(ln)
			}()
			go func() {
				select {
				case <-cancel:
					_ = srv.Close()
				default:
				}
			}()
		}
	}
	runtime.BrowserOpenURL(a.ctx, u.String())
	a.broadcast()
	return okJSON("authUrl", u.String()), nil
}

func (a *Backend) cancelDidaAuth() {
	a.mu.Lock()
	if a.didaAuthCancel != nil {
		select {
		case <-a.didaAuthCancel:
		default:
			close(a.didaAuthCancel)
		}
		a.didaAuthCancel = nil
	}
	a.didaAuthPending = false
	a.mu.Unlock()
}

func (a *Backend) finishDidaOAuth(code string) error {
	cfgDida, _ := a.store.cfgGet("dida").(M)
	region := str(cfgDida["region"])
	clientID := str(cfgDida["clientId"])
	secret := a.store.getSecret("dida.clientSecret")
	redirect := str(cfgDida["redirectUri"])
	info := didaRegionOf(region)
	form := url.Values{}
	form.Set("client_id", clientID)
	form.Set("client_secret", secret)
	form.Set("code", code)
	form.Set("grant_type", "authorization_code")
	form.Set("scope", "tasks:read tasks:write")
	form.Set("redirect_uri", redirect)
	req, _ := http.NewRequest("POST", info.AuthBase+"/oauth/token", strings.NewReader(form.Encode()))
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("Authorization", "Basic "+base64.StdEncoding.EncodeToString([]byte(clientID+":"+secret)))
	res, err := httpClient(20*time.Second, false).Do(req)
	if err != nil {
		a.mu.Lock()
		a.didaAuthPending = false
		a.mu.Unlock()
		a.toast("无法连接授权服务："+err.Error(), "error", 4200)
		return err
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	var data M
	_ = json.Unmarshal(raw, &data)
	if res.StatusCode < 200 || res.StatusCode >= 300 || str(data["access_token"]) == "" {
		a.mu.Lock()
		a.didaAuthPending = false
		a.mu.Unlock()
		msg := "换取授权令牌失败"
		if d := str(data["error_description"]); d != "" {
			msg = d
		} else if e := str(data["error"]); e != "" {
			msg = e
		}
		a.toast(msg, "error", 4200)
		return &appErr{msg}
	}
	_ = a.store.setSecret("dida.accessToken", str(data["access_token"]))
	if rt := str(data["refresh_token"]); rt != "" {
		_ = a.store.setSecret("dida.refreshToken", rt)
	}
	now := nowMs()
	a.store.mu.Lock()
	cfgDida["connected"] = true
	cfgDida["authMode"] = "oauth"
	cfgDida["tokenObtainedAt"] = float64(now)
	if exp := numf(data["expires_in"]); exp > 0 {
		cfgDida["tokenExpiresAt"] = float64(now) + exp*1000
	} else {
		cfgDida["tokenExpiresAt"] = 0.0
	}
	a.store.saveConfigLocked()
	a.store.mu.Unlock()
	a.mu.Lock()
	a.didaAuthPending = false
	a.didaAuthCancel = nil
	a.didaNeedsAuth = false
	a.didaLastError = ""
	a.mu.Unlock()
	go func() {
		_, _ = a.refreshDida()
		a.broadcast()
	}()
	return nil
}

func (a *Backend) handleDidaSubmitCallback(input string) (string, error) {
	if err := a.requireModule("dida"); err != nil {
		return "", err
	}
	code := strings.TrimSpace(input)
	if strings.Contains(code, "code=") {
		if u, err := url.Parse(code); err == nil {
			code = u.Query().Get("code")
		}
	}
	if code == "" {
		return "", &appErr{"请粘贴完整的回调地址或其中的 code 参数"}
	}
	if err := a.finishDidaOAuth(code); err != nil {
		return "", err
	}
	return okJSON("toast", "滴答清单授权成功"), nil
}
