import { type MutableRefObject, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { apiComToken, useEucaturAuth } from '../eucaturAuth'
import type { EucaturId } from './EucaturPane'

/**
 * Eucatur Play (dez/2026): the EucaturBank screen, native. Shows saldo, the month's in/out, caixinhas, the 14-day
 * saldo line and the extrato (by token), and does Pix — transferir, cobrar, pagar código. The account can be
 * protected by an optional senha (PIN): when set, the app asks for it to open the bank and to confirm any money
 * move; the PIN is checked on the server and only its hash is stored. Owner 2026-12-20: tudo nativo dentro do app.
 */

type Mov = {
  id: number
  tipo: 'credito' | 'debito'
  rotulo: string
  valor: number
  descricao: string
  em: number
}
type Caixinha = { nome: string; saldo: number; meta: number; icone: string }
type Banco = {
  ok: boolean
  temPin?: boolean
  bloqueado?: boolean
  segundos?: number
  erro?: string
  temSteam?: boolean
  temConta?: boolean
  chave?: string
  saldo?: number
  mes?: { entradas: number; saidas: number }
  guardado?: number
  caixinhas?: Caixinha[]
  saldoDias?: { dia: string; saldo: number }[]
  extrato?: Mov[]
}
type OpResp = { ok?: boolean; erro?: string; pinErrado?: boolean; bloqueado?: boolean; msg?: string; codigo?: string; valor?: number; nome?: string; chave?: string; descricao?: string }
type Aba = null | 'transferir' | 'cobrar' | 'pagar' | 'senha'

const CX_IC: Record<string, string> = { cofre: '🐷', caminhao: '🚚', onibus: '🚌', casa: '🏠', ferramenta: '🔧', viagem: '✈️', presente: '🎁' }
const fmt = (v: number) => Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const comSinal = (v: number) => `${v < 0 ? '−' : '+'} R$ ${fmt(v)}`
const mascara = (k: string) => (/^\d{17}$/.test(k) ? `${k.slice(0, 4)} •••• •••• ${k.slice(-5)}` : k)
const quando = (ms: number) => new Date(ms).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

function Linha({ pts }: { pts: number[] }) {
  if (pts.length < 2) return null
  const min = Math.min(...pts)
  const max = Math.max(...pts)
  const span = max - min || 1
  const W = 280
  const H = 56
  const d = pts
    .map((p, i) => {
      const x = (i / (pts.length - 1)) * W
      const y = H - ((p - min) / span) * (H - 6) - 3
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')
  return (
    <svg className="cp-bank-spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      <path d={`${d} L${W},${H} L0,${H} Z`} className="area" />
      <path d={d} className="ln" />
    </svg>
  )
}

export function EucaturBank({ abrir }: { abrir?: (id: EucaturId) => void }) {
  const { estado, entrar } = useEucaturAuth()
  const [b, setB] = useState<Banco | null>(null)
  const [fase, setFase] = useState<'carregando' | 'travado' | 'aberto'>('carregando')
  const [ver, setVer] = useState(true)
  const [aba, setAba] = useState<Aba>(null)
  const [copiado, setCopiado] = useState(false)
  const [travaErro, setTravaErro] = useState<string | null>(null)
  const [pinDigitado, setPinDigitado] = useState('')
  const pinRef = useRef('')

  const carregar = useCallback(async () => {
    const { data } = await apiComToken<Banco>('/api/play/banco', pinRef.current ? { pin: pinRef.current } : {})
    if (!data.ok) return
    if (data.bloqueado) {
      pinRef.current = ''
      setB({ ok: true, temPin: true })
      setFase('travado')
      return
    }
    setB(data)
    setFase('aberto')
  }, [])

  useEffect(() => {
    if (estado.kind !== 'dentro') {
      setB(null)
      setFase('carregando')
      return
    }
    void carregar()
  }, [estado.kind, carregar])

  const destravar = async () => {
    setTravaErro(null)
    const { data } = await apiComToken<Banco>('/api/play/banco', { pin: pinDigitado })
    if (data.bloqueado) {
      setTravaErro(data.erro ?? 'PIN incorreto.')
      return
    }
    if (data.ok) {
      pinRef.current = pinDigitado
      setPinDigitado('')
      setB(data)
      setFase('aberto')
    }
  }

  // uma operação de dinheiro: manda o PIN guardado (se houver). Se o PIN mudou/foi removido, re-tranca.
  const op = useCallback(
    async (path: string, extra: Record<string, unknown>): Promise<OpResp | null> => {
      const { data } = await apiComToken<OpResp>(path, { ...(pinRef.current ? { pin: pinRef.current } : {}), ...extra })
      if (data.pinErrado && !data.bloqueado) {
        pinRef.current = ''
        setFase('travado')
        return null
      }
      return data
    },
    [],
  )

  const pts = useMemo(() => (b?.saldoDias ?? []).map((d) => d.saldo), [b])
  const oculta = (txt: string) => (ver ? txt : '•••••')
  const copiar = (t: string) => {
    void navigator.clipboard?.writeText(t)
    setCopiado(true)
    setTimeout(() => setCopiado(false), 1500)
  }

  if (estado.kind !== 'dentro') {
    return (
      <section className="cp-srv cp-bank" aria-label="EucaturBank">
        <Cab abrir={abrir} />
        <div className="cp-perfil-login">
          <p>Entre com o seu Discord para ver sua conta. O login acontece numa janela aqui dentro do app.</p>
          {estado.kind === 'codigo' && <div className="cod">{estado.codigo}</div>}
          {estado.kind === 'erro' && <div className="cp-srv-note cp-srv-bad">{estado.motivo}</div>}
          <button type="button" className="cp-perfil-discord" onClick={() => void entrar()}>Entrar com Discord</button>
        </div>
      </section>
    )
  }

  if (fase === 'travado') {
    return (
      <section className="cp-srv cp-bank" aria-label="EucaturBank">
        <Cab abrir={abrir} />
        <div className="cp-bank-trava">
          <div className="cad">🔒</div>
          <h2>Banco protegido</h2>
          <p>Digite o seu PIN para abrir o EucaturBank.</p>
          <input
            className="cp-bank-pin"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            maxLength={8}
            value={pinDigitado}
            onChange={(e) => setPinDigitado(e.target.value.replace(/\D/g, ''))}
            onKeyDown={(e) => e.key === 'Enter' && pinDigitado.length >= 4 && void destravar()}
            placeholder="••••"
          />
          {travaErro && <div className="cp-srv-note cp-srv-bad">{travaErro}</div>}
          <button type="button" className="cp-perfil-discord" disabled={pinDigitado.length < 4} onClick={() => void destravar()}>Abrir</button>
        </div>
      </section>
    )
  }

  if (fase === 'carregando' || !b) {
    return (
      <section className="cp-srv cp-bank" aria-label="EucaturBank">
        <Cab abrir={abrir} />
        <div className="cp-srv-note">Carregando…</div>
      </section>
    )
  }

  if (b.temSteam === false) {
    return (
      <section className="cp-srv cp-bank" aria-label="EucaturBank">
        <Cab abrir={abrir} />
        <div className="cp-srv-note">Vincule sua conta Steam no painel da comunidade para abrir sua conta do EucaturBank.</div>
      </section>
    )
  }
  if (b.temConta === false) {
    return (
      <section className="cp-srv cp-bank" aria-label="EucaturBank">
        <Cab abrir={abrir} />
        <div className="cp-srv-note">Sua conta do EucaturBank ainda não foi criada. Faça uma viagem para começar.</div>
      </section>
    )
  }

  return (
    <section className="cp-srv cp-bank" aria-label="EucaturBank">
      <Cab abrir={abrir} />

      <div className="cp-bank-saldo">
        <div className="top">
          <span>Saldo em conta</span>
          <button type="button" className="olho" onClick={() => setVer((v) => !v)} aria-label={ver ? 'Esconder' : 'Mostrar'}>{ver ? '🙈' : '👁️'}</button>
        </div>
        <div className="val">{ver ? `R$ ${fmt(b.saldo ?? 0)}` : 'R$ •••••'}</div>
        <Linha pts={pts} />
        <div className="chave" onClick={() => b.chave && copiar(b.chave)} role="button" tabIndex={0}>
          <span>Chave Pix · {b.chave ? mascara(b.chave) : '—'}</span>
          <b>{copiado ? 'copiado!' : 'copiar'}</b>
        </div>
      </div>

      <div className="cp-bank-acoes">
        <button type="button" onClick={() => setAba('transferir')}><span>↗</span>Transferir</button>
        <button type="button" onClick={() => setAba('cobrar')}><span>▦</span>Cobrar</button>
        <button type="button" onClick={() => setAba('pagar')}><span>↓</span>Pagar código</button>
        <button type="button" onClick={() => setAba('senha')}><span>{b.temPin ? '🔒' : '🔓'}</span>Senha</button>
      </div>

      {aba && (
        <Painel titulo={TITULOS[aba]} fechar={() => setAba(null)}>
          {aba === 'transferir' && <Transferir op={op} aoFim={() => { setAba(null); void carregar() }} />}
          {aba === 'cobrar' && <Cobrar op={op} copiar={copiar} />}
          {aba === 'pagar' && <Pagar op={op} aoFim={() => { setAba(null); void carregar() }} />}
          {aba === 'senha' && <Senha temPin={!!b.temPin} op={op} pinRef={pinRef} aoFim={() => { setAba(null); void carregar() }} />}
        </Painel>
      )}

      <div className="cp-bank-mes">
        <div className="e"><span>Entrou no mês</span><b>{oculta(`R$ ${fmt(b.mes?.entradas ?? 0)}`)}</b></div>
        <div className="s"><span>Saiu no mês</span><b>{oculta(`R$ ${fmt(b.mes?.saidas ?? 0)}`)}</b></div>
      </div>

      {b.caixinhas && b.caixinhas.length > 0 && (
        <div className="cp-bank-bloco">
          <h2>Caixinhas · guardado {oculta(`R$ ${fmt(b.guardado ?? 0)}`)}</h2>
          <ul className="cp-bank-cx">
            {b.caixinhas.map((c, i) => {
              const pct = c.meta > 0 ? Math.min(100, Math.round((c.saldo / c.meta) * 100)) : 0
              return (
                <li key={i}>
                  <span className="ic">{CX_IC[c.icone] ?? '🐷'}</span>
                  <div className="info">
                    <div className="n"><b>{c.nome}</b><span>{oculta(`R$ ${fmt(c.saldo)}`)}</span></div>
                    {c.meta > 0 && <div className="barra"><i style={{ width: `${pct}%` }} /></div>}
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      )}

      <div className="cp-bank-bloco">
        <h2>Extrato</h2>
        {b.extrato && b.extrato.length > 0 ? (
          <ul className="cp-bank-ext">
            {b.extrato.map((m) => (
              <li key={m.id}>
                <span className={`pt ${m.tipo}`} aria-hidden="true">{m.tipo === 'credito' ? '↙' : '↗'}</span>
                <div className="meio"><b>{m.rotulo}</b><span>{m.descricao || quando(m.em)}</span></div>
                <div className="dir"><b className={m.tipo}>{oculta(comSinal(m.tipo === 'credito' ? m.valor : -m.valor))}</b><span>{quando(m.em)}</span></div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="cp-srv-note">Sem movimentações ainda.</div>
        )}
      </div>
    </section>
  )
}

const TITULOS: Record<Exclude<Aba, null>, string> = { transferir: 'Transferir com Pix', cobrar: 'Cobrar com Pix', pagar: 'Pagar um código', senha: 'Senha do banco' }

function Cab({ abrir }: { abrir?: (id: EucaturId) => void }) {
  return (
    <div className="cp-srv-head">
      <div className="cp-srv-flag">
        {abrir && <button type="button" className="cp-voltar" onClick={() => abrir('perfil')}>‹ Meu perfil</button>}
        EucaturBank
      </div>
      <h1>Seu banco da estrada</h1>
      <p>Saldo, Pix, caixinhas e extrato — aqui dentro do app.</p>
    </div>
  )
}

function Painel({ titulo, fechar, children }: { titulo: string; fechar: () => void; children: ReactNode }) {
  return (
    <div className="cp-bank-painel">
      <div className="ph"><b>{titulo}</b><button type="button" onClick={fechar} aria-label="Fechar">✕</button></div>
      {children}
    </div>
  )
}

function Aviso({ r }: { r: OpResp | null }) {
  if (!r || r.ok) return null
  return <div className="cp-srv-note cp-srv-bad">{r.erro ?? 'Não deu certo.'}</div>
}

function Transferir({ op, aoFim }: { op: (p: string, e: Record<string, unknown>) => Promise<OpResp | null>; aoFim: () => void }) {
  const [chave, setChave] = useState('')
  const [valor, setValor] = useState('')
  const [descricao, setDescricao] = useState('')
  const [r, setR] = useState<OpResp | null>(null)
  const [enviando, setEnviando] = useState(false)
  const enviar = async () => {
    setEnviando(true)
    const res = await op('/api/play/banco/pix', { chave: chave.trim(), valor, descricao: descricao.trim() })
    setEnviando(false)
    setR(res)
    if (res?.ok) setTimeout(aoFim, 900)
  }
  return (
    <div className="cp-bank-form">
      <p className="dica">A chave é o Steam ID (17 dígitos) de quem recebe, ou EUCATUR para a empresa.</p>
      <label>Chave Pix<input value={chave} onChange={(e) => setChave(e.target.value)} placeholder="7656119…" maxLength={20} /></label>
      <label>Valor (R$)<input value={valor} onChange={(e) => setValor(e.target.value)} inputMode="decimal" placeholder="0,00" /></label>
      <label>Mensagem (opcional)<input value={descricao} onChange={(e) => setDescricao(e.target.value)} maxLength={100} /></label>
      <Aviso r={r} />
      {r?.ok && <div className="cp-srv-note cp-srv-ok">{r.msg ?? 'Enviado!'}</div>}
      <button type="button" className="cp-bank-ok" disabled={enviando || !chave.trim() || !valor} onClick={() => void enviar()}>{enviando ? 'Enviando…' : 'Transferir'}</button>
    </div>
  )
}

function Cobrar({ op, copiar }: { op: (p: string, e: Record<string, unknown>) => Promise<OpResp | null>; copiar: (t: string) => void }) {
  const [valor, setValor] = useState('')
  const [descricao, setDescricao] = useState('')
  const [r, setR] = useState<OpResp | null>(null)
  const gerar = async () => setR(await op('/api/play/banco/cobranca', { valor, descricao: descricao.trim() }))
  return (
    <div className="cp-bank-form">
      <p className="dica">Gera um código "copia e cola". Quem for pagar cola em Pagar código. Deixe o valor em branco para quem paga escolher.</p>
      <label>Valor (R$, opcional)<input value={valor} onChange={(e) => setValor(e.target.value)} inputMode="decimal" placeholder="0,00" /></label>
      <label>Descrição (opcional)<input value={descricao} onChange={(e) => setDescricao(e.target.value)} maxLength={60} /></label>
      <Aviso r={r} />
      {r?.ok && r.codigo && (
        <div className="cp-bank-codigo">
          <code>{r.codigo}</code>
          <button type="button" onClick={() => copiar(r.codigo!)}>Copiar código</button>
        </div>
      )}
      <button type="button" className="cp-bank-ok" onClick={() => void gerar()}>Gerar código</button>
    </div>
  )
}

function Pagar({ op, aoFim }: { op: (p: string, e: Record<string, unknown>) => Promise<OpResp | null>; aoFim: () => void }) {
  const [codigo, setCodigo] = useState('')
  const [lido, setLido] = useState<OpResp | null>(null)
  const [valor, setValor] = useState('')
  const [r, setR] = useState<OpResp | null>(null)
  const [enviando, setEnviando] = useState(false)
  const ler = async () => {
    const res = await op('/api/play/banco/cobranca/ler', { codigo: codigo.trim() })
    setLido(res)
    if (res?.ok && res.valor) setValor(String(res.valor).replace('.', ','))
  }
  const pagar = async () => {
    if (!lido?.chave) return
    setEnviando(true)
    const res = await op('/api/play/banco/pix', { chave: lido.chave, valor, descricao: lido.descricao || 'Pix (código)' })
    setEnviando(false)
    setR(res)
    if (res?.ok) setTimeout(aoFim, 900)
  }
  if (!lido?.ok) {
    return (
      <div className="cp-bank-form">
        <label>Código da cobrança<input value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="EUCPIX1…" /></label>
        <Aviso r={lido} />
        <button type="button" className="cp-bank-ok" disabled={!codigo.trim()} onClick={() => void ler()}>Continuar</button>
      </div>
    )
  }
  return (
    <div className="cp-bank-form">
      <div className="cp-bank-conf">
        <div><span>Para</span><b>{lido.nome}</b></div>
        {lido.descricao && <div><span>Descrição</span><b>{lido.descricao}</b></div>}
      </div>
      <label>Valor (R$)<input value={valor} onChange={(e) => setValor(e.target.value)} inputMode="decimal" placeholder="0,00" disabled={!!lido.valor} /></label>
      <Aviso r={r} />
      {r?.ok && <div className="cp-srv-note cp-srv-ok">{r.msg ?? 'Pago!'}</div>}
      <button type="button" className="cp-bank-ok" disabled={enviando || !valor} onClick={() => void pagar()}>{enviando ? 'Pagando…' : 'Pagar'}</button>
    </div>
  )
}

function Senha({ temPin, op, pinRef, aoFim }: { temPin: boolean; op: (p: string, e: Record<string, unknown>) => Promise<OpResp | null>; pinRef: MutableRefObject<string>; aoFim: () => void }) {
  const [modo, setModo] = useState<'criar' | 'trocar' | 'remover'>(temPin ? 'trocar' : 'criar')
  const [pinAntigo, setPinAntigo] = useState('')
  const [pin, setPin] = useState('')
  const [pin2, setPin2] = useState('')
  const [r, setR] = useState<OpResp | null>(null)
  const limpar = (v: string) => v.replace(/\D/g, '')
  const salvar = async () => {
    if (modo === 'remover') {
      const res = await op('/api/play/banco/pin/remover', { pin: pinAntigo })
      setR(res)
      if (res?.ok) { pinRef.current = ''; setTimeout(aoFim, 700) }
      return
    }
    if (pin.length < 4) { setR({ ok: false, erro: 'O PIN deve ter de 4 a 8 números.' }); return }
    if (pin !== pin2) { setR({ ok: false, erro: 'Os dois PINs não batem.' }); return }
    const res = await op('/api/play/banco/pin/definir', modo === 'trocar' ? { pin, pinAntigo } : { pin })
    setR(res)
    if (res?.ok) { pinRef.current = pin; setTimeout(aoFim, 700) }
  }
  return (
    <div className="cp-bank-form">
      {temPin ? (
        <div className="cp-bank-tabs">
          <button type="button" className={modo === 'trocar' ? 'on' : ''} onClick={() => setModo('trocar')}>Trocar</button>
          <button type="button" className={modo === 'remover' ? 'on' : ''} onClick={() => setModo('remover')}>Remover</button>
        </div>
      ) : (
        <p className="dica">Crie um PIN de 4 a 8 números. Ele será pedido para abrir o banco e confirmar Pix.</p>
      )}
      {(modo === 'trocar' || modo === 'remover') && (
        <label>PIN atual<input type="password" inputMode="numeric" maxLength={8} value={pinAntigo} onChange={(e) => setPinAntigo(limpar(e.target.value))} placeholder="••••" /></label>
      )}
      {modo !== 'remover' && (
        <>
          <label>{modo === 'trocar' ? 'Novo PIN' : 'PIN'}<input type="password" inputMode="numeric" maxLength={8} value={pin} onChange={(e) => setPin(limpar(e.target.value))} placeholder="••••" /></label>
          <label>Repita o PIN<input type="password" inputMode="numeric" maxLength={8} value={pin2} onChange={(e) => setPin2(limpar(e.target.value))} placeholder="••••" /></label>
        </>
      )}
      <Aviso r={r} />
      {r?.ok && <div className="cp-srv-note cp-srv-ok">Pronto!</div>}
      <button type="button" className="cp-bank-ok" onClick={() => void salvar()}>{modo === 'remover' ? 'Remover senha' : modo === 'trocar' ? 'Trocar senha' : 'Criar senha'}</button>
    </div>
  )
}
