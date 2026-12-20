import { IN_APP, call } from './bridge'

/**
 * Eucatur Play (dez/2026): the community's servers in the game's Convoy favourites (Comboio → Favoritos), so the
 * player enters with a click, no search ID to paste. The site lists them (`/api/play/servidores`: ours, with
 * their IDs); the app adds them to the game's favourites file (app/src/servidores.rs: never taking out the
 * player's own, and with the game closed). Asked at the start and every half hour (a server's ID can change).
 */
const SITE = 'https://telemetria.comunidadeucatur.top'
const EVERY = 30 * 60 * 1000

type Servidor = { id: string; porta: number }

async function update() {
  try {
    const answer = await fetch(`${SITE}/api/play/servidores`, { signal: AbortSignal.timeout(15000) })
    if (!answer.ok) return
    const data = (await answer.json()) as { ok?: boolean; servidores?: Servidor[] }
    if (!data.ok || !Array.isArray(data.servidores)) return
    const servidores = data.servidores
      .filter((s) => typeof s?.id === 'string' && /^\d{5,20}$/.test(s.id) && Number.isInteger(s.porta))
      .map((s) => ({ id: s.id, porta: s.porta }))
    if (servidores.length) await call('eucatur_favoritos', { servidores })
  } catch {
    // offline or the site away: next time
  }
}

let started = false

/** Starts keeping the favourites up to date (in the app only; once). */
export function startFavoritos() {
  if (!IN_APP || started) return
  started = true
  void update()
  window.setInterval(() => void update(), EVERY)
}
