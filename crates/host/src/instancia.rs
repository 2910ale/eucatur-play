//! Eucatur Play (nov/2026): "abre uma vez só, depois não abre mais — só reiniciando o PC".
//!
//! A second Eucatur Play (the player opening it again) used to show "already running" and quit. The one
//! running may be hidden (its window closed, kept alive by another window), run as administrator (the
//! normal one can't reach it), or stuck. So the second one now:
//!  1. asks the running one to show its window (a named event both can open, normal or administrator), and
//!     waits a few seconds for its answer;
//!  2. without an answer, the running one is stuck: it ends it (every other `westplay.exe` of this user that
//!     it can) and starts in its place.

use std::time::Duration;

use windows::Win32::Foundation::{CloseHandle, HANDLE, WAIT_OBJECT_0};
use windows::Win32::System::Threading::{
    CreateEventW, EVENT_MODIFY_STATE, INFINITE, OpenEventW, SYNCHRONIZATION_SYNCHRONIZE, SetEvent, WaitForSingleObject,
};
use windows::core::w;

/// Raised by a second Eucatur Play: "show your window".
const SHOW: windows::core::PCWSTR = w!(r"Local\EucaturPlay.Mostrar");
/// Raised by the running one once it showed its window.
const SHOWN: windows::core::PCWSTR = w!(r"Local\EucaturPlay.Mostrado");
/// How long the second one waits for the running one to answer.
const ANSWER: Duration = Duration::from_secs(4);

fn event(name: windows::core::PCWSTR) -> Option<HANDLE> {
    // Auto-reset, open to the PC's users at medium integrity (with_users_access): a normal Eucatur Play can
    // raise the one of an Eucatur Play run as administrator, and the other way round.
    westplay_shared::with_users_access(|attributes| unsafe { CreateEventW(attributes, false, false, name) }).ok()
}

/// The running Eucatur Play: listens for a second one asking it to show, on its own thread, and calls `show`.
/// Answers only when `show` did show a window (dez/2026): an Eucatur Play that's ending (its window gone, stuck
/// on the way out) used to answer anyway — the second one believed it, quit, and nothing opened until the PC
/// restarted. Without an answer the second one ends it and starts in its place.
pub fn listen(show: impl Fn() -> bool + Send + 'static) {
    let (Some(asked), Some(answer)) = (event(SHOW), event(SHOWN)) else {
        crate::log!("[instancia] the events for a second Eucatur Play couldn't be made");
        return;
    };
    let (asked, answer) = (asked.0 as isize, answer.0 as isize);
    std::thread::spawn(move || {
        let (asked, answer) = (HANDLE(asked as *mut _), HANDLE(answer as *mut _));
        loop {
            // SAFETY: the events this process made, kept open for its whole life.
            if unsafe { WaitForSingleObject(asked, INFINITE) } != WAIT_OBJECT_0 {
                return;
            }
            crate::log!("[instancia] Eucatur Play was opened again: showing the window");
            if !show() {
                crate::log!("[instancia] no window to show (ending): not answering, the new one takes over");
                continue;
            }
            // SAFETY: as above.
            let _ = unsafe { SetEvent(answer) };
        }
    });
}

/// A second Eucatur Play: asks the running one to show. Whether it answered (then this one just quits).
pub fn ask_to_show() -> bool {
    // SAFETY: events opened by name and closed below; the waits are bounded.
    unsafe {
        let Ok(asked) = OpenEventW(EVENT_MODIFY_STATE, false, SHOW) else { return false };
        let answer = OpenEventW(SYNCHRONIZATION_SYNCHRONIZE, false, SHOWN).ok();
        let _ = SetEvent(asked);
        let answered = answer.is_some_and(|a| WaitForSingleObject(a, ANSWER.as_millis() as u32) == WAIT_OBJECT_0);
        let _ = CloseHandle(asked);
        if let Some(a) = answer {
            let _ = CloseHandle(a);
        }
        answered
    }
}

/// Ends the other Eucatur Plays (same program, not this process) that it can: a stuck one. How many ended.
pub fn end_others() -> usize {
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS,
    };
    use windows::Win32::System::Threading::{GetCurrentProcessId, OpenProcess, PROCESS_TERMINATE, TerminateProcess};
    let Ok(me) = std::env::current_exe() else { return 0 };
    let Some(name) = me.file_name().map(|n| n.to_string_lossy().to_string()) else { return 0 };
    let mut ended = 0;
    // SAFETY: a snapshot of the PC's processes, closed below; each process opened is closed after.
    unsafe {
        let Ok(snapshot) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return 0 };
        let mut entry = PROCESSENTRY32W { dwSize: size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        let mut more = Process32FirstW(snapshot, &mut entry).is_ok();
        let own = GetCurrentProcessId();
        while more {
            let length = entry.szExeFile.iter().position(|&c| c == 0).unwrap_or(entry.szExeFile.len());
            let exe = String::from_utf16_lossy(&entry.szExeFile[..length]);
            if entry.th32ProcessID != own && exe.eq_ignore_ascii_case(&name) {
                if let Ok(process) = OpenProcess(PROCESS_TERMINATE, false, entry.th32ProcessID) {
                    if TerminateProcess(process, 1).is_ok() {
                        ended += 1;
                    }
                    let _ = CloseHandle(process);
                }
            }
            more = Process32NextW(snapshot, &mut entry).is_ok();
        }
        let _ = CloseHandle(snapshot);
    }
    ended
}

