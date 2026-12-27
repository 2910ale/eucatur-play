//! WestPlay app: the companion window (Tauri) plus the in-cabin UI host on its own thread.

// No console window in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod customize;
mod maps;
mod overlay;
mod painel;
mod perfil;
mod servidores;
mod setup;
mod update;

use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use setup::SetupStore;
use tauri::{AppHandle, Emitter, Manager, RunEvent, State, WebviewWindow};
use westplay_host::maps::SetUpGame;
use westplay_host::settings::{Settings, SettingsFile, SharedSettings};
use westplay_host::{
    AccountAction, AccountRequests, BrowserGone, Config, Content, OpenRequest, SCREEN_HEIGHT, SCREEN_WIDTH, Status,
};

struct Host {
    stop: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
}

/// Requests from the companion window to open or close WestPlay on the truck's screen (the cabin page owns
/// that state, which it also changes itself: its sidebar's truck button, its WestPlay button, the interaction
/// key and W; the host reports it back in its status).
struct WestplayOpen(Arc<OpenRequest>);

/// The companion's sign-ins and sign-outs (YouTube, Spotify, Apple Music), for the host.
struct Accounts(Arc<AccountRequests>);

/// The player's settings: kept on disk, applied live by the host thread, changed from the companion window.
struct SettingsStore {
    file: SettingsFile,
    shared: Arc<SharedSettings>,
}

/// The companion window starts hidden and shows once its page has drawn its first screen
/// (`companion_ready`), so it never shows blank while the page loads; after this long it shows anyway.
const SHOW_ANYWAY: Duration = Duration::from_secs(8);

