<script setup>
import { ref, computed, onMounted, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import api from "../../services/api.js";
import ClientHeader from "../../components/client/ClientHeader.vue";
import ClientSidebar from "../../components/client/ClientSidebar.vue";

const router = useRouter();
const route = useRoute();
const exams = ref([]);
const loadingExams = ref(false);
const startingExam = ref(false);
const cancellingAttemptId = ref(null);
const loadingDocId = ref(null);

// ======================================================
// ABRIR DOCUMENTO DO EXAME (ENUNCIADO)
// O endpoint exige Authorization, por isso não usamos
// <a href>: descarregamos o PDF como blob e mostramo-lo
// num visualizador embutido (iframe). Assim não há
// dependência de pop-ups nem de nova janela.
// ======================================================
const docPreview = ref(null);

const openDocument = async (exam) => {

    if (!exam?.document_url || loadingDocId.value) {
        return;
    }

    loadingDocId.value = exam.id;
    errorMessage.value = "";

    try {
        // O axios já tem baseURL com /api e o
        // document_url vem como caminho completo
        // (/api/...). Sem remover o prefixo o pedido
        // ficaria /api/api/... e daria 404.
        const endpoint = exam.document_url.replace(/^\/api/, "");

        const response = await api.get(
            endpoint,
            {
                responseType: "blob",

                headers: {
                    // O interceptor escolhe o token pelo prefixo da
                    // URL e esta rota não está nas clientRoutes,
                    // por isso enviamos o token de estudante aqui.
                    Authorization:
                        `Bearer ${
                            localStorage.getItem("client_token")
                        }`
                }
            }
        );

        const blob = new Blob(
            [response.data],
            { type: "application/pdf" }
        );

        docPreview.value = {
            url: URL.createObjectURL(blob),
            title: exam.title
        };

    } catch (error) {
        console.error("Erro ao abrir documento:", error);

        errorMessage.value =
            error.response?.data?.message ||
            "Não foi possível abrir o documento do exame.";

    } finally {
        loadingDocId.value = null;
    }
};

const closeDocPreview = () => {
    if (docPreview.value) {
        URL.revokeObjectURL(docPreview.value.url);
        docPreview.value = null;
    }
};

const errorMessage = ref("");
const successMessage = ref("");

/*
|--------------------------------------------------------------------------
| Carregar exames publicados + catálogo de filtros
|--------------------------------------------------------------------------
*/
const loadExams = async () => {
    loadingExams.value = true;
    errorMessage.value = "";
    successMessage.value = "";

    try {
        const response = await api.get("/exams/published");

        exams.value =
            response.data.exams ||
            response.data.data ||
            response.data ||
            [];
    } catch (error) {
        console.error("Erro ao carregar exames:", error);

        exams.value = [];

        errorMessage.value =
            error.response?.data?.message ||
            "Não foi possível carregar os exames.";
    } finally {
        loadingExams.value = false;
    }
};

/*
|--------------------------------------------------------------------------
| Iniciar exame
|--------------------------------------------------------------------------
*/
const startExam = async (exam) => {
    if (!exam?.id) {
        return;
    }

    const confirmed = window.confirm(
        `Deseja iniciar o exame "${exam.title}"?`
    );

    if (!confirmed) {
        return;
    }

    startingExam.value = true;
    errorMessage.value = "";
    successMessage.value = "";

    try {
        const response = await api.post(
            `/exam-attempts/exam/${exam.id}/start`
        );

        const attempt =
            response.data.attempt ||
            response.data.examAttempt ||
            response.data.data ||
            response.data;

        if (!attempt?.id) {
            throw new Error(
                "A API não devolveu o ID da tentativa."
            );
        }

        successMessage.value = "Exame iniciado com sucesso.";

        /*
         * Ir diretamente para a tela de realização.
         */
        router.push({
            name: "ClientExamRunner",
            params: {
                attemptId: attempt.id
            }
        });
    } catch (error) {
        console.error("Erro ao iniciar exame:", error);

        // A primeira tentativa e gratuita; ao iniciar outra, o
        // servidor pede a subscricao. O bloqueio fica aqui, no
        // clique de iniciar, e nao nas outras paginas do painel.
        if (error.response?.data?.code === "subscription_required") {
            const goToPlans = window.confirm(
                (error.response?.data?.message ||
                    "Ja usou a tentativa gratuita de exame.") +
                "\n\nVer os planos de subscricao agora?"
            );

            if (goToPlans) {
                router.push({
                    name: "ClientSubscription",
                    query: { blocked: "1" }
                });
            }

            return;
        }

        errorMessage.value =
            error.response?.data?.message ||
            "Não foi possível iniciar o exame.";
    } finally {
        startingExam.value = false;
    }
};

/*
|--------------------------------------------------------------------------
| Cancelar tentativa em curso
|--------------------------------------------------------------------------
| Uma tentativa em curso impede iniciar outra do mesmo
| exame. Cancelar liberta o exame sem esperar o tempo
| terminar; as respostas dadas são descartadas.
|--------------------------------------------------------------------------
*/
const cancelAttempt = async (attempt) => {
    if (!attempt?.id || cancellingAttemptId.value) {
        return;
    }

    const title = attempt.exam?.title || "este exame";

    // Uma tentativa já terminada (submetida ou de tempo
    // esgotado) tem resultado guardado: cancelar apaga-o.
    const finished = attempt.status !== "in_progress";

    const confirmed = window.confirm(
        `Cancelar a tentativa de "${title}"?\n\n` +
        (finished
            ? "O resultado desta tentativa será apagado: as respostas " +
              "e a nota desaparecem do histórico e dos resultados. " +
              "O exame fica disponível para iniciar de novo."
            : "As respostas dadas serão descartadas e o exame ficará " +
              "disponível para iniciar de novo.")
    );

    if (!confirmed) {
        return;
    }

    cancellingAttemptId.value = attempt.id;
    errorMessage.value = "";
    successMessage.value = "";

    try {
        await api.patch(
            `/exam-attempts/${attempt.id}/cancel`
        );

        successMessage.value = finished
            ? "Tentativa cancelada. O resultado foi apagado e o exame já pode ser iniciado de novo."
            : "Exame cancelado. Já pode iniciar outro exame.";

        await loadAttempts();
    } catch (error) {
        console.error("Erro ao cancelar exame:", error);

        errorMessage.value =
            error.response?.data?.message ||
            "Não foi possível cancelar o exame.";
    } finally {
        cancellingAttemptId.value = null;
    }
};

/*
|--------------------------------------------------------------------------
| Formatação
|--------------------------------------------------------------------------
*/
const formatDuration = (minutes) => {
    if (!minutes) {
        return "Sem limite definido";
    }

    if (minutes < 60) {
        return `${minutes} minutos`;
    }

    const hours = Math.floor(minutes / 60);
    const remainingMinutes = minutes % 60;

    if (remainingMinutes === 0) {
        return hours === 1
            ? "1 hora"
            : `${hours} horas`;
    }

    return `${hours}h ${remainingMinutes}min`;
};

const examTypeLabel = (type) => {
    const labels = {
        admission: "Exame de Admissão",
        mock: "Simulado",
        practice: "Prática"
    };

    return labels[type] || type || "Exame";
};

/*
|--------------------------------------------------------------------------
| Filtro por curso/disciplina (?course=...&subject=...)
|--------------------------------------------------------------------------
| Ao abrir os exames pelo botão "Estudar" de uma disciplina
| do curso, o aluno deve ver só os exames dessa disciplina.
| Sem estes parâmetros a página continua a mostrar o catálogo
| completo.
*/
const filterCourseId = ref(
    Number(route.query.course) || null
);

const filterSubjectId = ref(
    Number(route.query.subject) || null
);

const filterCourse = ref(null);

const filterUniversityId = computed(() =>
    filterCourse.value?.university_id
        ? Number(filterCourse.value.university_id)
        : null
);

const filterUniversityName = computed(
    () =>
        filterCourse.value?.university?.name ||
        filterCourse.value?.university?.short_name ||
        ""
);

const filterSubjectName = computed(() => {
    if (!filterSubjectId.value) {
        return "";
    }

    const found = exams.value.find(
        (exam) =>
            Number(exam.subject_id) === filterSubjectId.value
    );

    return found?.subject?.name || "Disciplina seleccionada";
});

const filterCourseName = computed(
    () => filterCourse.value?.name || ""
);

const hasExamFilter = computed(
    () => Boolean(filterSubjectId.value)
);

const loadFilterCourse = async () => {
    if (!filterCourseId.value) {
        filterCourse.value = null;
        return;
    }

    try {
        const response = await api.get(
            `/courses/${filterCourseId.value}`
        );

        filterCourse.value =
            response.data?.course ||
            response.data?.data ||
            response.data ||
            null;
    } catch (error) {
        console.error(
            "Erro ao carregar o curso do filtro:",
            error
        );

        filterCourse.value = null;
    }
};

/*
 * Os exames não guardam o curso, apenas a disciplina e a
 * universidade — por isso o filtro é pela disciplina
 * escolhida dentro da universidade do curso.
 */
const matchesExamFilter = (exam) => {
    if (!filterSubjectId.value) {
        return true;
    }

    if (
        Number(exam.subject_id) !== filterSubjectId.value
    ) {
        return false;
    }

    if (
        filterUniversityId.value &&
        Number(exam.university_id) !== filterUniversityId.value
    ) {
        return false;
    }

    return true;
};

const clearExamFilter = () => {
    filterSubjectId.value = null;
    filterCourseId.value = null;
    filterCourse.value = null;

    if (route.query.course || route.query.subject) {
        router.replace({
            name: "ClientExams"
        });
    }
};

/*
|--------------------------------------------------------------------------
| Exames filtrados
|--------------------------------------------------------------------------
*/
const publishedExams = computed(() => {
    return exams.value.filter((exam) => {
        return !exam.status || exam.status === "published";
    });
});

/*
 * Simulados e exames de anos anteriores vivem em painéis
 * separados: aqui ficam só os exames de admissão.
 */
const pastExams = computed(() =>
    publishedExams.value.filter(
        (exam) =>
            exam.exam_type !== "mock" &&
            matchesExamFilter(exam)
    )
);

const mockExams = computed(() =>
    publishedExams.value
        .filter((exam) =>
            exam.exam_type === "mock" &&
            matchesExamFilter(exam)
        )
        .sort((a, b) => {
            const subjectA = a.subject?.name || "";
            const subjectB = b.subject?.name || "";

            if (subjectA !== subjectB) return subjectA.localeCompare(subjectB, "pt");

            return mockNumber(a) - mockNumber(b);
        })
);

/*
|--------------------------------------------------------------------------
| Painel dos simulados
|--------------------------------------------------------------------------
*/
const view = ref(
    route.query.painel === "simulados" ? "mock" : "past"
);

const mockSubject = ref("");

const mockSubjects = computed(() => {
    const map = new Map();

    for (const exam of mockExams.value) {
        const subject = exam.subject;

        if (!subject?.id) continue;

        const entry = map.get(subject.id) || {
            id: subject.id,
            name: subject.name,
            count: 0
        };

        entry.count += 1;
        map.set(subject.id, entry);
    }

    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "pt"));
});

