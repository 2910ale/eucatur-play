//! Eucatur Play (dez/2026): the Eucatur panel over the game, opened by a key (F9), as the RBR's multiplayer
//! does (owner 2026-12-19: "vamos fazer" the community's own multiplayer client): the servers, who's on them,
//! whether the profile's mods are right, and "Conectar".
//!
//! The key is taken from Windows (a hot key) only while ETS2 runs, so it's left alone otherwise; while the
//! game runs, F9 opens and closes the panel and doesn't reach the game. The app makes and shows the panel's
//! window; here are the key and giving the keyboard back to the game when it closes.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM};
use windows::Win32::System::Threading::{
    OpenProcess, PROCESS_NAME_FORMAT, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{MOD_NOREPEAT, RegisterHotKey, UnregisterHotKey, VK_F9};
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetWindowThreadProcessId, IsIconic, IsWindowVisible, MSG, PM_REMOVE, PeekMessageW,
    SetForegroundWindow, WM_HOTKEY,
};
use windows::core::{BOOL, PWSTR};

/// The hot key's id (this thread's own).
const KEY: i32 = 0xE7C9;
/// How often whether the game runs is looked at.
const LOOKS: Duration = Duration::from_secs(2);

static LISTENING: AtomicBool = AtomicBool::new(false);

/// Listens for F9 while `game_runs` says the game runs, on its own thread, and calls `pressed` for each press.
/// Once only.
pub fn listen(game_runs: impl Fn() -> bool + Send + 'static, pressed: impl Fn() + Send + 'static) {
    if LISTENING.swap(true, Ordering::AcqRel) {
        return;
    }
    std::thread::spawn(move || {
        let mut taken = false;
        let mut looked = Instant::now() - LOOKS;
        loop {
            if looked.elapsed() >= LOOKS {
                looked = Instant::now();
                let runs = game_runs();
                if runs && !taken {
                    // SAFETY: a hot key of this thread's (no window), given back below.
                    taken = unsafe { RegisterHotKey(None, KEY, MOD_NOREPEAT, u32::from(VK_F9.0)) }.is_ok();
                    crate::log!(
                        "[painel] F9 {}",
                        if taken { "opens the Eucatur panel" } else { "is taken by another program" }
                    );
                } else if !runs && taken {
                    // SAFETY: the hot key this thread took.
                    let _ = unsafe { UnregisterHotKey(None, KEY) };
                    taken = false;
                }
            }
            let mut message = MSG::default();
            // SAFETY: this thread's own queue, only the hot key's message taken out.
            while unsafe { PeekMessageW(&mut message, None, WM_HOTKEY, WM_HOTKEY, PM_REMOVE) }.as_bool() {
                if message.wParam.0 as i32 == KEY {
                    pressed();
                }
            }
            std::thread::sleep(Duration::from_millis(40));
        }
    });
}

/// Whether the process `pid` is ETS2 (`eurotrucks2.exe`).
fn is_ets2(pid: u32) -> bool {
    // SAFETY: the process opened only to read its file's name, and closed after.
    unsafe {
        let Ok(process) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else { return false };
        let mut buffer = [0u16; 1024];
        let mut length = buffer.len() as u32;
        let read = QueryFullProcessImageNameW(process, PROCESS_NAME_FORMAT(0), PWSTR(buffer.as_mut_ptr()), &mut length);
        let _ = CloseHandle(process);
        read.is_ok()
            && String::from_utf16_lossy(&buffer[..length as usize]).to_lowercase().ends_with("\\eurotrucks2.exe")
    }
}

/// Gives the keyboard back to the game (its window to the front), after the panel closes.
pub fn focus_game() {
    unsafe extern "system" fn each(window: HWND, found: LPARAM) -> BOOL {
        // SAFETY: `found` is the `HWND` below, alive through `EnumWindows`; the window is only asked about.
        unsafe {
            if !IsWindowVisible(window).as_bool() || IsIconic(window).as_bool() {
                return BOOL(1);
            }
            let mut pid = 0;
            GetWindowThreadProcessId(window, Some(&mut pid));
            if pid != 0 && is_ets2(pid) {
                *(found.0 as *mut HWND) = window;
                return BOOL(0);
            }
            BOOL(1)
        }
    }
    let mut found = HWND::default();
    // SAFETY: `each` only reads the windows and writes `found`, which outlives the call. Stopping early makes it
    // return an error: what was found stands.
    let _ = unsafe { EnumWindows(Some(each), LPARAM(&raw mut found as isize)) };
    if !found.is_invalid() {
        // SAFETY: a window found just now; the app is in front (its panel was), so Windows lets it hand over.
        let _ = unsafe { SetForegroundWindow(found) };
    }
}
