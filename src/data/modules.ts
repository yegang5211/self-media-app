export interface AdminModuleDef {
  id: string
  label: string
  icon: string
  desc: string
  tone: string
}

export const ADMIN_MODULES: AdminModuleDef[] = [
  { id: 'drafts', label: '备稿管理', icon: 'file-text', desc: '放行单与稿件状态', tone: 'blue' },
  { id: 'rhythm', label: '发布节奏', icon: 'activity', desc: '档位实际发布进度', tone: 'violet' },
  { id: 'platforms', label: '平台管理', icon: 'layers', desc: '平台与账号归属', tone: 'teal' },
  { id: 'accounts', label: '账号管理', icon: 'users', desc: '登录方式、手机号与登录态', tone: 'amber' },
  { id: 'account-lane', label: '心法＋宪法 解读', icon: 'sparkles', desc: '账号赛道与分层解读', tone: 'violet' },
  { id: 'account-quota', label: '每平台账号发文配额', icon: 'calendar', desc: '配额、排期与今日已排', tone: 'cyan' },
  { id: 'patrol', label: '巡检', icon: 'shield-check', desc: '门控运行结果', tone: 'green' },
  { id: 'checkup', label: '账号体检', icon: 'heart-pulse', desc: '权益与粉丝读数', tone: 'rose' },
  { id: 'keepalive', label: '保活', icon: 'radio', desc: '在线状态与掉线台账', tone: 'cyan' },
  { id: 'money', label: '指令·钱', icon: 'wallet', desc: '目标、可提现与缺口', tone: 'gold' },
  { id: 'data', label: '数据分析', icon: 'bar-chart', desc: '当日读数明细', tone: 'indigo' },
]

export function moduleById(id: string): AdminModuleDef {
  return ADMIN_MODULES.find((m) => m.id === id) || ADMIN_MODULES[0]
}