const filteredMockExams = computed(() =>
    mockExams.value.filter((exam) => {
        if (!mockSubject.value) return true;

        return Number(exam.subject_id) === Number(mockSubject.value);
    })
);

const mockNumber = (exam) => {
    const match = String(exam?.title || "").match(/(\d{1,2})\s*$/);

    return match ? Number(match[1]) : 0;
};

const mockLabel = (exam) => {
    const number = mockNumber(exam);

    return number ? `Simulado ${String(number).padStart(2, "0")}` : "Simulado";
};

const chooseView = (value) => {
    view.value = value;
};

/*
|--------------------------------------------------------------------------
| Histórico de tentativas
|--------------------------------------------------------------------------
*/
const attempts = ref([]);
const loadingAttempts = ref(false);

const loadAttempts = async () => {
    loadingAttempts.value = true;

    try {
        const response = await api.get(
            "/exam-attempts/my"
        );

        attempts.value =
            response.data.attempts || [];
    } catch (error) {
        console.error("Erro ao carregar tentativas:", error);

        attempts.value = [];
    } finally {
        loadingAttempts.value = false;
    }
};

const attemptStatusLabel = (status) => {
    const labels = {
        in_progress: "Em curso",
        submitted: "Submetido",
        expired: "Tempo esgotado",
        cancelled: "Cancelado"
    };

    return labels[status] || status || "—";
};

