// Web 版只读接口的响应形状（只声明移动端实际读取的字段，其余字段忽略）。
export interface Source {
  path: string
  read_at?: string | null
  mtime?: string | null
  via?: string
  gate_ok?: boolean | null
  gate_err?: string | null
  upstream?: boolean
}

export interface KpiDetail {
  label: string
  value: string
}

export interface DashboardCard {
  id: string
  label: string
  icon?: string
  value: string
  unit?: string
  sub?: string
  warn?: string | null
  tone?: string | null
  pending?: boolean | null
  stale?: string | null
  stale_min?: number | null
  reading_at?: string | null
  detail?: KpiDetail[]
  sources?: Source[]
}

export interface ReleaseSummary {
  total: number
  published: number
  pending: number
  back_to_draft: number
  missing: number
  suspect?: number
  overdue: number
  failed: number
  cancelled: number
  rescheduled: number
  superseded?: number
  extras?: number
  line: string
  state_sum?: { ok?: boolean; sum?: number; total?: number; note?: string }
  reconcile?: { ok?: boolean; msg?: string }
  by_platform?: Record<string, number>
  [key: string]: unknown
}

export interface ReleasePlatform {
  key: string
  total: number
  published: number
  pending: number
  overdue: number
  cancelled: number
  back_to_draft: number
  missing: number
  failed?: number
  rescheduled?: number
  superseded?: number
  balanced?: boolean
  balance_text?: string
}

export interface ReleaseEvent {
  type?: string
  at?: string | null
  detail?: string
  source?: string
  key?: string
}

export interface ReleaseLinks {
  public?: string
  draft?: string
  handoff?: string
  handoff_plain?: string
}

export interface G29Info {
  verdict?: string
  note?: string
  checked_at?: string
}

export interface Freshness {
  read_at?: string | null
  age_sec?: number | null
  label?: string
  state?: string
}

export interface Advisory {
  advice: string
  advisory?: boolean
}

export interface ReleaseRow {
  slot: string
  platform: string
  account?: string
  genre?: string
  is_activity?: boolean
  title?: string
  state: string
  state_label: string
  tone?: string
  tier?: string
  why?: string
  overdue_min?: number | null
  who?: string
  owner?: string
  publish_mode?: string
  manual?: boolean
  window?: string
  note?: string
  published_at?: string | null
  gid?: string
  box_id?: string | null
  box_built_at?: string | null
  file?: string | null
  links?: ReleaseLinks
  diff?: string | null
  extra?: boolean
  superseded?: boolean
  events?: ReleaseEvent[]
  g29?: G29Info | null
  sources?: Source[]
  action?: string
  overdue_unpublished?: boolean
  rescuable?: boolean | 'unknown' | null
  box_link?: string | null
  box_link_type?: string | null
  box_link_text?: string
  window_left?: string
  advisory?: Advisory | null
  read_at?: string | null
  freshness?: Freshness
}

export interface ReleaseBlocker {
  slot?: string
  row_slot?: string
  platform?: string
  label?: string
  message?: string
}

export interface ReleasePayload {
  date: string
  now: string
  red?: boolean
  blockers?: ReleaseBlocker[]
  platforms?: ReleasePlatform[]
  rows: ReleaseRow[]
  summary: ReleaseSummary
  sources?: Source[]
}

export interface DashboardPayload {
  date: string
  generated_at: string
  cards: DashboardCard[]
  dates: string[]
  stats?: { at?: string; file_reads?: number }
  release?: ReleasePayload | null
  summary?: ReleaseSummary
}

export interface TodayAction {
  sym?: string
  kind?: string
  gray?: boolean
  red?: boolean
  slot?: string
  platform?: string
  account?: string
  short_account?: string
  platform_sym?: string
  action?: string
  status_text?: string
  rescuable?: boolean | 'unknown' | null
  box_link?: string | null
  box_link_type?: string | null
  box_link_text?: string
  window_left?: string
  advisory?: Advisory | null
  link?: string | null
  link_type?: string
  link_text?: string
  box_built_at?: string | null
  box_id?: string | null
  published_at?: string | null
  wait_min?: number | null
  wait_text?: string
  why?: string
  reason?: string
  missing_what?: string
  sources?: string[]
}

export interface TodayActionsPayload {
  date: string
  now: string
  title: string
  summary_line: string
  rows: TodayAction[]
  counts: Record<string, number>
  foot?: string
  sources?: Source[]
  gate_reconcile?: { ok?: boolean; msg?: string }
}

