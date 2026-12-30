package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

const (
	magpiePort      = 3425
	magpieDefaultBase = "http://127.0.0.1:3425/v1"
	magpieDefaultKey  = "magpie-floatdo"
)

func aiPresets() M {
	return M{
		"magpie":    M{"label": "Magpie（本机网关 · 推荐）", "baseUrl": magpieDefaultBase, "model": "", "transcribeModel": ""},
		"openai":    M{"label": "OpenAI", "baseUrl": "https://api.openai.com/v1", "model": "gpt-4o-mini", "transcribeModel": "whisper-1"},
		"deepseek":  M{"label": "DeepSeek", "baseUrl": "https://api.deepseek.com/v1", "model": "deepseek-chat", "transcribeModel": ""},
		"dashscope": M{"label": "通义千问（阿里云百炼）", "baseUrl": "https://dashscope.aliyuncs.com/compatible-mode/v1", "model": "qwen-plus", "transcribeModel": ""},
		"moonshot":  M{"label": "Kimi（月之暗面）", "baseUrl": "https://api.moonshot.cn/v1", "model": "moonshot-v1-8k", "transcribeModel": ""},
		"zhipu":     M{"label": "智谱 GLM", "baseUrl": "https://open.bigmodel.cn/api/paas/v4", "model": "glm-4-flash", "transcribeModel": ""},
		"ollama":    M{"label": "Ollama 本地模型", "baseUrl": "http://127.0.0.1:11434/v1", "model": "qwen2.5:7b", "transcribeModel": ""},
		"groq":      M{"label": "Groq（含 Whisper 转写）", "baseUrl": "https://api.groq.com/openai/v1", "model": "llama-3.3-70b-versatile", "transcribeModel": "whisper-large-v3-turbo"},
		"custom":    M{"label": "自定义（OpenAI 兼容）", "baseUrl": "", "model": "", "transcribeModel": ""},
	}
}

type aiCred struct {
	baseURL, model, transcribeModel, apiKey string
}

func normalizeBaseURL(raw string) (string, error) {
	u := strings.TrimSpace(raw)
	if u == "" {
		return "", &appErr{"请先在「设置 → AI 助手」填写接口地址（Base URL）"}
	}
	u = strings.TrimRight(u, "/")
	if !strings.HasPrefix(strings.ToLower(u), "http://") && !strings.HasPrefix(strings.ToLower(u), "https://") {
		return "", &appErr{"接口地址需要以 http:// 或 https:// 开头"}
	}
	return u, nil
}

func isLocalURL(raw string) bool {
	u, err := normalizeBaseURL(raw)
	if err != nil {
		return false
	}
	l := strings.ToLower(u)
	return strings.HasPrefix(l, "http://127.0.0.1") || strings.HasPrefix(l, "http://localhost") || strings.HasPrefix(l, "http://[::1]")
}

func isMagpieURL(raw string) bool {
	u, err := normalizeBaseURL(raw)
	if err != nil {
		return false
	}
	l := strings.ToLower(u)
	if !strings.HasPrefix(l, "http://127.0.0.1:3425") && !strings.HasPrefix(l, "http://localhost:3425") && !strings.HasPrefix(l, "http://[::1]:3425") {
		return false
	}
	return true
}

func (a *Backend) aiCreds() aiCred {
	a.store.mu.Lock()
	cfgAI, _ := a.store.cfg["ai"].(M)
	base := str(cfgAI["baseUrl"])
	key := a.store.getSecret("ai.apiKey")
	model := str(cfgAI["model"])
	tm := str(cfgAI["transcribeModel"])
	a.store.mu.Unlock()
	if key == "" && isMagpieURL(base) {
		key = magpieDefaultKey
	}
	return aiCred{baseURL: base, model: model, transcribeModel: tm, apiKey: key}
}

func (a *Backend) requireAI() error {
	if err := a.requireModule("ai"); err != nil {
		return err
	}
	a.store.mu.Lock()
	ok := a.store.aiConfiguredLocked()
	a.store.mu.Unlock()
	if !ok {
		return &appErr{"尚未配置 AI 助手：请到「设置 → AI 助手」选择服务商，填写接口地址、模型和 API Key（本地 Ollama 可不填 Key）"}
	}
	return nil
}

