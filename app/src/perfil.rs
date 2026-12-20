//! Eucatur Play (dez/2026): the native "Editar perfil" screen — the community's Bus Tools brought inside the app
//! (owner 2026-12-20: "fizemos um app para editar perfil… colocar junto no app ficaria show"). The window
//! (Chromium) does the save's crypto and the field changes (ui `eucaturSave.ts`, ported from Bus Tools); here we
//! only do the files: list the profiles and their saves, read a save's bytes, and write the plain-text save back.
//!
//! Safety, as Bus Tools had it: it refuses to write while the game runs (it would overwrite the player's live
//! save), and it copies the save to `backup_editor` before every write. It only touches a profile the app itself
//! listed, and only `game.sii`/`info.sii` under a save folder.

use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use westplay_setup::game::Kind;
use westplay_setup::{places, profiles};

fn ms(t: SystemTime) -> Option<u64> {
    t.duration_since(UNIX_EPOCH).ok().map(|d| d.as_millis() as u64)
}

fn tipo(jogo: &str) -> Kind {
    if jogo.eq_ignore_ascii_case("ats") { Kind::Ats } else { Kind::Ets2 }
}

/// A save folder's name is used to build a path: no separators, not `.`/`..`.
fn save_ok(s: &str) -> bool {
    !s.is_empty() && s.len() < 64 && s != "." && s != ".." && !s.contains(['/', '\\', ':'])
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveInfo {
    folder: String,
    mtime: Option<u64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PerfilSave {
    /// The profile's folder, as the read/write commands take it back.
    dir: String,
    nome: String,
    /// In Steam Cloud (userdata), not the local Documents.
    nuvem: bool,
    jogado_em: Option<u64>,
    saves: Vec<SaveInfo>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GravarResp {
    ok: bool,
    /// The game was open: nothing was written (close it and try again).
    jogo_aberto: bool,
    backup: Option<String>,
    mtime: Option<u64>,
}

/// A profile's saves (the folders under `save/` that have a `game.sii`), newest first.
fn saves_de(dir: &Path) -> Vec<SaveInfo> {
    let mut saves: Vec<SaveInfo> = std::fs::read_dir(dir.join("save"))
        .into_iter()
        .flatten()
        .flatten()
        .filter(|entry| entry.path().is_dir())
        .filter_map(|slot| {
            let meta = std::fs::metadata(slot.path().join("game.sii")).ok()?;
            Some(SaveInfo { folder: slot.file_name().to_str()?.to_owned(), mtime: meta.modified().ok().and_then(ms) })
        })
        .collect();
    saves.sort_by_key(|s| std::cmp::Reverse(s.mtime));
    saves
}

/// Every profile of the game (local and Steam Cloud) that has at least one save, newest played first.
fn listar(kind: Kind) -> Vec<PerfilSave> {
    let Some(documents) = places::game_documents(kind) else {
        return Vec::new();
    };
    let userdata = places::steam().map(|steam| steam.join("userdata"));
    let mut out: Vec<PerfilSave> = profiles::profile_files(kind, &documents, userdata.as_deref())
        .iter()
        .filter_map(|file| {
            let dir = file.parent()?;
            let saves = saves_de(dir);
            if saves.is_empty() {
                return None;
            }
            let folder = dir.file_name()?.to_str()?;
            let nome = profiles::name_from_folder(folder).unwrap_or_else(|| folder.to_owned());
            let nuvem = userdata.as_deref().is_some_and(|u| dir.starts_with(u));
            Some(PerfilSave {
                dir: dir.to_string_lossy().into_owned(),
                nome,
                nuvem,
                jogado_em: saves.first().and_then(|s| s.mtime),
                saves,
            })
        })
        .collect();
    out.sort_by_key(|p| std::cmp::Reverse(p.jogado_em));
    out
}

/// The profile dir, only if the app itself listed it (so the read/write stay inside a known profile).
fn perfil_conhecido(kind: Kind, dir: &str) -> Option<PathBuf> {
    if listar(kind).iter().any(|p| p.dir == dir) { Some(PathBuf::from(dir)) } else { None }
}

/// The profiles of a game (`ets2`/`ats`) and their saves.
#[tauri::command]
pub async fn eucatur_perfis_saves(jogo: String) -> Result<Vec<PerfilSave>, String> {
    tauri::async_runtime::spawn_blocking(move || listar(tipo(&jogo)))
        .await
        .map_err(|error| error.to_string())
}

/// A save file's bytes (`game.sii` to edit, `info.sii` for its name). The window decodes them (ui eucaturSave.ts).
#[tauri::command]
pub async fn eucatur_save_ler(jogo: String, dir: String, save: String, arquivo: String) -> Result<Vec<u8>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if arquivo != "game.sii" && arquivo != "info.sii" {
            return Err("arquivo não permitido".to_owned());
        }
        if !save_ok(&save) {
            return Err("save inválido".to_owned());
        }
        let Some(base) = perfil_conhecido(tipo(&jogo), &dir) else {
            return Err("perfil desconhecido (recarregue a lista)".to_owned());
        };
        let caminho = base.join("save").join(&save).join(&arquivo);
        std::fs::read(&caminho).map_err(|_| "arquivo não encontrado".to_owned())
    })
    .await
    .map_err(|error| error.to_string())?
}

/// Writes the plain-text save back, after a backup, unless the game is open. `texto` must be a text save (SiiNunit).
#[tauri::command]
pub async fn eucatur_save_gravar(jogo: String, dir: String, save: String, texto: String) -> Result<GravarResp, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if !save_ok(&save) {
            return Err("save inválido".to_owned());
        }
        if !texto.starts_with("SiiNunit") {
            return Err("conteúdo inválido (não é um save SII em texto)".to_owned());
        }
        if texto.len() > 64 * 1024 * 1024 {
            return Err("save grande demais".to_owned());
        }
        let kind = tipo(&jogo);
        if kind.running() {
            return Ok(GravarResp { ok: false, jogo_aberto: true, backup: None, mtime: None });
        }
        let Some(base) = perfil_conhecido(kind, &dir) else {
            return Err("perfil desconhecido (recarregue a lista)".to_owned());
        };
        let game = base.join("save").join(&save).join("game.sii");
        if !game.exists() {
            return Err("game.sii não encontrado".to_owned());
        }
        let Some(documents) = places::game_documents(kind) else {
            return Err("pasta do jogo não encontrada".to_owned());
        };
        let bdir = documents.join("backup_editor");
        std::fs::create_dir_all(&bdir).map_err(|error| format!("não deu para criar a pasta de backup: {error}"))?;
        let carimbo = ms(SystemTime::now()).unwrap_or(0);
        let perfil = base.file_name().and_then(|n| n.to_str()).unwrap_or("perfil");
        let bname = format!("{perfil}_{save}_{carimbo}_game.sii");
        std::fs::copy(&game, bdir.join(&bname)).map_err(|error| format!("não deu para fazer o backup: {error}"))?;
        std::fs::write(&game, texto.as_bytes()).map_err(|error| format!("não deu para gravar: {error}"))?;
        let mtime = std::fs::metadata(&game).ok().and_then(|m| m.modified().ok()).and_then(ms);
        Ok(GravarResp { ok: true, jogo_aberto: false, backup: Some(bname), mtime })
    })
    .await
    .map_err(|error| error.to_string())?
}
