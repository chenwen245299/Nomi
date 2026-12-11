use chrono::{Datelike, Duration, NaiveDate};
use serde::{Deserialize, Deserializer, Serialize};
use std::{
    fs,
    path::PathBuf,
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::AppHandle;

use crate::storage;

const TODO_DIR: &str = "todo";
const TODO_FILE: &str = "todos.json";
const SCHEMA_VERSION: u32 = 2;
const MAX_TITLE: usize = 200;
const MAX_NOTES: usize = 4000;

// Data layout under the user's data folder — one plain, portable, human-readable
// file so the whole list can be diffed, synced or edited by hand:
//
//   todo/
//     todos.json    { "schemaVersion": 2, "todos": [ … ] }
//
// A todo carries its Eisenhower quadrant (1–4) and an optional local-calendar due
// date (`YYYY-MM-DD`). Both views the UI offers — the four-quadrant board and the
// per-day list — are just different groupings of this one array, so a todo never
// has to be moved between files when its date or quadrant changes.

#[derive(
    Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, schemars::JsonSchema,
)]
#[serde(rename_all = "lowercase")]
pub enum Recurrence {
    #[default]
    None,
    Daily,
    Weekly,
    Monthly,
    Yearly,
}

/// One todo item. `quadrant` is the Eisenhower cell:
/// 1 = 重要且紧急, 2 = 重要不紧急, 3 = 紧急不重要, 4 = 不重要不紧急.
#[derive(Debug, Clone, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct Todo {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub notes: String,
    pub quadrant: u8,
    /// `YYYY-MM-DD` in the user's local calendar, or `None` for "someday".
    /// With `end_date` set this is the first day of a multi-day span.
    #[serde(default)]
    pub due_date: Option<String>,
    /// Last day of a task that spans several days, or `None` for a single day.
    /// Always `>= due_date`, and never set without one — `normalize_span`
    /// guarantees both, so readers can treat `None` as "ends the day it starts".
    #[serde(default)]
    pub end_date: Option<String>,
    /// Optional start / end clock time (`HH:MM`, 24-hour) on the due date — a time
    /// block for the task. `None` means unset.
    #[serde(default)]
    pub start_time: Option<String>,
    #[serde(default)]
    pub end_time: Option<String>,
    /// Repetition carried only by the currently active occurrence. When that
    /// occurrence is completed it becomes a one-off history item and the rule
    /// moves to the newly generated next occurrence.
    #[serde(default)]
    pub recurrence: Recurrence,
    /// Original series date. Monthly/yearly advancement uses it so Jan 31 does
    /// not drift to the 28th forever after passing through February.
    #[serde(default)]
    pub recurrence_anchor_date: Option<String>,
    #[serde(default)]
    pub done: bool,
    #[serde(default)]
    pub completed_at: Option<u64>,
    pub created_at: u64,
    pub updated_at: u64,
    /// Manual sort key inside a quadrant, ascending. Rewritten as 0..n by
    /// `reorder_todos`; new items land after the current maximum.
    pub order: i64,
}

#[derive(Debug, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct TodoList {
    pub schema_version: u32,
    pub todos: Vec<Todo>,
}

