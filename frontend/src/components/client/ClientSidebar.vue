<script setup>
import { ref } from "vue";
const shortcuts = ref(false);
const shortcutToggle = ref(null);
function dismissShortcuts() {
    if (shortcuts.value) shortcutToggle.value?.focus();
    shortcuts.value = false;
}
import { useRoute, useRouter } from "vue-router";

defineProps({
    active: {
        type: String,
        default: ""
    }
});

const emit = defineEmits(["select"]);

const route = useRoute();
const router = useRouter();

const items = [
    { key: "home", label: "Área de estudo", icon: "bi-grid-1x2-fill", route: "ClientDashboard" },
    { key: "results", label: "Meus Resultados", icon: "bi-clipboard2-data-fill", route: "ClientResults" },
    { key: "exams", label: "Meus Exames", icon: "bi-journal-check", route: "ClientExams" },
    { key: "solved", label: "Exames Resolvidos", icon: "bi-file-earmark-check", route: "ClientSolvedExams" },
    { key: "frequent", label: "Perguntas frequentes", icon: "bi-patch-question", route: "ClientFrequentQuestions" },
    { key: "assistant", label: "Assistente IA", icon: "bi-stars", route: "ClientAssistant" },
    { key: "performance", label: "Desempenho", icon: "bi-graph-up-arrow", route: "ClientResults", query: { section: "performance" } },
    { key: "reports", label: "Relatórios de Estudo", icon: "bi-file-earmark-bar-graph", route: "ClientResults", query: { section: "history" } },
    { key: "scholarships", label: "Bolsas de Estudo", icon: "bi-award", route: "ClientScholarships" },
    { key: "cv", label: "Criar CV", icon: "bi-file-earmark-person", route: "ClientCv" },
    { key: "materials", label: "Materiais de Apoio", icon: "bi-folder2-open", route: "ClientDashboard", query: { section: "materials" } },
    { key: "settings", label: "Configurações", icon: "bi-gear", route: "ClientProfile" }
];

const handleClick = (item) => {
    if (route.name === "ClientDashboard" && item.route === "ClientDashboard") {
        emit("select", item);
        return;
    }

    router.push({ name: item.route, query: item.query });
};
</script>

<template>
    <aside class="student-sidebar" @keydown.esc="dismissShortcuts">
        <button class="mz-shortcuts" type="button" ref="shortcutToggle" :aria-expanded="shortcuts"
            aria-controls="mz-study-nav" @click="shortcuts = !shortcuts">
            <i class="bi bi-grid" aria-hidden="true"></i>
            {{ shortcuts ? "Fechar atalhos" : "Atalhos de estudo" }}
            <i class="bi" :class="shortcuts ? 'bi-chevron-up' : 'bi-chevron-down'" aria-hidden="true"></i>
        </button>
        <nav class="sidebar-nav" id="mz-study-nav" :class="{ 'mz-open': shortcuts }" aria-label="Navegação da área do estudante">
            <button
                v-for="item in items"
                :key="item.key"
                type="button"
                class="sidebar-item"
                :class="{ active: active === item.key }"
                :aria-current="active === item.key ? 'page' : undefined"
                @click="shortcuts = false; handleClick(item)"
            >
                <i class="bi" :class="item.icon"></i>
                <span>{{ item.label }}</span>
            </button>
        </nav>
    </aside>
</template>

<style scoped>
.student-sidebar {
    position: sticky;
    top: 70px;
    width: 212px;
    flex-shrink: 0;
    height: calc(100vh - 70px);
    overflow-y: auto;
    background: #ffffff;
    border-right: 1px solid #e6edf2;
    padding: 20px 12px;
}

.sidebar-nav {
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.sidebar-item {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    border: 0;
    background: transparent;
    color: #4e677b;
    font-size: 0.82rem;
    font-weight: 650;
    text-align: left;
    padding: 9px 10px;
    border-radius: 9px;
    transition: 0.18s ease;
}

.sidebar-item i {
    font-size: 0.98rem;
    color: #8a9dae;
    flex-shrink: 0;
}

.sidebar-item:hover {
    background: #edf5fa;
    color: #173653;
}

.sidebar-item.active {
    background: #173653;
    color: #ffffff;
    box-shadow: 0 8px 18px rgba(23, 54, 83, 0.18);
}

.sidebar-item.active i {
    color: #ffffff;
}

@media (max-width: 992px) {
    .student-sidebar {
        position: static;
        width: 100%;
        height: auto;
        display: flex;
        gap: 6px;
        padding: 10px 14px;
        border-right: 0;
        border-bottom: 1px solid #e6edf2;
        overflow-x: auto;
    }

    .sidebar-nav {
        flex-direction: row;
        gap: 4px;
    }

    .sidebar-item {
        width: auto;
        padding: 7px 11px;
        font-size: 0.76rem;
        white-space: nowrap;
    }
}
</style>
