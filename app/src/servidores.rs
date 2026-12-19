//! Eucatur Play (dez/2026): entering a server of the community's from the central's Servidores page (the site's,
//! in the companion's frame), as the RBR's launcher does (owner 2026-12-19: "conseguimos fazer algo próximo disso?").
//!
//! The page asks the app (through the companion, by a message to its frame's parent) for:
//! - `eucatur_meus_mods`: the player's ETS2 profiles, each with the map it plays and its enabled mods, as the
//!   game lists them (`<package>|<name>`), read from each `profile.sii` (encrypted or not), the most recently
//!   played first. The page compares them with what the chosen server asks for, and says what's missing or extra.
//! - `eucatur_abrir_jogo`: the game opened by Steam (when it isn't running already). The page has copied the
//!   server's search ID: the player pastes it in Convoy → Join session. The game has no way for a program to
//!   join a session for the player, so the last click stays the player's.
//!
//! Read-only: no profile is changed.

use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use westplay_mapdata::save;
use westplay_setup::game::Kind;
use westplay_setup::{places, profiles};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModDoPerfil {
    /// How the profile names it: the file's name, or `mod_workshop_package.<id>`.
    pacote: String,
    /// As the game shows it.
    nome: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Perfil {
    nome: String,
    /// The map it plays: `europe`, or a standalone map mod's (`/map/<name>.mbd` → `<name>`).
    mapa: String,
    /// When it was last played (its newest save; else its profile written), in ms since 1970.
    jogado_em: Option<u64>,
    /// The game has it loaded now (its log says so).
    selecionado: bool,
    /// In the game's Mod Manager order, as the profile lists them.
    mods: Vec<ModDoPerfil>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MeusMods {
    jogo_aberto: bool,
    perfis: Vec<Perfil>,
}

fn ms(time: SystemTime) -> Option<u64> {
    time.duration_since(UNIX_EPOCH).ok().map(|d| d.as_millis() as u64)
}

/// When a profile was last played: its newest save's `game.sii`, else its `profile.sii`.
fn jogado_em(dir: &Path) -> Option<SystemTime> {
    let newest_save = std::fs::read_dir(dir.join("save"))
        .ok()
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|slot| std::fs::metadata(slot.path().join("game.sii")).ok()?.modified().ok())
        .max();
    newest_save.or_else(|| std::fs::metadata(dir.join("profile.sii")).ok()?.modified().ok())
}

fn ler_perfil(file: &Path, selecionado: Option<&str>) -> Option<Perfil> {
    let units = save::read(&std::fs::read(file).ok()?).ok()?;
    let dir = file.parent()?;
    let user = units.iter().find(|unit| unit.class == "user_profile");
    let nome = user
        .and_then(|unit| unit.get("profile_name"))
        .map(str::to_owned)
        .or_else(|| profiles::name_from_folder(dir.file_name()?.to_str()?))?;
    let mapa = profiles::map_of(user.and_then(|unit| unit.get("map_path")), Kind::Ets2);
    let mods = save::active_mods(&units)
        .into_iter()
        .map(|listed| match listed.split_once('|') {
            Some((pacote, nome)) => ModDoPerfil { pacote: pacote.to_owned(), nome: nome.to_owned() },
            None => ModDoPerfil { nome: listed.clone(), pacote: listed },
        })
        .collect();
    Some(Perfil {
        selecionado: selecionado == Some(nome.as_str()),
        nome,
        mapa,
        jogado_em: jogado_em(dir).and_then(ms),
        mods,
    })
}

fn meus_mods() -> MeusMods {
    let jogo_aberto = Kind::Ets2.running();
    let Some(documents) = places::game_documents(Kind::Ets2) else {
        return MeusMods { jogo_aberto, perfis: Vec::new() };
    };
    let userdata = places::steam().map(|steam| steam.join("userdata"));
    let selecionado = profiles::selected(&documents);
    let mut perfis: Vec<Perfil> = profiles::profile_files(Kind::Ets2, &documents, userdata.as_deref())
        .iter()
        .filter_map(|file| ler_perfil(file, selecionado.as_deref()))
        .collect();
    // The one loaded now first, then the most recently played.
    perfis.sort_by_key(|p| (std::cmp::Reverse(p.selecionado), std::cmp::Reverse(p.jogado_em)));
    MeusMods { jogo_aberto, perfis }
}

/// The player's ETS2 profiles and their mods (see the module's note).
#[tauri::command]
pub async fn eucatur_meus_mods() -> Result<MeusMods, String> {
    tauri::async_runtime::spawn_blocking(meus_mods).await.map_err(|error| error.to_string())
}

/// Opens ETS2 by Steam, unless it's running already. Whether it was running.
#[tauri::command]
pub fn eucatur_abrir_jogo() -> bool {
    if Kind::Ets2.running() {
        return true;
    }
    westplay_host::log!("[servidores] opening ETS2 by Steam, to enter a server");
    westplay_host::browser::open(&format!("steam://rungameid/{}", Kind::Ets2.steam_app()));
    false
}
