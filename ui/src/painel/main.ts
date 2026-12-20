import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import './painel.css'

/**
 * Eucatur Play (dez/2026): the Eucatur panel over the game (F9, app/src/painel.rs): the site's Servidores page
 * in its compact form (`painel=1`), in a frame. The page asks the app, through this frame's parent, for what
 * only the PC knows or does — the profiles' mods (`mods`), opening the game (`abrir`) — and, in the panel,
 * to close it (`fechar`) and to connect (`conectar`). Only the frame's own messages, from the site, are answered.
 */
const SITE = 'https://telemetria.comunidadeucatur.top'
const PAGE = `${SITE}/central-eucatur/servidores?central=1&painel=1`
const siteOrigin = new URL(SITE).origin
const frame = document.getElementById('site') as HTMLIFrameElement

type Ask = { eucPlay?: number; id?: number; acao?: string; resp?: boolean; dados?: Record<string, unknown> }

async function run(acao: string | undefined, dados: Record<string, unknown>): Promise<unknown> {
  switch (acao) {
    case 'ola':
      return { app: 'Eucatur Play', recursos: ['mods', 'abrir', 'painel'] }
    case 'mods':
      return invoke('eucatur_meus_mods')
    case 'abrir':
      return { jaAberto: await invoke<boolean>('eucatur_abrir_jogo') }
    case 'fechar':
      return invoke('eucatur_painel_fechar')
    case 'conectar':
      return invoke('eucatur_conectar', { servidor: String(dados.servidor ?? '') })
    default:
      throw new Error('Pedido desconhecido.')
  }
}

window.addEventListener('message', (event) => {
  const from = frame.contentWindow
  const ask = event.data as Ask | null
  if (!from || event.source !== from || event.origin !== siteOrigin) return
  if (!ask || ask.eucPlay !== 1 || ask.resp || typeof ask.id !== 'number') return
  const reply = (dados: unknown, erro?: string) =>
    from.postMessage({ eucPlay: 1, resp: true, id: ask.id, dados, erro }, siteOrigin)
  run(ask.acao, ask.dados ?? {}).then(
    (dados) => reply(dados ?? null),
    (error) => reply(null, typeof error === 'string' ? error : String((error as Error)?.message ?? error)),
  )
})

// Esc closes the panel even before the page has the keyboard.
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') void invoke('eucatur_painel_fechar')
})

// Opened again (F9): the page refreshes who's online, and gets the keyboard.
listen('painel-aberto', () => {
  frame.contentWindow?.postMessage({ eucPlay: 1, aviso: 'aberto' }, siteOrigin)
  frame.focus()
}).catch(() => {})
frame.src = PAGE