/// The companion's page has drawn its first screen: the window shows.
#[tauri::command]
fn companion_ready(window: WebviewWindow) {
    if !window.is_visible().unwrap_or(false) {
        westplay_host::startup::mark("app: window shown");
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Whether the companion's window is the one in front. Windows' word: the page's own `document.hasFocus()` says
/// yes while the window comes up behind another.
#[tauri::command]
fn window_in_front(window: WebviewWindow) -> bool {
    window.hwnd().is_ok_and(|window| westplay_host::in_front(window.0 as isize))
}

/// The companion's page held its room still, or set it going again: for a log to tell what the room cost.
#[tauri::command]
fn room_held(held: bool) {
    westplay_host::log!("companion: {}", if held { "behind, its room held still" } else { "in front, its room going" });
}

#[tauri::command]
fn set_westplay_open(open: bool, request: State<WestplayOpen>) {
    request.0.request(open);
}

/// Opens Google's sign-in for YouTube in a window on the desktop (the status then says when it's done).
#[tauri::command]
fn youtube_sign_in(accounts: State<Accounts>) {
    accounts.0.youtube.request(AccountAction::SignIn);
}

/// Signs YouTube out.
#[tauri::command]
fn youtube_sign_out(accounts: State<Accounts>) {
    accounts.0.youtube.request(AccountAction::SignOut);
}

/// Runs YouTube (hidden), so the status says whether it's signed in.
#[tauri::command]
fn youtube_check(accounts: State<Accounts>) {
    accounts.0.youtube.request(AccountAction::Check);
}

/// Opens Spotify's sign-in in a window on the desktop (the status then says when it's done).
#[tauri::command]
fn spotify_sign_in(accounts: State<Accounts>) {
    accounts.0.spotify.request(AccountAction::SignIn);
}

/// Signs Spotify out.
#[tauri::command]
fn spotify_sign_out(accounts: State<Accounts>) {
    accounts.0.spotify.request(AccountAction::SignOut);
}

/// Runs Spotify's web player (hidden), so the status says whether it's signed in.
#[tauri::command]
fn spotify_check(accounts: State<Accounts>) {
    accounts.0.spotify.request(AccountAction::Check);
}

/// Opens Apple's sign-in for Apple Music in a window on the desktop (the status then says when it's done).
#[tauri::command]
fn apple_music_sign_in(accounts: State<Accounts>) {
    accounts.0.apple_music.request(AccountAction::SignIn);
}

/// Signs Apple Music out.
#[tauri::command]
fn apple_music_sign_out(accounts: State<Accounts>) {
    accounts.0.apple_music.request(AccountAction::SignOut);
}

/// Runs Apple Music's web player (hidden), so the status says whether it's signed in.
#[tauri::command]
fn apple_music_check(accounts: State<Accounts>) {
    accounts.0.apple_music.request(AccountAction::Check);
}

/// Eucatur Play: the community's site (the Comunidade Eucatur page).
const SUPPORT_PAGE: &str = "https://telemetria.comunidadeucatur.top/minha-telemetria";

/// WestPlay's maker's Kreosus page, where players support the original WestPlay (credited on the page).
const WESTPLAY_SUPPORT_PAGE: &str = "https://kreosus.com/enes-less";

/// Opens the community's site in the player's browser. The address is fixed here, so the companion can't open
/// any other.
#[tauri::command]
fn open_support_page() {
    westplay_host::browser::open(SUPPORT_PAGE);
}

/// Opens the original WestPlay's support page (its maker's), from the credits.
#[tauri::command]
fn open_westplay_support_page() {
    westplay_host::browser::open(WESTPLAY_SUPPORT_PAGE);
}

/// Eucatur Play: runs the Instalador Eucatur shipped beside it (resources `eucatur\InstaladorEucatur.exe`),
/// which installs or updates the Ponte Eucatur, the telemetry plugin and the Stream Deck plugin. Its own window
/// asks what it needs (the panel's code, the first time).
#[tauri::command]
fn eucatur_install(app: AppHandle) -> Result<(), String> {
    let installer =
        app.path().resource_dir().map_err(|error| error.to_string())?.join("eucatur").join("InstaladorEucatur.exe");
    if !installer.exists() {
        return Err("O Instalador Eucatur não veio com esta cópia do Eucatur Play. Reinstale o Eucatur Play.".into());
    }
    std::process::Command::new(&installer).spawn().map(|_| ()).map_err(|error| error.to_string())
}

/// Eucatur Play: the community's site, where the companion's Eucatur pages (Servidores, Mapa, Meu perfil,
/// Downloads) come from. Only its own pages are opened.
const EUCATUR_SITES: [&str; 2] = ["https://telemetria.comunidadeucatur.top/", "https://comunidadeucatur.top/"];

/// A page of the site (`/central-eucatur/servidores?central=1`), checked: a path on it, no other site.
fn eucatur_path(path: &str) -> Result<&str, String> {
    let ok = path.starts_with('/')
        && !path.starts_with("//")
        && path.len() < 300
        && path.chars().all(|c| c.is_ascii_alphanumeric() || "/-_.?=&#%".contains(c));
    if ok { Ok(path) } else { Err("Página inválida.".into()) }
}

fn percent(text: &str) -> String {
    text.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => (b as char).to_string(),
            _ => format!("%{b:02X}"),
        })
        .collect()
}

/// Eucatur Play: a one-time sign-in link to the site's page `path`, from the Ponte Eucatur on this PC (its local
/// API's `/cabine-link`, asked from here: the companion's page itself isn't let in). The page opens signed in, in
/// the companion's frame.
#[tauri::command]
async fn eucatur_link(path: String) -> Result<String, String> {
    let path = eucatur_path(&path)?.to_owned();
    tauri::async_runtime::spawn_blocking(move || {
        let Some((status, body)) = westplay_host::espelho::ponte_get("/cabine-link") else {
            return Err("ponte".to_owned());
        };
        let answer: serde_json::Value = serde_json::from_slice(&body).unwrap_or_default();
        let url = answer.get("url").and_then(serde_json::Value::as_str).unwrap_or_default();
        if status != 200 || answer.get("ok").and_then(serde_json::Value::as_bool) != Some(true) || url.is_empty() {
            let reason = answer.get("erro").and_then(serde_json::Value::as_str).unwrap_or("A Ponte não deu o link.");
            return Err(reason.to_owned());
        }
        if !EUCATUR_SITES.iter().any(|site| url.starts_with(site)) {
            return Err("A Ponte deu um endereço que não é o do site da Eucatur.".to_owned());
        }
        Ok(format!("{url}{}ir={}", if url.contains('?') { '&' } else { '?' }, percent(&path)))
    })
    .await
    .map_err(|error| error.to_string())?
}

