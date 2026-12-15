<script setup>
import { vFitPaper } from "../../utils/screenFit.js";
import { computed, nextTick, onMounted, reactive, ref, watch } from "vue";
import { onBeforeRouteLeave, useRouter } from "vue-router";
import api from "../../services/api.js";
import ClientHeader from "../../components/client/ClientHeader.vue";
import ClientSidebar from "../../components/client/ClientSidebar.vue";
import CvPreview from "../../components/client/CvPreview.vue";

const router = useRouter();

const loading = ref(true);
const locked = ref(false);
const error = ref("");
const success = ref("");
const saving = ref(false);
const template = ref("moderno");
const savedAt = ref(null);
const dirty = ref(false);
const hydrating = ref(true);
const activeSection = ref("personal");

const data = reactive({
    photo: "",
    full_name: "",
    job_title: "",
    email: "",
    phone: "",
    location: "",
    linkedin: "",
    website: "",
    summary: "",
    experiences: [],
    education: [],
    skills: [],
    languages: [],
    certifications: []
});

const templates = [
    { key: "moderno", label: "Moderno", description: "Barra lateral azul e perfil em destaque", color: "#1e4d68" },
    { key: "classico", label: "Clássico", description: "Elegante, centrado e atemporal", color: "#8b7355" },
    { key: "executivo", label: "Executivo", description: "Cabeçalho escuro e duas colunas", color: "#1f4358" },
    { key: "criativo", label: "Criativo", description: "Cores vivas e linha do tempo", color: "#c84f63" },
    { key: "minimal", label: "Minimal", description: "Muito espaço e tipografia limpa", color: "#5b6770" },
    { key: "elegante", label: "Elegante", description: "Detalhes dourados e serifado", color: "#b08d57" }
];

const templateLabel = computed(() => templates.find((item) => item.key === template.value)?.label || "Moderno");

const skillsText = computed({
    get: () => data.skills.join(", "),
    set: (value) => {
        data.skills = value
            .split(",")
            .map((item) => item.trim())
            .filter(Boolean)
            .slice(0, 30);
    }
});

const certificationsText = computed({
    get: () => data.certifications.join("\n"),
    set: (value) => {
        data.certifications = value
            .split("\n")
            .map((item) => item.trim())
            .filter(Boolean)
            .slice(0, 12);
    }
});

const completion = computed(() => {
    const checks = [
        Boolean(data.full_name),
        Boolean(data.job_title),
        Boolean(data.email || data.phone),
        Boolean(data.location),
        data.summary.length > 20,
        data.experiences.length > 0,
        data.education.length > 0,
        data.skills.length > 0,
        data.languages.length > 0
    ];
    const done = checks.filter(Boolean).length;
    return Math.round((done / checks.length) * 100);
});

const completionLabel = computed(() => {
    if (completion.value >= 85) return "Excelente";
    if (completion.value >= 60) return "Bom";
    if (completion.value >= 35) return "A melhorar";
    return "A começar";
});

const sections = [
    { key: "personal", label: "Dados pessoais", icon: "bi-person" },
    { key: "experience", label: "Experiência", icon: "bi-briefcase" },
    { key: "education", label: "Formação", icon: "bi-mortarboard" },
    { key: "skills", label: "Competências", icon: "bi-stars" }
];

const applyProfile = (profile) => {
    hydrating.value = true;
    template.value = profile.template || "moderno";

    Object.assign(data, {
        photo: profile.data?.photo || "",
        full_name: profile.data?.full_name || "",
        job_title: profile.data?.job_title || "",
        email: profile.data?.email || "",
        phone: profile.data?.phone || "",
        location: profile.data?.location || "",
        linkedin: profile.data?.linkedin || "",
        website: profile.data?.website || "",
        summary: profile.data?.summary || "",
        experiences: Array.isArray(profile.data?.experiences) ? profile.data.experiences.map((item) => ({ ...item })) : [],
        education: Array.isArray(profile.data?.education) ? profile.data.education.map((item) => ({ ...item })) : [],
        skills: Array.isArray(profile.data?.skills) ? [...profile.data.skills] : [],
        languages: Array.isArray(profile.data?.languages) ? profile.data.languages.map((item) => ({ ...item })) : [],
        certifications: Array.isArray(profile.data?.certifications) ? [...profile.data.certifications] : []
    });

    savedAt.value = profile.updatedAt || null;
    nextTick(() => {
        hydrating.value = false;
        dirty.value = false;
    });
};