const attemptStatusClass = (status) => {
    const classes = {
        in_progress: "text-bg-warning",
        submitted: "text-bg-success",
        expired: "text-bg-danger",
        cancelled: "text-bg-secondary"
    };

    return classes[status] || "text-bg-secondary";
};

const formatDateTime = (date) => {
    if (!date) return "—";

    return new Date(date).toLocaleString("pt-MZ", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
    });
};

const openAttempt = (attempt) => {
    const name =
        attempt.status === "in_progress"
            ? "ClientExamRunner"
            : "ClientExamResult";

    router.push({
        name,
        params: { attemptId: attempt.id }
    });
};

const repeatAttempt = (attempt) => {
    if (attempt.exam) {
        startExam(attempt.exam);
    }
};

/*
|--------------------------------------------------------------------------
| Inicialização
|--------------------------------------------------------------------------
*/
onMounted(async () => {
    await Promise.all([
        loadAttempts(),
        loadExams(),
        loadFilterCourse()
    ]);
});

/*
 * A página pode ser reutilizada (ex.: voltar ao curso e
 * abrir outra disciplina sem recarregar o browser), por
 * isso o filtro acompanha os parâmetros da rota.
 */
watch(
    () => [route.query.course, route.query.subject],
    async ([course, subject]) => {
        filterCourseId.value =
            Number(course) || null;

        filterSubjectId.value =
            Number(subject) || null;

        await loadFilterCourse();
    }
);

