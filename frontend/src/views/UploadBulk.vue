<script setup>
import { ref, computed, onMounted, onUnmounted } from "vue";
import { useRouter } from "vue-router";
import api from "../services/api.js";

// =====================================================
// UPLOAD EM MASSA DE EXAMES
//
// Dois depósitos:
//   - enunciados (20-30 PDFs): cria os exames pela
//     capa (disciplina, ano, variante, duração) e
//     extrai as questões em fila;
//   - brochuras de respostas (2-3 PDFs): detecta as
//     secções (disciplina + ano) e aplica as respostas
//     às questões extraídas.
//
// O lote corre no backend; aqui só se faz poll do
// progresso.
// =====================================================

const router = useRouter();

const examFiles = ref([]);
const brochureFiles = ref([]);

const uploading = ref("");        // "exams" | "brochures" | ""
const publishing = ref(false);
const batch = ref(null);
const error = ref("");
const success = ref("");

let pollTimer = null;
let publishTimer = null;

// -------------------------------------------------
// SELECÇÃO DE FICHEIROS
// -------------------------------------------------

const pickFiles = (event, target) => {
    const list = Array.from(event.target.files || []);

    if (target === "exams") {
        examFiles.value = list;
    } else {
        brochureFiles.value = list;
    }

    error.value = "";
    success.value = "";
};

const clearInput = (event) => {
    event.target.value = "";
};

// -------------------------------------------------
// ENVIO
// -------------------------------------------------

const send = async (kind) => {
    error.value = "";
    success.value = "";

    const files =
        kind === "exams" ? examFiles.value : brochureFiles.value;

    if (files.length === 0) {
        error.value =
            kind === "exams"
                ? "Escolha pelo menos um PDF de enunciado."
                : "Escolha pelo menos uma brochura PDF.";
        return;
    }

    uploading.value = kind;

    try {
        const formData = new FormData();

        for (const file of files) {
            formData.append("files", file);
        }

        const response = await api.post(
            kind === "exams"
                ? "/bulk-upload/exams"
                : "/bulk-upload/brochures",
            formData,
            {
                headers: {
                    "Content-Type": "multipart/form-data"
                }
            }
        );

        batch.value = response.data.batch;
        success.value = response.data.message;

        if (kind === "exams") {
            examFiles.value = [];
        } else {
            brochureFiles.value = [];
        }

        pollBatch();
    } catch (err) {
        console.error("Erro no upload em massa:", err);
        error.value =
            err.response?.data?.message ||
            "Não foi possível enviar os ficheiros.";
    } finally {
        uploading.value = "";
    }
};

// -------------------------------------------------
// PROGRESSO
// -------------------------------------------------

const pollBatch = async () => {
    if (!batch.value) {
        return;
    }

    const check = async () => {
        try {
            const response = await api.get(
                `/bulk-upload/batches/${batch.value.id}`
            );

            batch.value = response.data.batch;

            if (batch.value.status === "processing") {
                pollTimer = setTimeout(check, 2000);
            } else {
                const failed = batch.value.items.filter(
                    (item) => item.status === "failed"
                ).length;

                if (batch.value.status === "failed" || failed) {
                    success.value = "";
                    error.value = batch.value.status === "failed"
                        ? `O lote falhou (${failed} ficheiro(s)). Consulte os erros abaixo.`
                        : `Lote concluído com ${failed} falha(s). Consulte os erros abaixo.`;
                } else {
                    success.value = "Lote concluído com sucesso.";
                }
            }
        } catch (err) {
            console.error("Erro ao consultar o lote:", err);
            error.value =
                err.response?.data?.message ||
                "Não foi possível consultar o progresso.";
        }
    };

    await check();
};

const batchState = computed(() => {
    const current = batch.value;
    if (current?.status === "completed" &&
        current.items.some(item => item.status === "failed")) {
        return "partial";
    }
    return current?.status;
});

const progress = computed(() => {
    if (!batch.value) {
        return 0;
    }

    const total = batch.value.total || 1;
    return Math.round((batch.value.done / total) * 100);
});

