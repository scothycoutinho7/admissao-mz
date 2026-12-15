<template>

    <div class="exam-page">

        <!-- ================================================= -->
        <!-- LOADING -->
        <!-- ================================================= -->

        <div
            v-if="loading"
            class="text-center py-5"
        >

            <div
                class="spinner-border text-primary mb-3"
            ></div>

            <p class="text-muted mb-0">
                A preparar o exame...
            </p>

        </div>


        <!-- ================================================= -->
        <!-- ERROR -->
        <!-- ================================================= -->

        <div
            v-else-if="error"
            class="container py-5"
        >

            <div class="alert alert-danger shadow-sm">

                <div class="d-flex gap-3">

                    <i
                        class="bi bi-exclamation-triangle-fill fs-4"
                    ></i>

                    <div>

                        <h5 class="fw-bold">
                            Não foi possível carregar o exame
                        </h5>

                        <p class="mb-3">
                            {{ error }}
                        </p>

                        <button
                            class="btn btn-outline-danger"
                            @click="goBack"
                        >
                            <i class="bi bi-arrow-left me-1"></i>
                            Voltar
                        </button>

                    </div>

                </div>

            </div>

        </div>


        <!-- ================================================= -->
        <!-- EXAME -->
        <!-- ================================================= -->

        <template v-else-if="attempt && questions.length">

            <!-- ============================================= -->
            <!-- HEADER FIXO -->
            <!-- ============================================= -->

            <div class="exam-header">
                <div class="container-fluid px-3 px-lg-4">
                    <div
                        class="d-flex flex-column flex-lg-row justify-content-between align-items-lg-center gap-2"
                    >
                        <div class="min-w-0">
                            <div class="small opacity-75">
                                <i class="bi bi-mortarboard me-1"></i>
                                {{ attempt.exam?.subject?.name }}                                ·
                                {{ attempt.exam?.university?.name }}

                            </div>

                            <h5 class="fw-bold mb-0 text-truncate">

                                {{ attempt.exam?.title }}

                            </h5>

                        </div>


                        <div
                            class="d-flex align-items-center gap-3 flex-wrap"
                        >

                            <!-- PROGRESSO -->
                            <div class="header-progress">

                                <div class="small opacity-75">
                                    Respondidas
                                </div>

                                <div class="fw-bold">

                                    {{ answeredCount }}
                                    /
                                    {{ questions.length }}

                                </div>

                            </div>


                            <!-- TEMPORIZADOR -->
                            <div
                                class="timer-box"
                                :class="{
                                    'timer-warning':
                                        remainingSeconds <= 300,

                                    'timer-danger':
                                        remainingSeconds <= 60
                                }"
                            >

                                <div class="small">
                                    Tempo restante
                                </div>

                                <div class="timer-value">

                                    <i
                                        class="bi bi-clock-fill me-1"
                                    ></i>

                                    {{ formattedTime }}

                                </div>

                            </div>

                        </div>

                    </div>

                </div>

            </div>


            <!-- ============================================= -->
            <!-- CONTEÚDO -->
            <!-- ============================================= -->

            <div class="container-fluid px-3 px-lg-4 py-4">

                <div class="row g-4">

                    <!-- ENUNCIADO ORIGINAL EM PDF -->
                    <div class="col-12 col-xl-7 order-1 order-xl-1">
                        <section class="card border-0 shadow-sm document-card">
                            <header class="document-card-header">
                                <div>
                                    <h6><i class="bi bi-file-earmark-pdf me-2"></i>Prova original</h6>
                                    <small class="mz-repeated-title">{{ attempt.exam?.title || "Documento do exame" }}</small>
                                </div>
                                <span class="document-page-label" v-if="pdfPageCount">PDF · página {{ activePdfPage }} de {{ pdfPageCount }}</span>
                                <div v-if="pdfPageCount" class="mz-pdf-zoom" role="group" aria-label="Ampliação da prova">
                                    <button type="button" aria-label="Reduzir a prova" :disabled="pdfZoom <= 1"
                                        @click="changePdfZoom(pdfZoom - 0.25)">−</button>
                                    <button type="button" title="Ajustar à largura" :aria-label="'Ajustar à largura. Ampliação de ' + Math.round(pdfZoom * 100) + '%'"
                                        @click="changePdfZoom(1)">{{ Math.round(pdfZoom * 100) }}%</button>
                                    <button type="button" aria-label="Ampliar a prova" :disabled="pdfZoom >= 2.5"
                                        @click="changePdfZoom(pdfZoom + 0.25)">+</button>
                                </div>
                            </header>

                            <div v-if="documentLoading" class="document-placeholder">
                                <span class="spinner-border spinner-border-sm text-primary me-2"></span>
                                A carregar o enunciado...
                            </div>
                            <div v-else-if="pdfPageCount" ref="pdfViewportRef" class="pdf-pages-scroll" @scroll="handlePdfScroll">
                                <section
                                    v-for="page in pdfPages"
                                    :key="page.number"
                                    :data-pdf-page="page.number"
                                    class="pdf-page-shell"
                                    :style="{ width: `${page.width}px`, height: `${page.height}px` }"
                                    :aria-label="`Página ${page.number} do enunciado`"
                                >
                                    <canvas :ref="element => setPdfCanvas(element, page.number)" class="pdf-page-canvas"></canvas>
                                    <button
                                        v-for="target in page.targets"
                                        :key="`${target.questionId}-${target.optionId}`"
                                        type="button"
                                        class="pdf-answer-bubble"
                                        :class="{
                                            selected: selectedFor(target.question) === target.option.id,
                                            current: activeQuestionIndex === target.questionIndex
                                        }"
                                        :style="{
                                            left: `${target.x}px`,
                                            top: `${target.y}px`,
                                            width: `${target.width}px`,
                                            height: `${target.height}px`
                                        }"
                                        :aria-label="`Questão ${target.questionNumber}, alternativa ${target.letter}`"
                                        :title="`Questão ${target.questionNumber} · ${target.letter}`"
                                        :aria-pressed="selectedFor(target.question) === target.option.id"
                                        @click.stop="selectPdfOption(target)"
                                    ></button>
                                </section>
                            </div>
                            <div v-else-if="pdfFallbackUrl" class="pdf-fallback">
                                <iframe
                                    :src="`${pdfFallbackUrl}#navpanes=0&toolbar=0&view=FitH`"
                                    class="pdf-fallback-frame"
                                    title="Enunciado do exame"
                                ></iframe>
                                <small class="pdf-fallback-hint">
                                    Documento original do exame. As respostas podem ser marcadas na lista de questões ao lado.
                                    <template v-if="documentError">
                                        · {{ documentError }}
                                    </template>
                                </small>
                                <button
                                    type="button"
                                    class="btn btn-sm btn-outline-primary align-self-start"
                                    @click="loadExamDocument"
                                >
                                    Tentar leitor interno
                                </button>
                            </div>
                            <div v-else class="document-placeholder document-unavailable">
                                <i class="bi bi-file-earmark-x"></i>
                                <strong>PDF indisponível</strong>
                                <span>{{ documentError || "Este exame não tem um enunciado em PDF associado." }}</span>
                                <button v-if="documentError" type="button" class="btn btn-sm btn-outline-primary" @click="loadExamDocument">Tentar novamente</button>
                            </div>
                            <div v-if="pdfPageCount && activeQuestion && activeQuestionOptions.length" class="document-responses">
                                <button type="button" aria-label="Pergunta anterior" :disabled="!hasPreviousQuestion"
                                    @click="goToQuestion(activeQuestionIndex - 1)">‹</button>
                                <strong aria-live="polite">N.º {{ displayQuestionNumber(activeQuestionIndex) }}</strong>
                                <div
                                    class="answer-letter-row"
                                    role="group"
                                    :aria-label="`Resposta da questão ${displayQuestionNumber(activeQuestionIndex)}`"
                                >
                                    <button
                                        v-for="option in activeQuestionOptions"
                                        :key="`reader-${option.id}`"
                                        type="button"
                                        class="answer-letter-button"
                                        :class="{ selected: selectedFor(activeQuestion) === option.id }"
                                        :aria-pressed="selectedFor(activeQuestion) === option.id"
                                        :aria-label="`Questão ${displayQuestionNumber(activeQuestionIndex)}, alternativa ${option.option_letter}`"
                                        :title="option.option_text || `Alternativa ${option.option_letter}`"
                                        @click="selectOption(activeQuestion, option)"
                                    >{{ option.option_letter }}</button>
                                </div>
                                <button type="button" aria-label="Pergunta seguinte" :disabled="!hasNextQuestion"
                                    @click="goToQuestion(activeQuestionIndex + 1)">›</button>
                            </div>
                            <div v-if="pdfPageCount" class="pdf-sync-caption" :class="{ 'pdf-sync-warning': !pdfOverlayReady }">
                                <i :class="pdfOverlayReady ? 'bi bi-link-45deg' : 'bi bi-info-circle'"></i>
                                {{ pdfOverlayMessage }}
                            </div>
                        </section>
                    </div>


                    <!-- ======================== -->
                    <!-- QUESTÕES (EXAME TODO)    -->
                    <!-- ======================== -->

                    <div class="col-12 col-xl-5 order-2 order-xl-2">

                        <div class="answers-column">

                        <section class="card border-0 shadow-sm answer-sheet-card mb-3">
                            <header class="answer-sheet-header">
                                <div>
                                    <h6><i class="bi bi-grid-3x3-gap me-2"></i>Questões</h6>
                                    <small>Clique num número para acompanhar a questão no PDF.</small>
                                </div>
                                <span class="answer-count">{{ answeredCount }}/{{ questions.length }} respondidas</span>
                            </header>
                            <div class="card-body p-3">
                                <div class="question-grid">
                                    <button
                                        v-for="(question, index) in questions"
                                        :key="question.id"
                                        type="button"
                                        class="question-number"
                                        :aria-current="activeQuestionIndex === index ? 'step' : undefined"
                                        :aria-label="'Questão ' + displayQuestionNumber(index) + (isQuestionAnswered(question.id) ? ', respondida' : '')"
                                        :class="{ answered: isQuestionAnswered(question.id), current: activeQuestionIndex === index }"
                                        :title="`Questão ${displayQuestionNumber(index)}`"
                                        @click="goToQuestion(index)"
                                    >{{ displayQuestionNumber(index) }}</button>
                                </div>
                                <div class="answer-legend">
                                    <span><i class="legend current"></i> Actual</span>
                                    <span><i class="legend answered"></i> Respondida</span>
                                    <span><i class="legend"></i> Não respondida</span>
                                </div>
                            </div>
                        </section>

                        <section class="card border-0 shadow-sm quick-nav-card mb-3">
                            <header><i class="bi bi-bookmark me-2"></i>Navegação rápida</header>
                            <div class="d-flex gap-2">
                                <button class="btn btn-outline-primary btn-sm flex-fill" type="button" :disabled="activeQuestionIndex <= 0" @click="goToQuestion(activeQuestionIndex - 1)">
                                    <i class="bi bi-chevron-left"></i> Questão anterior
                                </button>
                                <button class="btn btn-outline-primary btn-sm flex-fill" type="button" :disabled="activeQuestionIndex >= questions.length - 1" @click="goToQuestion(activeQuestionIndex + 1)">
                                    Questão seguinte <i class="bi bi-chevron-right"></i>
                                </button>
                            </div>
                        </section>

                        <section class="card border-0 shadow-sm sync-info-card mb-3">
                            <div class="sync-info-heading"><i class="bi bi-info-circle-fill me-2"></i>Informação</div>
                            <div class="sync-info-body">
                                <i class="bi bi-link-45deg"></i>
                                <div>
                                    <strong>{{ syncEnabled ? 'Sincronização activa' : 'Sincronização pausada' }}</strong>
                                    <small>{{ pdfOverlayReady ? 'Ao seleccionar uma resposta ou navegar pelas questões, os dois painéis acompanham a mesma questão.' : 'Não foi possível alinhar automaticamente todas as alternativas. Pode usar as bolinhas detectadas e completar as restantes abaixo.' }}</small>
                                </div>
                                <button class="sync-toggle" :class="{ enabled: syncEnabled }" type="button" role="switch" :aria-checked="syncEnabled" aria-label="Activar sincronização" @click="syncEnabled = !syncEnabled"><span></span></button>
                            </div>
                        </section>

                        <section
                            v-if="activeQuestionPassage"
                            class="card border-0 shadow-sm passage-card mb-3"
                        >
                            <header class="passage-header">
                                <div>
                                    <h6><i class="bi bi-file-text me-2"></i>Texto de apoio</h6>
                                    <small>Texto a que se refere esta questão. Pode continuar a folhear o enunciado no PDF.</small>
                                </div>
                                <button
                                    type="button"
                                    class="btn btn-sm btn-outline-secondary"
                                    :aria-expanded="passageOpen ? 'true' : 'false'"
                                    aria-controls="passage-body"
                                    @click="passageOpen = !passageOpen"
                                >
                                    {{ passageOpen ? 'Recolher' : 'Abrir' }}
                                    <i class="bi ms-1" :class="passageOpen ? 'bi-chevron-up' : 'bi-chevron-down'"></i>
                                </button>
                            </header>
                            <div
                                v-show="passageOpen"
                                id="passage-body"
                                class="passage-body"
                            >
                                <p
                                    v-for="(paragraph, index) in activeQuestionPassageParagraphs"
                                    :key="index"
                                >{{ paragraph }}</p>
                            </div>
                        </section>

                        <section v-if="activeQuestion" class="card border-0 shadow-sm answer-options-card mb-3">
                            <header class="answer-options-header">
                                <div>
                                    <h6><i class="bi bi-ui-radios me-2"></i>Questão {{ displayQuestionNumber(activeQuestionIndex) }}</h6>
                                    <small>Toque numa letra para responder. No PDF também pode clicar sobre a alternativa.</small>
                                </div>
                                <button
                                    type="button"
                                    class="btn btn-sm btn-outline-secondary"
                                    :disabled="!hasPreviousQuestion"
                                    aria-label="Questão anterior"
                                    @click="goToQuestion(activeQuestionIndex - 1)"
                                ><i class="bi bi-chevron-left"></i></button>
                                <button
                                    type="button"
                                    class="btn btn-sm btn-outline-secondary"
                                    :disabled="!hasNextQuestion"
                                    aria-label="Questão seguinte"
                                    @click="goToQuestion(activeQuestionIndex + 1)"
                                ><i class="bi bi-chevron-right"></i></button>
                            </header>
                            <div
                                v-if="!pdfPageCount"
                                class="answer-letter-row"
                                role="group"
                                :aria-label="`Resposta da questão ${displayQuestionNumber(activeQuestionIndex)}`"
                            >
                                <button
                                    v-for="option in activeQuestionOptions"
                                    :key="`letter-${option.id}`"
                                    type="button"
                                    class="answer-letter-button"
                                    :class="{ selected: selectedFor(activeQuestion) === option.id }"
                                    :aria-pressed="selectedFor(activeQuestion) === option.id"
                                    :aria-label="`Questão ${displayQuestionNumber(activeQuestionIndex)}, alternativa ${option.option_letter}`"
                                    :title="option.option_text || `Alternativa ${option.option_letter}`"
                                    @click="selectOption(activeQuestion, option)"
                                >{{ option.option_letter }}</button>
                            </div>
                            <p
                                v-if="!activeQuestionOptions.length"
                                class="answer-options-empty"
                            >
                                <i class="bi bi-exclamation-triangle me-1"></i>
                                Esta questão está sem alternativas registadas. Avise o suporte para
                                que sejam repostas.
                            </p>
                            <div class="answer-options-list">
                                <button
                                    v-for="option in activeQuestionOptions"
                                    :key="option.id"
                                    type="button"
                                    class="answer-option"
                                    :class="{ selected: selectedFor(activeQuestion) === option.id }"
                                    :aria-pressed="selectedFor(activeQuestion) === option.id"
                                    @click="selectOption(activeQuestion, option)"
                                >
                                    <span class="answer-option-letter">{{ option.option_letter }}</span>
                                    <span class="answer-option-text">{{ option.option_text || "(sem texto)" }}</span>
                                </button>
                            </div>
                        </section>


                        <!-- ======================== -->
                        <!-- SUBMISSÃO FINAL          -->
                        <!-- ======================== -->

                        <div
                            class="card border-0 shadow-sm submit-card mt-4"
                        >

                            <div
                                class="card-body d-flex flex-column flex-md-row align-items-md-center justify-content-between gap-3"
                            >

                                <div>

                                    <h5 class="fw-bold mb-1">

                                        Pronto para submeter?

                                    </h5>

                                    <div class="small text-muted">

                                        Verifique as suas respostas
                                        na folha ao lado.

                                        <template
                                            v-if="
                                                unansweredCount > 0
                                            "
                                        >

                                            <strong
                                                class="text-warning"
                                            >

                                                Tem
                                                {{
                                                    unansweredCount
                                                }}
                                                questão(ões) por
                                                responder.

                                            </strong>

                                        </template>

                                    </div>

                                </div>


                                <button
                                    type="button"
                                    class="btn btn-success btn-sm px-3 submit-exam-button"
                                    :disabled="
                                        submitting || saving
                                    "
                                    @click="confirmSubmit"
                                >

                                    <span
                                        v-if="submitting"
                                        class="spinner-border spinner-border-sm me-2"
                                    ></span>

                                    <i
                                        v-else
                                        class="bi bi-send-check me-2"
                                    ></i>

                                    Submeter exame

                                </button>

                            </div>

                        </div>

                        </div>

                    </div>

                </div>

            </div>


            <!-- ============================================= -->
            <!-- ESTADO DE GUARDA (FLUTUANTE)                  -->
            <!-- ============================================= -->

            <div
                v-if="saving || saveError"
                class="save-toast"
                :class="{ 'save-toast-error': saveError }"
            >

                <span
                    v-if="saving"
                    class="spinner-border spinner-border-sm me-2"
                ></span>

                <i
                    v-else
                    class="bi bi-exclamation-circle me-2"
                ></i>

                {{ saveError || "A guardar resposta..." }}

            </div>

        </template>


        <!-- ================================================= -->
        <!-- NO QUESTIONS -->
        <!-- ================================================= -->

        <div
            v-else
            class="container py-5"
        >

            <div class="card border-0 shadow-sm">

                <div class="card-body text-center py-5">

                    <i
                        class="bi bi-question-circle fs-1 text-muted"
                    ></i>

                    <h4 class="fw-bold mt-3">
                        Nenhuma questão encontrada
                    </h4>

                    <p class="text-muted">
                        Este exame ainda não possui questões
                        disponíveis.
                    </p>

                    <button
                        class="btn btn-outline-primary"
                        @click="goBack"
                    >
                        Voltar
                    </button>

                </div>

            </div>

        </div>

    </div>