const examQuery = ref("");
const searchField = ref(null);
const normalizeSearch = value => String(value ?? "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const searchWords = computed(() => normalizeSearch(examQuery.value).split(" ").filter(Boolean));
const activeExams = computed(() => {
    if (view.value === "mock") return filteredMockExams.value;
    return pastExams.value;
});
const searchIndex = computed(() => activeExams.value.map(exam => ({
    exam,
    text: normalizeSearch([
        exam.title, exam.subject?.name, exam.year, exam.university?.short_name,
        exam.university?.name, exam.institution?.name, exam.institution?.short_name
    ].filter(Boolean).join(" "))
})));
const visibleExams = computed(() => {
    const words = searchWords.value;
    if (!words.length) return activeExams.value;
    return searchIndex.value
        .filter(row => words.every(word => row.text.includes(word)))
        .map(row => row.exam);
});
const clearSearch = () => {
    examQuery.value = "";
    searchField.value?.focus();
};
watch([view, () => route.query.course, () => route.query.subject, () => route.query.uz],
    () => { examQuery.value = ""; });
</script>

<template>
    <div class="client-exams-page">

        <ClientHeader />

        <div class="dashboard-layout">
            <ClientSidebar active="exams" />

            <div class="client-exams-content">

        <!-- HEADER -->
        <section class="page-header">
            <div>
                <span class="eyebrow">
                    ÁREA DO ESTUDANTE
                </span>

                <h1>
                    Meus Exames
                </h1>

                <p>
                    Consulte os exames disponíveis e inicie a sua preparação.
                </p>
            </div>

            <div class="header-icon">
                <i class="bi bi-journal-check"></i>
            </div>
        </section>

        <!-- PAINÉIS: EXAMES ANTERIORES / SIMULADOS -->
        <div class="exam-toolbar">
            <div class="panel-switch" role="tablist" aria-label="Exames anteriores ou simulados">
                <button
                    type="button"
                    role="tab"
                    class="panel-tab"
                    :class="{ active: view === 'past' }"
                    :aria-selected="view === 'past'"
                    @click="chooseView('past')"
                >
                    <i class="bi bi-archive me-1"></i>
                    Exames anteriores
                    <span class="tab-count">{{ pastExams.length }}</span>
                </button>

                <button
                    type="button"
                    role="tab"
                    class="panel-tab"
                    :class="{ active: view === 'mock' }"
                    :aria-selected="view === 'mock'"
                    @click="chooseView('mock')"
                >
                    <i class="bi bi-lightning-charge me-1"></i>
                    Simulados
                    <span class="tab-count">{{ mockExams.length }}</span>
                </button>
            </div>
            <div class="exam-finder" role="search" aria-label="Procurar no separador actual">
                <i class="bi bi-search" aria-hidden="true"></i>
                <input id="mz-exam-search" ref="searchField" v-model="examQuery"
                    type="search" autocomplete="off" enterkeyhint="search"
                    aria-label="Pesquisar por exame, disciplina, instituição ou ano"
                    placeholder="Pesquisar exame, disciplina ou ano"
                    @keydown.esc="clearSearch" />
                <button v-if="examQuery" type="button" aria-label="Limpar pesquisa" @click="clearSearch">
                    <i class="bi bi-x-lg" aria-hidden="true"></i>
                </button>
                <span class="visually-hidden" role="status" aria-live="polite">{{ searchWords.length ? visibleExams.length + ' resultados' : '' }}</span>
            </div>
        </div>

        <!-- FILTRO ACTIVO (DISCIPLINA DO CURSO) -->
        <div
            v-if="hasExamFilter"
            class="active-filter"
        >
            <div class="active-filter-info">
                <i class="bi bi-funnel-fill"></i>

                <span>
                    A mostrar apenas
                    <strong>{{ filterSubjectName }}</strong>

                    <template v-if="filterCourseName">
                        · {{ filterCourseName }}
                    </template>

                    <template v-if="filterUniversityName">
                        ({{ filterUniversityName }})
                    </template>
                </span>
            </div>

            <button
                type="button"
                class="active-filter-clear"
                @click="clearExamFilter"
            >
                <i class="bi bi-x-circle me-1"></i>
                Ver todos os exames
            </button>
        </div>

        <!-- MENSAGEM DE ERRO -->
        <div
            v-if="errorMessage"
            class="alert alert-danger alert-dismissible fade show"
            role="alert"
        >
            <i class="bi bi-exclamation-triangle me-2"></i>

            {{ errorMessage }}

            <button
                type="button"
                class="btn-close"
                @click="errorMessage = ''"
            ></button>
        </div>

        <!-- MENSAGEM DE SUCESSO -->
        <div
            v-if="successMessage"
            class="alert alert-success alert-dismissible fade show"
            role="alert"
        >
            <i class="bi bi-check-circle me-2"></i>

            {{ successMessage }}

            <button
                type="button"
                class="btn-close"
                @click="successMessage = ''"
            ></button>
        </div>

        <!-- HISTÓRICO DE TENTATIVAS -->
        <section class="mt-4">
            <div class="d-flex justify-content-between align-items-center mb-3">
                <h5 class="fw-bold mb-0">
                    <i class="bi bi-clock-history me-2"></i>
                    As minhas tentativas
                </h5>

                <span class="badge text-bg-light border">
                    {{ attempts.length }} tentativa(s)
                </span>
            </div>

            <div
                v-if="loadingAttempts"
                class="text-center py-4"
            >
                <div class="spinner-border text-primary"></div>
            </div>

            <div
                v-else-if="attempts.length === 0"
                class="text-muted py-3"
            >
                Ainda não realizou nenhum exame.
            </div>

            <div v-else class="card border-0 shadow-sm">
                <ul class="list-group list-group-flush">
                    <li
                        v-for="attempt in attempts"
                        :key="attempt.id"
                        class="list-group-item d-flex justify-content-between align-items-center flex-wrap gap-2 py-2"
                    >
                        <div>
                            <div class="fw-semibold">
                                {{ attempt.exam?.title || "Exame" }}
                                <span class="text-muted fw-normal">
                                    ({{ attempt.exam?.year }})
                                </span>
                            </div>

                            <div class="text-muted small">
                                <i class="bi bi-calendar-event me-1"></i>
                                {{ formatDateTime(attempt.started_at) }}

                                <template v-if="attempt.status !== 'in_progress'">
                                    · {{ attempt.correct_answers }}/{{ attempt.total_questions }} corretas
                                    · {{ Number(attempt.percentage || 0) }}%
                                </template>
                            </div>

                            <div
                                v-if="attempt.status === 'in_progress'"
                                class="text-warning-emphasis small mt-1"
                            >
                                <i class="bi bi-info-circle me-1"></i>
                                Tentativa em curso. Cancele-a se quiser desistir;
                                as respostas dadas serão descartadas.
                            </div>
                        </div>

                        <div class="d-flex align-items-center gap-2">
                            <span
                                class="badge"
                                :class="attemptStatusClass(attempt.status)"
                            >
                                {{ attemptStatusLabel(attempt.status) }}
                            </span>

                            <button
                                type="button"
                                class="btn btn-sm btn-outline-primary"
                                @click="openAttempt(attempt)"
                            >
                                <template v-if="attempt.status === 'in_progress'">
                                    <i class="bi bi-play-circle me-1"></i>
                                    Continuar
                                </template>

                                <template v-else>
                                    <i class="bi bi-clipboard-check me-1"></i>
                                    Ver resultado
                                </template>
                            </button>

                            <button
                                type="button"
                                class="btn btn-sm btn-outline-danger"
                                :disabled="cancellingAttemptId === attempt.id"
                                @click="cancelAttempt(attempt)"
                            >
                                <span
                                    v-if="cancellingAttemptId === attempt.id"
                                    class="spinner-border spinner-border-sm me-1"
                                ></span>

                                <i
                                    v-else
                                    class="bi bi-x-circle me-1"
                                ></i>

                                {{
                                    cancellingAttemptId === attempt.id
                                        ? "A cancelar..."
                                        : "Cancelar"
                                }}
                            </button>

                            <button
                                v-if="attempt.status !== 'in_progress' && attempt.exam"
                                type="button"
                                class="btn btn-sm btn-outline-secondary"
                                :disabled="startingExam"
                                @click="repeatAttempt(attempt)"
                            >
                                <i class="bi bi-arrow-repeat me-1"></i>
                                Repetir
                            </button>
                        </div>
                    </li>
                </ul>
            </div>
        </section>

        <template v-if="view === 'past'">

        <!-- LOADING EXAMES -->
        <div
            v-if="loadingExams"
            class="loading-state"
        >
            <div
                class="spinner-border"
                role="status"
            ></div>

            <p>
                A carregar exames...
            </p>
        </div>

        <!-- NENHUM EXAME -->
        <div v-else-if="searchWords.length && !visibleExams.length" class="empty-state">
            <h3>Nenhum resultado para esta pesquisa</h3>
            <button type="button" class="btn btn-link" @click="clearSearch">Limpar pesquisa</button>
        </div>
        <div
            v-else-if="pastExams.length === 0"
            class="empty-state"
        >
            <div class="empty-icon">
                <i class="bi bi-file-earmark-x"></i>
            </div>

            <h3>
                Nenhum exame disponível
            </h3>

            <p v-if="hasExamFilter">
                Ainda não há exames publicados para
                {{ filterSubjectName }}
                <template v-if="filterUniversityName">
                    — {{ filterUniversityName }}
                </template>.

                Use "Ver todos os exames" para consultar o
                catálogo completo.
            </p>

            <p v-else>
                Ainda não há exames de anos anteriores publicados.
            </p>
        </div>

        <!-- EXAMES -->
        <section
            v-else
            class="exams-section"
        >

            <div class="section-heading">
                <div>
                    <span>
                        EXAMES DISPONÍVEIS
                    </span>

                    <h2>
                        Prepare-se para o seu exame
                    </h2>
                </div>

                <div class="exam-counter">
                    {{ visibleExams.length }}
                    exame(s)
                </div>
            </div>

            <div class="row g-3">

                <div
                    v-for="exam in visibleExams"
                    :key="exam.id"
                    class="col-md-6 col-xl-3"
                >

                    <article class="exam-card">

                        <!-- CARD TOPO -->
                        <div class="exam-card-top">

                            <div class="exam-icon">
                                <i class="bi bi-file-earmark-text"></i>
                            </div>

                            <span class="status-badge">
                                Disponível
                            </span>

                        </div>

                        <!-- TÍTULO -->
                        <div class="exam-body">

                            <div class="exam-type">
                                {{ examTypeLabel(exam.exam_type) }}
                            </div>

                            <h3>
                                {{ exam.title }}
                            </h3>

                            <p
                                v-if="exam.description"
                                class="description"
                            >
                                {{ exam.description }}
                            </p>

                            <div class="exam-info">

                                <div class="info-item">
                                    <i class="bi bi-calendar3"></i>

                                    <span>
                                        Ano:
                                        <strong>
                                            {{ exam.year }}
                                        </strong>
                                    </span>
                                </div>

                                <div class="info-item">
                                    <i class="bi bi-clock"></i>

                                    <span>
                                        Duração:
                                        <strong>
                                            {{ formatDuration(exam.duration_minutes) }}
                                        </strong>
                                    </span>
                                </div>

                                <div class="info-item">
                                    <i class="bi bi-list-ol"></i>

                                    <span>
                                        Questões:
                                        <strong>
                                            {{ exam.total_questions || 0 }}
                                        </strong>
                                    </span>
                                </div>

                                <div class="info-item">
                                    <i class="bi bi-award"></i>

                                    <span>
                                        Cotação:
                                        <strong>
                                            {{ exam.total_marks || 0 }}
                                        </strong>
                                    </span>
                                </div>

                            </div>

                        </div>

                        <!-- CARD FOOTER -->
                        <div class="exam-footer">

                            <button
                                v-if="exam.document_url"
                                type="button"
                                class="btn-doc"
                                :disabled="loadingDocId === exam.id"
                                @click="openDocument(exam)"
                            >

                                <span
                                    v-if="loadingDocId === exam.id"
                                    class="spinner-border spinner-border-sm me-2"
                                ></span>

                                <i
                                    v-else
                                    class="bi bi-file-earmark-pdf me-2"
                                ></i>

                                {{
                                    loadingDocId === exam.id
                                        ? "A abrir..."
                                        : "Ver documento"
                                }}
                            </button>

                            <button
                                type="button"
                                class="btn-start"
                                :disabled="startingExam"
                                @click="startExam(exam)"
                            >
                                <span
                                    v-if="startingExam"
                                    class="spinner-border spinner-border-sm me-2"
                                ></span>

                                <i
                                    v-else
                                    class="bi bi-play-circle me-2"
                                ></i>

                                {{
                                    startingExam
                                        ? "A iniciar..."
                                        : "Iniciar exame"
                                }}
                            </button>

                        </div>

                    </article>

                </div>

            </div>

        </section>

        </template>

        <!-- ============================================== -->
        <!-- PAINEL DOS SIMULADOS                           -->
        <!-- ============================================== -->
        <template v-else>

            <section class="mock-intro">
                <div>
                    <span class="eyebrow">SIMULADOS</span>

                    <h2>Provas montadas a partir de exames de anos anteriores</h2>

                    <p>
                        Cada simulado junta 40 questões de anos diferentes da UEM,
                        no mesmo formato do exame de admissão: 90 minutos e correcção no fim.
                    </p>
                </div>

                <div class="mock-total">
                    {{ mockExams.length }}
                    <span>simulados</span>
                </div>
            </section>

            <section class="filter-panel mock-filters">
                <div class="filter-row">
                    <span class="filter-label">Disciplina</span>

                    <div class="filter-chips">
                        <button
                            type="button"
                            class="chip"
                            :class="{ active: !mockSubject }"
                            @click="mockSubject = ''"
                        >
                            Todas as disciplinas
                        </button>

                        <button
                            v-for="subject in mockSubjects"
                            :key="subject.id"
                            type="button"
                            class="chip"
                            :class="{ active: Number(mockSubject) === subject.id }"
                            @click="mockSubject = Number(mockSubject) === subject.id ? '' : subject.id"
                        >
                            {{ subject.name }}
                            <span class="chip-count">{{ subject.count }}</span>
                        </button>
                    </div>
                </div>

                <div class="filter-footer">
                    <span>
                        {{ visibleExams.length }} simulado(s) disponível(is)
                    </span>

                    <button type="button" class="clear-button" @click="mockSubject = ''">
                        <i class="bi bi-arrow-counterclockwise me-1"></i>
                        Limpar filtro
                    </button>
                </div>
            </section>

            <div v-if="loadingExams" class="loading-state">
                <div class="spinner-border" role="status"></div>
                <p>A carregar simulados...</p>
            </div>

            <div v-else-if="searchWords.length && !visibleExams.length" class="empty-state">
                <h3>Nenhum resultado para esta pesquisa</h3>
                <button type="button" class="btn btn-link" @click="clearSearch">Limpar pesquisa</button>
            </div>
            <div v-else-if="filteredMockExams.length === 0" class="empty-state">
                <div class="empty-icon">
                    <i class="bi bi-file-earmark-x"></i>
                </div>

                <h3>Nenhum simulado disponível</h3>

                <p>
                    Ainda não há simulados publicados para esta disciplina.
                </p>
            </div>

            <section v-else class="mock-grid">
                <div class="row g-3">
                    <div
                        v-for="exam in visibleExams"
                        :key="exam.id"
                        class="col-12 col-md-6 col-xl-4"
                    >
                        <article class="mock-card">
                            <div class="mock-card-top">
                                <span class="mock-subject">
                                    {{ exam.subject?.name || "Simulado" }}
                                </span>

                                <span class="mock-badge">
                                    {{ mockLabel(exam) }}
                                </span>
                            </div>

                            <h3>{{ exam.title }}</h3>

                            <div class="mock-meta">
                                <span>
                                    <i class="bi bi-list-ol"></i>
                                    {{ exam.total_questions || 0 }} questões
                                </span>

                                <span>
                                    <i class="bi bi-clock"></i>
                                    {{ formatDuration(exam.duration_minutes) }}
                                </span>

                                <span>
                                    <i class="bi bi-shuffle"></i>
                                    Vários anos
                                </span>
                            </div>

                            <button
                                type="button"
                                class="btn-start mock-start"
                                :disabled="startingExam"
                                @click="startExam(exam)"
                            >
                                <span
                                    v-if="startingExam"
                                    class="spinner-border spinner-border-sm me-2"
                                ></span>

                                <i v-else class="bi bi-play-circle me-2"></i>

                                Iniciar simulado
                            </button>
                        </article>
                    </div>
                </div>
            </section>

        </template>

        <!-- ============================================== -->
        <!-- VISUALIZADOR DO DOCUMENTO DO EXAME             -->
        <!-- ============================================== -->
        <div
            v-if="docPreview"
            class="doc-overlay"
            @click.self="closeDocPreview"
        >
            <div class="doc-viewer">

                <div class="doc-viewer-header">
                    <span class="doc-viewer-title">
                        <i
                            class="bi bi-file-earmark-pdf me-2"
                        ></i>

                        {{ docPreview.title }}
                    </span>

                    <span class="doc-viewer-actions">
                        <a
                            :href="docPreview.url"
                            download="documento.pdf"
                            class="doc-viewer-download"
                        >
                            <i class="bi bi-download me-1"></i>
                            Descarregar
                        </a>

                        <button
                            type="button"
                            class="doc-viewer-close"
                            @click="closeDocPreview"
                        >
                            <i class="bi bi-x-lg me-1"></i>
                            Fechar
                        </button>
                    </span>
                </div>

                <iframe
                    :src="docPreview.url"
                    class="doc-frame"
                    title="Documento do exame"
                ></iframe>

            </div>
        </div>

            </div>
        </div>
    </div>
</template>

<style scoped>
.exam-toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px 24px;
    margin: 18px 0 14px;
}
#app .client-exams-page .exam-toolbar .panel-switch { margin-top: 0; }
.exam-finder {
    display: flex;
    align-items: center;
    flex: 1 1 305px;
    min-width: 0;
    max-width: 520px;
    min-height: 48px;
    padding: 0 6px 0 15px;
    gap: 10px;
    color: #27647b;
    background: #fff;
    border: 1px solid #cedfe6;
    border-radius: 14px;
}
.exam-finder:focus-within {
    border-color: #21637a;
    box-shadow: 0 0 0 3px rgba(33,99,122,.14);
}
.exam-finder input {
    flex: 1;
    min-width: 0;
    width: 100%;
    padding: 0;
    height: 46px;
    border: 0;
    outline: none;
    background: transparent;
    color: #193950;
    font: inherit;
    font-size: 16px;
}
.exam-finder input::placeholder { color: #58717d; }
.exam-finder input::-webkit-search-cancel-button { display: none; }
.exam-finder button {
    border: 0;
    border-radius: 50%;
    color: inherit;
    background: #edf6f9;
    width: 40px;
    height: 40px;
    flex-shrink: 0;
}
@media (max-width: 960px) {
    .exam-toolbar { flex-direction: column; align-items: stretch; }
    .exam-finder { flex: none; max-width: none; }
}

.client-exams-page {
    min-height: 100vh;
    background:
        linear-gradient(
            135deg,
            #f8fafc 0%,
            #eaf4f8 100%
        );
}

.dashboard-layout {
    display: flex;
    align-items: flex-start;
}

.client-exams-content {
    flex: 1;
    min-width: 0;
    padding: 30px;
}

/* HEADER */

.page-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 18px;
    margin-bottom: 22px;
    padding: 22px 25px;
    border-radius: 18px;
    color: white;
    background:
        linear-gradient(
            135deg,
            #2d607e,
            #234d68
        );
    box-shadow: 0 15px 35px rgba(45, 96, 126, 0.18);
}

