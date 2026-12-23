import os from 'node:os'
import { contextBridge, ipcRenderer, webUtils, IpcRendererEvent } from 'electron'
import { IpcChannels } from '../shared/ipcChannels'
import type { McpActivityEntry } from '../shared/mcpActivity'

import type { RecurrenceSummary } from '../shared/recurrence'
import type { PluginSettingState, PluginSettingValue } from '../shared/pluginSettings'
import type { AiProviderInput, AiProviderSet } from '../shared/aiProviders'
import type { TurnSettings } from '../shared/iceConfig'
import type { CalendarAnswer, CalendarQuery } from '../shared/calendar'
import type { ConnectionResult, ConnectionService, ServiceStatusView } from '../shared/connections'
import type { CalendarBridge, CalendarResult, CalendarSubscription, QuickAddInput, SubscriptionInput } from '../shared/calendarApi'
import type {
  RenewalCreateInput,
  RenewalPatch,
  RenewalRecord,
  RenewalResult,
  RenewalSnapshot
} from '../shared/renewalApi'
import type { RenewalKind } from '../shared/renewalKinds'
import type { ProblemReportDraft, WindowError } from '../shared/problemReport'
import type { ActivityBySlug } from '../shared/workspaceLanes'
import type { NotificationCategory, NotificationPolicy } from '../shared/notificationPolicy'
import type { Subtask } from '../shared/subtasks'
import type { RemoteMutation } from '../shared/collabProtocol'
import type { StartupSettings } from '../shared/startupSettings'
import type { ModelCapabilities } from '../shared/modelCapabilities'
import type { ImportedBoard } from '../shared/foreignImport'
import type { VaultImportResult } from '../shared/obsidianImport'
import type { PagePreview } from '../shared/linkPreview'
import type { ReleaseNotesState } from '../shared/releaseNotes'
import type {
  Item,
  Tag,
  UpdateCheckResult,
  UpdateProgress,
  CreateItemPayload,
  CreateTagPayload,
  PaginatedResult,
  Relation,
  RelationType,
  AiStreamParams,
  AiUsage,
  AiStructuredParams,
  AiStructuredResult,
  BulkUpdatePayload,
  SearchQuery,
  TaskQueryParams,
  HardwareSpecs,
  OllamaStatus,
  PullProgressEvent,
  FocusSession,
  CreateFocusSessionPayload,
  NoteMetadata,
  NoteSearchResult,
  GitCommit,
  GitStatusResult,
  ClipboardItem,
  AnalyticsData,
  PluginInfo,
  PluginLogLine,
  ShortcutMap,
  AiMemory,
  CreateMemoryPayload,
  ContextExport,
  WorkspaceFileInfo,
  SyncPayload
} from '../shared/types'

/** one file offered by a sync peer */
interface SyncFileEntry {
  relPath: string
  mtime: number
  size: number
  sha256: string
}

/** every ipcRenderer.on() subscription must return an unsubscribe for useEffect cleanup */