</template>


<script setup>

import {
    ref,
    shallowRef,
    computed,
    nextTick,
    onMounted,
    onBeforeUnmount
} from "vue";
import { usableWidth, pageWidth, pixelDensity, savePosition, restorePosition } from "../../utils/screenFit.js";

import {
    useRoute,
    useRouter
} from "vue-router";

import api from "../../services/api.js";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import PdfWorker from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker&inline";
import {detectAlternativeGroups,detectQuestionAnchors,buildDocumentTargets
} from "../../utils/pdfAlternatives.js";

/*
 * Worker embutido no bundle (inline). Antes vinha de um asset
 * separado ("?url"): se esse ficheiro faltasse no servidor —
 * deploy antigo, cache do index.html a apontar para um hash
 * que já não existe, ou proxy a devolver HTML no lugar do
 * .mjs — o pdf.js falhava e não desenhava as páginas nem as
 * bolinhas de resposta.
 */
/*
 * O pdf.js recente usa Promise.withResolvers; em browsers mais
 * antigos (Chrome < 119, Firefox < 121, Safari < 17.4) a função
 * não existe e o getDocument falha com "Promise.withResolvers is
 * not a function" — sem mensagem HTTP, exatamente como o aluno
 * via. O polyfill abaixo cobre esses browsers.
 */
