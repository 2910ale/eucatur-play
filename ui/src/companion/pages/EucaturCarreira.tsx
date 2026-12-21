import { Moldura, useDados } from './eucaturTela'
import type { EucaturId } from './EucaturPane'

/** Eucatur Play (dez/2026): Carreira e liga nativo — IQT, divisão, a tabela da sua divisão na semana, cursos e desafios. */

type Iqt = { classe: string | null; pontos: number | null; entregas: number; faltam?: number }
type Membro = { pos: number; nome: string; pontos: number; km: number; zona: string; eu: boolean }
type Curso = { nome: string; icone: string; feito: boolean; vencido: boolean; obrigatorioOnibus: boolean }
type Dados = {
  ok?: boolean; ativo?: boolean
  iqt?: Iqt | null
  divisao?: { i: number; nome: string; cor: string } | null
  eu?: { pontos?: number; km?: number; pos?: number } | null
  liga?: Membro[]
  cursos?: Curso[]
  desafios?: { feitos: number; total: number }
}

export function EucaturCarreira({ abrir }: { abrir?: (id: EucaturId) => void }) {
  const { estado, entrar, dados } = useDados<Dados>('/api/play/carreira')
  return (
    <Moldura titulo="Carreira" h1="Carreira e liga" sub="Sua divisão na liga da semana, IQT, cursos e desafios." abrir={abrir} estado={estado} entrar={entrar}>
      {!dados ? (
        <div className="cp-srv-note">Carregando…</div>
      ) : dados.ativo === false ? (
        <div className="cp-srv-note">A carreira/liga não está ativa para a sua comunidade.</div>
      ) : (
        <>
          <div className="cp-car-topo">
            {dados.divisao && (
              <div className="divis" style={{ borderColor: dados.divisao.cor }}>
                <span>Divisão</span>
                <b style={{ color: dados.divisao.cor }}>{dados.divisao.nome}</b>
              </div>
            )}
            <div className="iqt">
              <span>IQT</span>
              {dados.iqt && dados.iqt.pontos != null ? (
                <b>{dados.iqt.pontos}<small>/100 · {dados.iqt.classe}</small></b>
              ) : (
                <b className="peq">Faltam {dados.iqt?.faltam ?? 3} entregas</b>
              )}
            </div>
          </div>

          {dados.liga && dados.liga.length > 0 && (
            <div className="cp-bank-bloco">
              <h2>Liga da semana · {dados.divisao?.nome}</h2>
              <ul className="cp-car-liga">
                {dados.liga.map((m) => (
                  <li key={m.pos} className={`${m.eu ? 'eu' : ''} ${m.zona}`}>
                    <span className="pos">{m.pos}º</span>
                    <b className="nome">{m.nome}{m.eu ? ' (você)' : ''}</b>
                    <span className="km">{m.km} km</span>
                    <span className="pts">{m.pontos} pts</span>
                    {m.zona === 'sobe' && <i className="z up">▲</i>}
                    {m.zona === 'desce' && <i className="z dn">▼</i>}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {dados.cursos && dados.cursos.length > 0 && (
            <div className="cp-bank-bloco">
              <h2>Cursos</h2>
              <ul className="cp-car-cursos">
                {dados.cursos.map((c, i) => (
                  <li key={i} className={c.vencido ? 'venc' : c.feito ? 'ok' : ''}>
                    <span className="ic">{c.icone}</span>
                    <b>{c.nome}</b>
                    <span className="st">{c.vencido ? 'vencido' : c.feito ? '✓ feito' : 'pendente'}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {dados.desafios && (
            <p className="cp-srv-foot">Desafios: {dados.desafios.feitos} de {dados.desafios.total} concluídos.</p>
          )}
        </>
      )}
    </Moldura>
  )
}
