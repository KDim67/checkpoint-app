/** every IPC channel, never magic strings */
export const enum IpcChannels {
  // database
  DB_GET_ITEMS           = 'db:getItems',
  DB_CREATE_ITEM         = 'db:createItem',
  DB_UPDATE_ITEM         = 'db:updateItem',
  DB_DELETE_ITEM         = 'db:deleteItem',
  DB_GET_TAGS            = 'db:getTags',
  DB_CREATE_TAG          = 'db:createTag',
  DB_UPDATE_TAG          = 'db:updateTag',
  DB_DELETE_TAG          = 'db:deleteTag',
  DB_GET_SETTING         = 'db:getSetting',
  DB_SET_SETTING         = 'db:setSetting',
  DB_DELETE_SETTING      = 'db:deleteSetting',
  DB_GET_RELATIONS       = 'db:getRelations',
  DB_CREATE_RELATION     = 'db:createRelation',
  DB_DELETE_RELATION     = 'db:deleteRelation',
  DB_SEARCH_ITEMS        = 'db:searchItems',
  DB_GET_CONTEXTS        = 'db:getContexts',
  DB_BULK_UPDATE_ITEMS   = 'db:bulkUpdateItems',
  DB_BULK_DELETE_ITEMS   = 'db:bulkDeleteItems',
  DB_REBALANCE_POSITIONS = 'db:rebalancePositions',
  DB_QUERY_TASKS         = 'db:queryTasks',
  DB_CREATE_FOCUS_SESSION = 'db:createFocusSession',
  DB_GET_FOCUS_SESSIONS   = 'db:getFocusSessions',
  DB_EXPORT_CONTEXT       = 'db:exportContext',
  DB_IMPORT_CONTEXT       = 'db:importContext',
  DB_IMPORT_CONTEXT_DATA  = 'db:importContextData',
  DB_RENAME_CONTEXT       = 'db:renameContext',
  DB_WORKSPACE_ACTIVITY   = 'db:workspaceActivity',

  // markdown notes
  NOTES_LIST             = 'notes:list',
  NOTES_READ             = 'notes:read',
  NOTES_WRITE            = 'notes:write',
  NOTES_DELETE           = 'notes:delete',
  NOTES_SEARCH           = 'notes:search',
  NOTES_IMPORT_VAULT     = 'notes:importVault',

  // git
  GIT_CHECK              = 'git:check',
  GIT_STATUS             = 'git:status',
  GIT_LOG                = 'git:log',

  // clipboard history
  CLIPBOARD_GET_HISTORY  = 'clipboard:getHistory',
  CLIPBOARD_TOGGLE_PIN   = 'clipboard:togglePin',
  CLIPBOARD_UPDATE_LABEL = 'clipboard:updateLabel',
  CLIPBOARD_DELETE_ITEM  = 'clipboard:deleteItem',
  CLIPBOARD_CLEAR_HISTORY = 'clipboard:clearHistory',
  CLIPBOARD_CREATE_SNIPPET = 'clipboard:createSnippet',
  CLIPBOARD_RESTORE_ITEM = 'clipboard:restoreItem',
  CLIPBOARD_PASTE        = 'clipboard:paste',
  CLIPBOARD_HISTORY_CHANGED = 'clipboard:historyChanged',
  APP_NAVIGATE_TO_VIEW   = 'app:navigateToView',
  ANALYTICS_GET_DATA     = 'analytics:getData',

  // AI streaming
  AI_STREAM_START        = 'ai:streamStart',
  AI_STREAM_ABORT        = 'ai:streamAbort',
  AI_TEST_CONNECTION     = 'ai:testConnection',
  AI_PROVIDERS_LOAD      = 'ai:providersLoad',
  AI_PROVIDERS_SAVE      = 'ai:providersSave',
  AI_PROVIDERS_ACTIVATE  = 'ai:providersActivate',
  /** a key goes in, never comes back out */
  AI_PROVIDERS_SET_KEY   = 'ai:providersSetKey',
  AI_GENERATE_STRUCTURED = 'ai:generateStructured',
  AI_GENERATE_ABORT      = 'ai:generateAbort',
  AI_GET_CAPABILITIES    = 'ai:getCapabilities',
  AI_CHUNK               = 'ai:chunk',
  AI_DONE                = 'ai:done',
  AI_ERROR               = 'ai:error',

  // widget
  WIDGET_TOGGLE          = 'widget:toggle',
  WIDGET_SET_POSITION    = 'widget:setPosition',
  WIDGET_SET_OPACITY     = 'widget:setOpacity',

  // theme hot-reload
  THEME_UPDATE           = 'theme:update',

  // hardware profiling (Cookbook)
  HARDWARE_GET_SPECS     = 'hardware:getSpecs',

  // ollama (Cookbook)
  OLLAMA_CHECK_INSTALLED = 'ollama:checkInstalled',
  OLLAMA_LIST_LOCAL      = 'ollama:listLocal',
  OLLAMA_PULL            = 'ollama:pull',
  OLLAMA_PULL_PROGRESS   = 'ollama:pullProgress',
  OLLAMA_PULL_DONE       = 'ollama:pullDone',
  OLLAMA_PULL_ERROR      = 'ollama:pullError',
  OLLAMA_STOP            = 'ollama:stop',
  OLLAMA_DELETE          = 'ollama:delete',

  // HUD
  HUD_TOGGLE             = 'hud:toggle',
  HUD_RESIZE             = 'hud:resize',
  /** puts the HUD away; the hotkey stays, unlike HUD_TOGGLE with false */
  HUD_HIDE               = 'hud:hide',
  /** main to renderer: clear the HUD */
  HUD_RESET              = 'hud:reset',

  // webhook
  WEBHOOK_TOGGLE         = 'webhook:toggle',
  WEBHOOK_GET_TOKEN      = 'webhook:getToken',

  // MCP server
  MCP_TOGGLE             = 'mcp:toggle',
  MCP_GET_STATUS         = 'mcp:getStatus',
  MCP_SET_READ_ONLY      = 'mcp:setReadOnly',
  MCP_REGENERATE_TOKEN   = 'mcp:regenerateToken',
  /** main to renderer: data changed outside the UI */
  MCP_DATA_CHANGED       = 'mcp:dataChanged',
  MCP_ACTIVITY_LIST      = 'mcp:activityList',
  // tray and startup
  STARTUP_GET            = 'startup:get',
  STARTUP_SET            = 'startup:set',
  TRAY_SUMMARY           = 'tray:summary',
  TRAY_ACTION            = 'tray:action',
  TRAY_RESIZE            = 'tray:resize',
  /** main to renderer: re-read startup settings */
  STARTUP_CHANGED        = 'startup:changed',

  // subtasks
  SUBTASK_LIST           = 'subtask:list',
  SUBTASK_ADD            = 'subtask:add',
  SUBTASK_UPDATE         = 'subtask:update',
  SUBTASK_DELETE         = 'subtask:delete',
  SUBTASK_CONVERT        = 'subtask:convert',

  // export
  EXPORT_ITEMS           = 'export:items',

  // notifications
  NOTIFY_SEND            = 'notify:send',
  NOTIFY_GET_POLICY      = 'notify:getPolicy',
  NOTIFY_SET_POLICY      = 'notify:setPolicy',

  // recurring work
  RECURRENCE_LIST        = 'recurrence:list',
  RECURRENCE_CREATE      = 'recurrence:create',
  RECURRENCE_DELETE      = 'recurrence:delete',
  RECURRENCE_SET_ACTIVE  = 'recurrence:setActive',

  // renewals
  RENEWALS_LIST              = 'renewals:list',
  RENEWALS_CREATE            = 'renewals:create',
  RENEWALS_UPDATE            = 'renewals:update',
  RENEWALS_RENEWED           = 'renewals:renewed',
  RENEWALS_RESTORE           = 'renewals:restore',
  RENEWALS_DELETE            = 'renewals:delete',
  RENEWALS_SNOOZE            = 'renewals:snooze',
  RENEWALS_CHECK_NOW         = 'renewals:checkNow',
  RENEWALS_KINDS_GET         = 'renewals:kindsGet',
  RENEWALS_KINDS_SET         = 'renewals:kindsSet',
  RENEWALS_KINDS_RENAME      = 'renewals:kindsRenameField',
  RENEWALS_FIELD_USES        = 'renewals:fieldUses',
  MCP_ACTIVITY_UNDO      = 'mcp:activityUndo',

  // backup
  BACKUP_RUN             = 'backup:run',
  BACKUP_STATUS          = 'backup:status',

  // activity tracker
  TRACKER_TOGGLE         = 'tracker:toggle',
  TRACKER_GET_STATE      = 'tracker:getState',
  TRACKER_GET_STATS      = 'tracker:getStats',

  // app
  APP_GET_VERSION        = 'app:getVersion',
  APP_OPEN_EXTERNAL      = 'app:openExternal',
  APP_OPEN_PATH          = 'app:openPath',
  APP_GET_DATA_PATH      = 'app:getDataPath',
  APP_MINIMIZE           = 'app:minimize',
  APP_MAXIMIZE           = 'app:maximize',
  APP_CLOSE              = 'app:close',
  APP_TITLE_BAR_COLORS   = 'app:titleBarColors',
  APP_SAVE_FILE          = 'app:saveFile',
  APP_SAVE_BINARY_FILE    = 'app:saveBinaryFile',
  APP_SHOW_ITEM_IN_FOLDER = 'app:showItemInFolder',
  APP_CHECK_FOR_UPDATES   = 'app:checkForUpdates',
  APP_UPDATE_PROGRESS     = 'app:updateProgress',
  APP_UPDATE_STATE        = 'app:updateState',
  APP_INSTALL_UPDATE      = 'app:installUpdate',
  APP_SHOW_UPDATE_LOG     = 'app:showUpdateLog',
  APP_RELEASE_NOTES       = 'app:releaseNotes',
  APP_SHOW_APP_LOG        = 'app:showAppLog',
  APP_PROBLEM_REPORT      = 'app:problemReport',
  APP_CRASH_NOTICE        = 'app:crashNotice',
  APP_LOG_ERROR           = 'app:logError',

  // calendar
  CALENDAR_ENTRIES             = 'calendar:entries',
  CALENDAR_MOVE                = 'calendar:move',
  CALENDAR_QUICK_ADD           = 'calendar:quickAdd',
  CALENDAR_SUBSCRIPTIONS       = 'calendar:subscriptions',
  CALENDAR_SUBSCRIBE           = 'calendar:subscribe',
  CALENDAR_UPDATE_SUBSCRIPTION = 'calendar:updateSubscription',
  CALENDAR_UNSUBSCRIBE         = 'calendar:unsubscribe',
  CALENDAR_REFRESH             = 'calendar:refresh',
  CALENDAR_IMPORT_ICS          = 'calendar:importIcs',
  CALENDAR_EXPORT_ICS          = 'calendar:exportIcs',
  CALENDAR_SYNC_WINDOWS        = 'calendar:syncWindows',
  /** main to renderer: a subscribed calendar changed */
  CALENDAR_CHANGED             = 'calendar:changed',

  // connections to outside services; a key goes in, never comes back out
  CONNECTIONS_LIST             = 'connections:list',
  CONNECTIONS_CONNECT          = 'connections:connect',
  CONNECTIONS_DISCONNECT       = 'connections:disconnect',
  CONNECTIONS_SYNC_NOW         = 'connections:syncNow',
  CONNECTIONS_SET_REPO         = 'connections:setRepo',
  CONNECTIONS_SET_PROJECT      = 'connections:setProject',
  CONNECTIONS_SET_TEAM         = 'connections:setTeam',
  CONNECTIONS_SET_JIRA_PROJECT = 'connections:setJiraProject',
  CONNECTIONS_SET_NOTION_DATABASE = 'connections:setNotionDatabase',
  CONNECTIONS_PICK_FOLDER      = 'connections:pickFolder',
  CONNECTIONS_CLEAR_FOLDER     = 'connections:clearFolder',
  /** main to renderer: a check finished or a connection changed */
  CONNECTIONS_CHANGED          = 'connections:changed',

  // customizer and extensions
  CUSTOMIZER_GET_PLUGINS        = 'customizer:getPlugins',
  /** grants exactly what the dialog showed, then starts it */
  CUSTOMIZER_APPROVE_PLUGIN      = 'customizer:approvePlugin',
  CUSTOMIZER_DISABLE_PLUGIN      = 'customizer:disablePlugin',
  /** the last lines a plugin logged since the app started */
  CUSTOMIZER_GET_PLUGIN_LOG      = 'customizer:getPluginLog',
  /** a secret comes back as set or not, never as its value */
  CUSTOMIZER_GET_PLUGIN_SETTINGS = 'customizer:getPluginSettings',
  CUSTOMIZER_SAVE_PLUGIN_SETTINGS = 'customizer:savePluginSettings',
  CUSTOMIZER_OPEN_PLUGINS_FOLDER = 'customizer:openPluginsFolder',
  /** writes a shipped example into the plugins folder */
  CUSTOMIZER_INSTALL_EXAMPLE     = 'customizer:installExample',
  CUSTOMIZER_UPDATE_THEME        = 'customizer:updateTheme',
  /** pull the CSS now instead of waiting for a push */
  CUSTOMIZER_GET_CSS             = 'customizer:getCss',
  CUSTOMIZER_REGISTER_SHORTCUTS  = 'customizer:registerShortcuts',
  CUSTOMIZER_TOGGLE_ENGINE       = 'customizer:toggleEngine',
  CUSTOMIZER_GET_ENGINE_STATE    = 'customizer:getEngineState',
  CUSTOMIZER_GET_THEME           = 'customizer:getTheme',
  CUSTOMIZER_GET_SHORTCUTS       = 'customizer:getShortcuts',

  // cheatsheets
  CHEATSHEETS_LIST              = 'cheatsheets:list',
  CHEATSHEETS_ADD               = 'cheatsheets:add',
  CHEATSHEETS_REMOVE            = 'cheatsheets:remove',
  CHEATSHEETS_RENAME            = 'cheatsheets:rename',
  CHEATSHEETS_SELECT            = 'cheatsheets:select',
  CHEATSHEETS_GET_TEXT          = 'cheatsheets:getText',
  CHEATSHEETS_GET_RELEVANT      = 'cheatsheets:getRelevant',
  CHEATSHEETS_SEARCH            = 'cheatsheets:search',

  // game dev
  GAMEDEV_BATCH_RENAME          = 'gamedev:batchRename',
  GAMEDEV_SELECT_TEXTURE        = 'gamedev:selectTexture',
  GAMEDEV_LOAD_TEXTURE          = 'gamedev:loadTexture',
  GAMEDEV_SAVE_MAPS             = 'gamedev:saveMaps',
  GAMEDEV_SAVE_SEAMLESS         = 'gamedev:saveSeamless',
  GAMEDEV_SELECT_SPRITE_FOLDER  = 'gamedev:selectSpriteFolder',
  GAMEDEV_SAVE_SPRITE_ATLAS     = 'gamedev:saveSpriteAtlas',
  GAMEDEV_SAVE_SLICES           = 'gamedev:saveSlices',
  GAMEDEV_SAVE_LUT              = 'gamedev:saveLut',
  GAMEDEV_SAVE_UPSCALED         = 'gamedev:saveUpscaled',

  // AI memory and workspace indexing
  AI_GET_MEMORIES               = 'ai:getMemories',
  AI_SAVE_MEMORY                = 'ai:saveMemory',
  AI_DELETE_MEMORY              = 'ai:deleteMemory',
  AI_SEARCH_MEMORIES            = 'ai:searchMemories',
  AI_TOGGLE_PIN_MEMORY          = 'ai:togglePinMemory',
  AI_UPDATE_MEMORY_CONTENT      = 'ai:updateMemoryContent',
  AI_AUDIT_MEMORIES             = 'ai:auditMemories',
  AI_CONSOLIDATE_MEMORY         = 'ai:consolidateMemory',
  WORKSPACE_SELECT_FOLDER       = 'workspace:selectFolder',
  WORKSPACE_GET_STRUCTURE        = 'workspace:getStructure',
  WORKSPACE_READ_FILE           = 'workspace:readFile',

  // local media
  MEDIA_SAVE_FROM_BUFFER        = 'media:saveFromBuffer',
  MEDIA_SAVE_FILE_PATHS         = 'media:saveFilePaths',
  MEDIA_SCAN_AND_PRUNE          = 'media:scanAndPrune',
  MEDIA_GET_STORAGE_INFO        = 'media:getStorageInfo',
  MEDIA_LINK_PREVIEW            = 'media:linkPreview',
  MEDIA_READ_BUFFER             = 'media:readBuffer',
  MEDIA_SAVE_NAMED_BUFFER       = 'media:saveNamedBuffer',

  // P2P sync
  SYNC_START_HOST               = 'sync:startHost',
  SYNC_STOP_HOST                = 'sync:stopHost',
  SYNC_CONNECT_AND_SYNC         = 'sync:connectAndSync',
  SYNC_GET_STATUS               = 'sync:getStatus',
  SYNC_GET_DISCOVERED_PEERS     = 'sync:getDiscoveredPeers',
  SYNC_GET_DB_PAYLOAD           = 'sync:getDbPayload',
  SYNC_APPLY_DB_PAYLOAD         = 'sync:applyDbPayload',
  SYNC_GET_FILE_INDEX           = 'sync:getFileIndex',
  SYNC_READ_FILE_CHUNK          = 'sync:readFileChunk',
  SYNC_WRITE_FILE_CHUNK         = 'sync:writeFileChunk',
  SYNC_DELETE_FILE              = 'sync:deleteFile',
  SYNC_APPLY_BOARD_BASELINE     = 'sync:applyBoardBaseline',
  SYNC_APPLY_REMOTE_MUTATION    = 'sync:applyRemoteMutation',
  SYNC_GET_TURN_RELAY           = 'sync:getTurnRelay',
  SYNC_SET_TURN_RELAY           = 'sync:setTurnRelay',
  SYNC_SIGNALING_PUBLISH        = 'sync:signalingPublish'
}
