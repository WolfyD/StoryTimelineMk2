/** A step as the LOD table shows it: a whole number, or the nearest fraction with a denominator up to 100,000. */
export function toFraction(value: number): string {
    if (!isFinite(value) || value === 0) return '0'
    if (Number.isInteger(value)) return String(value)
    const neg = value < 0
    value = Math.abs(value)
    let h1 = 1, h2 = 0, k1 = 0, k2 = 1, b = value
    for (let i = 0; i < 64; i++) {
        const a = Math.floor(b)
        const h = a * h1 + h2
        const k = a * k1 + k2
        if (Math.abs(h / k - value) < 1e-9 || k > 100_000) {
            return k === 1 ? `${neg ? '-' : ''}${h}` : `${neg ? '-' : ''}${h}/${k}`
        }
        b = 1 / (b - a); h2 = h1; h1 = h; k2 = k1; k1 = k
    }
    return String(neg ? -value : value)
}

/** What the user typed in a step cell: "1/12" or "0.25". NaN for anything else, a zero denominator included. */
export function parseFraction(str: string): number {
    const s = str.trim()
    const slash = s.indexOf('/')
    if (slash !== -1) {
        const num = parseFloat(s.slice(0, slash))
        const den = parseFloat(s.slice(slash + 1))
        return isNaN(num) || isNaN(den) || den === 0 ? NaN : num / den
    }
    return parseFloat(s)
}
