//! Quick-capture export targets (Pro): Markdown file, Apple Notes, Reminders.
use std::process::Command;

use notchboard_core::markdown;
use notchboard_core::types::Kind;
use tauri::{AppHandle, Manager};

use crate::state::AppState;

pub fn spawn(app: AppHandle, kind: Kind, text: String, tags: Vec<String>) {
    tauri::async_runtime::spawn(async move {
        let target = app.state::<AppState>().settings().capture.export;
        if let Err(e) = run(&app, &target, kind, &text, &tags).await {
            log::warn!("export to {target} failed: {e}");
            let label = match target.as_str() {
                "notes" => "Couldn't save to Notes",
                "reminders" => "Couldn't save to Reminders",
                "markdown" => "Couldn't write Markdown file",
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
