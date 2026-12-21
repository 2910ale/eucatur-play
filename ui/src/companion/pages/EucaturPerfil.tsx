import { useEffect, useState } from 'react'
import { apiComToken, useEucaturAuth } from '../eucaturAuth'
import type { EucaturId } from './EucaturPane'

/**
 * Eucatur Play (dez/2026): the Meu perfil screen, native — who the driver is, signed in by the token (the
 * Discord sign-in happens in the window inside the app, no external browser). It greets by name, shows the CNH's
 * state, and lands the driver on the areas (the native ones open here; the rest come as they are built native).
 * Owner 2026-12-20: "uma nova interface completa dentro do app".
 */

type Cnh = { status: string; dias: number | null; venceEm: number | null }
type Perfil = { ok: boolean; nome: string | null; staff: boolean; cnh: Cnh; bloqueado: boolean }

const CNH_LABEL: Record<string, { txt: string; cls: string }> = {
  ativa: { txt: 'CNH ativa', cls: 'ok' },
  proximo: { txt: 'CNH perto de vencer', cls: 'warn' },
  vencida: { txt: 'CNH vencida', cls: 'bad' },
  sem_cnh: { txt: 'Sem CNH', cls: 'bad' },
}

type Atalho = { id: EucaturId | null; ic: string; nome: string; nativo: boolean }
const ATALHOS: Atalho[] = [
  { id: 'editar', ic: '🎚️', nome: 'Editar perfil do jogo', nativo: true },
  { id: 'servidores', ic: '🚍', nome: 'Servidores', nativo: true },
  { id: 'downloads', ic: '⬇️', nome: 'Downloads e mods', nativo: true },
  { id: 'docs', ic: '📄', nome: 'Documentos (NF/MV)', nativo: true },
  { id: 'tacografo', ic: '⏱️', nome: 'Tacógrafo', nativo: true },
  { id: 'cnh', ic: '🪪', nome: 'CNH Virtual', nativo: true },
  { id: 'banco', ic: '🏦', nome: 'EucaturBank', nativo: true },
  { id: 'carreira', ic: '🏁', nome: 'Carreira e liga', nativo: true },
  { id: 'conquistas', ic: '🏆', nome: 'Conquistas', nativo: true },
  { id: 'pontos', ic: '⭐', nome: 'Pontuação', nativo: true },
]

export function EucaturPerfil({ abrir }: { abrir?: (id: EucaturId) => void }) {
  const { estado, entrar, sair } = useEucaturAuth()
  const [perfil, setPerfil] = useState<Perfil | null>(null)

  useEffect(() => {
    let vivo = true
    if (estado.kind !== 'dentro') {
      setPerfil(null)
      return
    }
    void apiComToken<Perfil>('/api/play/perfil').then(({ data }) => {
      if (vivo && data.ok) setPerfil(data)
    })
    return () => {
      vivo = false
    }
  }, [estado.kind])

  return (
    <section className="cp-srv cp-perfil" aria-label="Meu perfil">
      <div className="cp-srv-head">
        <div className="cp-srv-flag">Meu perfil</div>
        <h1>{perfil?.nome ? `Olá, ${perfil.nome.split('#')[0]}` : 'Meu perfil'}</h1>
        <p>Sua conta da Eucatur, aqui dentro do app — sem abrir o navegador.</p>
      </div>

      {estado.kind !== 'dentro' ? (
        <div className="cp-perfil-login">
          {estado.kind === 'codigo' ? (
            <>
              <div className="cod">{estado.codigo}</div>
              <p>Abri uma janela aqui no app. Entre com o Discord e clique em <b>Conectar</b> — confira se o
                código é esse.</p>
              <button type="button" className="cp-edit-save" onClick={() => void entrar()}>Abrir de novo</button>
            </>
          ) : estado.kind === 'conferindo' ? (
            <p>Abrindo a janela de login…</p>
          ) : (
            <>
              <p>Entre com o seu Discord para ver a sua conta. O login acontece numa janela aqui dentro do app.</p>
              {estado.kind === 'erro' && <div className="cp-srv-note cp-srv-bad">{estado.motivo}</div>}
              <button type="button" className="cp-perfil-discord" onClick={() => void entrar()}>Entrar com Discord</button>
            </>
          )}
        </div>
      ) : (
        <>
          <div className="cp-perfil-cartao">
            <div className="av">{(perfil?.nome ?? 'E').slice(0, 1).toUpperCase()}</div>
            <div className="info">
              <b>{perfil?.nome ?? 'Motorista'}</b>
              <div className="tags">
                {perfil?.staff && <span className="cp-srv-tag ok">Staff</span>}
                {perfil?.bloqueado && <span className="cp-srv-tag warn">Bloqueado</span>}
                {perfil &&
                  (() => {
                    const c = CNH_LABEL[perfil.cnh.status] ?? { txt: perfil.cnh.status, cls: '' }
                    return <span className={`cp-srv-tag ${c.cls}`}>{c.txt}</span>
                  })()}
              </div>
            </div>
            <button type="button" className="sair" onClick={sair}>Sair</button>
          </div>

          <div className="cp-srv-group">Áreas</div>
          <div className="cp-perfil-tiles">
            {ATALHOS.map((a) => (
              <button
                key={a.nome}
                type="button"
                className={`cp-perfil-tile${a.nativo ? '' : ' embreve'}`}
                disabled={!a.nativo}
                onClick={() => a.nativo && a.id && abrir?.(a.id)}
              >
                <span className="ic">{a.ic}</span>
                <b>{a.nome}</b>
                {!a.nativo && <span className="tag">em breve nativo</span>}
              </button>
            ))}
          </div>
          <div className="cp-srv-foot">
            As áreas sem “nativo” ainda vão ser trazidas pra dentro do app, uma a uma. Nada abre no navegador.
          </div>
        </>
      )}
    </section>
  )
}