func aiExplainStatus(status int, data M, text string) string {
	detail := ""
	if data != nil {
		if e, ok := data["error"].(M); ok {
			detail = str(e["message"])
		} else if s, ok := data["error"].(string); ok {
			detail = s
		}
		if detail == "" {
			detail = str(data["message"])
		}
	}
	if detail == "" {
		r := []rune(text)
		if len(r) > 120 {
			r = r[:120]
		}
		detail = string(r)
	}
	switch {
	case status == 401 || status == 403:
		return "API Key 无效、已过期或没有权限（401/403），请到「设置 → AI 助手」检查"
	case status == 404:
		return "接口地址或模型不存在（404）" + map[bool]string{true: "：" + detail, false: "，请检查 Base URL 和模型名"}[detail != ""]
	case status == 429:
		return "请求太频繁或账户额度不足（429），请稍后重试"
	case status == 400:
		return "请求被拒绝（400）" + map[bool]string{true: "：" + detail, false: "，请检查模型名称是否正确"}[detail != ""]
	case status >= 500:
		return fmt.Sprintf("AI 服务暂时不可用（%d），请稍后重试", status)
	}
	return fmt.Sprintf("AI 请求失败（%d）", status) + map[bool]string{true: "：" + detail, false: ""}[detail != ""]
}

func aiChat(creds aiCred, messages []M, temperature float64, timeout time.Duration) (string, string, error) {
	base, err := normalizeBaseURL(creds.baseURL)
	if err != nil {
		return "", "", err
	}
	url := base + "/chat/completions"
	if strings.HasSuffix(strings.ToLower(base), "/chat/completions") {
		url = base
	}
	model := strings.TrimSpace(creds.model)
	if model == "" {
		return "", "", &appErr{"请先在「设置 → AI 助手」选择或填写模型名称"}
	}
	payload := M{"model": model, "messages": messages, "temperature": temperature, "stream": false}
	body, _ := json.Marshal(payload)
	req, _ := http.NewRequest("POST", url, bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	if creds.apiKey != "" {
		req.Header.Set("Authorization", "Bearer "+creds.apiKey)
	}
	if timeout <= 0 {
		timeout = 60 * time.Second
	}
	res, derr := httpClient(timeout, false).Do(req)
	if derr != nil {
		if strings.Contains(strings.ToLower(derr.Error()), "timeout") || strings.Contains(derr.Error(), "deadline") {
			return "", "", &appErr{fmt.Sprintf("AI 服务响应超时（%d 秒），请稍后重试或换一个更快的模型", int(timeout.Seconds()))}
		}
		return "", "", &appErr{"无法连接 AI 服务：请检查网络和接口地址（Base URL）是否正确"}
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(res.Body, 8<<20))
	var data M
	_ = json.Unmarshal(raw, &data)
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return "", "", &appErr{aiExplainStatus(res.StatusCode, data, string(raw))}
	}
	choices, _ := data["choices"].([]any)
	if len(choices) == 0 {
		return "", "", &appErr{"AI 返回了无法识别的内容，请确认接口兼容 OpenAI Chat Completions 格式"}
	}
	c0, _ := choices[0].(M)
	msg, _ := c0["message"].(M)
	content, ok := msg["content"].(string)
	if !ok {
		return "", "", &appErr{"AI 返回了无法识别的内容，请确认接口兼容 OpenAI Chat Completions 格式"}
	}
	outModel := str(data["model"])
	if outModel == "" {
		outModel = model
	}
	return strings.TrimSpace(content), outModel, nil
}

// ---------- AI context (mirrors aiContext in main.js) ----------