if (typeof Promise.withResolvers !== "function") {

    Promise.withResolvers = function () {
        let resolve;
        let reject;

        const promise = new Promise((res, rej) => {
            resolve = res;
            reject = rej;
        });

        return { promise, resolve, reject };
    };
}

let pdfWorkerPort = null;

const ensurePdfWorker = () => {
    if (pdfWorkerPort) {
        return pdfWorkerPort;
    }

    try {
        pdfWorkerPort = new PdfWorker();
        pdfjsLib.GlobalWorkerOptions.workerPort = pdfWorkerPort;
    } catch (error) {
        console.error("Não foi possível iniciar o worker do pdf.js:", error);
        pdfWorkerPort = null;
    }

    return pdfWorkerPort;
};

ensurePdfWorker();


const route =
    useRoute();

const router =
    useRouter();


// ======================================================
// STATE
// ======================================================

const attempt = ref(null);
const questions = ref([]);
const activeQuestionIndex = ref(0);

// Mostra sempre o número impresso no enunciado. Alguns exames
// saltam números (a Química 2019 não tem 8, 21, 53 nem 59),
// por isso o aluno tem de ver o mesmo número que está no PDF
// e na folha de respostas. Só se a numeração faltar é que se
// recorre à posição na lista.
const displayQuestionNumber = (index) => {
    const question = questions.value[index];

    if (!question) return index + 1;

    const number = Number(question.question_number);

    return Number.isInteger(number) && number > 0
        ? number
        : index + 1;
};
const pdfViewportRef = ref(null);
const pdfPages = shallowRef([]);
const pdfPageCount = ref(0);
const activePdfPage = ref(1);
const syncEnabled = ref(true);
const answers = ref({});
const remainingSeconds = ref(0);
const loading = ref(true);
const error = ref("");
const documentLoading = ref(false);
const documentError =  ref("");
const pdfFallbackUrl = ref("");
const saving = ref(false);
const saveError = ref("");
const submitting = ref(false);
const submitted = ref(false);
let timerInterval = null;
const pdfCanvasRefs = new Map();
const pdfZoom = ref(1);
let restoredTop = null;
const changePdfZoom = (value) => {
    const next = Math.min(2.5, Math.max(1, value));
    if (next === pdfZoom.value) return;
    pdfZoom.value = next;
    schedulePdfRerender();
};
let pdfLoadingTask = null;
let pdfDocumentInstance = null;
let pdfAlternativeGroupsByPage = null;
let pdfResizeObserver = null;
let pdfResizeTimer = null;
let pdfRenderActive = false;
let pdfRenderPending = false;


