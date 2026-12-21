import { createRouter, createWebHistory } from 'vue-router'
import HomeView from './views/HomeView.vue'
import ReleaseView from './views/ReleaseView.vue'
import PlanView from './views/PlanView.vue'
import CommentsView from './views/CommentsView.vue'
import TrafficView from './views/TrafficView.vue'
import MoreView from './views/MoreView.vue'
import AdminView from './views/AdminView.vue'
import TopicsView from './views/TopicsView.vue'
import MachineView from './views/MachineView.vue'
import CronsView from './views/CronsView.vue'
import TemplatesView from './views/TemplatesView.vue'
import KsqrView from './views/KsqrView.vue'

export const router = createRouter({
  history: createWebHistory(),
  scrollBehavior: () => ({ top: 0 }),
  routes: [
    { path: '/', component: HomeView, meta: { title: '数据大盘' } },
    { path: '/traffic', component: TrafficView, meta: { title: '流量分析' } },
    { path: '/release', component: ReleaseView, meta: { title: '发布清单' } },
    { path: '/plan', component: PlanView, meta: { title: '排期' } },
    { path: '/comments', component: CommentsView, meta: { title: '评论互动' } },
    { path: '/more', component: MoreView, meta: { title: '更多' } },
    { path: '/more/admin/:mod', component: AdminView, meta: { title: '运营模块' } },
    { path: '/more/topics', component: TopicsView, meta: { title: '选题池' } },
    { path: '/more/machine', component: MachineView, meta: { title: '稿件状态机' } },
    { path: '/more/crons', component: CronsView, meta: { title: '定时任务' } },
    { path: '/more/templates', component: TemplatesView, meta: { title: '通知模板' } },
    { path: '/more/ksqr', component: KsqrView, meta: { title: '快手扫码登录' } },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})
