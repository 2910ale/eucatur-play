import { useCallback, useEffect, useRef, useState } from 'react'
import { apiComToken, useEucaturAuth } from '../eucaturAuth'

/**
 * Eucatur Play (dez/2026): the Criar linha screen, native — the driver builds a bus line (origin, stops,
 * time, difficulty, round trip) and the Bridge places it in the game, exactly as the site's page did. Same
 * data as the site, by the token (no browser): `/api/play/linhas/*`. Owner 2026-12-20.
 */

const DIFS: [string, string][] = [
  ['', 'Horário da linha do jogo'],
  ['facil', 'Fácil'],
  ['normal', 'Normal'],
  ['dificil', 'Difícil'],
]
const MAX_PARADAS = 12

type Cidade = { c: string; nome: string; linhas: number }
type Rodoviarias = {
  jogo: string
  perfil: string
  saveEm: number | null
  cidades: Cidade[]
  // site p111 / Ponte 0.81: o perfil que está sendo jogado e o aviso quando o F5 é de outro perfil ou ficou para trás
  perfilAtivo?: string | null
  aviso?: { tipo: string; texto: string } | null
} | null
type Salva = {
  id: string
  nome: string
  origem: string
  origemNome: string
  paradas: string[]
  paradasNomes: string[]
  opcoes?: string
  oficial?: boolean
}
type Pedido = {
  id: number
  origemNome: string
  paradasNomes: string[]
  status: string
  msg: string | null
  opcoes?: string
}
type Estado = { ok: boolean; rodoviarias: Rodoviarias; pedidos: Pedido[]; salvas: Salva[] }

const STATUS: Record<string, { txt: string; cls: string }> = {
  pendente: { txt: 'Aguardando a Ponte', cls: 'warn' },
  enviado: { txt: 'Enviando ao jogo', cls: 'warn' },
  ok: { txt: 'Pronto no jogo', cls: 'ok' },
  erro: { txt: 'Falhou', cls: 'bad' },
  expirado: { txt: 'Expirou (jogo/Ponte fechados)', cls: 'bad' },
}

