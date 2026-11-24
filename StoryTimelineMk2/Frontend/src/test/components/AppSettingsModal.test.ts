import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('@/bridge/api', () => ({
  logError: vi.fn(),
  BackendAPI: {
    GetAppConfig: vi.fn().mockResolvedValue({
      DataRoot: 'C:/test/data',
      DbPath: 'C:/test/data/timeline.sqlite',
      performantPanning: true,
      themeInitialized: true,
    }),
    GetBackupSettings: vi.fn().mockResolvedValue({
      interval: 'weekly',
      lastAutoBackupAt: null,
      backupsFolder: 'C:/test/data/backups',
      recentBackups: [],
    }),
    GetMiscSetting: vi.fn().mockResolvedValue({ value: '0' }),
    SetMiscSetting: vi.fn().mockResolvedValue({ status: 'ok' }),
    SaveBackupSettings: vi.fn().mockResolvedValue({ status: 'ok' }),
    CreateBackup: vi.fn().mockResolvedValue({ status: 'ok' }),
    OpenBackupsFolder: vi.fn().mockResolvedValue({ status: 'ok' }),
    BrowseDataFolder: vi.fn().mockResolvedValue({ path: null }),
    MoveDataFolder: vi.fn().mockResolvedValue({ status: 'ok' }),
    SetDataRoot: vi.fn().mockResolvedValue({ status: 'ok' }),
    OpenDataFolder: vi.fn(),
    SavePerformantPanning: vi.fn().mockResolvedValue({ status: 'ok' }),
    SaveNotificationSettings: vi.fn().mockResolvedValue({ status: 'ok' }),
    request: vi.fn(),
    send: vi.fn(),
  },
}))

vi.mock('@/components/AppThemeModal.vue', () => ({
  default: {
    name: 'AppThemeModal',
    template: '<div class="app-theme-modal-stub"></div>',
    emits: ['close'],
  },
}))

import AppSettingsModal from '@/components/AppSettingsModal.vue'
import { BackendAPI } from '@/bridge/api'
import type { BackupInfo } from '@/types/models'

function makeBackupInfo(overrides: Partial<BackupInfo> = {}): BackupInfo {
  return {
    FileName: 'backup-2026-09-11.zip',
    FullPath: 'C:/test/data/backups/backup-2026-09-11.zip',
    CreatedAt: '2026-09-11T10:00:00Z',
    SizeBytes: 1024 * 512,
    HasMedia: false,
    ...overrides,
  }
}

async function mountModal() {
  const wrapper = mount(AppSettingsModal, {
    global: { plugins: [createPinia()] },
    attachTo: document.body,
  })
  await flushPromises()
  return wrapper
}

