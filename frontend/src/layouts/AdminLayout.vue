<script setup>
import { ref } from "vue";
const menuOpen = ref(false);
const menuButton = ref(null);
function dismissMenu() {
    if (menuOpen.value) menuButton.value?.focus();
    menuOpen.value = false;
}
function onMenuClick(event) {
    if (event.target.closest("a, button")) menuOpen.value = false;
}
import Navbar from "../components/Navbar.vue";
import Sidebar from "../components/Sidebar.vue";
</script>

<template>
    <div class="d-flex min-vh-100 mz-admin" @keydown.esc="dismissMenu">
        <button type="button" class="mz-admin-toggle" ref="menuButton"
            :aria-expanded="menuOpen" aria-controls="mz-admin-links" @click="menuOpen = !menuOpen">
            <i class="bi" :class="menuOpen ? 'bi-x-lg' : 'bi-list'" aria-hidden="true"></i>
            {{ menuOpen ? "Fechar menu" : "Menu de administração" }}
        </button>
        <div id="mz-admin-links" :class="{ 'mz-open': menuOpen }" @click="onMenuClick">
            <Sidebar />
        </div>
        <div class="flex-grow-1 bg-light">
            <Navbar />
            <main class="p-4">
                <router-view />
            </main>
        </div>
    </div>
</template>