/// Tells the player, in Portuguese, that Eucatur Play is open but couldn't be brought up (run as administrator
/// by Windows, so a normal one can't end it).
pub fn tell_cant_show() {
    use windows::Win32::UI::WindowsAndMessaging::{MB_ICONINFORMATION, MB_OK, MessageBoxW};
    // SAFETY: a message box with static strings, no owner window.
    unsafe {
        MessageBoxW(
            None,
            w!(
                "O Eucatur Play já está aberto, mas não respondeu.\n\nAbra o Gerenciador de Tarefas (Ctrl+Shift+Esc), procure \"westplay.exe\" ou \"Eucatur Play\", clique em Finalizar tarefa e abra o Eucatur Play de novo. Não precisa reiniciar o PC."
            ),
            w!("Eucatur Play"),
            MB_OK | MB_ICONINFORMATION,
        );
    }
}

// ---------------------------------------------------------------------------------------------------------------
// dez/2026: "abri, abri o jogo, fechei o jogo, fechei o Eucatur Play — e não abriu mais". O log: a tela não é criada
// ("failed to create webview … 0x80070578, o identificador da janela é inválido") e o app fecha em meio segundo, toda
// vez. Ao fechar, o Eucatur Play pode terminar à força (o vigia de 6 s em main.rs) e os navegadores WebView2 dele
// (msedgewebview2.exe, na pasta de dados `app.westplay`) ficam rodando sem dono, presos à pasta; o próximo Eucatur
// Play tenta usar o mesmo navegador e não consegue criar a tela.
//  - ao terminar à força, ele fecha antes os próprios navegadores (`end_own_browsers`);
//  - ao abrir, se houver navegador sem dono, fecha os que são da pasta do Eucatur Play (`end_leftover_browsers`);
//  - se mesmo assim a tela não for criada, abre de novo sozinho (`recover_when_the_window_fails`): na 1ª vez depois de
//    fechar os navegadores da pasta, na 2ª também com a pasta da tela (EBWebView) trocada por uma nova; na 3ª avisa.

const BROWSER: &str = "msedgewebview2.exe";
/// The Eucatur Play's data folder (`%LOCALAPPDATA%\app.westplay`): every WebView2 of it has it in its command line.
const DATA_FOLDER: &str = "app.westplay";
/// Set on an Eucatur Play opened again by `recover_when_the_window_fails`: how many times it was.
const TRY: &str = "EUCATUR_PLAY_TENTATIVA";

/// (process, parent, program name in lower case) of every process of the PC.
fn processes() -> Vec<(u32, u32, String)> {
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS,
    };
    let mut list = Vec::new();
    // SAFETY: a snapshot of the PC's processes, closed below.
    unsafe {
        let Ok(snapshot) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return list };
        let mut entry = PROCESSENTRY32W { dwSize: size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        let mut more = Process32FirstW(snapshot, &mut entry).is_ok();
        while more {
            let length = entry.szExeFile.iter().position(|&c| c == 0).unwrap_or(entry.szExeFile.len());
            let exe = String::from_utf16_lossy(&entry.szExeFile[..length]).to_lowercase();
            list.push((entry.th32ProcessID, entry.th32ParentProcessID, exe));
            more = Process32NextW(snapshot, &mut entry).is_ok();
        }
        let _ = CloseHandle(snapshot);
    }
    list
}

fn terminate(pid: u32) -> bool {
    use windows::Win32::System::Threading::{OpenProcess, PROCESS_TERMINATE, TerminateProcess};
    // SAFETY: the process opened is closed after.
    unsafe {
        let Ok(process) = OpenProcess(PROCESS_TERMINATE, false, pid) else { return false };
        let ended = TerminateProcess(process, 1).is_ok();
        let _ = CloseHandle(process);
        ended
    }
}

/// Ends this Eucatur Play's own WebView2 browsers (its children and theirs): called when it ends by force, so they
/// don't stay behind holding its data folder. How many ended.
pub fn end_own_browsers() -> usize {
    let me = std::process::id();
    let list = processes();
    let mut ours = std::collections::HashSet::from([me]);
    // children first found, then theirs (a browser's renderers, GPU…), until nothing new
    loop {
        let before = ours.len();
        for (pid, parent, _) in &list {
            if ours.contains(parent) {
                ours.insert(*pid);
            }
        }
        if ours.len() == before {
            break;
        }
    }
    list.iter()
        .filter(|(pid, _, exe)| *pid != me && ours.contains(pid) && exe == BROWSER)
        .filter(|(pid, _, _)| terminate(*pid))
        .count()
}

