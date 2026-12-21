import { useEffect, useMemo, useState } from 'react'
import { apiComToken, useEucaturAuth } from '../eucaturAuth'
import type { EucaturId } from './EucaturPane'

/**
 * Eucatur Play (dez/2026): the EucaturBank screen, native — the driver's account by the token: saldo, the month's
 * in/out, caixinhas, the 14-day saldo line and the extrato. Read-only in this first version; Pix comes next.
 * Owner 2026-12-20: tudo nativo dentro do app.
 */

type Mov = {
  id: number
  tipo: 'credito' | 'debito'
  categoria: string
  rotulo: string
  valor: number
  descricao: string
  em: number
  saldoDepois: number
  contraparte: string | null
}
type Caixinha = { nome: string; saldo: number; meta: number; icone: string }
type Banco = {
  ok: boolean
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

const CX_IC: Record<string, string> = {
  cofre: '🐷', caminhao: '🚚', onibus: '🚌', casa: '🏠', ferramenta: '🔧', viagem: '✈️', presente: '🎁',
}
const fmt = (v: number) => Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const comSinal = (v: number) => `${v < 0 ? '−' : '+'} R$ ${fmt(v)}`
const mascara = (k: string) => (/^\d{17}$/.test(k) ? `${k.slice(0, 4)} •••• •••• ${k.slice(-5)}` : k)
const quando = (ms: number) =>
  new Date(ms).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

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
  const [ver, setVer] = useState(true)
  const [copiado, setCopiado] = useState(false)

  useEffect(() => {
    let vivo = true
    if (estado.kind !== 'dentro') {
      setB(null)
      return
    }
    void (async () => {
      const { data } = await apiComToken<Banco>('/api/play/banco')
      if (vivo && data.ok) setB(data)
    })()
    return () => {
      vivo = false
    }
  }, [estado.kind])

  const pts = useMemo(() => (b?.saldoDias ?? []).map((d) => d.saldo), [b])
  const oculta = (txt: string) => (ver ? txt : '•••••')

  const copiar = (chave: string) => {
    void navigator.clipboard?.writeText(chave)
    setCopiado(true)
    setTimeout(() => setCopiado(false), 1500)
  }

  return (
    <section className="cp-srv cp-bank" aria-label="EucaturBank">
      <div className="cp-srv-head">
        <div className="cp-srv-flag">
          {abrir && (
            <button type="button" className="cp-voltar" onClick={() => abrir('perfil')}>‹ Meu perfil</button>
          )}
          EucaturBank
        </div>
        <h1>Seu banco da estrada</h1>
        <p>Saldo, extrato e caixinhas — aqui dentro do app.</p>
      </div>

      {estado.kind !== 'dentro' ? (
        <div className="cp-perfil-login">
          <p>Entre com o seu Discord para ver sua conta. O login acontece numa janela aqui dentro do app.</p>
          {estado.kind === 'codigo' && <div className="cod">{estado.codigo}</div>}
          {estado.kind === 'erro' && <div className="cp-srv-note cp-srv-bad">{estado.motivo}</div>}
          <button type="button" className="cp-perfil-discord" onClick={() => void entrar()}>Entrar com Discord</button>
        </div>
      ) : !b ? (
        <div className="cp-srv-note">Carregando…</div>
      ) : b.temSteam === false ? (
        <div className="cp-srv-note">
          Vincule sua conta Steam no painel da comunidade para abrir sua conta do EucaturBank.
        </div>
      ) : b.temConta === false ? (
        <div className="cp-srv-note">Sua conta do EucaturBank ainda não foi criada. Faça uma viagem para começar.</div>
      ) : (
        <>
          <div className="cp-bank-saldo">
            <div className="top">
              <span>Saldo em conta</span>
              <button type="button" className="olho" onClick={() => setVer((v) => !v)} aria-label={ver ? 'Esconder' : 'Mostrar'}>
                {ver ? '🙈' : '👁️'}
              </button>
            </div>
            <div className="val">{ver ? `R$ ${fmt(b.saldo ?? 0)}` : 'R$ •••••'}</div>
            <Linha pts={pts} />
            <div className="chave" onClick={() => b.chave && copiar(b.chave)} role="button" tabIndex={0}>
              <span>Chave Pix · {b.chave ? mascara(b.chave) : '—'}</span>
              <b>{copiado ? 'copiado!' : 'copiar'}</b>
            </div>
          </div>

          <div className="cp-bank-mes">
            <div className="e">
              <span>Entrou no mês</span>
              <b>{oculta(`R$ ${fmt(b.mes?.entradas ?? 0)}`)}</b>
            </div>
            <div className="s">
              <span>Saiu no mês</span>
              <b>{oculta(`R$ ${fmt(b.mes?.saidas ?? 0)}`)}</b>
            </div>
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
                        <div className="n">
                          <b>{c.nome}</b>
                          <span>{oculta(`R$ ${fmt(c.saldo)}`)}</span>
                        </div>
                        {c.meta > 0 && (
                          <div className="barra">
                            <i style={{ width: `${pct}%` }} />
                          </div>
                        )}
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
                    <div className="meio">
                      <b>{m.rotulo}</b>
                      <span>{m.descricao || quando(m.em)}</span>
                    </div>
                    <div className="dir">
                      <b className={m.tipo}>{oculta(comSinal(m.tipo === 'credito' ? m.valor : -m.valor))}</b>
                      <span>{quando(m.em)}</span>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="cp-srv-note">Sem movimentações ainda.</div>
            )}
          </div>
        </>
      )}
    </section>
  )
}