const load = async () => {
    loading.value = true;
    error.value = "";

    try {
        const response = await api.get("/cv/me");
        applyProfile(response.data.profile);
        locked.value = false;
    } catch (err) {
        if (err.response?.status === 403) {
            locked.value = true;
        } else {
            error.value = err.response?.data?.message || "Não foi possível carregar o seu currículo.";
        }
    } finally {
        loading.value = false;
    }
};

const onPhotoSelected = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file) return;
    if (!file.type.startsWith("image/")) {
        error.value = "Escolha um ficheiro de imagem (JPG, PNG ou WebP).";
        return;
    }
    if (file.size > 8 * 1024 * 1024) {
        error.value = "A fotografia deve ter no máximo 8 MB.";
        return;
    }

    const reader = new FileReader();
    reader.onload = () => {
        const image = new Image();
        image.onload = () => {
            const max = 480;
            const scale = Math.min(1, max / Math.max(image.width, image.height));
            const canvas = document.createElement("canvas");
            canvas.width = Math.max(1, Math.round(image.width * scale));
            canvas.height = Math.max(1, Math.round(image.height * scale));
            const context = canvas.getContext("2d");
            context.drawImage(image, 0, 0, canvas.width, canvas.height);
            data.photo = canvas.toDataURL("image/jpeg", 0.82);
            error.value = "";
        };
        image.onerror = () => { error.value = "Não foi possível ler esta imagem."; };
        image.src = reader.result;
    };
    reader.readAsDataURL(file);
};

const removePhoto = () => {
    data.photo = "";
};

const addExperience = () => {
    if (data.experiences.length >= 8) return;
    data.experiences.push({ role: "", company: "", location: "", start: "", end: "", description: "" });
};

const removeExperience = (index) => {
    data.experiences.splice(index, 1);
};

const addEducation = () => {
    if (data.education.length >= 6) return;
    data.education.push({ degree: "", institution: "", location: "", start: "", end: "" });
};

const removeEducation = (index) => {
    data.education.splice(index, 1);
};

const addLanguage = () => {
    if (data.languages.length >= 8) return;
    data.languages.push({ name: "", level: "" });
};

const removeLanguage = (index) => {
    data.languages.splice(index, 1);
};

const save = async (showMessage = true) => {
    error.value = "";
    success.value = "";

    if (!data.full_name.trim()) {
        error.value = "Preencha o nome completo antes de guardar.";
        activeSection.value = "personal";
        return false;
    }

    saving.value = true;

    try {
        const response = await api.put("/cv/me", {
            template: template.value,
            data: { ...data }
        });

        applyProfile(response.data.profile);
        if (showMessage) success.value = response.data.message || "Currículo guardado.";
        window.setTimeout(() => { success.value = ""; }, 4000);
        return true;
    } catch (err) {
        error.value = err.response?.data?.message || "Não foi possível guardar o currículo.";
        return false;
    } finally {
        saving.value = false;
    }
};

const printCv = async () => {
    if (dirty.value) {
        const saved = await save(false);
        if (!saved) return;
    }

    window.setTimeout(() => window.print(), 120);
};

const fillExample = () => {
    const confirmed = window.confirm("Preencher com um exemplo? Os dados atuais dos campos vazios serão substituídos.");
    if (!confirmed) return;

    Object.assign(data, {
        full_name: data.full_name || "Ana Maria Sitoe",
        job_title: data.job_title || "Estudante de Gestão de Empresas",
        email: data.email || "ana.sitoe@email.com",
        phone: data.phone || "+258 84 123 4567",
        location: data.location || "Maputo, Moçambique",
        linkedin: data.linkedin || "linkedin.com/in/anasitoe",
        summary: data.summary || "Estudante finalista de Gestão de Empresas, com interesse em análise financeira e gestão de projectos. Experiência em atendimento ao cliente, organização de eventos académicos e trabalho em equipa.",
        experiences: data.experiences.length ? data.experiences : [
            {
                role: "Estagiária de Gestão",
                company: "Grupo Meridian",
                location: "Maputo",
                start: "2025",
                end: "Presente",
                description: "Apoio na elaboração de relatórios mensais, controlo de despesas e acompanhamento de projectos comerciais."
            },
            {
                role: "Assistente de Atendimento",
                company: "Mega Eventos",
                location: "Maputo",
                start: "2023",
                end: "2024",
                description: "Atendimento a clientes, gestão de inscrições e apoio logístico em eventos corporativos."
            }
        ],
        education: data.education.length ? data.education : [
            { degree: "Licenciatura em Gestão de Empresas", institution: "Universidade Eduardo Mondlane", location: "Maputo", start: "2021", end: "2026" }
        ],
        skills: data.skills.length ? data.skills : ["Excel avançado", "Análise financeira", "Gestão de projectos", "Comunicação", "Trabalho em equipa"],
        languages: data.languages.length ? data.languages : [
            { name: "Português", level: "Nativo" },
            { name: "Inglês", level: "Intermédio" }
        ],
        certifications: data.certifications.length ? data.certifications : ["Certificado em Excel Avançado — 2025"]
    });
};

