import { createApp } from "vue";
import { createPinia } from "pinia";
import App from "./App.vue";
import router from "./router";

import "bootstrap/dist/css/bootstrap.min.css";
import "bootstrap/dist/js/bootstrap.bundle.min.js";
import "bootstrap-icons/font/bootstrap-icons.css";
import "./styles/client-theme.css";
import "./styles/responsive.css";

const app = createApp(App)
    .use(createPinia())
    .use(router);

app.mount("#app");
