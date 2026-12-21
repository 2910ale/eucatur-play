import { Moldura, useDados } from './eucaturTela'
import type { EucaturId } from './EucaturPane'

/** Eucatur Play (dez/2026): Pontuação nativo — nível e XP do Discord, colocação no ranking, e o IQT da carreira. */

type Iqt = { classe: string | null; pontos: number | null; entregas: number; faltam?: number }
type Dados = {
  ok?: boolean
  xp?: { total: number; level: number; into: number; need: number; rank: number | null }
  iqt?: Iqt | null
}

export function EucaturPontos({ abrir }: { abrir?: (id: EucaturId) => void }) {
  const { estado, entrar, dados } = useDados<Dados>('/api/play/pontos')
  const xp = dados?.xp
  const pct = xp && xp.need > 0 ? Math.max(0, Math.min(100, Math.round((xp.into / xp.need) * 100))) : 0
  return (
    <Moldura titulo="Pontuação" h1="Pontuação" sub="Seu nível e XP no Discord, sua colocação e o IQT da carreira." abrir={abrir} estado={estado} entrar={entrar}>
      {!dados ? (
        <div className="cp-srv-note">Carregando…</div>
      ) : (
        <>
          {xp && (
            <div className="cp-pts-nivel">
              <div className="anel">
                <span className="lv">{xp.level}</span>
                <span className="lb">nível</span>
              </div>
              <div className="info">
                <div className="l"><span>{xp.into.toLocaleString('pt-BR')} / {xp.need.toLocaleString('pt-BR')} XP</span>{xp.rank && <b>#{xp.rank}</b>}</div>
                <div className="barra"><i style={{ width: `${pct}%` }} /></div>
                <span className="tot">{xp.total.toLocaleString('pt-BR')} XP no total</span>
              </div>
            </div>
          )}

          <div className="cp-pts-iqt">
            <h2>IQT · índice de qualidade</h2>
            {dados.iqt && dados.iqt.pontos != null ? (
              <>
                <div className="num">{dados.iqt.pontos}<small>/100</small></div>
                <div className="cls">{dados.iqt.classe}</div>
                <div className="barra"><i style={{ width: `${Math.max(0, Math.min(100, dados.iqt.pontos))}%` }} /></div>
              </>
            ) : (
              <p className="cp-srv-note">Faltam {dados.iqt?.faltam ?? 3} entregas avaliadas para ter um IQT.</p>
            )}
          </div>
        </>
      )}
    </Moldura>
  )
}
