//! The phone mirror (owner 2026-12-07: "espelhamento 100% do Eucatur Play no app Android"): the screen's frames go
//! to the driver's phone and the phone's touches come back as the mouse on the page.
//!
//! The host never holds the driver's code: it talks only to the Ponte on the same PC (its local API,
//! `127.0.0.1:47402`), which passes everything on to the panel with its own code:
//!
//! - `GET /espelho/estado` → `{"ativo":true}` while someone is watching on the phone (asked every
//!   [`IDLE_ASK`] while nobody is: nothing else is done or sent then);
//! - `POST /espelho/quadro` (a JPEG) → the screen as it is now, at most every [`FRAME_EVERY`], and again every
//!   [`FRAME_AGAIN`] though nothing changed (the phone knows the screen is there);
//! - `GET /espelho/toques?espera=2500` → the phone's touches (0 to 1 of the page), waited for up to 2.5 s.
//!
//! The main loop hands over the frame's pixels as read (`capture::Capture::mirror`) and takes the touches
//! ([`Espelho::touches`]); the encoding and the network are this module's threads' alone.

use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, SyncSender, TrySendError, sync_channel};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

/// The Ponte's local API (its plugin's port + 2).
const PONTE: ([u8; 4], u16) = ([127, 0, 0, 1], 47402);
/// How often the Ponte is asked whether someone's watching, while nobody is.
const IDLE_ASK: Duration = Duration::from_millis(1500);
/// How often a frame may go to the phone (about 6 a second: the phone's picture is about half a second late anyway).
pub const FRAME_EVERY: Duration = Duration::from_millis(160);
/// A frame again though the screen didn't change, so the phone knows it's still there.
pub const FRAME_AGAIN: Duration = Duration::from_secs(3);
/// The widest frame sent (the page's own width when narrower).
const MAX_WIDTH: u32 = 960;
const JPEG_QUALITY: u8 = 62;

/// A touch from the phone: what, and where (0 to 1 of the page's width and height).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Touch {
    pub kind: TouchKind,
    pub x: f32,
    pub y: f32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TouchKind {
    /// A short touch: a click there.
    Tap,
    /// A drag: pressed, moved, let go.
    Down,
    Move,
    Up,
    /// A drag as scrolling: the wheel, this many of its counts (120 a notch; positive down the page).
    Wheel(i32),
}

/// The screen's pixels as read (BGRA, `stride` bytes a row), for the phone.
pub struct Frame {
    pub width: u32,
    pub height: u32,
    pub stride: usize,
    pub pixels: Vec<u8>,
}

pub struct Espelho {
    watching: Arc<AtomicBool>,
    /// A frame handed over and not yet taken by the frames thread.
    pending: Arc<AtomicBool>,
    frames: SyncSender<Frame>,
    touches: Arc<Mutex<Vec<Touch>>>,
}

impl Espelho {
    /// Starts asking the Ponte (its threads run till the host closes).
    pub fn start() -> Self {
        let watching = Arc::new(AtomicBool::new(false));
        let pending = Arc::new(AtomicBool::new(false));
        let touches = Arc::new(Mutex::new(Vec::new()));
        // One frame waits at most: the next is taken only when the last has gone out.
        let (frames, taken) = sync_channel::<Frame>(1);
        thread::Builder::new()
            .name("espelho".into())
            .spawn({
                let watching = watching.clone();
                let pending = pending.clone();
                move || frames_loop(&watching, &pending, &taken)
            })
            .ok();
        thread::Builder::new()
            .name("espelho-toques".into())
            .spawn({
                let watching = watching.clone();
                let touches = touches.clone();
                move || touches_loop(&watching, &touches)
            })
            .ok();
        Self { watching, pending, frames, touches }
    }

    /// Whether someone's watching on the phone (frames are wanted).
    pub fn watching(&self) -> bool {
        self.watching.load(Ordering::Relaxed)
    }