func (a *Backend) aiContext() M {
	today := todayStr()
	now := nowMs()
	a.store.mu.Lock()
	cfgFilter, _ := a.store.cfg["filter"].(M)
	visibleDida, _ := applyFilter(toMList(a.store.dida["tasks"]), cfgFilter)
	open := []M{}
	for _, t := range a.store.localOpenTasksLocked() {
		row := cloneM(t)
		row["source"] = "local"
		row["listName"] = nil
		open = append(open, row)
	}
	open = append(open, visibleDida...)
	tasks := []M{}
	for _, t := range open {
		due := str(t["due"])
		overdue := false
		if due != "" {
			if due < today {
				overdue = true
			} else if due == today && str(t["dueAt"]) != "" && !truthy(t["allDay"]) {
				if dt, ok := parseDidaDate(str(t["dueAt"])); ok && dt.UnixMilli() < now {
					overdue = true
				}
			}
		}
		var dueAny, dueTime any
		if due != "" {
			dueAny = due
		}
		if dt := str(t["dueTime"]); dt != "" {
			dueTime = dt
		}
		var listName any
		if ln := str(t["listName"]); ln != "" && str(t["source"]) == "dida" {
			listName = ln
		}
		tasks = append(tasks, M{
			"id": t["id"], "title": t["title"], "notes": str(t["notes"]), "due": dueAny, "dueTime": dueTime,
			"priority": numf(t["priority"]), "listName": listName, "source": str(t["source"]), "overdue": overdue,
		})
	}
	dayStart := a.store.startOfToday()
	doneToday := []M{}
	for _, t := range a.store.tasks {
		if !truthy(t["deleted"]) && truthy(t["done"]) && numf(t["doneAt"]) >= dayStart {
			doneToday = append(doneToday, M{"title": t["title"]})
		}
	}
	a.store.mu.Unlock()
	a.mu.Lock()
	for _, r := range a.recentDone {
		if numf(r["completedAt"]) >= dayStart {
			doneToday = append(doneToday, M{"title": r["title"]})
		}
	}
	a.mu.Unlock()
	a.store.mu.Lock()
	notesRaw := []M{}
	for _, n := range a.store.notes {
		if !truthy(n["deleted"]) {
			notesRaw = append(notesRaw, M{"title": n["title"], "body": n["body"], "pinned": truthy(n["pinned"]), "updatedAt": n["updatedAt"]})
		}
	}
	a.store.mu.Unlock()
	// sort: overdue desc, priority desc, due asc
	for i := 0; i < len(tasks); i++ {
		for j := i + 1; j < len(tasks); j++ {
			oi, oj := 0, 0
			if truthy(tasks[i]["overdue"]) {
				oi = 1
			}
			if truthy(tasks[j]["overdue"]) {
				oj = 1
			}
			if oj > oi || (oj == oi && numf(tasks[j]["priority"]) > numf(tasks[i]["priority"])) {
				tasks[i], tasks[j] = tasks[j], tasks[i]
			}
		}
	}
	notes := []M{}
	for _, n := range notesRaw {
		// pinned first
		if truthy(n["pinned"]) {
			notes = append(notes, n)
		}
	}
	for _, n := range notesRaw {
		if !truthy(n["pinned"]) {
			notes = append(notes, n)
		}
	}
	if len(notes) > 6 {
		notes = notes[:6]
	}
	weekdays := []string{"周日", "周一", "周二", "周三", "周四", "周五", "周六"}
	return M{"today": today, "weekday": weekdays[int(time.Now().Weekday())], "tasks": tasks, "doneToday": doneToday, "notes": notes}
}

const aiSystemBase = "你是「浮光」里的 AI 工作助理，帮助用户管理待办、梳理笔记、安排工作节奏。回答使用简体中文，简洁、具体、可执行，不要空话套话，不要编造不存在的数据。"

func contextToText(ctx M) string {
	today := str(ctx["today"])
	tasks := toMList(ctx["tasks"])
	doneToday := toMList(ctx["doneToday"])
	notes := toMList(ctx["notes"])
	lines := []string{fmt.Sprintf("今天是 %s（%s）。", today, str(ctx["weekday"])), "", "【未完成待办】"}
	if len(tasks) == 0 {
		lines = append(lines, "（暂无待办）")
	}
	for i, t := range tasks {
		if i >= 60 {
			break
		}
		bits := []string{}
		switch {
		case truthy(t["overdue"]):
			bits = append(bits, "已逾期")
		case str(t["due"]) == today:
			bits = append(bits, "今天到期")
		case str(t["due"]) != "":
			bits = append(bits, "截止 "+str(t["due"]))
		default:
			bits = append(bits, "无日期")
		}
		if dt := str(t["dueTime"]); dt != "" {
			bits = append(bits, "时刻 "+dt)
		}
		if p := intOf(t["priority"]); p >= 2 {
			if p >= 3 {
				bits = append(bits, "高优先级")
			} else {
				bits = append(bits, "中优先级")
			}
		}
		if ln := str(t["listName"]); ln != "" {
			bits = append(bits, "来自清单「"+ln+"」")
		}
		if str(t["source"]) == "dida" {
			bits = append(bits, "滴答清单任务")
		}
		line := "- " + str(t["title"])
		if len(bits) > 0 {
			line += "（" + strings.Join(bits, "，") + "）"
		}
		lines = append(lines, line)
	}
	if len(doneToday) > 0 {
		lines = append(lines, "", "【今天已完成】")
		for i, d := range doneToday {
			if i >= 30 {
				break
			}
			lines = append(lines, "- "+str(d["title"]))
		}
	}
	if len(notes) > 0 {
		lines = append(lines, "", "【最近笔记】")
		for i, n := range notes {
			if i >= 6 {
				break
			}
			body := []rune(cleanSpaces(str(n["body"])))
			if len(body) > 160 {
				body = body[:160]
			}
			title := str(n["title"])
			if title == "" {
				title = "未命名笔记"
			}
			line := "《" + title + "》"
			if len(body) > 0 {
				line += "：" + string(body)
			}
			lines = append(lines, "- "+line)
		}
	}
	return strings.Join(lines, "\n")
}