describe('AppSettingsModal — backup section', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    // Deliberately partial: the modal reads these four. Cast so adding a field to the real
    // payload does not drag every mock in the suite along with it.
    vi.mocked(BackendAPI.GetAppConfig).mockResolvedValue({
      DataRoot: 'C:/test/data',
      DbPath: 'C:/test/data/timeline.sqlite',
      performantPanning: true,
      themeInitialized: true,
    } as Awaited<ReturnType<typeof BackendAPI.GetAppConfig>>)
    vi.mocked(BackendAPI.GetBackupSettings).mockResolvedValue({
      interval: 'weekly',
      lastAutoBackupAt: null,
      backupsFolder: 'C:/test/data/backups',
      recentBackups: [],
    })
    vi.mocked(BackendAPI.CreateBackup).mockResolvedValue({ status: 'ok' })
    vi.mocked(BackendAPI.SaveBackupSettings).mockResolvedValue({ status: 'ok' })
    vi.mocked(BackendAPI.OpenBackupsFolder).mockResolvedValue(undefined)
  })

  it('renders the modal', async () => {
    const wrapper = await mountModal()
    expect(wrapper.find('.bm-title').text()).toBe('App Settings')
    wrapper.unmount()
  })

  it('loads backup settings on mount', async () => {
    const wrapper = await mountModal()
    expect(BackendAPI.GetBackupSettings).toHaveBeenCalledOnce()
    wrapper.unmount()
  })

  it('backup section is present', async () => {
    const wrapper = await mountModal()
    const sections = wrapper.findAll('.settings-section h4')
    const labels = sections.map(s => s.text())
    expect(labels).toContain('Backup')
    wrapper.unmount()
  })

  it('interval select is pre-populated from loaded settings', async () => {
    const wrapper = await mountModal()
    const select = wrapper.find('select.interval-select')
    expect((select.element as HTMLSelectElement).value).toBe('weekly')
    wrapper.unmount()
  })

  it('interval select has never / daily / weekly options', async () => {
    const wrapper = await mountModal()
    const options = wrapper.findAll('select.interval-select option')
    const values = options.map(o => (o.element as HTMLOptionElement).value)
    expect(values).toContain('never')
    expect(values).toContain('daily')
    expect(values).toContain('weekly')
    wrapper.unmount()
  })

  it('changing interval calls SaveBackupSettings', async () => {
    const wrapper = await mountModal()
    const select = wrapper.find('select.interval-select')
    await select.setValue('daily')
    await flushPromises()
    expect(BackendAPI.SaveBackupSettings).toHaveBeenCalledWith('daily')
    wrapper.unmount()
  })

  it('"Create Backup Now" button is visible', async () => {
    const wrapper = await mountModal()
    const btns = wrapper.findAll('button')
    const found = btns.some(b => b.text().includes('Create Backup Now'))
    expect(found).toBe(true)
    wrapper.unmount()
  })

  it('"Create Backup Now" calls CreateBackup with includeMedia value', async () => {
    const wrapper = await mountModal()
    const btns = wrapper.findAll('button')
    const backupBtn = btns.find(b => b.text().includes('Create Backup Now'))!
    await backupBtn.trigger('click')
    await flushPromises()
    expect(BackendAPI.CreateBackup).toHaveBeenCalledOnce()
    wrapper.unmount()
  })

  it('shows success feedback after successful backup', async () => {
    const wrapper = await mountModal()
    const btns = wrapper.findAll('button')
    const backupBtn = btns.find(b => b.text().includes('Create Backup Now'))!
    await backupBtn.trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('Backup saved')
    wrapper.unmount()
  })

  it('shows error feedback when backup fails', async () => {
    vi.mocked(BackendAPI.CreateBackup).mockResolvedValue({ status: 'error', message: 'Disk full' })
    const wrapper = await mountModal()
    const btns = wrapper.findAll('button')
    const backupBtn = btns.find(b => b.text().includes('Create Backup Now'))!
    await backupBtn.trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('Disk full')
    wrapper.unmount()
  })

  it('"Open folder" button calls OpenBackupsFolder', async () => {
    const wrapper = await mountModal()
    const btns = wrapper.findAll('button')
    const openBtn = btns.find(b => b.text().includes('Open folder'))!
    await openBtn.trigger('click')
    await flushPromises()
    expect(BackendAPI.OpenBackupsFolder).toHaveBeenCalledOnce()
    wrapper.unmount()
  })

  it('does not render recent-backups list when empty', async () => {
    const wrapper = await mountModal()
    expect(wrapper.find('.recent-backups').exists()).toBe(false)
    wrapper.unmount()
  })

  it('renders recent-backups list when backups are returned', async () => {
    vi.mocked(BackendAPI.GetBackupSettings).mockResolvedValue({
      interval: 'weekly',
      lastAutoBackupAt: null,
      backupsFolder: 'C:/test/data/backups',
      recentBackups: [
        makeBackupInfo({ FileName: 'backup-2026-09-10.zip', SizeBytes: 1024 }),
        makeBackupInfo({ FileName: 'backup-2026-09-09.zip', SizeBytes: 2048 }),
      ],
    })
    const wrapper = await mountModal()
    const list = wrapper.find('.recent-backups')
    expect(list.exists()).toBe(true)
    expect(list.text()).toContain('backup-2026-09-10.zip')
    expect(list.text()).toContain('backup-2026-09-09.zip')
    wrapper.unmount()
  })

  it('recent-backups list refreshes after backup creation', async () => {
    vi.mocked(BackendAPI.GetBackupSettings)
      .mockResolvedValueOnce({
        interval: 'weekly',
        lastAutoBackupAt: null,
        backupsFolder: 'C:/test/data/backups',
        recentBackups: [],
      })
      .mockResolvedValue({
        interval: 'weekly',
        lastAutoBackupAt: null,
        backupsFolder: 'C:/test/data/backups',
        recentBackups: [makeBackupInfo()],
      })

    const wrapper = await mountModal()
    expect(wrapper.find('.recent-backups').exists()).toBe(false)

    const btns = wrapper.findAll('button')
    const backupBtn = btns.find(b => b.text().includes('Create Backup Now'))!
    await backupBtn.trigger('click')
    await flushPromises()

    expect(wrapper.find('.recent-backups').exists()).toBe(true)
    wrapper.unmount()
  })

  it('emits close when Close button is clicked', async () => {
    const wrapper = await mountModal()
    await wrapper.find('[data-cancel]').trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(1)
    wrapper.unmount()
  })
})

