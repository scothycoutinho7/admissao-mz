<script setup>
import { ref } from "vue";
const menuOpen = ref(false);
const menuButton = ref(null);
function dismissMenu() {
    if (menuOpen.value) menuButton.value?.focus();
    menuOpen.value = false;
}
function onFocusOut(event) {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) menuOpen.value = false;
}
import { useRouter } from "vue-router";
import logoAdmissao from "../../assets/logo-admissao.jpeg";

const router = useRouter();

const goToLogin = () => {

    router.push({
        name: "ClientLogin"
    });

};

const goToRegister = () => {

    router.push({
        name: "ClientRegister"
    });

};
</script>


<template>

    <header class="public-header" @keydown.esc="dismissMenu" @focusout="onFocusOut">

        <nav
            class="navbar navbar-expand-xxl navbar-light bg-white fixed-top"
        >

            <div class="container">


                <!-- LOGO -->

                <router-link
                    :to="{ name: 'Home' }"
                    class="navbar-brand brand"
                >
                    <img :src="logoAdmissao" alt="Admissão MZ — Preparação para o seu futuro" class="brand-logo">

                </router-link>


                <!-- MOBILE BUTTON -->

                <button
                    class="navbar-toggler"
                    type="button"
                    ref="menuButton"
                    @click="menuOpen = !menuOpen"
                    aria-controls="publicNavbar"
                    :aria-expanded="menuOpen"
                    :aria-label="menuOpen ? 'Fechar menu' : 'Abrir menu'"
                >

                    <span class="navbar-toggler-icon"></span>

                </button>


                <!-- MENU -->

                <div
                    id="publicNavbar"
                    class="collapse navbar-collapse" :class="{ show: menuOpen }" @click="menuOpen = false"
                >

                    <ul class="navbar-nav ms-auto align-items-xxl-center">


                        <!-- HOME -->

                        <li class="nav-item">

                            <router-link
                                :to="{ name: 'Home' }"
                                class="nav-link"
                            >

                                <i class="bi bi-house-door me-1"></i>

                                Home

                            </router-link>

                        </li>


                        <!-- UNIVERSIDADES -->

                        <li class="nav-item">

                            <router-link
                                :to="{ name: 'Universities' }"
                                class="nav-link"
                            >

                                <i class="bi bi-building me-1"></i>

                                Universidades

                            </router-link>

                        </li>


                        <!-- CADASTRO -->

                        <li class="nav-item">

                            <router-link
                                :to="{ name: 'ClientRegister' }"
                                class="nav-link"
                            >

                                <i class="bi bi-person-plus me-1"></i>

                                Cadastro

                            </router-link>

                        </li>


                        <!-- LOGIN -->

                        <li class="nav-item ms-lg-2">

                            <button
                                type="button"
                                class="btn btn-outline-primary login-button"
                                @click="goToLogin"
                            >

                                <i class="bi bi-box-arrow-in-right me-1"></i>

                                Login

                            </button>

                        </li>


                        <!-- ASSISTENTE -->

                        <li class="nav-item ms-lg-2">

                            <router-link
                                :to="{ name: 'Assistant' }"
                                class="nav-link assistant-link"
                            >

                                <i class="bi bi-robot me-1"></i>

                                Assistente Online

                            </router-link>

                        </li>


                        <!-- BOLSAS DE ESTUDO -->

                        <li class="nav-item">

                            <router-link
                                :to="{ name: 'ScholarshipsGate' }"
                                class="nav-link"
                            >

                                <i class="bi bi-award me-1"></i>

                                Bolsas

                            </router-link>

                        </li>


                        <!-- CRIAÇÃO DE CV -->

                        <li class="nav-item">

                            <router-link
                                :to="{ name: 'CvGate' }"
                                class="nav-link"
                            >

                                <i class="bi bi-file-earmark-person me-1"></i>

                                CV

                            </router-link>

                        </li>


                        <!-- SOBRE NÓS -->

                        <li class="nav-item">

                            <router-link
                                :to="{ name: 'About' }"
                                class="nav-link"
                            >

                                <i class="bi bi-info-circle me-1"></i>

                                Sobre nós

                            </router-link>

                        </li>


                        <!-- CONTACTO -->

                        <li class="nav-item">

                            <router-link
                                :to="{ name: 'Contact' }"
                                class="nav-link"
                            >

                                <i class="bi bi-envelope me-1"></i>

                                Contacto

                            </router-link>

                        </li>

                    </ul>

                </div>

            </div>

        </nav>

        <!-- ESPAÇO DO HEADER FIXO -->

        <div class="header-space"></div>

    </header>

</template>


<style scoped>

.public-header {

    position: relative;

    z-index: 1000;

}


/* NAVBAR */

.navbar {

    min-height: 78px;

    box-shadow:
        0 4px 20px rgba(0, 0, 0, 0.06);

}


/* BRAND */

.brand {

    display: flex;

    align-items: center;

    gap: 10px;

    text-decoration: none;

}

.brand-logo { display: block; width: 128px; height: 60px; object-fit: contain; }

.brand-name {

    font-size: 18px;

    font-weight: 800;

    color: #12315c;

    line-height: 1.1;

}

.brand small {

    color: #6c757d;

    font-size: 10px;

}


/* LINKS */

.nav-link {

    font-weight: 500;

    color: #344054;

    padding-left: 9px !important;
    padding-right: 9px !important;

    font-size: .88rem;

    transition: 0.2s;

}

.nav-link:hover {

    color: #2d607e;

}

.router-link-active {

    color: #2d607e !important;

    font-weight: 700;

}

.nav-link.router-link-active {

    background: #e8f4fa;

    border-radius: 10px;

}


/* LOGIN */

.login-button {

    border-radius: 10px;

    padding: 8px 16px;

    font-weight: 600;

}


/* ASSISTANT */

.assistant-link {

    color: #319c8e !important;

}


/* HEADER SPACE */

.header-space {

    height: 78px;

}


/* MOBILE */

@media (max-width: 991px) {

    .navbar-nav {

        padding-top: 15px;

        padding-bottom: 15px;

    }

    .nav-item {

        margin-bottom: 5px;

    }

    .login-button {

        margin-top: 5px;

        margin-bottom: 5px;

    }

}

</style>