// ======================================================
// ATTEMPT ID
// ======================================================

const attemptId = route.params.attemptId;


// ======================================================
// DERIVED
// ======================================================

const answeredCount =
    computed(() => {

        return Object.values(
            answers.value
        ).filter(
            answer =>
                answer?.selected_option_id
        ).length;

    });


const unansweredCount =
    computed(() => {

        return (
            questions.value.length -
            answeredCount.value
        );

    });


const pdfOverlayTargets = computed(() =>
    pdfPages.value.flatMap(page => page.targets || [])
);

const pdfOverlayCount = computed(() => pdfOverlayTargets.value.length);

const questionHasCompletePdfOverlay = (question) => {
    const options = question.question?.options || [];
    const mapped = new Set(
        pdfOverlayTargets.value
            .filter(target => target.questionId === question.id)
            .map(target => target.optionId)
    );
    return options.length > 0 && options.every(option => mapped.has(option.id));
};

const pdfOverlayReady = computed(() =>
    questions.value.length > 0 && questions.value.every(questionHasCompletePdfOverlay)
);

const questionsWithOverlay = computed(() => {
    const mapped = new Set(
        pdfOverlayTargets.value.map(target => target.questionId)
    );

    return questions.value.filter(question => mapped.has(question.id)).length;
});

const pdfOverlayMessage = computed(() => {
    if (pdfOverlayReady.value) {
        return "Alternativas detectadas no PDF e sincronizadas com as respostas.";
    }
    if (questionsWithOverlay.value < questions.value.length) {
        return `Alternativas localizadas no PDF em ${questionsWithOverlay.value} de ${questions.value.length} questões; as restantes respondem-se no painel de respostas.`;
    }
    return `Alternativas localizadas em todas as questões (${pdfOverlayCount.value} posições); algumas sem a letra completa no PDF.`;
});

const activeQuestion = computed(
    () => questions.value[activeQuestionIndex.value] || null
);

const activeQuestionOptions = computed(
    () => activeQuestion.value?.question?.options || []
);

// Texto de apoio da questão (compreensão de texto). Fica
// guardado na ligação exame↔questão e é mostrado antes das
// alternativas, para não obrigar o aluno a procurá-lo na
// digitalização do enunciado.
const passageOpen = ref(true);

const activeQuestionPassage = computed(
    () => (activeQuestion.value?.passage || "").trim()
);

const activeQuestionPassageParagraphs = computed(
    () => activeQuestionPassage.value
        .split(/\n\s*\n/)
        .map(paragraph => paragraph.trim())
        .filter(Boolean)
);

const hasPreviousQuestion = computed(
    () => activeQuestionIndex.value > 0
);

const hasNextQuestion = computed(
    () => activeQuestionIndex.value < questions.value.length - 1
);


const selectedFor =
    (question) => {

        return (
            answers.value[question.id]
                ?.selected_option_id || null
        );

    };


const formattedTime = computed(() => {
        const total = Math.max(remainingSeconds.value,0);
        const hours = Math.floor(total / 3600);
        const minutes = Math.floor((total % 3600) / 60);
        const seconds = total % 60;

        const parts =
            hours > 0
                ? [hours, minutes, seconds]
                : [minutes, seconds];

        return parts
            .map(
                value =>
                    String(value).padStart(2, "0")
            )
            .join(":");

    });


// ======================================================
// LOAD
// ======================================================

const loadAttempt =
    async () => {

        const response =
            await api.get(
                `/exam-attempts/${attemptId}`
            );

        attempt.value =
            response.data?.attempt ||
            response.data?.data ||
            response.data;

            console.log("DADOS DA TENTATIVA:", attempt.value);

console.log("DATA DE EXPIRAÇÃO:", attempt.value?.expires_at);

console.log(
    "DATA INTERPRETADA:",
    new Date(attempt.value?.expires_at).toString()
);

console.log(
    "DATA ACTUAL DO COMPUTADOR:",
    new Date().toString()
);
console.log(
    "RESPOSTA COMPLETA DA API:",
    JSON.stringify(response.data, null, 2)
);

    };


const loadExamDocument =
    async () => {

        const examId =
            attempt.value?.exam?.id ||
            attempt.value?.exam_id;

        if (!examId) {
            documentError.value =
                "Não foi possível identificar o exame associado a esta tentativa.";
            return;
        }

        documentLoading.value = true;
        documentError.value = "";
        pdfResizeObserver?.disconnect();
        clearTimeout(pdfResizeTimer);
        restoredTop = null;
        pdfZoom.value = 1;
        activePdfPage.value = 1;
        pdfPageCount.value = 0;
        pdfDocumentInstance = null;

        if (pdfFallbackUrl.value) {
            URL.revokeObjectURL(pdfFallbackUrl.value);
            pdfFallbackUrl.value = "";
        }

        let receivedBlob = null;
        let receivedPdf = false;

        try {
            const response = await api.get(
                `/exams/${examId}/document`,
                { responseType: "blob" }
            );

            receivedBlob = response.data;

            if (pdfLoadingTask) {
                await pdfLoadingTask.destroy();
            }

            pdfPages.value = [];
            pdfCanvasRefs.clear();
            pdfAlternativeGroupsByPage = null;
            const bytes = new Uint8Array(await response.data.arrayBuffer());

            /*
             * Um erro do servidor também chega como blob (JSON
             * de erro, página de proxy, ficheiro truncado). Sem
             * esta verificação o pdf.js falha com "Invalid PDF
             * structure" e não se percebe que o problema está
             * na resposta. Assinatura de um PDF: "%PDF-".
             */
            const signature = String.fromCharCode(...bytes.slice(0, 5));

            if (signature !== "%PDF-") {
                pdfPageCount.value = 0;
                documentError.value =
                    `O servidor não devolveu um PDF válido ` +
                    `(${bytes.length} bytes recebidos). ` +
                    "Recarregue a página; se persistir, contacte o suporte.";
                return;
            }

            receivedPdf = true;

            ensurePdfWorker();

            pdfLoadingTask = pdfjsLib.getDocument({ data: bytes });
            pdfDocumentInstance = await pdfLoadingTask.promise;
            pdfPageCount.value = pdfDocumentInstance.numPages;

            // O elemento de scroll do PDF só existe depois de sair do
            // estado "A carregar". Esconder o placeholder primeiro evita
            // que renderPdfPages termine sem desenhar as páginas.
            documentLoading.value = false;
            await nextTick();
            await renderPdfPages();

            if (pdfResizeObserver) {
                pdfResizeObserver.disconnect();
            }
            if (pdfViewportRef.value && window.ResizeObserver) {
                pdfResizeObserver = new ResizeObserver(schedulePdfRerender);
                pdfResizeObserver.observe(pdfViewportRef.value);
            }
        } catch (err) {
            console.error("Erro ao carregar PDF do exame:", err);
            pdfPageCount.value = 0;

            /*
             * Com responseType "blob" o corpo do erro também é um
             * Blob, por isso err.response.data.message era sempre
             * undefined e só aparecia o texto genérico — sem se
             * saber se foi 404 (documento em falta no servidor) ou
             * 500 (ficheiro ilegível). Aqui lê-se o corpo do erro e
             * junta-se o código HTTP.
             */
            const status = err.response?.status;
            let serverMessage = "";

            try {
                const data = err.response?.data;

                if (data instanceof Blob) {
                    const text = await data.text();
                    serverMessage = String(
                        JSON.parse(text)?.message || ""
                    ).trim();
                } else if (typeof data?.message === "string") {
                    serverMessage = data.message.trim();
                }
            } catch (error) {
                serverMessage = "";
            }

            const suffix = status ? ` (HTTP ${status})` : "";

            if (receivedPdf && receivedBlob) {
                /*
                 * O PDF chegou inteiro mas o leitor interno não o
                 * conseguiu interpretar (worker indisponível, PDF
                 * protegido, erro de leitura). Mostra-se o documento
                 * original no visualizador do browser para o aluno
                 * não ficar sem a prova; as respostas continuam a
                 * poder ser marcadas na lista de questões.
                 */
                // Um worker que falhou fica inutilizável: descarta-se
                // para a próxima tentativa criar um novo.
                if (pdfWorkerPort) {
                    try {
                        pdfWorkerPort.terminate();
                    } catch (workerError) {
                        /* ignore */
                    }

                    pdfWorkerPort = null;
                    pdfjsLib.GlobalWorkerOptions.workerPort = null;
                }

                pdfFallbackUrl.value = URL.createObjectURL(receivedBlob);
                documentError.value =
                    "O leitor interno não conseguiu desenhar este PDF " +
                    `(${err.name || err.message || "erro de leitura"}). ` +
                    "A mostrar o documento original.";
            } else if (!status && !serverMessage) {
                documentError.value =
                    `Não foi possível contactar o servidor para obter o PDF ` +
                    `(${err.code || err.name || "sem resposta HTTP"}). ` +
                    "Verifique a ligação e tente novamente.";
            } else {
                documentError.value = serverMessage
                    ? `${serverMessage}${suffix}`
                    : `Não foi possível abrir o enunciado PDF deste exame.${suffix}`;
            }
        } finally {
            documentLoading.value = false;
        }
    };


