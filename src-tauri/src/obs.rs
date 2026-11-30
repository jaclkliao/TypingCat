use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::thread;

use crate::gif_cats::all_cats;
use crate::store::get_settings;
use crate::types::InputEvent;

static RUNNING: AtomicBool = AtomicBool::new(false);
static PRIVATE_MODE: AtomicBool = AtomicBool::new(true);
static CLIENTS: OnceLock<Mutex<Vec<TcpStream>>> = OnceLock::new();
static DIST_DIR: OnceLock<Mutex<PathBuf>> = OnceLock::new();

fn clients() -> &'static Mutex<Vec<TcpStream>> {
    CLIENTS.get_or_init(|| Mutex::new(Vec::new()))
}

pub fn set_dist_dir(path: PathBuf) {
    let cell = DIST_DIR.get_or_init(|| Mutex::new(path.clone()));
    *cell.lock().unwrap() = path;
}

fn emit_sse(event_type: &str, data_json: &str) {
    let payload = format!("event: {event_type}\ndata: {data_json}\n\n");
    let mut guard = clients().lock().unwrap();
    guard.retain_mut(|stream| {
        stream
            .write_all(payload.as_bytes())
            .and_then(|_| stream.flush())
            .is_ok()
    });
}

pub fn obs_input(event: &InputEvent) {
    if !RUNNING.load(Ordering::Acquire) || PRIVATE_MODE.load(Ordering::Acquire) {
        return;
    }
    if let Ok(json) = serde_json::to_string(event) {
        emit_sse("input", &json);
    }
}

pub fn obs_privacy(active: bool) {
    PRIVATE_MODE.store(active, Ordering::Release);
    if !RUNNING.load(Ordering::Acquire) {
        return;
    }
    let json = format!("{{\"on\":{active}}}");
    emit_sse("privacy", &json);
}

pub fn obs_state() {
    if !RUNNING.load(Ordering::Acquire) {
        return;
    }
    if let Ok(s) = serde_json::to_string(&get_settings()) {
        emit_sse("settings", &s);
    }
    if let Ok(c) = serde_json::to_string(&all_cats()) {
        emit_sse("cats", &c);
    }
}

fn content_type(path: &Path) -> &'static str {
    match path.extension().and_then(|e| e.to_str()).unwrap_or("") {
        "html" => "text/html; charset=utf-8",
        "js" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "webp" => "image/webp",
        "png" => "image/png",
        "svg" => "image/svg+xml",
        _ => "application/octet-stream",
    }
}

fn write_http(stream: &mut TcpStream, status: &str, headers: &[(&str, &str)], body: &[u8]) {
    let mut head = format!("HTTP/1.1 {status}\r\nContent-Length: {}\r\n", body.len());
    for (k, v) in headers {
        head.push_str(&format!("{k}: {v}\r\n"));
    }
    head.push_str("\r\n");
    let _ = stream.write_all(head.as_bytes());
    let _ = stream.write_all(body);
    let _ = stream.flush();
}

fn handle_client(mut stream: TcpStream) {
    let Ok(cloned) = stream.try_clone() else {
        return;
    };
    let mut reader = BufReader::new(cloned);
    let mut req_line = String::new();
    if reader.read_line(&mut req_line).is_err() {
        return;
    }
    let mut parts = req_line.split_whitespace();
    let _method = parts.next().unwrap_or("");
    let raw_url = parts.next().unwrap_or("/");

    let mut host = String::new();
    loop {
        let mut line = String::new();
        if reader.read_line(&mut line).is_err() || line.trim().is_empty() {
            break;
        }
        if let Some((k, v)) = line.split_once(':') {
            if k.trim().eq_ignore_ascii_case("host") {
                host = v.trim().to_string();
            }
        }
    }

    if host != "127.0.0.1:27421" && host != "localhost:27421" {
        write_http(&mut stream, "403 Forbidden", &[], b"");
        return;
    }

    let path_only = raw_url.split('?').next().unwrap_or("");
    if path_only == "/events" {
        let header = "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-store\r\nConnection: keep-alive\r\n\r\n";
        if stream.write_all(header.as_bytes()).is_err() {
            return;
        }
        let s_json = serde_json::to_string(&get_settings()).unwrap_or_default();
        let c_json = serde_json::to_string(&all_cats()).unwrap_or_default();
        let p_on = PRIVATE_MODE.load(Ordering::Acquire);
        let init = format!(
            "event: settings\ndata: {s_json}\n\nevent: cats\ndata: {c_json}\n\nevent: privacy\ndata: {{\"on\":{p_on}}}\n\n"
        );
        if stream.write_all(init.as_bytes()).is_err() || stream.flush().is_err() {
            return;
        }
        clients().lock().unwrap().push(stream);
        return;
    }

    let req_path = if path_only == "/obs" {
        "/obs.html"
    } else {
        path_only
    };
    if !req_path.starts_with("/assets/") && req_path != "/obs.html" {
        write_http(&mut stream, "404 Not Found", &[], b"");
        return;
    }

    let rel = Path::new(req_path.trim_start_matches('/'));
    if rel.components().any(|c| {
        matches!(
            c,
            Component::ParentDir | Component::RootDir | Component::Prefix(_)
        )
    }) {
        write_http(&mut stream, "403 Forbidden", &[], b"");
        return;
    }

    let root = DIST_DIR
        .get()
        .map(|m| m.lock().unwrap().clone())
        .unwrap_or_else(|| PathBuf::from("dist"));
    let file_path = root.join(rel);
    match fs::read(&file_path) {
        Ok(bytes) => {
            write_http(
                &mut stream,
                "200 OK",
                &[
                    ("Content-Type", content_type(&file_path)),
                    ("Cache-Control", "no-store"),
                    ("Access-Control-Allow-Origin", "http://127.0.0.1:27421"),
                ],
                &bytes,
            );
        }
        Err(_) => {
            write_http(&mut stream, "404 Not Found", &[], b"");
        }
    }
}

pub fn start_obs() {
    if RUNNING.swap(true, Ordering::AcqRel) {
        return;
    }
    thread::spawn(|| {
        let Ok(listener) = TcpListener::bind("127.0.0.1:27421") else {
            RUNNING.store(false, Ordering::Release);
            return;
        };
        let _ = listener.set_nonblocking(true);
        while RUNNING.load(Ordering::Acquire) {
            match listener.accept() {
                Ok((stream, _)) => {
                    thread::spawn(move || handle_client(stream));
                }
                Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    thread::sleep(std::time::Duration::from_millis(50));
                }
                Err(_) => break,
            }
        }
    });
}

pub fn stop_obs() {
    RUNNING.store(false, Ordering::Release);
    clients().lock().unwrap().clear();
}
