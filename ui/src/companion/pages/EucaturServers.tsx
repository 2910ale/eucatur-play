import { useEffect, useRef, useState } from 'react'
import { call, IN_APP } from '../bridge'

/**
 * Eucatur Play (dez/2026): the Servidores screen, native — no frame, no browser. It reads the community's
 * servers live from the site's JSON (`/api/play/painel`: the same `painel()` the central's page uses — online,
 * players, seats, ping, the day's peak, the drivers' names, and the mods each server asks for), shows them as
 * the approved "Vitrine" cards, checks them against the player's own profile's mods (`eucatur_meus_mods`), and
 * enters by copying the search ID and opening the game (`eucatur_abrir_jogo`), the community's servers already
 * sitting in Comboio → Favoritos (companion/favoritos.ts). Owner 2026-12-20: "uma nova interface completa
 * dentro do app".
 */

/** The site (a local copy in the browser preview: `?site=http://localhost:4103`). */
const SITE = (!IN_APP && new URLSearchParams(location.search).get('site')) || 'https://telemetria.comunidadeucatur.top'

type ModExigido = { pacote: string | null; nome: string }
type Exigidos = {
  fonte: string
  mapa: string | null
  mods: ModExigido[]
  dlcs: string[]
  links: { nome: string; url: string | null }[]
}
export type Servidor = {
  id: number
  nome: string
  grupo: string
  idBusca: string | null
  mapa: string | null
  comoEntrar: string | null
  online: boolean | null
  jogadores: number
  max: number
  pico: number
  senha: boolean
  nomes: { nome: string; desde: number }[] | null
  atualizadoEm: number | null
  erro: string | null
  exigidos: Exigidos
}
type Painel = { ok: boolean; servidores: Servidor[]; em: number }

type ModDoPerfil = { pacote: string; nome: string }
type Perfil = { nome: string; mapa: string; jogadoEm: number | null; selecionado: boolean; mods: ModDoPerfil[] }
type MeusMods = { jogoAberto: boolean; perfis: Perfil[] }

/** Brazil or Europe, from the map's name (the server's own, or the one read from server_packages.sii). */
function regiao(s: Servidor): { flag: string; nome: string; cls: 'br' | 'eu' | 'na' } {
  const m = `${s.mapa ?? ''} ${s.exigidos.mapa ?? ''}`.toLowerCase()
  if (/promods|europe|europa/.test(m)) return { flag: '🇪🇺', nome: 'Europa', cls: 'eu' }
  if (/brasil|brazil|rodonitcho|\brbr\b|eaa/.test(m)) return { flag: '🇧🇷', nome: 'Brasil', cls: 'br' }
  return { flag: '🌐', nome: '—', cls: 'na' }
}

/** The player's mods against a server's: what the server asks for and the profile doesn't have (by package). */
function conferir(s: Servidor, meus: MeusMods | null): { faltam: ModExigido[]; checado: boolean } {
  const perfil = meus?.perfis.find((p) => p.selecionado) ?? meus?.perfis[0] ?? null
  if (!perfil) return { faltam: [], checado: false }
  const tem = new Set(perfil.mods.map((m) => m.pacote))
  const faltam = s.exigidos.mods.filter((m) => m.pacote && !tem.has(m.pacote))
  return { faltam, checado: true }
}

/** Sample servers so the page can be seen in a plain browser (no app, no site). */
const EXEMPLO: Servidor[] = [
  {
    id: 1, nome: 'BR1-SP', grupo: 'nosso', idBusca: '85568392937039619/101', mapa: 'Brasil Total + Rodonitcho',
    comoEntrar: null, online: true, jogadores: 12, max: 128, pico: 34, senha: false,
    nomes: [{ nome: 'SP CHEFE', desde: 0 }, { nome: 'VLBR', desde: 0 }, { nome: 'LEONEL', desde: 0 }],
    atualizadoEm: Date.now(), erro: null,
    exigidos: { fonte: 'servidor', mapa: 'Brasil', dlcs: [], links: [], mods: [{ pacote: 'rodonitcho', nome: 'Rodonitcho Mods BR' }, { pacote: 'eaa', nome: 'Mapa EAA + Brasil' }] },
  },
  {
    id: 2, nome: 'BR2-SP', grupo: 'nosso', idBusca: '85568392937039620/101', mapa: 'Brasil Total + Rodonitcho',
    comoEntrar: null, online: false, jogadores: 0, max: 128, pico: 18, senha: false,
    nomes: [], atualizadoEm: Date.now(), erro: null,
    exigidos: { fonte: 'servidor', mapa: 'Brasil', dlcs: [], links: [], mods: [{ pacote: 'rodonitcho', nome: 'Rodonitcho Mods BR' }] },
  },
]