const setPdfCanvas = (element, pageNumber) => {
    if (element) pdfCanvasRefs.set(pageNumber, element);
    else pdfCanvasRefs.delete(pageNumber);
};


const renderPdfPages = async () => {
    if (!pdfDocumentInstance || !pdfViewportRef.value) return;
    if (pdfRenderActive) {
        pdfRenderPending = true;
        return;
    }

    pdfRenderActive = true;
    try {
        const container = pdfViewportRef.value;
        const available = usableWidth(container);
        if (!available) return;
        const width = pageWidth(available, pdfZoom.value);
        const pageData = [];

        // Detecta as alternativas uma única vez por documento, usando escala 1.
        // Assim, pequenas mudanças de largura/resolução não alteram a ordem
        // dos textos nem fazem os alvos desaparecerem no ResizeObserver.
        if (
            !pdfAlternativeGroupsByPage ||
            pdfAlternativeGroupsByPage.length !== pdfDocumentInstance.numPages
        ) {
            pdfAlternativeGroupsByPage = [];

            for (
                let pageNumber = 1;
                pageNumber <= pdfDocumentInstance.numPages;
                pageNumber += 1
            ) {
                const page = await pdfDocumentInstance.getPage(pageNumber);
                const baseViewport = page.getViewport({ scale: 1 });
                const textContent = await page.getTextContent();
                pdfAlternativeGroupsByPage.push({
                    groups: detectAlternativeGroups(
                        textContent.items,
                        baseViewport,
                        pdfjsLib.Util
                    ),
                    anchors: detectQuestionAnchors(
                        textContent.items,
                        baseViewport,
                        pdfjsLib.Util,
                        questions.value.map(
                            question => Number(question.question_number)
                        )
                    )
                });
            }
        }

        const questionGroupsByPage = pdfAlternativeGroupsByPage.map(page => page.groups);

        for (let pageNumber = 1; pageNumber <= pdfDocumentInstance.numPages; pageNumber += 1) {
            const page = await pdfDocumentInstance.getPage(pageNumber);
            const baseViewport = page.getViewport({ scale: 1 });
            const scaleFactor = width / baseViewport.width;
            const viewport = page.getViewport({ scale: scaleFactor });

            pageData.push({
                number: pageNumber,
                width: viewport.width,
                height: viewport.height,
                page,
                viewport,
                scaleFactor,
                anchors: pdfAlternativeGroupsByPage[pageNumber - 1].anchors,
                targets: []
            });
        }

    // Posiciona cada grupo detectado usando o número impresso no PDF.
    // Cada questão recebe no máximo um grupo; grupos sem número
    // reconhecido acima são ignorados, sem desalinhar as questões
    // seguintes.
        const placed = buildDocumentTargets({
            pages: pageData.map((page, index) => ({
                pageNumber: page.number,
                pageWidth: page.width,
                scaleFactor: page.scaleFactor,
                groups: questionGroupsByPage[index],
                anchors: page.anchors
            })),
            questions: questions.value
        });

        pageData.forEach((page, index) => {
            page.targets = placed[index]?.targets || [];
        });

        const previousPosition = savePosition(container);
        pdfPages.value = pageData;
        await nextTick();

        restorePosition(container, previousPosition);
        if (previousPosition) restoredTop = container.scrollTop;
        for (const pageDataItem of pageData) {
            const canvas = pdfCanvasRefs.get(pageDataItem.number);
            if (!canvas) continue;

            const outputScale = pixelDensity(pageDataItem.width, pageDataItem.height, window.devicePixelRatio);
            canvas.width = Math.ceil(pageDataItem.width * outputScale);
            canvas.height = Math.ceil(pageDataItem.height * outputScale);
            canvas.style.width = `${pageDataItem.width}px`;
            canvas.style.height = `${pageDataItem.height}px`;

            const context = canvas.getContext("2d", { alpha: false });
            await pageDataItem.page.render({
                canvasContext: context,
                viewport: pageDataItem.viewport,
                transform: outputScale === 1 ? null : [outputScale, 0, 0, outputScale, 0, 0]
            }).promise;
        }
    } catch (err) {
        console.error("Erro ao desenhar as páginas do PDF:", err);
        documentError.value = "Não foi possível desenhar este PDF no painel.";
    } finally {
        pdfRenderActive = false;
        if (pdfRenderPending) {
            pdfRenderPending = false;
            await nextTick();
            renderPdfPages();
        }
    }
};


const schedulePdfRerender = () => {
    clearTimeout(pdfResizeTimer);
    pdfResizeTimer = setTimeout(renderPdfPages, 180);
};


const loadQuestions =
    async () => {

        const response =
            await api.get(
                `/exam-attempts/${attemptId}/questions`
            );

        const data =
            response.data;

        questions.value =
            Array.isArray(data)
                ? data
                : data?.questions || [];

    };


const loadAnswers =
    async () => {

        const response =
            await api.get(
                `/student-answers/${attemptId}`
            );

        const data =
            response.data;

        const list =
            Array.isArray(data)
                ? data
                : data?.answers || [];

        const mapped = {};

        list.forEach(
            answer => {

                mapped[
                    answer.exam_question_id
                ] = answer;

            }
        );

        answers.value =
            mapped;

    };


// ======================================================
// TIMER
// ======================================================