export function EucaturLinhas() {
  const { estado: login, entrar } = useEucaturAuth()
  const [dados, setDados] = useState<Estado | null>(null)
  const [origem, setOrigem] = useState('')
  const [paradas, setParadas] = useState<string[]>([])
  const [add, setAdd] = useState('')
  const [hora, setHora] = useState('')
  const [dif, setDif] = useState('')
  const [volta, setVolta] = useState(false)
  const [nome, setNome] = useState('')
  const [editando, setEditando] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ t: string; erro: boolean } | null>(null)
  const timer = useRef<number | null>(null)

  const carregar = useCallback(async () => {
    const { data } = await apiComToken<Estado>('/api/play/linhas/estado')
    if (data.ok) setDados(data)
  }, [])

  useEffect(() => {
    if (login.kind !== 'dentro') {
      setDados(null)
      return
    }
    void carregar()
    timer.current = window.setInterval(() => void carregar(), 5000)
    return () => {
      if (timer.current) window.clearInterval(timer.current)
    }
  }, [login.kind, carregar])

  const cidades = dados?.rodoviarias?.cidades ?? []
  const nomeDe = (c: string) => cidades.find((x) => x.c === c)?.nome ?? c

  const addParada = () => {
    if (!add) return
    const ant = paradas.length ? paradas[paradas.length - 1] : origem
    if (add === ant) {
      setMsg({ t: 'Essa cidade já é a anterior.', erro: true })
      return
    }
    if (paradas.length >= MAX_PARADAS) {
      setMsg({ t: `No máximo ${MAX_PARADAS} paradas.`, erro: true })
      return
    }
    setParadas((p) => [...p, add])
    setAdd('')
    setMsg(null)
  }
  const mover = (i: number, d: number) =>
    setParadas((p) => {
      const n = [...p]
      const j = i + d
      if (j < 0 || j >= n.length) return p
      ;[n[i], n[j]] = [n[j], n[i]]
      return n
    })
  const tirar = (i: number) => setParadas((p) => p.filter((_, k) => k !== i))

  const limpar = () => {
    setOrigem('')
    setParadas([])
    setHora('')
    setDif('')
    setVolta(false)
    setNome('')
    setEditando(null)
  }

  const corpo = () => ({ origem, paradas, partida: hora || null, dificuldade: dif || null, volta, id: editando ?? undefined })

  const pedir = async () => {
    setMsg({ t: 'Enviando…', erro: false })
    const { data } = await apiComToken<{ ok: boolean; erro?: string; pedido?: { avisos?: string[] } }>('/api/play/linhas/pedir', corpo())
    if (data.ok) {
      setMsg({ t: 'Pedido enviado. Com o jogo e a Ponte abertos, fica pronto em segundos. ' + (data.pedido?.avisos?.join(' ') ?? ''), erro: false })
      void carregar()
    } else setMsg({ t: data.erro ?? 'Não deu certo.', erro: true })
  }
  const salvar = async () => {
    const { data } = await apiComToken<{ ok: boolean; erro?: string; salva?: Salva }>('/api/play/linhas/salvar', { ...corpo(), nome })
    if (data.ok && data.salva) {
      setEditando(data.salva.id)
      setNome(data.salva.nome)
      setMsg({ t: `Linha "${data.salva.nome}" salva.`, erro: false })
      void carregar()
    } else setMsg({ t: data.erro ?? 'Não deu certo.', erro: true })
  }
  const usar = async (id: string) => {
    const { data } = await apiComToken<{ ok: boolean; erro?: string }>('/api/play/linhas/usar', { id })
    setMsg({ t: data.ok ? 'Enviado ao jogo. Com a Ponte aberta, entra em segundos.' : data.erro ?? 'Não deu certo.', erro: !data.ok })
    void carregar()
  }
  const apagar = async (id: string) => {
    await apiComToken('/api/play/linhas/apagar', { id })
    if (editando === id) limpar()
    void carregar()
  }
  const editar = (s: Salva) => {
    setOrigem(s.origem)
    setParadas(s.paradas.filter((c) => cidades.some((x) => x.c === c)))
    setNome(s.nome)
    setEditando(s.id)
    setMsg(null)
  }

  if (login.kind !== 'dentro') {
    return (
      <section className="cp-srv" aria-label="Criar linha">
        <div className="cp-srv-head">
          <div className="cp-srv-flag">Criar linha</div>
          <h1>Criar linha de ônibus</h1>
          <p>Monte a linha (origem, paradas e destino) e a Ponte coloca no seu jogo.</p>
        </div>
        <div className="cp-perfil-login">
          <p>Entre com o seu Discord para criar linhas. O login acontece numa janela aqui dentro do app.</p>
          {login.kind === 'codigo' && <div className="cod">{login.codigo}</div>}
          {login.kind === 'erro' && <div className="cp-srv-note cp-srv-bad">{login.motivo}</div>}
          <button type="button" className="cp-perfil-discord" onClick={() => void entrar()}>Entrar com Discord</button>
        </div>
      </section>
    )
  }

  return (
    <section className="cp-srv cp-linhas" aria-label="Criar linha">
      <div className="cp-srv-head">
        <div className="cp-srv-flag">Criar linha</div>
        <h1>Criar linha de ônibus</h1>
        <p>Monte a linha (origem, paradas e destino) e a Ponte coloca no seu jogo.</p>
      </div>

      {!dados?.rodoviarias ? (
        <div className="cp-srv-note">
          Abra o ETS2 com a Ponte ligada para carregarmos as rodoviárias do seu save. Assim que ela sincronizar,
          as cidades aparecem aqui.
        </div>
      ) : (
        <>
          <div className="cp-srv-note cp-srv-ok cp-linhas-perfil">
            Rodoviárias do seu save{dados.rodoviarias.perfil ? <> (perfil <b>{dados.rodoviarias.perfil}</b>)</> : null}:{' '}
            <b>{cidades.length} cidades</b>
          </div>
          {dados.rodoviarias.aviso && <div className="cp-srv-note cp-linhas-aviso">⚠️ {dados.rodoviarias.aviso.texto}</div>}
          <div className="cp-linhas-card">
            <label className="campo">
              <span>Origem</span>
              <select value={origem} onChange={(e) => setOrigem(e.target.value)}>
                <option value="">Escolha a rodoviária…</option>
                {cidades.map((c) => (
                  <option key={c.c} value={c.c}>{c.nome}{c.linhas ? ` (${c.linhas})` : ''}</option>
                ))}
              </select>
            </label>

            <div className="cp-linhas-rota">
              <div className="ponto origem">🏁 {origem ? nomeDe(origem) : '—'}</div>
              {paradas.map((c, i) => (
                <div key={`${c}-${i}`} className="ponto">
                  <span>{i + 1}. {nomeDe(c)}</span>
                  <span className="bts">
                    <button type="button" onClick={() => mover(i, -1)} disabled={i === 0}>↑</button>
                    <button type="button" onClick={() => mover(i, 1)} disabled={i === paradas.length - 1}>↓</button>
                    <button type="button" onClick={() => tirar(i)}>✕</button>
                  </span>
                </div>
              ))}
            </div>

            <div className="cp-linhas-add">
              <select value={add} onChange={(e) => setAdd(e.target.value)}>
                <option value="">Adicionar parada / destino…</option>
                {cidades.map((c) => (
                  <option key={c.c} value={c.c}>{c.nome}</option>
                ))}
              </select>
              <button type="button" onClick={addParada}>+ Adicionar</button>
            </div>

            <div className="cp-linhas-ops">
              <label className="campo">
                <span>Saída (HH:MM)</span>
                <input value={hora} onChange={(e) => setHora(e.target.value)} placeholder="opcional" />
              </label>
              <label className="campo">
                <span>Dificuldade</span>
                <select value={dif} onChange={(e) => setDif(e.target.value)}>
                  {DIFS.map(([v, t]) => (
                    <option key={v} value={v}>{t}</option>
                  ))}
                </select>
              </label>
              <label className="campo volta">
                <input type="checkbox" checked={volta} onChange={(e) => setVolta(e.target.checked)} />
                <span>Criar a volta também</span>
              </label>
            </div>

            {msg && <div className={`cp-linhas-msg${msg.erro ? ' erro' : ''}`}>{msg.t}</div>}

            <div className="cp-linhas-acoes">
              <button type="button" className="cp-edit-save" onClick={() => void pedir()} disabled={!origem || !paradas.length}>
                🚌 Criar linha no jogo
              </button>
              <div className="salvar">
                <input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Nome para salvar" />
                <button type="button" onClick={() => void salvar()} disabled={!origem || !paradas.length || !nome.trim()}>
                  {editando ? 'Atualizar' : '💾 Salvar'}
                </button>
                {editando && <button type="button" className="limpar" onClick={limpar}>Nova</button>}
              </div>
            </div>
          </div>

          {(dados.salvas?.length ?? 0) > 0 && <div className="cp-srv-group">Linhas salvas</div>}
          {dados.salvas?.map((s) => (
            <div key={s.id} className="cp-linhas-salva">
              <div className="info">
                <b>{s.nome}{s.oficial ? ' ⭐' : ''}</b>
                <span>{s.origemNome} → {s.paradasNomes.join(' → ')}{s.opcoes ? ` · ${s.opcoes}` : ''}</span>
              </div>
              <div className="bts">
                <button type="button" className="usar" onClick={() => void usar(s.id)}>Usar</button>
                <button type="button" onClick={() => editar(s)}>Editar</button>
                <button type="button" onClick={() => void apagar(s.id)}>Apagar</button>
              </div>
            </div>
          ))}

          {(dados.pedidos?.length ?? 0) > 0 && <div className="cp-srv-group">Últimos pedidos</div>}
          {dados.pedidos?.map((p) => {
            const st = STATUS[p.status] ?? { txt: p.status, cls: '' }
            return (
              <div key={p.id} className="cp-linhas-pedido">
                <div className="info">
                  <b>{p.origemNome} → {p.paradasNomes.join(' → ')}</b>
                  {p.msg && <span>{p.msg}</span>}
                </div>
                <span className={`cp-srv-tag ${st.cls}`}>{st.txt}</span>
              </div>
            )
          })}
        </>
      )}
    </section>
  )
}