watch([data, template], () => {
    if (!hydrating.value) dirty.value = true;
}, { deep: true });

onBeforeRouteLeave(() => {
    if (dirty.value && !saving.value) {
        return window.confirm("Tem alterações por guardar. Deseja sair mesmo assim?");
    }
    return true;
});

onMounted(load);
</script>

<template>
    <div class="cv-page">
        <ClientHeader />

        <div class="dashboard-layout">
            <ClientSidebar active="cv" />

            <main class="cv-content">
                <section v-if="locked" class="lock-panel">
                    <span class="lock-icon"><i class="bi bi-lock-fill"></i></span>
                    <h1>Criador de CV bloqueado</h1>
                    <p>
                        Active o acesso ao Criador de CV com M-Pesa para criar, guardar e imprimir
                        currículos profissionais em vários modelos.
                    </p>
                    <router-link :to="{ name: 'CvGate' }" class="btn lock-button">
                        <i class="bi bi-phone me-2"></i>
                        Desbloquear com M-Pesa
                    </router-link>
                </section>

                <div v-else-if="loading" class="loading-state">
                    <span class="spinner-border text-primary"></span>
                    <p>A carregar o seu currículo...</p>
                </div>

                <template v-else>
                    <header class="cv-toolbar">
                        <div>
                            <span class="toolbar-label">CRIADOR DE CV</span>
                            <h1>O seu currículo profissional</h1>
                            <p>Escolha um modelo, preencha os dados e imprima ou guarde em PDF.</p>
                        </div>

                        <div class="toolbar-actions">
                            <div class="completion">
                                <div class="completion-top">
                                    <span>{{ completionLabel }}</span>
                                    <strong>{{ completion }}%</strong>
                                </div>
                                <div class="completion-track"><span :style="{ width: `${completion}%` }"></span></div>
                            </div>

                            <button class="btn btn-outline-secondary" type="button" @click="fillExample">
                                <i class="bi bi-magic"></i>
                                Exemplo
                            </button>
                            <button class="btn btn-outline-primary" type="button" :disabled="saving" @click="save()">
                                <span v-if="saving" class="spinner-border spinner-border-sm me-2"></span>
                                <i v-else class="bi bi-cloud-arrow-up me-2"></i>
                                Guardar
                            </button>
                            <button class="btn btn-primary" type="button" @click="printCv">
                                <i class="bi bi-printer me-2"></i>
                                Imprimir / PDF
                            </button>
                        </div>
                    </header>

                    <div v-if="error" class="alert alert-danger py-2">{{ error }}</div>
                    <div v-if="success" class="alert alert-success py-2">{{ success }}</div>

                    <div class="cv-layout">
                        <section class="cv-editor">
                            <div class="editor-block">
                                <div class="editor-heading">
                                    <span><i class="bi bi-palette"></i> Modelo do currículo</span>
                                    <small>{{ templateLabel }}</small>
                                </div>

                                <div class="template-picker">
                                    <button
                                        v-for="item in templates"
                                        :key="item.key"
                                        type="button"
                                        class="template-option"
                                        :class="{ active: template === item.key }"
                                        :style="{ '--accent': item.color }"
                                        @click="template = item.key"
                                    >
                                        <span class="template-preview" :class="`preview-${item.key}`">
                                            <i></i><b></b><b></b>
                                        </span>
                                        <strong>{{ item.label }}</strong>
                                        <small>{{ item.description }}</small>
                                    </button>
                                </div>
                            </div>

                            <nav class="editor-tabs">
                                <button
                                    v-for="section in sections"
                                    :key="section.key"
                                    type="button"
                                    :class="{ active: activeSection === section.key }"
                                    @click="activeSection = section.key"
                                >
                                    <i class="bi" :class="section.icon"></i>
                                    {{ section.label }}
                                </button>
                            </nav>

                            <!-- DADOS PESSOAIS -->
                            <div v-show="activeSection === 'personal'" class="editor-block">
                                <div class="editor-heading">
                                    <span><i class="bi bi-person"></i> Dados pessoais</span>
                                </div>

                                <div class="form-grid">
                                    <div class="field full photo-field">
                                        <label>Fotografia <span>(opcional, recomendada)</span></label>
                                        <div class="photo-row">
                                            <div class="photo-thumb" :class="{ empty: !data.photo }">
                                                <img v-if="data.photo" :src="data.photo" alt="Fotografia do currículo">
                                                <i v-else class="bi bi-person"></i>
                                            </div>
                                            <div class="photo-actions">
                                                <label class="photo-upload">
                                                    <i class="bi bi-camera"></i>
                                                    {{ data.photo ? "Trocar fotografia" : "Carregar fotografia" }}
                                                    <input type="file" accept="image/*" @change="onPhotoSelected">
                                                </label>
                                                <button v-if="data.photo" type="button" class="photo-remove" @click="removePhoto">
                                                    <i class="bi bi-trash"></i> Remover
                                                </button>
                                                <small>A imagem é ajustada automaticamente ao modelo escolhido.</small>
                                            </div>
                                        </div>
                                    </div>
                                    <div class="field full">
                                        <label>Nome completo *</label>
                                        <input v-model="data.full_name" class="form-control" type="text" placeholder="Seu nome completo">
                                    </div>
                                    <div class="field full">
                                        <label>Título profissional</label>
                                        <input v-model="data.job_title" class="form-control" type="text" placeholder="Ex.: Estudante de Gestão de Empresas">
                                    </div>
                                    <div class="field">
                                        <label>Email</label>
                                        <input v-model="data.email" class="form-control" type="email" placeholder="seuemail@gmail.com">
                                    </div>
                                    <div class="field">
                                        <label>Telefone</label>
                                        <input v-model="data.phone" class="form-control" type="tel" placeholder="+258 84 123 4567">
                                    </div>
                                    <div class="field">
                                        <label>Localização</label>
                                        <input v-model="data.location" class="form-control" type="text" placeholder="Cidade, país">
                                    </div>
                                    <div class="field">
                                        <label>LinkedIn</label>
                                        <input v-model="data.linkedin" class="form-control" type="text" placeholder="linkedin.com/in/...">
                                    </div>
                                    <div class="field full">
                                        <label>Website / portefólio <span>(opcional)</span></label>
                                        <input v-model="data.website" class="form-control" type="text" placeholder="https://...">
                                    </div>
                                    <div class="field full">
                                        <label>Resumo profissional</label>
                                        <textarea v-model="data.summary" class="form-control" rows="5" maxlength="1600" placeholder="Descreva o seu percurso, competências e objectivos em 3 a 5 linhas."></textarea>
                                        <small class="counter">{{ data.summary.length }}/1600</small>
                                    </div>
                                </div>
                            </div>

                            <!-- EXPERIÊNCIA -->
                            <div v-show="activeSection === 'experience'" class="editor-block">
                                <div class="editor-heading">
                                    <span><i class="bi bi-briefcase"></i> Experiência profissional</span>
                                    <button class="add-button" type="button" :disabled="data.experiences.length >= 8" @click="addExperience">
                                        <i class="bi bi-plus-lg"></i> Adicionar
                                    </button>
                                </div>

                                <p v-if="data.experiences.length === 0" class="editor-empty">
                                    Ainda não adicionou experiência. Se está a começar, pode incluir estágios, voluntariado ou trabalhos académicos.
                                </p>

                                <div v-for="(item, index) in data.experiences" :key="index" class="repeat-card">
                                    <div class="repeat-head">
                                        <strong>Experiência {{ index + 1 }}</strong>
                                        <button type="button" class="remove-button" @click="removeExperience(index)">
                                            <i class="bi bi-trash"></i>
                                        </button>
                                    </div>

                                    <div class="form-grid">
                                        <div class="field">
                                            <label>Cargo</label>
                                            <input v-model="item.role" class="form-control" type="text" placeholder="Ex.: Estagiária de Gestão">
                                        </div>
                                        <div class="field">
                                            <label>Empresa / organização</label>
                                            <input v-model="item.company" class="form-control" type="text" placeholder="Nome da empresa">
                                        </div>
                                        <div class="field">
                                            <label>Local</label>
                                            <input v-model="item.location" class="form-control" type="text" placeholder="Cidade">
                                        </div>
                                        <div class="field split">
                                            <div>
                                                <label>Início</label>
                                                <input v-model="item.start" class="form-control" type="text" placeholder="2024">
                                            </div>
                                            <div>
                                                <label>Fim</label>
                                                <input v-model="item.end" class="form-control" type="text" placeholder="Presente">
                                            </div>
                                        </div>
                                        <div class="field full">
                                            <label>Descrição</label>
                                            <textarea v-model="item.description" class="form-control" rows="3" placeholder="Responsabilidades e resultados principais."></textarea>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <!-- FORMAÇÃO -->
                            <div v-show="activeSection === 'education'" class="editor-block">
                                <div class="editor-heading">
                                    <span><i class="bi bi-mortarboard"></i> Formação académica</span>
                                    <button class="add-button" type="button" :disabled="data.education.length >= 6" @click="addEducation">
                                        <i class="bi bi-plus-lg"></i> Adicionar
                                    </button>
                                </div>

                                <p v-if="data.education.length === 0" class="editor-empty">
                                    Adicione a sua formação: licenciatura, ensino médio, cursos técnicos ou formações relevantes.
                                </p>

                                <div v-for="(item, index) in data.education" :key="index" class="repeat-card">
                                    <div class="repeat-head">
                                        <strong>Formação {{ index + 1 }}</strong>
                                        <button type="button" class="remove-button" @click="removeEducation(index)">
                                            <i class="bi bi-trash"></i>
                                        </button>
                                    </div>

                                    <div class="form-grid">
                                        <div class="field full">
                                            <label>Curso / grau</label>
                                            <input v-model="item.degree" class="form-control" type="text" placeholder="Ex.: Licenciatura em Gestão de Empresas">
                                        </div>
                                        <div class="field">
                                            <label>Instituição</label>
                                            <input v-model="item.institution" class="form-control" type="text" placeholder="Universidade / escola">
                                        </div>
                                        <div class="field">
                                            <label>Local</label>
                                            <input v-model="item.location" class="form-control" type="text" placeholder="Cidade">
                                        </div>
                                        <div class="field split full">
                                            <div>
                                                <label>Início</label>
                                                <input v-model="item.start" class="form-control" type="text" placeholder="2021">
                                            </div>
                                            <div>
                                                <label>Fim</label>
                                                <input v-model="item.end" class="form-control" type="text" placeholder="2026">
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <!-- COMPETÊNCIAS -->
                            <div v-show="activeSection === 'skills'" class="editor-block">
                                <div class="editor-heading">
                                    <span><i class="bi bi-stars"></i> Competências e línguas</span>
                                </div>

                                <div class="form-grid">
                                    <div class="field full">
                                        <label>Competências <span>(separadas por vírgulas)</span></label>
                                        <input v-model="skillsText" class="form-control" type="text" placeholder="Excel avançado, Comunicação, Gestão de projectos">
                                    </div>
                                </div>

                                <div class="subsection-head">
                                    <span>Línguas</span>
                                    <button class="add-button" type="button" :disabled="data.languages.length >= 8" @click="addLanguage">
                                        <i class="bi bi-plus-lg"></i> Adicionar
                                    </button>
                                </div>

                                <div v-for="(item, index) in data.languages" :key="index" class="language-row">
                                    <input v-model="item.name" class="form-control" type="text" placeholder="Idioma">
                                    <input v-model="item.level" class="form-control" type="text" placeholder="Nível (nativo, intermédio...)">
                                    <button type="button" class="remove-button" @click="removeLanguage(index)">
                                        <i class="bi bi-trash"></i>
                                    </button>
                                </div>

                                <div class="field mt-4">
                                    <label>Certificações <span>(uma por linha)</span></label>
                                    <textarea v-model="certificationsText" class="form-control" rows="4" placeholder="Certificado em Excel Avançado — 2025&#10;Curso de Inglês B2 — 2024"></textarea>
                                </div>
                            </div>

                            <div class="editor-footer">
                                <span v-if="savedAt" class="saved-note">
                                    <i class="bi bi-check-circle"></i>
                                    Último registo: {{ new Date(savedAt).toLocaleString("pt-MZ") }}
                                </span>
                                <span v-else class="saved-note">Ainda não guardou este currículo.</span>
                                <button class="btn btn-primary btn-sm" type="button" :disabled="saving" @click="save()">
                                    <i class="bi bi-cloud-arrow-up me-1"></i>
                                    Guardar currículo
                                </button>
                            </div>
                        </section>

                        <aside class="cv-preview-column">
                            <div class="preview-head">
                                <div>
                                    <span><i class="bi bi-eye"></i> Pré-visualização</span>
                                    <small>A4 · {{ templateLabel }}</small>
                                </div>
                                <button class="preview-print" type="button" title="Imprimir" @click="printCv">
                                    <i class="bi bi-printer"></i>
                                </button>
                            </div>

                            <div v-fit-paper class="preview-scroll">
                                <div class="mz-paper-frame">
                                    <div id="cv-print-root">
                                        <CvPreview :data="data" :template="template" />
                                    </div>
                                </div>
                            </div>
                        </aside>
                    </div>
                </template>
            </main>
        </div>
    </div>