// -------------------------------------------------
// PUBLICAR
//
// Publicar torna o exame visível ao aluno, mas o
// aluno só VÊ as questões quando elas estão
// APROVadas. Por isso o botão mostra quantas
// questões estão aprovadas e avisa se for zero.
//
// A publicação cria um tópico com o NOME do exame
// (ex.: "Matemática II 2020"), atribui-o às questões
// pendentes, aprova-as automaticamente e publica.
// -------------------------------------------------

const publishableItems = computed(() => {
    if (!batch.value) return [];

    const seen = new Set();

    return batch.value.items.filter((item) => {
        if (!item.exam_id || item.status !== "done") {
            return false;
        }
        if (seen.has(item.exam_id)) return false;
        seen.add(item.exam_id);
        return true;
    });
});

const unapprovedCount = computed(() =>
    publishableItems.value.filter(
        (item) => !item.published && (item.approved || 0) === 0
    ).length
);

const publishAll = async () => {
    error.value = "";
    success.value = "";
    publishing.value = true;

    try {
        const response = await api.post(
            `/bulk-upload/batches/${batch.value.id}/publish`
        );

        batch.value = response.data.batch;

        // A publicação corre em segundo plano (a aprovação
        // de ~50 questões/exame demora). Faz-se poll do
        // progresso em publish.status/done/total.
        await pollPublish();
    } catch (err) {
        console.error("Erro ao publicar:", err);
        error.value =
            err.response?.data?.message ||
            "Não foi possível publicar os exames.";
        publishing.value = false;
    }
};

const pollPublish = async () => {
    const check = async () => {
        try {
            const response = await api.get(
                `/bulk-upload/batches/${batch.value.id}`
            );

            batch.value = response.data.batch;

            const pub = batch.value.publish;

            if (pub && pub.status === "processing") {
                publishTimer = setTimeout(check, 2500);
                return;
            }
            publishing.value = false;

            if (pub && pub.status === "completed") {
                const results = pub.results || [];
                const withPending = results.filter(
                    (r) => r.ok && r.pending_review > 0
                ).length;

                success.value =
                    pub.message +
                    (withPending
                        ? ` ${withPending} exame(s) têm questões ` +
                          "por rever — abra a revisão."
                        : "");
            } else if (pub && pub.status === "failed") {
                error.value =
                    pub.message || "A publicação falhou.";
            }
        } catch (err) {
            console.error("Erro ao consultar publicação:", err);
            publishing.value = false;
            error.value =
                err.response?.data?.message ||
                "Não foi possível consultar a publicação.";
        }
    };

    await check();
};

// Publicar um exame específico (botão por linha).
const publishOne = async (examId) => {
    error.value = "";
    success.value = "";

    try {
        await api.post(`/exams/${examId}/publish`);

        // Reflete o estado na linha.
        for (const item of batch.value.items) {
            if (item.exam_id === examId) {
                item.published = true;
            }
        }

        success.value = "Exame publicado.";
    } catch (err) {
        console.error("Erro ao publicar:", err);
        error.value =
            err.response?.data?.message ||
            "Não foi possível publicar o exame.";
    }
};

// -------------------------------------------------
// AUXILIARES
// -------------------------------------------------

const openReview = (examId) => {
    router.push({
        name: "ExamExtractionReview",
        params: { examId }
    });
};

const statusLabel = (status) => {
    const labels = {
        queued: "Na fila",
        processing: "A processar",
        done: "Concluído",
        completed: "Concluído",
        partial: "Concluído com falhas",
        skipped: "Ignorado",
        failed: "Erro"
    };
    return labels[status] || status;
};

const statusClass = (status) => {
    const classes = {
        queued: "text-bg-secondary",
        processing: "text-bg-info",
        done: "text-bg-success",
        completed: "text-bg-success",
        partial: "text-bg-warning",
        skipped: "text-bg-secondary",
        failed: "text-bg-danger"
    };
    return classes[status] || "text-bg-light";
};

const subjectLabel = (name) => {
    if (!name) return "—";
    return name[0].toUpperCase() + name.slice(1);
};

