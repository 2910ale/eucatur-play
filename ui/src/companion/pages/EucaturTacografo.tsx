import { Moldura, useDados } from './eucaturTela'
import type { EucaturId } from './EucaturPane'

/** Eucatur Play (dez/2026): Tacógrafo nativo, ao vivo — jornada, direção contínua, pausas e infrações da viagem de agora. */

type Tac = {
  status: string; statusTexto: string
  dirigidoMin: number; jornadaMin: number; continuoMin: number; paraPausaMin: number
  pausaTotalMin: number; pausaAtualMin: number; paradaAtualMin: number
  jornadaMaxMin: number; alertaContinuaMin: number; infracaoContinuaMin: number; pausaMinMin: number
  vMax: number; velMax: number; excessos: number
}
type Dados = { ok?: boolean; ligado?: boolean; emViagem?: boolean; tipo?: string | null; online?: boolean; tacografo?: Tac | null }

const minTxt = (m: number) => {
  const t = Math.max(0, Math.round(m))
  return t >= 60 ? `${Math.floor(t / 60)}h${String(t % 60).padStart(2, '0')}` : `${t} min`
}
const STATUS: Record<string, { txt: string; cls: string }> = {
  direcao: { txt: 'Em direção', cls: 'dir' }, pausa: { txt: 'Em pausa', cls: 'pau' },
  descanso: { txt: 'Em descanso', cls: 'des' }, aguardando: { txt: 'Aguardando início', cls: '' }, fim: { txt: 'Finalizado', cls: '' },
}

function Barra({ atual, max, label, inverte }: { atual: number; max: number; label: string; inverte?: boolean }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (atual / max) * 100)) : 0
  const cor = inverte ? (pct >= 100 ? 'verm' : pct >= 80 ? 'amar' : 'ok') : ''
  return (
    <div className="cp-tac-barra">
      <div className="top"><span>{label}</span><b>{minTxt(atual)} <small>/ {minTxt(max)}</small></b></div>
      <div className={`trk ${cor}`}><i style={{ width: `${pct}%` }} /></div>
    </div>
  )
}

export function EucaturTacografo({ abrir }: { abrir?: (id: EucaturId) => void }) {
  const { estado, entrar, dados } = useDados<Dados>('/api/play/tacografo', 4000)
  const t = dados?.tacografo ?? null
  const s = t ? (STATUS[t.status] ?? { txt: t.statusTexto, cls: '' }) : null
  return (
    <Moldura titulo="Tacógrafo" h1="Tacógrafo" sub="Sua jornada e as pausas, ao vivo enquanto você dirige." abrir={abrir} estado={estado} entrar={entrar}>
      {!dados ? (
        <div className="cp-srv-note">Carregando…</div>
      ) : dados.ligado === false ? (
        <div className="cp-srv-note">O tacógrafo está desligado para você. Dá para ligar no app Tacógrafo do jogo/celular.</div>
      ) : !t ? (
        <div className="cp-srv-note">Nenhuma viagem agora. O tacógrafo aparece quando você estiver dirigindo{dados.emViagem ? '' : ' (e com a Ponte conectada)'}.</div>
      ) : (
        <>
          <div className={`cp-tac-status ${s?.cls ?? ''}`}>
            <span className="bolinha" />
            <b>{s?.txt ?? t.statusTexto}</b>
            {!dados.online && <span className="off">offline</span>}
          </div>
          <Barra label="Direção contínua (até a pausa)" atual={t.continuoMin} max={t.infracaoContinuaMin} inverte />
          <Barra label="Jornada (desde o último descanso)" atual={t.jornadaMin} max={t.jornadaMaxMin} inverte />
          <div className="cp-tac-grid">
            <div><span>Dirigido total</span><b>{minTxt(t.dirigidoMin)}</b></div>
            <div><span>Falta p/ pausa</span><b>{minTxt(t.paraPausaMin)}</b></div>
            <div><span>Pausa atual</span><b>{minTxt(t.pausaAtualMin)}</b></div>
            <div><span>Pausa total</span><b>{minTxt(t.pausaTotalMin)}</b></div>
            <div><span>Vel. máxima</span><b>{Math.round(t.vMax)} km/h</b></div>
            <div><span>Excessos</span><b className={t.excessos ? 'ruim' : ''}>{t.excessos}</b></div>
          </div>
          <p className="cp-srv-foot">Pausa mínima: {minTxt(t.pausaMinMin)} · limite de velocidade {t.velMax} km/h.</p>
        </>
      )}
    </Moldura>
  )
}