/// Eucatur Play: the site's page `path` in the player's browser (bigger than the companion's window).
#[tauri::command]
fn eucatur_open(path: String) -> Result<(), String> {
    let path = eucatur_path(&path)?;
    westplay_host::browser::open(&format!("{}{}", EUCATUR_SITES[0].trim_end_matches('/'), path));
    Ok(())
}

/// Eucatur Play: a download link of a mod or app (an http/https address) in the player's browser, to fetch the
/// file. Only http/https; any other scheme is refused. Used by the native Downloads screen.
#[tauri::command]
fn eucatur_abrir_link(url: String) -> Result<(), String> {
    if !(url.starts_with("https://") || url.starts_with("http://")) || url.len() > 500 {
        return Err("Link inválido.".into());
    }
    westplay_host::browser::open(&url);
    Ok(())
}

/// Eucatur Play: a sign-in window inside the app (no external browser). It loads a page of the site (the code
/// confirmation / Discord sign-in); the player signs in with Discord there once and this PC stays connected.
/// Only a page of the Eucatur site is allowed. Owner 2026-12-20: "login do Discord por dentro".
#[tauri::command]
fn eucatur_login_janela(app: AppHandle, url: String) -> Result<(), String> {
    if !EUCATUR_SITES.iter().any(|site| url.starts_with(site)) {
        return Err("Endereço de login inválido.".into());
    }
    let endereco: tauri::Url = url.parse().map_err(|_| "Endereço de login inválido.".to_owned())?;
    const LABEL: &str = "euc-login";
    if let Some(window) = app.get_webview_window(LABEL) {
        let _ = window.navigate(endereco);
        let _ = window.show();
        let _ = window.set_focus();
        return Ok(());
    }
    tauri::WebviewWindowBuilder::new(&app, LABEL, tauri::WebviewUrl::External(endereco))
        .title("Entrar — Eucatur Play")
        .inner_size(480.0, 760.0)
        .build()
        .map_err(|error| error.to_string())?;
    Ok(())
}

/// dez/2026: when the window's page process crashes (the player saw Edge's "Não é possível abrir esta página",
/// STATUS_BREAKPOINT) or hangs, load it again instead of leaving the error page. At most 3 times in 2 minutes,
/// so a page that crashes as it opens doesn't reload forever.
#[cfg(windows)]
fn recarregar_se_cair(window: &tauri::WebviewWindow) {
    use std::sync::Mutex;
    use std::time::Instant;
    static VEZES: Mutex<Vec<Instant>> = Mutex::new(Vec::new());
    let _ = window.with_webview(|webview| {
        use webview2_com::Microsoft::Web::WebView2::Win32::{
            COREWEBVIEW2_PROCESS_FAILED_KIND, COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED,
            COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_UNRESPONSIVE,
        };
        use webview2_com::ProcessFailedEventHandler;
        // SAFETY: the controller is the window's, alive while the window is; the handler and the token are locals
        // for the call (WebView2 keeps its own reference to the handler).
        let core = match unsafe { webview.controller().CoreWebView2() } {
            Ok(core) => core,
            Err(error) => {
                westplay_host::log!("[app] não deu para vigiar a página da janela: {error}");
                return;
            }
        };
        let handler = ProcessFailedEventHandler::create(Box::new(|page, args| {
            let (Some(page), Some(args)) = (page, args) else { return Ok(()) };
            let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
            // SAFETY: `args` is the event's, alive through the callback; `kind` is a local it writes.
            unsafe { args.ProcessFailedKind(&mut kind)? };
            if kind != COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED
                && kind != COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_UNRESPONSIVE
            {
                return Ok(());
            }
            let agora = Instant::now();
            let mut vezes = VEZES.lock().unwrap_or_else(|e| e.into_inner());
            vezes.retain(|t| agora.duration_since(*t).as_secs() < 120);
            if vezes.len() >= 3 {
                westplay_host::log!("[app] a página da janela caiu de novo ({}); não recarrego mais agora", kind.0);
                return Ok(());
            }
            vezes.push(agora);
            westplay_host::log!("[app] a página da janela caiu ({}); abrindo de novo", kind.0);
            // SAFETY: `page` is the event's WebView, alive through the callback.
            unsafe { page.Reload() }
        }));
        let mut token = 0;
        // SAFETY: see above.
        if let Err(error) = unsafe { core.add_ProcessFailed(&handler, &mut token) } {
            westplay_host::log!("[app] não deu para vigiar a página da janela: {error}");
        }
    });
}

