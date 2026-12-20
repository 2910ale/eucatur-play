/**
 * Eucatur Play (dez/2026): the ETS2/ATS save codec and field editing, ported from the community's Bus Tools
 * (owner 2026-12-20: "fizemos um app para editar perfil… colocar junto no app ficaria show"). The native
 * "Editar perfil" screen uses it: the app's Rust reads the save's bytes and writes the plain text back; the
 * decrypting (ScsC = AES-256-CBC + zlib) and the field changes happen here, in the window (Chromium), exactly as
 * Bus Tools did in the browser. The game loads a plain-text save, so we always write plain text.
 */

/** The fixed key ETS2/ATS encrypt saves with (ScsC). */
const SII_KEY = new Uint8Array([
  0x2a, 0x5f, 0xcb, 0x17, 0x91, 0xd2, 0x2f, 0xb6, 0x02, 0x45, 0xb3, 0xd8, 0x36, 0x9e, 0xd0, 0xb2, 0xc2, 0x73, 0x71,
  0x56, 0x3f, 0xbf, 0x1f, 0x3c, 0x9e, 0xdf, 0x6b, 0x11, 0x82, 0x5a, 0x5d, 0x0a,
])

const ascii = (b: Uint8Array) => String.fromCharCode(...b)

async function inflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** Decodes a save (bytes) to its SII text: ScsC → AES-CBC + zlib, SiiN → text; BSII (binary) isn't supported. */
export async function decodeSii(buf: ArrayBuffer | Uint8Array): Promise<string> {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf)
  const sig = ascii(u8.subarray(0, 4))
  if (sig === 'ScsC') {
    const key = await crypto.subtle.importKey('raw', SII_KEY as BufferSource, { name: 'AES-CBC' }, false, ['decrypt'])
    const plain = new Uint8Array(
      await crypto.subtle.decrypt({ name: 'AES-CBC', iv: u8.slice(36, 52) as BufferSource }, key, u8.slice(56) as BufferSource),
    )
    return decodeSii(await inflate(plain))
  }
  if (sig === 'SiiN') return new TextDecoder('utf-8').decode(u8)
  if (sig === 'BSII')
    throw new Error('Save em formato binário (BSII). No config.cfg use uset g_save_format "0" ou "2" e salve o jogo de novo.')
  throw new Error('Arquivo não reconhecido como save.')
}

export type Bloco = { start: number; end: number }

/** The first block of a type (e.g. "economy", "bank") in the SII text: the span between its `{` and its `\n}`. */
export function findBlock(text: string, type: string): Bloco | null {
  const m = new RegExp('(^|\\n)' + type + ' : [^\\n]*\\{').exec(text)
  if (!m) return null
  const start = m.index + m[0].length
  const end = text.indexOf('\n}', start)
  return end < 0 ? null : { start, end }
}

export function getField(text: string, blk: Bloco | null, name: string): string | null {
  if (!blk) return null
  const m = new RegExp('\\n ' + name + ': ([^\\r\\n]*)').exec(text.slice(blk.start, blk.end))
  return m ? m[1].trim() : null
}

export function setField(text: string, blk: Bloco, name: string, value: string | number): string {
  const seg = text.slice(blk.start, blk.end)
  const re = new RegExp('(\\n ' + name + ': )[^\\r\\n]*')
  if (!re.test(seg)) throw new Error(`Campo '${name}' não encontrado.`)
  return text.slice(0, blk.start) + seg.replace(re, '$1' + value) + text.slice(blk.end)
}

/** A change to apply: which block, which field, the new value. */
export type Mudanca = { bloco: string; campo: string; valor: string | number }

/** Applies the changes to the SII text; returns the new text and the list of what changed (for the message). */
export function aplicarMudancas(text: string, mudancas: Mudanca[]): { texto: string; feitas: string[] } {
  let t = text
  const feitas: string[] = []
  for (const { bloco, campo, valor } of mudancas) {
    const b = findBlock(t, bloco)
    const antes = getField(t, b, campo)
    if (antes === null) throw new Error(`Campo ${campo} não existe nesse save.`)
    if (String(antes) === String(valor)) continue
    t = setField(t, b as Bloco, campo, valor)
    feitas.push(`${campo}: ${antes} → ${valor}`)
  }
  return { texto: t, feitas }
}

/** The skills and fields, as Bus Tools had them. [campo, nome, descrição, máximo]. */
export const BUS_SKILLS: [string, string, string, number][] = [
  ['long_duty', 'Longer Duties', 'Mais paradas por linha · +receita e XP', 3],
  ['tight_schedule', 'Demanding Timetables', 'Horários apertados · até +40% de XP', 3],
  ['satisfaction_decrease', 'Premium Service', 'Passageiros exigentes · +receita', 3],
  ['low_acceleration', 'Cushioned Journey', 'Viagem suave · +receita e XP', 3],
  ['satisfaction_increase', 'Passenger Favourite', '+ satisfação dos passageiros', 3],
  ['ecodriving', 'Ecodriving', 'Economia de combustível', 3],
]
export const TRUCK_SKILLS: [string, string, string, number][] = [
  ['long_dist', 'Longa distância', 'Fretes mais longos', 6],
  ['heavy', 'Carga de alto valor', 'Cargas valiosas pagam mais', 6],
  ['fragile', 'Carga frágil', 'Cargas frágeis', 6],
  ['urgent', 'Entrega just-in-time', 'Prazos curtos pagam mais', 6],
  ['mechanical', 'Ecodriving', 'Economia de combustível', 6],
]
export const ADR = ['Explosivos', 'Gases', 'Líquidos inflamáveis', 'Sólidos inflamáveis', 'Tóxicos', 'Corrosivos']

/** How many ADR classes a bitmask frees. */
export function adrCount(a: string | null): number {
  const n = parseInt(a || '0', 10)
  let c = 0
  for (let i = 0; i < 6; i++) if (n & (1 << i)) c++
  return c
}

export type ValoresSave = {
  busXp: string | null
  truckXp: string | null
  adr: string | null
  money: string | null
  skills: Record<string, string | null>
}

/** Reads the editable values from a decoded save text. */
export function lerValores(text: string): ValoresSave {
  const eco = findBlock(text, 'economy')
  const bank = findBlock(text, 'bank')
  if (!eco) throw new Error('bloco economy não encontrado')
  const skills: Record<string, string | null> = {}
  for (const [k] of BUS_SKILLS.concat(TRUCK_SKILLS)) skills[k] = getField(text, eco, k)
  return {
    busXp: getField(text, eco, 'bus_experience_points'),
    truckXp: getField(text, eco, 'experience_points'),
    adr: getField(text, eco, 'adr'),
    money: getField(text, bank, 'money_account'),
    skills,
  }
}
