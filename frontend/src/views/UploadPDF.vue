<script setup>
import { ref, computed, onMounted, onUnmounted } from "vue";
import { useRouter } from "vue-router";
import api from "../services/api.js";

// =====================================================
// ESTADO
// =====================================================

const router = useRouter();

const exams = ref([]);
const subjects = ref([]);

const selectedExamId = ref("");
const documents = ref([]);
const extractedCount = ref(0);

const loading = ref(false);
const loadingDocs = ref(false);
const uploading = ref("");        // "exam" | "answer_key" | ""
const extracting = ref(false);
const jobMessage = ref("");

const error = ref("");
const success = ref("");

const examFile = ref(null);
const answerFile = ref(null);

let pollTimer = null;
let disposed = false;
const asRevision = ref(false);
const audit = ref(null);
const checking = ref(false);
const showAll = ref(false);
const highlighted = computed(() => (audit.value || []).filter(row =>
    showAll.value || !row.document_id || !row.approved || row.pending ||
    row.approved !== row.expected || row.gaps.length || row.outcome
));

const checkDocuments = async () => {
    checking.value = true;
    error.value = "";
    try {
        audit.value = (await api.get("/exams/document-check")).data.exams || [];
    } catch (err) {
        error.value = err.response?.data?.message || "Não foi possível verificar os documentos.";
    } finally {
        checking.value = false;
    }
};

const selectExam = id => {
    selectedExamId.value = id;
    onSelectExam();
};

// =====================================================
// CARREGAR DADOS
// =====================================================

const loadExams = async () => {
    loading.value = true;
    error.value = "";

    try {
        const [examsRes, subjectsRes] = await Promise.all([
            api.get("/exams"),
            api.get("/subjects")
        ]);

        exams.value = examsRes.data.exams || [];
        subjects.value =
            subjectsRes.data.subjects || subjectsRes.data || [];
    } catch (err) {
        console.error("Erro ao carregar exames:", err);
        error.value =
            err.response?.data?.message ||
            "Não foi possível carregar os exames.";
    } finally {
        loading.value = false;
    }
};

const selectedExam = computed(() =>
    exams.value.find(exam => exam.id === Number(selectedExamId.value))
);

const getSubjectName = (exam) => {
    if (!exam) return "";

    const fromInclude = exam.subject?.name;

    if (fromInclude) return fromInclude;

    const subject = subjects.value.find(
        item => item.id === exam.subject_id
    );

    return subject ? subject.name : "—";
};

// =====================================================
// DOCUMENTOS
// =====================================================

const loadDocuments = async () => {
    if (!selectedExamId.value) {
        documents.value = [];
        extractedCount.value = 0;
        return;
    }

    loadingDocs.value = true;
    error.value = "";

    try {
        const [docsRes, questionsRes] = await Promise.all([
            api.get(`/exams/${selectedExamId.value}/documents`),
            api.get(
                `/extraction/exams/${selectedExamId.value}/questions`
            )
        ]);

        documents.value = docsRes.data.documents || [];
        extractedCount.value =
            (questionsRes.data.questions || []).length;
    } catch (err) {
        console.error("Erro ao carregar documentos:", err);
        error.value =
            err.response?.data?.message ||
            "Não foi possível carregar os documentos.";
    } finally {
        loadingDocs.value = false;
    }
};

const onSelectExam = () => {
    asRevision.value = false;
    success.value = "";
    error.value = "";
    examFile.value = null;
    answerFile.value = null;
    loadDocuments();
};

const documentsByType = (type) =>
    documents.value.filter(doc => doc.document_type === type);

const latestDocument = (type) => documentsByType(type)[0] || null;

// =====================================================
// UPLOAD
// =====================================================

const pickFile = (event, target) => {
    const file = event.target.files?.[0] || null;

    if (target === "exam") {
        examFile.value = file;
    } else {
        answerFile.value = file;
    }
};

