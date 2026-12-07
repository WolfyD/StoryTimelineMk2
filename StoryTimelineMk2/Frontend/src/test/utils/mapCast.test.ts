import { describe, it, expect, vi } from 'vitest'
import { clockKey, spaceForClock, listSections, followCommand, followSection, follows, isTimed, type CastPerson, type ChartId } from '@/utils/mapCast'

const who = (id: string, name: string): CastPerson => ({ id, name, colour: '', next: false, prev: false })
const cast = [who('m', 'Mira'), who('c', 'Corin'), who('a', 'Ash')]
const section = (key: string, ids: string[]) => ({ key, label: key.toUpperCase(), ids, colour: null, own: false })

describe('listSections', () => {
  it('turns ids back into people, in the section order', () => {
    const out = listSections({ cast, sections: [section('x', ['c', 'm'])] }, '')
    expect(out[0]!.members.map(p => p.name)).toEqual(['Corin', 'Mira'])
  })

  it('drops a heading the search left empty', () => {
    const out = listSections({ cast, sections: [section('x', ['m']), section('y', ['a', 'c'])] }, ' cor')
    expect(out).toEqual([{ key: 'y', label: 'Y', colour: null, own: false, members: [cast[1]] }])
  })
})

describe('followSection', () => {
  it('unticking a section from the untouched list keeps everyone else', () => {
    expect(followSection(null, ['m', 'c', 'a'], ['c'], false)).toEqual(['m', 'a'])
  })

  it('ticking adds to what was already followed', () => {
    expect(followSection(['m'], ['m', 'c', 'a'], ['a'], true)).toEqual(['m', 'a'])
  })
})

describe('follows and followCommand', () => {
  it('with no one in particular followed, everyone is on the map; otherwise only those listed', () => {
    expect(follows({ following: null }, 'c')).toBe(true)
    expect(follows({ following: ['m'] }, 'm')).toBe(true)
    expect(follows({ following: ['m'] }, 'c')).toBe(false)
    expect(follows({ following: [] }, 'm')).toBe(false)
  })

  it('asks the map for the cast less one, or plus one, from what it last said', () => {
    expect(followCommand({ following: null, cast }, ['c'], false)).toEqual({ kind: 'follow', ids: ['m', 'a'] })
    expect(followCommand({ following: ['m'], cast }, ['a', 'c'], true)).toEqual({ kind: 'follow', ids: ['m', 'a', 'c'] })
  })
})

describe('clockKey', () => {
  const on = (key: string, html: string) => {
    const host = document.createElement('div')
    host.innerHTML = html
    return clockKey({ key, target: host.firstElementChild } as unknown as KeyboardEvent)
  }

  it('lets the space past a focused handle but leaves it its arrows, and stays out of fields', () => {
    expect(on(' ', '<div role="slider"></div>')).toBe(' ')
    expect(on('ArrowLeft', '<div role="slider"></div>')).toBeNull()
    expect(on(' ', '<input>')).toBeNull()
    expect(on('ArrowRight', '<button></button>')).toBe('ArrowRight')
  })
})

describe('spaceForClock', () => {
  const press = (target: EventTarget | null) => ({ target }) as unknown as KeyboardEvent

  it('anything but a button gives the space up', () => {
    expect(spaceForClock(press(document.createElement('div')))).toBe(true)
    expect(spaceForClock(press(null))).toBe(true)
  })

  it('a button tabbed to keeps it and its focus; one only clicked is blurred and gives it up', () => {
    const b = document.createElement('button')
    document.body.append(b)
    b.focus()
    expect(spaceForClock(press(b))).toBe(false)
    expect(document.activeElement).toBe(b)
    vi.spyOn(b, 'matches').mockReturnValue(false)
    expect(spaceForClock(press(b))).toBe(true)
    expect(document.activeElement).not.toBe(b)
    b.remove()
  })
})

describe('isTimed', () => {
  it('is true for the charts drawn along time, the ones a drag can zoom into', () => {
    const timed: ChartId[] = ['story', 'strips', 'heat', 'crowd', 'apart', 'weave']
    const untimed: ChartId[] = ['tables', 'met', 'sankey']
    expect(timed.every(isTimed)).toBe(true)
    expect(untimed.some(isTimed)).toBe(false)
  })
})
