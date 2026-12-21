import { brl, Moldura, useDados } from './eucaturTela'
import type { EucaturId } from './EucaturPane'

/** Eucatur Play (dez/2026): Conquistas nativo — números da operação do motorista e os troféus do mês. */

type Stats = {
  nfConcluidas: number; mvConcluidas: number; kmRastreados: number; docsPerfeitos: number
  semMultaSeguidas: number; semDanoSeguidas: number; maiorCargaT: number; maiorRotaKm: number
  veiculosProprios: number; notaMedia10: number; viagensNota: number
}
type Trofeu = { categoria: string; nome: string; icone: string; nomeMes: string }
type Dados = { ok?: boolean; temSteam?: boolean; stats?: Stats | null; trofeus?: Trofeu[] }

const km = (v: number) => Math.round(v).toLocaleString('pt-BR')

export function EucaturConquistas({ abrir }: { abrir?: (id: EucaturId) => void }) {
  const { estado, entrar, dados } = useDados<Dados>('/api/play/conquistas')
  const s = dados?.stats ?? null
  return (
    <Moldura titulo="Conquistas" h1="Conquistas" sub="Seus números na estrada e os troféus que você ganhou." abrir={abrir} estado={estado} entrar={entrar}>
      {!dados ? (
        <div className="cp-srv-note">Carregando…</div>
      ) : dados.temSteam === false ? (
        <div className="cp-srv-note">Vincule sua conta Steam no painel da comunidade para ver suas conquistas.</div>
      ) : (
        <>
          {dados.trofeus && dados.trofeus.length > 0 && (
            <div className="cp-bank-bloco">
              <h2>Troféus</h2>
              <ul className="cp-conq-trofeus">
                {dados.trofeus.map((t, i) => (
                  <li key={i}>
                    <span className="ic">{t.icone || '🏆'}</span>
                    <div><b>{t.nome}</b><span>{t.nomeMes}</span></div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {s && (
            <div className="cp-conq-grid">
              <div><b>{s.nfConcluidas}</b><span>NF concluídas</span></div>
              <div><b>{s.mvConcluidas}</b><span>MV concluídas</span></div>
              <div><b>{km(s.kmRastreados)}</b><span>km rastreados</span></div>
              <div><b>{s.docsPerfeitos}</b><span>docs perfeitos</span></div>
              <div><b>{s.semMultaSeguidas}</b><span>sem multa (seguidas)</span></div>
              <div><b>{s.semDanoSeguidas}</b><span>sem avaria (seguidas)</span></div>
              <div><b>{brl(s.maiorCargaT)} t</b><span>maior carga</span></div>
              <div><b>{km(s.maiorRotaKm)} km</b><span>maior rota</span></div>
              <div><b>{s.veiculosProprios}</b><span>veículos próprios</span></div>
              {s.viagensNota > 0 && <div><b>{s.notaMedia10}<small>/100</small></b><span>nota média (10)</span></div>}
            </div>
          )}
          {s && s.nfConcluidas === 0 && s.mvConcluidas === 0 && (!dados.trofeus || dados.trofeus.length === 0) && (
            <div className="cp-srv-note">Você ainda não tem viagens concluídas. Faça uma entrega para começar a colecionar conquistas.</div>
          )}
        </>
      )}
    </Moldura>
  )
}
