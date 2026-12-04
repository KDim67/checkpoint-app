import { getDb } from './db'
import type { AnalyticsData } from '../shared/types'
import type Database from 'better-sqlite3'

let stmtFocusStats: Database.Statement
let stmtWeeklyTasks: Database.Statement
let stmtLogHeatmap: Database.Statement
let stmtMostUsedTags: Database.Statement
let stmtColumnTime: Database.Statement
let stmtRecentFocus: Database.Statement
let stmtActivityAllocation: Database.Statement
let initialized = false

// (? IS NULL OR context = ?): null context means all workspaces
function initStatements(): void {
  if (initialized) return
  const db = getDb()

  stmtFocusStats = db.prepare(`
    SELECT
      COUNT(*) as totalSessions,
      COALESCE(SUM(duration_ms), 0) / 60000.0 as totalDurationMins,
      COALESCE(AVG(duration_ms), 0) / 60000.0 as avgSessionMins
    FROM focus_sessions
    WHERE (? IS NULL OR context = ?)
  `)

  stmtWeeklyTasks = db.prepare(`
    SELECT week, count FROM (
      SELECT
        strftime('%Y-W%W', datetime(updated_at / 1000, 'unixepoch', 'localtime')) as week,
        COUNT(*) as count
      FROM items
      WHERE status = 'done' AND type IN ('task', 'card') AND (? IS NULL OR context = ?)
      GROUP BY week
      ORDER BY week DESC
      LIMIT 8
    )
    ORDER BY week ASC
  `)

  stmtLogHeatmap = db.prepare(`
    SELECT
      date(created_at / 1000, 'unixepoch', 'localtime') as date,
      COUNT(*) as count
    FROM items
    WHERE type = 'log' AND created_at >= ? AND (? IS NULL OR context = ?)
    GROUP BY date
    ORDER BY date ASC
  `)

  stmtMostUsedTags = db.prepare(`
    SELECT t.name, t.color, COUNT(*) as count
    FROM item_tags it
    INNER JOIN tags t ON it.tag_id = t.id
    INNER JOIN items i ON it.item_id = i.id
    WHERE (? IS NULL OR i.context = ?)
    GROUP BY t.id
    ORDER BY count DESC
    LIMIT 6
  `)

  // Legacy 'open' and newer 'backlog' statuses represent the same Backlog column
  stmtColumnTime = db.prepare(`
    SELECT
      CASE WHEN LOWER(status) IN ('open', 'backlog') THEN 'backlog' ELSE status END as column,
      AVG(MAX(0, updated_at - created_at)) as avgMs,
      COUNT(*) as count
    FROM items
    WHERE type IN ('task', 'card') AND status != 'archived' AND (? IS NULL OR context = ?)
    GROUP BY CASE WHEN LOWER(status) IN ('open', 'backlog') THEN 'backlog' ELSE status END
    ORDER BY avgMs DESC
  `)

  stmtRecentFocus = db.prepare(`
    SELECT completed_at, duration_ms, notes, context
    FROM focus_sessions
    WHERE (? IS NULL OR context = ?)
    ORDER BY completed_at DESC
    LIMIT 10
  `)

  // cross-workspace on purpose, compares where time goes overall
  stmtActivityAllocation = db.prepare(`
    SELECT context, SUM(duration_ms) / 60000.0 as durationMins
    FROM activity_tracking_logs
    WHERE captured_at >= ?
    GROUP BY context
    ORDER BY durationMins DESC
  `)

  initialized = true
}

export function getAnalyticsData(context: string | null = null): AnalyticsData {
  initStatements()
  const ctx = context && context !== 'all' ? context : null

  const focusStatsRow = stmtFocusStats.get(ctx, ctx) as { totalSessions: number; totalDurationMins: number; avgSessionMins: number }
  const weeklyRows = stmtWeeklyTasks.all(ctx, ctx) as Array<{ week: string; count: number }>

  const oneYearAgo = Date.now() - 365 * 24 * 60 * 60 * 1000
  const heatmapRows = stmtLogHeatmap.all(oneYearAgo, ctx, ctx) as Array<{ date: string; count: number }>
  const tagRows = stmtMostUsedTags.all(ctx, ctx) as Array<{ name: string; color: string; count: number }>
  const columnRows = stmtColumnTime.all(ctx, ctx) as Array<{ column: string; avgMs: number; count: number }>
  const focusLogRows = stmtRecentFocus.all(ctx, ctx) as Array<{ completed_at: number; duration_ms: number; notes: string; context: string }>

  const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000
  const activityRows = stmtActivityAllocation.all(sevenDaysAgo) as Array<{ context: string; durationMins: number }>

  return {
    focusStats: {
      totalSessions: focusStatsRow?.totalSessions || 0,
      totalDurationMins: Math.round(focusStatsRow?.totalDurationMins || 0),
      avgSessionMins: Math.round(focusStatsRow?.avgSessionMins || 0)
    },
    tasksCompletedWeekly: weeklyRows,
    logHeatmap: heatmapRows,
    mostUsedTags: tagRows,
    columnTime: columnRows,
    recentFocusSessions: focusLogRows.map(row => ({
      completedAt: row.completed_at,
      durationMinutes: Math.round(row.duration_ms / 60000),
      notes: row.notes,
      context: row.context
    })),
    activityAllocation: activityRows.map(row => ({
      context: row.context,
      durationMins: Math.round(row.durationMins)
    }))
  }
}