func buildChatMessages(history []M, ctx M) []M {
	sys := aiSystemBase + "\n\n以下是用户此刻的工作台数据（只读上下文，可直接引用）：\n" + contextToText(ctx)
	out := []M{{"role": "system", "content": sys}}
	turns := []M{}
	for _, m := range history {
		if m == nil {
			continue
		}
		role := str(m["role"])
		content := str(m["content"])
		if (role == "user" || role == "assistant") && strings.TrimSpace(content) != "" {
			r := []rune(content)
			if len(r) > 4000 {
				content = string(r[:4000])
			}
			turns = append(turns, M{"role": role, "content": content})
		}
	}
	if len(turns) > 12 {
		turns = turns[len(turns)-12:]
	}
	return append(out, turns...)
}

const briefPrompt = "请根据我的待办和笔记，生成一份「今日工作简报」：\n1) 今天最该先做的 3 件事（各用一句话说明理由）；\n2) 逾期或临期的风险；\n3) 一条时间安排建议。\n用简短的 Markdown 列表输出，总字数控制在 260 字以内。"
const weeklyPrompt = "请生成一份「本周工作小结」：\n1) 本周完成情况概览；\n2) 仍未完成、需要关注的事项；\n3) 下周建议重点。\n用简短的 Markdown 列表输出，总字数控制在 300 字以内。"
const breakdownSystem = `你是任务拆解助手。把用户给出的任务拆成 3~6 个具体、可立即执行的小步骤，每一步都是一个能勾选完成的动作。只输出一个 JSON 数组，不要输出任何解释、前后缀或 Markdown 代码块标记。数组每一项的格式：{"title":"步骤标题（不超过 40 字）","due":"YYYY-MM-DD 或 null","priority":0-3 的整数}。priority 3 最高、0 为普通；due 不确定就填 null。`
const polishSystem = "你是笔记整理助手。把用户的笔记整理成结构清晰的 Markdown：第一行是一句话摘要（以「**摘要：**」开头），接着用要点列表（- ）保留原文的事实与细节，能从原文判断出的下一步行动用「- [ ] 」列出。不要编造原文没有的信息，不要输出与整理无关的废话。"

func buildBriefMessages(ctx M, kind string) []M {
	prompt := briefPrompt
	if kind == "weekly" {
		prompt = weeklyPrompt
	}
	return []M{
		{"role": "system", "content": aiSystemBase + "\n\n以下是用户此刻的工作台数据（只读上下文，可直接引用）：\n" + contextToText(ctx)},
		{"role": "user", "content": prompt},
	}
}

func buildBreakdownMessages(task M, ctx M) []M {
	today := str(ctx["today"])
	if today == "" {
		today = todayStr()
	}
	parts := []string{"请拆解这条任务：", "标题：" + str(task["title"])}
	if notes := str(task["notes"]); notes != "" {
		r := []rune(notes)
		if len(r) > 500 {
			r = r[:500]
		}
		parts = append(parts, "备注："+string(r))
	}
	if due := str(task["due"]); due != "" {
		parts = append(parts, "截止日期："+due)
	}
	if ln := str(task["listName"]); ln != "" {
		parts = append(parts, "所属清单："+ln)
	}
	parts = append(parts, "今天是 "+today+"。")
	return []M{{"role": "system", "content": breakdownSystem}, {"role": "user", "content": strings.Join(parts, "\n")}}
}

func buildPolishMessages(note M) []M {
	body := []rune(str(note["body"]))
	if len(body) > 8000 {
		body = body[:8000]
	}
	title := str(note["title"])
	if title == "" {
		title = "（无标题）"
	}
	return []M{
		{"role": "system", "content": polishSystem},
		{"role": "user", "content": "标题：" + title + "\n正文：\n" + string(body)},
	}
}

func buildMeetingMessages(transcript string, ctx M) []M {
	today := str(ctx["today"])
	if !isDateStr(today) {
		today = todayStr()
	}
	tomorrow := addDaysStrFrom(today, 1)
	sys := strings.ReplaceAll(strings.ReplaceAll(`你是会议纪要助手。根据用户的录音转写稿（可能有口语、错别字和语音识别误差，请合理纠正）输出一个 JSON 对象，不要输出任何解释、前后缀或 Markdown 代码块标记。JSON 结构：{"title":"会议主题（12 字以内）","summary":"3~5 句话的会议摘要","decisions":["明确的决定或结论，1~5 条"],"actions":[{"title":"可立即执行的待办（不超过 40 字，动词开头）","assignee":"负责人姓名或称呼，没提到就填空字符串","due":"YYYY-MM-DD 或 null","priority":0-3}]}。要求：actions 只提取明确要做的下一步行动，3~8 条；负责人从转写里识别（如「小王你来跟」「@张三」「李四负责」），没提到就留空字符串；due 能推断出日期就写具体日期（今天是 TODAY，明天是 TOMORROW），推断不出填 null；priority 3 最高、0 普通。`, "TODAY", today), "TOMORROW", tomorrow)
	body := []rune(strings.TrimSpace(transcript))
	if len(body) > 20000 {
		body = body[:20000]
	}
	return []M{
		{"role": "system", "content": sys},
		{"role": "user", "content": "以下是 " + today + " 的会议录音转写稿：\n\n" + string(body)},
	}
}

