/** Eucatur Play (dez/2026): ícones do menu lateral — um traço só, consistentes, no estilo do redesign dourado. */

const P: Record<string, string> = {
  // seções Eucatur
  inicio: 'M3 11l9-7 9 7v9H3zM9 20v-6h6v6',
  servidores: 'M3 6h18v5H3zM3 13h18v5H3zM7 8.5h.01M7 15.5h.01',
  mapa: 'M9 4L4 6v14l5-2 6 2 5-2V4l-5 2-6-2zM9 4v14M15 6v14',
  linhas: 'M5 5h14v4H5zM5 15h14v4H5zM12 9v6',
  mixer: 'M4 9h4l5-4v14l-5-4H4zM16.5 8.5a5 5 0 010 7M19 6a8.5 8.5 0 010 12',
  perfil: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 20a8 8 0 0116 0',
  editar: 'M4 20h4L18 10l-4-4L4 16zM14 6l4 4',
  downloads: 'M12 3v11M8 10l4 4 4-4M5 20h14',
  // seções principais
  screen: 'M3 5h18v11H3zM8 20h8M12 16v4',
  controls: 'M2 8h20v8H2zM6 12h.01M10 12h.01M14 12h.01M18 12h.01',
  customize: 'M12 3v3M12 18v3M5 5l2 2M17 17l2 2M3 12h3M18 12h3M5 19l2-2M17 7l2-2M12 15a3 3 0 100-6 3 3 0 000 6z',
  accounts: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 20a8 8 0 0116 0',
  setup: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19 12l2-1-1-3-2 .5-1.5-1.5.5-2-3-1-1 2h-2l-1-2-3 1 .5 2L4 8.5 2 8 1 11l2 1v0l-2 1 1 3 2-.5 1.5 1.5-.5 2 3 1 1-2h2l1 2 3-1-.5-2L20 15l2 .5 1-3-2-1z',
  about: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 11v5M12 8h.01',
  support: 'M12 21a9 9 0 100-18 9 9 0 000 18zM9.5 9a2.5 2.5 0 014.5 1.5c0 1.5-2 2-2 3.5M12 17h.01',
}

export function NavIcon({ k }: { k: string }) {
  const d = P[k]
  if (!d) return null
  return (
    <svg className="cp-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  )
}
