//! Quick-capture export targets (Pro): Markdown file, Apple Notes, Reminders, Notion.
use std::process::Command;
use std::time::Duration;

use notchboard_core::markdown;
use notchboard_core::types::Kind;
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

use crate::platform;
use crate::state::AppState;

pub const NOTION_ACCOUNT: &str = "notion-token";
const NOTION_VERSION: &str = "2022-06-28";

pub fn spawn(app: AppHandle, kind: Kind, text: String, tags: Vec<String>) {
    tauri::async_runtime::spawn(async move {
        let target = app.state::<AppState>().settings().capture.export;
        if let Err(e) = run(&app, &target, kind, &text, &tags).await {
            log::warn!("export to {target} failed: {e}");
            let label = match target.as_str() {
                "notes" => "Couldn't save to Notes",
                "reminders" => "Couldn't save to Reminders",
                "markdown" => "Couldn't write Markdown file",
                "notion" => "Couldn't save to Notion",
                _ => "Export failed",
            };
            crate::ingest::warn(&app, label, Some(e));
        }
    });
}

pub async fn run(app: &AppHandle, target: &str, kind: Kind, text: &str, tags: &[String]) -> Result<(), String> {
    let s = app.state::<AppState>().settings();
    match target {
        "none" | "" => Ok(()),
        "markdown" => {
            let path = markdown::expand_home(&s.capture.markdown_path);
            let entry = markdown::line(kind, text, tags, &markdown::stamp_now());
            markdown::append(&path, &entry).map_err(|e| e.to_string())
        }
        "notes" => {
            let body = html_escape(text).replace('\n', "<br>");
            let script = format!(
                r#"tell application "Notes"
    if not (exists folder "Notchboard") then make new folder with properties {{name:"Notchboard"}}
    make new note at folder "Notchboard" with properties {{body:"{}"}}
end tell"#,
                as_escape(&body)
            );
            osascript(script).await
        }
        "reminders" => {
            let mut lines = text.lines();
            let name = lines.next().unwrap_or_default();
            let rest: Vec<&str> = lines.collect();
            let list = if s.capture.reminders_list.trim().is_empty() {
                "default list".to_string()
            } else {
                format!("list \"{}\"", as_escape(s.capture.reminders_list.trim()))
            };
            let script = format!(
                r#"tell application "Reminders"
    make new reminder at end of {list} with properties {{name:"{}", body:"{}"}}
end tell"#,
                as_escape(name),
                as_escape(&rest.join("\n"))
            );
            osascript(script).await
        }
        "notion" => notion(&s.capture.notion_database_id, kind, text, tags).await,
        other => Err(format!("unknown export target {other}")),
    }
}

fn as_escape(s: &str) -> String {
    s.replace('\\', "\\\\").replace('"', "\\\"")
}

fn html_escape(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
}

async fn osascript(script: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let out = Command::new("osascript").arg("-e").arg(&script).output().map_err(|e| e.to_string())?;
        if out.status.success() {
            Ok(())
        } else {
            Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

async fn notion(database_id: &str, kind: Kind, text: &str, tags: &[String]) -> Result<(), String> {
    let token = platform::secret_get(NOTION_ACCOUNT)
        .and_then(|b| String::from_utf8(b).ok())
        .ok_or("Add your Notion integration token in Settings → Capture.")?;
    let db = database_id.trim().replace('-', "");
    if db.is_empty() {
        return Err("Add the Notion database ID in Settings → Capture.".into());
    }
    let client = reqwest::Client::builder().timeout(Duration::from_secs(15)).build().map_err(|e| e.to_string())?;
    let get = |url: String| {
        client.get(url).bearer_auth(&token).header("Notion-Version", NOTION_VERSION)
    };
    let schema: Value = get(format!("https://api.notion.com/v1/databases/{db}"))
        .send()
        .await
        .map_err(|e| e.to_string())?
        .json()
        .await
        .map_err(|e| e.to_string())?;
    if let Some(msg) = schema.get("message").and_then(Value::as_str) {
        return Err(msg.to_string());
    }
    let props = schema.get("properties").and_then(Value::as_object).ok_or("Notion database has no properties")?;
    let title_prop = props
        .iter()
        .find(|(_, v)| v.get("type").and_then(Value::as_str) == Some("title"))
        .map(|(k, _)| k.clone())
        .ok_or("Notion database has no title property")?;

    let mut lines = text.lines();
    let title = lines.next().unwrap_or_default();
    let mut properties = json!({ title_prop: { "title": [{ "text": { "content": title } }] } });
    for (name, v) in props {
        let t = v.get("type").and_then(Value::as_str);
        if t == Some("multi_select") && name.eq_ignore_ascii_case("tags") && !tags.is_empty() {
            properties[name] = json!({ "multi_select": tags.iter().map(|t| json!({ "name": t })).collect::<Vec<_>>() });
        }
        if t == Some("select") && name.eq_ignore_ascii_case("type") {
            properties[name] = json!({ "select": { "name": if kind == Kind::Task { "Task" } else { "Note" } } });
        }
    }
    let rest: Vec<&str> = lines.collect();
    let children: Vec<Value> = if rest.is_empty() {
        vec![]
    } else {
        vec![json!({ "object": "block", "type": "paragraph",
            "paragraph": { "rich_text": [{ "type": "text", "text": { "content": rest.join("\n") } }] } })]
    };
    let resp: Value = client
        .post("https://api.notion.com/v1/pages")
        .bearer_auth(&token)
        .header("Notion-Version", NOTION_VERSION)
        .json(&json!({ "parent": { "database_id": db }, "properties": properties, "children": children }))
        .send()
        .await
        .map_err(|e| e.to_string())?
        .json()
        .await
        .map_err(|e| e.to_string())?;
    match resp.get("object").and_then(Value::as_str) {
        Some("page") => Ok(()),
        _ => Err(resp.get("message").and_then(Value::as_str).unwrap_or("Notion rejected the page").to_string()),
    }
}