    /// Hands a frame over; `false` if the last is still going out (this one's dropped: the next will do).
    pub fn send(&self, frame: Frame) -> bool {
        // Marked before it's sent: the frames thread clears it as it takes it, which may be at once.
        self.pending.store(true, Ordering::Relaxed);
        let sent = !matches!(self.frames.try_send(frame), Err(TrySendError::Full(_) | TrySendError::Disconnected(_)));
        if !sent {
            self.pending.store(false, Ordering::Relaxed);
        }
        sent
    }

    /// Whether a frame would be taken now (someone's watching, and the last has been taken).
    pub fn ready(&self) -> bool {
        self.watching() && !self.pending.load(Ordering::Relaxed)
    }

    /// The phone's touches since the last call, in order.
    pub fn touches(&self) -> Vec<Touch> {
        std::mem::take(&mut *self.touches.lock().unwrap_or_else(|e| e.into_inner()))
    }
}

fn frames_loop(watching: &AtomicBool, pending: &AtomicBool, taken: &Receiver<Frame>) {
    loop {
        if !watching.load(Ordering::Relaxed) {
            // Frames handed over while nobody watched are let go.
            while taken.try_recv().is_ok() {}
            pending.store(false, Ordering::Relaxed);
            let ativo = request("GET", "/espelho/estado", &[], None).is_some_and(|(_, body)| ativo(&body));
            watching.store(ativo, Ordering::Relaxed);
            if !ativo {
                thread::sleep(IDLE_ASK);
            }
            continue;
        }
        let frame = taken.recv_timeout(Duration::from_secs(4));
        pending.store(false, Ordering::Relaxed);
        let Ok(frame) = frame else {
            // No frame for a while (the screen's pipeline down?): ask again.
            watching.store(false, Ordering::Relaxed);
            continue;
        };
        let Some((width, height, jpeg)) = encode(&frame) else { continue };
        let headers = [("Content-Type", "image/jpeg".to_owned()), ("X-Largura", width.to_string()), ("X-Altura", height.to_string())];
        let sent_at = Instant::now();
        let ativo = request("POST", "/espelho/quadro", &headers, Some(&jpeg)).is_some_and(|(status, body)| status == 200 && ativo(&body));
        watching.store(ativo, Ordering::Relaxed);
        // Not faster than FRAME_EVERY, however quick the Ponte.
        if let Some(rest) = FRAME_EVERY.checked_sub(sent_at.elapsed()) {
            thread::sleep(rest);
        }
    }
}

fn touches_loop(watching: &AtomicBool, touches: &Mutex<Vec<Touch>>) {
    loop {
        if !watching.load(Ordering::Relaxed) {
            thread::sleep(Duration::from_millis(500));
            continue;
        }
        match request("GET", "/espelho/toques?espera=2500", &[], None) {
            Some((200, body)) => {
                let new = parse_touches(&body);
                if !new.is_empty() {
                    touches.lock().unwrap_or_else(|e| e.into_inner()).extend(new);
                }
            }
            _ => thread::sleep(Duration::from_secs(1)),
        }
    }
}

fn ativo(body: &[u8]) -> bool {
    serde_json::from_slice::<serde_json::Value>(body).ok().and_then(|v| v.get("ativo")?.as_bool()).unwrap_or(false)
}

/// The touches in the Ponte's answer (`{"toques":[{"acao","x","y","d"}]}`); ones it can't read are left out.
pub fn parse_touches(body: &[u8]) -> Vec<Touch> {
    let Ok(value) = serde_json::from_slice::<serde_json::Value>(body) else { return Vec::new() };
    let Some(list) = value.get("toques").and_then(serde_json::Value::as_array) else { return Vec::new() };
    list.iter()
        .filter_map(|t| {
            let x = t.get("x")?.as_f64()? as f32;
            let y = t.get("y")?.as_f64()? as f32;
            if !(0.0..=1.0).contains(&x) || !(0.0..=1.0).contains(&y) {
                return None;
            }
            let kind = match t.get("acao")?.as_str()? {
                "toque" => TouchKind::Tap,
                "baixo" => TouchKind::Down,
                "mover" => TouchKind::Move,
                "cima" => TouchKind::Up,
                "roda" => TouchKind::Wheel(t.get("d").and_then(serde_json::Value::as_i64).unwrap_or(0).clamp(-1200, 1200) as i32),
                _ => return None,
            };
            Some(Touch { kind, x, y })
        })
        .collect()
}