.eyebrow {
    display: block;
    margin-bottom: 8px;
    font-size: 12px;
    font-weight: 700;
    letter-spacing: 2px;
    opacity: 0.85;
}

.page-header h1 {
    margin: 0 0 7px;
    font-size: 28px;
    font-weight: 800;
}

.page-header p {
    max-width: 600px;
    margin: 0;
    font-size: .9rem;
    line-height: 1.5;
    opacity: 0.9;
}

.header-icon {
    display: flex;
    justify-content: center;
    align-items: center;
    min-width: 70px;
    height: 70px;
    border-radius: 18px;
    background: rgba(255, 255, 255, 0.14);
    font-size: 32px;
}

/* FILTER */

/* FILTRO ACTIVO */

.active-filter {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-top: 16px;
    padding: 12px 16px;
    border: 1px solid #cfe7e1;
    border-radius: 12px;
    background: #eef9f6;
}

.active-filter-info {
    display: flex;
    align-items: center;
    gap: 8px;
    color: #1d5f57;
    font-size: .8rem;
}

.active-filter-info i {
    color: #319c8e;
}

.active-filter-info strong {
    font-weight: 800;
}

.active-filter-clear {
    border: 0;
    border-radius: 8px;
    padding: 7px 12px;
    color: #fff;
    background: #319c8e;
    font-size: .74rem;
    font-weight: 700;
}