</template>

<style scoped>
.cv-page {
    min-height: 100vh;
    background: #eef4f8;
    color: #1f2937;
}

.dashboard-layout {
    display: flex;
    align-items: flex-start;
}

.cv-content {
    flex: 1;
    min-width: 0;
    padding: 20px 22px 40px;
}

.cv-toolbar {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 18px;
    margin-bottom: 16px;
    padding: 18px 20px;
    border: 1px solid #e0e9f0;
    border-radius: 16px;
    background: #fff;
}

.toolbar-label {
    color: #319c8e;
    font-size: 0.62rem;
    font-weight: 800;
    letter-spacing: 1.3px;
}

.cv-toolbar h1 {
    margin: 3px 0 2px;
    font-size: 1.35rem;
    font-weight: 800;
}

.cv-toolbar p {
    margin: 0;
    color: #6c8294;
    font-size: 0.78rem;
}

.toolbar-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
}

.toolbar-actions .btn {
    font-size: 0.78rem;
    font-weight: 650;
}

.completion {
    width: 126px;
    margin-right: 4px;
}

.completion-top {
    display: flex;
    justify-content: space-between;
    color: #6c8294;
    font-size: 0.64rem;
    font-weight: 700;
}

.completion-top strong {
    color: #2d607e;
}

.completion-track {
    height: 5px;
    margin-top: 4px;
    overflow: hidden;
    border-radius: 999px;
    background: #e8eef3;
}

