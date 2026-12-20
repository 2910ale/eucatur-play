import { useCallback, useEffect, useRef, useState } from 'react'
import { call, IN_APP } from './bridge'

/**
 * Eucatur Play (dez/2026): signing in to the site from the app, by the Discord account, with no external
 * browser. It reuses the site's code flow (`/api/play/login` → a short code and a confirm page), but the confirm
 * page opens in a window inside the app (`eucatur_login_janela`), the player signs in with Discord there once,
 * and this PC keeps a token (`euc-play-token`). The native private screens (Meu perfil, banco, documentos…) read
 * their data with that token. Owner 2026-12-20: "login do Discord por dentro".
 */

export const SITE =
  (!IN_APP && new URLSearchParams(location.search).get('site')) || 'https://telemetria.comunidadeucatur.top'
const TOKEN_KEY = 'euc-play-token'

export function tokenSalvo(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}
function guardarToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token)
    else localStorage.removeItem(TOKEN_KEY)
  } catch {
    // Not kept: the driver signs in again next time.
  }
}

/** A call to the site's JSON. GET without a body; POST with one. */
export async function api<T>(path: string, body?: unknown): Promise<{ status: number; data: T }> {
  const answer = await fetch(`${SITE}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
  })
  const data = (await answer.json().catch(() => ({}))) as T
  return { status: answer.status, data }
}

/** A call that needs the account: sends the token in the body. 401 clears the token (sign in again). */
export async function apiComToken<T>(path: string, extra?: Record<string, unknown>): Promise<{ status: number; data: T }> {
  const token = tokenSalvo()
  if (!token) return { status: 401, data: {} as T }
  const r = await api<T>(path, { token, ...(extra ?? {}) })
  if (r.status === 401) guardarToken(null)
  return r
}

type LoginResp = { ok?: boolean; codigo?: string; segredo?: string; caminho?: string; erro?: string }
type EstadoResp = { estado?: string; token?: string }

export type AuthEstado =
  | { kind: 'conferindo' }
  | { kind: 'entrar' }
  | { kind: 'codigo'; codigo: string }
  | { kind: 'dentro' }
  | { kind: 'erro'; motivo: string }

/** Signs in, in the window inside the app, and keeps the token. Returns the state to show while it happens. */
export function useEucaturAuth() {
  const [estado, setEstado] = useState<AuthEstado>(() => (tokenSalvo() ? { kind: 'dentro' } : { kind: 'entrar' }))
  const polling = useRef<number | null>(null)

  useEffect(
    () => () => {
      if (polling.current) window.clearInterval(polling.current)
    },
    [],
  )

  const entrar = useCallback(async () => {
    setEstado({ kind: 'conferindo' })
    try {
      const { data } = await api<LoginResp>('/api/play/login', {})
      if (!data.ok || !data.codigo || !data.segredo || !data.caminho) {
        setEstado({ kind: 'erro', motivo: data.erro ?? 'O site não respondeu.' })
        return
      }
      setEstado({ kind: 'codigo', codigo: data.codigo })
      // The confirm page, inside the app (not the external browser).
      await call<void>('eucatur_login_janela', { url: `${SITE}${data.caminho}` }).catch(() => {})
      const segredo = data.segredo
      const inicio = Date.now()
      if (polling.current) window.clearInterval(polling.current)
      polling.current = window.setInterval(() => {
        if (Date.now() - inicio > 10 * 60 * 1000) {
          if (polling.current) window.clearInterval(polling.current)
          setEstado({ kind: 'entrar' })
          return
        }
        void api<EstadoResp>(`/api/play/login/estado?s=${encodeURIComponent(segredo)}`).then(
          ({ data: e }) => {
            if (e.estado === 'pronto' && e.token) {
              if (polling.current) window.clearInterval(polling.current)
              guardarToken(e.token)
              void call<void>('eucatur_login_fechar').catch(() => {})
              setEstado({ kind: 'dentro' })
            } else if (e.estado === 'expirado') {
              if (polling.current) window.clearInterval(polling.current)
              setEstado({ kind: 'entrar' })
            }
          },
          () => {},
        )
      }, 2000)
    } catch {
      setEstado({ kind: 'erro', motivo: 'Sem conexão com o site da Eucatur agora.' })
    }
  }, [])

  const sair = useCallback(() => {
    const token = tokenSalvo()
    if (token) void api('/api/play/sair', { token }).catch(() => {})
    guardarToken(null)
    void call<void>('eucatur_login_fechar').catch(() => {})
    setEstado({ kind: 'entrar' })
  }, [])

  return { estado, entrar, sair, temToken: estado.kind === 'dentro' }
}
