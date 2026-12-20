import { describe, expect, it } from 'vitest'
import { adrCount, aplicarMudancas, findBlock, getField, lerValores, setField } from './eucaturSave'

const SAVE = `SiiNunit
{
economy : _nameless.1a2b {
 bus_experience_points: 430
 experience_points: 1000
 adr: 0
 long_duty: 0
 tight_schedule: 1
 satisfaction_decrease: 0
 low_acceleration: 0
 satisfaction_increase: 0
 ecodriving: 0
 long_dist: 2
 heavy: 0
 fragile: 0
 urgent: 0
 mechanical: 0
}

bank : _nameless.9f8e {
 money_account: 500000
}

}
`

describe('eucaturSave — blocos e campos', () => {
  it('acha os blocos economy e bank', () => {
    expect(findBlock(SAVE, 'economy')).not.toBeNull()
    expect(findBlock(SAVE, 'bank')).not.toBeNull()
    expect(findBlock(SAVE, 'inexistente')).toBeNull()
  })

  it('lê os campos de cada bloco', () => {
    const eco = findBlock(SAVE, 'economy')
    const bank = findBlock(SAVE, 'bank')
    expect(getField(SAVE, eco, 'bus_experience_points')).toBe('430')
    expect(getField(SAVE, eco, 'tight_schedule')).toBe('1')
    expect(getField(SAVE, bank, 'money_account')).toBe('500000')
    // money_account não está no economy
    expect(getField(SAVE, eco, 'money_account')).toBeNull()
  })

  it('troca um campo sem mexer nos vizinhos', () => {
    const eco = findBlock(SAVE, 'economy')!
    const novo = setField(SAVE, eco, 'bus_experience_points', 500000)
    const eco2 = findBlock(novo, 'economy')
    expect(getField(novo, eco2, 'bus_experience_points')).toBe('500000')
    expect(getField(novo, eco2, 'experience_points')).toBe('1000')
    expect(getField(novo, eco2, 'tight_schedule')).toBe('1')
  })

  it('setField reclama de campo inexistente', () => {
    const eco = findBlock(SAVE, 'economy')!
    expect(() => setField(SAVE, eco, 'nao_existe', 1)).toThrow()
  })
})

describe('eucaturSave — aplicarMudancas', () => {
  it('aplica várias mudanças e relata só o que mudou', () => {
    const { texto, feitas } = aplicarMudancas(SAVE, [
      { bloco: 'economy', campo: 'bus_experience_points', valor: 500000 },
      { bloco: 'economy', campo: 'tight_schedule', valor: 1 }, // igual: não entra
      { bloco: 'bank', campo: 'money_account', valor: 999 },
    ])
    expect(feitas).toHaveLength(2)
    const v = lerValores(texto)
    expect(v.busXp).toBe('500000')
    expect(v.money).toBe('999')
    expect(v.skills.tight_schedule).toBe('1')
  })

  it('erra se o campo não existe no save', () => {
    expect(() => aplicarMudancas(SAVE, [{ bloco: 'economy', campo: 'fantasma', valor: 1 }])).toThrow()
  })
})

describe('eucaturSave — lerValores e adrCount', () => {
  it('lê todos os valores editáveis', () => {
    const v = lerValores(SAVE)
    expect(v.busXp).toBe('430')
    expect(v.truckXp).toBe('1000')
    expect(v.money).toBe('500000')
    expect(v.adr).toBe('0')
    expect(v.skills.long_dist).toBe('2')
  })

  it('conta as classes ADR do bitmask', () => {
    expect(adrCount('0')).toBe(0)
    expect(adrCount('63')).toBe(6)
    expect(adrCount('5')).toBe(2) // bits 0 e 2
    expect(adrCount(null)).toBe(0)
  })
})
