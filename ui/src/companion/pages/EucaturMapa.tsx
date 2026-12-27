import { useEffect, useRef, useState } from 'react'
import maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { apiComToken, SITE, tokenSalvo, useEucaturAuth } from '../eucaturAuth'

/**
 * Eucatur Play (dez/2026): the Mapa ao vivo screen, native. MapLibre GL draws the game's map from the app's
 * token endpoints (map-info, tiles, vetor — token in a header), styled like the site's GPS ("noite" theme), and
 * it follows the driver's own truck (`/api/play/dados`) while showing the community's trucks live
 * (`/api/play/comboio`), placed by the GPS's game→map projection. The driver can drag to stop following. Route
 * and alerts are the next layers. No browser. Owner 2026-12-20.
 */

type Bounds = { x1: number; y1: number; x2: number; y2: number }
type MapaInfo = {
  ok: boolean
  available?: boolean
  vetor?: boolean
  minZoom?: number
  maxZoom?: number
  bounds?: Bounds
  mapa?: { id: string; nome: string }
  mapas?: { id: string; nome: string }[]
}
type Pos = { x: number; z: number; h: number; kmh: number; parado: boolean }
type Caminhao = Pos & { id: string; nome: string; destino: string; veiculo: string }
type Nav = { status?: string; routeId?: number; along?: number; total?: number }
type Dados = { ok: boolean; dirigindo?: boolean; navegacao?: Nav | null } & Partial<Pos>
type Manobra = { at: number; type: string; modifier: string; nome?: string }
type Rota = { ok: boolean; id?: number; points?: number[]; maneuvers?: Manobra[] }
type Alerta = { id: string | number; t: string; x: number; z: number }

/** The GPS's maneuver phrasing (gpsPage.js PHRASE). */
const PHRASE: Record<string, string> = {
  'turn|right': 'Vire à direita',
  'turn|left': 'Vire à esquerda',
  'turn|slight right': 'Vire levemente à direita',
  'turn|slight left': 'Vire levemente à esquerda',
  'turn|sharp right': 'Vire acentuadamente à direita',
  'turn|sharp left': 'Vire acentuadamente à esquerda',
  'turn|uturn': 'Faça o retorno',
  'fork|right': 'Mantenha-se à direita',
  'fork|left': 'Mantenha-se à esquerda',
  'roundabout|straight': 'Na rotatória, siga em frente',
  'roundabout|right': 'Na rotatória, saia à direita',
  'roundabout|left': 'Na rotatória, saia à esquerda',
  'roundabout|uturn': 'Na rotatória, faça o retorno',
  'new name|straight': 'Siga em frente',
  'continue|straight': 'Siga em frente',
}
function fraseManobra(m: Manobra): string {
  if (m.type === 'arrive') return 'Você chegou ao destino'
  if (m.type === 'ferry') return (m.modifier === 'train' ? 'Pegue o trem' : 'Pegue a balsa') + (m.nome ? ' para ' + m.nome : '')
  return PHRASE[`${m.type}|${m.modifier}`] ?? 'Siga pela rota'
}
/** The GPS's distance phrasing (speakDist, scale 1). */
function textoDist(m: number): string {
  if (m >= 1000) {
    const k = Math.round(m / 500) / 2
    return 'Em ' + (k === 1 ? '1 quilômetro' : `${k.toLocaleString('pt-BR')} quilômetros`)
  }
  if (m < 20) return 'Agora'
  if (m < 100) return 'Em ' + Math.round(m / 10) * 10 + ' metros'
  return 'Em ' + Math.round(m / 50) * 50 + ' metros'
}

const ALERTAS: { tipo: string; ic: string; nome: string }[] = [
  { tipo: 'radar', ic: '📷', nome: 'Radar' },
  { tipo: 'lombada', ic: '🛑', nome: 'Lombada' },
  { tipo: 'policia', ic: '🚓', nome: 'Polícia' },
  { tipo: 'acidente', ic: '💥', nome: 'Acidente' },
  { tipo: 'transito', ic: '🚧', nome: 'Trânsito parado' },
  { tipo: 'perigo', ic: '⚠️', nome: 'Perigo na pista' },
]
const ALERTA_IC = Object.fromEntries(ALERTAS.map((a) => [a.tipo, a.ic]))

