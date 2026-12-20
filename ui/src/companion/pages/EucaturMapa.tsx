import { useEffect, useRef, useState } from 'react'
import maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { apiComToken, SITE, tokenSalvo, useEucaturAuth } from '../eucaturAuth'

/**
 * Eucatur Play (dez/2026): the Mapa ao vivo screen, native. It draws the game's map with MapLibre GL (the engine
 * the site's GPS uses), reading the map config and tiles from the app's token endpoints (`/api/play/mapa-info`,
 * `/mapa-tiles`, `/mapa-vetor`) with the token in a header, and shows the community's trucks live
 * (`/api/play/comboio`), placed by the same game→map projection the GPS uses. Route and alerts are the next
 * layers. No browser. Owner 2026-12-20.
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
type Caminhao = {
  id: string
  nome: string
  x: number
  z: number
  h: number
  kmh: number
  parado: boolean
  destino: string
  veiculo: string
}

const w = (a: number, b: number) => ['interpolate', ['exponential', 1.6], ['zoom'], 6, a, 13, b]

/** The game→map projection the GPS uses (gpsPage.js toLngLat): game (x,z) within bounds → a [lng,lat]. */
function toLngLat(x: number, z: number, b: Bounds): [number, number] {
  const px = (x - b.x1) / (b.x2 - b.x1)
  const py = (z - b.y1) / (b.y2 - b.y1)
  const lng = px * 360 - 180
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * py))) * 180) / Math.PI
  return [lng, lat]
}

/** A truck marker: an arrow that turns with the heading, plus a label. */
function fazerElemento(c: Caminhao): HTMLDivElement {
  const el = document.createElement('div')
  el.className = 'cp-mapa-truck'
  el.innerHTML = `<span class="seta">▲</span><span class="rot">${c.nome}</span>`
  el.title = `${c.nome} · ${c.kmh} km/h${c.destino ? ' → ' + c.destino : ''}`
  return el
}

export function EucaturMapa() {
  const { estado, entrar } = useEucaturAuth()
  const box = useRef<HTMLDivElement>(null)
  const mapRef = useRef<maplibregl.Map | null>(null)
  const boundsRef = useRef<Bounds | null>(null)
  const marcadores = useRef<Map<string, maplibregl.Marker>>(new Map())
  const [erro, setErro] = useState<string | null>(null)
  const [nome, setNome] = useState<string | null>(null)
  const [online, setOnline] = useState(0)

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
      const layers: unknown[] = [{ id: 'fundo', type: 'background', paint: { 'background-color': '#0e1416' } }]
      if (info.vetor) {
        sources.vetor = { type: 'vector', tiles: [vetorUrl], minzoom: 0, maxzoom: 14 }
        layers.push(
          { id: 'estradas-borda', type: 'line', source: 'vetor', 'source-layer': 'estradas', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#2a3138', 'line-width': w(2.4, 26) } },
          { id: 'estradas', type: 'line', source: 'vetor', 'source-layer': 'estradas', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#aeb6bd', 'line-width': w(1.4, 19) } },
        )
      } else {
        sources.jogo = { type: 'raster', tiles: [tiles], tileSize: 256, minzoom: info.minZoom ?? 0, maxzoom: info.maxZoom ?? 7 }
        layers.push({ id: 'jogo', type: 'raster', source: 'jogo', paint: { 'raster-fade-duration': 0 } })
      }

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

      const atualizarComboio = async () => {
        const b = boundsRef.current
        if (!b) return
        const { data } = await apiComToken<{ ok: boolean; comboio: Caminhao[] }>('/api/play/comboio')
        if (!vivo || !data.ok || !Array.isArray(data.comboio)) return
        setOnline(data.comboio.length)
        const vistos = new Set<string>()
        let primeiro: [number, number] | null = null
        for (const c of data.comboio) {
          vistos.add(c.id)
          const ll = toLngLat(c.x, c.z, b)
          if (!primeiro) primeiro = ll
          let m = marcadores.current.get(c.id)
          if (!m) {
            m = new maplibregl.Marker({ element: fazerElemento(c), rotationAlignment: 'map' })
            m.setLngLat(ll).addTo(map)
            marcadores.current.set(c.id, m)
          } else {
            m.setLngLat(ll)
            const el = m.getElement()
            el.title = `${c.nome} · ${c.kmh} km/h${c.destino ? ' → ' + c.destino : ''}`
          }
          m.setRotation(c.h * 360)
          m.getElement().classList.toggle('parado', c.parado)
        }
        for (const [id, m] of marcadores.current) {
          if (!vistos.has(id)) {
            m.remove()
            marcadores.current.delete(id)
          }
        }
        // Primeira carga: se ninguém centralizou ainda, mostra onde o pessoal está.
        if (primeiro && !map.getCenter().lng && !map.getCenter().lat) map.jumpTo({ center: primeiro, zoom: 6 })
      }

      map.on('load', () => {
        void atualizarComboio()
        poll = window.setInterval(() => void atualizarComboio(), 3000)
      })
    })()
    return () => {
      vivo = false
      if (poll) window.clearInterval(poll)
      for (const m of marcadores.current.values()) m.remove()
      marcadores.current.clear()
      mapRef.current?.remove()
      mapRef.current = null
    }
  }, [estado.kind])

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
      {erro && <div className="cp-mapa-erro">{erro}</div>}
      <div className="cp-mapa-base">Rota e alertas chegam nas próximas versões</div>
    </section>
  )
}