/// The frame made smaller (to [`MAX_WIDTH`] at most) and encoded as a JPEG: its size, and the JPEG.
pub fn encode(frame: &Frame) -> Option<(u32, u32, Vec<u8>)> {
    let (w, h) = (frame.width, frame.height);
    if w == 0 || h == 0 || frame.stride < w as usize * 4 || frame.pixels.len() < frame.stride * (h as usize - 1) + w as usize * 4 {
        return None;
    }
    let scale = (MAX_WIDTH as f32 / w as f32).min(1.0);
    let (dw, dh) = (((w as f32 * scale).round() as u32).max(1), ((h as f32 * scale).round() as u32).max(1));
    let mut rgb = Vec::with_capacity(dw as usize * dh as usize * 3);
    for dy in 0..dh {
        // Each pixel out the average of the 2×2 at its place in the frame (1×1 at full size).
        let sy = ((dy as f32 + 0.5) / scale - 0.5).max(0.0) as u32;
        let sy2 = if scale < 1.0 { (sy + 1).min(h - 1) } else { sy };
        for dx in 0..dw {
            let sx = ((dx as f32 + 0.5) / scale - 0.5).max(0.0) as u32;
            let sx2 = if scale < 1.0 { (sx + 1).min(w - 1) } else { sx };
            let mut sum = [0u32; 3];
            for (px, py) in [(sx.min(w - 1), sy.min(h - 1)), (sx2, sy.min(h - 1)), (sx.min(w - 1), sy2), (sx2, sy2)] {
                let at = py as usize * frame.stride + px as usize * 4;
                // BGRA → RGB.
                sum[0] += u32::from(frame.pixels[at + 2]);
                sum[1] += u32::from(frame.pixels[at + 1]);
                sum[2] += u32::from(frame.pixels[at]);
            }
            rgb.extend(sum.map(|s| (s / 4) as u8));
        }
    }
    let mut jpeg = Vec::with_capacity(96 * 1024);
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpeg, JPEG_QUALITY)
        .encode(&rgb, dw, dh, image::ExtendedColorType::Rgb8)
        .ok()?;
    Some((dw, dh, jpeg))
}

/// A GET to the Ponte's local API (the companion's Eucatur pages ask it for their sign-in link): its status and body.
pub fn ponte_get(path: &str) -> Option<(u16, Vec<u8>)> {
    request("GET", path, &[], None)
}

/// One request to the Ponte (HTTP/1.1, the connection closed after): its status and body; `None` if the Ponte's not
/// there (not running, or older than 0.72: it answers 404, given as such).
fn request(method: &str, path: &str, headers: &[(&str, String)], body: Option<&[u8]>) -> Option<(u16, Vec<u8>)> {
    let address = SocketAddr::from(PONTE);
    let mut stream = TcpStream::connect_timeout(&address, Duration::from_millis(500)).ok()?;
    stream.set_read_timeout(Some(Duration::from_secs(8))).ok()?;
    stream.set_write_timeout(Some(Duration::from_secs(5))).ok()?;
    let mut head = format!("{method} {path} HTTP/1.1\r\nHost: 127.0.0.1\r\nUser-Agent: EucaturPlay\r\nConnection: close\r\n");
    for (name, value) in headers {
        head.push_str(&format!("{name}: {value}\r\n"));
    }
    let body = body.unwrap_or_default();
    if method == "POST" {
        head.push_str(&format!("Content-Length: {}\r\n", body.len()));
    }
    head.push_str("\r\n");
    stream.write_all(head.as_bytes()).ok()?;
    stream.write_all(body).ok()?;
    let mut answer = Vec::new();
    stream.take(256 * 1024).read_to_end(&mut answer).ok()?;
    parse_response(&answer)
}

