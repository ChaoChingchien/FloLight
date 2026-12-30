package main

import (
	"sort"
	"strings"
)

// 跨待办与笔记的本地检索（Ctrl+K 快速搜索 / MCP 共用）。

func containsFold(hay string, needle string) bool {
	return strings.Contains(strings.ToLower(hay), needle)
}

func taskSearchHay(t M) string {
	return str(t["title"]) + "\n" + str(t["notes"]) + "\n" + strings.Join(anyToStrings(t["tags"]), " ") + "\n" + str(t["assignee"])
}

func (s *Store) search(raw string) M {
	q := strings.ToLower(strings.TrimSpace(raw))
	out := M{"query": q, "tasks": []M{}, "notes": []M{}}
	if q == "" {
		return out
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	mods := s.resolveModulesLocked()

	tasks := []M{}
	for _, t := range s.localOpenTasksLocked() {
		if !containsFold(taskSearchHay(t), q) {
			continue
		}
		row := cloneM(t)
		row["source"] = "local"
		row["listName"] = nil
		row["listColor"] = nil
		tasks = append(tasks, row)
		if len(tasks) >= 20 {
			break
		}
	}
	if len(tasks) < 20 && mods["dida"].(bool) {
		cfgFilter, _ := s.cfg["filter"].(M)
		visible, _ := applyFilter(toMList(s.dida["tasks"]), cfgFilter)
		for _, t := range visible {
			if truthy(t["done"]) || !containsFold(taskSearchHay(t), q) {
				continue
			}
			row := cloneM(t)
			if str(row["source"]) == "" {
				row["source"] = "dida"
			}
			tasks = append(tasks, row)
			if len(tasks) >= 20 {
				break
			}
		}
	}

	notes := []M{}
	for _, n := range s.notes {
		if truthy(n["deleted"]) {
			continue
		}
		if !containsFold(str(n["title"])+"\n"+str(n["body"]), q) {
			continue
		}
		notes = append(notes, M{
			"id": n["id"], "title": n["title"], "body": n["body"], "pinned": truthy(n["pinned"]),
			"createdAt": n["createdAt"], "updatedAt": n["updatedAt"],
		})
	}
	sort.SliceStable(notes, func(i, j int) bool { return numf(notes[i]["updatedAt"]) > numf(notes[j]["updatedAt"]) })
	if len(notes) > 20 {
		notes = notes[:20]
	}
	out["tasks"] = tasks
	out["notes"] = notes
	return out
}
