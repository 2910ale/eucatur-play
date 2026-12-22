import { useEffect, useRef, useState } from 'react'
import { call, IN_APP } from '../bridge'

/**
 * Eucatur Play (dez/2026): the central's pages — Servidores, Mapa ao vivo, Meu perfil, Downloads e mods — the
 * community's site in a frame filling the room where the truck's screen was.
 *
 * Servidores and Downloads e mods are public: they open straight away, with no account and no Ponte. Meu perfil
 * and Mapa ao vivo are the driver's own: they sign in with a one-time link, from the Ponte Eucatur when it's open
 * (asked by the app: `eucatur_link`), or else from this PC's own sign-in (owner 2026-12-10: "deveria constar sem a
 * ponte") — "Entrar com Discord" once, in the browser, like signing a TV in; its token stays on this PC.
 */

export type EucaturId =
  | 'inicio'
  | 'servidores'
  | 'mapa'
  | 'linhas'
  | 'mixer'
  | 'perfil'
  | 'editar'
  | 'downloads'
  | 'cnh'
  | 'banco'
  | 'docs'
  | 'tacografo'
  | 'carreira'
  | 'conquistas'
  | 'pontos'

export const EUCATUR_SECTIONS: { id: EucaturId; label: string; path: string; publica: boolean }[] = [
  { id: 'inicio', label: 'Início', path: '', publica: true },
  { id: 'servidores', label: 'Servidores', path: '/central-eucatur/servidores?central=1', publica: true },
  { id: 'mapa', label: 'Mapa ao vivo', path: '/minha-telemetria/gps', publica: false },
  // dez/2026: gerador de linhas de ônibus (a Ponte 0.73+ coloca a linha no save)
  { id: 'linhas', label: 'Criar linha', path: '/linhas-onibus?central=1', publica: false },
  // dez/2026: o mixer de volume do Windows (Ponte 0.74+) — a mesma página do app "Volume do PC" do celular
  { id: 'mixer', label: 'Volume do PC', path: '/mixer-pc?central=1', publica: false },
  { id: 'perfil', label: 'Meu perfil', path: '/central-eucatur/perfil?central=1', publica: false },
  // dez/2026: editor de save do ETS2/ATS (Bus Tools) nativo, sem internet — não é página do site.
  { id: 'editar', label: 'Editar perfil', path: '', publica: true },
  { id: 'downloads', label: 'Downloads e mods', path: '/central-eucatur/downloads?central=1', publica: true },
]

/** The site (a local copy in the browser preview: `?site=http://localhost:4103`). */
const SITE = (!IN_APP && new URLSearchParams(location.search).get('site')) || 'https://telemetria.comunidadeucatur.top'
const TOKEN_KEY = 'euc-play-token'

function savedToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}
function saveToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token)
    else localStorage.removeItem(TOKEN_KEY)
  } catch {
    // Not kept: the driver signs in again next time.
  }
}

