import { useEffect, useRef, useState } from 'react'
import { call } from '../bridge'

/**
 * Eucatur Play (dez/2026): the central's pages — Servidores, Mapa ao vivo, Meu perfil, Downloads e mods — the
 * community's site in a frame filling the room where the truck's screen was. It signs in with a one-time link
 * from the Ponte Eucatur on this PC (asked by the app: `eucatur_link`); after that the frame's own session opens
 * the next page straight away.
 */

export type EucaturId = 'servidores' | 'mapa' | 'perfil' | 'downloads'

export const EUCATUR_SECTIONS: { id: EucaturId; label: string; detail: string; path: string }[] = [
  { id: 'servidores', label: 'Servidores', detail: 'Quem está online', path: '/central-eucatur/servidores?central=1' },
  { id: 'mapa', label: 'Mapa ao vivo', detail: 'GPS e colegas', path: '/minha-telemetria/gps' },
  { id: 'perfil', label: 'Meu perfil', detail: 'Viagens e carreira', path: '/central-eucatur/perfil?central=1' },
  { id: 'downloads', label: 'Downloads e mods', detail: 'Apps e mods', path: '/central-eucatur/downloads?central=1' },
]

type State =
  { kind: 'asking' } | { kind: 'open'; src: string } | { kind: 'noBridge' } | { kind: 'refused'; reason: string }

/** The site's address the frame signed in to (its sign-in link's), for the next pages. */
let signedSite: string | null = null

export function EucaturPane({ id }: { id: EucaturId }) {
  const section = EUCATUR_SECTIONS.find((s) => s.id === id) ?? EUCATUR_SECTIONS[0]
  const [state, setState] = useState<State>({ kind: 'asking' })
  const [attempt, setAttempt] = useState(0)
  const [loading, setLoading] = useState(true)
  const frame = useRef<HTMLIFrameElement>(null)

  useEffect(() => {
    let gone = false
    setLoading(true)
    if (signedSite && attempt === 0) {
      setState({ kind: 'open', src: `${signedSite}${section.path}` })
      return
    }
    setState({ kind: 'asking' })
    call<string>('eucatur_link', { path: section.path }).then(
      (url) => {
        if (gone) return
        try {
          signedSite = new URL(url).origin
        } catch {
          signedSite = null
        }
        setState({ kind: 'open', src: url })
      },
      (error: unknown) => {
        if (gone) return
        const reason = typeof error === 'string' ? error : String(error)
        setState(reason === 'ponte' ? { kind: 'noBridge' } : { kind: 'refused', reason })
      },
    )
    return () => {
      gone = true
    }
  }, [section.path, attempt])

  // The frame went to the sign-in page (its session ended): a new link.
  const loaded = () => {
    setLoading(false)
    try {
      const at = frame.current?.contentWindow?.location.pathname ?? ''
      if (at.startsWith('/auth/') || at === '/login') {
        signedSite = null
        setAttempt((n) => n + 1)
      }
    } catch {
      // Another site's page: its address can't be read from here (as expected); it's signed in.
    }
  }

  return (
    <section className="cp-eucatur" aria-label={section.label}>
      <header className="cp-eucatur-bar">
        <b>{section.label}</b>
        {loading && state.kind === 'open' && <span className="cp-eucatur-dim">Carregando…</span>}
        <span className="cp-eucatur-gap" />
        <button
          type="button"
          onClick={() => {
            signedSite = null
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
      {state.kind === 'noBridge' && (
        <div className="cp-eucatur-note">
          <b>A Ponte Eucatur não está aberta neste PC.</b>
          <span>
            Ela abre junto com o jogo. Se já está aberta, atualize pelo Instalador Eucatur (em “Comunidade Eucatur”).
          </span>
          <button type="button" onClick={() => setAttempt((n) => n + 1)}>
            Tentar de novo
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