.active-filter-clear:hover {
    background: #27877a;
}

.filter-panel {
    margin-bottom: 26px;
    padding: 18px 20px;
    border: 1px solid #e5edf3;
    border-radius: 16px;
    background: #fff;
    box-shadow: 0 8px 25px rgba(15, 23, 42, 0.05);
}

.filter-row {
    display: grid;
    grid-template-columns: 110px 1fr;
    gap: 12px;
    padding: 10px 0;
    border-bottom: 1px solid #f1f5f8;
}

.filter-row:last-of-type {
    border-bottom: 0;
}

.filter-label {
    padding-top: 5px;
    color: #46627a;
    font-size: .76rem;
    font-weight: 750;
}

.filter-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 7px;
}

.chip {
    display: inline-flex;
    align-items: center;
    border: 1px solid #dfe9f0;
    border-radius: 999px;
    padding: 5px 12px;
    color: #5b7285;
    background: #fff;
    font-size: .72rem;
    font-weight: 600;
    transition: 0.15s ease;
}

.chip:hover {
    border-color: #9cc9c2;
    color: #1d5f57;
}

.chip.active {
    border-color: #319c8e;
    color: #fff;
    background: #319c8e;
}

.filter-footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-top: 8px;
    padding-top: 12px;
    border-top: 1px solid #f1f5f8;
    color: #8a9dae;
    font-size: .74rem;
}