.completion-track span {
    display: block;
    height: 100%;
    border-radius: 999px;
    background: linear-gradient(90deg, #319c8e, #2d607e);
    transition: width 0.25s ease;
}

.cv-layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(420px, 0.9fr);
    gap: 16px;
    align-items: start;
}

.cv-editor {
    min-width: 0;
}

.editor-block {
    padding: 18px;
    margin-bottom: 12px;
    border: 1px solid #e0e9f0;
    border-radius: 14px;
    background: #fff;
}

.editor-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 14px;
    color: #29445d;
    font-size: 0.84rem;
    font-weight: 750;
}

.editor-heading i {
    margin-right: 5px;
    color: #319c8e;
}

.editor-heading small {
    color: #8a9dae;
    font-size: 0.68rem;
    font-weight: 600;
}

.template-picker {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
}

.template-option {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 3px;
    padding: 10px;
    border: 1px solid #e2eaf0;
    border-radius: 10px;
    background: #fff;
    text-align: left;
    transition: 0.16s ease;
}

.template-option:hover {
    border-color: #b9d4e2;
    background: #f8fbfd;
}

.template-option.active {
    border-color: var(--accent);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 18%, transparent);
    background: #fbfdfe;
}

.template-preview {
    display: flex;
    flex-direction: column;
    gap: 2px;
    width: 100%;
    height: 42px;
    margin-bottom: 4px;
    padding: 6px;
    border: 1px solid #eef3f7;
    border-radius: 5px;
    background: #fbfcfd;
}