describe('AppSettingsModal — copying over another database', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  const button = (wrapper: Awaited<ReturnType<typeof mountModal>>, text: string) =>
    wrapper.findAll('button').find(b => b.text().includes(text))!

  it('asks first, and only copies over it on a yes', async () => {
    vi.mocked(BackendAPI.BrowseDataFolder).mockResolvedValue({ path: 'D:/other' })
    vi.mocked(BackendAPI.MoveDataFolder)
      .mockResolvedValueOnce({ status: 'exists' })
      .mockResolvedValue({ status: 'ok' })
    const wrapper = await mountModal()
    await button(wrapper, 'Browse').trigger('click')
    await flushPromises()

    await button(wrapper, 'Copy data here').trigger('click')
    await flushPromises()
    // A plain click must not arrive as the overwrite flag — the handler's first argument is the event.
    expect(BackendAPI.MoveDataFolder).toHaveBeenLastCalledWith('D:/other', false)
    expect(wrapper.text()).toContain('Replace the database in that folder?')
    expect(wrapper.text()).toContain('D:/other already holds')

    await button(wrapper, 'Replace it').trigger('click')
    await flushPromises()
    expect(BackendAPI.MoveDataFolder).toHaveBeenLastCalledWith('D:/other', true)
    expect(wrapper.text()).not.toContain('Replace the database in that folder?')
    expect(wrapper.text()).toContain('Data copied and folder switched')
    wrapper.unmount()
  })

  it('leaves everything as it was on a no', async () => {
    vi.mocked(BackendAPI.BrowseDataFolder).mockResolvedValue({ path: 'D:/other' })
    vi.mocked(BackendAPI.MoveDataFolder).mockResolvedValue({ status: 'exists' })
    const wrapper = await mountModal()
    await button(wrapper, 'Browse').trigger('click')
    await flushPromises()
    await button(wrapper, 'Copy data here').trigger('click')
    await flushPromises()

    await button(wrapper, 'Cancel').trigger('click')
    await flushPromises()
    expect(BackendAPI.MoveDataFolder).toHaveBeenCalledOnce()
    expect(wrapper.text()).not.toContain('Replace the database in that folder?')
    expect((wrapper.find('.path-input').element as HTMLInputElement).value).toBe('D:/other')
    wrapper.unmount()
  })
})