/// A WebView2 browser without its program (the parent gone) or of another Eucatur Play: maybe one left behind.
fn leftover_suspected() -> bool {
    let me = std::process::id();
    let list = processes();
    let alive: std::collections::HashMap<u32, &str> = list.iter().map(|(pid, _, exe)| (*pid, exe.as_str())).collect();
    let own = std::env::current_exe().ok().and_then(|p| p.file_name().map(|n| n.to_string_lossy().to_lowercase()));
    list.iter().any(|(_, parent, exe)| {
        exe == BROWSER
            && match alive.get(parent) {
                None => true,
                Some(name) => *parent != me && own.as_deref() == Some(*name),
            }
    })
}

/// Ends the WebView2 browsers whose data folder is the Eucatur Play's (read from their command line, which only
/// Windows' own tools show): the ones left behind by an Eucatur Play that ended. How many ended.
pub fn end_leftover_browsers() -> usize {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let script = format!(
        "$n = 0; Get-CimInstance Win32_Process -Filter \"Name='{BROWSER}'\" | Where-Object {{ $_.CommandLine -like '*{DATA_FOLDER}*' }} | \
         ForEach-Object {{ try {{ Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop; $n++ }} catch {{}} }}; $n"
    );
    let output = std::process::Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script.as_str()])
        .creation_flags(CREATE_NO_WINDOW)
        .output();
    match output {
        Ok(out) => String::from_utf8_lossy(&out.stdout).trim().parse().unwrap_or(0),
        Err(error) => {
            crate::log!("[instancia] couldn't look for WebView2 browsers left behind: {error}");
            0
        }
    }
}

/// On opening: browsers left behind by an Eucatur Play that ended are ended, before this one makes its window.
pub fn clean_up_left_behind() {
    if !leftover_suspected() {
        return;
    }
    let ended = end_leftover_browsers();
    if ended > 0 {
        crate::log!("[instancia] {ended} WebView2 browser(s) left behind by an Eucatur Play that ended: ended");
        std::thread::sleep(Duration::from_millis(500));
    }
}

/// How many times this Eucatur Play was opened again by `recover_when_the_window_fails` (0: opened by the player).
pub fn tries() -> u32 {
    std::env::var(TRY).ok().and_then(|v| v.parse().ok()).unwrap_or(0)
}

/// When the window can't be made ("failed to create webview" — the app panics making it), the Eucatur Play opens
/// again by itself: first after ending the browsers of its data folder, then also with the window's browser data
/// (EBWebView) set aside for a new one (as fixed a black screen on a player's PC), and then it tells the player.
pub fn recover_when_the_window_fails(local_data: std::path::PathBuf) {
    let before = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        before(info);
        if !info.to_string().contains("failed to create webview") {
            return;
        }
        let tried = tries();
        if tried >= 2 {
            crate::log!("[instancia] the window couldn't be made, again: telling the player");
            tell_window_failed();
            std::process::exit(1);
        }
        let ended = end_leftover_browsers();
        crate::log!(
            "[instancia] the window couldn't be made: {ended} WebView2 browser(s) ended, opening again ({})",
            tried + 1
        );
        if tried == 1 {
            let old = local_data.join("EBWebView");
            if old.is_dir() {
                let aside = local_data.join(format!(
                    "EBWebView-antigo-{}",
                    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs())
                ));
                match std::fs::rename(&old, &aside) {
                    Ok(()) => crate::log!("[instancia] the window's browser data set aside: {}", aside.display()),
                    Err(error) => crate::log!("[instancia] couldn't set the window's browser data aside: {error}"),
                }
            }
        }
        if let Ok(exe) = std::env::current_exe() {
            let _ = std::process::Command::new(exe)
                .args(std::env::args_os().skip(1))
                .env(TRY, (tried + 1).to_string())
                .spawn();
        }
        std::process::exit(1);
    }));
}

fn tell_window_failed() {
    use windows::Win32::UI::WindowsAndMessaging::{MB_ICONWARNING, MB_OK, MessageBoxW};
    // SAFETY: a message box with static strings, no owner window.
    unsafe {
        MessageBoxW(
            None,
            w!(
                "O Eucatur Play não conseguiu abrir a tela dele (WebView2).\n\nReinicie o PC e abra o Eucatur Play de novo. Se continuar, mande para a staff os arquivos app.log e app.old.log da pasta Documentos\\WestPlay\\logs."
            ),
            w!("Eucatur Play"),
            MB_OK | MB_ICONWARNING,
        );
    }
}
