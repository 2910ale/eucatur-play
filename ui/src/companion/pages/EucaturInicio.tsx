import { useEffect, useState } from 'react'
import { call, IN_APP } from '../bridge'
import type { EucaturId } from './EucaturPane'

/**
 * Eucatur Play (dez/2026): the Início (home) screen — the panorama the app opens on. Hero with "abrir o ETS2",
 * live status tiles (servers online, players) from /api/play/painel, and shortcut tiles to the rest of the app.
 * Owner: redesign dourado premium.
 */

const SITE = (!IN_APP && new URLSearchParams(location.search).get('site')) || 'https://telemetria.comunidadeucatur.top'

type Servidor = { online: boolean; jogadores: number; max: number }
type Painel = { ok: boolean; servidores: Servidor[] }

type Atalho = { k: string; nome: string; go: () => void }

export function EucaturInicio({ abrir, onScreen }: { abrir: (id: EucaturId) => void; onScreen: () => void }) {
  const [srv, setSrv] = useState<Servidor[] | null>(null)

  useEffect(() => {
    let vivo = true
    void (async () => {
      try {
        const r = await fetch(`${SITE}/api/play/painel`, { cache: 'no-store' })
        const d: Painel = await r.json()
        if (vivo && d.ok) setSrv(d.servidores)
      } catch {
        /* sem rede agora */
      }
    })()
    return () => { vivo = false }
  }, [])

  const online = srv ? srv.filter((s) => s.online).length : null
  const total = srv ? srv.length : null
  const jogadores = srv ? srv.filter((s) => s.online).reduce((a, s) => a + (s.jogadores || 0), 0) : null

  const atalhos: Atalho[] = [
    { k: 'mapa', nome: 'Mapa ao vivo', go: () => abrir('mapa') },
    { k: 'servidores', nome: 'Servidores', go: () => abrir('servidores') },
    { k: 'linhas', nome: 'Criar linha', go: () => abrir('linhas') },
    { k: 'perfil', nome: 'Meu perfil', go: () => abrir('perfil') },
    { k: 'downloads', nome: 'Downloads', go: () => abrir('downloads') },
    { k: 'screen', nome: 'Tela do caminhão', go: onScreen },
  ]

  return (
    <section className="cp-home" aria-label="Início">
      <div className="cp-home-hero">
        <svg className="truck" viewBox="0 0 400 180" fill="none" aria-hidden="true">
          <defs>
            <linearGradient id="euc-g" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#f6cf63" />
              <stop offset="1" stopColor="#b9872a" />
            </linearGradient>
          </defs>
          <g stroke="url(#euc-g)" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" opacity="0.9">
            <path d="M40 120 h150 v-70 h60 l40 40 v30 h20" />
            <path d="M250 50 v40 h60 l-30 -40 z" />
            <path d="M40 120 h270" />
            <circle cx="95" cy="128" r="18" /><circle cx="95" cy="128" r="7" />
            <circle cx="265" cy="128" r="18" /><circle cx="265" cy="128" r="7" />
          </g>
        </svg>
        <div className="kicker">Bem-vindo de volta</div>
        <h1>Olá, Motorista</h1>
        <p>Seu caminhão, suas linhas e o mapa ao vivo — tudo em um só lugar. Entre no jogo para rodar com a comunidade.</p>
        <div className="cta">
          <button type="button" className="cp-home-btn gold" onClick={() => void call('eucatur_abrir_jogo').catch(() => {})}>▶ Abrir o ETS2</button>
          <button type="button" className="cp-home-btn ghost" onClick={() => abrir('mapa')}>Abrir o mapa ao vivo</button>
        </div>
      </div>

      <div className="cp-home-tiles">
        <div className="tl">
          <span className="t">Servidores</span>
          <span className="v">{online ?? '—'}<small> / {total ?? '—'} online</small></span>
        </div>
        <div className="tl">
          <span className="t">Jogadores agora</span>
          <span className="v">{jogadores ?? '—'}</span>
        </div>
        <div className="tl">
          <span className="t">Comunidade</span>
          <span className="v">2.774<small> motoristas</small></span>
        </div>
      </div>

      <h2 className="cp-home-h2">Atalhos</h2>
      <div className="cp-home-grid">
        {atalhos.map((a) => (
          <button key={a.k} type="button" className="cp-home-at" onClick={a.go}>
            <span className="ic">{ICON[a.k]}</span>
            <b>{a.nome}</b>
          </button>
        ))}
      </div>
    </section>
  )
}

const ICON: Record<string, string> = {
  mapa: '🗺️', servidores: '🖧', linhas: '🚌', perfil: '👤', downloads: '⬇️', screen: '🚚',
}
