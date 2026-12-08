/** Single source of truth for which views are shared during live workspace collaboration vs strictly private */

export const SHARED_COLLAB_VIEWS = new Set<string>(['kanban', 'backlog', 'wall'])

export interface PrivateCollabViewInfo {
  label: string
  detail: string
}

export const PRIVATE_COLLAB_VIEWS: Record<string, PrivateCollabViewInfo> = {
  calendar: {
    label: 'Calendar',
    detail: 'Calendar events, iCal subscriptions, working hours & reminders stay private.'
  },
  clipboard: {
    label: 'Clipboard Vault',
    detail: 'Clipboard history & copied snippets stay local-only and are never shared.'
  },
  renewals: {
    label: 'Renewals & Billing',
    detail: 'Subscriptions, costs & renewal reminders stay private.'
  },
  focus: {
    label: 'Focus Sessions',
    detail: 'Focus timers & session history stay private.'
  },
  analytics: {
    label: 'Analytics & Activity Tracker',
    detail: 'Personal analytics & app usage tracking stay local-only.'
  },
  log: {
    label: 'Daily Dev Log',
    detail: 'Daily logs & personal entries stay private.'
  },
  notes: {
    label: 'Notes',
    detail: 'Personal notes & scratchpads stay private.'
  },
  cheatsheets: {
    label: 'Cheatsheets',
    detail: 'Personal cheatsheets & snippets stay private.'
  },
  settings: {
    label: 'Settings & Credentials',
    detail: 'AI keys, prompts, MCP/webhook configs & local paths are never shared.'
  },
  gamedev: {
    label: 'Game Dev',
    detail: 'Local project tooling stays private.'
  },
  workspaces: {
    label: 'Workspaces',
    detail: 'Workspace management stays private.'
  }
}

export function isSharedCollabView(view: string | undefined | null): boolean {
  return Boolean(view && SHARED_COLLAB_VIEWS.has(view))
}

export function getPrivateCollabViewInfo(view: string): PrivateCollabViewInfo {
  return PRIVATE_COLLAB_VIEWS[view] ?? {
    label: view ? view.charAt(0).toUpperCase() + view.slice(1) : 'This view',
    detail: 'This view stays private on your device.'
  }
}

export function formatCollabAudience(roster: Array<{ id: string; name: string }>): string {
  const names = roster.map(m => m.name.trim()).filter(Boolean)
  if (names.length === 0) return 'the people you share with'
  if (names.length === 1) return names[0]
  if (names.length === 2) return `${names[0]} & ${names[1]}`
  return `${names[0]}, ${names[1]} +${names.length - 2} more`
}