const uploadDocument = async (documentType) => {
    error.value = "";
    success.value = "";

    const file =
        documentType === "exam" ? examFile.value : answerFile.value;

    if (!selectedExamId.value) {
        error.value = "Selecione um exame.";
        return;
    }

    if (!file) {
        error.value =
            documentType === "exam"
                ? "Escolha o PDF do enunciado."
                : "Escolha o PDF do gabarito.";
        return;
    }

    uploading.value = documentType;

    try {
        const formData = new FormData();
        formData.append("document", file);
        formData.append("document_type", documentType);
        if (documentType === "exam" && asRevision.value) formData.append("as_revision", "true");

        const response = await api.post(
            `/exams/${selectedExamId.value}/documents`,
            formData
        );

        success.value =
            response.data.message || "Documento enviado.";

        if (documentType === "exam") {
            if (asRevision.value) {
                await loadExams();
                selectedExamId.value = response.data.document.exam_id;
                asRevision.value = false;
                success.value = "Nova versão em rascunho. Extraia as questões e confirme o gabarito desta versão.";
            }
            audit.value = null;
            examFile.value = null;
        } else {
            answerFile.value = null;
        }

        await loadDocuments();
    } catch (err) {
        console.error("Erro no upload:", err);
        error.value =
            err.response?.data?.message ||
            "Não foi possível enviar o documento.";
    } finally {
        uploading.value = "";
    }
};

// =====================================================
// EXTRAÇÃO
// =====================================================

const recover = async (examId, documentId) => {
    const { data } = await api.post("/extraction/exams/" + examId + "/extract", {
        document_id: documentId
    });
    for (let i = 0; i < 300 && !disposed; i++) {
        const { data: result } = await api.get("/extraction/jobs/" + data.job.id);
        const job = result.job;
        if (job.status === "completed") return job.total_questions;
        if (job.status === "failed") throw new Error(job.error_message || "A leitura falhou.");
        await new Promise(resolve => { pollTimer = setTimeout(resolve, 1600); });
    }
    throw new Error("A leitura ainda pode estar em curso. Volte a verificar antes de repetir.");
};

const recoverRows = async rows => {
    extracting.value = true;
    error.value = "";
    success.value = "";
    let added = 0;
    let failed = 0;
    try {
        for (const [index, row] of rows.entries()) {
            if (disposed) return;
            jobMessage.value = (index + 1) + "/" + rows.length + " · " + row.title;
            try {
                const count = await recover(row.id, row.document_id);
                added += count;
                row.pending += count;
                row.outcome = count ? count + " novas para rever" : "Sem novos números";
            } catch (err) {
                failed++;
                row.outcome = err.response?.data?.message || err.message || "Falha de leitura.";
                if (rows.length === 1) error.value = row.outcome;
                if (err.response?.status === 401 || err.response?.status === 403) break;
            }
            row.selected = false;
        }
        if (selectedExamId.value) {
            const message = error.value;
            await loadDocuments();
            if (message) error.value = message;
        }
        if (added || !failed) success.value = added
            ? added + " novas questões para rever. Confirme a numeração, as alternativas e o gabarito."
            : "Nenhum número novo. As questões registadas foram preservadas.";
        if (failed && rows.length > 1) error.value = failed + " prova(s) precisam de atenção. Consulte a lista.";
    } finally {
        jobMessage.value = "";
        extracting.value = false;
    }
};

const extractDocument = documentId => recoverRows([{
    id: selectedExamId.value, title: selectedExam.value?.title, document_id: documentId
}]);

const openReview = () => {
    router.push({
        name: "ExamExtractionReview",
        params: { examId: selectedExamId.value }
    });
};

// =====================================================
// AUXILIARES
// =====================================================

const previewDocument = async doc => {
    const tab = window.open("about:blank", "_blank");
    if (tab) tab.opener = null;
    try {
        const { data } = await api.get("/exams/" + doc.exam_id + "/documents/" + doc.id + "/pdf",
            { responseType: "blob" });
        const url = URL.createObjectURL(data);
        if (tab) tab.location.replace(url);
        else {
            const link = document.createElement("a");
            link.href = url;
            link.download = doc.original_name;
            link.click();
        }
        setTimeout(() => URL.revokeObjectURL(url), 120000);
    } catch {
        tab?.close();
        error.value = "Não foi possível abrir o PDF. Confirme se o ficheiro continua no servidor.";
    }
};

const formatBytes = (size) => {
    if (!size) return "—";
    if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
    return `${(size / (1024 * 1024)).toFixed(1)} MB`;
};

const formatDate = (date) => {
    if (!date) return "—";
    return new Date(date).toLocaleString("pt-MZ", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
    });
};