const T = { bg: '#151c22', casing: '#06090b', road: '#62707d', main: '#a88d45' }
const CHAVE_ZOOM = 'eucatur-mapa-zoom'
/** O último zoom escolhido (11 na primeira vez). */
function zoomGuardado(): number {
  try {
    const z = Number(localStorage.getItem(CHAVE_ZOOM))
    if (Number.isFinite(z) && z >= 3 && z <= 16) return z
  } catch {
    // sem armazenamento
  }
  return 11
}
const w = (a: number, b: number) => ['interpolate', ['exponential', 1.6], ['zoom'], 6, a, 13, b]

/** The game→map projection the GPS uses (gpsPage.js toLngLat): game (x,z) within bounds → [lng,lat]. */
function toLngLat(x: number, z: number, b: Bounds): [number, number] {
  const px = (x - b.x1) / (b.x2 - b.x1)
  const py = (z - b.y1) / (b.y2 - b.y1)
  return [px * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - 2 * py))) * 180) / Math.PI]
}

type Linha = { type: 'Feature'; geometry: { type: 'LineString'; coordinates: [number, number][] }; properties: Record<string, never> }
const linha = (coords: [number, number][]): Linha => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: coords }, properties: {} })

/** Splits the route (flat game [x,z,…]) into done/remaining at `along` metres, converting to [lng,lat]. */
function dividirRota(pts: number[], along: number, b: Bounds): { done: [number, number][]; rem: [number, number][] } {
  const done: [number, number][] = []
  const rem: [number, number][] = []
  let acc = 0
  let partiu = false
  let px: number | null = null
  let pz: number | null = null
  for (let i = 0; i + 1 < pts.length; i += 2) {
    const x = pts[i]
    const z = pts[i + 1]
    const ll = toLngLat(x, z, b)
    if (partiu) {
      rem.push(ll)
    } else if (px === null || pz === null) {
      done.push(ll)
    } else {
      const seg = Math.hypot(x - px, z - pz)
      if (acc + seg >= along && seg > 0) {
        const f = (along - acc) / seg
        const corte = toLngLat(px + (x - px) * f, pz + (z - pz) * f, b)
        done.push(corte)
        rem.push(corte, ll)
        partiu = true
      } else {
        acc += seg
        done.push(ll)
      }
    }
    px = x
    pz = z
  }
  return { done, rem }
}

function elementoCaminhao(me: boolean): HTMLDivElement {
  const el = document.createElement('div')
  el.className = me ? 'cp-mapa-truck eu' : 'cp-mapa-truck'
  el.innerHTML = '<span class="seta">▲</span>'
  return el
}