const calculateRemainingTime =
    () => {
        if (!attempt.value?.expires_at){
            remainingSeconds.value = 0;
            return;
        }

        const expiresAt =
            new Date(
                attempt.value.expires_at
            ).getTime();

        remainingSeconds.value =
            Math.max(
                Math.floor(
                    (expiresAt - Date.now()) / 1000
                ),
                0
            );

        if (
            remainingSeconds.value <= 0
        ) {

            autoSubmit();

        }

    };


const startTimer = () =>{

        calculateRemainingTime();
        if (timerInterval) {
            clearInterval(timerInterval);
        }
        timerInterval =
            setInterval(
                calculateRemainingTime,
                1000
            );
    };


const stopTimer =
    () => {

        if (timerInterval) {

            clearInterval(timerInterval);
            timerInterval = null;

        }

    };


// ======================================================
// SELECT OPTION (checkbox — escolha única)
// ======================================================

const selectOption =
    async (question, option) => {

        if (
            submitting.value ||
            submitted.value
        ) {

            return;

        }


        if (!question?.id) {
            return;
        }


        /* Interface imediata */
        answers.value = {

            ...answers.value,

            [question.id]: {

                ...(answers.value[question.id] || {}),

                exam_question_id:
                    question.id,

                selected_option_id:
                    option.id

            }

        };


        /* Guardado em segundo plano */
        saving.value = true;
        saveError.value = "";


        try {

            const response = await api.post(
                `/student-answers/${attemptId}/answer`,
                {
                    exam_question_id:
                        question.id,

                    selected_option_id:
                        option.id
                }
            );

            if (response.data?.auto_cancelled) {
                stopTimer();
                window.alert(response.data.message || "O limite desta tentativa foi atingido.");
                router.replace({ name: "ClientDashboard" });
            }

        } catch (err) {

            console.error(err);

            saveError.value =
                err.response?.data?.message ||
                "Não foi possível guardar a resposta.";

            setTimeout(
                () => { saveError.value = ""; },
                4000
            );

        } finally {

            saving.value = false;

        }

    };


const isQuestionAnswered =
    (questionId) => {

        return Boolean(
            answers.value[questionId]
                ?.selected_option_id
        );

    };


// ======================================================
// NAVEGAÇÃO
// ======================================================

const goToQuestion =
    (index) => {
        if (index < 0 || index >= questions.value.length) return;
        activeQuestionIndex.value = index;
        scrollPdfToQuestion(index);
    };


const scrollPdfToQuestion = (index) => {
    const container = pdfViewportRef.value;
    const target = pdfOverlayTargets.value.find(item => item.questionIndex === index && item.letter === "A")
        || pdfOverlayTargets.value.find(item => item.questionIndex === index);
    if (!container || !target) return;

    const pageElement = container.querySelector(`[data-pdf-page="${target.pageNumber}"]`);
    if (!pageElement) return;

    activePdfPage.value = target.pageNumber;
    container.scrollTo({
        top: pageElement.offsetTop + target.y - Math.min(90, container.clientHeight * .25),
        left: Math.max(0, target.x - 20),
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"
    });
};


const handlePdfScroll = () => {
    const container = pdfViewportRef.value;
    if (!container || !pdfOverlayTargets.value.length) return;

    if (restoredTop !== null && Math.abs(container.scrollTop - restoredTop) < 1) return;
    restoredTop = null;
    const anchor = container.scrollTop + Math.min(150, container.clientHeight * 0.28);
    const visiblePage = pdfPages.value
        .map(page => ({
            page,
            element: container.querySelector(`[data-pdf-page="${page.number}"]`)
        }))
        .filter(item => item.element)
        .reduce((closest, item) => {
            const top = item.element.offsetTop;
            const bottom = top + item.element.offsetHeight;
            const distance = anchor < top ? top - anchor : anchor > bottom ? anchor - bottom : 0;
            return !closest || distance < closest.distance ? { ...item, distance } : closest;
        }, null);

    if (!visiblePage?.page.targets.length) return;
    const nearestTarget = visiblePage.page.targets.reduce((closest, target) => {
        const distance = Math.abs(visiblePage.element.offsetTop + target.y - anchor);
        return !closest || distance < closest.distance ? { target, distance } : closest;
    }, null)?.target;

    if (!nearestTarget) return;
    activePdfPage.value = nearestTarget.pageNumber;
    if (syncEnabled.value) activeQuestionIndex.value = nearestTarget.questionIndex;
};


const selectPdfOption = (target) => {
    activeQuestionIndex.value = target.questionIndex;
    activePdfPage.value = target.pageNumber;
    selectOption(target.question, target.option);
};


// ======================================================
// SUBMISSÃO
// ======================================================

const confirmSubmit =
    () => {

        if (
            submitting.value ||
            submitted.value
        ) {

            return;

        }


        const unanswered =
            unansweredCount.value;


        const message =
            unanswered > 0

                ? `Ainda existem ${unanswered} questão(ões) sem resposta. Deseja realmente submeter o exame?`

                : "Deseja realmente submeter o exame?";


        if (window.confirm(message)) {

            submitExam(false);

        }

    };


const autoSubmit =
    async () => {

        if (
            submitting.value ||
            submitted.value
        ) {

            return;

        }

        stopTimer();

        try {

            await submitExam(true);

        } catch (err) {

            console.error(err);

        }

    };


const submitExam =
    async (automatic = false) => {

        if (submitted.value) {
            return;
        }

        submitting.value = true;


        try {

            await api.post(
                `/student-answers/${attemptId}/submit`
            );

            submitted.value = true;

            stopTimer();

            router.replace({

                name:
                    "ClientExamResult",

                params: {
                    attemptId: attemptId
                },

                query: {
                    automatic:
                        automatic ? "1" : "0"
                }

            });

        } catch (err) {

            console.error(err);

            error.value =
                err.response?.data?.message ||
                "Não foi possível submeter o exame.";

            throw err;

        } finally {

            submitting.value = false;

        }

    };


// ======================================================
// HELPERS
// ======================================================

const goBack =
    () => {

        if (
            window.confirm(
                "Se sair agora, a tentativa continuará ativa. Deseja sair?"
            )
        ) {

            router.back();

        }

    };


// ======================================================
// INITIALIZE
// ======================================================

const initialize =
    async () => {

        loading.value = true;
        error.value = "";


        try {

            await loadAttempt();


            /*
             * Verificar o estado antes de pedir as questões. Se a
             * tentativa já terminou, o endpoint de questões devolve
             * erro e a página ficava sem alternativas. Nesse caso
             * seguimos directamente para o resultado.
             */

            if (
                attempt.value?.status !==
                "in_progress"
            ) {

                router.replace({

                    name:
                        "ClientExamResult",

                    params: {
                        attemptId: attemptId
                    }

                });

                return;

            }


            await loadQuestions();

            await loadAnswers();

            loadExamDocument();

            startTimer();

        } catch (err) {

            console.error(err);

            error.value =
                err.response?.data?.message ||
                "Não foi possível preparar o exame.";

        } finally {

            loading.value = false;

        }

    };


// ======================================================
// LIFECYCLE
// ======================================================

onMounted(() => {
    window.addEventListener("resize", schedulePdfRerender);
    initialize();
});

onBeforeUnmount(() => {
    window.removeEventListener("resize", schedulePdfRerender);
    stopTimer();
    pdfResizeObserver?.disconnect();
    clearTimeout(pdfResizeTimer);
    pdfLoadingTask?.destroy();
});

