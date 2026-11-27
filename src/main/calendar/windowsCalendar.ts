/** two-way Windows Calendar sync via WinRT AppointmentManager over PowerShell */

import { execFile } from 'child_process'
import { promisify } from 'util'
import { getDb, getSetting, setSetting } from '../db'
import { isAllDay } from '../../shared/dueDate'

const execFileAsync = promisify(execFile)

const WIN_SYNC_MAP_KEY = 'windows_calendar_sync_map'

interface DueSyncRow {
  id: string
  title: string
  body: string
  context: string
  due_at: number
  status: string
  metadata: string
}

function durationFromMeta(metadataRaw: string): number {
  try {
    const meta = JSON.parse(metadataRaw || '{}') as { durationMinutes?: unknown }
    const n = Number(meta.durationMinutes)
    if (Number.isFinite(n) && n >= 15) return Math.min(Math.round(n), 24 * 60)
  } catch {
    // ignore malformed metadata
  }
  return 30
}

interface WinAppointment {
  LocalId?: string
  Subject?: string
  StartTime?: string
  DurationMinutes?: number
  AllDay?: boolean
  Location?: string
  Details?: string
}

function escapeIcs(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;')
}

function formatIcsUtc(ms: number): string {
  const d = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
}

function formatIcsDate(ms: number): string {
  const d = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`
}

export function appointmentsToIcs(items: WinAppointment[]): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Checkpoint//Windows Calendar Sync//EN'
  ]
  for (let i = 0; i < items.length; i++) {
    const a = items[i]
    if (!a.Subject || !a.StartTime) continue
    const startMs = Date.parse(a.StartTime)
    if (!Number.isFinite(startMs)) continue
    const uid = (a.LocalId || `win-${i}-${startMs}`).replace(/[^\w.-]+/g, '-')
    const durMs = Math.max(15, Number(a.DurationMinutes) || 30) * 60_000
    lines.push('BEGIN:VEVENT')
    lines.push(`UID:${uid}@windows-calendar`)
    lines.push(`SUMMARY:${escapeIcs(a.Subject)}`)
    if (a.AllDay) {
      lines.push(`DTSTART;VALUE=DATE:${formatIcsDate(startMs)}`)
      lines.push(`DTEND;VALUE=DATE:${formatIcsDate(startMs + 86_400_000)}`)
    } else {
      lines.push(`DTSTART:${formatIcsUtc(startMs)}`)
      lines.push(`DTEND:${formatIcsUtc(startMs + durMs)}`)
    }
    if (a.Location) lines.push(`LOCATION:${escapeIcs(a.Location)}`)
    if (a.Details) lines.push(`DESCRIPTION:${escapeIcs(a.Details)}`)
    lines.push('END:VEVENT')
  }
  lines.push('END:VCALENDAR')
  return lines.join('\r\n')
}

export async function syncWithWindowsCalendar(
  workspaces: string[] | null,
  upsertLocalSubscription: (id: string, name: string, icsText: string) => { events: number }
): Promise<{ ok: true; value: { imported: number; pushed: number; note?: string } } | { ok: false; reason: string }> {
  if (process.platform !== 'win32') {
    return { ok: false, reason: 'Windows Calendar sync is only available on Windows.' }
  }

  const scope = workspaces === null
    ? ''
    : ` AND context IN (${workspaces.map(() => '?').join(', ') || 'NULL'})`
  const dueRows = getDb()
    .prepare(
      `SELECT id, title, body, context, due_at, status, metadata
       FROM items
       WHERE due_at IS NOT NULL
         AND type IN ('card', 'task')
         AND status NOT IN ('done', 'archived')${scope}
       ORDER BY due_at LIMIT 200`
    )
    .all(...(workspaces ?? [])) as DueSyncRow[]

  const existingMap = getSetting<Record<string, string>>(WIN_SYNC_MAP_KEY, {})
  const activeIds = new Set(dueRows.map(r => r.id))
  const staleLocalIds = Object.entries(existingMap)
    .filter(([itemId, localId]) => Boolean(localId) && !activeIds.has(itemId))
    .map(([, localId]) => localId)

  const pushPayload = dueRows.map(r => ({
    itemId: r.id,
    localId: existingMap[r.id] || '',
    subject: r.title || 'Untitled',
    details: r.body ? r.body.slice(0, 500) : `Checkpoint (${r.context})`,
    dueMs: r.due_at,
    allDay: isAllDay(r.due_at),
    durationMinutes: durationFromMeta(r.metadata)
  }))

  const payloadB64 = Buffer.from(JSON.stringify({ items: pushPayload, remove: staleLocalIds }), 'utf8').toString('base64')
  const psScript = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.ApplicationModel.Appointments.AppointmentManager, Windows.ApplicationModel.Appointments, ContentType=WindowsRuntime]
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
function Await($op, $type) {
  $m = $asTaskGeneric.MakeGenericMethod($type)
  $t = $m.Invoke($null, @($op))
  $t.Wait()
  return $t.Result
}
$readStore = Await ([Windows.ApplicationModel.Appointments.AppointmentManager]::RequestStoreAsync([Windows.ApplicationModel.Appointments.AppointmentStoreAccessType]::AllCalendarsReadOnly)) ([Windows.ApplicationModel.Appointments.AppointmentStore])
$start = [DateTimeOffset]::UtcNow.AddDays(-30)
$appts = Await ($readStore.FindAppointmentsAsync($start, [TimeSpan]::FromDays(180))) ([System.Collections.Generic.IReadOnlyList[Windows.ApplicationModel.Appointments.Appointment]])
$imported = @()
foreach ($a in $appts) {
  $imported += [PSCustomObject]@{
    LocalId = $a.LocalId
    Subject = $a.Subject
    StartTime = $a.StartTime.ToString('o')
    DurationMinutes = [int]$a.Duration.TotalMinutes
    AllDay = [bool]$a.AllDay
    Location = $a.Location
    Details = $a.Details
  }
}
$pushed = 0
$newMap = @{}
$note = ''
try {
  $writeStore = Await ([Windows.ApplicationModel.Appointments.AppointmentManager]::RequestStoreAsync([Windows.ApplicationModel.Appointments.AppointmentStoreAccessType]::AppCalendarsReadWrite)) ([Windows.ApplicationModel.Appointments.AppointmentStore])
  $cals = Await ($writeStore.FindAppointmentCalendarsAsync()) ([System.Collections.Generic.IReadOnlyList[Windows.ApplicationModel.Appointments.AppointmentCalendar]])
  $cal = $cals | Where-Object { $_.DisplayName -eq 'Checkpoint' } | Select-Object -First 1
  if (-not $cal) {
    $cal = Await ($writeStore.CreateAppointmentCalendarAsync('Checkpoint')) ([Windows.ApplicationModel.Appointments.AppointmentCalendar])
  }
  $payloadJson = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${payloadB64}'))
  $payload = $payloadJson | ConvertFrom-Json
  foreach ($oldId in $payload.remove) {
    if ($oldId) {
      try { $null = Await ($cal.DeleteAppointmentAsync([string]$oldId)) ([System.Boolean]) } catch {}
    }
  }
  foreach ($it in $payload.items) {
    $appt = $null
    if ($it.localId) {
      try { $appt = Await ($cal.GetAppointmentAsync($it.localId)) ([Windows.ApplicationModel.Appointments.Appointment]) } catch {}
    }
    if (-not $appt) { $appt = New-Object Windows.ApplicationModel.Appointments.Appointment }
    $appt.Subject = $it.subject
    $appt.Details = $it.details
    $appt.AllDay = [bool]$it.allDay
    $appt.StartTime = [DateTimeOffset]::FromUnixTimeMilliseconds([long]$it.dueMs)
    if (-not $it.allDay) {
      $mins = [Math]::Max(15, [int]$it.durationMinutes)
      $appt.Duration = [TimeSpan]::FromMinutes($mins)
    }
    $null = Await ($cal.SaveAppointmentAsync($appt)) ([System.Boolean])
    $newMap[$it.itemId] = $appt.LocalId
    $pushed++
  }
} catch {
  $note = 'Read Windows events; write-back store unavailable on this Windows configuration.'
}
[PSCustomObject]@{ imported = $imported; pushed = $pushed; map = $newMap; note = $note } | ConvertTo-Json -Depth 5 -Compress
`

  try {
    const encoded = Buffer.from(psScript, 'utf16le').toString('base64')
    const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
      timeout: 20_000,
      windowsHide: true,
      maxBuffer: 4 * 1024 * 1024
    })
    const parsed = JSON.parse(stdout.trim() || '{}') as {
      imported?: WinAppointment[]
      pushed?: number
      map?: Record<string, string>
      note?: string
    }
    const appts = Array.isArray(parsed.imported) ? parsed.imported : []
    const ics = appointmentsToIcs(appts)
    const { events } = upsertLocalSubscription('windows-calendar', 'Windows Calendar', ics)
    if (parsed.map && typeof parsed.map === 'object') {
      const nextMap: Record<string, string> = {}
      for (const id of activeIds) {
        if (parsed.map[id]) nextMap[id] = parsed.map[id]
        else if (existingMap[id]) nextMap[id] = existingMap[id]
      }
      setSetting(WIN_SYNC_MAP_KEY, nextMap)
    }
    return {
      ok: true,
      value: {
        imported: events,
        pushed: Number(parsed.pushed) || 0,
        ...(parsed.note ? { note: parsed.note } : {})
      }
    }
  } catch (err) {
    return {
      ok: false,
      reason: `Windows Calendar store could not be reached: ${err instanceof Error ? err.message : String(err)}`
    }
  }
}