export function EucaturMapa() {
  const { estado, entrar } = useEucaturAuth()
  const box = useRef<HTMLDivElement>(null)
  const mapRef = useRef<maplibregl.Map | null>(null)
  const boundsRef = useRef<Bounds | null>(null)
  const marcadores = useRef<Map<string, maplibregl.Marker>>(new Map())
  const meuMarcador = useRef<maplibregl.Marker | null>(null)
  const seguindo = useRef(true)
  const jaCentrou = useRef(false)
  const rotaId = useRef<number | null>(null)
  const rotaPts = useRef<number[] | null>(null)
  const alertaMarc = useRef<Map<string, maplibregl.Marker>>(new Map())
  const rotaMan = useRef<Manobra[] | null>(null)
  const faladas = useRef<Map<string, number>>(new Map())
  const vozRef = useRef(true)
  // dez/2026: só fala o aparelho que tem a vez (a mesma escolha da Ponte e do GPS do site: /api/play/voz-lider).
  // Antes o Mapa falava sempre, junto com a Ponte — as duas vozes se atropelavam.
  const lider = useRef({ sou: true, em: 0 })
  const tickN = useRef(0)
  const [erro, setErro] = useState<string | null>(null)
  const [nome, setNome] = useState<string | null>(null)
  const [online, setOnline] = useState(0)
  const [menuAlerta, setMenuAlerta] = useState(false)
  const [avisoAlerta, setAvisoAlerta] = useState<string | null>(null)
  const [manobra, setManobra] = useState<{ frase: string; dist: string } | null>(null)
  const [vozOn, setVozOn] = useState(true)

  useEffect(() => {
    if (estado.kind !== 'dentro') return
    const id = 'mapa-' + Math.random().toString(36).slice(2, 10)
    const bater = (sair = false) => {
      void apiComToken<{ ok: boolean; lider?: boolean }>('/api/play/voz-lider', {
        id,
        prio: document.hidden ? 1 : 3,
        sair,
        nome: 'Mapa do Eucatur Play',
      }).then(({ data }) => {
        if (data && data.ok) lider.current = { sou: !!data.lider, em: Date.now() }
      })
    }
    bater()
    const t = window.setInterval(() => bater(), 5000)
    const vis = () => bater()
    document.addEventListener('visibilitychange', vis)
    return () => {
      window.clearInterval(t)
      document.removeEventListener('visibilitychange', vis)
      bater(true)
    }
  }, [estado.kind])

  useEffect(() => {
    if (estado.kind !== 'dentro' || !box.current) return
    let vivo = true
    let poll: number | null = null
    void (async () => {
      const token = tokenSalvo() ?? ''
      const { data: info } = await apiComToken<MapaInfo>('/api/play/mapa-info')
      if (!vivo || !box.current) return
      if (!info.ok || !info.available) {
        setErro('O mapa ainda não foi instalado no servidor.')
        return
      }
      boundsRef.current = info.bounds ?? null
      setNome(info.mapas && info.mapas.length > 1 ? (info.mapa?.nome ?? null) : null)
      const principal = !info.mapa || info.mapa.id === 'principal'
      const sufixo = principal ? '' : `/m/${info.mapa?.id}`
      const tiles = `${SITE}/api/play/mapa-tiles${sufixo}/{z}/{x}/{y}.png`
      const vetorUrl = `${SITE}/api/play/mapa-vetor${sufixo}/{z}/{x}/{y}.pbf`

      const sources: Record<string, unknown> = {}
      const layers: unknown[] = [{ id: 'fundo', type: 'background', paint: { 'background-color': T.bg } }]
      const corPrincipal = ['case', ['==', ['get', 'c'], 1], T.main, T.road]
      if (info.vetor) {
        sources.vetor = { type: 'vector', tiles: [vetorUrl], minzoom: 0, maxzoom: 14 }
        layers.push(
          { id: 'cruzamentos-borda', type: 'line', source: 'vetor', 'source-layer': 'cruzamentos', minzoom: 7, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': T.casing, 'line-width': w(1.8, 22) } },
          { id: 'estradas-borda', type: 'line', source: 'vetor', 'source-layer': 'estradas', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': T.casing, 'line-width': w(2.4, 26) } },
          { id: 'cruzamentos', type: 'line', source: 'vetor', 'source-layer': 'cruzamentos', minzoom: 7, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': T.road, 'line-width': w(1, 16) } },
          { id: 'estradas', type: 'line', source: 'vetor', 'source-layer': 'estradas', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': corPrincipal, 'line-width': w(1.4, 19) } },
        )
      } else {
        sources.jogo = { type: 'raster', tiles: [tiles], tileSize: 256, minzoom: info.minZoom ?? 0, maxzoom: info.maxZoom ?? 7 }
        layers.push({ id: 'jogo', type: 'raster', source: 'jogo', paint: { 'raster-fade-duration': 0 } })
      }
      // Rota (estilo GPS): o trecho já feito em cinza, o que falta em azul com borda.
      sources.feito = { type: 'geojson', data: linha([]) }
      sources.rota = { type: 'geojson', data: linha([]) }
      layers.push(
        { id: 'feito', type: 'line', source: 'feito', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#8f98aa', 'line-width': w(3, 12), 'line-opacity': 0.7 } },
        { id: 'rota-borda', type: 'line', source: 'rota', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#0b4bb3', 'line-width': w(5, 22) } },
        { id: 'rota', type: 'line', source: 'rota', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#3b8cff', 'line-width': w(3.4, 15) } },
      )

      const map = new maplibregl.Map({
        container: box.current,
        attributionControl: false,
        renderWorldCopies: false,
        maxZoom: 14,
        minZoom: 2,
        zoom: 4,
        center: [0, 0],
        transformRequest: (url) =>
          url.startsWith(`${SITE}/api/play/mapa-`) ? { url, headers: { 'X-Euc-Token': token } } : undefined,
        style: { version: 8, sources, layers } as unknown as maplibregl.StyleSpecification,
      })
      mapRef.current = map
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right')
      map.on('error', () => {
        if (vivo) setErro('Não consegui carregar as imagens do mapa.')
      })
      // Se o motorista arrasta o mapa, paramos de seguir o caminhão dele.
      map.on('dragstart', () => (seguindo.current = false))
      map.on('zoomstart', (e: maplibregl.MapLibreEvent & { originalEvent?: unknown }) => {
        if (e.originalEvent) seguindo.current = false
      })
      // dez/2026: o zoom que a pessoa escolheu fica guardado — o Mapa já abre nele
      map.on('zoomend', (e: maplibregl.MapLibreEvent & { originalEvent?: unknown }) => {
        if (!e.originalEvent) return
        try {
          localStorage.setItem(CHAVE_ZOOM, String(Math.round(map.getZoom() * 100) / 100))
        } catch {
          // sem armazenamento
        }
      })

      const falar = (txt: string) => {
        if (!vozRef.current || !window.speechSynthesis) return
        // outro aparelho tem a vez (sem resposta do site há 20 s: fala — melhor em dobro do que mudo)
        if (!lider.current.sou && Date.now() - lider.current.em < 20000) return
        try {
          // não corta a fala anterior: o Windows enfileira (dez/2026, "as falas se atropelam")
          const u = new SpeechSynthesisUtterance(txt)
          u.lang = 'pt-BR'
          u.rate = 1.02
          window.speechSynthesis.speak(u)
        } catch {
          // sem voz
        }
      }

      const tick = async () => {
        const b = boundsRef.current
        if (!b) return
        const [meu, convoy] = await Promise.all([
          apiComToken<Dados>('/api/play/dados'),
          apiComToken<{ ok: boolean; comboio: Caminhao[] }>('/api/play/comboio'),
        ])
        if (!vivo) return

        // O meu caminhão: segue a câmera nele (até eu arrastar).
        const eu = meu.data
        if (eu.ok && eu.dirigindo && eu.x != null && eu.z != null) {
          const ll = toLngLat(eu.x, eu.z, b)
          if (!meuMarcador.current) {
            meuMarcador.current = new maplibregl.Marker({ element: elementoCaminhao(true), rotationAlignment: 'map' })
            meuMarcador.current.setLngLat(ll).addTo(map)
          } else meuMarcador.current.setLngLat(ll)
          meuMarcador.current.setRotation((eu.h ?? 0) * 360)
          if (seguindo.current) {
            map.easeTo({ center: ll, zoom: jaCentrou.current ? map.getZoom() : zoomGuardado(), duration: 700 })
            jaCentrou.current = true
          }
        } else if (meuMarcador.current) {
          meuMarcador.current.remove()
          meuMarcador.current = null
        }

        // A rota do GPS: busca a geometria quando o id muda; desenha feito/restante pelo progresso (along).
        const nav = eu.navegacao
        const fonteRota = map.getSource('rota') as maplibregl.GeoJSONSource | undefined
        const fonteFeito = map.getSource('feito') as maplibregl.GeoJSONSource | undefined
        if (eu.ok && eu.dirigindo && nav && nav.status === 'navegando' && nav.routeId != null) {
          if (nav.routeId !== rotaId.current) {
            rotaId.current = nav.routeId
            faladas.current.clear()
            const { data: rt } = await apiComToken<Rota>('/api/play/rota', { id: nav.routeId })
            rotaPts.current = rt.ok && Array.isArray(rt.points) ? rt.points : null
            rotaMan.current = rt.ok && Array.isArray(rt.maneuvers) ? rt.maneuvers : null
          }
          const along = nav.along ?? 0
          if (rotaPts.current) {
            const { done, rem } = dividirRota(rotaPts.current, along, b)
            fonteRota?.setData(linha(rem))
            fonteFeito?.setData(linha(done))
          }
          // Próxima manobra: banner + voz (fala uma vez longe e uma vez perto).
          const prox = rotaMan.current?.find((m) => m.at > along + 1) ?? null
          if (prox) {
            const dist = prox.at - along
            const frase = fraseManobra(prox)
            setManobra({ frase, dist: textoDist(dist) })
            const chave = `${rotaId.current}:${rotaMan.current?.indexOf(prox)}`
            const etapa = faladas.current.get(chave) ?? 0
            if (dist < 40 && etapa < 2) {
              falar(frase)
              faladas.current.set(chave, 2)
            } else if (dist < 350 && etapa < 1) {
              falar(`${textoDist(dist)}, ${frase}`)
              faladas.current.set(chave, 1)
            }
          } else setManobra(null)
        } else if (rotaId.current !== null) {
          rotaId.current = null
          rotaPts.current = null
          rotaMan.current = null
          setManobra(null)
          fonteRota?.setData(linha([]))
          fonteFeito?.setData(linha([]))
        }

        // Os outros caminhões.
        const data = convoy.data
        if (data.ok && Array.isArray(data.comboio)) {
          setOnline(data.comboio.length)
          const vistos = new Set<string>()
          const lls: [number, number][] = []
          for (const c of data.comboio) {
            vistos.add(c.id)
            const ll = toLngLat(c.x, c.z, b)
            lls.push(ll)
            let m = marcadores.current.get(c.id)
            if (!m) {
              m = new maplibregl.Marker({ element: elementoCaminhao(false), rotationAlignment: 'map' })
              m.setLngLat(ll).addTo(map)
              marcadores.current.set(c.id, m)
            } else m.setLngLat(ll)
            m.setRotation(c.h * 360)
            m.getElement().title = `${c.nome} · ${c.kmh} km/h${c.destino ? ' → ' + c.destino : ''}`
            m.getElement().classList.toggle('parado', c.parado)
          }
          for (const [id, m] of marcadores.current) {
            if (!vistos.has(id)) {
              m.remove()
              marcadores.current.delete(id)
            }
          }
          // Não estou dirigindo e ainda não centrei: enquadra quem está na estrada.
          if (!jaCentrou.current && !(eu.ok && eu.dirigindo) && lls.length && seguindo.current) {
            const bb = new maplibregl.LngLatBounds(lls[0], lls[0])
            for (const ll of lls) bb.extend(ll)
            map.fitBounds(bb, { padding: 80, maxZoom: 10, duration: 700 })
            jaCentrou.current = true
          }
        }

        // Alertas da comunidade (a cada ~12s): radar, lombada, polícia, acidente, trânsito, perigo.
        tickN.current += 1
        if (tickN.current % 4 === 1) {
          const { data: al } = await apiComToken<{ ok: boolean; alertas: Alerta[] }>('/api/play/alertas')
          if (vivo && al.ok && Array.isArray(al.alertas)) {
            const vistos = new Set<string>()
            for (const a of al.alertas) {
              const key = String(a.id)
              vistos.add(key)
              if (alertaMarc.current.has(key)) continue
              const el = document.createElement('div')
              el.className = 'cp-mapa-alerta'
              el.textContent = ALERTA_IC[a.t] ?? '⚠️'
              alertaMarc.current.set(key, new maplibregl.Marker({ element: el }).setLngLat(toLngLat(a.x, a.z, b)).addTo(map))
            }
            for (const [key, m] of alertaMarc.current) {
              if (!vistos.has(key)) {
                m.remove()
                alertaMarc.current.delete(key)
              }
            }
          }
        }
      }

      map.on('load', () => {
        void tick()
        poll = window.setInterval(() => void tick(), 3000)
      })
    })()
    return () => {
      vivo = false
      if (poll) window.clearInterval(poll)
      for (const m of marcadores.current.values()) m.remove()
      marcadores.current.clear()
      for (const m of alertaMarc.current.values()) m.remove()
      alertaMarc.current.clear()
      meuMarcador.current?.remove()
      meuMarcador.current = null
      window.speechSynthesis?.cancel()
      mapRef.current?.remove()
      mapRef.current = null
      jaCentrou.current = false
      seguindo.current = true
    }
  }, [estado.kind])

  const reportar = async (tipo: string) => {
    setMenuAlerta(false)
    const { data } = await apiComToken<{ ok: boolean; erro?: string }>('/api/play/alertas/reportar', { tipo })
    setAvisoAlerta(data.ok ? 'Alerta marcado. Valeu!' : (data.erro ?? 'Não deu para marcar.'))
    window.setTimeout(() => setAvisoAlerta(null), 3000)
  }

  if (estado.kind !== 'dentro') {
    return (
      <section className="cp-srv" aria-label="Mapa ao vivo">
        <div className="cp-srv-head">
          <div className="cp-srv-flag">Mapa ao vivo</div>
          <h1>Mapa ao vivo</h1>
          <p>Veja o mapa do jogo e os caminhões da comunidade em tempo real.</p>
        </div>
        <div className="cp-perfil-login">
          <p>Entre com o seu Discord para abrir o mapa. O login acontece numa janela aqui dentro do app.</p>
          {estado.kind === 'codigo' && <div className="cod">{estado.codigo}</div>}
          {estado.kind === 'erro' && <div className="cp-srv-note cp-srv-bad">{estado.motivo}</div>}
          <button type="button" className="cp-perfil-discord" onClick={() => void entrar()}>Entrar com Discord</button>
        </div>
      </section>
    )
  }

  return (
    <section className="cp-mapa" aria-label="Mapa ao vivo">
      <div ref={box} className="cp-mapa-canvas" />
      <div className="cp-mapa-chip">
        {nome ? `🗺️ ${nome} · ` : ''}
        {online} {online === 1 ? 'caminhão' : 'caminhões'} ao vivo
      </div>
      <button
        type="button"
        className="cp-mapa-voz"
        onClick={() => {
          const n = !vozOn
          setVozOn(n)
          vozRef.current = n
          if (!n) window.speechSynthesis?.cancel()
        }}
        title="Voz do GPS"
      >
        {vozOn ? '🔊' : '🔇'}
      </button>
      {manobra && (
        <div className="cp-mapa-manobra">
          <span className="d">{manobra.dist}</span>
          <span className="f">{manobra.frase}</span>
        </div>
      )}
      {erro && <div className="cp-mapa-erro">{erro}</div>}
      <button
        type="button"
        className="cp-mapa-recentrar"
        onClick={() => {
          seguindo.current = true
          jaCentrou.current = false
        }}
      >
        ◎ Seguir meu caminhão
      </button>
      <div className="cp-mapa-avisar">
        {menuAlerta && (
          <div className="cp-mapa-menu">
            {ALERTAS.map((a) => (
              <button key={a.tipo} type="button" onClick={() => void reportar(a.tipo)}>
                <span>{a.ic}</span>
                {a.nome}
              </button>
            ))}
          </div>
        )}
        <button type="button" className="cp-mapa-fab" onClick={() => setMenuAlerta((v) => !v)} title="Avisar a comunidade">
          ⚠️
        </button>
      </div>
      {avisoAlerta && <div className="cp-mapa-toast">{avisoAlerta}</div>}
    </section>
  )
}