func addDaysStrFrom(base string, n int) string {
	t, err := time.ParseInLocation("2006-01-02", base, time.Local)
	if err != nil {
		return addDaysStr(n)
	}
	return dateStr(t.AddDate(0, 0, n))
}

func stripCodeFence(s string) string {
	s = strings.TrimSpace(s)
	re := regexp.MustCompile("(?s)^```(?:json|markdown|md)?\\s*")
	s = re.ReplaceAllString(s, "")
	s = regexp.MustCompile("\\s*```$").ReplaceAllString(s, "")
	return strings.TrimSpace(s)
}

func parseBreakdown(text string) []M {
	s := stripCodeFence(text)
	candidates := []string{}
	if start, end := strings.Index(s, "["), strings.LastIndex(s, "]"); start != -1 && end > start {
		candidates = append(candidates, s[start:end+1])
	}
	candidates = append(candidates, s)
	var arr []any
	for _, c := range candidates {
		var v any
		if json.Unmarshal([]byte(c), &v) == nil {
			if a, ok := v.([]any); ok {
				arr = a
				break
			}
			if m, ok := v.(M); ok {
				if steps, ok := m["steps"].([]any); ok {
					arr = steps
					break
				}
				if tasks, ok := m["tasks"].([]any); ok {
					arr = tasks
					break
				}
			}
		}
	}
	out := []M{}
	for _, raw := range arr {
		m, ok := raw.(M)
		if !ok {
			continue
		}
		title := str(m["title"])
		if title == "" {
			title = str(m["task"])
		}
		if title == "" {
			title = str(m["step"])
		}
		title = cleanSpaces(title)
		if r := []rune(title); len(r) > 120 {
			title = string(r[:120])
		}
		if title == "" {
			continue
		}
		var due any
		if d := strings.TrimSpace(str(m["due"])); isDateStr(d) {
			due = d
		}
		prio := intOf(m["priority"])
		if prio < 0 || prio > 3 {
			prio = 0
		}
		out = append(out, M{"title": title, "due": due, "priority": float64(prio)})
		if len(out) >= 8 {
			break
		}
	}
	return out
}

func titleFromReply(text string) string {
	re := regexp.MustCompile(`[#*` + "`" + `>\-\[\]x\s]`)
	for _, line := range strings.Split(strings.ReplaceAll(text, "\r\n", "\n"), "\n") {
		s := cleanSpaces(re.ReplaceAllString(strings.ToLower(line), " "))
		_ = s
		// keep the original case: apply regex without lowercasing
		s = cleanSpaces(re.ReplaceAllString(line, " "))
		if len([]rune(s)) >= 2 {
			r := []rune(s)
			if len(r) > 30 {
				r = r[:30]
			}
			return string(r)
		}
	}
	return "AI 输出"
}

func parseMeeting(text string) M {
	s := stripCodeFence(text)
	candidates := []string{}
	if a, b := strings.Index(s, "{"), strings.LastIndex(s, "}"); a != -1 && b > a {
		candidates = append(candidates, s[a:b+1])
	}
	candidates = append(candidates, s)
	var obj M
	for _, c := range candidates {
		var v any
		if json.Unmarshal([]byte(c), &v) == nil {
			if m, ok := v.(M); ok {
				obj = m
				break
			}
		}
	}
	if obj == nil {
		return nil
	}
	clean := func(v any, max int) string {
		s := cleanSpaces(str(v))
		r := []rune(s)
		if len(r) > max {
			r = r[:max]
		}
		return string(r)
	}
	rawActions := toMList(obj["actions"])
	if len(rawActions) == 0 {
		rawActions = toMList(obj["tasks"])
	}
	if len(rawActions) == 0 {
		rawActions = toMList(obj["todos"])
	}
	actions := []M{}
	for _, raw := range rawActions {
		title := clean(raw["title"], 120)
		if title == "" {
			title = clean(raw["task"], 120)
		}
		if title == "" {
			title = clean(raw["content"], 120)
		}
		if title == "" {
			continue
		}
		assignee := clean(raw["assignee"], 40)
		if assignee == "" {
			assignee = clean(raw["owner"], 40)
		}
		if assignee == "" {
			assignee = clean(raw["who"], 40)
		}
		var due any
		if d := strings.TrimSpace(str(raw["due"])); isDateStr(d) {
			due = d
		}
		prio := intOf(raw["priority"])
		if prio < 0 || prio > 3 {
			prio = 0
		}
		actions = append(actions, M{"title": title, "assignee": assignee, "due": due, "priority": float64(prio)})
		if len(actions) >= 10 {
			break
		}
	}
	decisions := []string{}
	for _, x := range anyToStrings(obj["decisions"]) {
		if d := clean(x, 160); d != "" {
			decisions = append(decisions, d)
		}
		if len(decisions) >= 6 {
			break
		}
	}
	title := clean(obj["title"], 40)
	summary := clean(obj["summary"], 600)
	if summary == "" {
		summary = clean(obj["abstract"], 600)
	}
	if title == "" && summary == "" && len(actions) == 0 && len(decisions) == 0 {
		return nil
	}
	if title == "" {
		title = "会议纪要"
	}
	return M{"title": title, "summary": summary, "decisions": decisions, "actions": actions}
}