describe('AppSettingsModal — show frame rate', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  const fpsBox = (wrapper: Awaited<ReturnType<typeof mountModal>>) =>
    wrapper.findAll('.toggle-label').find(l => l.text() === 'Show frame rate')!.find('input')

  it('starts from the saved setting', async () => {
    vi.mocked(BackendAPI.GetMiscSetting).mockImplementation(async key => ({ status: 'ok', value: key === 'show_fps' ? '1' : '0' }))
    const wrapper = await mountModal()
    expect(BackendAPI.GetMiscSetting).toHaveBeenCalledWith('show_fps', 0)
    expect((fpsBox(wrapper).element as HTMLInputElement).checked).toBe(true)
    wrapper.unmount()
  })

  it('saves app-wide when ticked', async () => {
    vi.mocked(BackendAPI.GetMiscSetting).mockResolvedValue({ status: 'ok', value: '0' })
    const wrapper = await mountModal()
    await fpsBox(wrapper).setValue(true)
    await flushPromises()
    expect(BackendAPI.SetMiscSetting).toHaveBeenCalledWith('show_fps', '1', 0)
    wrapper.unmount()
  })
})

describe('AppSettingsModal — every setting, every failure', () => {
  type W = Awaited<ReturnType<typeof mountModal>>
  const button = (w: W, text: string) => w.findAll('button').find(b => b.text().includes(text))!
  const box = (w: W, label: string) => w.findAll('.toggle-label').find(l => l.text().includes(label))!.find('input')
  const checked = (w: W, label: string) => (box(w, label).element as HTMLInputElement).checked
  const feedback = (w: W) => w.find('.feedback').text()
  const api = vi.mocked(BackendAPI)

  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    api.GetAppConfig.mockResolvedValue({ DataRoot: 'C:/data', performantPanning: true } as never)
    api.GetMiscSetting.mockResolvedValue({ status: 'ok', value: '0' })
    api.GetBackupSettings.mockResolvedValue({ interval: 'never', lastAutoBackupAt: null, backupsFolder: '', recentBackups: [] })
    api.BrowseDataFolder.mockResolvedValue({ path: 'D:/new' })
    api.MoveDataFolder.mockResolvedValue({ status: 'ok' })
    api.SetDataRoot.mockResolvedValue({ status: 'ok' })
    api.CreateBackup.mockResolvedValue({ status: 'ok' })
    api.SetMiscSetting.mockResolvedValue({ status: 'ok' })
  })

  it('opens on what is saved: the folder, each switch, the notification pair', async () => {
    api.GetAppConfig.mockResolvedValue({ DataRoot: 'C:/data', performantPanning: false, showAchievementPopups: false, achievementSound: false } as never)
    api.GetMiscSetting.mockImplementation(async key => ({ status: 'ok', value: key === 'show_fps' ? '0' : '1' }))
    const w = await mountModal()
    expect(w.find('.path-text').text()).toBe('C:/data')
    expect(w.find('.path-box').attributes('data-tip')).toBe('C:/data')
    expect([checked(w, 'On-screen'), checked(w, 'Low resource'), checked(w, 'Show frame rate'), checked(w, 'Performant')]).toEqual([true, true, false, false])
    expect([checked(w, 'Achievement notifications'), checked(w, 'Achievement sounds')]).toEqual([false, false])
    expect(box(w, 'Achievement sounds').attributes('disabled'), 'no sound without the toast').toBeDefined()
    w.unmount()
  })

  it('no config and blank backup fields keep the defaults', async () => {
    api.GetAppConfig.mockResolvedValue(null as never)
    api.GetBackupSettings.mockResolvedValue({ interval: null, backupsFolder: null, recentBackups: null } as never)
    const w = await mountModal()
    expect(w.find('.path-text').text()).toBe('…')
    expect([checked(w, 'Performant'), checked(w, 'Achievement notifications'), checked(w, 'Achievement sounds')]).toEqual([true, true, true])
    expect((w.find('select.interval-select').element as HTMLSelectElement).value).toBe('never')
    expect(w.find('.recent-backups').exists()).toBe(false)
    w.unmount()
  })

  it('a load that fails is logged and said in the modal; one the backend already reported is only logged', async () => {
    const { logError } = await import('@/bridge/api')
    api.GetAppConfig.mockRejectedValueOnce(new Error('config unreadable'))
    let w = await mountModal()
    expect(logError).toHaveBeenCalledWith('AppSettingsModal: Loading the app settings failed', expect.any(Error))
    expect(feedback(w)).toBe('Loading the app settings failed: config unreadable')
    expect(w.find('.feedback--error').exists()).toBe(true)
    w.unmount()

    api.GetMiscSetting.mockRejectedValueOnce(Object.assign(new Error('shown already'), { payload: { reported: true } }))
    w = await mountModal()
    expect(logError).toHaveBeenCalledTimes(2)
    expect(w.find('.feedback').exists()).toBe(false)
    w.unmount()
  })

  it('each switch saves app-wide, and a refused one says so', async () => {
    const w = await mountModal()
    await box(w, 'Low resource').setValue(true)
    await box(w, 'On-screen').setValue(true)
    await flushPromises()
    expect(api.SetMiscSetting).toHaveBeenCalledWith('low_resource_mode', '1', 0)
    expect(api.SetMiscSetting).toHaveBeenCalledWith('on_screen_controls', '1', 0)

    await box(w, 'Performant').setValue(false)
    await flushPromises()
    expect(api.SavePerformantPanning).toHaveBeenCalledWith(false)
    const { useTimelineStore } = await import('@/stores/timelineStore')
    expect(useTimelineStore().performantPanning).toBe(false)

    api.SetMiscSetting.mockRejectedValueOnce(new Error('read-only'))
    await box(w, 'Show frame rate').setValue(true)
    await flushPromises()
    expect(feedback(w)).toBe('Saving the frame rate setting failed: read-only')
    api.SetMiscSetting.mockRejectedValueOnce(new Error('x'))
    await box(w, 'Low resource').setValue(false)
    await flushPromises()
    expect(feedback(w)).toBe('Saving low resource mode failed: x')
    api.SetMiscSetting.mockRejectedValueOnce(new Error('y'))
    await box(w, 'On-screen').setValue(false)
    await flushPromises()
    expect(feedback(w)).toBe('Saving the on-screen controls setting failed: y')
    api.SavePerformantPanning.mockRejectedValueOnce(new Error('z'))
    await box(w, 'Performant').setValue(true)
    await flushPromises()
    expect(feedback(w)).toBe('Saving performant panning failed: z')
    w.unmount()
  })

  it('the notification pair saves together and reaches the toasts; turning toasts off greys the sound', async () => {
    const { useNotificationsStore } = await import('@/stores/notificationsStore')
    const w = await mountModal()
    await box(w, 'Achievement sounds').setValue(false)
    await flushPromises()
    expect(api.SaveNotificationSettings).toHaveBeenLastCalledWith(true, false)
    await box(w, 'Achievement notifications').setValue(false)
    await flushPromises()
    expect(api.SaveNotificationSettings).toHaveBeenLastCalledWith(false, false)
    expect(useNotificationsStore().showPopups).toBe(false)
    expect(box(w, 'Achievement sounds').attributes('disabled')).toBeDefined()

    api.SaveNotificationSettings.mockRejectedValueOnce(new Error('nope'))
    await box(w, 'Achievement notifications').setValue(true)
    await flushPromises()
    expect(feedback(w)).toBe('Saving the notification settings failed: nope')
    expect(useNotificationsStore().showPopups, 'not passed on when not saved').toBe(false)
    w.unmount()
  })

  it('Browse fills the path and offers the two moves; nothing picked, or the current folder, offers none', async () => {
    api.BrowseDataFolder.mockResolvedValueOnce({ path: null } as never).mockResolvedValueOnce({ path: 'C:/data' }).mockResolvedValueOnce({ path: 'D:/new' })
    const w = await mountModal()
    await button(w, 'Browse').trigger('click')
    await flushPromises()
    expect((w.find('.path-input').element as HTMLInputElement).value).toBe('')
    await button(w, 'Browse').trigger('click')
    await flushPromises()
    expect(w.find('.change-actions').exists(), 'already there').toBe(false)
    await button(w, 'Browse').trigger('click')
    await flushPromises()
    expect(w.find('.change-actions').exists()).toBe(true)
    expect(w.find('.hint.warn').exists()).toBe(true)

    api.BrowseDataFolder.mockRejectedValueOnce(new Error('no dialog'))
    await button(w, 'Browse').trigger('click')
    await flushPromises()
    expect(feedback(w)).toBe('Browsing for a folder failed: no dialog')
    expect((w.find('.path-input').element as HTMLInputElement).value, 'the earlier pick stays').toBe('D:/new')
    w.unmount()
  })

  it('Use this folder switches and reloads, says whether a fresh database was made, and says why when it cannot', async () => {
    const w = await mountModal()
    const pickAndSwitch = async () => {
      await button(w, 'Browse').trigger('click')
      await flushPromises()
      await button(w, 'Use this folder').trigger('click')
      await flushPromises()
    }
    await pickAndSwitch()
    expect(api.SetDataRoot).toHaveBeenLastCalledWith('D:/new')
    expect(w.find('.path-text').text()).toBe('D:/new')
    expect(feedback(w)).toBe('Data folder updated. Timelines reloaded from new location.')
    expect(w.emitted('refresh')).toHaveLength(1)
    expect(w.find('.change-actions').exists()).toBe(false)

    api.BrowseDataFolder.mockResolvedValue({ path: 'E:/empty' })
    api.SetDataRoot.mockResolvedValueOnce({ status: 'ok', isNewDb: true } as never)
    await pickAndSwitch()
    expect(feedback(w)).toContain('a fresh one has been created')

    api.BrowseDataFolder.mockResolvedValue({ path: 'F:/locked' })
    api.SetDataRoot.mockResolvedValueOnce({ status: 'error', message: 'Access denied' })
    await pickAndSwitch()
    expect(feedback(w)).toBe('Access denied')
    expect(w.find('.path-text').text()).toBe('E:/empty')
    api.SetDataRoot.mockResolvedValueOnce({ status: 'error' } as never)
    await button(w, 'Use this folder').trigger('click')
    await flushPromises()
    expect(feedback(w)).toBe('Failed to update folder.')
    api.SetDataRoot.mockRejectedValueOnce(new Error('timed out'))
    await button(w, 'Use this folder').trigger('click')
    await flushPromises()
    expect(feedback(w), 'not stuck on Working…').toBe('Switching the data folder failed: timed out')
    expect(button(w, 'Use this folder').attributes('disabled')).toBeUndefined()
    expect(w.emitted('refresh')).toHaveLength(2)
    w.unmount()
  })

  it('Copy data here says why when it cannot, with the backend reason or a plain one', async () => {
    const w = await mountModal()
    await button(w, 'Browse').trigger('click')
    await flushPromises()
    api.MoveDataFolder.mockResolvedValueOnce({ status: 'error', message: 'Not enough space' })
    await button(w, 'Copy data here').trigger('click')
    await flushPromises()
    expect(feedback(w)).toBe('Not enough space')
    api.MoveDataFolder.mockResolvedValueOnce({ status: 'error' } as never)
    await button(w, 'Copy data here').trigger('click')
    await flushPromises()
    expect(feedback(w)).toBe('Failed to copy data.')
    api.MoveDataFolder.mockRejectedValueOnce(new Error('gone'))
    await button(w, 'Copy data here').trigger('click')
    await flushPromises()
    expect(feedback(w)).toBe('Copying the data folder failed: gone')
    expect(w.emitted('refresh')).toBeUndefined()
    expect(w.find('.path-text').text()).toBe('C:/data')
    w.unmount()
  })

  it('a backup says Working… and locks its button while it runs; without media when unticked; a cancel says nothing', async () => {
    let done!: (v: unknown) => void
    api.CreateBackup.mockReturnValueOnce(new Promise(r => { done = r }) as never)
    const w = await mountModal()
    await box(w, 'Include images').setValue(false)
    await button(w, 'Create Backup Now').trigger('click')
    expect(api.CreateBackup).toHaveBeenCalledWith(false)
    expect(feedback(w)).toBe('Working…')
    expect(button(w, 'Create Backup Now').attributes('disabled')).toBeDefined()
    expect(button(w, 'Browse').attributes('disabled')).toBeDefined()
    done({ status: 'cancelled' })
    await flushPromises()
    expect(w.find('.feedback').exists()).toBe(false)
    expect(api.GetBackupSettings, 'nothing new to list').toHaveBeenCalledOnce()

    api.CreateBackup.mockResolvedValueOnce({ status: 'error' } as never)
    await button(w, 'Create Backup Now').trigger('click')
    await flushPromises()
    expect(feedback(w)).toBe('Backup failed.')
    api.CreateBackup.mockRejectedValueOnce(new Error('disk gone'))
    await button(w, 'Create Backup Now').trigger('click')
    await flushPromises()
    expect(feedback(w)).toBe('Backup failed: disk gone')
    expect(button(w, 'Create Backup Now').attributes('disabled')).toBeUndefined()
    w.unmount()
  })

  it('a refused schedule change is said', async () => {
    api.SaveBackupSettings.mockRejectedValueOnce(new Error('locked'))
    const w = await mountModal()
    await w.find('select.interval-select').setValue('daily')
    await flushPromises()
    expect(feedback(w)).toBe('Saving the backup schedule failed: locked')
    w.unmount()
  })

  it('good news fades after four seconds; bad news stays', async () => {
    vi.useFakeTimers()
    try {
      const w = await mountModal()
      await button(w, 'Create Backup Now').trigger('click')
      await flushPromises()
      expect(feedback(w)).toBe('Backup saved to backups folder.')
      vi.advanceTimersByTime(4000)
      await flushPromises()
      expect(w.find('.feedback').exists()).toBe(false)

      api.CreateBackup.mockResolvedValueOnce({ status: 'error', message: 'full' })
      await button(w, 'Create Backup Now').trigger('click')
      await flushPromises()
      vi.advanceTimersByTime(10000)
      await flushPromises()
      expect(feedback(w)).toBe('full')
      w.unmount()
    } finally {
      vi.useRealTimers()
    }
  })

  it('lists at most eight recent backups with their size in B, KB or MB', async () => {
    const sizes = [512, 1536, 1.5 * 1024 * 1024, 1024, 1023 * 1024, 1024 * 1024, 1, 1, 1, 1]
    api.GetBackupSettings.mockResolvedValue({
      interval: 'daily', lastAutoBackupAt: null, backupsFolder: '',
      recentBackups: sizes.map((SizeBytes, i) => makeBackupInfo({ FileName: `b${i}.zip`, SizeBytes })),
    })
    const w = await mountModal()
    const entries = w.findAll('.backup-entry')
    expect(entries).toHaveLength(8)
    expect(entries.slice(0, 6).map(e => e.find('.backup-meta').text().split(' · ')[0]))
      .toEqual(['512 B', '1.5 KB', '1.5 MB', '1.0 KB', '1023.0 KB', '1.0 MB'])
    expect(entries[0]!.find('.backup-name').attributes('data-tip')).toBe('b0.zip')
    w.unmount()
  })

  it('Open shows the data folder; the theme button opens the theme settings and they close', async () => {
    const w = await mountModal()
    await w.findAll('button').find(b => b.text() === 'Open')!.trigger('click')
    expect(api.OpenDataFolder).toHaveBeenCalledOnce()
    await button(w, 'Open theme settings').trigger('click')
    expect(document.body.querySelector('.app-theme-modal-stub')).not.toBeNull()
    w.findComponent({ name: 'AppThemeModal' }).vm.$emit('close')
    await flushPromises()
    expect(document.body.querySelector('.app-theme-modal-stub')).toBeNull()
    w.unmount()
  })
})