.template-preview i {
    display: block;
    width: 100%;
    height: 13px;
    border-radius: 2px;
    background: var(--accent);
}

.template-preview b {
    display: block;
    width: 100%;
    height: 4px;
    border-radius: 2px;
    background: #dfe8ee;
}

.template-preview b:nth-child(3) {
    width: 68%;
}

.preview-moderno i { width: 34%; height: 100%; float: left; }
.preview-classico i { height: 8px; width: 60%; margin: 0 auto; }
.preview-executivo i { height: 18px; }
.preview-criativo i { height: 16px; border-radius: 10px; }
.preview-minimal i { height: 5px; width: 55%; }
.preview-elegante i { height: 6px; width: 45%; margin: 0 auto; }

.template-option strong {
    color: #29445d;
    font-size: 0.74rem;
}

.template-option small {
    color: #8a9dae;
    font-size: 0.62rem;
    line-height: 1.35;
}

.editor-tabs {
    display: flex;
    gap: 4px;
    margin-bottom: 12px;
    padding: 5px;
    border: 1px solid #e0e9f0;
    border-radius: 11px;
    background: #fff;
    overflow-x: auto;
}

.editor-tabs button {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    border: 0;
    border-radius: 8px;
    padding: 8px 11px;
    color: #5b7285;
    background: transparent;
    font-size: 0.72rem;
    font-weight: 650;
    white-space: nowrap;
}