// ---------- AI handlers ----------

func (a *Backend) handleAiChat(payload M) (string, error) {
	if err := a.requireAI(); err != nil {
		return "", err
	}
	history := toMList(payload["messages"])
	content, model, err := aiChat(a.aiCreds(), buildChatMessages(history, a.aiContext()), 0.3, 60*time.Second)
	if err != nil {
		return "", err
	}
	return okJSON("reply", content, "model", model), nil
}

func (a *Backend) handleAiBrief(kind string) (string, error) {
	if err := a.requireAI(); err != nil {
		return "", err
	}
	ctx := a.aiContext()
	if len(toMList(ctx["tasks"])) == 0 && len(toMList(ctx["doneToday"])) == 0 && len(toMList(ctx["notes"])) == 0 {
		return "", &appErr{"现在还没有待办或笔记，先记点内容再让 AI 总结吧"}
	}
	if kind != "weekly" {
		kind = "brief"
	}
	content, model, err := aiChat(a.aiCreds(), buildBriefMessages(ctx, kind), 0.3, 60*time.Second)
	if err != nil {
		return "", err
	}
	return okJSON("reply", content, "model", model), nil
}

func (a *Backend) handleAiBreakdown(payload M) (string, error) {
	if err := a.requireAI(); err != nil {
		return "", err
	}
	ctx := a.aiContext()
	tasks := toMList(ctx["tasks"])
	var target M
	if id := str(payload["taskId"]); id != "" {
		for _, t := range tasks {
			if str(t["id"]) == id {
				target = t
				break
			}
		}
	}
	if target == nil && len(tasks) > 0 {
		target = tasks[0]
	}
	if target == nil {
		return "", &appErr{"现在没有待办可以拆解，先添加一条任务吧"}
	}
	content, _, err := aiChat(a.aiCreds(), buildBreakdownMessages(target, ctx), 0.2, 60*time.Second)
	if err != nil {
		return "", err
	}
	items := parseBreakdown(content)
	if len(items) == 0 {
		return "", &appErr{"AI 没有返回可用的步骤，请再试一次或换一个更擅长按格式输出的模型"}
	}
	return okJSON("task", M{"id": target["id"], "title": target["title"]}, "items", items), nil
}

func (a *Backend) handleAiPolish(payload M) (string, error) {
	if err := a.requireAI(); err != nil {
		return "", err
	}
	id := str(payload["noteId"])
	a.store.mu.Lock()
	var note M
	for _, n := range a.store.notes {
		if str(n["id"]) == id && !truthy(n["deleted"]) {
			note = n
			break
		}
	}
	var bodyCopy string
	if note != nil {
		bodyCopy = str(note["body"]) + str(note["title"])
	}
	var noteCopy M
	if note != nil {
		noteCopy = cloneM(note)
	}
	a.store.mu.Unlock()
	if noteCopy == nil {
		return "", &appErr{"笔记不存在或已删除"}
	}
	if strings.TrimSpace(bodyCopy) == "" {
		return "", &appErr{"这篇笔记还是空的，先写点内容再让 AI 整理"}
	}
	content, _, err := aiChat(a.aiCreds(), buildPolishMessages(noteCopy), 0.2, 60*time.Second)
	if err != nil {
		return "", err
	}
	out := stripCodeFence(content)
	return okJSON("reply", out, "title", titleFromReply(out)), nil
}

func (a *Backend) handleAiTest() (string, error) {
	if err := a.requireAI(); err != nil {
		return "", err
	}
	content, model, err := aiChat(a.aiCreds(), []M{{"role": "user", "content": "请只回复两个字：可用"}}, 0, 45*time.Second)
	if err != nil {
		return "", err
	}
	return okJSON("reply", content, "model", model), nil
}

