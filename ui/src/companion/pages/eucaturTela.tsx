import { type ReactNode, useEffect, useState } from 'react'
import { apiComToken, useEucaturAuth } from '../eucaturAuth'
import type { EucaturId } from './EucaturPane'

/**
 * Eucatur Play (dez/2026): the small shared shell for the read-only native sub-pages of Meu perfil (Documentos,
 * Tacógrafo, Carreira, Conquistas, Pontuação). `useDados` loads a token endpoint (optionally polling), and
 * `Moldura` draws the header + back button and the Discord login gate, so each screen stays tiny.
 */

export function useDados<T extends { ok?: boolean }>(path: string, msPoll?: number) {
  const { estado, entrar } = useEucaturAuth()
  const [dados, setDados] = useState<T | null>(null)
  useEffect(() => {
    let vivo = true
    if (estado.kind !== 'dentro') {
      setDados(null)
      return
    }
    const puxar = async () => {
      const { data } = await apiComToken<T>(path)
      if (vivo && data.ok) setDados(data)
    }
    void puxar()
    if (!msPoll) return () => { vivo = false }
    const t = window.setInterval(() => void puxar(), msPoll)
    return () => { vivo = false; window.clearInterval(t) }
  }, [estado.kind, path, msPoll])
  return { estado, entrar, dados }
}

export function Moldura({
  titulo, h1, sub, abrir, estado, entrar, children,
}: {
  titulo: string
  h1: string
  sub: string
  abrir?: (id: EucaturId) => void
  estado: ReturnType<typeof useEucaturAuth>['estado']
  entrar: () => void | Promise<void>
  children: ReactNode
}) {
  return (
    <section className="cp-srv" aria-label={titulo}>
      <div className="cp-srv-head">
        <div className="cp-srv-flag">
          {abrir && <button type="button" className="cp-voltar" onClick={() => abrir('perfil')}>‹ Meu perfil</button>}
          {titulo}
        </div>
        <h1>{h1}</h1>
        <p>{sub}</p>
      </div>
      {estado.kind !== 'dentro' ? (
        <div className="cp-perfil-login">
          <p>Entre com o seu Discord para ver esta tela. O login acontece numa janela aqui dentro do app.</p>
          {estado.kind === 'codigo' && <div className="cod">{estado.codigo}</div>}
          {estado.kind === 'erro' && <div className="cp-srv-note cp-srv-bad">{estado.motivo}</div>}
          <button type="button" className="cp-perfil-discord" onClick={() => void entrar()}>Entrar com Discord</button>
        </div>
      ) : (
        children
      )}
    </section>
  )
}

export const brl = (v: number) => Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const dataHora = (ms: number) => new Date(ms).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