</script>


<style scoped>

/* ===================================================== */
/* PÁGINA                                                 */
/* ===================================================== */

.exam-page {

    background:
        linear-gradient(180deg, #eaf4f8 0%, #fffaf5 320px);

    min-height: 100vh;

}


/* ===================================================== */
/* HEADER                                                 */
/* ===================================================== */

.exam-header {

    position: sticky;

    top: 0;

    z-index: 1030;

    background:
        linear-gradient(135deg, #2d607e 0%, #234d68 100%);

    color: #ffffff;

    padding: 14px 0;

    box-shadow:
        0 4px 18px rgba(29, 53, 87, 0.25);

}


.min-w-0 {

    min-width: 0;

}


.header-progress {

    text-align: center;

    padding: 6px 14px;

    border-radius: 10px;

    background: rgba(255, 255, 255, 0.14);

}


.timer-box {

    min-width: 150px;

    padding: 6px 14px;

    border-radius: 10px;

    background: rgba(255, 255, 255, 0.14);

    text-align: center;

}


.timer-value {

    font-size: 1.35rem;

    font-weight: 700;

    letter-spacing: 1px;

}


.timer-warning {

    background: #ffe8a1;

    color: #7a5d00;

}


.timer-danger {

    background: #ffc9c9;

    color: #842029;

    animation: timerPulse 1s infinite;

}


@keyframes timerPulse {

    50% {
        opacity: 0.65;
    }

}


/* ===================================================== */
/* ENUNCIADO PDF + FOLHA DE RESPOSTAS                     */
/* ===================================================== */

.document-card {
    position: sticky;
    top: 96px;
    display: flex;
    flex-direction: column;
    height: calc(100vh - 108px);
    overflow: hidden;
    border-radius: 12px;
    max-height: calc(100vh - 108px);
}

.answers-column {
    position: sticky;
    top: 96px;
    display: flex;
    flex-direction: column;
    gap: 0;
    max-height: calc(100vh - 108px);
    overflow-y: auto;
    scrollbar-width: thin;
}

.document-card-header,
.answer-sheet-header {
    min-height: 52px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 14px;
    background: #fff;
    border-bottom: 1px solid #e6edf2;
}

.document-card-header h6,
.answer-sheet-header h6 {
    margin: 0;
    color: #173653;
    font-size: .9rem;
    font-weight: 700;
}

.document-card-header small,
.answer-sheet-header small {
    display: block;
    max-width: 300px;
    margin-top: 3px;
    overflow: hidden;
    color: #708397;
    font-size: .7rem;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.document-page-label,
.answer-count {
    flex-shrink: 0;
    color: #54718a;
    font-size: .68rem;
}

.pdf-pages-scroll {
    position: relative;
    flex: 1 1 0;
    height: 0;
    min-height: 0;
    overflow: auto;
    padding: 12px 10px;
    background: #e8eef2;
    scrollbar-width: thin;
    scrollbar-color: #9cafbd #e8eef2;
}

.pdf-page-shell {
    position: relative;
    margin: 0 auto 14px;
    overflow: hidden;
    background: #fff;
    box-shadow: 0 2px 12px rgba(24, 48, 68, .18);
}

.pdf-page-canvas { display: block; }

/*
 * Área clicável invisível sobre a alternativa impressa: a letra e o
 * texto ficam sempre legíveis (não há círculo por cima) e o clique é
 * apanhado em toda a largura da opção.
 */
.pdf-answer-bubble {
    position: absolute;
    z-index: 2;
    display: block;
    padding: 0;
    border: 0;
    border-radius: 7px;
    background: transparent;
    cursor: pointer;
    transition: background .12s ease, box-shadow .12s ease;
}

.pdf-answer-bubble:hover { background: rgba(22, 135, 176, .12); }
.pdf-answer-bubble.current { box-shadow: inset 0 0 0 1px rgba(22, 135, 176, .4); }
.pdf-answer-bubble.selected { background: rgba(17, 133, 181, .18); box-shadow: inset 0 0 0 2px #1185b5; }

.pdf-sync-caption {
    display: flex;
    align-items: flex-start;
    gap: 7px;
    padding: 8px 12px;
    color: #167653;
    background: #eff9f4;
    font-size: .68rem;
}

.pdf-sync-warning { color: #8a6500; background: #fff8df; }

.document-placeholder {
    min-height: 520px;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 22px;
    color: #61778c;
    background: #f1f6f9;
    font-size: .86rem;
    text-align: center;
}

.document-unavailable {
    flex-direction: column;
    gap: 9px;
}

.document-unavailable > i {
    color: #8aa1b3;
    font-size: 2rem;
}

.document-unavailable strong {
    color: #264860;
}

.pdf-fallback {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px;
    background: #e8eef2;
}

.pdf-fallback-frame {
    width: 100%;
    height: 70vh;
    min-height: 420px;
    border: 0;
    border-radius: 8px;
    background: #fff;
}

.pdf-fallback-hint {
    color: #61778c;
    font-size: 0.78rem;
}

.answer-sheet-card {
    flex: 0 0 auto;
    overflow: hidden;
    border-radius: 12px;
}

.submit-card {
    flex: 0 0 auto;
}

.submit-exam-button {
    min-width: 142px;
    white-space: nowrap;
}

.answer-legend {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    margin-top: 11px;
    color: #6c8194;
    font-size: .68rem;
}

.answer-legend span {
    display: inline-flex;
    align-items: center;
    gap: 6px;
}

.legend.current { background: #1687b0; border-color: #1687b0; }

.quick-nav-card,
.sync-info-card {
    padding: 12px;
    border-radius: 11px;
}

.quick-nav-card > header,
.sync-info-heading {
    margin-bottom: 10px;
    color: #193c55;
    font-size: .78rem;
    font-weight: 700;
}

.quick-nav-card .btn { font-size: .68rem; }

.sync-info-body {
    display: flex;
    align-items: flex-start;
    gap: 9px;
    color: #2680a7;
}

.sync-info-body > i { font-size: 1rem; }
.sync-info-body strong { display: block; color: #26465c; font-size: .72rem; }
.sync-info-body small { display: block; margin-top: 3px; color: #718294; font-size: .65rem; line-height: 1.4; }

.sync-toggle {
    flex: 0 0 auto;
    width: 31px;
    height: 18px;
    margin-left: auto;
    padding: 2px;
    border: 0;
    border-radius: 20px;
    background: #adb9c2;
}

.sync-toggle span { display: block; width: 14px; height: 14px; border-radius: 50%; background: #fff; transition: transform .16s ease; }
.sync-toggle.enabled { background: #159b6b; }
.sync-toggle.enabled span { transform: translateX(13px); }

/* ===================================================== */
/* ALTERNATIVAS DA QUESTÃO ACTUAL                         */
/* ===================================================== */

/* ===================================================== */
/* TEXTO DE APOIO (compreensão de texto)                 */
/* ===================================================== */

.passage-card {
    padding: 12px;
    border-radius: 11px;
    border-left: 3px solid #0d6efd;
}

.passage-header {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    margin-bottom: 10px;
}

.passage-header > div { flex: 1 1 auto; min-width: 0; }

.passage-header h6 {
    margin: 0;
    color: #173653;
    font-size: .85rem;
    font-weight: 700;
}

.passage-header small {
    display: block;
    margin-top: 3px;
    color: #708397;
    font-size: .68rem;
    line-height: 1.4;
}

.passage-body {
    max-height: 42vh;
    padding-right: 4px;
    overflow-y: auto;
    color: #33475a;
    font-size: .74rem;
    line-height: 1.6;
}

.passage-body p { margin-bottom: 9px; }

.passage-body p:last-child { margin-bottom: 0; }

.answer-options-card { padding: 12px; border-radius: 11px; }

.answer-options-header {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    margin-bottom: 10px;
}

.answer-options-header > div { flex: 1 1 auto; min-width: 0; }
.answer-options-header h6 { margin: 0; color: #193c55; font-size: .82rem; font-weight: 700; }
.answer-options-header small { display: block; margin-top: 3px; color: #718294; font-size: .64rem; line-height: 1.4; }

.answer-options-list {
    display: flex;
    flex-direction: column;
    gap: 7px;
}

/*
 * Letras A–E como botões: mesma largura para todas as questões, por
 * isso a linha fica sempre alinhada, independentemente de onde as
 * letras estão impressas no PDF.
 */
.answer-options-empty {
    margin: 0 14px 12px;
    padding: 10px 12px;
    border-radius: 10px;
    background: #fff6e5;
    border: 1px solid #f0c36d;
    color: #7a5300;
    font-size: .85rem;
}

.answer-letter-row {
    display: flex;
    gap: 8px;
    padding: 0 14px 12px;
}

.answer-letter-button {
    flex: 1 1 0;
    min-width: 0;
    height: 44px;
    padding: 0;
    border: 1.5px solid #ced4da;
    border-radius: 12px;
    background: #ffffff;
    color: #173653;
    font-size: 1rem;
    font-weight: 700;
    line-height: 1;
    transition: all .15s ease;
}

.answer-letter-button:hover { border-color: #86b7fe; background: #f4f9ff; }

.answer-letter-button.selected {
    border-color: #0d6efd;
    background: #0d6efd;
    color: #ffffff;
    box-shadow: 0 0 0 2px rgba(13, 110, 253, .18);
}

.answer-option {
    display: flex;
    align-items: flex-start;
    gap: 9px;
    width: 100%;
    padding: 8px 10px;
    border: 1.5px solid #dee2e6;
    border-radius: 10px;
    background: #ffffff;
    text-align: left;
    transition: all .15s ease;
}

.answer-option:hover { border-color: #86b7fe; background: #f4f9ff; }

.answer-option.selected {
    border-color: #0d6efd;
    background: #eaf3ff;
    box-shadow: 0 0 0 2px rgba(13, 110, 253, .14);
}

.answer-option-letter {
    flex: 0 0 auto;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    border: 1.5px solid #ced4da;
    border-radius: 50%;
    color: #173653;
    font-size: .72rem;
    font-weight: 700;
    line-height: 1;
}

.answer-option.selected .answer-option-letter {
    border-color: #0d6efd;
    background: #0d6efd;
    color: #ffffff;
}

.answer-option-text {
    min-width: 0;
    color: #2f4557;
    font-size: .72rem;
    line-height: 1.45;
    overflow-wrap: anywhere;
}

/* ===================================================== */
/* QUESTÕES                                               */
/* ===================================================== */

.question-card {

    scroll-margin-top: 8px;

    border-radius: 11px;

    transition: box-shadow 0.2s ease;

}

.question-card-current {
    border: 1px solid #79add0 !important;
    box-shadow: 0 3px 12px rgba(45, 96, 126, .12) !important;
}


.question-card:hover {

    box-shadow:
        0 8px 24px rgba(29, 53, 87, 0.10) !important;

}


.question-badge {

    min-width: 42px;

    height: 42px;

    padding: 0 6px;

    display: flex;

    align-items: center;

    justify-content: center;

    border-radius: 10px;

    background: #2d607e;

    color: #ffffff;

    font-weight: 700;

    font-size: 1.05rem;

}


.question-statement {

    white-space: pre-line;

    line-height: 1.65;

    font-size: 1.02rem;

    margin-bottom: 16px;

}


/* ===================================================== */
/* ALTERNATIVAS (CHECKBOX)                                */
/* ===================================================== */

.options-list {

    display: flex;

    flex-direction: row;

    flex-wrap: wrap;

    gap: 7px;

}


.option-row {

    display: flex;

    align-items: center;

    justify-content: center;

    gap: 6px;

    flex: 0 0 auto;

    width: 74px;

    padding: 5px 7px;

    border: 1.5px solid #dee2e6;

    border-radius: 12px;

    background: #ffffff;

    cursor: pointer;

    transition: all 0.15s ease;

    margin-bottom: 0;

}

.option-row:hover {

    border-color: #86b7fe;

    background: #f8fbff;

    transform: translateY(-1px);

}


.option-row.selected {

    border-color: #2d607e;

    background: #eaf1fb;

    box-shadow: 0 2px 10px rgba(29, 53, 87, 0.10);

}


.option-checkbox {

    width: 16px;

    height: 16px;

    margin: 0;

    accent-color: #2d607e;

    cursor: pointer;

    flex-shrink: 0;

}


.option-letter {

    min-width: 30px;

    width: 30px;

    height: 30px;

    display: flex;

    align-items: center;

    justify-content: center;

    border-radius: 50%;

    background: #f1f3f5;

    font-weight: 700;

    flex-shrink: 0;

    transition: all 0.15s ease;

}


.option-row.selected .option-letter {

    background: #2d607e;

    color: #ffffff;

}


/* ===================================================== */
/* FOLHA DE RESPOSTAS                                     */
/* ===================================================== */

.question-grid {

    display: grid;

    grid-template-columns: repeat(auto-fill, minmax(32px, 1fr));

    gap: 6px;

}


.question-number {

    aspect-ratio: 1;

    min-width: 0;

    border: 1px solid #dee2e6;

    border-radius: 8px;

    background: #ffffff;

    font-weight: 600;

    font-size: 0.72rem;

    transition: all 0.15s ease;

}


.question-number:hover {

    border-color: #2d607e;

    transform: translateY(-1px);

}


.question-number.answered {

    background: #d1e7dd;

    border-color: #198754;

    color: #146c43;

}

.question-number.current {
    border-color: #2d607e;
    background: #2d607e;
    color: #fff;
}


.legend {

    width: 14px;

    height: 14px;

    border: 1px solid #dee2e6;

    border-radius: 4px;

    display: inline-block;

    background: #ffffff;

}


.legend.answered {

    background: #198754;

    border-color: #198754;

}


/* ===================================================== */
/* SUBMISSÃO + TOAST                                      */
/* ===================================================== */

.submit-card {

    border-radius: 14px;

    border-left: 5px solid #198754;

}


.save-toast {

    position: fixed;

    bottom: 22px;

    right: 22px;

    z-index: 1080;

    background: #2d607e;

    color: #ffffff;

    padding: 12px 18px;

    border-radius: 12px;

    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.25);

    font-size: 0.92rem;

}


.save-toast-error {

    background: #b02a37;

}

@media (max-width: 1199.98px) {
    .document-card { position: static; height: auto; max-height: none; }
    .answers-column { position: static; max-height: none; overflow: visible; }
    .pdf-pages-scroll { flex: 0 0 auto; height: 72vh; min-height: 420px; }
    .document-placeholder { min-height: 420px; }
}

@media (max-width: 575.98px) {
    .pdf-pages-scroll { height: 68vh; min-height: 360px; }
    .document-placeholder { min-height: 360px; }
    .document-card-header,
    .answer-sheet-header { padding: 9px 11px; }
    .answer-count { font-size: .62rem; }
}

</style>
