import { createRouter, createWebHistory } from 'vue-router'
import Overview from './pages/Overview.vue'
import AnswerSheet from './pages/AnswerSheet.vue'
import Records from './pages/Records.vue'
import Workbench from './pages/Workbench.vue'
import Handoff from './pages/Handoff.vue'

export default createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', component: Overview },
    { path: '/answer', component: AnswerSheet },
    { path: '/records', component: Records },
    { path: '/workbench', component: Workbench },
    { path: '/handoff', component: Handoff },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})