var transcribeModelRe = regexp.MustCompile(`(?i)whisper|transcrib|sensevoice|paraformer|speech[-_ ]?to[-_ ]?text|(^|[/_-])asr([/_-]|$)|(^|[/_-])stt([/_-]|$)`)

func (a *Backend) handleAiListModels(payload M) (string, error) {
	saved := a.aiCreds()
	base := strings.TrimSpace(str(payload["baseUrl"]))
	if base == "" {
		base = saved.baseURL
	}
	apiKey := strings.TrimSpace(str(payload["apiKey"]))
	if apiKey == "" {
		if base == saved.baseURL {
			apiKey = saved.apiKey
		} else if isMagpieURL(base) {
			apiKey = magpieDefaultKey
		} else {
			apiKey = a.store.getSecret("ai.apiKey")
		}
	}
	b, err := normalizeBaseURL(base)
	if err != nil {
		return "", err
	}
	b = strings.TrimSuffix(b, "/models")
	base = strings.TrimSuffix(base, "/models")
	_ = b
	var data any
	ok := false
	for _, suffix := range []string{"/models?kind=all", "/models"} {
		req, _ := http.NewRequest("GET", base+suffix, nil)
		req.Header.Set("Accept", "application/json")
		if apiKey != "" {
			req.Header.Set("Authorization", "Bearer "+apiKey)
		}
		res, derr := httpClient(15*time.Second, false).Do(req)
		if derr != nil {
			return "", &appErr{"无法连接接口地址：请确认服务已启动且 Base URL 正确（" + base + "）"}
		}
		raw, _ := io.ReadAll(io.LimitReader(res.Body, 8<<20))
		res.Body.Close()
		if res.StatusCode >= 200 && res.StatusCode < 300 {
			_ = json.Unmarshal(raw, &data)
			ok = true
			break
		}
	}
	if !ok {
		return "", &appErr{"拉取模型列表失败：请检查接口地址、API Key 与网络"}
	}
	rawList := []any{}
	switch v := data.(type) {
	case []any:
		rawList = v
	case M:
		if a, ok := v["data"].([]any); ok {
			rawList = a
		} else if a, ok := v["models"].([]any); ok {
			rawList = a
		}
	}
	models := []M{}
	seen := map[string]bool{}
	hasKind := false
	chatList := []string{}
	transcription := []string{}
	for _, item := range rawList {
		var obj M
		switch v := item.(type) {
		case string:
			obj = M{"id": v}
		case M:
			obj = v
		default:
			continue
		}
		id := strings.TrimSpace(str(obj["id"]))
		if id == "" {
			id = strings.TrimSpace(str(obj["name"]))
		}
		if id == "" {
			id = strings.TrimSpace(str(obj["model"]))
		}
		if id == "" || seen[id] {
			continue
		}
		seen[id] = true
		kind := str(obj["kind"])
		if kind == "" {
			kind = "chat"
		} else {
			hasKind = true
		}
		owner := str(obj["owned_by"])
		if owner == "" {
			owner = str(obj["owner"])
		}
		name := str(obj["display_name"])
		if name == "" {
			name = str(obj["displayName"])
		}
		if name == "" {
			name = str(obj["magpie_label"])
		}
		models = append(models, M{"id": id, "kind": kind, "owner": owner, "name": name})
		if kind == "transcription" || (!hasKind && transcribeModelRe.MatchString(id)) {
			transcription = append(transcription, id)
		}
		if kind == "chat" {
			chatList = append(chatList, id)
		}
	}
	return okJSON("models", models, "chat", chatList, "transcription", transcription, "total", len(models)), nil
}

func (a *Backend) handleAiDetectMagpie() (string, error) {
	port := magpiePort
	if home, err := os.UserHomeDir(); err == nil {
		raw, rerr := os.ReadFile(filepath.Join(home, ".config", "magpie", "settings.json"))
		if rerr == nil {
			var m M
			if json.Unmarshal(raw, &m) == nil {
				if p := intOf(m["port"]); p > 0 && p < 65536 {
					port = p
				}
			}
		}
	}
	res, derr := httpClient(1500*time.Millisecond, false).Get(fmt.Sprintf("http://127.0.0.1:%d/api/hello", port))
	if derr == nil {
		defer res.Body.Close()
		raw, _ := io.ReadAll(io.LimitReader(res.Body, 64<<10))
		var data M
		if json.Unmarshal(raw, &data) == nil && str(data["name"]) == "magpie" {
			return okJSON("found", true, "version", str(data["version"]), "port", port, "baseUrl", fmt.Sprintf("http://127.0.0.1:%d/v1", port)), nil
		}
	}
	return okJSON("found", false, "version", "", "port", 0, "baseUrl", magpieDefaultBase), nil
}