export function EucaturServers() {
  const [servidores, setServidores] = useState<Servidor[] | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [meus, setMeus] = useState<MeusMods | null>(null)
  const [aberto, setAberto] = useState<number | null>(null)
  const [busca, setBusca] = useState('')
  const [filtro, setFiltro] = useState<'todos' | 'online' | 'livre'>('todos')
  const [entrando, setEntrando] = useState<number | null>(null)
  const [entrou, setEntrou] = useState<number | null>(null)
  const timer = useRef<number | null>(null)

  // The servers, now and every 30 s while the page is up.
  useEffect(() => {
    let vivo = true
    const carregar = async () => {
      try {
        const r = await fetch(`${SITE}/api/play/painel`, { cache: 'no-store' })
        const d = (await r.json()) as Painel
        if (!vivo) return
        if (!d.ok || !Array.isArray(d.servidores)) throw new Error('resposta')
        setServidores(d.servidores)
        setErro(null)
      } catch {
        if (!vivo) return
        // In a plain browser (developing the page) the site isn't reachable: show the sample.
        if (!IN_APP) {
          setServidores(EXEMPLO)
          setErro(null)
        } else {
          setErro('Sem conexão com o site da Eucatur agora.')
        }
      }
    }
    void carregar()
    timer.current = window.setInterval(() => void carregar(), 30000)
    return () => {
      vivo = false
      if (timer.current) window.clearInterval(timer.current)
    }
  }, [])

  // The player's profiles/mods, once, to check each server against.
  useEffect(() => {
    let vivo = true
    call<MeusMods>('eucatur_meus_mods')
      .then((m) => vivo && setMeus(m))
      .catch(() => {})
    return () => {
      vivo = false
    }
  }, [])

  const conectar = async (s: Servidor) => {
    setEntrando(s.id)
    try {
      if (s.idBusca) {
        try {
          await navigator.clipboard.writeText(s.idBusca)
        } catch {
          // Clipboard refused: the game's favourites still have the server.
        }
      }
      await call<boolean>('eucatur_abrir_jogo').catch(() => false)
      setEntrou(s.id)
    } finally {
      setEntrando(null)
    }
  }

  const lista = (servidores ?? [])
    .filter((s) => {
      const q = busca.trim().toLowerCase()
      if (q && !(s.nome.toLowerCase().includes(q) || (s.mapa ?? '').toLowerCase().includes(q))) return false
      if (filtro === 'online' && !(s.jogadores > 0)) return false
      if (filtro === 'livre' && s.jogadores >= s.max && s.max > 0) return false
      return true
    })
    .sort((a, b) => Number(b.online) - Number(a.online) || b.jogadores - a.jogadores)

  const nossos = lista.filter((s) => s.grupo === 'nosso')
  const externos = lista.filter((s) => s.grupo !== 'nosso')
  const online = (servidores ?? []).reduce((n, s) => n + (s.jogadores || 0), 0)

  return (
    <section className="cp-srv" aria-label="Servidores">
      <div className="cp-srv-head">
        <div className="cp-srv-flag">Servidores</div>
        <h1>Entrar num comboio</h1>
        <p>Entre num comboio da comunidade direto por aqui — sem abrir o menu do jogo, sem navegador.</p>
      </div>

      <div className="cp-srv-tools">
        <label className="cp-srv-search">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
            <circle cx="11" cy="11" r="7" />
            <path d="M21 21l-4.3-4.3" />
          </svg>
          <input value={busca} placeholder="Procurar servidor, mapa…" onChange={(e) => setBusca(e.target.value)} />
        </label>
        <span className="cp-srv-live">{online} online</span>
      </div>
      <div className="cp-srv-chips">
        {(['todos', 'online', 'livre'] as const).map((f) => (
          <button key={f} type="button" aria-pressed={filtro === f} onClick={() => setFiltro(f)}>
            {f === 'todos' ? 'Todos' : f === 'online' ? 'Com gente' : 'Com vaga'}
          </button>
        ))}
      </div>

      {erro && <div className="cp-srv-note cp-srv-bad">{erro}</div>}
      {!servidores && !erro && <div className="cp-srv-note">Carregando servidores…</div>}

      {nossos.length > 0 && <div className="cp-srv-group">Servidores da comunidade</div>}
      {nossos.map((s) => (
        <ServerCard
          key={s.id}
          s={s}
          meus={meus}
          aberto={aberto === s.id}
          onToggle={() => setAberto(aberto === s.id ? null : s.id)}
          onConectar={() => void conectar(s)}
          entrando={entrando === s.id}
          entrou={entrou === s.id}
        />
      ))}

      {externos.length > 0 && <div className="cp-srv-group">Outros servidores</div>}
      {externos.map((s) => (
        <ServerCard
          key={s.id}
          s={s}
          meus={meus}
          aberto={aberto === s.id}
          onToggle={() => setAberto(aberto === s.id ? null : s.id)}
          onConectar={() => void conectar(s)}
          entrando={entrando === s.id}
          entrou={entrou === s.id}
        />
      ))}

      {servidores && lista.length === 0 && <div className="cp-srv-note">Nenhum servidor encontrado.</div>}

      <div className="cp-srv-foot">
        O “Conectar” confere seus mods, abre o jogo e copia o ID do servidor. Os servidores da comunidade já ficam
        em Comboio → Favoritos. Nada abre no navegador.
      </div>
    </section>
  )
}