export interface CommentThreadItem {
  author_masked?: string
  at?: string
  text?: string
  replied_by_us?: boolean
  replied?: boolean
  reply_is_alt?: boolean
  followup?: boolean
}

export interface CommentWork {
  title?: string
  gid?: string
  slot?: string
  published_at?: string | null
  order?: string
}

export interface CommentRow {
  platform: string
  account?: string
  gid?: string
  work: CommentWork
  sources?: Source[]
  status?: string
  sym?: string
  basis_type?: string
  basis?: string
  comments_total?: number | null
  comments_new?: number | null
  thread?: CommentThreadItem[]
  replied?: number | null
  reply_rate?: number | null
  followup?: number | null
  zero_reply_days?: number | null
  zero_reply_note?: string
  why?: string
  read_at?: string | null
  scrape_source?: string
}

export interface CommentsSummary {
  works: number
  with_comments: number
  comments_new: number | null
  threads: number | null
  replied: number | null
  reply_rate: number | null
  followup: number | null
  unreadable: number
}

export interface CommentsPayload {
  ok: boolean
  date: string
  at?: string | null
  summary: CommentsSummary
  rows: CommentRow[]
  alt_accounts?: { configured?: boolean; note?: string }
  warnings?: string[]
  why?: string
}

export interface ScheduleRow {
  time: string
  win_end?: string
  untimed?: boolean
  platform?: string
  account?: string
  genre?: string
  who?: string
  window?: string
  note?: string
  raw?: string
}

export interface SchedulePayload {
  date?: string
  ok?: boolean
  error?: string | null
  rows?: ScheduleRow[]
  source?: Source | { path: string; read_at?: string }
}

export interface CronRow {
  id?: string
  label: string
  cron?: string
  present?: boolean
  log?: string
  last_at?: string | null
  today_result?: string
  result_tone?: string
  source?: Source
}

export interface CronsPayload {
  date: string
  read_at?: string
  source?: { path: string; read_at?: string }
  crons: CronRow[]
}

export interface MachineState {
  id: string
  label: string
  tone?: string
  tier?: string
  enter?: string
  exit?: string
  owner?: string
  facts?: string
  evidence?: string
}

export interface MachineRow {
  slot: string
  platform: string
  account?: string
  title?: string
  state: string
  state_label: string
  tone?: string
  why?: string
  events?: ReleaseEvent[]
  file?: string | null
}

export interface MachinePayload {
  date: string
  states: MachineState[]
  counts: Record<string, number>
  rows: MachineRow[]
  sources?: Record<string, Source>
}

export interface TemplateItem {
  title: string
  cron_at?: string
  to?: string
  body: string
}

export interface TemplatesPayload {
  ok?: boolean
  updated_at?: string | null
  updated_by?: string | null
  placeholders?: string[]
  templates: Record<string, TemplateItem>
  error?: string
}

export interface AdminKpi {
  label: string
  value: string
  tone?: string
}

export interface AdminPayload {
  title: string
  subtitle?: string
  kpis?: AdminKpi[]
  cols?: string[]
  rows?: Array<Array<string | number | null>>
  row_tiers?: Array<string | null> | null
  note?: string
  error?: string
}

export interface HealthPayload {
  ok?: boolean
  at?: string
  root?: string
  reads?: number
}

export interface TopicGroup {
  name: string
  count?: number
  items: Array<Record<string, unknown>>
}

export interface TopicPool {
  platform: string
  label?: string
  ok?: boolean
  count?: number
  where?: string
  error?: string
  stale?: { expired?: boolean; hours?: number }
  fetched_at?: string
  source?: { path?: string }
  groups?: TopicGroup[]
}

export interface TopicNode {
  platform?: string
  title?: string
  name?: string
  topic?: string
  word?: string
  rank?: number | string
  account?: string
  account_type?: string
  reads?: number | null
  likes?: number | null
  comments?: number | null
  score?: number | null
  published_at?: string | null
  url?: string
  source?: string
  [key: string]: unknown
}

export interface TopicsPayload {
  ok?: boolean
  date?: string
  missing?: boolean
  count?: number
  nodes?: TopicNode[]
  pools?: TopicPool[]
  items?: TopicNode[]
  error?: string
  read_at?: string
  source?: { path?: string; read_at?: string }
}

export interface DatesPayload {
  dates: string[]
  today: string
}