/// Closes the sign-in window (the player signed in, or gave up).
#[tauri::command]
fn eucatur_login_fechar(app: AppHandle) {
    if let Some(window) = app.get_webview_window("euc-login") {
        let _ = window.close();
    }
}

/// WestPlay's pages elsewhere, at the foot of the companion's list.
#[derive(serde::Deserialize)]
#[serde(rename_all = "lowercase")]
enum Social {
    YouTube,
    Discord,
    Patreon,
}

/// Opens one of WestPlay's pages elsewhere (its YouTube channel, its Discord, its Patreon) in the player's browser.
/// The addresses are fixed here, as the support page's.
#[tauri::command]
fn open_social(site: Social) {
    westplay_host::browser::open(match site {
        Social::YouTube => "https://www.youtube.com/@tyraness",
        Social::Discord => "https://discord.com/invite/Jt34SmwU6",
        Social::Patreon => "https://www.patreon.com/c/westmods",
    });
}

/// Where this run's `app.log` is (the About page): Documents\WestPlay\logs, or WestPlay's own data folder where
/// Documents refused it; `None` if it couldn't be made.
#[tauri::command]
fn app_log_place() -> Option<String> {
    westplay_host::log::place().map(|path| path.display().to_string())
}

/// A keyboard key's name for the player's keyboard, by its virtual-key code (the keybinds' labels); `None`
/// for a mouse button or a key without one.
#[tauri::command]
fn key_name(key: u32) -> Option<String> {
    westplay_host::settings::KeyCode::name(key)
}

#[tauri::command]
fn get_settings(store: State<SettingsStore>) -> Settings {
    store.shared.get()
}

/// Saves new settings and applies them. Values are corrected on the way in (see `westplay_host::settings`);
/// the settings as saved are returned and announced to every window (`settings-changed`).
#[tauri::command]
fn update_settings(settings: Settings, store: State<SettingsStore>, app: AppHandle) -> Result<Settings, String> {
    store.file.save(&settings).map_err(|e| format!("Couldn't save the settings: {e}"))?;
    store.shared.set(settings.clone());
    let _ = app.emit("settings-changed", &settings);
    Ok(settings)
}