.editor-tabs button.active {
    color: #fff;
    background: #2d607e;
}

.form-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 11px;
}

.field.full {
    grid-column: 1 / -1;
}

.field label {
    display: block;
    margin-bottom: 4px;
    color: #3c5669;
    font-size: 0.7rem;
    font-weight: 700;
}

.field label span {
    color: #9aabb8;
    font-weight: 500;
}

.field .form-control {
    min-height: 39px;
    border-color: #dbe5ec;
    font-size: 0.8rem;
}

.field .form-control:focus {
    border-color: #319c8e;
    box-shadow: 0 0 0 3px rgba(49, 156, 142, 0.12);
}

.photo-row { display: flex; align-items: center; gap: 14px; }
.photo-thumb { display: grid; width: 76px; height: 76px; flex: 0 0 auto; place-items: center; overflow: hidden; border: 2px dashed #cfdde8; border-radius: 14px; color: #9aabb8; background: #f7fafc; font-size: 1.5rem; }
.photo-thumb img { width: 100%; height: 100%; object-fit: cover; }
.photo-thumb:not(.empty) { border-style: solid; border-color: #319c8e; }
.photo-actions { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; }
.photo-upload { display: inline-flex; align-items: center; gap: 6px; margin: 0; padding: 7px 12px; border: 1px solid #cfe0ea; border-radius: 8px; color: #2d607e; background: #f3f9fc; font-size: 0.72rem; font-weight: 700; cursor: pointer; }
.photo-upload input { display: none; }
.photo-remove { display: inline-flex; align-items: center; gap: 5px; border: 0; padding: 0; color: #b42318; background: transparent; font-size: 0.68rem; font-weight: 650; }
.photo-actions small { color: #8a9dae; font-size: 0.64rem; }

.field.split {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
}

.field.split label {
    margin-top: 0;
}

.counter {
    display: block;
    margin-top: 3px;
    color: #9aabb8;
    font-size: 0.62rem;
    text-align: right;
}

.add-button {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    border: 1px solid #cfe0ea;
    border-radius: 8px;
    padding: 4px 8px;
    color: #2d607e;
    background: #f3f9fc;
    font-size: 0.66rem;
    font-weight: 700;
}

.add-button:disabled {
    opacity: 0.45;
}

.editor-empty {
    padding: 12px;
    border-radius: 9px;
    color: #7a8f9f;
    background: #f7fafc;
    font-size: 0.74rem;
    line-height: 1.5;
}

.repeat-card {
    margin-bottom: 10px;
    padding: 12px;
    border: 1px solid #e6edf2;
    border-radius: 10px;
    background: #fbfdfe;
}

.repeat-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 9px;
    color: #456075;
    font-size: 0.7rem;
    font-weight: 750;
}

.remove-button {
    display: grid;
    width: 26px;
    height: 26px;
    place-items: center;
    border: 0;
    border-radius: 7px;
    color: #b42318;
    background: #fdecea;
    font-size: 0.7rem;
}

.subsection-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin: 16px 0 8px;
    color: #456075;
    font-size: 0.74rem;
    font-weight: 750;
}

.language-row {
    display: grid;
    grid-template-columns: 1fr 1fr 30px;
    gap: 7px;
    margin-bottom: 7px;
}

.language-row .form-control {
    min-height: 37px;
    border-color: #dbe5ec;
    font-size: 0.78rem;
}

.language-row .remove-button {
    align-self: center;
}

.editor-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 12px 4px 0;
}

.saved-note {
    color: #8a9dae;
    font-size: 0.68rem;
}

.saved-note i {
    color: #319c8e;
    margin-right: 3px;
}

.cv-preview-column {
    position: sticky;
    top: 84px;
    border: 1px solid #dbe6ee;
    border-radius: 14px;
    background: #dfe9f0;
    overflow: hidden;
}

.preview-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 10px 13px;
    border-bottom: 1px solid #d3e0e9;
    background: #fff;
}

.preview-head span {
    display: block;
    color: #29445d;
    font-size: 0.74rem;
    font-weight: 750;
}

.preview-head span i {
    margin-right: 4px;
    color: #319c8e;
}

.preview-head small {
    color: #8a9dae;
    font-size: 0.64rem;
}

.preview-print {
    display: grid;
    width: 30px;
    height: 30px;
    place-items: center;
    border: 1px solid #dbe5ec;
    border-radius: 8px;
    color: #2d607e;
    background: #f6fafc;
}

.preview-scroll {
    max-height: calc(100vh - 150px);
    overflow: auto;
    padding: 14px;
}

#cv-print-root {
    width: 210mm;
    zoom: 0.62;
    transform-origin: top left;
}

