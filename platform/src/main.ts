import { createApp } from 'vue'
import { createRouter, createWebHistory } from 'vue-router'
import ElementPlus from 'element-plus'
import 'element-plus/dist/index.css'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import App from './App.vue'
import Dashboard from './views/Dashboard.vue'
import Orders from './views/Orders.vue'
import Plan from './views/Plan.vue'
import Ksqr from './views/Ksqr.vue'
import Machine from './views/Machine.vue'
import Schedule from './views/Schedule.vue'
import Templates from './views/Templates.vue'
import Topics from './views/Topics.vue'
import Admin from './views/Admin.vue'
import Comments from './views/Comments.vue'
import Traffic from './views/Traffic.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', component: Dashboard },
    { path: '/orders', component: Orders },
    { path: '/plan', component: Plan },
    { path: '/ksqr', component: Ksqr },
    { path: '/machine', component: Machine },
    { path: '/schedule', component: Schedule },
    { path: '/templates', component: Templates },
    { path: '/topics', component: Topics },
    { path: '/admin', component: Admin },
    { path: '/comments', component: Comments },
    { path: '/traffic', component: Traffic },
  ],
})

createApp(App).use(router).use(ElementPlus, { locale: zhCn }).mount('#app')
