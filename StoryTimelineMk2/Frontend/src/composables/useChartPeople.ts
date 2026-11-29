/**
 * What every cast chart does with a person or a place on it: a click picks someone out (again lets them
 * go), pointing swells their dot on the map and says who on the line above the chart, a double-click goes
 * to them, a right-click has the window's menu; a place opens its own chart. Shared by CastCharts and the
 * charts it is made of.
 */
import type { Ref } from 'vue'
import type { CastCommand, CastState, ChartAsk, ChartId } from '@/utils/mapCast'

export const WHO_TIP = ' — click to pick them out, double-click to go to them, right-click for more'
export const PLACE_TIP = ' — click for who was there, and when'
/** What a time chart does, said while the pointer is on nothing in particular. */
export const ZOOM_TIP = 'Drag across to zoom in'
export const CLICK_TIP = `Click to set the map's clock to that moment. ${ZOOM_TIP}`

export function useChartPeople(o: {
    /** What the map last said: who is picked out, and who pointed at. */
    state: () => CastState
    send: (command: CastCommand) => void
    /** Another chart, about what was clicked. */
    go: (tab: ChartId, ask: ChartAsk) => void
    /** The window's own menu for someone. */
    menu: (e: MouseEvent, id: string) => void
    /** The line above the chart; a chart without one leaves it out. */
    readout?: Ref<string>
}) {
    /** Pick someone out on the map, or put the one already picked back among everyone. */
    const spot = (id: string) => o.send({ kind: 'spot', id: o.state().spotlight === id ? null : id })
    const hover = (id: string | null) => o.send({ kind: 'hover', id })
    /** Pointing at someone: their dot swells on the map, and the line above the chart says who, and what a click does. */
    function point(p: { id: string; name: string } | null, text = p ? p.name + WHO_TIP : '') {
        hover(p?.id ?? null)
        if (o.readout) o.readout.value = text
    }
    /** Go to them on the map, and to when they are next in the story if not now. */
    const fly = (id: string) => o.send({ kind: 'fly', id })
    /** Their menu, the same one as on the People tab. */
    function menuOf(e: MouseEvent, id: string) {
        e.preventDefault()
        o.menu(e, id)
    }
    /** Someone else is picked out, and this one is not being pointed at. */
    const dim = (id: string) => {
        const s = o.state()
        return !!s.spotlight && s.spotlight !== id && s.hover !== id
    }
    const lit = (id: string) => o.state().spotlight === id || o.state().hover === id
    /** The one picked out drawn last, so they run over everyone they cross. */
    function spotLast<T extends { id: string }>(list: T[]) {
        const id = o.state().spotlight
        return id ? [...list.filter(p => p.id !== id), ...list.filter(p => p.id === id)] : list
    }
    /** A place's own chart; the click is not also the chart's own. */
    function toPlace(place: string, e?: Event) {
        e?.stopPropagation()
        o.go('crowd', { place })
    }
    return { spot, hover, point, fly, menuOf, dim, lit, spotLast, toPlace }
}