/// The status and body of an HTTP/1.1 answer read to its end (the body chunked or not).
pub fn parse_response(answer: &[u8]) -> Option<(u16, Vec<u8>)> {
    let split = answer.windows(4).position(|w| w == b"\r\n\r\n")?;
    let head = std::str::from_utf8(&answer[..split]).ok()?;
    let status = head.split_whitespace().nth(1)?.parse::<u16>().ok()?;
    let mut body = answer[split + 4..].to_vec();
    if head.lines().any(|l| l.to_ascii_lowercase().starts_with("transfer-encoding:") && l.to_ascii_lowercase().contains("chunked")) {
        body = unchunk(&body)?;
    }
    Some((status, body))
}

fn unchunk(mut rest: &[u8]) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    loop {
        let line = rest.windows(2).position(|w| w == b"\r\n")?;
        let size = usize::from_str_radix(std::str::from_utf8(&rest[..line]).ok()?.split(';').next()?.trim(), 16).ok()?;
        rest = &rest[line + 2..];
        if size == 0 {
            return Some(out);
        }
        out.extend_from_slice(rest.get(..size)?);
        rest = rest.get(size + 2..)?;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn touches_are_read_and_the_odd_ones_left_out() {
        let body = br#"{"ok":true,"toques":[{"acao":"toque","x":0.5,"y":0.25,"d":0},{"acao":"roda","x":0.1,"y":0.2,"d":99999},{"acao":"pular","x":0.1,"y":0.1},{"acao":"baixo","x":1.5,"y":0}]}"#;
        assert_eq!(
            parse_touches(body),
            vec![
                Touch { kind: TouchKind::Tap, x: 0.5, y: 0.25 },
                Touch { kind: TouchKind::Wheel(1200), x: 0.1, y: 0.2 }
            ]
        );
        assert!(parse_touches(b"nada").is_empty());
    }

    #[test]
    fn answers_chunked_or_not() {
        let plain = b"HTTP/1.1 200 OK\r\nContent-Length: 13\r\n\r\n{\"ativo\":true}";
        let (status, body) = parse_response(plain).unwrap();
        assert!(status == 200 && ativo(&body));
        let chunked = b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n5\r\n{\"ati\r\n9\r\nvo\":true}\r\n0\r\n\r\n";
        let (status, body) = parse_response(chunked).unwrap();
        assert!(status == 200 && ativo(&body), "{:?}", String::from_utf8_lossy(&body));
        assert_eq!(parse_response(b"HTTP/1.1 404 Not Found\r\n\r\n").unwrap().0, 404);
    }

    #[test]
    fn a_frame_is_made_smaller_and_encoded() {
        let (w, h) = (1280u32, 720u32);
        let stride = w as usize * 4 + 64;
        let mut pixels = vec![0u8; stride * h as usize];
        for row in pixels.chunks_mut(stride) {
            for px in row[..w as usize * 4].chunks_mut(4) {
                px.copy_from_slice(&[200, 100, 30, 255]);
            }
        }
        let (dw, dh, jpeg) = encode(&Frame { width: w, height: h, stride, pixels }).unwrap();
        assert_eq!((dw, dh), (960, 540));
        assert!(jpeg.starts_with(&[0xff, 0xd8]) && jpeg.len() < 200 * 1024);
        let decoded = image::load_from_memory(&jpeg).unwrap().to_rgb8();
        let p = decoded.get_pixel(480, 270);
        assert!((i32::from(p[0]) - 30).abs() < 8 && (i32::from(p[2]) - 200).abs() < 8, "{p:?}");
    }
}
