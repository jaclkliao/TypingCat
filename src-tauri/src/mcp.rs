use std::io::{self, BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread;

use serde_json::{json, Map, Value};

use crate::gif_cats::{all_cats, get_cat};
use crate::store::{get_settings, update_settings_patch};

static RUNNING: AtomicBool = AtomicBool::new(false);
type RefreshCb = Arc<dyn Fn() + Send + Sync>;
static ON_SETTINGS_CHANGE: OnceLock<Mutex<Option<RefreshCb>>> = OnceLock::new();

pub fn set_on_settings_change(cb: RefreshCb) {
    let cell = ON_SETTINGS_CHANGE.get_or_init(|| Mutex::new(None));
    *cell.lock().unwrap() = Some(cb);
}

fn notify_change() {
    if let Some(cell) = ON_SETTINGS_CHANGE.get() {
        if let Some(cb) = cell.lock().unwrap().as_ref() {
            cb();
        }
    }
}

fn tool_result(val: Value) -> Value {
    json!({
        "content": [{
            "type": "text",
            "text": serde_json::to_string(&val).unwrap_or_default()
        }]
    })
}

fn handle_jsonrpc(req: &Value) -> Option<Value> {
    let id = req.get("id").cloned();
    let method = req.get("method").and_then(Value::as_str).unwrap_or("");
    let params = req.get("params").cloned().unwrap_or(Value::Null);

    let result = match method {
        "initialize" => Ok(json!({
            "protocolVersion": "2024-11-05",
            "capabilities": { "tools": {} },
            "serverInfo": { "name": "typing-cat", "version": "0.1.0" }
        })),
        "notifications/initialized" => return None,
        "ping" => Ok(json!({})),
        "tools/list" => Ok(json!({
            "tools": [
                {
                    "name": "list_cats",
                    "description": "List available cats and active cat",
                    "inputSchema": { "type": "object", "properties": {} }
                },
                {
                    "name": "switch_cat",
                    "description": "Switch active cat",
                    "inputSchema": {
                        "type": "object",
                        "properties": { "id": { "type": "string" } },
                        "required": ["id"]
                    }
                },
                {
                    "name": "get_settings",
                    "description": "Read app settings",
                    "inputSchema": { "type": "object", "properties": {} }
                },
                {
                    "name": "update_settings",
                    "description": "Change desktop pet settings",
                    "inputSchema": {
                        "type": "object",
                        "properties": {
                            "scale": { "type": "number", "minimum": 0.2, "maximum": 1.5 },
                            "showKeyBubbles": { "type": "boolean" },
                            "soundEnabled": { "type": "boolean" },
                            "meowEnabled": { "type": "boolean" },
                            "alwaysOnTop": { "type": "boolean" },
                            "clickThroughLocked": { "type": "boolean" },
                            "autostart": { "type": "boolean" },
                            "keyboardLayout": { "type": "string", "enum": ["65", "108"] },
                            "keyboardOrientation": { "type": "string", "enum": ["cat", "viewer"] }
                        }
                    }
                }
            ]
        })),
        "tools/call" => {
            let name = params.get("name").and_then(Value::as_str).unwrap_or("");
            let args = params
                .get("arguments")
                .and_then(Value::as_object)
                .cloned()
                .unwrap_or_default();
            match name {
                "list_cats" => Ok(tool_result(json!({
                    "cats": all_cats(),
                    "activeId": get_settings().cat_breed
                }))),
                "switch_cat" => {
                    let cat_id = args.get("id").and_then(Value::as_str).unwrap_or("");
                    if get_cat(cat_id).is_none() {
                        Err("Cat not found")
                    } else {
                        let mut patch = Map::new();
                        patch.insert("catBreed".to_string(), Value::String(cat_id.to_string()));
                        update_settings_patch(&patch);
                        notify_change();
                        Ok(tool_result(json!({ "ok": true })))
                    }
                }
                "get_settings" => Ok(tool_result(
                    serde_json::to_value(get_settings()).unwrap_or(Value::Null),
                )),
                "update_settings" => {
                    let allowed = [
                        "scale",
                        "showKeyBubbles",
                        "soundEnabled",
                        "meowEnabled",
                        "alwaysOnTop",
                        "clickThroughLocked",
                        "autostart",
                        "keyboardLayout",
                        "keyboardOrientation",
                    ];
                    let mut patch = Map::new();
                    for k in allowed {
                        if let Some(v) = args.get(k) {
                            patch.insert(k.to_string(), v.clone());
                        }
                    }
                    let updated = update_settings_patch(&patch);
                    notify_change();
                    Ok(tool_result(
                        serde_json::to_value(updated).unwrap_or(Value::Null),
                    ))
                }
                _ => Err("Unknown tool"),
            }
        }
        _ => Err("Method not found"),
    };

    let id = id?;
    Some(match result {
        Ok(res) => json!({ "jsonrpc": "2.0", "id": id, "result": res }),
        Err(msg) => json!({
            "jsonrpc": "2.0",
            "id": id,
            "error": { "code": -32602, "message": msg }
        }),
    })
}

pub fn run_mcp_stdio() {
    let stdin = io::stdin();
    let mut stdout = io::stdout();
    for line in stdin.lock().lines().map_while(Result::ok) {
        let trimmed = line.trim().trim_start_matches('\u{feff}');
        if trimmed.is_empty() {
            continue;
        }
        if let Ok(val) = serde_json::from_str::<Value>(trimmed) {
            if let Some(resp) = handle_jsonrpc(&val) {
                if let Ok(out) = serde_json::to_string(&resp) {
                    let _ = writeln!(stdout, "{out}");
                    let _ = stdout.flush();
                }
            }
        }
    }
}

fn is_local_origin(origin: &str) -> bool {
    if let Some(rest) = origin
        .strip_prefix("http://")
        .or_else(|| origin.strip_prefix("https://"))
    {
        let host = rest.split('/').next().unwrap_or("");
        let name = host.split(':').next().unwrap_or("");
        return name == "127.0.0.1" || name == "localhost";
    }
    false
}

fn write_http(stream: &mut TcpStream, status: &str, content_type: Option<&str>, body: &[u8]) {
    let mut head = format!(
        "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n",
        body.len()
    );
    if let Some(ct) = content_type {
        head.push_str(&format!("Content-Type: {ct}\r\n"));
    }
    head.push_str("\r\n");
    let _ = stream.write_all(head.as_bytes());
    let _ = stream.write_all(body);
    let _ = stream.flush();
}

fn handle_http_client(mut stream: TcpStream) {
    let mut reader = BufReader::new(match stream.try_clone() {
        Ok(c) => c,
        Err(_) => return,
    });
    let mut req_line = String::new();
    if reader.read_line(&mut req_line).is_err() {
        return;
    }
    let url = req_line.split_whitespace().nth(1).unwrap_or("");
    let mut host = String::new();
    let mut origin: Option<String> = None;
    let mut content_len = 0usize;

    loop {
        let mut line = String::new();
        if reader.read_line(&mut line).is_err() || line.trim().is_empty() {
            break;
        }
        if let Some((k, v)) = line.split_once(':') {
            let key = k.trim();
            let val = v.trim();
            if key.eq_ignore_ascii_case("host") {
                host = val.to_string();
            } else if key.eq_ignore_ascii_case("origin") {
                origin = Some(val.to_string());
            } else if key.eq_ignore_ascii_case("content-length") {
                content_len = val.parse().unwrap_or(0);
            }
        }
    }

    if url != "/mcp" {
        write_http(&mut stream, "404 Not Found", None, b"");
        return;
    }
    if host != "127.0.0.1:27420" && host != "localhost:27420" {
        write_http(&mut stream, "403 Forbidden", None, b"");
        return;
    }
    if let Some(orig) = &origin {
        if !is_local_origin(orig) {
            write_http(&mut stream, "403 Forbidden", None, b"");
            return;
        }
    }

    let mut body = vec![0u8; content_len.min(1024 * 1024)];
    if content_len > 0 && reader.read_exact(&mut body).is_err() {
        write_http(&mut stream, "400 Bad Request", None, b"");
        return;
    }

    match serde_json::from_slice::<Value>(&body) {
        Ok(req) => {
            if let Some(resp) = handle_jsonrpc(&req) {
                let bytes = serde_json::to_vec(&resp).unwrap_or_default();
                write_http(&mut stream, "200 OK", Some("application/json"), &bytes);
            } else {
                write_http(&mut stream, "202 Accepted", None, b"");
            }
        }
        Err(_) => write_http(&mut stream, "400 Bad Request", None, b""),
    }
}

pub fn start_mcp_http() {
    if RUNNING.swap(true, Ordering::AcqRel) {
        return;
    }
    thread::spawn(|| {
        let Ok(listener) = TcpListener::bind("127.0.0.1:27420") else {
            RUNNING.store(false, Ordering::Release);
            return;
        };
        let _ = listener.set_nonblocking(true);
        while RUNNING.load(Ordering::Acquire) {
            match listener.accept() {
                Ok((stream, _)) => {
                    thread::spawn(move || handle_http_client(stream));
                }
                Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    thread::sleep(std::time::Duration::from_millis(50));
                }
                Err(_) => break,
            }
        }
    });
}

pub fn stop_mcp_http() {
    RUNNING.store(false, Ordering::Release);
}

#[cfg(test)]
mod mcp_tests {
    use super::*;

    #[test]
    fn jsonrpc_tools_and_cats_work() {
        let init =
            handle_jsonrpc(&json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize" })).unwrap();
        assert_eq!(init["result"]["serverInfo"]["name"], "typing-cat");

        let list =
            handle_jsonrpc(&json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" })).unwrap();
        let tools = list["result"]["tools"].as_array().unwrap();
        assert_eq!(tools.len(), 4);

        let cats = handle_jsonrpc(&json!({
            "jsonrpc": "2.0",
            "id": 3,
            "method": "tools/call",
            "params": { "name": "list_cats", "arguments": {} }
        }))
        .unwrap();
        let text = cats["result"]["content"][0]["text"].as_str().unwrap();
        let parsed: Value = serde_json::from_str(text).unwrap();
        assert_eq!(parsed["cats"].as_array().unwrap().len(), 11);
    }
}
