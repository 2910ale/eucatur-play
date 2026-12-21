import { useEffect, useState } from 'react'
import { apiComToken, SITE, tokenSalvo, useEucaturAuth } from '../eucaturAuth'
import type { EucaturId } from './EucaturPane'

/**
 * Eucatur Play (dez/2026): the CNH Virtual screen, native — the driver's licence card and its state, by the
 * token (no browser). The generated card image comes from the app's token endpoint (token in a header). Owner
 * 2026-12-20: tudo nativo dentro do app.
 */

type Cnh = {
  ok: boolean
  cadastrado?: boolean
  nome?: string | null
  empresa?: string | null
  status?: string
  dias?: number | null
  venceEm?: number | null
  temCarteirinha?: boolean
}

const STATUS: Record<string, { txt: string; cls: string }> = {
  ativa: { txt: 'Ativa', cls: 'ok' },
  proximo: { txt: 'Perto de vencer', cls: 'warn' },
  vencida: { txt: 'Vencida', cls: 'bad' },
  sem_cnh: { txt: 'Sem CNH', cls: 'bad' },
}
const quando = (ms?: number | null) => (ms ? new Date(ms).toLocaleDateString('pt-BR') : '—')

export function EucaturCnh({ abrir }: { abrir?: (id: EucaturId) => void }) {
  const { estado, entrar } = useEucaturAuth()
  const [cnh, setCnh] = useState<Cnh | null>(null)
  const [img, setImg] = useState<string | null>(null)

  useEffect(() => {
    let vivo = true
    let url: string | null = null
    if (estado.kind !== 'dentro') {
      setCnh(null)
      setImg(null)
      return
    }
    void (async () => {
      const { data } = await apiComToken<Cnh>('/api/play/cnh')
      if (!vivo) return
      if (!data.ok) return
      setCnh(data)
      if (data.cadastrado && data.temCarteirinha) {
        try {
          const r = await fetch(`${SITE}/api/play/cnh/carteirinha.png`, { headers: { 'X-Euc-Token': tokenSalvo() ?? '' }, cache: 'no-store' })
          if (vivo && r.ok) {
            url = URL.createObjectURL(await r.blob())
            setImg(url)
          }
        } catch {
          // sem carteirinha
        }
      }
    })()
    return () => {
      vivo = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [estado.kind])

  const s = cnh?.status ? (STATUS[cnh.status] ?? { txt: cnh.status, cls: '' }) : null

  return (
    <section className="cp-srv cp-cnh" aria-label="CNH Virtual">
      <div className="cp-srv-head">
        <div className="cp-srv-flag">
          {abrir && (
            <button type="button" className="cp-voltar" onClick={() => abrir('perfil')}>‹ Meu perfil</button>
          )}
          CNH Virtual
        </div>
        <h1>Minha CNH Virtual</h1>
        <p>Sua carteira da comunidade e a validade, aqui dentro do app.</p>
      </div>

      {estado.kind !== 'dentro' ? (
        <div className="cp-perfil-login">
          <p>Entre com o seu Discord para ver sua CNH. O login acontece numa janela aqui dentro do app.</p>
          {estado.kind === 'codigo' && <div className="cod">{estado.codigo}</div>}
          {estado.kind === 'erro' && <div className="cp-srv-note cp-srv-bad">{estado.motivo}</div>}
          <button type="button" className="cp-perfil-discord" onClick={() => void entrar()}>Entrar com Discord</button>
        </div>
      ) : !cnh ? (
        <div className="cp-srv-note">Carregando…</div>
      ) : !cnh.cadastrado ? (
        <div className="cp-srv-note">
          Você ainda não tem CNH Virtual cadastrada. O cadastro é feito pelo site/Discord da comunidade — depois
          ela aparece aqui.
        </div>
      ) : (
        <>
          {img ? (
            <img className="cp-cnh-card" src={img} alt="Carteirinha da CNH Virtual" />
          ) : (
            <div className="cp-cnh-fake">
              <div className="n">{cnh.nome ?? 'Motorista'}</div>
              <div className="e">{cnh.empresa ?? ''}</div>
            </div>
          )}
          <div className="cp-cnh-info">
            <div>
              <span className="k">Situação</span>
              <b>{s && <span className={`cp-srv-tag ${s.cls}`}>{s.txt}</span>}</b>
            </div>
            <div>
              <span className="k">Nome</span>
              <b>{cnh.nome ?? '—'}</b>
            </div>
            <div>
              <span className="k">Vence em</span>
              <b>{quando(cnh.venceEm)}</b>
            </div>
          </div>
          {(cnh.status === 'proximo' || cnh.status === 'vencida') && (
            <div className="cp-srv-foot">
              Sua CNH está {cnh.status === 'vencida' ? 'vencida' : 'perto de vencer'}. A renovação é feita pelo
              site/Discord da comunidade.
            </div>
          )}
        </>
      )}
    </section>
  )
}
