<script setup>
import { computed, onBeforeUnmount, onMounted, nextTick, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useClientAuthStore } from "../../stores/clientAuthStore.js";
import logoAdmissao from "../../assets/logo-admissao.jpeg";

const router = useRouter();
const route = useRoute();
const authStore = useClientAuthStore();
const profileMenuOpen = ref(false);
const screenMenu = ref(false);
const screenToggle = ref(null);
const dismissScreenMenu = () => {
    if (screenMenu.value) screenToggle.value?.focus();
    screenMenu.value = false;
    profileMenuOpen.value = false;
};
const activeSection = ref("");
const clientName = computed(() => authStore.client?.name || "Aluno");
const active = (routeName) => route.name === routeName;

const scrollToSection = async (sectionId) => {
    activeSection.value = sectionId;
    if (route.name !== "ClientDashboard") {
        await router.push({ name: "ClientDashboard" });
    }
    await nextTick();
    requestAnimationFrame(() => {
        document.getElementById(sectionId)?.scrollIntoView({
            behavior: "smooth",
            block: "start"
        });
    });
};

const scrollToTop = async () => {
    activeSection.value = "";
    if (route.name !== "ClientDashboard") {
        await router.push({ name: "ClientDashboard" });
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
};

const openSubjects = async () => {
    activeSection.value = "subjects";
    if (route.name !== "ClientExams") {
        await router.push({ name: "ClientExams", query: { focus: "subject" } });
    }
    await nextTick();
    requestAnimationFrame(() => {
        document.getElementById("client-exams-subject-filter")?.scrollIntoView({
            behavior: "smooth",
            block: "center"
        });
    });
};

const toggleProfileMenu = () => {
    screenMenu.value = false;
    profileMenuOpen.value = !profileMenuOpen.value;
};

const closeProfileMenu = () => {
    profileMenuOpen.value = false;
};

const handleClickOutside = (event) => {
    if (!event.target.closest(".mz-menu-toggle, .client-header-mobile-nav")) screenMenu.value = false;
    if (!event.target.closest(".client-header-profile")) closeProfileMenu();
};

const logout = async () => {
    if (!window.confirm("Deseja realmente terminar a sessão?")) return;
    authStore.logout();
    closeProfileMenu();
    await router.replace({ name: "ClientLogin" });
};

onMounted(async () => {
    document.addEventListener("click", handleClickOutside);
    // Em páginas que não carregam o perfil (ex.: exames) o nome do
    // estudante ficaria vazio; garantimos aqui os dados da sessão.
    if (!authStore.client && authStore.token) {
        try {
            await authStore.getMe();
        } catch (error) {
            console.error("Erro ao carregar dados do estudante:", error);
        }
    }
});
onBeforeUnmount(() => document.removeEventListener("click", handleClickOutside));
</script>

<template>
    <header class="client-header" @keydown.esc="dismissScreenMenu">
        <div class="client-header-main">
            <div class="client-header-main-inner">
                <RouterLink :to="{ name: 'ClientDashboard' }" class="client-brand">
                    <img :src="logoAdmissao" alt="Admissão MZ" class="client-brand-logo">
                </RouterLink>

                <nav class="client-header-nav" aria-label="Navegação do estudante">
                    <button class="client-nav-link" :class="{ active: active('ClientDashboard') }" @click="scrollToTop">
                        <i class="bi bi-house-door-fill"></i><span>Início</span>
                    </button>
                    <button class="client-nav-link" :class="{ active: activeSection === 'courses-section' }" @click="scrollToSection('courses-section')">
                        <i class="bi bi-bank"></i><span>Universidades</span>
                    </button>
                    <button class="client-nav-link" :class="{ active: activeSection === 'subjects' || (active('ClientExams') && route.query.focus === 'subject') }" @click="openSubjects">
                        <i class="bi bi-book"></i><span>Disciplinas</span>
                    </button>
                    <RouterLink :to="{ name: 'ClientExams' }" class="client-nav-link" :class="{ active: active('ClientExams') && activeSection !== 'subjects' && route.query.focus !== 'subject' }">
                        <i class="bi bi-file-earmark-text"></i><span>Exames</span>
                    </RouterLink>
                    <RouterLink :to="{ name: 'ClientResults' }" class="client-nav-link" :class="{ active: active('ClientResults') }">
                        <i class="bi bi-trophy"></i><span>Resultados</span>
                    </RouterLink>
                    <RouterLink :to="{ name: 'ClientScholarships' }" class="client-nav-link" :class="{ active: active('ClientScholarships') }">
                        <i class="bi bi-award"></i><span>Bolsas</span>
                    </RouterLink>
                    <RouterLink :to="{ name: 'ClientCv' }" class="client-nav-link" :class="{ active: active('ClientCv') }">
                        <i class="bi bi-file-earmark-person"></i><span>CV</span>
                    </RouterLink>
                </nav>

                <div class="client-header-actions">
                    <button type="button" ref="screenToggle" class="mz-menu-toggle"
                        :aria-expanded="screenMenu" aria-controls="mz-student-nav"
                        @click="closeProfileMenu(); screenMenu = !screenMenu">
                        <i class="bi" :class="screenMenu ? 'bi-x-lg' : 'bi-list'" aria-hidden="true"></i>
                        <span>Menu</span>
                    </button>
                    <button class="client-notification" type="button" title="Notificações" aria-label="Notificações">
                        <i class="bi bi-bell"></i>
                    </button>
                    <div class="client-header-profile">
                        <button class="client-profile-button" aria-label="Minha conta" :aria-expanded="profileMenuOpen" type="button" @click.stop="toggleProfileMenu">
                            <span class="client-avatar"><i class="bi bi-person-fill"></i></span>
                            <span class="client-profile-copy"><strong>{{ clientName }}</strong><small>Minha conta</small></span>
                            <i class="bi" :class="profileMenuOpen ? 'bi-chevron-up' : 'bi-chevron-down'"></i>
                        </button>
                        <div v-if="profileMenuOpen" class="client-profile-menu" @click.stop>
                            <RouterLink :to="{ name: 'ClientProfile' }" class="client-profile-menu-item" @click="closeProfileMenu">
                                <i class="bi bi-person me-2"></i>Meu perfil
                            </RouterLink>
                            <button class="client-profile-menu-item logout-item" type="button" @click="logout">
                                <i class="bi bi-box-arrow-right me-2"></i>Terminar sessão
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </div>

        <nav class="client-header-mobile-nav" id="mz-student-nav" aria-label="Navegação do estudante"
            :class="{ 'mz-open': screenMenu }" @click="screenMenu = false">
            <button class="client-nav-link" @click="scrollToTop"><i class="bi bi-house-door-fill"></i><span>Início</span></button>
            <button class="client-nav-link" @click="scrollToSection('courses-section')"><i class="bi bi-bank"></i><span>Universidades</span></button>
            <button class="client-nav-link" @click="openSubjects"><i class="bi bi-book"></i><span>Disciplinas</span></button>
            <RouterLink :to="{ name: 'ClientExams' }" class="client-nav-link"><i class="bi bi-file-earmark-text"></i><span>Exames</span></RouterLink>
            <RouterLink :to="{ name: 'ClientResults' }" class="client-nav-link"><i class="bi bi-trophy"></i><span>Resultados</span></RouterLink>
            <RouterLink :to="{ name: 'ClientScholarships' }" class="client-nav-link"><i class="bi bi-award"></i><span>Bolsas</span></RouterLink>
            <RouterLink :to="{ name: 'ClientCv' }" class="client-nav-link"><i class="bi bi-file-earmark-person"></i><span>CV</span></RouterLink>
        </nav>
    </header>
</template>

<style scoped>
.client-header {
    position: sticky;
    top: 0;
    z-index: 1000;
    border-bottom: 1px solid #e8eef3;
    background: rgba(255, 255, 255, .97);
    box-shadow: 0 3px 14px rgba(25, 58, 81, .045);
    backdrop-filter: blur(12px);
}

.client-header-main-inner {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 20px;
    min-height: 70px;
    padding: 0 24px;
}

.client-brand {
    display: inline-flex;
    align-items: center;
    gap: 9px;
    color: #173653;
    font-size: 1.2rem;
    font-weight: 800;
    text-decoration: none;
    white-space: nowrap;
}

.client-brand-logo { display: block; width: 132px; height: 60px; object-fit: contain; }
.client-header-nav, .client-header-actions { display: flex; align-items: center; }
.client-header-nav { justify-content: center; gap: 3px; }
.client-header-actions { gap: 14px; }

.client-nav-link {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    border: 0;
    border-radius: 10px;
    padding: 9px 11px;
    color: #506981;
    background: transparent;
    font: inherit;
    font-size: .81rem;
    font-weight: 650;
    text-decoration: none;
    white-space: nowrap;
    transition: color .18s ease, background .18s ease;
}

.client-nav-link i { color: #54748f; font-size: .95rem; }
.client-nav-link:hover, .client-nav-link.active { color: #205c82; background: #e8f3fa; }
.client-nav-link.active i { color: #1682b7; }

.client-notification {
    position: relative;
    display: grid;
    width: 38px;
    height: 38px;
    place-items: center;
    border: 0;
    border-radius: 50%;
    color: #3e5f78;
    background: #f3f7fa;
}

.client-header-profile { position: relative; }
.client-profile-button { display: flex; align-items: center; gap: 9px; border: 0; border-radius: 12px; padding: 4px 8px 4px 4px; color: #29445d; background: transparent; text-align: left; }
.client-profile-button:hover { background: #f3f7fa; }
.client-avatar { display: grid; width: 38px; height: 38px; place-items: center; border-radius: 50%; color: #fff; background: #1682b7; font-size: 1.05rem; }
.client-profile-copy { display: flex; flex-direction: column; line-height: 1.25; }
.client-profile-copy strong { max-width: 130px; overflow: hidden; font-size: .78rem; text-overflow: ellipsis; white-space: nowrap; }
.client-profile-copy small { color: #738497; font-size: .68rem; }
.client-profile-button > .bi { font-size: .7rem; }
.client-profile-menu { position: absolute; top: calc(100% + 8px); right: 0; z-index: 10; width: 205px; padding: 7px; border: 1px solid #e8eef3; border-radius: 12px; background: #fff; box-shadow: 0 12px 28px rgba(25,58,81,.13); }
.client-profile-menu-item { display: block; width: 100%; padding: 10px 11px; border: 0; border-radius: 8px; color: #324d66; background: transparent; font: inherit; font-size: .82rem; text-align: left; text-decoration: none; }
.client-profile-menu-item:hover { color: #205c82; background: #edf5fa; }
.logout-item { color: #b42318; }
.client-header-mobile-nav { display: none; }

@media (max-width: 1100px) {
    .client-header-main-inner { gap: 10px; padding: 0 16px; }
    .client-header-nav { gap: 0; }
    .client-nav-link { gap: 5px; padding: 8px; font-size: .75rem; }
}

@media (max-width: 850px) {
    .client-header-main-inner { min-height: 60px; grid-template-columns: 1fr auto; }
    .client-header-nav { display: none; }
    .client-header-actions { gap: 7px; }
    .client-profile-copy, .client-profile-button > .bi { display: none; }
    .client-header-mobile-nav { display: flex; gap: 3px; overflow-x: auto; padding: 0 12px 8px; scrollbar-width: thin; }
    .client-header-mobile-nav .client-nav-link { flex: 0 0 auto; }
}

@media (max-width: 420px) {
    .client-header-main-inner { padding: 0 12px; }
    .client-brand-logo { width: 112px; height: 52px; }
}
</style>