const api = {
  app: {
    platform: process.platform,
    versions: {
      electron: process.versions.electron,
      node: process.versions.node,
      chrome: process.versions.chrome
    },
    /** read here, not over IPC: it can't change while running and lists shouldn't wait on it */
    osUserName: (() => {
      try {
        return os.userInfo().username
      } catch {
        // docker and locked-down accounts have no passwd entry
        return ''
      }
    })(),
    getVersion: (): Promise<string> =>
      ipcRenderer.invoke(IpcChannels.APP_GET_VERSION),
    getDataPath: (): Promise<string> =>
      ipcRenderer.invoke(IpcChannels.APP_GET_DATA_PATH),
    openExternal: (url: string): Promise<void> =>
      ipcRenderer.invoke(IpcChannels.APP_OPEN_EXTERNAL, url),
    minimize: (): void => ipcRenderer.send(IpcChannels.APP_MINIMIZE),
    maximize: (): void => ipcRenderer.send(IpcChannels.APP_MAXIMIZE),
    close: (): void => ipcRenderer.send(IpcChannels.APP_CLOSE),
    /** the colours the title bar was drawn in, for the window's own buttons */
    setTitleBarColors: (colors: { color: string; symbolColor: string }): void =>
      ipcRenderer.send(IpcChannels.APP_TITLE_BAR_COLORS, colors),
    saveFile: (defaultName: string, content: string): Promise<boolean> =>
      ipcRenderer.invoke(IpcChannels.APP_SAVE_FILE, defaultName, content),
    saveBinaryFile: (defaultName: string, data: ArrayBuffer, extension: string): Promise<boolean> =>
      ipcRenderer.invoke(IpcChannels.APP_SAVE_BINARY_FILE, defaultName, data, extension),
    showItemInFolder: (filePath: string): Promise<void> =>
      ipcRenderer.invoke(IpcChannels.APP_SHOW_ITEM_IN_FOLDER, filePath),
    openPath: (filePath: string): Promise<boolean> =>
      ipcRenderer.invoke(IpcChannels.APP_OPEN_PATH, filePath),
    /** failures come back as a result, not a throw */
    checkForUpdates: (): Promise<UpdateCheckResult> =>
      ipcRenderer.invoke(IpcChannels.APP_CHECK_FOR_UPDATES),
    /** null when nothing's downloading */
    updateState: (): Promise<UpdateProgress | null> =>
      ipcRenderer.invoke(IpcChannels.APP_UPDATE_STATE),
    installUpdate: (): Promise<void> =>
      ipcRenderer.invoke(IpcChannels.APP_INSTALL_UPDATE),
    /** the patch notes from GitHub, kept for offline; force asks GitHub even when they're recent */
    releaseNotes: (force?: boolean): Promise<ReleaseNotesState> =>
      ipcRenderer.invoke(IpcChannels.APP_RELEASE_NOTES, force === true),
    /** the updater's log file, selected in its folder */
    showUpdateLog: (): Promise<void> =>
      ipcRenderer.invoke(IpcChannels.APP_SHOW_UPDATE_LOG),
    /** the app's own error log, selected in its folder */
    showAppLog: (): Promise<void> =>
      ipcRenderer.invoke(IpcChannels.APP_SHOW_APP_LOG),
    /** version, system, the recent log and what happened started from the seed, all with the home folder as ~ and keys redacted */
    problemReport: (seed?: string): Promise<ProblemReportDraft> =>
      ipcRenderer.invoke(IpcChannels.APP_PROBLEM_REPORT, seed ?? ''),
    /** why the window was just reloaded after a crash, once; null when it wasn't */
    crashNotice: (): Promise<string | null> =>
      ipcRenderer.invoke(IpcChannels.APP_CRASH_NOTICE),
    /** fire and forget: a failing window can't wait on an answer */
    logError: (error: WindowError): void =>
      ipcRenderer.send(IpcChannels.APP_LOG_ERROR, error),
    /** null when a failed download is cleared */
    onUpdateProgress: (callback: (progress: UpdateProgress | null) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, progress: UpdateProgress | null) => callback(progress)
      ipcRenderer.on(IpcChannels.APP_UPDATE_PROGRESS, handler)
      return () => ipcRenderer.removeListener(IpcChannels.APP_UPDATE_PROGRESS, handler)
    },
    // electron 32 removed File.path, this is the only way to a dropped file's path
    getPathForFile: (file: File): string => {
      try {
        return webUtils.getPathForFile(file)
      } catch {
        return ''
      }
    },
    onNavigateToView: (callback: (view: string) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, view: string) => callback(view)
      ipcRenderer.on(IpcChannels.APP_NAVIGATE_TO_VIEW, handler)
      return () => ipcRenderer.removeListener(IpcChannels.APP_NAVIGATE_TO_VIEW, handler)
    }
  },

  db: {
    getItems: async (
      context: string,
      type: string,
      page: number,
      pageSize: number
    ): Promise<PaginatedResult<Item>> => {
      const res = await ipcRenderer.invoke(IpcChannels.DB_GET_ITEMS, context, type, page, pageSize)
      if (!res.success) throw new Error(res.error)
      return res.data
    },

    createItem: async (
      payload: CreateItemPayload,
      tagIds: string[] = []
    ): Promise<Item> => {
      const res = await ipcRenderer.invoke(IpcChannels.DB_CREATE_ITEM, payload, tagIds)
      if (!res.success) throw new Error(res.error)
      window.dispatchEvent(new CustomEvent('db-mutation', { detail: { type: 'createItem', item: res.data, tagIds } }))
      return res.data
    },

    updateItem: async (
      id: string,
      patch: Partial<Item>,
      tagIds?: string[]
    ): Promise<Item> => {
      const res = await ipcRenderer.invoke(IpcChannels.DB_UPDATE_ITEM, id, patch, tagIds)
      if (!res.success) throw new Error(res.error)
      window.dispatchEvent(new CustomEvent('db-mutation', { detail: { type: 'updateItem', item: res.data, tagIds } }))
      return res.data
    },

    deleteItem: async (id: string): Promise<void> => {
      const res = await ipcRenderer.invoke(IpcChannels.DB_DELETE_ITEM, id)
      if (!res.success) throw new Error(res.error)
      // context rides along since the item's gone; collab filters by workspace or deletes broadcast everywhere
      window.dispatchEvent(
        new CustomEvent('db-mutation', { detail: { type: 'deleteItem', id, context: res.data?.context ?? null } })
      )
    },

    getTags: async (): Promise<Tag[]> => {
      const res = await ipcRenderer.invoke(IpcChannels.DB_GET_TAGS)
      if (!res.success) throw new Error(res.error)
      return res.data
    },

    createTag: async (payload: CreateTagPayload): Promise<Tag> => {
      const res = await ipcRenderer.invoke(IpcChannels.DB_CREATE_TAG, payload)
      if (!res.success) throw new Error(res.error)
      window.dispatchEvent(new CustomEvent('db-mutation', { detail: { type: 'createTag', tag: res.data } }))
      return res.data
    },

    updateTag: async (id: string, payload: Partial<CreateTagPayload>): Promise<Tag> => {
      const res = await ipcRenderer.invoke(IpcChannels.DB_UPDATE_TAG, id, payload)
      if (!res.success) throw new Error(res.error)
      window.dispatchEvent(new CustomEvent('db-mutation', { detail: { type: 'updateTag', tag: res.data } }))
      return res.data
    },

    deleteTag: async (id: string): Promise<void> => {
      const res = await ipcRenderer.invoke(IpcChannels.DB_DELETE_TAG, id)
      if (!res.success) throw new Error(res.error)
      window.dispatchEvent(new CustomEvent('db-mutation', { detail: { type: 'deleteTag', id } }))
    },

    getSetting: async (key: string): Promise<unknown> => {
      const res = await ipcRenderer.invoke(IpcChannels.DB_GET_SETTING, key)
      if (!res.success) throw new Error(res.error)
      return res.data
    },

    setSetting: async (key: string, value: unknown): Promise<void> => {
      const res = await ipcRenderer.invoke(IpcChannels.DB_SET_SETTING, key, value)
      if (!res.success) throw new Error(res.error)
    },

    deleteSetting: async (key: string): Promise<void> => {
      const res = await ipcRenderer.invoke(IpcChannels.DB_DELETE_SETTING, key)
      if (!res.success) throw new Error(res.error)
    },

    getRelations: async (itemId: string): Promise<Relation[]> => {
      const res = await ipcRenderer.invoke(IpcChannels.DB_GET_RELATIONS, itemId)
      if (!res.success) throw new Error(res.error)
      return res.data
    },

    createRelation: async (fromId: string, toId: string, type: RelationType): Promise<Relation> => {
      const res = await ipcRenderer.invoke(IpcChannels.DB_CREATE_RELATION, fromId, toId, type)
      if (!res.success) throw new Error(res.error)
      window.dispatchEvent(new CustomEvent('db-mutation', { detail: { type: 'createRelation', relation: res.data } }))
      return res.data
    },

    deleteRelation: async (id: string): Promise<void> => {
      const res = await ipcRenderer.invoke(IpcChannels.DB_DELETE_RELATION, id)
      if (!res.success) throw new Error(res.error)
      window.dispatchEvent(new CustomEvent('db-mutation', { detail: { type: 'deleteRelation', id } }))
    },

    searchItems: async (query: SearchQuery): Promise<PaginatedResult<Item>> => {
      const res = await ipcRenderer.invoke(IpcChannels.DB_SEARCH_ITEMS, query)
      if (!res.success) throw new Error(res.error)
      return res.data
    },

    getContexts: async (): Promise<string[]> => {
      const res = await ipcRenderer.invoke(IpcChannels.DB_GET_CONTEXTS)
      if (!res.success) throw new Error(res.error)
      return res.data
    },

    bulkUpdateItems: async (payload: BulkUpdatePayload): Promise<{ updated: number }> => {
      const res = await ipcRenderer.invoke(IpcChannels.DB_BULK_UPDATE_ITEMS, payload)
      if (!res.success) throw new Error(res.error)
      window.dispatchEvent(new CustomEvent('db-mutation', { detail: { type: 'bulkUpdateItems', payload } }))
      return res.data
    },

    bulkDeleteItems: async (ids: string[]): Promise<{ deleted: number }> => {
      const res = await ipcRenderer.invoke(IpcChannels.DB_BULK_DELETE_ITEMS, ids)
      if (!res.success) throw new Error(res.error)
      window.dispatchEvent(new CustomEvent('db-mutation', { detail: { type: 'bulkDeleteItems', ids } }))
      return res.data
    },

    rebalancePositions: async (context: string, status: string): Promise<void> => {
      const res = await ipcRenderer.invoke(IpcChannels.DB_REBALANCE_POSITIONS, context, status)
      if (!res.success) throw new Error(res.error)
      window.dispatchEvent(new CustomEvent('db-mutation', { detail: { type: 'rebalancePositions', context, status } }))
    },

    queryTasks: async (context: string, params: TaskQueryParams): Promise<PaginatedResult<Item>> => {
      const res = await ipcRenderer.invoke(IpcChannels.DB_QUERY_TASKS, context, params)
      if (!res.success) throw new Error(res.error)
      return res.data
    },

    createFocusSession: async (payload: CreateFocusSessionPayload): Promise<FocusSession> => {
      const res = await ipcRenderer.invoke(IpcChannels.DB_CREATE_FOCUS_SESSION, payload)
      if (!res.success) throw new Error(res.error)
      return res.data
    },

    getFocusSessions: async (context: string): Promise<FocusSession[]> => {
      const res = await ipcRenderer.invoke(IpcChannels.DB_GET_FOCUS_SESSIONS, context)
      if (!res.success) throw new Error(res.error)
      return res.data
    },

    exportContext: async (context: string, contextName: string): Promise<{ success: boolean; filePath?: string; cancelled?: boolean; error?: string }> => {
      return ipcRenderer.invoke(IpcChannels.DB_EXPORT_CONTEXT, context, contextName)
    },

    /** payload for our own export, foreign for another app's board; exactly one is set */
    importContext: async (): Promise<{
      success: boolean
      payload?: ContextExport
      foreign?: ImportedBoard
      cancelled?: boolean
      error?: string
    }> => {
      return ipcRenderer.invoke(IpcChannels.DB_IMPORT_CONTEXT)
    },

    importContextData: async (newContextSlug: string, data: ContextExport): Promise<{ success: boolean; error?: string }> => {
      return ipcRenderer.invoke(IpcChannels.DB_IMPORT_CONTEXT_DATA, newContextSlug, data)
    },

    renameContext: async (oldSlug: string, newSlug: string): Promise<{ success: boolean; error?: string }> => {
      return ipcRenderer.invoke(IpcChannels.DB_RENAME_CONTEXT, oldSlug, newSlug)
    },

    /** every workspace's open work, dates around now, recent focus and last change, keyed by slug */
    workspaceActivity: async (): Promise<ActivityBySlug> => {
      const res = await ipcRenderer.invoke(IpcChannels.DB_WORKSPACE_ACTIVITY)
      if (!res.success) throw new Error(res.error)
      return res.data
    }
  },

  // streamId lets features stream at once; omitted means legacy global behaviour
  ai: {
    startStream: (params: AiStreamParams, streamId?: string): Promise<void> =>
      ipcRenderer.invoke(IpcChannels.AI_STREAM_START, params, streamId),

    abortStream: (streamId?: string): Promise<void> =>
      ipcRenderer.invoke(IpcChannels.AI_STREAM_ABORT, streamId),

    /** uses the connection's saved key, and only if baseURL is still on the site it was saved for */
    testConnection: (baseURL: string, providerId: string): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke(IpcChannels.AI_TEST_CONNECTION, baseURL, providerId),

    providers: {
      load: (): Promise<AiProviderSet> => ipcRenderer.invoke(IpcChannels.AI_PROVIDERS_LOAD),
      save: (providers: AiProviderInput[], activeId: string): Promise<AiProviderSet> =>
        ipcRenderer.invoke(IpcChannels.AI_PROVIDERS_SAVE, { providers, activeId }),
      activate: (id: string): Promise<AiProviderSet> => ipcRenderer.invoke(IpcChannels.AI_PROVIDERS_ACTIVATE, id),
      /** an empty key clears it */
      setKey: (id: string, key: string): Promise<AiProviderSet> => ipcRenderer.invoke(IpcChannels.AI_PROVIDERS_SET_KEY, id, key)
    },

    generateStructured: (params: AiStructuredParams): Promise<AiStructuredResult> =>
      ipcRenderer.invoke(IpcChannels.AI_GENERATE_STRUCTURED, params),

    abortStructured: (): Promise<void> =>
      ipcRenderer.invoke(IpcChannels.AI_GENERATE_ABORT),

    getCapabilities: (model: string, force?: boolean): Promise<ModelCapabilities> =>
      ipcRenderer.invoke(IpcChannels.AI_GET_CAPABILITIES, model, force),

    // call the returned unsubscribe on unmount
    onChunk: (callback: (chunk: string, streamId?: string) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, chunk: string, streamId?: string) => callback(chunk, streamId)
      ipcRenderer.on(IpcChannels.AI_CHUNK, handler)
      return () => ipcRenderer.removeListener(IpcChannels.AI_CHUNK, handler)
    },

    onDone: (callback: (streamId?: string, usage?: AiUsage) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, streamId?: string, usage?: AiUsage) => callback(streamId, usage)
      ipcRenderer.on(IpcChannels.AI_DONE, handler)
      return () => ipcRenderer.removeListener(IpcChannels.AI_DONE, handler)
    },

    onError: (callback: (errMessage: string, streamId?: string) => void): (() => void) => {
      const handler = (_event: IpcRendererEvent, errMessage: string, streamId?: string) => callback(errMessage, streamId)
      ipcRenderer.on(IpcChannels.AI_ERROR, handler)
      return () => ipcRenderer.removeListener(IpcChannels.AI_ERROR, handler)
    }
  },

  widget: {
    toggle: (active: boolean): Promise<void> =>
      ipcRenderer.invoke(IpcChannels.WIDGET_TOGGLE, active),
    setPosition: (pos: string): Promise<void> =>
      ipcRenderer.invoke(IpcChannels.WIDGET_SET_POSITION, pos),
    setOpacity: (opacity: number): Promise<void> =>
      ipcRenderer.invoke(IpcChannels.WIDGET_SET_OPACITY, opacity)
  },

  // theme hot-reload
  onThemeUpdate: (callback: (css: string) => void): (() => void) => {
    const handler = (_event: IpcRendererEvent, css: string) => callback(css)
    ipcRenderer.on(IpcChannels.THEME_UPDATE, handler)
    return () => ipcRenderer.removeListener(IpcChannels.THEME_UPDATE, handler)
  },

  hud: {
    toggle: (active?: boolean): Promise<void> =>
      ipcRenderer.invoke(IpcChannels.HUD_TOGGLE, active),

    hide: (): Promise<void> =>
      ipcRenderer.invoke(IpcChannels.HUD_HIDE),

    onReset: (callback: () => void): (() => void) => {
      const handler = () => callback()
      ipcRenderer.on(IpcChannels.HUD_RESET, handler)
      return () => ipcRenderer.removeListener(IpcChannels.HUD_RESET, handler)
    },

    resize: (height: number): void => {
      ipcRenderer.send(IpcChannels.HUD_RESIZE, height)
    }
  },

  webhook: {
    toggle: (active: boolean, port: number): Promise<void> =>
      ipcRenderer.invoke(IpcChannels.WEBHOOK_TOGGLE, active, port),
    getToken: (): Promise<string> =>
      ipcRenderer.invoke(IpcChannels.WEBHOOK_GET_TOKEN)
  },

  tray: {
    summary: (): Promise<{ context: string; contextColor?: string; captureShortcut?: string; overdue: number; dueToday: number; open: number; renewalsSoon: number }> =>
      ipcRenderer.invoke(IpcChannels.TRAY_SUMMARY),
    action: (action: string): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.TRAY_ACTION, action),
    /** fires in every window */
    onStartupChanged: (callback: (settings: StartupSettings) => void): (() => void) => {
      const listener = (_e: IpcRendererEvent, settings: StartupSettings): void => callback(settings)
      ipcRenderer.on(IpcChannels.STARTUP_CHANGED, listener)
      return () => ipcRenderer.removeListener(IpcChannels.STARTUP_CHANGED, listener)
    },
    /** the panel measures its own content */
    resize: (height: number): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.TRAY_RESIZE, height),
    getStartup: (): Promise<StartupSettings> => ipcRenderer.invoke(IpcChannels.STARTUP_GET),
    setStartup: (settings: StartupSettings): Promise<StartupSettings> =>
      ipcRenderer.invoke(IpcChannels.STARTUP_SET, settings)
  },

  subtasks: {
    list: (itemId: string): Promise<Subtask[]> => ipcRenderer.invoke(IpcChannels.SUBTASK_LIST, itemId),
    add: (itemId: string, title: string): Promise<{ ok: boolean; reason?: string }> =>
      ipcRenderer.invoke(IpcChannels.SUBTASK_ADD, itemId, title),
    update: (id: string, patch: { title?: string; done?: boolean; position?: number }): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.SUBTASK_UPDATE, id, patch),
    remove: (id: string): Promise<{ ok: boolean }> => ipcRenderer.invoke(IpcChannels.SUBTASK_DELETE, id),
    /** markdown checkboxes in the body become subtasks */
    convert: (itemId: string): Promise<{ ok: boolean; converted?: number; reason?: string }> =>
      ipcRenderer.invoke(IpcChannels.SUBTASK_CONVERT, itemId)
  },

  exporter: {
    /** save dialog, then writes the chosen format */
    items: (options: {
      context: string | null
      format: 'markdown' | 'csv' | 'json'
    }): Promise<{ ok: boolean; filePath?: string; count?: number; reason?: string }> =>
      ipcRenderer.invoke(IpcChannels.EXPORT_ITEMS, options)
  },

  notifications: {
    /** through the shared policy; resolves to whether it fired */
    send: (input: {
      category: NotificationCategory
      title: string
      body: string
      dedupeKey?: string
      dedupeWindowMs?: number
      itemId?: string
    }): Promise<boolean> => ipcRenderer.invoke(IpcChannels.NOTIFY_SEND, input),
    getPolicy: (): Promise<NotificationPolicy> => ipcRenderer.invoke(IpcChannels.NOTIFY_GET_POLICY),
    setPolicy: (policy: NotificationPolicy): Promise<NotificationPolicy> =>
      ipcRenderer.invoke(IpcChannels.NOTIFY_SET_POLICY, policy)
  },

  recurrence: {
    list: (context?: string): Promise<RecurrenceSummary[]> =>
      ipcRenderer.invoke(IpcChannels.RECURRENCE_LIST, context),
    create: (input: {
      context: string
      title: string
      body?: string
      type?: 'card' | 'task'
      status?: string
      priority?: number
      rule: { freq: string; interval?: number; byWeekday?: number[]; startAt: number; untilAt?: number | null }
    }): Promise<{ ok: boolean; id?: string; reason?: string }> =>
      ipcRenderer.invoke(IpcChannels.RECURRENCE_CREATE, input),
    remove: (id: string): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.RECURRENCE_DELETE, id),
    setActive: (id: string, active: boolean): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(IpcChannels.RECURRENCE_SET_ACTIVE, id, active)
  },

  connections: {
    list: (): Promise<ServiceStatusView[]> => ipcRenderer.invoke(IpcChannels.CONNECTIONS_LIST),
    /** the key is checked with the service, then kept in main; it never comes back */
    connect: (service: ConnectionService, key: string | Record<string, string>): Promise<ConnectionResult<ServiceStatusView>> =>
      ipcRenderer.invoke(IpcChannels.CONNECTIONS_CONNECT, service, key),
    disconnect: (service: ConnectionService): Promise<ServiceStatusView> => ipcRenderer.invoke(IpcChannels.CONNECTIONS_DISCONNECT, service),
    syncNow: (service: ConnectionService): Promise<ServiceStatusView> => ipcRenderer.invoke(IpcChannels.CONNECTIONS_SYNC_NOW, service),
    setRepo: (slug: string, repo: string | null, scope: 'assigned' | 'all'): Promise<ConnectionResult<ServiceStatusView>> =>
      ipcRenderer.invoke(IpcChannels.CONNECTIONS_SET_REPO, { slug, repo, scope }),
    /** the Todoist project a workspace follows, or null to stop */
    setProject: (slug: string, project: string | null): Promise<ConnectionResult<ServiceStatusView>> =>
      ipcRenderer.invoke(IpcChannels.CONNECTIONS_SET_PROJECT, { slug, project }),
    /** the Linear team a workspace follows, or null to stop, and whose issues */
    setTeam: (slug: string, team: string | null, scope: 'assigned' | 'all'): Promise<ConnectionResult<ServiceStatusView>> =>
      ipcRenderer.invoke(IpcChannels.CONNECTIONS_SET_TEAM, { slug, team, scope }),
    /** the Jira project a workspace follows, or null to stop, and whose issues */
    setJiraProject: (slug: string, project: string | null, scope: 'assigned' | 'all'): Promise<ConnectionResult<ServiceStatusView>> =>
      ipcRenderer.invoke(IpcChannels.CONNECTIONS_SET_JIRA_PROJECT, { slug, project, scope }),
    /** the Notion database a workspace follows, or null to stop, and any columns picked for it */
    setNotionDatabase: (slug: string, source: string | null, done?: string | null, date?: string | null): Promise<ConnectionResult<ServiceStatusView>> =>
      ipcRenderer.invoke(IpcChannels.CONNECTIONS_SET_NOTION_DATABASE, { slug, source, done, date }),
    /** asks for a folder for the workspace to follow in Obsidian; the path is chosen in the system's own dialog */
    pickFolder: (slug: string): Promise<ConnectionResult<ServiceStatusView>> => ipcRenderer.invoke(IpcChannels.CONNECTIONS_PICK_FOLDER, slug),
    clearFolder: (slug: string): Promise<ServiceStatusView> => ipcRenderer.invoke(IpcChannels.CONNECTIONS_CLEAR_FOLDER, slug),
    onChanged: (callback: () => void): (() => void) => {
      const handler = (): void => callback()
      ipcRenderer.on(IpcChannels.CONNECTIONS_CHANGED, handler)
      return () => ipcRenderer.removeListener(IpcChannels.CONNECTIONS_CHANGED, handler)
    }
  },

  calendar: {
    entries: (query: CalendarQuery): Promise<CalendarResult<CalendarAnswer>> =>
      ipcRenderer.invoke(IpcChannels.CALENDAR_ENTRIES, query),
    move: async (itemId: string, due: number): Promise<CalendarResult<{ item: Item; previous: number | null }>> => {
      const res: CalendarResult<{ item: Item; previous: number | null }> = await ipcRenderer.invoke(IpcChannels.CALENDAR_MOVE, itemId, due)
      if (res?.ok) window.dispatchEvent(new CustomEvent('item-updated'))
      return res
    },
    quickAdd: async (input: QuickAddInput): Promise<CalendarResult<Item>> => {
      const res: CalendarResult<Item> = await ipcRenderer.invoke(IpcChannels.CALENDAR_QUICK_ADD, input)
      if (res?.ok) window.dispatchEvent(new CustomEvent('item-updated'))
      return res
    },
    subscriptions: (): Promise<CalendarResult<CalendarSubscription[]>> =>
      ipcRenderer.invoke(IpcChannels.CALENDAR_SUBSCRIPTIONS),
    subscribe: (input: SubscriptionInput): Promise<CalendarResult<{ subscription: CalendarSubscription; events: number }>> =>
      ipcRenderer.invoke(IpcChannels.CALENDAR_SUBSCRIBE, input),
    updateSubscription: (id: string, patch: Partial<Pick<SubscriptionInput, 'name' | 'color' | 'workspace'>>): Promise<CalendarResult<true>> =>
      ipcRenderer.invoke(IpcChannels.CALENDAR_UPDATE_SUBSCRIPTION, id, patch),
    unsubscribe: (id: string): Promise<CalendarResult<true>> =>
      ipcRenderer.invoke(IpcChannels.CALENDAR_UNSUBSCRIBE, id),
    refresh: (force: boolean, olderThanMs?: number): Promise<CalendarResult<boolean>> =>
      ipcRenderer.invoke(IpcChannels.CALENDAR_REFRESH, force, olderThanMs),
    importIcs: (input: { color?: string; workspace?: string | null }): Promise<CalendarResult<{ subscription: CalendarSubscription; events: number }>> =>
      ipcRenderer.invoke(IpcChannels.CALENDAR_IMPORT_ICS, input),
    exportIcs: (workspaces: string[] | null): Promise<CalendarResult<{ filePath: string; count: number }>> =>
      ipcRenderer.invoke(IpcChannels.CALENDAR_EXPORT_ICS, workspaces),
    syncWindows: (workspaces: string[] | null): Promise<CalendarResult<{ imported: number; pushed: number; note?: string }>> =>
      ipcRenderer.invoke(IpcChannels.CALENDAR_SYNC_WINDOWS, workspaces),
    onChanged: (callback: () => void): (() => void) => {
      const handler = (): void => callback()
      ipcRenderer.on(IpcChannels.CALENDAR_CHANGED, handler)
      return () => ipcRenderer.removeListener(IpcChannels.CALENDAR_CHANGED, handler)
    }
  } satisfies CalendarBridge,

  renewals: {
    list: (context?: string): Promise<RenewalResult<RenewalRecord[]>> =>
      ipcRenderer.invoke(IpcChannels.RENEWALS_LIST, context),
    create: (input: RenewalCreateInput): Promise<RenewalResult<RenewalRecord>> =>
      ipcRenderer.invoke(IpcChannels.RENEWALS_CREATE, input),
    update: (id: string, patch: RenewalPatch): Promise<RenewalResult<RenewalRecord>> =>
      ipcRenderer.invoke(IpcChannels.RENEWALS_UPDATE, id, patch),
    renewed: (id: string, to?: number | null): Promise<RenewalResult<{ record: RenewalRecord; previous: RenewalSnapshot }>> =>
      ipcRenderer.invoke(IpcChannels.RENEWALS_RENEWED, id, to ?? null),
    restore: (snapshot: RenewalSnapshot): Promise<RenewalResult<RenewalRecord>> =>
      ipcRenderer.invoke(IpcChannels.RENEWALS_RESTORE, snapshot),
    remove: (id: string): Promise<RenewalResult<RenewalSnapshot>> =>
      ipcRenderer.invoke(IpcChannels.RENEWALS_DELETE, id),
    snooze: (id: string, until: number | null): Promise<RenewalResult<RenewalRecord>> =>
      ipcRenderer.invoke(IpcChannels.RENEWALS_SNOOZE, id, until),
    checkNow: (id: string): Promise<RenewalResult<RenewalRecord>> =>
      ipcRenderer.invoke(IpcChannels.RENEWALS_CHECK_NOW, id),
    kinds: (): Promise<RenewalResult<RenewalKind[]>> => ipcRenderer.invoke(IpcChannels.RENEWALS_KINDS_GET),
    saveKinds: (kinds: RenewalKind[]): Promise<RenewalResult<RenewalKind[]>> =>
      ipcRenderer.invoke(IpcChannels.RENEWALS_KINDS_SET, kinds),
    renameField: (kindId: string, fieldId: string, label: string, alsoEntries: boolean): Promise<RenewalResult<{ kinds: RenewalKind[]; renamed: number }>> =>
      ipcRenderer.invoke(IpcChannels.RENEWALS_KINDS_RENAME, kindId, fieldId, label, alsoEntries),
    fieldUses: (fieldId: string): Promise<RenewalResult<number>> =>
      ipcRenderer.invoke(IpcChannels.RENEWALS_FIELD_USES, fieldId)
  },

  mcp: {
    /** bound port, or null when stopping; rejects on port clash */
    toggle: (active: boolean, port: number): Promise<number | null> =>
      ipcRenderer.invoke(IpcChannels.MCP_TOGGLE, active, port),

    getStatus: (): Promise<{ running: boolean; port: number; enabled: boolean; readOnly: boolean; token: string }> =>
      ipcRenderer.invoke(IpcChannels.MCP_GET_STATUS),

    setReadOnly: (readOnly: boolean): Promise<boolean> =>
      ipcRenderer.invoke(IpcChannels.MCP_SET_READ_ONLY, readOnly),

    listActivity: (limit?: number): Promise<McpActivityEntry[]> =>
      ipcRenderer.invoke(IpcChannels.MCP_ACTIVITY_LIST, limit),
    undoActivity: (id: string): Promise<{ ok: boolean; reason?: string }> =>
      ipcRenderer.invoke(IpcChannels.MCP_ACTIVITY_UNDO, id),
    regenerateToken: (): Promise<string> =>
      ipcRenderer.invoke(IpcChannels.MCP_REGENERATE_TOKEN),

    /** an MCP client changed data behind the UI's back */
    onDataChanged: (callback: () => void): (() => void) => {
      const handler = (): void => callback()
      ipcRenderer.on(IpcChannels.MCP_DATA_CHANGED, handler)
      return () => ipcRenderer.removeListener(IpcChannels.MCP_DATA_CHANGED, handler)
    }
  },

  backup: {
    run: (action?: 'backup' | 'restore' | 'delete' | 'init', filename?: string): Promise<void> =>
      ipcRenderer.invoke(IpcChannels.BACKUP_RUN, action, filename),
    getStatus: (): Promise<{
      enabled: boolean
      interval: string
      path: string
      maxCount: number
      backups: { filename: string; timestamp: number; size: number }[]
    }> => ipcRenderer.invoke(IpcChannels.BACKUP_STATUS)
  },

  tracker: {
    toggle: (active: boolean): Promise<void> =>
      ipcRenderer.invoke(IpcChannels.TRACKER_TOGGLE, active),
    getState: (): Promise<boolean> =>
      ipcRenderer.invoke(IpcChannels.TRACKER_GET_STATE),
    getActivityStats: async (context: string | null, start: number, end: number): Promise<{
      totalDurationMs: number
      byProcess: Array<{ processName: string; durationMs: number }>
      byContext: Array<{ context: string; durationMs: number }>
      byTitle: Array<{ windowTitle: string; processName: string; durationMs: number }>
    }> => {
      // handleSafe wraps this in { success, data }, unwrap to match the db.* methods
      const res = await ipcRenderer.invoke(IpcChannels.TRACKER_GET_STATS, context, start, end)
      if (!res.success) throw new Error(res.error)
      return res.data
    }
  },

  ollama: {
    listLocal: (): Promise<string[]> =>
      ipcRenderer.invoke(IpcChannels.OLLAMA_LIST_LOCAL)
  },

  cookbook: {
    getHardwareSpecs: (): Promise<HardwareSpecs> =>
      ipcRenderer.invoke(IpcChannels.HARDWARE_GET_SPECS),

    checkOllama: (): Promise<OllamaStatus> =>
      ipcRenderer.invoke(IpcChannels.OLLAMA_CHECK_INSTALLED),

    pullModel: (modelTag: string): Promise<void> =>
      ipcRenderer.invoke(IpcChannels.OLLAMA_PULL, modelTag),

    stopPull: (): Promise<void> =>
      ipcRenderer.invoke(IpcChannels.OLLAMA_STOP),

    deleteModel: (modelTag: string): Promise<boolean> =>
      ipcRenderer.invoke(IpcChannels.OLLAMA_DELETE, modelTag),

    onPullProgress: (callback: (event: PullProgressEvent) => void): (() => void) => {
      const handler = (_e: IpcRendererEvent, event: PullProgressEvent) => callback(event)
      ipcRenderer.on(IpcChannels.OLLAMA_PULL_PROGRESS, handler)
      return () => ipcRenderer.removeListener(IpcChannels.OLLAMA_PULL_PROGRESS, handler)
    },

    onPullDone: (callback: (data: { modelTag: string }) => void): (() => void) => {
      const handler = (_e: IpcRendererEvent, data: { modelTag: string }) => callback(data)
      ipcRenderer.on(IpcChannels.OLLAMA_PULL_DONE, handler)
      return () => ipcRenderer.removeListener(IpcChannels.OLLAMA_PULL_DONE, handler)
    },

    onPullError: (callback: (data: { modelTag: string; message: string }) => void): (() => void) => {
      const handler = (_e: IpcRendererEvent, data: { modelTag: string; message: string }) => callback(data)
      ipcRenderer.on(IpcChannels.OLLAMA_PULL_ERROR, handler)
      return () => ipcRenderer.removeListener(IpcChannels.OLLAMA_PULL_ERROR, handler)
    }
  },

  notes: {
    listNotes: (): Promise<NoteMetadata[]> =>
      ipcRenderer.invoke(IpcChannels.NOTES_LIST),
    readNote: (title: string): Promise<string> =>
      ipcRenderer.invoke(IpcChannels.NOTES_READ, title),
    writeNote: (title: string, content: string, oldTitle?: string): Promise<void> =>
      ipcRenderer.invoke(IpcChannels.NOTES_WRITE, title, content, oldTitle),
    deleteNote: (title: string): Promise<void> =>
      ipcRenderer.invoke(IpcChannels.NOTES_DELETE, title),
    searchNotes: (query: string): Promise<NoteSearchResult[]> =>
      ipcRenderer.invoke(IpcChannels.NOTES_SEARCH, query),
    importVault: (): Promise<{
      success: boolean
      cancelled?: boolean
      error?: string
      vault?: string
      result?: VaultImportResult
    }> => ipcRenderer.invoke(IpcChannels.NOTES_IMPORT_VAULT)
  },

  git: {
    checkRepo: (path: string): Promise<boolean> =>
      ipcRenderer.invoke(IpcChannels.GIT_CHECK, path),
    getStatus: (path: string): Promise<GitStatusResult> =>
      ipcRenderer.invoke(IpcChannels.GIT_STATUS, path),
    getLog: (path: string): Promise<GitCommit[]> =>
      ipcRenderer.invoke(IpcChannels.GIT_LOG, path)
  },

  clipboard: {
    getHistory: async (): Promise<ClipboardItem[]> => {
      const res = await ipcRenderer.invoke(IpcChannels.CLIPBOARD_GET_HISTORY)
      if (!res.success) throw new Error(res.error)
      return res.data
    },
    togglePin: async (id: string, isPinned: boolean): Promise<void> => {
      const res = await ipcRenderer.invoke(IpcChannels.CLIPBOARD_TOGGLE_PIN, id, isPinned)
      if (!res.success) throw new Error(res.error)
    },
    updateLabel: async (id: string, label: string | null): Promise<void> => {
      const res = await ipcRenderer.invoke(IpcChannels.CLIPBOARD_UPDATE_LABEL, id, label)
      if (!res.success) throw new Error(res.error)
    },
    deleteItem: async (id: string): Promise<void> => {
      const res = await ipcRenderer.invoke(IpcChannels.CLIPBOARD_DELETE_ITEM, id)
      if (!res.success) throw new Error(res.error)
    },
    clearHistory: async (): Promise<void> => {
      const res = await ipcRenderer.invoke(IpcChannels.CLIPBOARD_CLEAR_HISTORY)
      if (!res.success) throw new Error(res.error)
    },
    createSnippet: async (content: string, label: string | null): Promise<void> => {
      const res = await ipcRenderer.invoke(IpcChannels.CLIPBOARD_CREATE_SNIPPET, content, label)
      if (!res.success) throw new Error(res.error)
    },
    restoreItem: async (content: string, isPinned: boolean, label: string | null): Promise<void> => {
      const res = await ipcRenderer.invoke(IpcChannels.CLIPBOARD_RESTORE_ITEM, content, isPinned, label)
      if (!res.success) throw new Error(res.error)
    },
    paste: (content: string): Promise<void> =>
      ipcRenderer.invoke(IpcChannels.CLIPBOARD_PASTE, content),
    onHistoryChanged: (callback: () => void): (() => void) => {
      const handler = (): void => callback()
      ipcRenderer.on(IpcChannels.CLIPBOARD_HISTORY_CHANGED, handler)
      return () => ipcRenderer.removeListener(IpcChannels.CLIPBOARD_HISTORY_CHANGED, handler)
    }
  },

  analytics: {
    getAnalytics: (context?: string | null): Promise<AnalyticsData> =>
      ipcRenderer.invoke(IpcChannels.ANALYTICS_GET_DATA, context)
  },

  customizer: {
    toggleEngine: (active: boolean): Promise<void> =>
      ipcRenderer.invoke(IpcChannels.CUSTOMIZER_TOGGLE_ENGINE, active),
    getEngineState: (): Promise<boolean> =>
      ipcRenderer.invoke(IpcChannels.CUSTOMIZER_GET_ENGINE_STATE),
    updateTheme: (vars: Record<string, string>): Promise<void> =>
      ipcRenderer.invoke(IpcChannels.CUSTOMIZER_UPDATE_THEME, vars),
    /** empty when the engine is off */
    getCss: (): Promise<string> => ipcRenderer.invoke(IpcChannels.CUSTOMIZER_GET_CSS),
    getTheme: (): Promise<Record<string, string>> =>
      ipcRenderer.invoke(IpcChannels.CUSTOMIZER_GET_THEME),
    getPlugins: (): Promise<PluginInfo[]> =>
      ipcRenderer.invoke(IpcChannels.CUSTOMIZER_GET_PLUGINS),
    /** resolves with the error so a plugin that fails to start doesn't look on */
    approvePlugin: (
      filename: string,
      approval: { permissions: string[]; hosts: string[]; workspaces: string[] }
    ): Promise<{ ok: boolean; error?: string }> =>
      ipcRenderer.invoke(IpcChannels.CUSTOMIZER_APPROVE_PLUGIN, filename, approval),
    disablePlugin: (filename: string): Promise<void> =>
      ipcRenderer.invoke(IpcChannels.CUSTOMIZER_DISABLE_PLUGIN, filename),
    getPluginLog: (filename: string): Promise<PluginLogLine[]> =>
      ipcRenderer.invoke(IpcChannels.CUSTOMIZER_GET_PLUGIN_LOG, filename),
    getPluginSettings: (filename: string): Promise<{ ok: true; fields: PluginSettingState[] } | { ok: false; error: string }> =>
      ipcRenderer.invoke(IpcChannels.CUSTOMIZER_GET_PLUGIN_SETTINGS, filename),
    /** null clears a field, a key left out stays as it is */
    savePluginSettings: (filename: string, changes: Record<string, PluginSettingValue | null>): Promise<{ ok: boolean; error?: string }> =>
      ipcRenderer.invoke(IpcChannels.CUSTOMIZER_SAVE_PLUGIN_SETTINGS, filename, changes),
    openPluginsFolder: (): Promise<void> =>
      ipcRenderer.invoke(IpcChannels.CUSTOMIZER_OPEN_PLUGINS_FOLDER),
    /** installs only, doesn't enable */
    installExample: (filename: string): Promise<{ ok: boolean; error?: string }> =>
      ipcRenderer.invoke(IpcChannels.CUSTOMIZER_INSTALL_EXAMPLE, filename),
    registerShortcuts: (shortcuts: ShortcutMap): Promise<void> =>
      ipcRenderer.invoke(IpcChannels.CUSTOMIZER_REGISTER_SHORTCUTS, shortcuts),
    getShortcuts: (): Promise<ShortcutMap> =>
      ipcRenderer.invoke(IpcChannels.CUSTOMIZER_GET_SHORTCUTS)
  },

  cheatsheets: {
    list: (): Promise<Array<{ name: string; path: string; size: number; mtime: number }>> =>
      ipcRenderer.invoke(IpcChannels.CHEATSHEETS_LIST),
    add: (filePath: string): Promise<string> =>
      ipcRenderer.invoke(IpcChannels.CHEATSHEETS_ADD, filePath),
    remove: (name: string): Promise<void> =>
      ipcRenderer.invoke(IpcChannels.CHEATSHEETS_REMOVE, name),
    rename: (oldName: string, newName: string): Promise<void> =>
      ipcRenderer.invoke(IpcChannels.CHEATSHEETS_RENAME, oldName, newName),
    selectFile: (): Promise<string | null> =>
      ipcRenderer.invoke(IpcChannels.CHEATSHEETS_SELECT),
    getText: (name: string): Promise<string> =>
      ipcRenderer.invoke(IpcChannels.CHEATSHEETS_GET_TEXT, name),
    getRelevant: (name: string, query: string, maxChars?: number): Promise<string> =>
      ipcRenderer.invoke(IpcChannels.CHEATSHEETS_GET_RELEVANT, name, query, maxChars),
    search: (query: string): Promise<Array<{ name: string; matchCount: number; snippets: string[] }>> =>
      ipcRenderer.invoke(IpcChannels.CHEATSHEETS_SEARCH, query)
  },
  gamedev: {
    batchRename: (files: Array<{ oldPath: string; newPath: string }>): Promise<{
      success: boolean
      renamedCount: number
      errors: Array<{ oldPath: string; newPath: string; error: string }>
    }> => ipcRenderer.invoke(IpcChannels.GAMEDEV_BATCH_RENAME, files),
    selectTexture: (): Promise<{ path: string; dataUrl: string } | null> =>
      ipcRenderer.invoke(IpcChannels.GAMEDEV_SELECT_TEXTURE),
    loadTexture: (path: string): Promise<{ path: string; dataUrl: string } | null> =>
      ipcRenderer.invoke(IpcChannels.GAMEDEV_LOAD_TEXTURE, path),
    saveMaps: (params: { albedoPath: string; maps: { normal?: string; height?: string; roughness?: string; ao?: string } }): Promise<{ success: boolean; writtenFiles: string[]; error?: string }> =>
      ipcRenderer.invoke(IpcChannels.GAMEDEV_SAVE_MAPS, params),
    saveSeamless: (params: { originalPath: string; dataUrl: string }): Promise<{ success: boolean; filePath?: string; error?: string }> =>
      ipcRenderer.invoke(IpcChannels.GAMEDEV_SAVE_SEAMLESS, params),
    selectSpriteFolder: (): Promise<{ path: string; files: Array<{ name: string; path: string; dataUrl: string }> } | null> =>
      ipcRenderer.invoke(IpcChannels.GAMEDEV_SELECT_SPRITE_FOLDER),
    saveSpriteAtlas: (params: { folderPath: string; atlasDataUrl: string; atlasJson: string }): Promise<{ success: boolean; pngPath?: string; jsonPath?: string; error?: string }> =>
      ipcRenderer.invoke(IpcChannels.GAMEDEV_SAVE_SPRITE_ATLAS, params),
    saveSlices: (params: { originalPath: string; files: Array<{ index: number; dataUrl: string }> }): Promise<{ success: boolean; count: number; error?: string }> =>
      ipcRenderer.invoke(IpcChannels.GAMEDEV_SAVE_SLICES, params),
    saveLut: (params: { originalPath: string; dataUrl: string }): Promise<{ success: boolean; filePath?: string; error?: string }> =>
      ipcRenderer.invoke(IpcChannels.GAMEDEV_SAVE_LUT, params),
    saveUpscaled: (params: { originalPath: string; suffix: string; dataUrl: string }): Promise<{ success: boolean; filePath?: string; error?: string }> =>
      ipcRenderer.invoke(IpcChannels.GAMEDEV_SAVE_UPSCALED, params)
  },
  memory: {
    getMemories: (context?: string): Promise<AiMemory[]> =>
      ipcRenderer.invoke(IpcChannels.AI_GET_MEMORIES, context),
    saveMemory: (payload: CreateMemoryPayload): Promise<AiMemory> =>
      ipcRenderer.invoke(IpcChannels.AI_SAVE_MEMORY, payload),
    deleteMemory: (id: string): Promise<boolean> =>
      ipcRenderer.invoke(IpcChannels.AI_DELETE_MEMORY, id),
    searchMemories: (query: string, context?: string, limit?: number): Promise<AiMemory[]> =>
      ipcRenderer.invoke(IpcChannels.AI_SEARCH_MEMORIES, query, context, limit),
    togglePinMemory: (id: string): Promise<boolean> =>
      ipcRenderer.invoke(IpcChannels.AI_TOGGLE_PIN_MEMORY, id),
    updateMemoryContent: (id: string, content: string): Promise<boolean> =>
      ipcRenderer.invoke(IpcChannels.AI_UPDATE_MEMORY_CONTENT, id, content),
    auditMemories: (context: string, model: string): Promise<AiMemory[]> =>
      ipcRenderer.invoke(IpcChannels.AI_AUDIT_MEMORIES, context, model),
    consolidateMemory: (params: {
      context: string
      userText: string
      assistantText: string
      model: string
    }): Promise<AiMemory[]> => ipcRenderer.invoke(IpcChannels.AI_CONSOLIDATE_MEMORY, params)
  },
  workspace: {
    selectFolder: (): Promise<string | null> =>
      ipcRenderer.invoke(IpcChannels.WORKSPACE_SELECT_FOLDER),
    getStructure: (folderPath: string): Promise<WorkspaceFileInfo[]> =>
      ipcRenderer.invoke(IpcChannels.WORKSPACE_GET_STRUCTURE, folderPath),
    readFile: (folderPath: string, relativePath: string): Promise<string> =>
      ipcRenderer.invoke(IpcChannels.WORKSPACE_READ_FILE, folderPath, relativePath)
  },
  media: {
    saveFromBuffer: (arrayBuffer: ArrayBuffer, extension: string): Promise<string> =>
      ipcRenderer.invoke(IpcChannels.MEDIA_SAVE_FROM_BUFFER, arrayBuffer, extension),
    saveFilePaths: (filePaths: string[]): Promise<Array<{ originalPath: string; filename: string }>> =>
      ipcRenderer.invoke(IpcChannels.MEDIA_SAVE_FILE_PATHS, filePaths),
    scanAndPrune: (): Promise<{
      scannedCount: number
      prunedCount: number
      spaceSavedBytes: number
      prunedFiles: string[]
    }> => ipcRenderer.invoke(IpcChannels.MEDIA_SCAN_AND_PRUNE),
    getStorageInfo: (): Promise<{ fileCount: number; totalSize: number; path: string }> =>
      ipcRenderer.invoke(IpcChannels.MEDIA_GET_STORAGE_INFO),
    linkPreview: (url: string): Promise<PagePreview | null> =>
      ipcRenderer.invoke(IpcChannels.MEDIA_LINK_PREVIEW, url),
    saveNamedBuffer: (arrayBuffer: ArrayBuffer, filename: string): Promise<string> =>
      ipcRenderer.invoke(IpcChannels.MEDIA_SAVE_NAMED_BUFFER, arrayBuffer, filename),
    readBuffer: (filename: string): Promise<ArrayBuffer | null> =>
      ipcRenderer.invoke(IpcChannels.MEDIA_READ_BUFFER, filename)
  },
  sync: {
    getTurnRelay: (): Promise<Required<TurnSettings>> =>
      ipcRenderer.invoke(IpcChannels.SYNC_GET_TURN_RELAY),
    setTurnRelay: (relay: Required<TurnSettings>): Promise<void> =>
      ipcRenderer.invoke(IpcChannels.SYNC_SET_TURN_RELAY, relay),
    publishSignal: (topic: string, title: string, body: string): Promise<{ status: number; error?: string }> =>
      ipcRenderer.invoke(IpcChannels.SYNC_SIGNALING_PUBLISH, { topic, title, body }),
    startHost: (port?: number): Promise<void> =>
      ipcRenderer.invoke(IpcChannels.SYNC_START_HOST, port),
    stopHost: (): Promise<void> =>
      ipcRenderer.invoke(IpcChannels.SYNC_STOP_HOST),
    connectAndSync: (hostIp: string, port: number, pairingCode: string): Promise<{ dbUpdates: number; filesSynced: number }> =>
      ipcRenderer.invoke(IpcChannels.SYNC_CONNECT_AND_SYNC, hostIp, port, pairingCode),
    getStatus: (): Promise<{
      active: boolean
      port: number
      pairingCode: string
      progress: string
      isSyncing: boolean
    }> => ipcRenderer.invoke(IpcChannels.SYNC_GET_STATUS),
    getDiscoveredPeers: (): Promise<Array<{ name: string; ip: string; port: number; lastSeen: number }>> =>
      ipcRenderer.invoke(IpcChannels.SYNC_GET_DISCOVERED_PEERS),
    getDbPayload: (): Promise<SyncPayload> =>
      ipcRenderer.invoke(IpcChannels.SYNC_GET_DB_PAYLOAD),
    applyDbPayload: (payload: SyncPayload): Promise<{ pulledNewerCount: number }> =>
      ipcRenderer.invoke(IpcChannels.SYNC_APPLY_DB_PAYLOAD, payload),
    getFileIndex: (subDir: 'notes' | 'media'): Promise<SyncFileEntry[]> =>
      ipcRenderer.invoke(IpcChannels.SYNC_GET_FILE_INDEX, subDir),
    readFileChunk: (subDir: 'notes' | 'media', relPath: string): Promise<Uint8Array | null> =>
      ipcRenderer.invoke(IpcChannels.SYNC_READ_FILE_CHUNK, subDir, relPath),
    writeFileChunk: (subDir: 'notes' | 'media', relPath: string, buffer: ArrayBuffer, mtime?: number): Promise<void> =>
      ipcRenderer.invoke(IpcChannels.SYNC_WRITE_FILE_CHUNK, subDir, relPath, buffer, mtime),
    deleteFile: (subDir: 'notes' | 'media', relPath: string): Promise<void> =>
      ipcRenderer.invoke(IpcChannels.SYNC_DELETE_FILE, subDir, relPath),
    applyBoardBaseline: (
      context: string,
      items: Item[],
      tags: Tag[],
      itemTags: { item_id: string; tag_id: string }[],
      relations: Relation[]
    ): Promise<void> =>
      ipcRenderer.invoke(IpcChannels.SYNC_APPLY_BOARD_BASELINE, context, items, tags, itemTags, relations),
    applyRemoteMutation: (mutation: RemoteMutation): Promise<void> =>
      ipcRenderer.invoke(IpcChannels.SYNC_APPLY_REMOTE_MUTATION, mutation)
  }
}

contextBridge.exposeInMainWorld('electronAPI', api)

/** derived from the bridge, so the renderer's type can't drift from it */
export type ElectronAPI = typeof api