.lock-panel {
    max-width: 560px;
    margin: 60px auto;
    padding: 38px;
    border: 1px solid #e6edf2;
    border-radius: 20px;
    background: #fff;
    box-shadow: 0 20px 45px rgba(23, 54, 83, 0.09);
    text-align: center;
}

.lock-icon {
    display: grid;
    width: 70px;
    height: 70px;
    margin: 0 auto 16px;
    place-items: center;
    border-radius: 50%;
    color: #2d607e;
    background: #eef6fa;
    font-size: 1.7rem;
}

.lock-panel h1 {
    font-size: 1.4rem;
    font-weight: 800;
}

.lock-panel p {
    color: #6c8294;
    font-size: 0.86rem;
    line-height: 1.6;
}

.lock-button {
    display: inline-flex;
    align-items: center;
    margin-top: 8px;
    padding: 10px 20px;
    border: 0;
    border-radius: 10px;
    color: #fff;
    background: #e32227;
    font-size: 0.84rem;
    font-weight: 750;
}

.loading-state {
    padding: 60px 20px;
    text-align: center;
    color: #6c8294;
}

.loading-state p {
    margin: 8px 0 0;
    font-size: 0.82rem;
}

@media (max-width: 1450px) {
    #cv-print-root {
        zoom: 0.52;
    }
}

@media (max-width: 1200px) {
    .cv-layout {
        grid-template-columns: 1fr;
    }

    .cv-preview-column {
        position: static;
    }

    .preview-scroll {
        max-height: 70vh;
    }

    #cv-print-root {
        zoom: 0.72;
    }
}

@media (max-width: 992px) {
    .cv-content {
        padding: 14px 14px 40px;
    }

    .cv-toolbar {
        align-items: flex-start;
        flex-direction: column;
    }

    .template-picker {
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .form-grid {
        grid-template-columns: 1fr;
    }
}

@media (max-width: 575px) {
    .toolbar-actions {
        width: 100%;
    }

    .completion {
        width: 100%;
        margin-bottom: 4px;
    }

    .editor-block {
        padding: 14px;
    }

    #cv-print-root {
        zoom: 0.5;
    }
}

@media print {
    @page {
        size: A4;
        margin: 0;
    }

    body {
        background: #fff !important;
    }

    body * {
        visibility: hidden;
    }

    #cv-print-root,
    #cv-print-root * {
        visibility: visible;
    }

    #cv-print-root {
        position: absolute;
        top: 0;
        left: 0;
        width: 210mm;
        margin: 0;
        padding: 0;
        zoom: 1 !important;
    }

    #cv-print-root .cv-sheet {
        box-shadow: none;
    }
}
</style>

<style>
/* Regras globais: ao imprimir, só a folha A4 do currículo fica visível. */
@media print {
    @page {
        size: A4;
        margin: 0;
    }

    html,
    body {
        background: #fff !important;
    }

    body * {
        visibility: hidden !important;
    }

    #cv-print-root,
    #cv-print-root * {
        visibility: visible !important;
    }

    #cv-print-root {
        position: absolute !important;
        top: 0 !important;
        left: 0 !important;
        width: 210mm !important;
        margin: 0 !important;
        padding: 0 !important;
        zoom: 1 !important;
    }

    #cv-print-root .cv-sheet {
        width: 210mm !important;
        min-height: 297mm !important;
        box-shadow: none !important;
    }

    .cv-preview-column,
    .preview-scroll,
    .cv-layout,
    .cv-content,
    .dashboard-layout {
        display: block !important;
        overflow: visible !important;
        max-height: none !important;
        height: auto !important;
        border: 0 !important;
        padding: 0 !important;
        margin: 0 !important;
        background: #fff !important;
    }
}
</style>