function ServerCard({
  s,
  meus,
  aberto,
  onToggle,
  onConectar,
  entrando,
  entrou,
}: {
  s: Servidor
  meus: MeusMods | null
  aberto: boolean
  onToggle: () => void
  onConectar: () => void
  entrando: boolean
  entrou: boolean
}) {
  const r = regiao(s)
  const { faltam, checado } = conferir(s, meus)
  const vazio = !(s.jogadores > 0)
  return (
    <article className={`cp-srv-card${aberto ? ' aberto' : ''}`} data-reg={r.cls}>
      <button type="button" className="cp-srv-banner" onClick={onToggle} aria-expanded={aberto}>
        <span className="cp-srv-tags">
          <span className="cp-srv-badge">{s.grupo === 'nosso' ? 'Nosso' : 'Externo'}</span>
          {s.online === false ? (
            <span className="cp-srv-tag">offline</span>
          ) : vazio ? (
            <span className="cp-srv-tag">vazio agora</span>
          ) : (
            <span className="cp-srv-tag live">● {s.jogadores} online</span>
          )}
          {checado &&
            (faltam.length ? (
              <span className="cp-srv-tag warn">faltam {faltam.length} mods</span>
            ) : (
              <span className="cp-srv-tag ok">mods ok</span>
            ))}
          {s.senha && <span className="cp-srv-tag">🔒 com senha</span>}
        </span>
        <span className="cp-srv-name">
          {r.flag} {s.nome}
        </span>
      </button>

      <div className="cp-srv-stats" onClick={onToggle}>
        <div>
          <span className="k">Online</span>
          <b>{s.max ? `${s.jogadores}/${s.max}` : s.jogadores}</b>
        </div>
        <div>
          <span className="k">Pico hoje</span>
          <b>{s.pico}</b>
        </div>
        <div className="mp">
          <span className="k">Mapa</span>
          <b>{s.mapa ?? s.exigidos.mapa ?? '—'}</b>
        </div>
        <svg className="cp-srv-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden>
          <path d="M6 9l6 6 6-6" />
        </svg>
      </div>

      {aberto && (
        <div className="cp-srv-body">
          <div className="cp-srv-grid">
            <div>
              <span className="k">Região</span>
              <b>
                {r.flag} {r.nome}
              </b>
            </div>
            <div>
              <span className="k">Situação</span>
              <b>{s.online === false ? 'Offline' : s.online ? 'No ar' : '—'}</b>
            </div>
          </div>

          <div className="cp-srv-sub">Pilotos online{s.nomes ? ` · ${s.nomes.length}` : ''}</div>
          <div className="cp-srv-pilots">
            {s.nomes && s.nomes.length > 0 ? (
              s.nomes.map((p) => (
                <span key={p.nome} className="cp-srv-pilot">
                  {p.nome}
                </span>
              ))
            ) : (
              <span className="cp-srv-dim">
                {s.grupo === 'nosso' ? 'Ninguém dirigindo agora — seja o primeiro.' : 'Nomes não disponíveis neste servidor.'}
              </span>
            )}
          </div>

          <div className="cp-srv-sub">
            Mods
            {checado && (faltam.length ? ` · faltam ${faltam.length}` : ' · tudo certo')}
          </div>
          <div className="cp-srv-mods">
            {s.exigidos.mods.length === 0 && <span className="cp-srv-dim">Sem mods obrigatórios.</span>}
            {s.exigidos.mods.map((m, i) => {
              const falta = faltam.some((f) => f.pacote === m.pacote && f.nome === m.nome)
              return (
                <div key={`${m.pacote ?? m.nome}-${i}`} className="cp-srv-mod">
                  <span className={falta ? 'mno' : 'mok'}>{falta ? '•' : '✓'}</span>
                  <span className="mn">{m.nome}</span>
                  {falta && <span className="mget">instalar</span>}
                </div>
              )
            })}
          </div>

          <div className="cp-srv-actions">
            <button
              type="button"
              className={`cp-srv-go${entrou ? ' done' : ''}${entrando ? ' busy' : ''}`}
              onClick={onConectar}
              disabled={entrando}
            >
              {entrou ? '✓ Jogo aberto — cole o ID em Comboio → Entrar em sessão' : entrando ? 'Abrindo o jogo…' : 'Conectar'}
            </button>
          </div>
          {entrou && s.idBusca && <div className="cp-srv-dim cp-srv-idhint">ID copiado: {s.idBusca}</div>}
        </div>
      )}
    </article>
  )
}
