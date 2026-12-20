import { useEffect, useRef, useState } from 'react'
import { call, IN_APP } from '../bridge'

/**
 * Eucatur Play (dez/2026): the Downloads e mods screen, native — the community's programs (installer, Android
 * app, Linux bridge, with their versions) and each server's mods (name | link) and "how to enter", read live
 * from the site's JSON (`/api/play/downloads`). A link opens in the player's browser only to fetch the file
 * (`eucatur_abrir_link`); nothing of the screen itself is a web page. Owner 2026-12-20.
 */

const SITE = (!IN_APP && new URLSearchParams(location.search).get('site')) || 'https://telemetria.comunidadeucatur.top'

type Versao = { url: string; versao?: string }
type Apps = { windows?: Versao; android?: Versao; linux?: Versao }
type ModLink = { nome: string; url: string | null }
type SrvMods = { nome: string; mapa: string | null; comoEntrar: string | null; mods: ModLink[] }
type Downloads = { ok: boolean; apps: Apps; servidores: SrvMods[] }

const PROGRAMAS: { chave: keyof Apps; ic: string; nome: string; txt: string }[] = [
  { chave: 'windows', ic: '🖥️', nome: 'Instalador Eucatur (PC)', txt: 'Ponte, plugin do jogo e Eucatur Play. Os PCs se atualizam sozinhos.' },
  { chave: 'android', ic: '📱', nome: 'App Android', txt: 'GPS, tacógrafo, documentos e o controle do caminhão no celular.' },
  { chave: 'linux', ic: '🐧', nome: 'Ponte para Linux', txt: 'Para quem joga no Linux.' },
]

const EXEMPLO: Downloads = {
  ok: true,
  apps: { windows: { url: 'https://x/win', versao: 'v2.2.35' }, android: { url: 'https://x/apk', versao: 'v1.9' } },
  servidores: [
    { nome: 'BR1-SP', mapa: 'Brasil Total + Rodonitcho', comoEntrar: 'Ative os mods na ordem e entre em Comboio → Favoritos.', mods: [{ nome: 'Rodonitcho Mods BR', url: 'https://x/rod' }, { nome: 'Mapa EAA + Brasil', url: 'https://x/eaa' }] },
  ],
}

export function EucaturDownloads() {
  const [dados, setDados] = useState<Downloads | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [aberto, setAberto] = useState<string | null>(null)
  const timer = useRef<number | null>(null)

  useEffect(() => {
    let vivo = true
    const carregar = async () => {
      try {
        const r = await fetch(`${SITE}/api/play/downloads`, { cache: 'no-store' })
        const d = (await r.json()) as Downloads
        if (!vivo) return
        if (!d.ok) throw new Error('resposta')
        setDados(d)
        setErro(null)
      } catch {
        if (!vivo) return
        if (!IN_APP) setDados(EXEMPLO)
        else setErro('Sem conexão com o site da Eucatur agora.')
      }
    }
    void carregar()
    timer.current = window.setInterval(() => void carregar(), 60000)
    return () => {
      vivo = false
      if (timer.current) window.clearInterval(timer.current)
    }
  }, [])

  const abrir = (url: string | null) => {
    if (url) void call<void>('eucatur_abrir_link', { url }).catch(() => {})
  }

  const apps = PROGRAMAS.map((p) => ({ ...p, v: dados?.apps?.[p.chave] })).filter((p) => p.v)

  return (
    <section className="cp-srv" aria-label="Downloads e mods">
      <div className="cp-srv-head">
        <div className="cp-srv-flag">Downloads</div>
        <h1>Downloads e mods</h1>
        <p>Os programas da Eucatur e os mods de cada servidor. Os links abrem só para baixar o arquivo.</p>
      </div>

      {erro && <div className="cp-srv-note cp-srv-bad">{erro}</div>}
      {!dados && !erro && <div className="cp-srv-note">Carregando…</div>}

      {apps.length > 0 && <div className="cp-srv-group">Programas da Eucatur</div>}
      <div className="cp-dl-tiles">
        {apps.map((p) => (
          <button key={p.chave} type="button" className="cp-dl-tile" onClick={() => abrir(p.v?.url ?? null)}>
            <span className="ic">{p.ic}</span>
            <b>
              {p.nome} {p.v?.versao ?? ''}
            </b>
            <span>{p.txt}</span>
          </button>
        ))}
      </div>

      {dados && dados.servidores.length > 0 && <div className="cp-srv-group">Mods dos servidores</div>}
      {dados?.servidores.map((s) => (
        <article key={s.nome} className="cp-dl-box">
          <h2>{s.nome}</h2>
          {s.mapa && <p className="cp-dl-map">Mapa: {s.mapa}</p>}
          {s.mods.length > 0 && (
            <div className="cp-dl-mods">
              {s.mods.map((m, i) =>
                m.url ? (
                  <button key={`${m.nome}-${i}`} type="button" className="cp-dl-bt" onClick={() => abrir(m.url)}>
                    ⬇ {m.nome}
                  </button>
                ) : (
                  <span key={`${m.nome}-${i}`} className="cp-dl-bt estatico">
                    {m.nome}
                  </span>
                ),
              )}
            </div>
          )}
          {s.comoEntrar && (
            <div className="cp-dl-how">
              <button type="button" className="cp-dl-how-head" onClick={() => setAberto(aberto === s.nome ? null : s.nome)}>
                Como entrar
                <span>{aberto === s.nome ? '−' : '+'}</span>
              </button>
              {aberto === s.nome && <div className="cp-dl-how-body">{s.comoEntrar}</div>}
            </div>
          )}
        </article>
      ))}

      {dados && dados.servidores.length === 0 && apps.length === 0 && (
        <div className="cp-srv-note">Nada cadastrado ainda.</div>
      )}
    </section>
  )
}