const fileSummary = (target) => {
    const files =
        target === "exams" ? examFiles.value : brochureFiles.value;

    if (files.length === 0) {
        return "Nenhum ficheiro seleccionado.";
    }

    const totalSize = files.reduce(
        (sum, file) => sum + file.size,
        0
    );

    return (
        `${files.length} ficheiro(s) · ` +
        `${(totalSize / (1024 * 1024)).toFixed(1)} MB`
    );
};

onMounted(() => {
    // Retoma o lote em curso, se a página foi recarregada
    // com a sessão ainda activa (o lote vive na memória
    // do backend; se o servidor reiniciou, 404 e começa-se
    // de novo).
    api.get("/bulk-upload/batches")
        .then((response) => {
            const active = (response.data.batches || []).find(
                (item) => item.status === "processing"
            );

            if (active) {
                batch.value = active;
                pollBatch();
            }
        })
        .catch(() => {
            // sem lotes anteriores — comportamento normal
        });
});

onUnmounted(() => {
    if (pollTimer) clearTimeout(pollTimer);
    if (publishTimer) clearTimeout(publishTimer);
});
</script>

<template>
    <div>
        <!-- HEADER -->
        <div class="mb-4">
            <h2 class="fw-bold mb-1">Upload em massa</h2>

            <p class="text-muted mb-0">
                Envie 20–30 PDFs de enunciados e 2–3 brochuras de
                respostas. O sistema cria os exames pela capa,
                extrai as questões e aplica os gabaritos.
            </p>
        </div>

        <!-- ALERTS -->
        <div
            v-if="success"
            class="alert alert-success alert-dismissible fade show"
        >
            <i class="bi bi-check-circle me-2"></i>
            {{ success }}
            <button
                type="button"
                class="btn-close"
                @click="success = ''"
            ></button>
        </div>

        <div v-if="error" class="alert alert-danger">
            <i class="bi bi-exclamation-triangle me-2"></i>
            {{ error }}
            <button
                type="button"
                class="btn-close"
                @click="error = ''"
            ></button>
        </div>

        <!-- PROGRESSO -->
        <div v-if="batch" class="card border-0 shadow-sm mb-4">
            <div class="card-header bg-white py-3 d-flex justify-content-between align-items-center">
                <h6 class="mb-0 fw-semibold">
                    <i class="bi bi-hourglass-split me-2"></i>
                    Lote {{ batch.id }}
                </h6>

                <span class="badge" :class="statusClass(batchState)">
                    {{ statusLabel(batchState) }}
                </span>

                <!-- PUBLICAR (só depois de concluído) -->
                <div
                    v-if="
                        batch.status === 'completed' &&
                        publishableItems.length > 0
                    "
                    class="d-flex align-items-center ms-3"
                >
                    <div
                        v-if="publishing && batch.publish"
                        class="me-3"
                        style="min-width: 180px;"
                    >
                        <small class="text-muted d-block">
                            {{ batch.publish.message || 'A publicar...' }}
                            {{ batch.publish.done }}/{{ batch.publish.total }}
                        </small>
                        <div
                            class="progress"
                            role="progressbar"
                            style="height: 6px;"
                        >
                            <div
                                class="progress-bar progress-bar-striped progress-bar-animated bg-success"
                                :style="{
                                    width:
                                        (batch.publish.total
                                            ? (batch.publish.done / batch.publish.total) * 100
                                            : 0) + '%'
                                }"
                            ></div>
                        </div>
                    </div>

                    <button
                        type="button"
                        class="btn btn-sm btn-success"
                        :disabled="publishing"
                        @click="publishAll"
                    >
                        <span
                            v-if="publishing"
                            class="spinner-border spinner-border-sm me-1"
                        ></span>
                        <i v-else class="bi bi-send me-1"></i>
                        {{ publishing ? 'A publicar...' : 'Publicar exames' }}
                        <span class="badge text-bg-light ms-1">
                            {{ publishableItems.length }}
                        </span>
                    </button>
                </div>
            </div>

            <div class="card-body">
                <div class="d-flex justify-content-between mb-1">
                    <small class="text-muted">
                        {{ batch.message || "A preparar..." }}
                    </small>

                    <small class="text-muted">
                        {{ batch.done }}/{{ batch.total }}
                    </small>
                </div>

                <div
                    class="progress"
                    role="progressbar"
                    style="height: 10px;"
                >
                    <div
                        class="progress-bar progress-bar-striped"
                        :class="{
                            'progress-bar-animated': batchState === 'processing',
                            'bg-danger': batchState === 'failed',
                            'bg-warning': batchState === 'partial'
                        }"
                        :style="{ width: progress + '%' }"
                    ></div>
                </div>

                <!-- TABELA DE ITENS -->
                <div class="table-responsive mt-3">
                    <table class="table table-sm align-middle mb-0">
                        <thead>
                            <tr>
                                <th>Ficheiro</th>
                                <th>Disciplina</th>
                                <th>Ano</th>
                                <th>Exame</th>
                                <th class="text-center">Questões</th>
                                <th class="text-center">Aplicadas</th>
                                <th>Estado</th>
                                <th></th>
                            </tr>
                        </thead>

                        <tbody>
                            <tr
                                v-for="(item, index) in batch.items"
                                :key="index"
                            >
                                <td class="small">
                                    {{ item.file_name }}
                                </td>

                                <td>
                                    {{ subjectLabel(item.subject) }}
                                    <span
                                        v-if="item.variant"
                                        class="badge text-bg-light ms-1"
                                    >
                                        {{ item.variant }}
                                    </span>
                                </td>

                                <td>{{ item.year ?? "—" }}</td>

                                <td class="small">
                                    {{ item.exam_title || "—" }}
                                </td>

                                <td class="text-center">
                                    {{ item.questions || "—" }}
                                </td>

                                <td class="text-center">
                                    <span
                                        v-if="item.applied"
                                        class="badge text-bg-success"
                                    >
                                        {{ item.applied }}
                                    </span>
                                    <span v-else>—</span>
                                </td>

                                <td>
                                    <span
                                        class="badge"
                                        :class="statusClass(item.status)"
                                    >
                                        {{ statusLabel(item.status) }}
                                    </span>

                                    <div
                                        v-if="item.error"
                                        class="small text-danger mt-1"
                                        style="max-width: 260px;"
                                    >
                                        {{ item.error }}
                                    </div>

                                    <div
                                        v-else-if="item.message"
                                        class="small text-muted mt-1"
                                        style="max-width: 260px;"
                                    >
                                        {{ item.message }}
                                    </div>

                                    <div
                                        v-if="
                                            item.no_answer &&
                                            item.no_answer.length
                                        "
                                        class="small text-warning mt-1"
                                    >
                                        sem resposta: {{ item.no_answer.join(", ") }}
                                    </div>

                                    <!-- ESTADO DE PUBLICAÇÃO -->
                                    <div
                                        v-if="item.exam_id && item.status === 'done'"
                                        class="small mt-1"
                                    >
                                        <span
                                            v-if="item.published"
                                            class="badge text-bg-success"
                                        >
                                            <i class="bi bi-check2 me-1"></i>
                                            Publicado
                                        </span>

                                        <span
                                            v-else
                                            class="badge text-bg-secondary"
                                        >
                                            Em revisão
                                        </span>

                                        <div
                                            v-if="item.publication_message && !item.published"
                                            class="small text-warning mt-1"
                                        >
                                            {{ item.publication_message }}. Corrija as questões e use o botão Publicar.
                                        </div>

                                        <span
                                            v-if="item.published"
                                            class="ms-1"
                                            :class="
                                                (item.approved || 0) > 0
                                                    ? 'text-success'
                                                    : 'text-danger'
                                            "
                                        >
                                            {{ item.approved || 0 }}/{{ item.questions }} aprovadas
                                        </span>
                                    </div>
                                </td>

                                <td>
                                    <button
                                        v-if="item.exam_id && item.questions"
                                        type="button"
                                        class="btn btn-sm btn-outline-primary"
                                        title="Rever e aprovar questões"
                                        @click="openReview(item.exam_id)"
                                    >
                                        <i class="bi bi-clipboard-check"></i>
                                    </button>

                                    <button
                                        v-if="
                                            item.exam_id &&
                                            item.status === 'done' &&
                                            !item.published
                                        "
                                        type="button"
                                        class="btn btn-sm btn-outline-success ms-1"
                                        title="Publicar este exame"
                                        @click="publishOne(item.exam_id)"
                                    >
                                        <i class="bi bi-send"></i>
                                    </button>
                                </td>
                            </tr>
                        </tbody>
                    </table>
                </div>
            </div>
        </div>

        <!-- DEPÓSITOS -->
        <div class="row g-4">

            <!-- ENUNCIADOS -->
            <div class="col-lg-6">
                <div class="card border-0 shadow-sm h-100">
                    <div class="card-header bg-white py-3">
                        <h6 class="mb-0 fw-semibold">
                            <i class="bi bi-file-earmark-text me-2"></i>
                            Enunciados (até 40 PDFs)
                        </h6>
                    </div>

                    <div class="card-body">
                        <div
                            class="border rounded p-4 text-center mb-3 bg-light"
                        >
                            <i
                                class="bi bi-cloud-arrow-up text-primary"
                                style="font-size: 2rem;"
                            ></i>

                            <p class="mt-2 mb-2 small text-muted">
                                Arraste os PDFs ou clique para escolher.
                                Um exame por ficheiro.
                            </p>

                            <input
                                type="file"
                                class="form-control"
                                accept="application/pdf"
                                multiple
                                @change="pickFiles($event, 'exams')"
                            />

                            <div class="form-text mt-2">
                                {{ fileSummary("exams") }}
                            </div>
                        </div>

                        <button
                            type="button"
                            class="btn btn-primary"
                            :disabled="
                                uploading !== '' || examFiles.length === 0
                            "
                            @click="send('exams')"
                        >
                            <span
                                v-if="uploading === 'exams'"
                                class="spinner-border spinner-border-sm me-2"
                            ></span>
                            <i v-else class="bi bi-upload me-2"></i>
                            Enviar e extrair enunciados
                        </button>

                        <div class="form-text mt-2">
                            A capa é lida para detectar disciplina, ano,
                            variante e duração. Depois as questões são
                            extraídas uma a uma, em fila.
                        </div>
                    </div>
                </div>
            </div>

            <!-- BROCHURAS -->
            <div class="col-lg-6">
                <div class="card border-0 shadow-sm h-100">
                    <div class="card-header bg-white py-3">
                        <h6 class="mb-0 fw-semibold">
                            <i class="bi bi-list-check me-2"></i>
                            Brochuras de respostas (2–3 PDFs)
                        </h6>
                    </div>

                    <div class="card-body">
                        <div
                            class="border rounded p-4 text-center mb-3 bg-light"
                        >
                            <i
                                class="bi bi-cloud-arrow-up text-success"
                                style="font-size: 2rem;"
                            ></i>

                            <p class="mt-2 mb-2 small text-muted">
                                Arraste as brochuras resolvidas (uma por
                                disciplina, com vários anos).
                            </p>

                            <input
                                type="file"
                                class="form-control"
                                accept="application/pdf"
                                multiple
                                @change="pickFiles($event, 'brochures')"
                            />

                            <div class="form-text mt-2">
                                {{ fileSummary("brochures") }}
                            </div>
                        </div>

                        <button
                            type="button"
                            class="btn btn-success"
                            :disabled="
                                uploading !== '' || brochureFiles.length === 0
                            "
                            @click="send('brochures')"
                        >
                            <span
                                v-if="uploading === 'brochures'"
                                class="spinner-border spinner-border-sm me-2"
                            ></span>
                            <i v-else class="bi bi-upload me-2"></i>
                            Aplicar respostas das brochuras
                        </button>

                        <div class="form-text mt-2">
                            As secções são detectadas pelos cabeçalhos
                            ("Exame de Química - 2019", "…Biologia 2021-II")
                            e as respostas são cruzadas com as questões
                            extraídas por texto.
                        </div>
                    </div>
                </div>
            </div>
        </div>

        <!-- NOTA -->
        <div class="alert alert-light border mt-4 mb-0">
            <i class="bi bi-info-circle me-2"></i>
            Depois do lote, revise e aprove as questões em cada exame
            antes de publicar. Exames já existentes (mesmo título) são
            reaproveitados — a extração não é repetida.
        </div>
    </div>
</template>
