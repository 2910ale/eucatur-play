import { brl, dataHora, Moldura, useDados } from './eucaturTela'
import type { EucaturId } from './EucaturPane'

/** Eucatur Play (dez/2026): Documentos (NF/MV) nativo — o documento da viagem de agora, a última e o histórico de cargas. */

type Etapa = { n: number; label: string; feito: boolean; atual: boolean }
type Viagem = {
  id: number; numero: string | null; doc: string; tipo: string; status: string; rotulo: string
  origem: string; origemEmpresa: string | null; destino: string; destinoEmpresa: string | null
  carga: string | null; massaT: number | null; kmPlanejado: number | null; kmRodado: number | null
  criadoEm: number; verificada: boolean; etapas: Etapa[]; liquido: number | null
}
type Hist = { id: number; numero: string | null; tipo: string; origem: string; destino: string; rotulo: string; criadoEm: number; liquido: number | null }
type Dados = { ok?: boolean; steam?: boolean; viagem?: Viagem | null; ultima?: Viagem | null; historico?: Hist[] }

function Cartao({ v, titulo }: { v: Viagem; titulo: string }) {
  const feitas = v.etapas.filter((e) => e.feito).length
  return (
    <div className="cp-doc-card">
      <div className="cab">
        <span className="tag">{v.doc === 'MV' ? 'Manifesto (MV)' : 'NF-e'}{v.numero ? ` · ${v.numero}` : ''}</span>
        <span className="situ">{v.rotulo}</span>
      </div>
      <div className="rota"><b>{[v.origemEmpresa, v.origem].filter(Boolean).join(' · ') || v.origem}</b><i>→</i><b>{[v.destinoEmpresa, v.destino].filter(Boolean).join(' · ') || v.destino}</b></div>
      <div className="meta">
        {v.carga && <span>{v.carga}{v.massaT && v.doc !== 'MV' ? ` · ${v.massaT} t` : ''}</span>}
        {v.kmRodado != null && <span>{v.kmRodado} km{v.kmPlanejado ? ` / ${v.kmPlanejado}` : ''}</span>}
        {v.liquido != null && <span>Líquido R$ {brl(v.liquido)}</span>}
      </div>
      <div className="etapas">
        {v.etapas.map((e) => (
          <div key={e.n} className={`et ${e.feito ? 'ok' : ''} ${e.atual ? 'ag' : ''}`}>
            <i>{e.feito ? '✓' : e.n}</i>
            <span>{e.label}</span>
          </div>
        ))}
      </div>
      <div className="rodape">
        <span>{titulo} · {dataHora(v.criadoEm)} · {feitas}/{v.etapas.length} etapas</span>
        {v.verificada && <span className="verif">✔️ Confirmada pelo VTLog</span>}
      </div>
    </div>
  )
}

export function EucaturDocs({ abrir }: { abrir?: (id: EucaturId) => void }) {
  const { estado, entrar, dados } = useDados<Dados>('/api/play/docs')
  return (
    <Moldura titulo="Documentos" h1="Documentos (NF/MV)" sub="O documento da sua viagem e suas cargas — aqui dentro do app." abrir={abrir} estado={estado} entrar={entrar}>
      {!dados ? (
        <div className="cp-srv-note">Carregando…</div>
      ) : dados.steam === false ? (
        <div className="cp-srv-note">Vincule sua conta Steam no painel da comunidade para ver seus documentos.</div>
      ) : (
        <>
          {dados.viagem ? (
            <Cartao v={dados.viagem} titulo="Viagem atual" />
          ) : dados.ultima ? (
            <Cartao v={dados.ultima} titulo="Última viagem" />
          ) : (
            <div className="cp-srv-note">Nenhuma viagem agora. Quando você pegar uma carga no jogo, a NF/MV aparece aqui.</div>
          )}

          {dados.historico && dados.historico.length > 0 && (
            <div className="cp-bank-bloco">
              <h2>Minhas cargas</h2>
              <ul className="cp-doc-hist">
                {dados.historico.map((h) => (
                  <li key={h.id}>
                    <span className="ic">{h.tipo === 'onibus' ? '🚌' : '🚚'}</span>
                    <div className="meio"><b>{h.origem} → {h.destino}</b><span>{h.numero || '—'} · {dataHora(h.criadoEm)}</span></div>
                    <div className="dir"><b>{h.rotulo}</b>{h.liquido != null && <span>R$ {brl(h.liquido)}</span>}</div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </Moldura>
  )
}
