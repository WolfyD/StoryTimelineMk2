/**
 * The cast on the map: a dot per person followed (a star for the one the map was opened from), the road
 * each walked fused per party, a ring where they stayed, an amber ring where enough of them stand
 * together, and the whole way of the one picked out. Built once per map, cast and style by `drawCast`;
 * moved by `paintCast`, which is all the clock costs.
 *
 * Who is drawn, in what colour and how brightly is `useMapCast`'s to say. A date range stands each
 * person's own trail down and is drawn by `useRangeSummary` instead.
 */
import { ref, computed, watch, toRaw, type Ref } from 'vue'
import Konva from 'konva'
import { parentMapIds, pinStandingFor } from '@/utils/mapTree'
import { legAt, trailFade } from '@/utils/mapTime'
import {
    arc, bundleLegs, dwellRadius, fanRadius, leanOf, sideways, strandOffsets, strandWeight, type LegIn,
    BOW_STEPS, DWELL_MAX, FAN_GAP, FAN_RADIUS, GATHER_MIN, STRAND_GAP,
} from '@/utils/mapPaths'
import { DEFAULT_TRAIL_PERCENT, type MapMovementStyle } from '@/utils/timelinePrefs'
import type { MapStageNodes } from '@/composables/useMapStage'
import type { useMapCast } from '@/composables/useMapCast'
import type { LocationItem, MapItem } from '@/types/models'

