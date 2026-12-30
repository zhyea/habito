import { createApp } from 'vue'
import App from './App.vue'
import { startTodayClock } from './composables/useToday'
import './styles/base.css'

startTodayClock()
createApp(App).mount('#app')