const statusLabel = (status) => {
    const labels = {
        uploaded: "Enviado",
        processing: "A processar",
        processed: "Pronto",
        failed: "Erro"
    };
    return labels[status] || status;
};

const statusClass = (status) => {
    const classes = {
        uploaded: "text-bg-secondary",
        processing: "text-bg-info",
        processed: "text-bg-success",
        failed: "text-bg-danger"
    };
    return classes[status] || "text-bg-light";
};

const parsedAnswers = (doc) => {
    if (!doc?.parsed_answers) return null;

    try {
        const answers = JSON.parse(doc.parsed_answers);
        return Object.keys(answers).length > 0 ? answers : null;
    } catch {
        return null;
    }
};

const answersPreview = (answers) => {
    if (!answers) return "";

    return Object.keys(answers)
        .sort((a, b) => Number(a) - Number(b))
        .slice(0, 15)
        .map(number => `${number}-${answers[number]}`)
        .join("  ");
};

onMounted(loadExams);

onUnmounted(() => {
    disposed = true;
    if (pollTimer) clearTimeout(pollTimer);
});
</script>

<template>
    <div>
        <!-- HEADER -->
        <div class="d-flex justify-content-between align-items-center mb-4">
            <div>
                <h2 class="fw-bold mb-1">Documentos de exames</h2>

                <p class="text-muted mb-0">
                    Envie o PDF do enunciado, extraia as questões e
                    carregue o gabarito de respostas.
                </p>
            </div>

            <button
                type="button"
                class="btn btn-outline-primary"
                :disabled="!selectedExamId || extractedCount === 0"
                @click="openReview"
            >
                <i class="bi bi-clipboard-check me-2"></i>
                Rever questões
                <span v-if="extractedCount" class="badge text-bg-primary ms-2">
                    {{ extractedCount }}
                </span>
            </button>
        </div>

        <!-- ALERTS -->
        <div
            v-if="success"
            class="alert alert-success alert-dismissible fade show"
        >
            <i class="bi bi-check-circle me-2"></i>
            {{ success }}
            <button type="button" class="btn-close" @click="success = ''"></button>
        </div>

        <div v-if="error" class="alert alert-danger">
            <i class="bi bi-exclamation-triangle me-2"></i>
            {{ error }}
            <button type="button" class="btn-close" @click="error = ''"></button>
        </div>

        <section class="card border-0 shadow-sm mb-4 p-3">
            <div class="d-flex align-items-center flex-wrap gap-2">
                <button class="btn btn-outline-primary" :disabled="checking || extracting || !!uploading"
                        @click="checkDocuments">{{ checking ? 'A verificar…' : 'Verificar todos os exames' }}</button>
                <template v-if="audit">
                    <label><input type="checkbox" v-model="showAll" /> Mostrar todos ({{ audit.length }})</label>
                    <button class="btn btn-primary ms-auto" @click="recoverRows(highlighted.filter(row => row.selected))"
                            :disabled="checking || extracting || !!uploading || !highlighted.some(row => row.selected)">
                        Recuperar seleccionados
                    </button>
                </template>
            </div>
            <div v-if="audit" class="mt-3">
                <p class="small mb-2">A verificação compara os registos e procura os PDFs. Só a recuperação lê as páginas.
                    Os saltos podem estar previstos na prova. Mantenha esta janela aberta durante a leitura.</p>
                <div class="table-responsive" style="max-height: 360px">
                    <table class="table align-middle table-sm mb-0">
                        <thead><tr><th>Leitura</th><th>Exame</th><th>PDF</th><th>Aprovadas</th>
                            <th>Por rever</th><th>Saltos entre números</th><th>Resultado</th></tr></thead>
                        <tbody>
                            <tr v-for="row in highlighted" :key="row.id">
                                <td><input type="checkbox" v-model="row.selected" :aria-label="'Recuperar ' + row.title"
                                           :disabled="!row.document_id || extracting" /></td>
                                <td><button type="button" class="btn btn-link btn-sm p-0 text-start"
                                            :disabled="extracting || !!uploading" @click="selectExam(row.id)">{{ row.title }}</button></td>
                                <td :class="row.document_id ? 'text-success' : 'text-danger'">
                                    {{ row.document_id ? 'Encontrado' : row.registered ? 'Repor PDF' : 'Enviar PDF' }}
                                </td>
                                <td>{{ row.approved }}</td><td>{{ row.pending }}</td>
                                <td>{{ row.gaps.join(', ') || '—' }}</td><td>{{ row.outcome || '—' }}</td>
                            </tr>
                            <tr v-if="!highlighted.length"><td colspan="7">Sem alertas nos registos verificados.</td></tr>
                        </tbody>
                    </table>
                </div>
            </div>
        </section>

        <!-- SELEÇÃO DE EXAME -->
        <div class="card border-0 shadow-sm mb-4">
            <div class="card-body">
                <label class="form-label fw-semibold">
                    <i class="bi bi-journal-text me-2"></i>
                    Exame
                </label>

                <select
                    v-model="selectedExamId"
                    class="form-select"
                    :disabled="loading || extracting || !!uploading"
                    @change="onSelectExam"
                >
                    <option value="">
                        {{ loading ? "A carregar exames..." : "Selecione um exame" }}
                    </option>

                    <option
                        v-for="exam in exams"
                        :key="exam.id"
                        :value="exam.id"
                    >
                        #{{ exam.id }} — {{ exam.title }}
                        ({{ exam.year }}) · {{ getSubjectName(exam) }}
                    </option>
                </select>
            </div>
        </div>

        <!-- PROGRESSO DA EXTRAÇÃO -->
        <div
            v-if="extracting"
            class="alert alert-info d-flex align-items-center"
        >
            <div class="spinner-border spinner-border-sm me-3"></div>
            <div>
                <strong>A extrair questões</strong> —
                {{ jobMessage || "A processar o documento..." }}
            </div>
        </div>

        <!-- DOCUMENTOS -->
        <div v-if="selectedExamId" class="row g-4">

            <!-- ENUNCIADO -->
            <div class="col-lg-6">
                <div class="card border-0 shadow-sm h-100">
                    <div class="card-header bg-white py-3">
                        <h6 class="mb-0 fw-semibold">
                            <i class="bi bi-file-earmark-text me-2"></i>
                            Enunciado (PDF do exame)
                        </h6>
                    </div>

                    <div class="card-body">
                        <div class="mb-3">
                            <input
                                type="file"
                                class="form-control"
                                accept="application/pdf"
                                @change="pickFile($event, 'exam')"
                            />

                            <div class="form-text">
                                PDF com texto ou páginas fotografadas. O sistema tenta uma segunda leitura se detectar falhas.
                            </div>
                            <div class="mt-2" v-if="extractedCount || selectedExam?.status === 'published'">
                                <label><input type="checkbox" v-model="asRevision" />
                                    Criar versão separada para revisão</label>
                                <p class="small text-muted mb-0">Use esta opção se a numeração mudou. A versão publicada
                                    e os resultados dos alunos mantêm-se intactos.</p>
                            </div>
                        </div>

                        <button
                            type="button"
                            class="btn btn-primary"
                            :disabled="extracting || !!uploading || !examFile"
                            @click="uploadDocument('exam')"
                        >
                            <span
                                v-if="uploading === 'exam'"
                                class="spinner-border spinner-border-sm me-2"
                            ></span>
                            <i v-else class="bi bi-upload me-2"></i>
                            Enviar enunciado
                        </button>

                        <hr />

                        <!-- lista de documentos -->
                        <div v-if="loadingDocs" class="text-center py-3">
                            <div class="spinner-border spinner-border-sm text-primary"></div>
                        </div>

                        <div
                            v-else-if="documentsByType('exam').length === 0"
                            class="text-muted"
                        >
                            Nenhum enunciado enviado.
                        </div>

                        <ul v-else class="list-group list-group-flush">
                            <li
                                v-for="doc in documentsByType('exam')"
                                :key="doc.id"
                                class="list-group-item px-0"
                            >
                                <div class="d-flex justify-content-between align-items-start">
                                    <div>
                                        <button class="btn btn-link fw-semibold text-start p-0" type="button"
                                                :disabled="doc.available === false" @click="previewDocument(doc)">
                                            {{ doc.original_name }}
                                        </button>
                                        <div v-if="doc.available === false" class="text-danger small">
                                            Ficheiro em falta. Reponha o PDF original.
                                        </div>

                                        <div class="text-muted small">
                                            {{ formatBytes(doc.file_size) }}
                                            <template v-if="doc.pages">
                                                · {{ doc.pages }} página(s)
                                            </template>
                                            · {{ formatDate(doc.createdAt) }}
                                        </div>
                                    </div>

                                    <span
                                        class="badge"
                                        :class="statusClass(doc.status)"
                                    >
                                        {{ statusLabel(doc.status) }}
                                    </span>
                                </div>

                                <button
                                    type="button"
                                    class="btn btn-sm btn-outline-primary mt-2"
                                    :disabled="extracting || !!uploading || doc.available === false"
                                    @click="extractDocument(doc.id)"
                                >
                                    <i class="bi bi-magic me-1"></i>
                                    {{ extractedCount ? "Recuperar questões em falta" : "Extrair questões" }}
                                </button>
                            </li>
                        </ul>
                    </div>
                </div>
            </div>

            <!-- GABARITO -->
            <div class="col-lg-6">
                <div class="card border-0 shadow-sm h-100">
                    <div class="card-header bg-white py-3">
                        <h6 class="mb-0 fw-semibold">
                            <i class="bi bi-list-check me-2"></i>
                            Gabarito (PDF de respostas)
                        </h6>
                    </div>

                    <div class="card-body">
                        <div class="mb-3">
                            <input
                                type="file"
                                class="form-control"
                                accept="application/pdf"
                                @change="pickFile($event, 'answer_key')"
                            />

                            <div class="form-text">
                                PDF com as respostas corretas, no formato
                                "1-A", "2-B", ...
                            </div>
                        </div>

                        <button
                            type="button"
                            class="btn btn-primary"
                            :disabled="extracting || !!uploading || !answerFile"
                            @click="uploadDocument('answer_key')"
                        >
                            <span
                                v-if="uploading === 'answer_key'"
                                class="spinner-border spinner-border-sm me-2"
                            ></span>
                            <i v-else class="bi bi-upload me-2"></i>
                            Enviar gabarito
                        </button>

                        <hr />

                        <div v-if="loadingDocs" class="text-center py-3">
                            <div class="spinner-border spinner-border-sm text-primary"></div>
                        </div>

                        <div
                            v-else-if="latestDocument('answer_key') === null"
                            class="text-muted"
                        >
                            Nenhum gabarito enviado.
                        </div>

                        <template v-else>
                            <div
                                v-for="doc in documentsByType('answer_key')"
                                :key="doc.id"
                                class="mb-3"
                            >
                                <div class="d-flex justify-content-between align-items-start">
                                    <button class="btn btn-link fw-semibold text-start p-0" type="button"
                                                :disabled="doc.available === false" @click="previewDocument(doc)">
                                            {{ doc.original_name }}
                                        </button>
                                        <div v-if="doc.available === false" class="text-danger small">
                                            Ficheiro em falta. Reponha o PDF original.
                                        </div>

                                    <span
                                        class="badge"
                                        :class="statusClass(doc.status)"
                                    >
                                        {{ statusLabel(doc.status) }}
                                    </span>
                                </div>

                                <div class="text-muted small">
                                    {{ formatBytes(doc.file_size) }}
                                    · {{ formatDate(doc.createdAt) }}
                                </div>

                                <div
                                    v-if="parsedAnswers(doc)"
                                    class="badge text-bg-success mt-1"
                                >
                                    <i class="bi bi-check2-all me-1"></i>
                                    {{ Object.keys(parsedAnswers(doc)).length }}
                                    respostas lidas
                                </div>

                                <div
                                    v-else
                                    class="badge text-bg-warning mt-1"
                                >
                                    <i class="bi bi-exclamation-circle me-1"></i>
                                    0 respostas lidas — verifique o formato
                                </div>

                                <div
                                    v-if="parsedAnswers(doc)"
                                    class="small text-muted mt-1"
                                >
                                    {{ answersPreview(parsedAnswers(doc)) }}
                                    <template
                                        v-if="
                                            Object.keys(parsedAnswers(doc)).length > 15
                                        "
                                    >
                                        ...
                                    </template>
                                </div>
                            </div>
                        </template>
                    </div>
                </div>
            </div>
        </div>

        <!-- SEM EXAME SELECIONADO -->
        <div v-else class="text-center text-muted py-5">
            <i class="bi bi-inbox" style="font-size: 2rem;"></i>
            <p class="mt-2 mb-0">
                Selecione um exame para gerir os seus documentos.
            </p>
        </div>
    </div>
</template>
