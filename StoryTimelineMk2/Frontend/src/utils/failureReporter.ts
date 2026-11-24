import { logError } from '@/bridge/api'

/**
 * A page's `failed(what, ex)`: the full exception to the log under `page: what`, and
 * "what: message" into the page's error banner.
 */
export function failureReporter(banner: { value: string }, page: string) {
    return (what: string, ex: unknown) => {
        banner.value = `${what}: ${ex instanceof Error ? ex.message : String(ex)}`
        void logError(`${page}: ${what}`, ex)
    }
}
