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
//! - `eucatur_favoritos`: the community's servers (the site's list, asked by the companion at the start) put
//!   in the game's Convoy favourites (`saved_session_list.sii`), so the player finds them in Comboio →
//!   Favoritos and enters with a click, no ID to paste (owner 2026-12-20). Only added, never a favourite of the
//!   player's taken out; written with the game closed (the game writes the file itself as it closes): asked
//!   while it runs, it's written once it closes.
//!
//! No profile is changed.

use std::path::Path;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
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

// ------------------------------------------------------------------ Convoy favourites

/// The favourites of `saved_session_list.sii` (text) with `novos` added (those it hasn't already) and `velhos` taken
/// out (servers of ours this app put there before that aren't on the list any more: a server's search ID can
/// change), the rest of the file as it was. `None`: not the text file the game writes (left alone), or no change.
pub fn favoritar(texto: &str, novos: &[(u64, u32)], velhos: &[(u64, u32)]) -> Option<String> {
    if !texto.trim_start().starts_with("SiiNunit") {
        return None;
    }
    let linhas: Vec<&str> = texto.lines().collect();
    let inicio = linhas.iter().position(|l| l.trim_start().starts_with("saved_session_list") && l.contains('{'))?;
    let fim = inicio + linhas[inicio..].iter().position(|l| l.trim() == "}")?;
    let valor = |linha: &str, chave: &str| -> Option<(usize, String)> {
        let resto = linha.trim().strip_prefix(chave)?.strip_prefix('[')?;
        let (indice, valor) = resto.split_once("]:")?;
        Some((indice.trim().parse().ok()?, valor.trim().trim_matches('"').to_owned()))
    };
    let mut ids: Vec<(usize, String)> = Vec::new();
    let mut portas: Vec<(usize, String)> = Vec::new();
    for linha in &linhas[inicio + 1..fim] {
        if let Some(v) = valor(linha, "favorite_session_id") {
            ids.push(v);
        } else if let Some(v) = valor(linha, "favorite_session_port") {
            portas.push(v);
        }
    }
    ids.sort();
    portas.sort();
    let mut favoritos: Vec<(String, String)> = ids
        .iter()
        .map(|(i, id)| (id.clone(), portas.iter().find(|(j, _)| j == i).map(|(_, p)| p.clone()).unwrap_or_default()))
        .collect();
    let antes = favoritos.clone();
    favoritos.retain(|(i, p)| !velhos.iter().any(|(vi, vp)| vi.to_string() == *i && vp.to_string() == *p));
    for (id, porta) in novos {
        let (id, porta) = (id.to_string(), porta.to_string());
        if !favoritos.iter().any(|(i, p)| *i == id && *p == porta) {
            favoritos.push((id, porta));
        }
    }
    if favoritos == antes {
        return None;
    }
    let mut out: Vec<String> = linhas[..=inicio].iter().map(|l| (*l).to_owned()).collect();
    let mut bloco = vec![format!(" favorite_session_id: {}", favoritos.len())];
    bloco.extend(favoritos.iter().enumerate().map(|(i, (id, _))| format!(" favorite_session_id[{i}]: {id}")));
    bloco.push(format!(" favorite_session_port: {}", favoritos.len()));
    bloco.extend(favoritos.iter().enumerate().map(|(i, (_, p))| format!(" favorite_session_port[{i}]: {p}")));
    let mut posto = false;
    for linha in &linhas[inicio + 1..fim] {
        let t = linha.trim_start();
        if t.starts_with("favorite_session_id") || t.starts_with("favorite_session_port") {
            if !posto {
                out.append(&mut bloco);
                posto = true;
            }
            continue;
        }
        out.push((*linha).to_owned());
    }
    if !posto {
        out.append(&mut bloco);
    }
    out.extend(linhas[fim..].iter().map(|l| (*l).to_owned()));
    let quebra = if texto.contains("\r\n") { "\r\n" } else { "\n" };
    let mut novo = out.join(quebra);
    novo.push_str(quebra);
    Some(novo)
}

/// A server of the community's, as the site lists it: its search ID's two parts.
#[derive(Debug, Deserialize)]
pub struct Favorito {
    id: String,
    porta: u32,
}

/// The servers waiting to be put in the favourites (the game was running), and whether the watcher runs.
static ESPERANDO: Mutex<Vec<(u64, u32)>> = Mutex::new(Vec::new());
static VIGIANDO: AtomicBool = AtomicBool::new(false);

/// Puts `servidores` in the favourites file, now. Whether the file changed.
fn gravar_favoritos(servidores: &[(u64, u32)]) -> bool {
    let Some(documents) = places::game_documents(Kind::Ets2) else { return false };
    let file = documents.join("saved_session_list.sii");
    // The servers this app put there before (one "id porta" a line), to take out the ones no longer listed.
    let nossos = documents.join("saved_session_list.eucatur.txt");
    let velhos: Vec<(u64, u32)> = std::fs::read_to_string(&nossos)
        .unwrap_or_default()
        .lines()
        .filter_map(|l| {
            let (id, porta) = l.trim().split_once(' ')?;
            Some((id.parse().ok()?, porta.parse().ok()?))
        })
        .filter(|v| !servidores.contains(v))
        .collect();
    let lista: String = servidores.iter().map(|(id, porta)| format!("{id} {porta}\n")).collect();
    let _ = std::fs::write(&nossos, lista);
    let Ok(texto) = std::fs::read_to_string(&file) else { return false };
    let Some(novo) = favoritar(&texto, servidores, &velhos) else { return false };
    let guardado = file.with_extension("sii.eucatur-bak");
    if !guardado.exists() {
        let _ = std::fs::write(&guardado, &texto);
    }
    match std::fs::write(&file, novo) {
        Ok(()) => {
            westplay_host::log!("[servidores] the community's servers put in the game's Convoy favourites");
            true
        }
        Err(error) => {
            westplay_host::log!("[servidores] the Convoy favourites couldn't be written: {error}");
            false
        }
    }
}

/// The community's servers in the game's Convoy favourites (see the module's note). "gravado", "ja" (all there
/// already, or nothing to do) or "depois" (the game runs: once it closes).
#[tauri::command]
pub fn eucatur_favoritos(servidores: Vec<Favorito>) -> &'static str {
    let lista: Vec<(u64, u32)> = servidores
        .iter()
        .filter_map(|s| Some((s.id.trim().parse::<u64>().ok()?, s.porta)))
        .filter(|(id, porta)| *id > 0 && *porta > 0 && *porta < 65536)
        .take(16)
        .collect();
    if lista.is_empty() {
        return "ja";
    }
    if !Kind::Ets2.running() {
        return if gravar_favoritos(&lista) { "gravado" } else { "ja" };
    }
    *ESPERANDO.lock().unwrap_or_else(|p| p.into_inner()) = lista;
    if !VIGIANDO.swap(true, Ordering::AcqRel) {
        std::thread::spawn(|| {
            loop {
                std::thread::sleep(Duration::from_secs(5));
                if Kind::Ets2.running() {
                    continue;
                }
                // Closed: a moment for the game to finish writing its own copy, then ours.
                std::thread::sleep(Duration::from_secs(3));
                let lista = std::mem::take(&mut *ESPERANDO.lock().unwrap_or_else(|p| p.into_inner()));
                if !lista.is_empty() {
                    gravar_favoritos(&lista);
                }
                VIGIANDO.store(false, Ordering::Release);
                return;
            }
        });
    }
    "depois"
}