fn main() {
    // Started as administrator only to copy the plugin into the game (setup asked for it): that, and done.
    let args: Vec<String> = std::env::args().collect();
    if let Some(code) = westplay_setup::plugin::run_as_administrator_copy(&args) {
        std::process::exit(code);
    }
    // One WestPlay at a time: a second only says so (held until the app ends). Before the log starts: a second
    // making the log anew would empty the running one's.
    // Eucatur Play: started again as administrator (the game runs as administrator, elevate.rs): the one before
    // it is ending, so it's waited for, a few seconds, and nothing is said if it doesn't end.
    let by_task = westplay_host::elevate::started_by_task(&args);
    // dez/2026: opened again by itself after its window failed (instancia::recover_when_the_window_fails): the one
    // before it is ending too, so it's waited for, as above.
    let reopened = westplay_host::instancia::tries() > 0;
    let mut instance = westplay_host::Instance::claim();
    for _ in 0..40 {
        if instance.is_some() || !(by_task || reopened) {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(250));
        instance = westplay_host::Instance::claim();
    }
    // Eucatur Play (nov/2026): opened again — the running one shows its window; stuck, it's ended and this one
    // starts in its place (westplay_host::instancia).
    if instance.is_none() && !by_task {
        if westplay_host::instancia::ask_to_show() {
            return;
        }
        if westplay_host::instancia::end_others() > 0 {
            for _ in 0..20 {
                std::thread::sleep(std::time::Duration::from_millis(250));
                instance = westplay_host::Instance::claim();
                if instance.is_some() {
                    break;
                }
            }
        }
    }
    let Some(_instance) = instance else {
        if !by_task {
            westplay_host::instancia::tell_cant_show();
        }
        return;
    };
    westplay_host::log::init();
    westplay_host::startup::mark("app: started");
    // dez/2026: WebView2 browsers left behind by an Eucatur Play that ended by force kept the next one from making
    // its window ("failed to create webview", 0x80070578): ended before making it, and if it fails anyway, it opens
    // again by itself (westplay_host::instancia).
    westplay_host::instancia::clean_up_left_behind();
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        westplay_host::instancia::recover_when_the_window_fails(std::path::PathBuf::from(local).join("app.westplay"));
    }
    let open_request = Arc::new(OpenRequest::default());
    let accounts = Arc::new(AccountRequests::default());
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(update::Updates::default())
        .manage(WestplayOpen(open_request.clone()))
        .manage(Accounts(accounts.clone()))
        .register_asynchronous_uri_scheme_protocol(maps::SCHEME, maps::serve)
        .register_asynchronous_uri_scheme_protocol(maps::CUSTOMIZE_SCHEME, maps::serve_customize)
        .invoke_handler(tauri::generate_handler![
            servidores::eucatur_meus_mods,
            servidores::eucatur_abrir_jogo,
            servidores::eucatur_favoritos,
            painel::eucatur_painel_fechar,
            painel::eucatur_conectar,
            perfil::eucatur_perfis_saves,
            perfil::eucatur_save_ler,
            perfil::eucatur_save_gravar,
            companion_ready,
            window_in_front,
            room_held,
            set_westplay_open,
            youtube_sign_in,
            youtube_sign_out,
            youtube_check,
            spotify_sign_in,
            spotify_sign_out,
            spotify_check,
            apple_music_sign_in,
            apple_music_sign_out,
            apple_music_check,
            open_support_page,
            open_westplay_support_page,
            eucatur_install,
            eucatur_link,
            eucatur_open,
            eucatur_abrir_link,
            eucatur_login_janela,
            eucatur_login_fechar,
            open_social,
            app_log_place,
            customize::customize_list,
            customize::add_wallpapers,
            customize::add_icon_set,
            customize::remove_wallpaper,
            customize::remove_icon_set,
            update::update_offer,
            update::look_for_update,
            update::install_update,
            get_settings,
            update_settings,
            key_name,
            setup::setup_state,
            setup::game_running,
            setup::prepare_maps_again,
            setup::choose_game_folder,
            setup::check_game,
            setup::install_into_game,
            setup::finish_setup,
            setup::uninstall_from_game,
            setup::remove_data,
            setup::leave_pc
        ])
        .setup(move |app| {
            westplay_host::startup::mark("app: window set up");
            // dez/2026 ("Não é possível abrir esta página", STATUS_BREAKPOINT, ao rolar a tela de controles): a página
            // da janela caiu e ficava assim — agora ela se abre de novo sozinha.
            #[cfg(windows)]
            if let Some(window) = app.get_webview_window("main") {
                recarregar_se_cair(&window);
            }
            // A page that never says it's ready (it failed to load) still shows, rather than nothing at all.
            if let Some(window) = app.get_webview_window("main") {
                std::thread::spawn(move || {
                    std::thread::sleep(SHOW_ANYWAY);
                    if !window.is_visible().unwrap_or(true) {
                        westplay_host::startup::mark("app: window shown without its page ready");
                        let _ = window.show();
                    }
                });
            }
            let config_dir = app.path().app_config_dir()?;
            let file = SettingsFile::in_dir(&config_dir);
            let shared = Arc::new(SharedSettings::new(file.load()));
            let setup = SetupStore::load(&config_dir, app.handle());
            setup::watch_installed_mods(&setup);
            let customize = customize::Customize {
                dir: app.path().app_local_data_dir()?.join(westplay_host::customize::FOLDER),
                changed: Arc::default(),
            };
            let host = start_host(
                app.handle(),
                open_request.clone(),
                accounts.clone(),
                shared.clone(),
                setup.game(),
                Looks { config_dir: config_dir.clone(), customize_changed: customize.changed.clone() },
            )?;
            app.manage(customize);
            app.manage(SettingsStore { file, shared });
            app.manage(setup);
            app.manage(std::sync::Mutex::new(host));
            update::watch(app.handle());
            overlay::make(app.handle());
            painel::make(app.handle());
            // Opened again: show this one's window.
            let showing = app.handle().clone();
            // Answers "shown" only with the window really there (dez/2026, instancia::listen).
            westplay_host::instancia::listen(move || {
                let Some(window) = showing.get_webview_window("main") else { return false };
                let _ = window.unminimize();
                window.show().is_ok() && {
                    let _ = window.set_focus();
                    true
                }
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("failed to build the WestPlay app");

    app.run(|app, event| {
        // Eucatur Play (nov/2026): the main window closed is Eucatur Play closed. The window of warnings over the
        // game (overlay.rs) stays made, hidden — it kept the app running, invisible, after the player closed it,
        // and then it wouldn't open again until the PC restarted.
        if let RunEvent::WindowEvent { label, event: tauri::WindowEvent::Destroyed, .. } = &event {
            if label == "main" {
                // dez/2026: "só abre uma vez em alguns PCs, depois só reiniciando". Ending waits for the cab's
                // screen (the host and its WebView2) to stop, and on some PCs that hangs: the app stayed running
                // with no window, holding the one-at-a-time lock. It ends within a few seconds, whatever hangs.
                std::thread::spawn(|| {
                    std::thread::sleep(std::time::Duration::from_secs(6));
                    westplay_host::log!("[app] ending took too long (the cab's screen stuck): ending now");
                    // dez/2026: its WebView2 browsers too — left running, they kept the next one from opening
                    let ended = westplay_host::instancia::end_own_browsers();
                    if ended > 0 {
                        westplay_host::log!("[app] {ended} WebView2 browser(s) of it ended");
                    }
                    std::process::exit(0);
                });
                app.exit(0);
            }
        }
        if let RunEvent::Exit = event {
            stop_host(app);
        }
    });
}

/// Stops the host, so its WebView2 shuts down cleanly with the app (it quitting, or an update's installer
/// about to replace it). Once: a stopped host has nothing left to stop.
fn stop_host(app: &AppHandle) {
    if let Some(host) = app.try_state::<std::sync::Mutex<Host>>() {
        let mut host = host.lock().unwrap_or_else(|e| e.into_inner());
        host.stop.store(true, Ordering::Relaxed);
        if let Some(thread) = host.thread.take() {
            let _ = thread.join();
        }
    }
}

/// What the host needs for the screen's look: where the settings are kept (the cab changes its wallpaper
/// itself), and the count of changes to the player's wallpapers and icon sets.
struct Looks {
    config_dir: PathBuf,
    customize_changed: Arc<std::sync::atomic::AtomicU64>,
}

/// How a run of the host ended.
enum Ended {
    Stopped,
    BrowserGone,
    /// To draw the cab on another GPU (westplay_host::graphics).
    GpuChanged,
    Failed(String),
}

/// The host is started again after its browser fails at most this often within the window, after a pause.
const MAX_RESTARTS: usize = 5;
const RESTART_WINDOW: Duration = Duration::from_secs(60);
const RESTART_DELAY: Duration = Duration::from_secs(1);
/// How long WebView2's browsers are waited for to go before the host starts on another GPU.
const BROWSERS_GOING: Duration = Duration::from_secs(10);

fn start_host(
    app: &AppHandle,
    open_request: Arc<OpenRequest>,
    accounts: Arc<AccountRequests>,
    settings: Arc<SharedSettings>,
    game: Arc<SetUpGame>,
    looks: Looks,
) -> Result<Host, Box<dyn std::error::Error>> {
    let content = cabin_content(app);
    let data_dir = app.path().app_local_data_dir()?;
    let map_builder = setup::map_builder_file(app);
    westplay_host::log!(
        "maps: {}",
        map_builder
            .as_ref()
            .map_or("no map builder: built in WestPlay itself".into(), |file| format!("built by {}", file.display()))
    );
    let stop = Arc::new(AtomicBool::new(false));

    let events = app.clone();
    let thread_stop = stop.clone();
    // The host runs on a thread of its own, started again (on a new thread) if WebView2's browser process
    // exits under it (westplay_host::BrowserGone): the cabin page comes back rather than staying blank. Not
    // endlessly: a browser failing again and again is reported instead.
    let thread = std::thread::Builder::new().name("westplay-host-supervisor".into()).spawn(move || {
        let mut restarts: Vec<Instant> = Vec::new();
        loop {
            let (content, data_dir) = (content.clone(), data_dir.clone());
            let (open_request, settings, stop) = (open_request.clone(), settings.clone(), thread_stop.clone());
            let (accounts, game, map_builder) = (accounts.clone(), game.clone(), map_builder.clone());
            let status_events = events.clone();
            let (settings_events, settings_dir) = (events.clone(), looks.config_dir.clone());
            let customize_changed = looks.customize_changed.clone();
            let aviso_events = events.clone();
            let run = std::thread::Builder::new().name("westplay-host".into()).spawn(move || {
                let config = Config {
                    width: SCREEN_WIDTH,
                    height: SCREEN_HEIGHT,
                    content,
                    data_dir,
                    open_request,
                    accounts,
                    settings,
                    game,
                    map_builder,
                    on_status: Box::new(move |status| {
                        let _ = status_events.emit("host-status", status);
                    }),
                    // The cab's own Settings changed one (its wallpaper): kept, and the companion told.
                    on_settings: Box::new(move |settings| {
                        if let Err(error) = SettingsFile::in_dir(&settings_dir).save(settings) {
                            westplay_host::log!("[settings] couldn't save the cab's change: {error}");
                        }
                        let _ = settings_events.emit("settings-changed", settings);
                    }),
                    customize_changed,
                    // Eucatur Play: the Eucatur warnings over the game (overlay.rs).
                    on_aviso: Box::new(move |aviso| overlay::show(&aviso_events, aviso)),
                };
                match westplay_host::run(config, stop) {
                    Ok(()) => Ended::Stopped,
                    Err(e) if e.is::<BrowserGone>() => Ended::BrowserGone,
                    Err(e) if e.is::<westplay_host::graphics::GpuChanged>() => Ended::GpuChanged,
                    Err(e) => Ended::Failed(e.to_string()),
                }
            });
            let ended = match run.map(|thread| thread.join()) {
                Ok(Ok(ended)) => ended,
                Ok(Err(_)) => Ended::Failed("it crashed".into()),
                Err(e) => Ended::Failed(e.to_string()),
            };
            let error = match ended {
                Ended::Stopped => return,
                Ended::BrowserGone | Ended::GpuChanged if thread_stop.load(Ordering::Relaxed) => return,
                // Started again on the other GPU once the browsers have gone (one still running would refuse
                // the new arguments). Not counted as a failure.
                Ended::GpuChanged => {
                    westplay_host::wait_for_browsers(BROWSERS_GOING);
                    continue;
                }
                Ended::BrowserGone => {
                    let now = Instant::now();
                    restarts.retain(|&at| now.duration_since(at) < RESTART_WINDOW);
                    restarts.push(now);
                    if restarts.len() <= MAX_RESTARTS {
                        std::thread::sleep(RESTART_DELAY);
                        continue;
                    }
                    BrowserGone.to_string()
                }
                Ended::Failed(error) => error,
            };
            // In the log too: shown only, a player's said nothing of it (2026-11-11).
            westplay_host::log!("WestPlay engine stopped: {error}");
            let status = Status { error: Some(format!("WestPlay engine stopped: {error}")), ..Default::default() };
            let _ = events.emit("host-status", &status);
            return;
        }
    })?;
    Ok(Host { stop, thread: Some(thread) })
}

/// The cabin page: from the Vite dev server while developing, from the bundled UI otherwise.
fn cabin_content(app: &AppHandle) -> Content {
    if cfg!(debug_assertions)
        && let Some(dev_url) = &app.config().build.dev_url
    {
        return Content::Url(format!("{}cabin.html", dev_url.as_str()));
    }
    let bundled =
        app.path().resource_dir().map(|dir| dir.join("ui")).ok().filter(|dir| dir.join("cabin.html").exists());
    // Unbundled release builds (`cargo build --release`) use the UI build next to the sources.
    let root = bundled.unwrap_or_else(|| PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../ui/dist"));
    Content::Folder { root, page: "cabin.html".into() }
}
