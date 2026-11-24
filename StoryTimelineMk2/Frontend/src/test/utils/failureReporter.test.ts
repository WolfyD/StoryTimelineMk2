import { describe, it, expect, vi } from 'vitest'

vi.mock('@/bridge/api', () => ({ logError: vi.fn() }))

import { logError } from '@/bridge/api'
import { failureReporter } from '@/utils/failureReporter'

describe('failureReporter', () => {
    it('puts "what: message" in the banner and logs the whole exception under the page', () => {
        const banner = { value: '' }
        const ex = new Error('disk full')
        failureReporter(banner, 'MapApp')('Could not save the map', ex)
        expect(banner.value).toBe('Could not save the map: disk full')
        expect(logError).toHaveBeenCalledWith('MapApp: Could not save the map', ex)
    })

    it('a thrown non-Error still reads as text', () => {
        const banner = { value: '' }
        failureReporter(banner, 'ArchiveApp')('Could not load', 'timed out')
        expect(banner.value).toBe('Could not load: timed out')
    })
})