.clear-button {
    border: 0;
    color: #2d607e;
    background: transparent;
    font-size: .74rem;
    font-weight: 700;
}

@media (max-width: 768px) {
    .filter-row {
        grid-template-columns: 1fr;
    }

    .filter-label {
        padding-top: 0;
    }
}

/* SECTION */

.section-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 17px;
}

.section-heading span {
    color: #2d607e;
    font-size: 12px;
    font-weight: 800;
    letter-spacing: 1.5px;
}

.section-heading h2 {
    margin: 5px 0 0;
    color: #172033;
    font-size: 21px;
    font-weight: 800;
}

.exam-counter {
    padding: 7px 11px;
    border-radius: 50px;
    background: #eaf4f8;
    color: #2d607e;
    font-weight: 700;
}

/* EXAM CARD */

/* ===================================================== */
/* PAINÉIS: EXAMES ANTERIORES / SIMULADOS                */
/* ===================================================== */

.panel-switch {
    display: inline-flex;
    gap: 4px;
    margin-top: 18px;
    padding: 4px;
    border: 1px solid #e5e7eb;
    border-radius: 12px;
    background: #f4f7fa;
}

.panel-tab {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 9px 16px;
    border: 0;
    border-radius: 9px;
    background: transparent;
    color: #56687a;
    font-size: 13px;
    font-weight: 700;
    transition: all 0.15s ease;
}

.panel-tab:hover {
    color: #17475f;
}

.panel-tab.active {
    background: #ffffff;
    color: #17475f;
    box-shadow: 0 2px 8px rgba(15, 23, 42, 0.08);
}

.tab-count {
    min-width: 22px;
    padding: 1px 6px;
    border-radius: 20px;
    background: #e2eef5;
    color: #2d607e;
    font-size: 11px;
    font-weight: 800;
    text-align: center;
}

.panel-tab.active .tab-count {
    background: #17475f;
    color: #ffffff;
}

.mock-intro {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 18px;
    margin-top: 18px;
    padding: 22px;
    border: 1px solid #d9e8f0;
    border-radius: 16px;
    background: linear-gradient(135deg, #eef7fb 0%, #ffffff 70%);
}

.mock-intro .eyebrow {
    display: block;
    margin-bottom: 6px;
    color: #2d607e;
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.08em;
}

.mock-intro h2 {
    margin: 0 0 7px;
    color: #172033;
    font-size: 21px;
    font-weight: 800;
    line-height: 1.3;
}

.mock-intro p {
    max-width: 640px;
    margin: 0;
    color: #5b6b7c;
    font-size: 13.5px;
    line-height: 1.55;
}

.mock-total {
    flex: 0 0 auto;
    color: #17475f;
    font-size: 30px;
    font-weight: 800;
    line-height: 1;
    text-align: right;
}

.mock-total span {
    display: block;
    margin-top: 4px;
    color: #6b7c8d;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
}

.mock-filters {
    margin-top: 16px;
}

.chip-count {
    margin-left: 5px;
    padding: 1px 6px;
    border-radius: 20px;
    background: #eef2f6;
    color: #55687a;
    font-size: 10px;
    font-weight: 800;
}

.chip.active .chip-count {
    background: rgba(255, 255, 255, 0.28);
    color: #ffffff;
}

.mock-grid {
    margin-top: 18px;
}

.mock-card {
    display: flex;
    flex-direction: column;
    height: 100%;
    padding: 16px;
    border: 1px solid #e5e7eb;
    border-radius: 15px;
    background: #ffffff;
    box-shadow: 0 7px 20px rgba(15, 23, 42, 0.05);
    transition:
        transform 0.25s ease,
        box-shadow 0.25s ease;
}

.mock-card:hover {
    transform: translateY(-3px);
    box-shadow: 0 14px 28px rgba(15, 23, 42, 0.09);
}

.mock-card-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 10px;
}

.mock-subject {
    padding: 4px 10px;
    border-radius: 20px;
    background: #eaf4f8;
    color: #2d607e;
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.03em;
    text-transform: uppercase;
}

.mock-badge {
    color: #8496a6;
    font-size: 11px;
    font-weight: 700;
}

.mock-card h3 {
    margin: 0 0 10px;
    color: #172033;
    font-size: 16px;
    font-weight: 800;
    line-height: 1.35;
}

