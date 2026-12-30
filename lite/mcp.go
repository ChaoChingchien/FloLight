package main

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"time"
)

// 可选扩展模块 mcp：仅监听 127.0.0.1，使用 Bearer Token 鉴权的本地 MCP（Model Context Protocol）
// JSON-RPC over HTTP 接口。暴露基础工具：读取 / 新增 / 完成待办、读取笔记、查看团队派发。

const mcpDefaultPort = 38471

type mcpServer struct {
	a     *Backend
	srv   *http.Server
	ln    net.Listener
	port  int
	token string
}

func randomToken() string {
	b := make([]byte, 24)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

// ensureMcpToken 返回现有 token；优先从 DPAPI 加密的 secrets.json 读取，没有时生成并写入。
func (s *Store) ensureMcpToken(force bool) string {
	s.mu.Lock()
	defer s.mu.Unlock()
	m, _ := s.cfg["mcp"].(M)
	if m == nil {
		m = M{"port": float64(mcpDefaultPort)}
		s.cfg["mcp"] = m
	}
	tok := str(s.secrets["mcp.token"])
	if _, exists := m["token"]; exists {
		if oldTok := strings.TrimSpace(str(m["token"])); oldTok != "" && tok == "" && !s.secretsDecryptFailed {
			tok = oldTok
			s.secrets["mcp.token"] = tok
			s.saveSecretsLocked()
		}
		delete(m, "token")
		s.saveConfigLocked()
	}
	// 解密失败保护：非强制生成时不要清掉保护标记、不要覆盖原 secrets.json，
	// 只在本次运行内存里给 MCP 一个临时 token。
	if s.secretsDecryptFailed && !force {
		if tok == "" {
			tok = randomToken()
			s.secrets["mcp.token"] = tok
		}
		return tok
	}
	if force || tok == "" {
		tok = randomToken()
		s.secretsDecryptFailed = false
		s.secrets["mcp.token"] = tok
		s.saveSecretsLocked()
	}
	return tok
}

func (a *Backend) startMCPIfEnabled() {
	if a.store.moduleOn("mcp") {
		a.startMCP()
	}
}

func (a *Backend) startMCP() {
	if !a.store.moduleOn("mcp") {
		return
	}
	token := a.store.ensureMcpToken(false)
	port := intOf(a.store.cfgGet("mcp.port"))
	if port <= 0 || port > 65535 {
		port = mcpDefaultPort
	}
	a.mcpMu.Lock()
	if a.mcp != nil && a.mcp.port == port && a.mcp.token == token {
		a.mcpMu.Unlock()
		return
	}
	old := a.mcp
	a.mcp = nil
	a.mcpMu.Unlock()
	if old != nil {
		old.close()
	}

	ln, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", port))
	if err != nil {
		a.toast(fmt.Sprintf("MCP 服务启动失败（127.0.0.1:%d）：%v", port, err), "error", 3600)
		a.broadcast()
		return
	}
	srv := &mcpServer{a: a, port: port, token: token, ln: ln}
	srv.srv = &http.Server{
		Handler:           http.HandlerFunc(srv.handle),
		ReadHeaderTimeout: 5 * time.Second,
		WriteTimeout:      15 * time.Second,
	}
	a.mcpMu.Lock()
	a.mcp = srv
	a.mcpMu.Unlock()
	go func() { _ = srv.srv.Serve(ln) }()
	a.broadcast()
}

func (s *mcpServer) close() {
	if s == nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	_ = s.srv.Shutdown(ctx)
	if s.ln != nil {
		_ = s.ln.Close()
	}
}

func (a *Backend) stopMCP() {
	a.mcpMu.Lock()
	srv := a.mcp
	a.mcp = nil
	a.mcpMu.Unlock()
	if srv != nil {
		srv.close()
		a.broadcast()
	}
}

func (a *Backend) restartMCP() {
	a.stopMCP()
	if a.store.moduleOn("mcp") {
		a.startMCP()
	}
}

func (a *Backend) handleMcpRotateToken() (string, error) {
	if err := a.requireModule("mcp"); err != nil {
		return "", err
	}
	a.store.ensureMcpToken(true)
	a.restartMCP()
	return okJSON("mcp", a.mcpInfo(), "toast", "已重新生成 MCP Token，旧 Token 立即失效"), nil
}

func (a *Backend) mcpInfo() M {
	token := a.store.getSecret("mcp.token")
	port := intOf(a.store.cfgGet("mcp.port"))
	if port <= 0 || port > 65535 {
		port = mcpDefaultPort
	}
	a.mcpMu.Lock()
	running := a.mcp != nil
	if a.mcp != nil {
		port = a.mcp.port
		token = a.mcp.token
	}
	a.mcpMu.Unlock()
	return M{
		"enabled": a.store.moduleOn("mcp"), "running": running, "port": float64(port),
		"url": fmt.Sprintf("http://127.0.0.1:%d/mcp", port), "token": token,
	}
}

// mcpPublicLocked 在 buildState 持锁期间组装 MCP 状态（不重复获取 store 锁）。
func (a *Backend) mcpPublicLocked(cfg M, enabled bool) M {
	m, _ := cfg["mcp"].(M)
	port := intOf(m["port"])
	if port <= 0 || port > 65535 {
		port = mcpDefaultPort
	}
	running := false
	a.mcpMu.Lock()
	if a.mcp != nil {
		running = true
		port = a.mcp.port
	}
	a.mcpMu.Unlock()
	return M{
		"enabled": enabled, "running": running, "port": float64(port),
		"url": fmt.Sprintf("http://127.0.0.1:%d/mcp", port), "token": str(a.store.secrets["mcp.token"]),
	}
}

func isAllowedMCPOrigin(origin string) bool {
	if strings.TrimSpace(origin) == "" {
		return true
	}
	u, err := url.Parse(origin)
	if err != nil {
		return false
	}
	host := strings.ToLower(u.Hostname())
	return host == "localhost" || host == "127.0.0.1" || host == "::1"
}

func (srv *mcpServer) handle(w http.ResponseWriter, r *http.Request) {
	if r.URL.Path != "/mcp" && r.URL.Path != "/" {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	if !isAllowedMCPOrigin(r.Header.Get("Origin")) {
		w.WriteHeader(http.StatusForbidden)
		_, _ = w.Write([]byte(`{"jsonrpc":"2.0","error":{"code":-32003,"message":"forbidden：拒绝非本机 Origin"}}`))
		return
	}
	if r.Method != http.MethodPost {
		w.Header().Set("Allow", "POST")
		w.WriteHeader(http.StatusMethodNotAllowed)
		_, _ = w.Write([]byte(`{"jsonrpc":"2.0","error":{"code":-32600,"message":"只支持 POST JSON-RPC 请求"}}`))
		return
	}
	auth := strings.TrimSpace(r.Header.Get("Authorization"))
	const prefix = "Bearer "
	if !strings.HasPrefix(auth, prefix) || subtle.ConstantTimeCompare([]byte(strings.TrimSpace(auth[len(prefix):])), []byte(srv.token)) != 1 {
		w.Header().Set("WWW-Authenticate", `Bearer realm="FloLight MCP"`)
		w.WriteHeader(http.StatusUnauthorized)
		_, _ = w.Write([]byte(`{"jsonrpc":"2.0","error":{"code":-32001,"message":"unauthorized：缺少或错误的 Bearer Token"}}`))
		return
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, 1<<20))
	if err != nil {
		http.Error(w, `{"jsonrpc":"2.0","error":{"code":-32700,"message":"读取请求失败"}}`, http.StatusBadRequest)
		return
	}
	trimmed := strings.TrimSpace(string(body))
	if strings.HasPrefix(trimmed, "[") {
		var batch []json.RawMessage
		if json.Unmarshal(body, &batch) != nil {
			w.WriteHeader(http.StatusBadRequest)
			_, _ = w.Write([]byte(`{"jsonrpc":"2.0","error":{"code":-32700,"message":"JSON 解析失败"}}`))
			return
		}
		out := []M{}
		for _, item := range batch {
			var req M
			if json.Unmarshal(item, &req) != nil {
				continue
			}
			if resp, has := srv.handleRPC(req); has {
				out = append(out, resp)
			}
		}
		if len(out) == 0 {
			w.WriteHeader(http.StatusAccepted)
			return
		}
		_ = json.NewEncoder(w).Encode(out)
		return
	}
	var req M
	if json.Unmarshal(body, &req) != nil {
		w.WriteHeader(http.StatusBadRequest)
		_, _ = w.Write([]byte(`{"jsonrpc":"2.0","error":{"code":-32700,"message":"JSON 解析失败"}}`))
		return
	}
	resp, has := srv.handleRPC(req)
	if !has {
		w.WriteHeader(http.StatusAccepted)
		return
	}
	_ = json.NewEncoder(w).Encode(resp)
}

func rpcError(id any, code int, msg string) M {
	return M{"jsonrpc": "2.0", "id": id, "error": M{"code": float64(code), "message": msg}}
}

func (srv *mcpServer) handleRPC(req M) (M, bool) {
	id, hasID := req["id"]
	method := str(req["method"])
	if !hasID || method == "" {
		// 通知（如 notifications/initialized）不需要响应
		if method == "" {
			return rpcError(id, -32600, "缺少 method"), true
		}
		return nil, false
	}
	params, _ := req["params"].(M)
	switch method {
	case "initialize":
		pv := "2025-03-26"
		if p, ok := params["protocolVersion"].(string); ok && p != "" {
			pv = p
		}
		return M{
			"jsonrpc": "2.0", "id": id,
			"result": M{
				"protocolVersion": pv,
				"capabilities":    M{"tools": M{"listChanged": false}},
				"serverInfo":      M{"name": "flo-light", "title": "浮光 FloLight", "version": appVersion},
				"instructions":    "浮光的本地待办 / 笔记工具集：可用 list_tasks 读取待办、add_task 新增待办、complete_task 完成任务、list_notes 读取笔记、list_dispatches 查看团队派发。",
			},
		}, true
	case "ping":
		return M{"jsonrpc": "2.0", "id": id, "result": M{}}, true
	case "tools/list":
		return M{"jsonrpc": "2.0", "id": id, "result": M{"tools": mcpToolDefs()}}, true
	case "tools/call":
		name := str(params["name"])
		args, _ := params["arguments"].(M)
		if args == nil {
			args = M{}
		}
		text, isErr := srv.callTool(name, args)
		return M{
			"jsonrpc": "2.0", "id": id,
			"result": M{
				"content": []any{M{"type": "text", "text": text}},
				"isError": isErr,
			},
		}, true
	default:
		if strings.HasPrefix(method, "notifications/") {
			return nil, false
		}
		return rpcError(id, -32601, "未知的 MCP 方法："+method), true
	}
}

func mcpToolDefs() []M {
	return []M{
		{
			"name": "list_tasks", "description": "读取浮光里的待办任务（本地待办 + 可见的滴答清单任务）。",
			"inputSchema": M{
				"type": "object",
				"properties": M{
					"include_done": M{"type": "boolean", "description": "是否包含已完成任务，默认 false"},
					"query":        M{"type": "string", "description": "按标题 / 备注 / 标签过滤（可选）"},
					"limit":        M{"type": "number", "description": "最多返回条数，默认 50"},
				},
			},
		},
		{
			"name": "add_task", "description": "新增一条本地待办任务。",
			"inputSchema": M{
				"type": "object",
				"properties": M{
					"title":    M{"type": "string", "description": "任务标题（必填）"},
					"notes":    M{"type": "string", "description": "备注"},
					"due":      M{"type": "string", "description": "截止日期 YYYY-MM-DD"},
					"dueTime":  M{"type": "string", "description": "具体时刻 HH:MM（配合 due）"},
					"priority": M{"type": "number", "description": "0 无 / 1 低 / 2 中 / 3 高"},
					"tags":     M{"type": "array", "items": M{"type": "string"}, "description": "标签列表"},
				},
				"required": []any{"title"},
			},
		},
		{
			"name": "complete_task", "description": "把一条本地待办标记为已完成（传 id）。",
			"inputSchema": M{
				"type": "object",
				"properties": M{"id": M{"type": "string", "description": "任务 id"}},
				"required":     []any{"id"},
			},
		},
		{
			"name": "list_notes", "description": "读取浮光里的笔记（标题与正文）。",
			"inputSchema": M{"type": "object", "properties": M{}},
		},
		{
			"name": "list_dispatches", "description": "查看团队协作里的派发任务。",
			"inputSchema": M{"type": "object", "properties": M{}},
		},
	}
}

func (srv *mcpServer) callTool(name string, args M) (string, bool) {
	a := srv.a
	okJSON := func(v any) (string, bool) {
		b, err := json.MarshalIndent(v, "", "  ")
		if err != nil {
			return err.Error(), true
		}
		return string(b), false
	}
	switch name {
	case "list_tasks":
		return okJSON(a.mcpListTasks(truthy(args["include_done"]), str(args["query"]), intOf(args["limit"])))
	case "add_task":
		if strings.TrimSpace(str(args["title"])) == "" {
			return "缺少 title", true
		}
		payload := M{"title": str(args["title"])}
		for _, k := range []string{"notes", "due", "dueTime", "projectId", "repeat", "assignee"} {
			if v, ok := args[k]; ok {
				payload[k] = v
			}
		}
		if v, ok := args["priority"]; ok {
			payload["priority"] = v
		}
		if v, ok := args["tags"]; ok {
			payload["tags"] = v
		}
		task, err := a.store.addTask(payload)
		if err != nil {
			return err.Error(), true
		}
		a.broadcast()
		a.scheduleAutoSync()
		return okJSON(task)
	case "complete_task":
		id := str(args["id"])
		if id == "" {
			return "缺少 id", true
		}
		if err := a.store.setTaskDone(id, true); err != nil {
			return err.Error(), true
		}
		a.broadcast()
		a.scheduleAutoSync()
		return okJSON(M{"ok": true, "id": id})
	case "list_notes":
		return okJSON(a.mcpListNotes())
	case "list_dispatches":
		return okJSON(a.mcpListDispatches())
	}
	return "未知的工具：" + name, true
}

func (a *Backend) mcpListTasks(includeDone bool, query string, limit int) []M {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	q := strings.ToLower(strings.TrimSpace(query))
	st := a.store.buildState()
	out := []M{}
	for _, t := range toMList(st["tasks"]) {
		if truthy(t["done"]) && !includeDone {
			continue
		}
		if q != "" && !containsFold(taskSearchHay(t), q) {
			continue
		}
		out = append(out, compactTask(t))
		if len(out) >= limit {
			break
		}
	}
	if includeDone {
		// 已完成任务不在 state.tasks 里，直接从本地数据补上最近完成的
		a.store.mu.Lock()
		done := []M{}
		for _, t := range a.store.tasks {
			if !truthy(t["deleted"]) && truthy(t["done"]) {
				if q != "" && !containsFold(taskSearchHay(t), q) {
					continue
				}
				row := cloneM(t)
				row["source"] = "local"
				done = append(done, row)
			}
		}
		a.store.mu.Unlock()
		sort.SliceStable(done, func(i, j int) bool { return numf(done[i]["doneAt"]) > numf(done[j]["doneAt"]) })
		for _, t := range done {
			if len(out) >= limit {
				break
			}
			out = append(out, compactTask(t))
		}
	}
	return out
}

func compactTask(t M) M {
	return M{
		"id": t["id"], "title": t["title"], "notes": t["notes"], "done": truthy(t["done"]),
		"due": t["due"], "dueTime": t["dueTime"], "dueAt": t["dueAt"], "priority": t["priority"],
		"status": t["status"], "tags": t["tags"], "projectId": t["projectId"], "assignee": t["assignee"],
		"source": t["source"], "from": t["from"], "listName": t["listName"], "repeat": t["repeat"],
		"updatedAt": t["updatedAt"], "createdAt": t["createdAt"],
	}
}

func (a *Backend) mcpListNotes() []M {
	a.store.mu.Lock()
	defer a.store.mu.Unlock()
	out := []M{}
	for _, n := range a.store.notes {
		if truthy(n["deleted"]) {
			continue
		}
		out = append(out, M{
			"id": n["id"], "title": n["title"], "body": n["body"], "pinned": truthy(n["pinned"]),
			"updatedAt": n["updatedAt"],
		})
	}
	sort.SliceStable(out, func(i, j int) bool { return numf(out[i]["updatedAt"]) > numf(out[j]["updatedAt"]) })
	return out
}

func (a *Backend) mcpListDispatches() []M {
	a.store.mu.Lock()
	defer a.store.mu.Unlock()
	out := []M{}
	for _, d := range toMList(a.store.team["dispatches"]) {
		if truthy(d["deleted"]) {
			continue
		}
		out = append(out, M{
			"id": d["id"], "title": d["title"], "notes": d["notes"], "assignee": d["assignee"],
			"from": d["from"], "due": d["due"], "priority": d["priority"], "status": d["status"],
			"doneAt": d["doneAt"], "createdAt": d["createdAt"], "updatedAt": d["updatedAt"],
		})
	}
	sort.SliceStable(out, func(i, j int) bool { return numf(out[i]["createdAt"]) > numf(out[j]["createdAt"]) })
	return out
}
