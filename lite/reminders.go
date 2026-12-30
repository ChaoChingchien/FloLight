package main

import (
	"fmt"
	"strings"
	"time"
)

// 到期提醒（纯函数部分，与 src/main/reminders.js 保持一致）。
// 只提醒带具体时刻（dueAt）的本地未完成待办；到期前 10 分钟到到期后 2 分钟窗口内提醒一次。

const (
	reminderLeadMs  int64 = 10 * 60 * 1000
	reminderGraceMs int64 = 2 * 60 * 1000
)

func taskDueAtMs(t M) int64 {
	if t == nil {
		return 0
	}
	if v := t["dueAt"]; v != nil {
		if f := numf(v); f > 1e11 {
			return int64(f)
		}
	}
	s := str(t["dueAt"])
	if s == "" {
		return 0
	}
	if ts, err := time.Parse(time.RFC3339, s); err == nil {
		return ts.UnixMilli()
	}
	if ts, err := time.ParseInLocation("2006-01-02 15:04", s, time.Local); err == nil {
		return ts.UnixMilli()
	}
	return 0
}

func reminderKey(t M) string {
	return str(t["id"]) + "@" + fmt.Sprintf("%d", taskDueAtMs(t))
}

func isTimedOpenTask(t M) bool {
	if t == nil || truthy(t["deleted"]) || truthy(t["done"]) {
		return false
	}
	return taskDueAtMs(t) > 0
}

// pickDueReminders 返回本窗口内应当提醒的任务条目（含 key / task / late）。
func pickDueReminders(tasks []M, now int64, already map[string]bool, leadMs, graceMs int64) []M {
	out := []M{}
	for _, t := range tasks {
		if !isTimedOpenTask(t) {
			continue
		}
		due := taskDueAtMs(t)
		if due-now > leadMs {
			continue
		}
		if now-due > graceMs {
			continue
		}
		key := reminderKey(t)
		if already[key] {
			continue
		}
		out = append(out, M{"key": key, "task": t, "late": now > due})
	}
	return out
}

func pruneReminderKeys(reminded map[string]bool, tasks []M) {
	live := map[string]bool{}
	for _, t := range tasks {
		if isTimedOpenTask(t) {
			live[reminderKey(t)] = true
		}
	}
	for k := range reminded {
		if !live[k] {
			delete(reminded, k)
		}
	}
}

// reminderMessage 组装系统通知文案。
func reminderMessage(t M, now int64) (title, body string) {
	due := taskDueAtMs(t)
	d := time.UnixMilli(due)
	hhmm := fmt.Sprintf("%02d:%02d", d.Hour(), d.Minute())
	name := str(t["title"])
	if name == "" {
		name = "待办"
	}
	notes := strings.TrimSpace(str(t["notes"]))
	late := now > due
	mins := int((due - now + 60000 - 1) / 60000)
	if late {
		title = "已到时间：" + name
		body = hhmm + " 到期"
	} else {
		title = "即将到期：" + name
		if mins < 1 {
			mins = 1
		}
		body = fmt.Sprintf("%s 到期，还有约 %d 分钟", hhmm, mins)
	}
	if notes != "" {
		body += "\n" + notes
	}
	return title, body
}

// tickReminders 由后台循环每 20 秒调用一次。
func (a *Backend) tickReminders() {
	if !truthy(a.store.cfgGet("reminders")) {
		return
	}
	now := nowMs()
	a.store.mu.Lock()
	tasks := make([]M, len(a.store.tasks))
	copy(tasks, a.store.tasks)
	a.store.mu.Unlock()

	a.mu.Lock()
	if a.reminded == nil {
		a.reminded = map[string]bool{}
	}
	pruneReminderKeys(a.reminded, tasks)
	due := pickDueReminders(tasks, now, a.reminded, reminderLeadMs, reminderGraceMs)
	for _, item := range due {
		a.reminded[str(item["key"])] = true
	}
	a.mu.Unlock()

	for _, item := range due {
		t, _ := item["task"].(M)
		title, body := reminderMessage(t, now)
		a.notify(title, body)
	}
}
