import { type ReactNode, useCallback, useEffect, useState } from 'react'
import { call } from '../bridge'
import {
  ADR,
  adrCount,
  aplicarMudancas,
  BUS_SKILLS,
  decodeSii,
  lerValores,
  type Mudanca,
  TRUCK_SKILLS,
  type ValoresSave,
} from '../eucaturSave'

/**
 * Eucatur Play (dez/2026): "Editar perfil" — the community's Bus Tools, native (owner 2026-12-20). The app's Rust
 * lists the profiles/saves and reads/writes the files; the decoding and the field changes are here, reusing the
 * ported codec (eucaturSave.ts). Writes are blocked while the game runs and always make a backup first.
 */

type SaveInfo = { folder: string; mtime: number | null }
type PerfilSave = { dir: string; nome: string; nuvem: boolean; jogadoEm: number | null; saves: SaveInfo[] }

const quando = (ms: number | null) => (ms ? new Date(ms).toLocaleString('pt-BR') : '—')
const fmt = (n: string | null) => (n == null || n === '' ? '—' : Number(n).toLocaleString('pt-BR'))
const inteiro = (x: string) => /^\d+$/.test(x.trim())

export function EucaturPerfilEdit() {
  const [jogo, setJogo] = useState<'ets2' | 'ats'>('ets2')
  const [perfis, setPerfis] = useState<PerfilSave[] | null>(null)
  const [perfil, setPerfil] = useState<PerfilSave | null>(null)
  const [save, setSave] = useState<SaveInfo | null>(null)
  const [texto, setTexto] = useState<string | null>(null)
  const [mtimeTexto, setMtimeTexto] = useState<number | null>(null)
  const [valores, setValores] = useState<ValoresSave | null>(null)
  const [aba, setAba] = useState<'bus' | 'truck' | 'perfil'>('bus')
  const [editor, setEditor] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [carregando, setCarregando] = useState(false)

  const carregarPerfis = useCallback(async (g: 'ets2' | 'ats') => {
    setErro(null)
    try {
      const lista = await call<PerfilSave[]>('eucatur_perfis_saves', { jogo: g })
      setPerfis(lista)
      const p = lista[0] ?? null
      setPerfil(p)
      setSave(p?.saves[0] ?? null)
    } catch {
      setPerfis([])
      setErro('Não deu para achar os perfis do jogo neste PC.')
    }
  }, [])

  useEffect(() => {
    void carregarPerfis(jogo)
  }, [jogo, carregarPerfis])

  // Reads the chosen save (bytes → text → values).
  useEffect(() => {
    let vivo = true
    if (!perfil || !save) {
      setTexto(null)
      setValores(null)
      return
    }
    setCarregando(true)
    setEditor(null)
    setAviso(null)
    ;(async () => {
      try {
        const bytes = await call<number[]>('eucatur_save_ler', { jogo, dir: perfil.dir, save: save.folder, arquivo: 'game.sii' })
        const t = await decodeSii(new Uint8Array(bytes))
        if (!vivo) return
        setTexto(t)
        setValores(lerValores(t))
        setMtimeTexto(save.mtime)
        setErro(null)
      } catch (e) {
        if (!vivo) return
        setTexto(null)
        setValores(null)
        setErro('Não consegui ler esse save: ' + (e instanceof Error ? e.message : String(e)))
      } finally {
        if (vivo) setCarregando(false)
      }
    })()
    return () => {
      vivo = false
    }
  }, [perfil, save, jogo])

  const gravar = async (mudancas: Mudanca[], rotulo: string) => {
    if (!texto || !perfil || !save) return
    setAviso(null)
    let aplicado
    try {
      aplicado = aplicarMudancas(texto, mudancas)
    } catch (e) {
      setAviso(e instanceof Error ? e.message : String(e))
      return
    }
    if (aplicado.feitas.length === 0) {
      setAviso('Nada mudou — os valores já eram esses.')
      setEditor(null)
      return
    }
    try {
      const resp = await call<{ ok: boolean; jogoAberto: boolean; backup: string | null; mtime: number | null }>(
        'eucatur_save_gravar',
        { jogo, dir: perfil.dir, save: save.folder, texto: aplicado.texto },
      )
      if (resp.jogoAberto) {
        setAviso('O jogo está aberto. Feche o ETS2/ATS por completo e tente de novo. Nada foi gravado.')
        return
      }
      setTexto(aplicado.texto)
      setValores(lerValores(aplicado.texto))
      if (resp.mtime) setMtimeTexto(resp.mtime)
      setEditor(null)
      setAviso(`✓ ${rotulo} salvo. Backup feito em backup_editor.`)
    } catch (e) {
      setAviso('Não deu para gravar: ' + (e instanceof Error ? e.message : String(e)))
    }
  }

  return (
    <section className="cp-srv cp-edit" aria-label="Editar perfil">
      <div className="cp-srv-head">
        <div className="cp-srv-flag">Editar perfil</div>
        <h1>Editar perfil do jogo</h1>
        <p>Nível, skills, ADR e dinheiro do seu perfil do ETS2 / ATS. Feche o jogo antes de salvar — o original é
          guardado num backup automático.</p>
      </div>

      <div className="cp-srv-chips">
        <button type="button" aria-pressed={jogo === 'ets2'} onClick={() => setJogo('ets2')}>🚛 ETS 2</button>
        <button type="button" aria-pressed={jogo === 'ats'} onClick={() => setJogo('ats')}>🚚 ATS</button>
      </div>

      <div className="cp-edit-bar">
        <label>
          <span>Perfil</span>
          <select
            value={perfil ? perfil.dir : ''}
            onChange={(e) => {
              const p = (perfis ?? []).find((x) => x.dir === e.target.value) ?? null
              setPerfil(p)
              setSave(p?.saves[0] ?? null)
            }}
          >
            {(perfis ?? []).length === 0 && <option value="">Nenhum perfil</option>}
            {(perfis ?? []).map((p) => (
              <option key={p.dir} value={p.dir}>
                {p.nome}
                {p.nuvem ? ' (Steam Cloud)' : ''}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Save</span>
          <select
            value={save ? save.folder : ''}
            onChange={(e) => setSave(perfil?.saves.find((s) => s.folder === e.target.value) ?? null)}
          >
            {(perfil?.saves ?? []).map((s) => (
              <option key={s.folder} value={s.folder}>
                {quando(s.mtime)} · {s.folder}
              </option>
            ))}
          </select>
        </label>
      </div>

      {erro && <div className="cp-srv-note cp-srv-bad">{erro}</div>}
      {carregando && <div className="cp-srv-note">Lendo o save…</div>}
      {aviso && <div className="cp-edit-aviso">{aviso}</div>}

      {valores && (
        <>
          <div className="cp-edit-tabs">
            {(['bus', 'truck', 'perfil'] as const).map((t) => (
              <button key={t} type="button" aria-pressed={aba === t} onClick={() => { setAba(t); setEditor(null) }}>
                {t === 'bus' ? '🚌 Ônibus' : t === 'truck' ? '🚛 Caminhão' : '👤 Perfil'}
              </button>
            ))}
          </div>

          {aba === 'bus' && (
            <Cartoes>
              <XpCard
                id="busxp"
                titulo="XP do ônibus"
                valor={valores.busXp}
                editor={editor}
                setEditor={setEditor}
                atalhos={[['+100 mil', 100000], ['500 mil', 500000], ['Zerar', 0]]}
                gravar={(x) => gravar([{ bloco: 'economy', campo: 'bus_experience_points', valor: x }], 'XP do ônibus')}
              />
              <SkillsCard
                id="busskills"
                titulo="Skills do ônibus"
                skills={BUS_SKILLS}
                valores={valores}
                editor={editor}
                setEditor={setEditor}
                gravar={(ms) => gravar(ms, 'Skills do ônibus')}
              />
              <AcaoCard
                id="busmax"
                titulo="Ônibus no máximo"
                desc="500 mil de XP e as 6 skills no nível 3"
                editor={editor}
                setEditor={setEditor}
                gravar={() =>
                  gravar(
                    [{ bloco: 'economy', campo: 'bus_experience_points', valor: Math.max(500000, Number(valores.busXp) || 0) }].concat(
                      BUS_SKILLS.filter((s) => valores.skills[s[0]] != null).map((s) => ({ bloco: 'economy', campo: s[0], valor: s[3] })),
                    ),
                    'Ônibus no máximo',
                  )
                }
              />
            </Cartoes>
          )}

          {aba === 'truck' && (
            <Cartoes>
              <XpCard
                id="truckxp"
                titulo="XP do caminhão"
                valor={valores.truckXp}
                editor={editor}
                setEditor={setEditor}
                atalhos={[['+100 mil', 100000], ['+1 milhão', 1000000], ['Zerar', 0]]}
                gravar={(x) => gravar([{ bloco: 'economy', campo: 'experience_points', valor: x }], 'XP do caminhão')}
              />
              <SkillsCard
                id="truckskills"
                titulo="Skills do caminhão"
                skills={TRUCK_SKILLS}
                valores={valores}
                editor={editor}
                setEditor={setEditor}
                gravar={(ms) => gravar(ms, 'Skills do caminhão')}
              />
              <AdrCard
                valor={valores.adr}
                editor={editor}
                setEditor={setEditor}
                gravar={(x) => gravar([{ bloco: 'economy', campo: 'adr', valor: x }], 'Cargas ADR')}
              />
              <AcaoCard
                id="truckmax"
                titulo="Caminhão no máximo"
                desc="As 5 skills no 6 e as 6 classes ADR liberadas"
                editor={editor}
                setEditor={setEditor}
                gravar={() =>
                  gravar(
                    [{ bloco: 'economy', campo: 'adr', valor: 63 }].concat(
                      TRUCK_SKILLS.filter((s) => valores.skills[s[0]] != null).map((s) => ({ bloco: 'economy', campo: s[0], valor: s[3] })),
                    ),
                    'Caminhão no máximo',
                  )
                }
              />
            </Cartoes>
          )}

          {aba === 'perfil' && (
            <Cartoes>
              <XpCard
                id="money"
                titulo="Dinheiro"
                valor={valores.money}
                prefixo="€ "
                editor={editor}
                setEditor={setEditor}
                atalhos={[['+1 milhão', 1000000], ['+10 milhões', 10000000], ['+100 milhões', 100000000]]}
                gravar={(x) => gravar([{ bloco: 'bank', campo: 'money_account', valor: x }], 'Dinheiro')}
              />
              <div className="cp-edit-card resumo">
                <h3>Resumo do save</h3>
                <div className="cp-edit-kv">
                  <span>XP ônibus</span><b>{fmt(valores.busXp)}</b>
                  <span>XP caminhão</span><b>{fmt(valores.truckXp)}</b>
                  <span>ADR</span><b>{adrCount(valores.adr)} de 6</b>
                  <span>Dinheiro</span><b>€ {fmt(valores.money)}</b>
                  <span>Save de</span><b>{quando(mtimeTexto)}</b>
                </div>
              </div>
            </Cartoes>
          )}
        </>
      )}
    </section>
  )
}

function Cartoes({ children }: { children: ReactNode }) {
  return <div className="cp-edit-grid">{children}</div>
}

function XpCard({
  id, titulo, valor, prefixo, atalhos, editor, setEditor, gravar,
}: {
  id: string
  titulo: string
  valor: string | null
  prefixo?: string
  atalhos: [string, number][]
  editor: string | null
  setEditor: (id: string | null) => void
  gravar: (valor: number) => void | Promise<void>
}) {
  const [v, setV] = useState('')
  const aberto = editor === id
  const disponivel = valor != null
  return (
    <div className={`cp-edit-card${aberto ? ' aberto' : ''}${disponivel ? '' : ' off'}`}>
      <div className="cp-edit-top" onClick={() => disponivel && setEditor(aberto ? null : id)}>
        <div>
          <h3>{titulo}</h3>
          <p>{disponivel ? `${prefixo ?? ''}${fmt(valor)}` : 'Não disponível neste save'}</p>
        </div>
        {disponivel && <button type="button" className="cp-edit-open">{aberto ? 'Fechar' : 'Editar ✎'}</button>}
      </div>
      {aberto && (
        <div className="cp-edit-body">
          <input
            type="number"
            min={0}
            step={1}
            defaultValue={valor ?? ''}
            onChange={(e) => setV(e.target.value)}
            placeholder={valor ?? '0'}
          />
          <div className="cp-edit-atalhos">
            {atalhos.map(([t, n]) => (
              <button key={t} type="button" onClick={() => setV(String(n))}>{t}</button>
            ))}
          </div>
          <button
            type="button"
            className="cp-edit-save"
            onClick={() => {
              const x = (v || valor || '0').trim()
              if (!inteiro(x)) return
              void gravar(Number(x))
            }}
          >
            Salvar
          </button>
        </div>
      )}
    </div>
  )
}

function SkillsCard({
  id, titulo, skills, valores, editor, setEditor, gravar,
}: {
  id: string
  titulo: string
  skills: [string, string, string, number][]
  valores: ValoresSave
  editor: string | null
  setEditor: (id: string | null) => void
  gravar: (mudancas: Mudanca[]) => void | Promise<void>
}) {
  const presentes = skills.filter((s) => valores.skills[s[0]] != null)
  const [niveis, setNiveis] = useState<Record<string, number>>({})
  const aberto = editor === id
  const nivelDe = (k: string) => niveis[k] ?? Number(valores.skills[k] ?? 0)
  return (
    <div className={`cp-edit-card${aberto ? ' aberto' : ''}${presentes.length ? '' : ' off'}`}>
      <div className="cp-edit-top" onClick={() => presentes.length && setEditor(aberto ? null : id)}>
        <div>
          <h3>{titulo}</h3>
          <p>{presentes.length ? presentes.map((s) => valores.skills[s[0]]).join(' · ') : 'Não disponível neste save'}</p>
        </div>
        {presentes.length > 0 && <button type="button" className="cp-edit-open">{aberto ? 'Fechar' : 'Editar ✎'}</button>}
      </div>
      {aberto && (
        <div className="cp-edit-body">
          {presentes.map(([k, nome, desc, max]) => (
            <div key={k} className="cp-edit-skill">
              <div className="nm">
                <b>{nome}</b>
                <span>{desc}</span>
              </div>
              <div className="seg">
                {Array.from({ length: max + 1 }, (_, i) => (
                  <button key={i} type="button" aria-pressed={nivelDe(k) === i} onClick={() => setNiveis((o) => ({ ...o, [k]: i }))}>
                    {i}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <div className="cp-edit-atalhos">
            <button
              type="button"
              onClick={() => setNiveis(Object.fromEntries(presentes.map((s) => [s[0], s[3]])))}
            >
              ⭐ Tudo no máximo
            </button>
          </div>
          <button
            type="button"
            className="cp-edit-save"
            onClick={() => void gravar(presentes.map((s) => ({ bloco: 'economy', campo: s[0], valor: nivelDe(s[0]) })))}
          >
            Salvar
          </button>
        </div>
      )}
    </div>
  )
}

function AdrCard({
  valor, editor, setEditor, gravar,
}: {
  valor: string | null
  editor: string | null
  setEditor: (id: string | null) => void
  gravar: (valor: number) => void | Promise<void>
}) {
  const inicial = parseInt(valor || '0', 10)
  const [bits, setBits] = useState(inicial)
  const aberto = editor === 'adr'
  const disponivel = valor != null
  return (
    <div className={`cp-edit-card${aberto ? ' aberto' : ''}${disponivel ? '' : ' off'}`}>
      <div className="cp-edit-top" onClick={() => disponivel && setEditor(aberto ? null : 'adr')}>
        <div>
          <h3>Cargas ADR</h3>
          <p>{disponivel ? `${adrCount(valor)} de 6 liberadas` : 'Não disponível neste save'}</p>
        </div>
        {disponivel && <button type="button" className="cp-edit-open">{aberto ? 'Fechar' : 'Editar ✎'}</button>}
      </div>
      {aberto && (
        <div className="cp-edit-body">
          <div className="cp-edit-adr">
            {ADR.map((nome, i) => (
              <label key={nome}>
                <input
                  type="checkbox"
                  checked={(bits & (1 << i)) !== 0}
                  onChange={(e) => setBits((b) => (e.target.checked ? b | (1 << i) : b & ~(1 << i)))}
                />
                {nome}
              </label>
            ))}
          </div>
          <button type="button" className="cp-edit-save" onClick={() => void gravar(bits)}>
            Salvar
          </button>
        </div>
      )}
    </div>
  )
}

function AcaoCard({
  id, titulo, desc, editor, setEditor, gravar,
}: {
  id: string
  titulo: string
  desc: string
  editor: string | null
  setEditor: (id: string | null) => void
  gravar: () => void | Promise<void>
}) {
  const aberto = editor === id
  return (
    <div className={`cp-edit-card${aberto ? ' aberto' : ''}`}>
      <div className="cp-edit-top" onClick={() => setEditor(aberto ? null : id)}>
        <div>
          <h3>{titulo}</h3>
          <p>{desc}</p>
        </div>
        <button type="button" className="cp-edit-open">{aberto ? 'Fechar' : 'Aplicar'}</button>
      </div>
      {aberto && (
        <div className="cp-edit-body">
          <p className="cp-srv-dim">{desc}. Feche o jogo antes de salvar.</p>
          <button type="button" className="cp-edit-save" onClick={() => void gravar()}>
            Aplicar agora
          </button>
        </div>
      )}
    </div>
  )
}