async function api<T>(path: string, body?: unknown): Promise<{ status: number; data: T }> {
  const answer = await fetch(`${SITE}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
  })
  const data = (await answer.json().catch(() => ({}))) as T
  return { status: answer.status, data }
}

type State =
  | { kind: 'asking' }
  | { kind: 'open'; src: string }
  | { kind: 'login' }
  | { kind: 'code'; codigo: string }
  | { kind: 'refused'; reason: string }

/** The frame signed in already (its session): the next private pages open straight away. */
let signed = false

export function EucaturPane({ id }: { id: EucaturId }) {
  const section = EUCATUR_SECTIONS.find((s) => s.id === id) ?? EUCATUR_SECTIONS[0]
  const [state, setState] = useState<State>({ kind: 'asking' })
  const [attempt, setAttempt] = useState(0)
  const [loading, setLoading] = useState(true)
  const [hasToken, setHasToken] = useState(() => !!savedToken())
  const frame = useRef<HTMLIFrameElement>(null)
  const polling = useRef<number | null>(null)

  useEffect(() => {
    let gone = false
    const show = (next: State) => {
      if (!gone) setState(next)
    }
    setLoading(true)
    if (section.publica || (signed && attempt === 0)) {
      show({ kind: 'open', src: `${SITE}${section.path}` })
      return () => {
        gone = true
      }
    }
    show({ kind: 'asking' })
    void (async () => {
      // 1. The Ponte, when it's open (signs in as its driver, as the truck's screen does).
      try {
        const url = await call<string>('eucatur_link', { path: section.path })
        signed = true
        show({ kind: 'open', src: url })
        return
      } catch (error) {
        const reason = typeof error === 'string' ? error : String(error)
        if (reason !== 'ponte') {
          show({ kind: 'refused', reason })
          return
        }
      }
      // 2. This PC's own sign-in.
      const token = savedToken()
      if (!token) {
        show({ kind: 'login' })
        return
      }
      try {
        const { status, data } = await api<{ ok?: boolean; caminho?: string; erro?: string }>('/api/play/link', {
          token,
          ir: section.path,
        })
        if (status === 401) {
          saveToken(null)
          if (!gone) setHasToken(false)
          show({ kind: 'login' })
          return
        }
        if (!data.ok || !data.caminho) {
          show({ kind: 'refused', reason: data.erro ?? 'O site não deu o link.' })
          return
        }
        signed = true
        show({ kind: 'open', src: `${SITE}${data.caminho}` })
      } catch {
        show({ kind: 'refused', reason: 'Sem conexão com o site da Eucatur agora.' })
      }
    })()
    return () => {
      gone = true
    }
  }, [section.path, section.publica, attempt])

  useEffect(
    () => () => {
      if (polling.current) window.clearInterval(polling.current)
    },
    [],
  )

  // dez/2026: the site's Servidores page (in the frame) asks the app for what only the PC knows — the player's
  // profiles and mods, to compare with a server's — and to open the game (see app/src/servidores.rs). Only its
  // own frame, from the site, is answered; in a plain browser the page doesn't get an answer and doesn't offer it.
  useEffect(() => {
    const siteOrigin = new URL(SITE).origin
    const answer = (event: MessageEvent) => {
      const from = frame.current?.contentWindow
      const message = event.data as { eucPlay?: number; id?: number; acao?: string; resp?: boolean } | null
      if (!from || event.source !== from || event.origin !== siteOrigin) return
      if (!message || message.eucPlay !== 1 || message.resp || typeof message.id !== 'number') return
      const reply = (dados: unknown, erro?: string) =>
        from.postMessage({ eucPlay: 1, resp: true, id: message.id, dados, erro }, siteOrigin)
      const run = async () => {
        switch (message.acao) {
          case 'ola':
            return { app: 'Eucatur Play', recursos: ['mods', 'abrir'] }
          case 'mods':
            return call<unknown>('eucatur_meus_mods')
          case 'abrir':
            return { jaAberto: await call<boolean>('eucatur_abrir_jogo') }
          default:
            throw new Error('Pedido desconhecido.')
        }
      }
      run().then(
        (dados) => reply(dados),
        (error) => reply(null, typeof error === 'string' ? error : String((error as Error)?.message ?? error)),
      )
    }
    window.addEventListener('message', answer)
    return () => window.removeEventListener('message', answer)
  }, [])

  const signIn = async () => {
    try {
      const { data } = await api<{ ok?: boolean; codigo?: string; segredo?: string; caminho?: string; erro?: string }>(
        '/api/play/login',
        {},
      )
      if (!data.ok || !data.codigo || !data.segredo || !data.caminho) {
        setState({ kind: 'refused', reason: data.erro ?? 'O site não respondeu.' })
        return
      }
      setState({ kind: 'code', codigo: data.codigo })
      void call<void>('eucatur_open', { path: data.caminho })
      const segredo = data.segredo
      const started = Date.now()
      if (polling.current) window.clearInterval(polling.current)
      polling.current = window.setInterval(() => {
        if (Date.now() - started > 10 * 60 * 1000) {
          if (polling.current) window.clearInterval(polling.current)
          setState({ kind: 'login' })
          return
        }
        void api<{ estado?: string; token?: string }>(`/api/play/login/estado?s=${encodeURIComponent(segredo)}`).then(
          ({ data: answer }) => {
            if (answer.estado === 'pronto' && answer.token) {
              if (polling.current) window.clearInterval(polling.current)
              saveToken(answer.token)
              setHasToken(true)
              signed = false
              setAttempt((n) => n + 1)
            } else if (answer.estado === 'expirado') {
              if (polling.current) window.clearInterval(polling.current)
              setState({ kind: 'login' })
            }
          },
          () => {},
        )
      }, 2000)
    } catch {
      setState({ kind: 'refused', reason: 'Sem conexão com o site da Eucatur agora.' })
    }
  }

  const signOut = () => {
    const token = savedToken()
    if (token) void api('/api/play/sair', { token }).catch(() => {})
    saveToken(null)
    setHasToken(false)
    signed = false
    setAttempt((n) => n + 1)
  }

  // The frame went to the sign-in page (its session ended): sign in again.
  const loaded = () => {
    setLoading(false)
    try {
      const at = frame.current?.contentWindow?.location.pathname ?? ''
      if (at.startsWith('/auth/') || at === '/login') {
        signed = false
        setAttempt((n) => n + 1)
      }
    } catch {
      // Another site's page: its address can't be read from here (as expected).
    }
  }

  return (
    <section className="cp-eucatur" aria-label={section.label}>
      <header className="cp-eucatur-bar">
        <b>{section.label}</b>
        {loading && state.kind === 'open' && <span className="cp-eucatur-dim">Carregando…</span>}
        <span className="cp-eucatur-gap" />
        {!section.publica && hasToken && (
          <button type="button" onClick={signOut} title="Desconectar a conta deste PC">
            Sair
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            signed = false
            setAttempt((n) => n + 1)
          }}
          title="Recarregar"
        >
          ⟳
        </button>
        <button
          type="button"
          onClick={() => void call<void>('eucatur_open', { path: section.path.replace(/[?&]central=1/, '') })}
          title="Abrir no navegador"
        >
          Abrir no navegador ↗
        </button>
      </header>
      {state.kind === 'open' && (
        <iframe
          ref={frame}
          key={state.src}
          src={state.src}
          title={section.label}
          onLoad={loaded}
          allow="clipboard-write; geolocation; autoplay"
        />
      )}
      {state.kind === 'asking' && <div className="cp-eucatur-note">Entrando no site da Eucatur…</div>}
      {state.kind === 'login' && (
        <div className="cp-eucatur-note">
          <b>Entre com a sua conta</b>
          <span>
            {section.label} mostra os seus dados. Entre uma vez com o Discord e este PC fica conectado (com a Ponte
            aberta, entra sozinho).
          </span>
          <button type="button" className="cp-eucatur-main" onClick={() => void signIn()}>
            Entrar com Discord
          </button>
        </div>
      )}
      {state.kind === 'code' && (
        <div className="cp-eucatur-note">
          <b>Confirme no navegador</b>
          <span>Abrimos o site no seu navegador. Confira se o código é este e clique em “Conectar”:</span>
          <code className="cp-eucatur-code">{state.codigo}</code>
          <span className="cp-eucatur-dim">Esperando a confirmação…</span>
          <button type="button" onClick={() => void signIn()}>
            Gerar outro código
          </button>
        </div>
      )}
      {state.kind === 'refused' && (
        <div className="cp-eucatur-note">
          <b>Não deu para entrar</b>
          <span>{state.reason}</span>
          <button type="button" onClick={() => setAttempt((n) => n + 1)}>
            Tentar de novo
          </button>
        </div>
      )}
    </section>
  )
}