func (a *Backend) handleAiAudioPick() (string, error) {
	path, err := runtime.OpenFileDialog(a.ctx, runtime.OpenDialogOptions{
		Title: "选择录音文件",
		Filters: []runtime.FileFilter{{DisplayName: "录音 / 音频", Pattern: "*.mp3;*.m4a;*.wav;*.ogg;*.oga;*.webm;*.mp4;*.flac;*.aac;*.amr;*.opus"}},
	})
	if err != nil || path == "" {
		return okJSON("canceled", true), nil
	}
	return okJSON("canceled", false, "path", path, "name", filepath.Base(path)), nil
}

var mimeByExt = map[string]string{
	".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".mp4": "audio/mp4", ".wav": "audio/wav", ".ogg": "audio/ogg",
	".oga": "audio/ogg", ".webm": "audio/webm", ".flac": "audio/flac", ".aac": "audio/aac", ".amr": "audio/amr", ".opus": "audio/opus",
}

func (a *Backend) handleAiTranscribe(payload M) (string, error) {
	if err := a.requireModule("ai"); err != nil {
		return "", err
	}
	filePath := str(payload["path"])
	if filePath == "" {
		return "", &appErr{"请先选择一段录音文件"}
	}
	creds := a.aiCreds()
	model := strings.TrimSpace(creds.transcribeModel)
	if model == "" {
		return "", &appErr{"还没有填写语音转写模型：请到「设置 → AI 助手」点「拉取模型」选择转写模型（如 Magpie 的 minimax-code/MiniMax-Transcribe、OpenAI 的 whisper-1、Groq 的 whisper-large-v3-turbo）"}
	}
	base, err := normalizeBaseURL(creds.baseURL)
	if err != nil {
		return "", err
	}
	url := base + "/audio/transcriptions"
	if strings.HasSuffix(strings.ToLower(base), "/audio/transcriptions") {
		url = base
	}
	fi, serr := os.Stat(filePath)
	if serr != nil {
		return "", &appErr{"读不到录音文件：" + filepath.Base(filePath)}
	}
	if fi.Size() == 0 {
		return "", &appErr{"录音文件是空的"}
	}
	if fi.Size() > 24*1024*1024 {
		return "", &appErr{"录音文件超过 24 MB，请压缩或切成小段后再试"}
	}
	f, oerr := os.Open(filePath)
	if oerr != nil {
		return "", &appErr{"读不到录音文件：" + filepath.Base(filePath)}
	}
	defer f.Close()
	var buf bytes.Buffer
	w := multipart.NewWriter(&buf)
	part, _ := w.CreateFormFile("file", filepath.Base(filePath))
	_, _ = io.Copy(part, f)
	_ = w.WriteField("model", model)
	_ = w.WriteField("language", "zh")
	_ = w.WriteField("response_format", "json")
	_ = w.Close()
	req, _ := http.NewRequest("POST", url, &buf)
	req.Header.Set("Content-Type", w.FormDataContentType())
	if creds.apiKey != "" {
		req.Header.Set("Authorization", "Bearer "+creds.apiKey)
	}
	res, derr := httpClient(180*time.Second, false).Do(req)
	if derr != nil {
		return "", &appErr{"无法连接转写服务：请检查网络和接口地址（Base URL）是否正确"}
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(res.Body, 8<<20))
	var data M
	_ = json.Unmarshal(raw, &data)
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return "", &appErr{aiExplainStatus(res.StatusCode, data, string(raw))}
	}
	out := ""
	for _, k := range []string{"text", "result", "transcript"} {
		if s := str(data[k]); s != "" {
			out = s
			break
		}
	}
	if out == "" && data == nil {
		return "", &appErr{"转写服务返回了无法识别的内容（需要是 OpenAI /audio/transcriptions 兼容接口）"}
	}
	if strings.TrimSpace(out) == "" {
		return "", &appErr{"没有识别出任何文字：录音可能太短或没有人声"}
	}
	m := str(data["model"])
	if m == "" {
		m = model
	}
	return okJSON("text", strings.TrimSpace(out), "model", m), nil
}

func (a *Backend) handleAiMeeting(payload M) (string, error) {
	if err := a.requireAI(); err != nil {
		return "", err
	}
	transcript := strings.TrimSpace(str(payload["transcript"]))
	if transcript == "" {
		return "", &appErr{"没有可分析的转写文字"}
	}
	ctx := a.aiContext()
	content, _, err := aiChat(a.aiCreds(), buildMeetingMessages(transcript, ctx), 0.2, 90*time.Second)
	if err != nil {
		return "", err
	}
	meeting := parseMeeting(content)
	if meeting == nil {
		return "", &appErr{"AI 没有返回可用的会议纪要，请再试一次或换一个更擅长按格式输出的模型"}
	}
	return okJSON("meeting", meeting, "transcript", transcript), nil
}
