//! Eucatur Play (dez/2026): the Eucatur panel over the game (`ui/painel.html`), opened and closed with F9 while
//! ETS2 runs (`westplay_host::painel`), as the RBR's multiplayer client does: the community's servers, who's on
//! them, the profile's mods checked against each, and "Conectar".
//!
//! Unlike the warnings' window, this one takes the mouse and the keyboard while it shows (the player clicks in
//! it); closed, the game gets the keyboard back. Windows shows it over a game in a window or in borderless full
//! screen (not in exclusive full screen).

use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder};
use westplay_host::EucaturAviso;
use westplay_setup::game::Kind;

const LABEL: &str = "painel";
/// Its size, at most (smaller screens: 90% of them).
const WIDTH: f64 = 1000.0;
const HEIGHT: f64 = 700.0;

/// Makes the window (hidden) and starts listening for F9.
pub fn make(app: &AppHandle) {
    if app.get_webview_window(LABEL).is_none() {
        let built = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("painel.html".into()))
            .title("Painel Eucatur")
            .decorations(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .visible(false)
            .resizable(false)
            .inner_size(WIDTH, HEIGHT)
            .build();
        if let Err(error) = built {
            westplay_host::log!("[painel] the panel's window couldn't be made: {error}");
            return;
        }
    }
    let handle = app.clone();
    westplay_host::painel::listen(|| Kind::Ets2.running(), move || toggle(&handle));
}

/// In the middle of the main screen (where the game usually is), as big as fits.
fn place(window: &tauri::WebviewWindow) {
    let monitor = window.primary_monitor().ok().flatten().or_else(|| window.current_monitor().ok().flatten());
    if let Some(monitor) = monitor {
        let (size, at, scale) = (monitor.size(), monitor.position(), monitor.scale_factor());
        let width = ((WIDTH * scale) as u32).min(size.width * 9 / 10);
        let height = ((HEIGHT * scale) as u32).min(size.height * 9 / 10);
        let _ = window.set_size(PhysicalSize::new(width, height));
        let x = at.x + (size.width as i32 - width as i32) / 2;
        let y = at.y + (size.height as i32 - height as i32) / 2;
        let _ = window.set_position(PhysicalPosition::new(x, y));
    }
}

/// F9: shows the panel (in front, with the keyboard), or closes it.
pub fn toggle(app: &AppHandle) {
    let Some(window) = app.get_webview_window(LABEL) else { return };
    if window.is_visible().unwrap_or(false) {
        close(app);
    } else {
        place(&window);
        let _ = window.show();
        let _ = window.set_focus();
        let _ = tauri::Emitter::emit_to(app, LABEL, "painel-aberto", ());
    }
}

/// Closes the panel and gives the keyboard back to the game.
pub fn close(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(LABEL) {
        let _ = window.hide();
    }
    westplay_host::painel::focus_game();
}

/// The panel's ✕ (or Esc).
#[tauri::command]
pub fn eucatur_painel_fechar(app: AppHandle) {
    close(&app);
}

/// "Conectar": the panel has copied the server's search ID; it closes, the game gets the keyboard back and a
/// warning over the game says where to paste it (Comboio → Entrar em sessão). Joining by itself is the next
/// step of the community's multiplayer client.
#[tauri::command]
pub fn eucatur_conectar(app: AppHandle, servidor: String) {
    close(&app);
    let servidor: String = servidor.chars().filter(|c| !c.is_control()).take(60).collect();
    crate::overlay::show(
        &app,
        &EucaturAviso {
            title: format!("Entrar em {}", if servidor.is_empty() { "servidor Eucatur" } else { servidor.as_str() }),
            text: "ID copiado. No menu: Comboio → Entrar em sessão → cole com Ctrl+V.".to_owned(),
            urgent: false,
        },
    );
}