export function useCastDrawing(o: {
    ms: MapStageNodes
    zoom: Ref<number>
    /** Holds every `.cast-mark` at a fixed size on screen, like a pin. */
    scalePins: () => void
    /** A point on the screen as a point on the map. */
    mapPointAt: (p: { x: number; y: number }) => { x: number; y: number }
    maps: Ref<MapItem[]>
    /** The map on screen. */
    currentId: Ref<string>
    timeOn: Ref<boolean>
    rangeOn: Ref<boolean>
    now: Ref<number>
    /** The first and last moment on the scrubber, or null with nothing placed. */
    span: Ref<{ min: number; max: number } | null>
    /** One day of the calendar, as a fraction of a year. */
    oneDay: Ref<number>
    /** The one the map was opened from, drawn as a star. */
    focusId: Ref<string | null>
    /** Who is drawn, in what colour and how brightly. */
    people: ReturnType<typeof useMapCast>
    /** A right-click on someone's dot. */
    openWhoMenu: (evt: MouseEvent, id: string) => void
}) {
    const { ms, zoom, scalePins, mapPointAt, maps, currentId, timeOn, rangeOn, now, span, oneDay, focusId, openWhoMenu } = o
    const { cast, following, followed, stopsByCharacter, sideColours, colourOf, spotlight, hovered, lightFor } = o.people

    /** Glide between the places, or draw the dashed line of the way — the timeline's own setting. */
    const movement = ref<MapMovementStyle>('glide')
    /** How far back that line reaches, as a share of the whole story. See `loadMapTrailLength`. */
    const trailPercent = ref(DEFAULT_TRAIL_PERCENT)
    /**
     * How far back the trail reaches, in timeline units, for the span this timeline actually covers. 0
     * draws no trail at all. A date range has no trail — it is drawn as a summary (`paintSummary`).
     */
    const trailBack = computed(() => {
        const at = span.value
        if (!at || trailPercent.value <= 0) return 0
        // A floor of one day, or a story told inside a single day would have a trail of zero length and
        // the setting would look broken on exactly the timelines that need the shortest tail.
        return Math.max(oneDay.value, ((at.max - at.min) * trailPercent.value) / 100)
    })

    /** The head of each character being drawn, kept so a time change moves them instead of rebuilding. */
    const castNodes = new Map<string, {
        head: Konva.Group
        rings: Konva.Group | null
        colour: string
    }>()

    /** The dwell rings, under everything; the gathering marks, over them. */
    let ground: Konva.Group | null = null
    let swells: Konva.Group | null = null
    /** Every road anyone walked, fused per party — see `bundleLegs`. A pool of lines, at the very bottom. */
    let roads: Konva.Group | null = null
    /** Whether any road on screen is a cable of several strands, whose spacing is in pixels and so zoom-bound. */
    let cabled = false

    /** Their way, already walked and still to walk. In `ground`, over everyone's roads and under the heads. */
    let routeWalked: Konva.Line | null = null
    let routeAhead: Konva.Line | null = null

    const HOVER_SWELL = 1.35

    function swellDot(id: string | null, by: number) {
        const head = id ? castNodes.get(id)?.head : undefined
        // The glow and the dot, which are its first two; not the name.
        head?.getChildren().slice(0, 2).forEach(n => n.scale({ x: by, y: by }))
        if (by > 1) head?.moveToTop()
    }

    /**
     * A soft glow of `colour` fading out from radius `from` to `to`, drawn under a dot. A gradient where it
     * was a shadow blur: a blur is worked out afresh every frame, and a hundred of them made a drag crawl.
     */
    function halo(colour: string, from: number, to: number) {
        const { r, g, b } = Konva.Util.colorToRGBA(colour) ?? { r: 56, g: 189, b: 248 }
        return new Konva.Circle({
            radius: to, listening: false,
            fillRadialGradientStartRadius: from, fillRadialGradientEndRadius: to,
            fillRadialGradientColorStops: [0, `rgba(${r}, ${g}, ${b}, 0.7)`, 1, `rgba(${r}, ${g}, ${b}, 0)`],
        })
    }

    /** The trails while the map is dragged: the group standing down, and the picture standing in for it. */
    let frozen: { group: Konva.Group; still: Konva.Image } | null = null

    /**
     * The trails as one picture while the map is dragged, taken as the drag starts: the screen and half a
     * screen round it, turned and scaled to lie exactly where the lines do. Hundreds of fading lines drawn
     * again every frame is what made dragging a busy map lag; a picture of them is one copy a frame. The
     * lines come back when the drag ends. A range's roads are `summary`; the moment's are in `ground`.
     *
     * ponytail: the picture is of the moment the drag began, so with the clock playing the dots walk on
     * over trails that wait for the drag to end. It is twice the view each way at the screen's pixel ratio,
     * ~100 MB on a 4K screen for as long as the drag lasts; take the ratio down if that ever bites.
     */
    function freezeTrails() {
        const group = rangeOn.value ? ms.summary : look.value ? ground : null
        if (!ms.stage || !group?.hasChildren() || frozen) return
        const w = ms.stage.width()
        const h = ms.stage.height()
        const zoomNow = ms.stage.scaleX()
        const still = new Konva.Image({
            image: group.toCanvas({ x: -w / 2, y: -h / 2, width: w * 2, height: h * 2, pixelRatio: window.devicePixelRatio }),
            ...mapPointAt({ x: -w / 2, y: -h / 2 }),
            width: w * 2, height: h * 2,
            scale: { x: 1 / zoomNow, y: 1 / zoomNow }, rotation: -ms.stage.rotation(),
            listening: false,
        })
        group.parent?.add(still)
        still.zIndex(group.zIndex() + 1)
        group.visible(false)
        frozen = { group, still }
    }

    /** The lines back, where the picture was. Harmless if a rebuild mid-drag already threw both away. */
    function thawTrails() {
        if (!frozen) return
        frozen.group.visible(true)
        frozen.still.destroy()
        frozen = null
        ms.layer?.batchDraw()
    }

    watch(hovered, (id, was) => {
        swellDot(was, 1)
        swellDot(id, HOVER_SWELL)
        ms.layer?.batchDraw()
    })

    /**
     * Where a place shows on the map in front of the reader: itself if it is pinned here, otherwise the
     * door that leads down to it. Null for a place on another branch entirely — there is nothing here to
     * stand for it, so whoever is there is not drawn.
     */
    function pointFor(locId: string): { x: number; y: number } | null {
        const pin = standingPin.value(locId)
        return pin ? { x: pin.X * ms.baseW, y: pin.Y * ms.baseH } : null
    }

    /**
     * `pinStandingFor`, remembered per place until the maps or the map on screen change. A frame asks it
     * for every stop of every trail, and each ask scanned every place of every map through Vue's proxies:
     * 1000 events cost 330 ms a frame. The scan runs on the raw maps; the one reactive read is the doors,
     * which is what a new place, a moved door or a reload changes. A dragged pin keeps its object, so its
     * X and Y are read fresh.
     */
    const standingPin = computed(() => {
        const parents = parentMapIds(maps.value)
        const raw = toRaw(maps.value)
        const on = currentId.value
        const memo = new Map<string, LocationItem | null>()
        return (locId: string) => {
            if (!memo.has(locId)) memo.set(locId, pinStandingFor(raw, locId, on, parents))
            return memo.get(locId)!
        }
    })

    /**
     * A dot per character, and under it the line of where they have been. Built once per map, per cast,
     * per style — `paintCast` does the moving, because a scrubber being dragged must not rebuild nodes.
     */
    function drawCast() {
        if (!ms.movers) return
        ms.movers.destroyChildren()
        castNodes.clear()
        // A dot rebuilt under the pointer never says it was left, and its cursor would stay behind.
        if (ms.stage?.container().style.cursor === 'pointer') ms.stage.container().style.cursor = ''
        ground = swells = roads = routeWalked = routeAhead = null
        if (spotlight.value && !followed.value.some(w => w.CharacterId === spotlight.value)) spotlight.value = null
        if (!timeOn.value) {
            ms.layer?.batchDraw()
            return
        }

        // Three storeys, added in the order they stack. A comet's tail is seven pixels wide where the old
        // dashed line was two, so "whoever was drawn last wins" stopped being good enough: the roads go
        // under everything, the gathering rings over them, and the names on top of the lot.
        ground = new Konva.Group({ listening: false })
        swells = new Konva.Group({ listening: false })
        ms.movers.add(ground, swells)
        // Map coordinates, unscaled stroke: the way someone came is ground, not furniture, so it lies on the
        // map and stays a line of the same few pixels at any zoom. Shared by everyone rather than one per
        // person, because people walking together are drawn as one road.
        if (look.value) {
            roads = new Konva.Group({ listening: false })
            ground.add(roads)
        }
        const routeLine = { strokeWidth: 3, strokeScaleEnabled: false, lineCap: 'round', lineJoin: 'round', listening: false, visible: false } as const
        routeWalked = new Konva.Line(routeLine)
        routeAhead = new Konva.Line({ ...routeLine, dash: [2, 7], opacity: 0.6 })
        ground.add(routeWalked, routeAhead)

        for (const who of followed.value) {
            const colour = colourOf(who)
            // Dwell rings are the opposite: a ring meaning "they were here a while" has to stay the size it
            // means whatever the zoom, so it goes in `.cast-mark` groups like a pin does.
            const ringPool = look.value?.rings ? new Konva.Group({ listening: false }) : null
            if (ringPool) ground.add(ringPool)

            // Held at a fixed size on screen by `scalePins`, like a pin: a walking character is a marker,
            // not a feature of the ground.
            const head = new Konva.Group({ name: 'cast-mark', visible: false })
            // The one whose timeline the map was opened from is a star, bigger and edged in white: they are
            // who the reader came to watch, so they are the one to find first in a crowd.
            const star = who.CharacterId === focusId.value
            // hitStrokeWidth: a few pixels of slack round the mark, so a click just off it still reaches
            // them rather than landing on the map and looking like there is nothing to click.
            const dot = star
                ? new Konva.Star({
                    numPoints: 5, innerRadius: 4.5, outerRadius: 10, fill: colour, stroke: '#f8fafc',
                    strokeWidth: 1.5, hitStrokeWidth: 8,
                })
                : new Konva.Circle({ radius: 6, fill: colour, stroke: '#0f172a', strokeWidth: 1.5, hitStrokeWidth: 8 })
            head.add(halo(colour, star ? 4.5 : 6, star ? 17 : 13), dot)
            head.add(new Konva.Text({
                text: who.Name, fontSize: 11, fontStyle: 'bold', x: star ? 13 : 9, y: -6,
                fill: '#f8fafc', stroke: '#0f172a', strokeWidth: 3, fillAfterStrokeEnabled: true,
                // Only the dot takes the clicks: a name across a pin would steal the pin's.
                listening: false,
            }))
            // Their own menu, not the map's: who they are, not where the click landed.
            head.on('contextmenu', e => {
                e.evt.preventDefault()
                e.cancelBubble = true
                openWhoMenu(e.evt, who.CharacterId)
            })
            // A left-click picks them out, and a second one on the same dot lets them go.
            head.on('click', e => {
                if (e.evt.button !== 0) return
                e.cancelBubble = true
                spotlight.value = spotlight.value === who.CharacterId ? null : who.CharacterId
            })
            // Saying so before the click: the pointer, and the mark swells. One hit test per mouse move,
            // which Konva already does for the clicks.
            head.on('mouseenter', () => {
                if (ms.stage) ms.stage.container().style.cursor = 'pointer'
                hovered.value = who.CharacterId
            })
            head.on('mouseleave', () => {
                if (ms.stage) ms.stage.container().style.cursor = ''
                hovered.value = null
            })
            ms.movers.add(head)
            castNodes.set(who.CharacterId, { head, rings: ringPool, colour })
        }
        // Over everyone else, or a crowd standing where they stand hides the one the map is about.
        if (focusId.value) castNodes.get(focusId.value)?.head.moveToTop()
        if (spotlight.value) castNodes.get(spotlight.value)?.head.moveToTop()
        // Still pointed at from the cast window, most likely: a tick box clicked on the row rebuilt them.
        swellDot(hovered.value, HOVER_SWELL)
        // A head built while the map is zoomed in has to be shrunk to screen size before it is ever seen:
        // this is also reached from the watcher, where nothing else would do it.
        scalePins()
        paintCast()
    }

    /** How much of a character's own colour the freshest part of their trail is given. */
    const TRAIL_ALPHA = 0.75

    interface TrailLook {
        /** Konva's dash pattern, or null for a solid stroke. */
        dash: number[] | null
        /** Stroke width at the head, in screen pixels. */
        width: number
        /** How much of that width is given up at the far end: 0 keeps an even line. */
        taper: number
        /** The power the fade is raised to. 1 is even; higher leaves only the last stretch bright. */
        falloff: number
        /** How far a leg bows off the straight line, as a share of its own length. 0 is a ruler. */
        bow: number
        /** Whether a ring is drawn where they stayed put. */
        rings: boolean
    }

    /**
     * What each movement style leaves behind. `glide` is absent on purpose — it draws no road at all.
     *
     * `trail` is the dashed line exactly as it was, so nobody's map changes under them. `flow` is the
     * whole journey as a bowed ribbon that thins out behind, with a ring at each place they stayed, and
     * answers "where has this person been". `comet` is the same ribbon with the strength falling away
     * cubed, so only the last stretch is bright, and answers "where are they going right now".
     */
    const TRAIL_LOOK: Record<string, TrailLook> = {
        trail: { dash: [8, 6], width: 2, taper: 0, falloff: 1, bow: 0, rings: false },
        flow: { dash: null, width: 5, taper: 0.75, falloff: 1, bow: 0.22, rings: true },
        comet: { dash: null, width: 7, taper: 0.9, falloff: 3, bow: 0.14, rings: false },
    }

    const look = computed<TrailLook | null>(() => TRAIL_LOOK[movement.value] ?? null)

    // Set from the cast window now, with the map open, rather than only read as it opens.
    watch(trailBack, () => paintCast())

    /**
     * One line per strand of every road, reusing the lines already in the pool: a scrubber being dragged
     * sets a few attributes instead of building a trail per frame.
     *
     * A party is one road as thick as its headcount (`strandWeight`); a party of several colours is a cable
     * of strands side by side. Their spacing is screen pixels on a line drawn in map units, so it is divided
     * by the zoom here and the whole thing is repainted when the zoom changes (`cabled`).
     *
     * ponytail: the fade and the taper step down per leg rather than running smoothly along one. A stroke
     * gradient per segment is the upgrade, and it needs the character's colour parsed into rgba, which
     * nothing here does yet.
     */
    function paintRoads(pool: Konva.Group, how: TrailLook, legs: LegIn[]) {
        const zoomNow = ms.stage?.scaleX() || 1
        cabled = false
        let n = 0
        for (const road of bundleLegs(legs)) {
            // The newer end decides: a leg is as fresh as the arrival it ends on.
            const fresh = Math.pow(road.alpha, how.falloff)
            const base = how.width * (1 - how.taper * (1 - fresh))
            const widths = road.strands.map(s => base * strandWeight(s.ids.length))
            const offsets = strandOffsets(widths, STRAND_GAP)
            if (road.strands.length > 1) cabled = true
            // A party bows the way its first member does, so a lone walker's road is the one it always was.
            const lean = leanOf(road.strands[0]!.ids[0]!) * how.bow
            road.strands.forEach((strand, i) => {
                let line = pool.getChildren()[n++] as Konva.Line | undefined
                if (!line) {
                    line = new Konva.Line({
                        strokeScaleEnabled: false, lineCap: 'round', lineJoin: 'round', listening: false,
                    })
                    pool.add(line)
                }
                const [a, b] = sideways(road.a, road.b, offsets[i]! / zoomNow)
                line.visible(true)
                line.stroke(strand.colour)
                line.dash(how.dash ?? [])
                line.strokeWidth(widths[i]!)
                line.opacity(fresh * TRAIL_ALPHA * lightFor(strand.ids))
                line.points(arc(a, b, lean, BOW_STEPS).flatMap(p => [p.x, p.y]))
            })
        }
        for (const spare of pool.getChildren().slice(n)) spare.visible(false)
    }

    // A cable's strands are spaced in screen pixels, so a zoom has to re-space them. A plain road needs
    // nothing: its width is already unscaled.
    watch(zoom, () => { if (cabled) paintCast() })

    /**
     * Everyone, put where the date says they are: on a place, or partway along the road to the next one.
     * Only the position changes here, so dragging the scrubber costs a few attribute writes per character.
     *
     * ponytail: a leg whose either end is on another branch of the tree is not drawn — the character
     * vanishes for those years rather than sliding in from off the map. Drawing them walking to the edge
     * needs a point outside the picture to walk to, which is a bigger idea than this.
     */
    function paintCast() {
        if (!ms.movers || !castNodes.size) return
        /** Who is standing on each point, so a crowd can be fanned apart rather than stacked. */
        const crowd = new Map<string, { at: { x: number; y: number }; ids: string[] }>()
        const at = new Map<string, { x: number; y: number }>()
        // Rings and gathering marks are pooled, and a pooled node made here has missed the `scalePins` at
        // the end of `drawCast` — so it would sit at map scale until the next time the view moved.
        let born = false
        const pooled = (holder: Konva.Group, i: number, make: () => Konva.Group) => {
            const kids = holder.getChildren()
            if (i < kids.length) return kids[i] as Konva.Group
            const node = make()
            holder.add(node)
            born = true
            return node
        }

        /** Every leg walked by anyone, to be fused into roads once everyone has been through. */
        const legs: LegIn[] = []

        for (const [id, { head, rings, colour }] of castNodes) {
            const stops = stopsByCharacter.value.get(id) ?? []
            const leg = legAt(stops, now.value)
            const here = leg && pointFor(leg.at.locationId)

            // Where they are at the far end of the window, if they are anywhere at all. Null is ordinary:
            // before their first placed event, after their last, or off on another branch of the tree.
            let spot: { x: number; y: number } | null = null
            if (leg && here) {
                // Between two places: `t` of the way along the straight line, which is all the story says.
                spot = here
                if (leg.next) {
                    const to = pointFor(leg.next.locationId)
                    if (to) spot = { x: here.x + (to.x - here.x) * leg.t, y: here.y + (to.y - here.y) * leg.t }
                }
                at.set(id, spot)

                // Only a character standing still shares a point worth fanning; two mid-journey rarely collide.
                if (!leg.next) {
                    const key = `${Math.round(spot.x)},${Math.round(spot.y)}`
                    const met = crowd.get(key)
                    if (met) met.ids.push(id)
                    else crowd.set(key, { at: spot, ids: [id] })
                }
            } else head.visible(false)

            // A date range is drawn as a summary instead (`paintSummary`): one road per way between two
            // places rather than every walk along it, so each person's own trail stands down.
            if (!look.value || rangeOn.value) {
                rings?.getChildren().forEach(r => r.visible(false))
                continue
            }
            const behind = trailFade(stops, now.value, trailBack.value)
            // Each point named by the stop it is — place and times — so two people at the same events have
            // the same names for their points, and so the same keys for their legs.
            const walked = behind
                .map(s => ({
                    at: pointFor(s.stop.locationId),
                    alpha: s.alpha,
                    key: `${s.stop.locationId}@${s.stop.from}-${s.stop.to}`,
                }))
                .filter((p): p is { at: { x: number; y: number }; alpha: number; key: string } => !!p.at)
            // The head is the freshest point of all, so the last leg runs at full strength into it. And
            // the road is still drawn without one: someone whose story ends inside the window walked it
            // all the same, and dropping them would empty the window of exactly the people it was
            // dragged open to find.
            if (spot && leg) {
                walked.push({
                    at: spot, alpha: 1,
                    key: leg.next ? `>${leg.next.locationId}@${leg.next.from}` : `${walked.at(-1)?.key}`,
                })
            }
            for (let i = 1; i < walked.length; i++) {
                const a = walked[i - 1]!, b = walked[i]!
                // Standing still is not a leg — and the head on its own stop would be one of no length.
                if (a.at.x === b.at.x && a.at.y === b.at.y) continue
                legs.push({ key: `${a.key}|${b.key}`, id, colour, alpha: b.alpha, a: a.at, b: b.at })
            }

            // A ring where they stopped and stayed, sized by how long. Standing somewhere for an age and
            // passing through on the way to somewhere else are the same dot without this, and the whole
            // complaint about a trail of dashes is that it cannot tell the two apart.
            if (!rings) continue
            let n = 0
            for (const { stop, alpha } of behind) {
                const r = dwellRadius(stop.to - stop.from, trailBack.value, DWELL_MAX)
                const where = r >= 2 ? pointFor(stop.locationId) : null
                if (!where) continue
                const ring = pooled(rings, n++, () => {
                    const g = new Konva.Group({ name: 'cast-mark', listening: false })
                    g.add(new Konva.Circle({ stroke: colour, strokeWidth: 1.5, fillEnabled: false }))
                    return g
                })
                ring.position(where)
                ring.visible(true)
                const circle = ring.getChildren()[0] as Konva.Circle
                circle.radius(r)
                circle.stroke(colour)
                ring.opacity(alpha * TRAIL_ALPHA * lightFor([id]))
            }
            for (const spare of rings.getChildren().slice(n)) spare.visible(false)
        }

        if (roads && look.value) paintRoads(roads, look.value, legs)

        for (const [id, { head }] of castNodes) {
            const spot = at.get(id)
            if (!spot) continue
            const key = `${Math.round(spot.x)},${Math.round(spot.y)}`
            const sharing = crowd.get(key)?.ids ?? [id]
            const nth = sharing.indexOf(id)
            // Konva applies offset inside the group's own scale, and this group is inverse-scaled, so these
            // are already screen pixels — a fanned crowd keeps its spacing at every zoom.
            if (sharing.length > 1 && nth >= 0) {
                const r = fanRadius(sharing.length, FAN_GAP, FAN_RADIUS)
                const angle = (nth / sharing.length) * Math.PI * 2
                head.offset({ x: -Math.cos(angle) * r, y: -Math.sin(angle) * r })
            } else head.offset({ x: 0, y: 0 })

            // No tween: a step glides the clock itself (`glideTo`), so every frame is already a real date.
            head.position(spot)
            head.opacity(lightFor([id]))
            head.visible(true)
        }

        // The one picked out: every stop of theirs this map can show, up to where they are now and on from
        // there. Drawn whether or not the movement style leaves a road, because the click asked for it.
        // ponytail: straight lines, and a stop on another branch of the tree is skipped, so the line jumps
        // across it. Bow it like `arc` and walk it to a door if that reads wrong.
        const picked = spotlight.value
        const colour = picked ? castNodes.get(picked)?.colour : undefined
        routeWalked?.visible(!!colour)
        routeAhead?.visible(!!colour)
        if (picked && colour && routeWalked && routeAhead) {
            const stops = stopsByCharacter.value.get(picked) ?? []
            const walked = stops.filter(s => s.from <= now.value).map(s => pointFor(s.locationId)).filter(p => p !== null)
            const ahead = stops.filter(s => s.from > now.value).map(s => pointFor(s.locationId)).filter(p => p !== null)
            const here = at.get(picked) ?? walked.at(-1)
            if (here) {
                walked.push(here)
                ahead.unshift(here)
            }
            routeWalked.stroke(colour).points(walked.flatMap(p => [p.x, p.y]))
            routeAhead.stroke(colour).points(ahead.flatMap(p => [p.x, p.y]))
        }

        // Ten people coming from all corners of the world and meeting is the moment the map exists to
        // show, and ten fanned dots on their own do not say it — the eye reads a scatter, not an event.
        // A ring drawn round the lot of them with the count in it says how big the moment is at a glance,
        // and it is in the same amber as the pins that have something going on, because it is the same
        // thing being said.
        if (swells) {
            let n = 0
            // In a date range the meetings of the whole window are marked instead, by `paintSummary`.
            for (const { at: where, ids } of rangeOn.value ? [] : crowd.values()) {
                if (ids.length < GATHER_MIN) continue
                const mark = pooled(swells, n++, () => {
                    const g = new Konva.Group({ name: 'cast-mark', listening: false })
                    g.add(new Konva.Circle({
                        fill: 'rgba(251, 191, 36, 0.10)', stroke: '#fbbf24',
                        strokeWidth: 1.5, dash: [3, 4],
                    }))
                    g.add(new Konva.Text({
                        fontSize: 11, fontStyle: 'bold', fill: '#fbbf24',
                        stroke: '#0f172a', strokeWidth: 3, fillAfterStrokeEnabled: true,
                    }))
                    return g
                })
                const r = fanRadius(ids.length, FAN_GAP, FAN_RADIUS) + 11
                const ring = mark.getChildren()[0] as Konva.Circle
                const count = mark.getChildren()[1] as Konva.Text
                ring.radius(r)
                count.text(String(ids.length))
                // On the ring at the upper right, where a name label running off to the right is not.
                count.position({ x: r * 0.7 + 1, y: -r * 0.7 - 11 })
                mark.position(where)
                mark.visible(true)
            }
            for (const spare of swells.getChildren().slice(n)) spare.visible(false)
        }

        // A node made this pass has never been through `scalePins`, so it is still at map scale.
        if (born) scalePins()
        ms.layer?.batchDraw()
    }

    // A rebuild is only needed when *who* is drawn changes, or how. Moving the scrubber does the cheap
    // thing, and a change of map comes through `redrawPins`, once the new picture's size is known.
    watch([timeOn, following, movement, cast, sideColours], () => drawCast())

    return { movement, trailPercent, standingPin, drawCast, paintCast, freezeTrails, thawTrails }
}