.mock-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 14px;
    margin-bottom: 14px;
    color: #64748b;
    font-size: 12px;
}

.mock-meta i {
    margin-right: 4px;
    color: #2d607e;
}

.mock-start {
    margin-top: auto;
    width: 100%;
}

.exam-card {
    height: 100%;
    overflow: hidden;
    border: 1px solid #e5e7eb;
    border-radius: 15px;
    background: white;
    box-shadow: 0 7px 20px rgba(15, 23, 42, 0.05);
    transition:
        transform 0.25s ease,
        box-shadow 0.25s ease;
}

.exam-card:hover {
    transform: translateY(-3px);
    box-shadow: 0 14px 28px rgba(15, 23, 42, 0.09);
}

.exam-card-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 14px 15px 0;
}

.exam-icon {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    border-radius: 12px;
    background: #eaf4f8;
    color: #2d607e;
    font-size: 21px;
}

.status-badge {
    padding: 5px 9px;
    border-radius: 50px;
    background: #e9f8ef;
    color: #198754;
    font-size: 11px;
    font-weight: 700;
}

.exam-body {
    padding: 14px 15px;
}

.exam-type {
    margin-bottom: 5px;
    color: #64748b;
    font-size: 10px;
    font-weight: 700;
    text-transform: uppercase;
}

.exam-body h3 {
    min-height: 44px;
    margin: 0 0 7px;
    color: #172033;
    font-size: 17px;
    font-weight: 800;
    line-height: 1.35;
}

.description {
    min-height: 36px;
    margin-bottom: 13px;
    color: #64748b;
    font-size: 12px;
    line-height: 1.5;

    display: -webkit-box;
    -webkit-line-clamp:2;
    -webkit-box-orient: vertical;
    overflow: hidden;
}

.exam-info {
    display: grid;
    gap: 7px;
}

.info-item {
    display: flex;
    align-items: center;
    gap: 7px;
    color: #64748b;
    font-size: 12px;
}

.info-item i {
    width: 20px;
    color: #2d607e;
}

.info-item strong {
    color: #334155;
}

/* FOOTER */

.exam-footer {
    display: flex;
    flex-direction: column;
    gap: 7px;
    padding: 0 15px 15px;
}

.btn-doc {
    width: 100%;
    min-height: 37px;
    border: 1.5px solid #2d607e;
    border-radius: 9px;
    background: transparent;
    color: #2d607e;
    font-weight: 700;
    transition: 0.2s ease;
}

.btn-doc:hover:not(:disabled) {
    background: #2d607e;
    color: white;
    transform: translateY(-1px);
}

.btn-doc:disabled {
    cursor: not-allowed;
    opacity: 0.7;
}

.btn-start {
    width: 100%;
    min-height: 39px;
    border: 0;
    border-radius: 9px;
    background: #2d607e;
    color: white;
    font-weight: 700;
    transition: 0.2s ease;
}

.btn-start:hover:not(:disabled) {
    background: #234d68;
    transform: translateY(-1px);
}

.btn-start:disabled {
    cursor: not-allowed;
    opacity: 0.7;
}

/* EMPTY */

.empty-state {
    padding: 70px 20px;
    text-align: center;
    border: 1px dashed #cbd5e1;
    border-radius: 20px;
    background: white;
}

.empty-icon {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 80px;
    height: 80px;
    margin: 0 auto 20px;
    border-radius: 50%;
    background: #eaf4f8;
    color: #2d607e;
    font-size: 32px;
}

.empty-state h3 {
    margin-bottom: 8px;
    color: #1e293b;
    font-weight: 800;
}

.empty-state p {
    margin: 0;
    color: #64748b;
}

/* LOADING */

.loading-state {
    padding: 70px 20px;
    text-align: center;
}

.loading-state .spinner-border {
    width: 3rem;
    height: 3rem;
    color: #2d607e;
}

.loading-state p {
    margin-top: 15px;
    color: #64748b;
}

/* RESPONSIVE */

/* ======================================================
   VISUALIZADOR DO DOCUMENTO DO EXAME
   ====================================================== */
.doc-overlay {
    position: fixed;
    inset: 0;
    background: rgba(15, 23, 42, 0.78);
    z-index: 1080;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 20px;
}

.doc-viewer {
    width: min(1000px, 100%);
    height: min(92vh, 1100px);
    background: #fff;
    border-radius: 14px;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.35);
}

.doc-viewer-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 16px;
    background: #172033;
    color: #fff;
}

.doc-viewer-title {
    font-weight: 600;
    font-size: 14px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.doc-viewer-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
}

.doc-viewer-download {
    display: inline-flex;
    align-items: center;
    padding: 7px 14px;
    border-radius: 8px;
    background: #2d607e;
    color: #fff;
    font-size: 13px;
    font-weight: 600;
    text-decoration: none;
}

.doc-viewer-download:hover {
    background: #234d68;
    color: #fff;
}

.doc-viewer-close {
    border: 0;
    background: rgba(255, 255, 255, 0.14);
    color: #fff;
    border-radius: 8px;
    padding: 7px 14px;
    font-size: 13px;
    cursor: pointer;
    flex-shrink: 0;
}

.doc-viewer-close:hover {
    background: rgba(255, 255, 255, 0.26);
}

.doc-frame {
    border: 0;
    width: 100%;
    flex: 1;
    background: #525659;
}

@media (max-width: 992px) {
    .dashboard-layout {
        flex-direction: column;
    }
}

@media (max-width: 768px) {
    .client-exams-page {
        padding: 0;
    }

    .client-exams-content {
        padding: 18px;
    }

    .page-header {
        padding: 19px;
    }

    .page-header h1 {
        font-size: 27px;
    }

    .header-icon {
        display: none;
    }

    .filter-card {
        align-items: flex-start;
    }

    .section-heading {
        align-items: flex-start;
        flex-direction: column;
    }
}
</style>