/// Partial update. Every field is optional: absent means "leave unchanged".
/// `due_date` is doubly optional so the UI can distinguish "don't touch" (absent)
/// from "clear the date" (`null`).
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TodoPatch {
    title: Option<String>,
    notes: Option<String>,
    quadrant: Option<u8>,
    #[serde(default, deserialize_with = "some_option")]
    due_date: Option<Option<String>>,
    #[serde(default, deserialize_with = "some_option")]
    end_date: Option<Option<String>>,
    #[serde(default, deserialize_with = "some_option")]
    start_time: Option<Option<String>>,
    #[serde(default, deserialize_with = "some_option")]
    end_time: Option<Option<String>>,
    recurrence: Option<Recurrence>,
    done: Option<bool>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TodoUpdateResult {
    todo: Todo,
    next_todo: Option<Todo>,
}

/// Distinguishes an explicit JSON `null` from an absent key (serde maps both to
/// `None` without this): present-and-null becomes `Some(None)`.
fn some_option<'de, D, T>(deserializer: D) -> Result<Option<Option<T>>, D::Error>
where
    D: Deserializer<'de>,
    T: Deserialize<'de>,
{
    Option::deserialize(deserializer).map(Some)
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

fn todo_root(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = storage::current_root(app)?.join(TODO_DIR);
    fs::create_dir_all(&dir).map_err(|error| format!("无法创建 todo 目录：{error}"))?;
    Ok(dir)
}

fn todo_file(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(todo_root(app)?.join(TODO_FILE))
}

/// Read the list, tolerating a missing file (first run) but not a corrupt one —
/// refusing to start from scratch is what keeps a bad parse from wiping the data.
fn load(app: &AppHandle) -> Result<Vec<Todo>, String> {
    let path = todo_file(app)?;
    if !path.exists() {
        return Ok(Vec::new());
    }
    let contents =
        fs::read_to_string(&path).map_err(|error| format!("无法读取待办数据：{error}"))?;
    let file: TodoList = serde_json::from_str(&contents).map_err(|error| {
        format!(
            "待办数据无法解析，为保护数据没有覆盖它。文件：{}；错误：{error}",
            path.display()
        )
    })?;
    if file.schema_version > SCHEMA_VERSION {
        return Err(format!(
            "待办数据使用了更新版本的格式（版本 {}），当前应用仅支持版本 {SCHEMA_VERSION}。",
            file.schema_version
        ));
    }
    Ok(file.todos)
}

fn save(app: &AppHandle, todos: &[Todo]) -> Result<(), String> {
    let path = todo_file(app)?;
    let file = TodoList {
        schema_version: SCHEMA_VERSION,
        todos: todos.to_vec(),
    };
    let mut contents =
        serde_json::to_string_pretty(&file).map_err(|error| format!("无法序列化待办：{error}"))?;
    contents.push('\n');
    // Write-then-rename so a crash mid-write cannot truncate the real list.
    let temp = path.with_extension("json.tmp");
    fs::write(&temp, contents).map_err(|error| format!("无法保存待办数据：{error}"))?;
    fs::rename(&temp, &path).map_err(|error| format!("无法保存待办数据：{error}"))
}

fn clean_title(title: &str) -> Result<String, String> {
    let trimmed: String = title.trim().chars().take(MAX_TITLE).collect();
    if trimmed.trim().is_empty() {
        return Err("待办内容不能为空。".into());
    }
    Ok(trimmed.trim().to_string())
}

fn check_quadrant(quadrant: u8) -> Result<u8, String> {
    if (1..=4).contains(&quadrant) {
        Ok(quadrant)
    } else {
        Err("象限必须是 1 到 4。".into())
    }
}

/// Accept only a plain `YYYY-MM-DD` calendar date so the stored file stays
/// unambiguous (the frontend formats the user's local date; no timezone here).
/// Force a start/end pair into the one shape the rest of the code assumes:
/// an end never outlives its start, never stands alone, and a one-day span is
/// stored as `None` rather than a repeat of the start date — so "single day" has
/// exactly one representation everywhere.
fn normalize_span(due: Option<String>, end: Option<String>) -> (Option<String>, Option<String>) {
    let Some(due) = due else {
        // An end date with no start has nothing to span from.
        return (None, None);
    };
    match end {
        // Reversed input is a slip, not an error: the user picked the two dates
        // in the order that made sense to them.
        Some(end) if end < due => (Some(end), Some(due)),
        Some(end) if end == due => (Some(due), None),
        other => (Some(due), other),
    }
}

fn check_due_date(date: Option<String>) -> Result<Option<String>, String> {
    let Some(date) = date else {
        return Ok(None);
    };
    let date = date.trim().to_string();
    if date.is_empty() {
        return Ok(None);
    }
    let bytes = date.as_bytes();
    let shaped = bytes.len() == 10
        && bytes[4] == b'-'
        && bytes[7] == b'-'
        && bytes
            .iter()
            .enumerate()
            .all(|(index, byte)| index == 4 || index == 7 || byte.is_ascii_digit());
    if !shaped {
        return Err("日期格式必须是 YYYY-MM-DD。".into());
    }
    Ok(Some(date))
}

fn parse_calendar_date(value: &str) -> Result<NaiveDate, String> {
    NaiveDate::parse_from_str(value, "%Y-%m-%d")
        .map_err(|_| format!("日期不是有效的日历日期：{value}"))
}

fn clamped_calendar_date(year: i32, month: u32, day: u32) -> Result<NaiveDate, String> {
    let first = NaiveDate::from_ymd_opt(year, month, 1)
        .ok_or_else(|| "无法计算下一次重复日期。".to_string())?;
    let (next_year, next_month) = if month == 12 {
        (year + 1, 1)
    } else {
        (year, month + 1)
    };
    let next_first = NaiveDate::from_ymd_opt(next_year, next_month, 1)
        .ok_or_else(|| "无法计算下一次重复日期。".to_string())?;
    let last_day = (next_first - Duration::days(1)).day();
    NaiveDate::from_ymd_opt(first.year(), first.month(), day.min(last_day))
        .ok_or_else(|| "无法计算下一次重复日期。".to_string())
}

fn advance_recurrence_date(
    current: &str,
    anchor: &str,
    recurrence: Recurrence,
) -> Result<String, String> {
    let current = parse_calendar_date(current)?;
    let anchor = parse_calendar_date(anchor)?;
    let next = match recurrence {
        Recurrence::None => return Err("没有可计算的重复规则。".into()),
        Recurrence::Daily => current + Duration::days(1),
        Recurrence::Weekly => current + Duration::days(7),
        Recurrence::Monthly => {
            let (year, month) = if current.month() == 12 {
                (current.year() + 1, 1)
            } else {
                (current.year(), current.month() + 1)
            };
            clamped_calendar_date(year, month, anchor.day())?
        }
        Recurrence::Yearly => {
            clamped_calendar_date(current.year() + 1, anchor.month(), anchor.day())?
        }
    };
    Ok(next.format("%Y-%m-%d").to_string())
}

fn next_recurrence_date(
    current: &str,
    anchor: &str,
    recurrence: Recurrence,
    today: Option<&str>,
) -> Result<String, String> {
    let after = parse_calendar_date(today.unwrap_or(current))?;
    let mut next = advance_recurrence_date(current, anchor, recurrence)?;
    // A long-overdue repeating item should advance to its next useful date,
    // rather than forcing the user to complete every missed interval one by one.
    for _ in 0..100_000 {
        if parse_calendar_date(&next)? > after {
            return Ok(next);
        }
        next = advance_recurrence_date(&next, anchor, recurrence)?;
    }
    Err("重复日期跨度过大，无法计算下一次日期。".into())
}

/// Accept a plain `HH:MM` 24-hour clock time (or empty → `None`), so the stored
/// file stays as unambiguous as the date.
fn check_time(time: Option<String>) -> Result<Option<String>, String> {
    let Some(time) = time else {
        return Ok(None);
    };
    let time = time.trim().to_string();
    if time.is_empty() {
        return Ok(None);
    }
    let bytes = time.as_bytes();
    let shaped = bytes.len() == 5
        && bytes[2] == b':'
        && bytes[0].is_ascii_digit()
        && bytes[1].is_ascii_digit()
        && bytes[3].is_ascii_digit()
        && bytes[4].is_ascii_digit();
    let valid = shaped
        && time[0..2].parse::<u8>().map(|h| h < 24).unwrap_or(false)
        && time[3..5].parse::<u8>().map(|m| m < 60).unwrap_or(false);
    if !valid {
        return Err("时间格式必须是 HH:MM。".into());
    }
    Ok(Some(time))
}

/// Sort key for the UI: unfinished first, then the manual order, then creation
/// time as a stable tie-break for items that have never been reordered.
fn sorted(mut todos: Vec<Todo>) -> Vec<Todo> {
    todos.sort_by(|a, b| {
        a.done
            .cmp(&b.done)
            .then(a.order.cmp(&b.order))
            .then(a.created_at.cmp(&b.created_at))
    });
    todos
}

fn next_order(todos: &[Todo], quadrant: u8) -> i64 {
    todos
        .iter()
        .filter(|todo| todo.quadrant == quadrant)
        .map(|todo| todo.order)
        .max()
        .map_or(0, |max| max.saturating_add(1))
}

fn find_index(todos: &[Todo], id: &str) -> Result<usize, String> {
    todos
        .iter()
        .position(|todo| todo.id == id)
        .ok_or_else(|| "待办不存在。".to_string())
}

#[tauri::command]
pub fn todos_list(app: AppHandle) -> Result<Vec<Todo>, String> {
    Ok(sorted(load(&app)?))
}

#[tauri::command]
#[allow(clippy::too_many_arguments)] // a Tauri command's params are the wire API
pub fn create_todo(
    app: AppHandle,
    title: String,
    quadrant: u8,
    due_date: Option<String>,
    end_date: Option<String>,
    notes: Option<String>,
    start_time: Option<String>,
    end_time: Option<String>,
    recurrence: Option<Recurrence>,
) -> Result<Todo, String> {
    let title = clean_title(&title)?;
    let quadrant = check_quadrant(quadrant)?;
    let (due_date, end_date) = normalize_span(check_due_date(due_date)?, check_due_date(end_date)?);
    let notes = notes.unwrap_or_default().chars().take(MAX_NOTES).collect();
    let start_time = check_time(start_time)?;
    let end_time = check_time(end_time)?;
    let recurrence = if due_date.is_some() {
        recurrence.unwrap_or_default()
    } else {
        Recurrence::None
    };
    let recurrence_anchor_date = if recurrence == Recurrence::None {
        None
    } else {
        due_date.clone()
    };
    let mut todos = load(&app)?;
    let timestamp = now();
    let todo = Todo {
        id: format!("todo-{}", uuid::Uuid::new_v4()),
        title,
        notes,
        quadrant,
        due_date,
        end_date,
        start_time,
        end_time,
        recurrence,
        recurrence_anchor_date,
        done: false,
        completed_at: None,
        created_at: timestamp,
        updated_at: timestamp,
        order: next_order(&todos, quadrant),
    };
    todos.push(todo.clone());
    save(&app, &todos)?;
    Ok(todo)
}

#[tauri::command]
pub fn update_todo(
    app: AppHandle,
    id: String,
    patch: TodoPatch,
    today: Option<String>,
) -> Result<TodoUpdateResult, String> {
    let mut todos = load(&app)?;
    let index = find_index(&todos, &id)?;
    let was_done = todos[index].done;
    let previous_due_date = todos[index].due_date.clone();
    let due_date_was_patched = patch.due_date.is_some();

    if let Some(title) = patch.title {
        todos[index].title = clean_title(&title)?;
    }
    if let Some(notes) = patch.notes {
        todos[index].notes = notes.chars().take(MAX_NOTES).collect();
    }
    if let Some(quadrant) = patch.quadrant {
        let quadrant = check_quadrant(quadrant)?;
        if quadrant != todos[index].quadrant {
            // Land at the end of the target quadrant so the move is predictable.
            todos[index].order = next_order(&todos, quadrant);
            todos[index].quadrant = quadrant;
        }
    }
    if let Some(due_date) = patch.due_date {
        todos[index].due_date = check_due_date(due_date)?;
    }
    if let Some(end_date) = patch.end_date {
        todos[index].end_date = check_due_date(end_date)?;
    }
    // Run after both, because either one alone can leave the span inconsistent —
    // moving the start past the old end, or clearing the start while an end
    // remains.
    let (due_date, end_date) =
        normalize_span(todos[index].due_date.clone(), todos[index].end_date.clone());
    todos[index].due_date = due_date;
    todos[index].end_date = end_date;
    if let Some(start_time) = patch.start_time {
        todos[index].start_time = check_time(start_time)?;
    }
    if let Some(end_time) = patch.end_time {
        todos[index].end_time = check_time(end_time)?;
    }
    if let Some(recurrence) = patch.recurrence {
        todos[index].recurrence = recurrence;
        todos[index].recurrence_anchor_date = if recurrence == Recurrence::None {
            None
        } else {
            todos[index].due_date.clone()
        };
    } else if due_date_was_patched
        && todos[index].due_date != previous_due_date
        && todos[index].recurrence != Recurrence::None
    {
        // Moving a repeating item intentionally starts a newly anchored series.
        todos[index].recurrence_anchor_date = todos[index].due_date.clone();
    }
    if todos[index].due_date.is_none() {
        // Repetition without a calendar date is undefined. Clearing the date is
        // therefore also the intuitive way to clear the repeat rule.
        todos[index].recurrence = Recurrence::None;
        todos[index].recurrence_anchor_date = None;
    }
    if let Some(done) = patch.done {
        todos[index].done = done;
        todos[index].completed_at = if done { Some(now()) } else { None };
    }
    let timestamp = now();
    todos[index].updated_at = timestamp;

    let mut next_todo = None;
    if !was_done
        && todos[index].done
        && todos[index].due_date.is_some()
        && todos[index].recurrence != Recurrence::None
    {
        let completed = todos[index].clone();
        let due_date = completed.due_date.clone().unwrap_or_default();
        let anchor = completed
            .recurrence_anchor_date
            .clone()
            .unwrap_or_else(|| due_date.clone());
        let checked_today = check_due_date(today)?.unwrap_or_else(|| due_date.clone());
        let next_due_date = next_recurrence_date(
            &due_date,
            &anchor,
            completed.recurrence,
            Some(&checked_today),
        )?;
        let span_days = completed
            .end_date
            .as_deref()
            .map(|end| {
                Ok::<i64, String>(
                    (parse_calendar_date(end)? - parse_calendar_date(&due_date)?).num_days(),
                )
            })
            .transpose()?
            .unwrap_or(0);
        let next_end_date = if span_days > 0 {
            Some(
                (parse_calendar_date(&next_due_date)? + Duration::days(span_days))
                    .format("%Y-%m-%d")
                    .to_string(),
            )
        } else {
            None
        };

        // The completed occurrence becomes ordinary history. Only the next open
        // occurrence owns the rule, so unchecking an old item cannot fork a
        // duplicate recurring series.
        todos[index].recurrence = Recurrence::None;
        todos[index].recurrence_anchor_date = None;
        let mut next = completed;
        next.id = format!("todo-{}", uuid::Uuid::new_v4());
        next.due_date = Some(next_due_date);
        next.end_date = next_end_date;
        next.recurrence_anchor_date = Some(anchor);
        next.done = false;
        next.completed_at = None;
        next.created_at = timestamp;
        next.updated_at = timestamp;
        next.order = next_order(&todos, next.quadrant);
        todos.push(next.clone());
        next_todo = Some(next);
    }

    let updated = todos[index].clone();
    save(&app, &todos)?;
    Ok(TodoUpdateResult {
        todo: updated,
        next_todo,
    })
}

#[tauri::command]
pub fn delete_todo(app: AppHandle, id: String) -> Result<(), String> {
    let mut todos = load(&app)?;
    let index = find_index(&todos, &id)?;
    todos.remove(index);
    save(&app, &todos)
}

/// Rewrite the manual order of one quadrant from the id list the UI dragged into
/// shape. Ids that are missing or belong elsewhere are ignored; todos in the
/// quadrant that the list omits keep their relative order after the listed ones.
#[tauri::command]
pub fn reorder_todos(app: AppHandle, quadrant: u8, ids: Vec<String>) -> Result<Vec<Todo>, String> {
    let quadrant = check_quadrant(quadrant)?;
    let mut todos = load(&app)?;
    let mut next: i64 = 0;
    for id in &ids {
        if let Some(todo) = todos
            .iter_mut()
            .find(|todo| todo.id == *id && todo.quadrant == quadrant)
        {
            todo.order = next;
            next += 1;
        }
    }
    for todo in todos.iter_mut() {
        if todo.quadrant == quadrant && !ids.contains(&todo.id) {
            todo.order = next;
            next += 1;
        }
    }
    save(&app, &todos)?;
    Ok(sorted(todos))
}

/// Delete every finished todo. Returns how many were removed.
#[tauri::command]
pub fn clear_done_todos(app: AppHandle) -> Result<usize, String> {
    let todos = load(&app)?;
    let before = todos.len();
    let kept: Vec<Todo> = todos.into_iter().filter(|todo| !todo.done).collect();
    let removed = before - kept.len();
    if removed > 0 {
        save(&app, &kept)?;
    }
    Ok(removed)
}

/// Absolute path of the todo data file, for "reveal in Finder / Explorer".
#[tauri::command]
pub fn todo_reveal_path(app: AppHandle) -> Result<String, String> {
    let path = todo_file(&app)?;
    if !path.exists() {
        save(&app, &[])?;
    }
    Ok(path.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn todo(id: &str, quadrant: u8, order: i64, done: bool) -> Todo {
        Todo {
            id: id.to_string(),
            title: id.to_string(),
            notes: String::new(),
            quadrant,
            due_date: None,
            end_date: None,
            start_time: None,
            end_time: None,
            recurrence: Recurrence::None,
            recurrence_anchor_date: None,
            done,
            completed_at: None,
            created_at: 1,
            updated_at: 1,
            order,
        }
    }

    #[test]
    fn normalize_span_orders_and_collapses() {
        let day = |s: &str| Some(s.to_string());
        // A reversed pair is the user picking the two dates in the order that
        // made sense to them, not an error.
        assert_eq!(
            normalize_span(day("2026-09-05"), day("2026-09-03")),
            (day("2026-09-03"), day("2026-09-05"))
        );
        // One day is stored as a bare start, so "single day" has one shape.
        assert_eq!(
            normalize_span(day("2026-09-03"), day("2026-09-03")),
            (day("2026-09-03"), None)
        );
        // An end with no start has nothing to span from.
        assert_eq!(normalize_span(None, day("2026-09-03")), (None, None));
        assert_eq!(
            normalize_span(day("2026-09-03"), day("2026-09-05")),
            (day("2026-09-03"), day("2026-09-05"))
        );
    }

    #[test]
    fn sorts_unfinished_first_then_by_manual_order() {
        let sorted = sorted(vec![
            todo("c", 1, 0, true),
            todo("b", 1, 2, false),
            todo("a", 1, 1, false),
        ]);
        let ids: Vec<&str> = sorted.iter().map(|item| item.id.as_str()).collect();
        assert_eq!(ids, ["a", "b", "c"]);
    }

    #[test]
    fn next_order_is_per_quadrant() {
        let todos = vec![todo("a", 1, 7, false), todo("b", 2, 3, false)];
        assert_eq!(next_order(&todos, 1), 8);
        assert_eq!(next_order(&todos, 2), 4);
        assert_eq!(next_order(&todos, 3), 0);
    }

    #[test]
    fn validates_due_dates_and_quadrants() {
        assert_eq!(
            check_due_date(Some("2026-08-28".into())).unwrap(),
            Some("2026-08-28".to_string())
        );
        assert_eq!(check_due_date(Some("  ".into())).unwrap(), None);
        assert!(check_due_date(Some("28/08/2026".into())).is_err());
        assert!(check_quadrant(0).is_err());
        assert!(check_quadrant(5).is_err());
        assert_eq!(check_quadrant(4).unwrap(), 4);
    }

    #[test]
    fn validates_times() {
        assert_eq!(
            check_time(Some("09:30".into())).unwrap(),
            Some("09:30".into())
        );
        assert_eq!(
            check_time(Some("23:59".into())).unwrap(),
            Some("23:59".into())
        );
        assert_eq!(check_time(Some("  ".into())).unwrap(), None);
        assert_eq!(check_time(None).unwrap(), None);
        assert!(check_time(Some("24:00".into())).is_err());
        assert!(check_time(Some("9:30".into())).is_err());
        assert!(check_time(Some("09:60".into())).is_err());
    }

    #[test]
    fn recurrence_keeps_month_and_year_anchors() {
        assert_eq!(
            advance_recurrence_date("2026-01-31", "2026-01-31", Recurrence::Monthly).unwrap(),
            "2026-02-28"
        );
        assert_eq!(
            advance_recurrence_date("2026-02-28", "2026-01-31", Recurrence::Monthly).unwrap(),
            "2026-03-31"
        );
        assert_eq!(
            advance_recurrence_date("2027-02-28", "2024-02-29", Recurrence::Yearly).unwrap(),
            "2028-02-29"
        );
    }

    #[test]
    fn recurrence_skips_missed_occurrences() {
        assert_eq!(
            next_recurrence_date(
                "2026-09-01",
                "2026-09-01",
                Recurrence::Daily,
                Some("2026-09-14"),
            )
            .unwrap(),
            "2026-09-15"
        );
        assert_eq!(
            next_recurrence_date(
                "2024-05-10",
                "2024-05-10",
                Recurrence::Yearly,
                Some("2026-09-14"),
            )
            .unwrap(),
            "2027-05-10"
        );
    }

    #[test]
    fn rejects_blank_titles_and_caps_long_ones() {
        assert!(clean_title("   ").is_err());
        assert_eq!(clean_title("  写周报  ").unwrap(), "写周报");
        assert_eq!(clean_title(&"字".repeat(300)).unwrap().chars().count(), 200);
    }

    #[test]
    fn patch_distinguishes_absent_from_null_due_date() {
        let untouched: TodoPatch = serde_json::from_str(r#"{"done":true}"#).unwrap();
        assert!(untouched.due_date.is_none());
        let cleared: TodoPatch = serde_json::from_str(r#"{"dueDate":null}"#).unwrap();
        assert_eq!(cleared.due_date, Some(None));
        let set: TodoPatch = serde_json::from_str(r#"{"dueDate":"2026-08-28"}"#).unwrap();
        assert_eq!(set.due_date, Some(Some("2026-08-28".to_string())));

        let repeating: TodoPatch = serde_json::from_str(r#"{"recurrence":"yearly"}"#).unwrap();
        assert_eq!(repeating.recurrence, Some(Recurrence::Yearly));
    }
}
