import fs from "fs";
import path from "path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import {
    Exam,
    ExamDocument,
    ExamExtractionJob,
    ExamQuestion,
    ExtractedQuestion,
    ExtractedQuestionOption,
    Subject,
    Topic
} from "../models/index.js";

import ExamDocumentService from "./examDocumentService.js";
import { readCover, readPhoto } from "./examPdfReader.js";
import PdfExtractionService
    from "./pdfExtractionService.js";
import ExamExtractionService
    from "./examExtractionService.js";
import ExamService from "./examService.js";
import ExtractedQuestionService
    from "./extractedQuestionService.js";
import {
    readBrochure,
    applySectionToQuestions,
    findDiscipline,
    findVariant
} from "./brochureAnswerService.js";

const execFileAsync = promisify(execFile);

const getOcrPython = () => {
    const configured = process.env.OCR_PYTHON?.trim();
    if (configured) return configured;

    // A pasta do serviço pode diferir da pasta onde o Node arrancou.
    const windows = process.platform === "win32";
    const localPython = fileURLToPath(
        new URL(windows
            ? "../../.venv-ocr/Scripts/python.exe"
            : "../../.venv-ocr/bin/python", import.meta.url)
    );

    if (fs.existsSync(localPython)) return localPython;
    return windows ? "python" : "python3";
};

const createSearchablePdf = async (file) => {
    const scriptPath = fileURLToPath(
        new URL("../../scripts/reocr_pdfs.py", import.meta.url)
    );
    const sourceDir = path.dirname(file.path);
    const outputDir = path.join(sourceDir, "ocr");

    try {
        await fs.promises.mkdir(outputDir, { recursive: true });
        await execFileAsync(
            getOcrPython(),
            [scriptPath, sourceDir, outputDir, file.filename],
            {
                timeout: 5 * 60 * 1000,
                maxBuffer: 8 * 1024 * 1024,
                env: process.env
            }
        );
    } catch (error) {
        console.error("[bulk-upload] Falha ao executar OCR", {
            code: error.code, syscall: error.syscall, signal: error.signal,
            detail: (error.stderr || error.stdout || error.message || "").slice(-1000)
        });
        if (error.killed) {
            throw new Error("O OCR excedeu o tempo limite de cinco minutos.", { cause: error });
        }
        if (error.syscall?.startsWith("spawn") &&
            (error.code === "EACCES" || error.code === "EPERM")) {
            throw new Error(
                `OCR (${error.code}): o servidor recusou a execução do Python. ` +
                "Verifique OCR_PYTHON e as permissões da conta do serviço."
            );
        }
        if (error.code === "ENOENT") {
            throw new Error(
                "OCR (ENOENT): Python não encontrado. Verifique OCR_PYTHON."
            );
        }
        throw new Error(
            "Falha no OCR. Consulte os registos do servidor e verifique " +
            "o PyMuPDF, o Tesseract e os dados de idioma."
        );
    }

    const searchablePath = path.join(outputDir, file.filename);

    if (!fs.existsSync(searchablePath)) {
        throw new Error(
            `O OCR não gerou um PDF pesquisável para ${file.originalname}.`
        );
    }

    return searchablePath;
};

// =====================================================
// UPLOAD EM MASSA DE EXAMES
//
// Uma página só, dois depósitos:
//   - 20 a 30 PDFs de ENUNCIADOS  -> cria os exames
//     pela capa (disciplina, ano, variante, duração,
//     nº de questões) e corre a extração em fila;
//   - 2 a 3 BROCHURAS de respostas -> detecta as
//     secções automaticamente (disciplina + ano +
//     variante) e aplica as respostas às questões
//     extraídas (mesma lógica de apply_brochure_answers).
//
// O lote é processado EM SEGUNDO PLANO; o frontend
// consulta GET /bulk-upload/batches/:id até "completed".
// =====================================================

// -------------------------------------------------
// LOTES EM MEMÓRIA (progresso da sessão actual)
// -------------------------------------------------

const batches = new Map();

const MAX_BATCHES = 20;

const newBatch = (kind, items) => {

    const id = `bulk-${Date.now()}-${Math.round(Math.random() * 1E6)}`;

    const batch = {
        id,
        kind,                       // "exams" | "brochures"
        status: "processing",       // processing|completed|failed
        total: items.length,
        done: 0,
        createdAt: new Date(),
        finishedAt: null,
        message: "",
        // Publicação em segundo plano (a aprovação de
        // ~50 questões/exame é demorada — I/O de disco —
        // por isso não bloqueia o HTTP; o frontend faz
        // poll de publish.* igual a status/done).
        publish: {
            status: "idle",         // idle|processing|completed|failed
            done: 0,
            total: 0,
            message: ""
        },
        items: items.map((file) => ({
            file_name: file.originalname,
            status: "queued",       // queued|processing|done|failed
            subject: null,
            year: null,
            variant: null,
            exam_id: null,
            exam_title: null,
            questions: 0,
            answers: 0,
            applied: 0,
            approved: 0,            // questões já aprovadas
            published: false,       // exame publicado?
            no_answer: [],
            error: null
        }))
    };

    batches.set(id, batch);

    // Só os lotes mais recentes ficam consultáveis.
    // Não remover um lote que ainda está a ser processado.
    for (const [key, entry] of batches) {
        if (batches.size <= MAX_BATCHES) break;
        if (entry.status !== "processing" && entry.publish.status !== "processing") {
            batches.delete(key);
        }
    }

    return batch;
};

export const getBatch = (id) => batches.get(id) ?? null;

export const listBatches = () =>
    [...batches.values()]
        .sort((a, b) => b.createdAt -a.createdAt)
        .slice(0, 10);

// -------------------------------------------------
// Nome do ficheiro -> disciplina/ano/variante.
// "Matematica_2020_A.pdf" -> matematica / 2020 / I
const fromFileName = (originalName) => {

    const base = originalName
        .replace(/\.pdf$/i, "")
        .replace(/[^A-Za-zÀ-ÿ0-9]+/g, " ");

    const discipline = findDiscipline(base);

    const yearMatch =
        base.match(/(?:19|20)\d{2}/);

    const letterMatch =
        base.match(/\b([ABCD])\b(?!\w)/);

    const romanMatch =
        base.match(/\b(IV|III|II|I)\b/);

    // Nos ficheiros UEM de 2021, o número da prova vem
    // imediatamente antes do ano: "Biologia-3-2021".
    // Esse número é a variante (III), não parte do ano.
    const numberedVariantMatch = base.match(
        /(?:^|\s)([1-4])\s+(?=(?:19|20)\d{2}$)/
    );

    let variant = null;

    if (numberedVariantMatch) {
        variant = ["I", "II", "III", "IV"][
            Number(numberedVariantMatch[1]) - 1
        ];
    } else if (letterMatch) {
        variant = {
            a: "I", b: "II", c: "III", d: "IV"
        }[letterMatch[1].toLowerCase()];
    } else if (romanMatch) {
        variant = romanMatch[1];
    }

    return {
        discipline,
        year: yearMatch ? Number(yearMatch[0]) : null,
        variant
    };
};

// -------------------------------------------------
// MAPA DE DISCIPLINAS (nome normalizado -> subject)
//
// As disciplinas gerais são as que o aluno pesquisa:
// Matemática=1, Física=2, Biologia=33, Química=34.
// Escolhe-se o subject cujo nome é IGUAL à disciplina
// detectada (sem sufixo -I/-II), senão o primeiro que
// comece pelo nome.
// -------------------------------------------------

const loadSubjectMap = async () => {

    const subjects = await Subject.findAll({
        attributes: ["id", "name"]
    });

    const map = new Map();

    for (const subject of subjects) {

        const key = findDiscipline(subject.name);

        if (!key) {
            continue;
        }

        const exact =
            subject.name
                .normalize("NFD")
                .replace(/[\u0300-\u036f]/g, "")
                .trim()
                .toLowerCase() === key;

        const existing = map.get(key);

        if (!existing || (exact && !existing.exact)) {
            map.set(key, {
                id: subject.id,
                name: subject.name,
                exact
            });
        }
    }

    return map;
};

// -------------------------------------------------
// TÍTULO DO EXAME (mesma convenção do import anterior)
// "Exame de Admissão UEM — Matemática I 2020"
// -------------------------------------------------

const buildTitle = (subjectName, variant, year) => {

    const proper = subjectName
        ? subjectName[0].toUpperCase() + subjectName.slice(1)
        : "Disciplina?";

    return (
        `Exame de Admissão UEM — ${proper}` +
        `${variant ? " " + variant : ""} ${year}`
    );
};

// -------------------------------------------------
// PROCESSAR UM ENUNCIADO (1 ficheiro)
// -------------------------------------------------

// Alguns clientes enviam nomes em UTF-8 que chegam como Latin-1.
// Só corrigir uma sequência reversível, sem alterar o caminho no disco.
const normalizeUploadName = (name) => {
    if (!/[ÃÂ][\x80-\xbf]/.test(name)) return name;
    const decoded = Buffer.from(name, "latin1").toString("utf8");
    if (decoded.includes("\uFFFD") ||
        Buffer.from(decoded, "utf8").toString("latin1") !== name) return name;
    return decoded;
};

const checkCoverYear = (cover, fileYear) => {
    if (cover.labeledYear && fileYear && cover.year !== fileYear) {
        throw new Error(
            `A capa indica ${cover.year} e o nome indica ${fileYear}. ` +
            "Confirme o ano antes de importar."
        );
    }
};

const processExamFile = async (file, item, subjectMap) => {
    const originalCover = await readCover(file.path).catch(() => ({ text: "", head: "" }));
    const fallback = fromFileName(file.originalname);
    checkCoverYear(originalCover, fallback.year);
    let cover = originalCover;
    let reading = PdfExtractionService.inspectExam(cover);

    if (reading.needsOcr) {
        // Reutilizar o OCR configurado, quando disponível. Se o servidor
        // recusar a execução ou faltar o programa, usar o leitor local.
        let searchablePath, pythonError;
        if (process.env.OCR_ENGINE !== "node") {
            try {
                searchablePath = await createSearchablePdf(file);
            } catch (error) {
                // Não iniciar uma segunda leitura longa após um timeout.
                if (error.cause?.killed) throw error;
                pythonError = error;
            }
        }
        if (searchablePath) {
            cover = await readCover(searchablePath);
        } else {
            try {
                const scanned = await readPhoto(file.path);
                cover = await readCover(file.path, scanned);
            } catch (error) {
                console.error("[bulk-upload] OCR local", error.message);
                throw new Error(
                    (pythonError ? pythonError.message + " " : "") +
                    "O leitor local falhou. Confira a digitalização e as dependências de OCR no servidor."
                );
            }
        }
        checkCoverYear(cover, fallback.year);
        reading = PdfExtractionService.inspectExam(cover, originalCover);
    }
    if (reading.error) {
        throw new Error(reading.error);
    }

    const discipline = findDiscipline(originalCover.subjectText) ??
        findDiscipline(cover.subjectText) ?? fallback.discipline;
    // Evita usar como ano um número solto no corpo do enunciado.
    const year = originalCover.labeledYear ? originalCover.year :
        (fallback.year ?? cover.year ?? originalCover.year);
    const variant = fallback.variant ?? originalCover.variant ?? cover.variant;
    const duration = originalCover.duration ?? cover.duration;

    item.subject = discipline;
    item.year = year;
    item.variant = variant;

    if (!discipline) {
        throw new Error(
            "Disciplina não reconhecida na capa nem no " +
            "nome do ficheiro. Renomeie, ex.: Fisica_2019.pdf"
        );
    }

    if (!year) {
        throw new Error(
            "Ano não reconhecido na capa nem no nome do " +
            "ficheiro."
        );
    }

    const subject = subjectMap.get(discipline);

    if (!subject) {
        throw new Error(
            `Disciplina "${discipline}" não existe na BD ` +
            "(gestão de disciplinas)."
        );
    }

    const title = buildTitle(subject.name, variant, year);

    // ------------------------------------------
    // CRIAR (ou reaproveitar) O EXAME
    // ------------------------------------------

    const [exam, created] = await Exam.findOrCreate({
        where: { title },
        defaults: {
            university_id: 1,
            subject_id: subject.id,
            title,
            year,
            exam_type: "admission",
            total_questions: reading.count,
            duration_minutes: duration,
            status: "draft"
        }
    });

    item.exam_id = exam.id;
    item.exam_title = exam.title;

    if (!created) {
        const existing = await ExtractedQuestion.count({
            where: { exam_id: exam.id }
        });
        const approved = await ExamQuestion.count({
            where: { exam_id: exam.id }
        });
        if (existing > 0 || approved > 0 || exam.status === "published") {
            item.questions = existing;
            item.approved = approved;
            item.published = exam.status === "published";
            const available = await ExamDocumentService.hasExamDocument(exam.id);
            const existingRows = await ExtractedQuestion.findAll({
                where: { exam_id: exam.id }, attributes: ["question_number"]
            });
            const incoming = PdfExtractionService.extractQuestions(cover.text);
            const numbers = new Set(existingRows.map(q => Number(q.question_number)));
            const same = existing === incoming.length && incoming.every(q => numbers.has(q.question_number));
            if (!same || !available || (item.published && approved !== reading.count)) {
                throw new Error(
                    (available ? "" : "O PDF anterior está em falta. ") +
                    "Foram lidas " + reading.count + " questões, com " + approved + " aprovadas. " +
                    "Use Documentos de exames para recuperar esta prova sem substituir a versão actual."
                );
            }
            item.status = "done";
            item.message = "PDF disponível e numeração já registada. Versão anterior preservada.";
            return;
        }
    }

    // Guardar o PDF original. A transcrição já validada é passada à extracção.
    const document = await ExamDocument.create({
        exam_id: exam.id,
        file_name: file.filename,
        original_name: file.originalname,
        file_path: file.path,
        file_type: file.mimetype || "application/pdf",
        file_size: fs.statSync(file.path).size,
        document_type: "exam",
        status: "uploaded"
    });

    // ------------------------------------------
    // EXTRAÇÃO (em processo, sequentially — a fila
    // do lote já garante serialização)
    // ------------------------------------------

    const job = await ExamExtractionJob.create({
        exam_document_id: document.id,
        status: "processing",
        processed_pages: 0,
        total_questions: 0,
        started_at: new Date()
    });

    let total;

    try {

        total = await ExamExtractionService.runExtraction(
            job, exam, document, cover
        );

        await job.update({
            status: "completed",
            total_questions: total,
            completed_at: new Date()
        });

    } catch (error) {

        await job.update({
            status: "failed",
            error_message: error.message,
            completed_at: new Date()
        });

        await document.update({ status: "failed" });
        await exam.update({ status: "draft" });

        throw error;
    }

    // Duração/cotação: 1 ponto por questão (mesma
    // convenção do exame 5).
    await exam.update({
        status: "review",
        total_questions: total,
        duration_minutes:
            exam.duration_minutes ?? duration ?? null,
        total_marks:
            exam.total_marks && Number(exam.total_marks) > 0
                ? exam.total_marks
                : total
    });

    item.questions = total;
    item.status = "done";
    const messages = [];
    if (cover !== originalCover) {
        messages.push("Leitura por OCR. Confira a transcrição e as alternativas antes de aprovar.");
    }
    if (reading.warning) messages.push(reading.warning);
    if (messages.length) item.message = messages.join(" ");

    // Extraído agora: nada aprovado ainda (a aprovação
    // é manual e exige tópico por questão).
    item.approved = 0;
    item.published = false;
};

// -------------------------------------------------
// PROCESSAR UMA BROCHURA (1 ficheiro)
//
// Detecta as secções, encontra o exame correspondente
// por (disciplina, ano, variante) e aplica as respostas
// às questões extraídas.
// -------------------------------------------------

const findExamForSection = async (
    section,
    subjectMap,
    cache
) => {

    if (!section.subject || !section.year) {
        return null;
    }

    const subject = subjectMap.get(section.subject);

    if (!subject) {
        return null;
    }

    // Cache por disciplina (uma brochura pode conter
    // cabeçalhos de disciplinas diferentes).
    cache.examsBySubject = cache.examsBySubject ?? {};
    if (!cache.examsBySubject[subject.id]) {
        cache.examsBySubject[subject.id] = await Exam.findAll({
            // O importador de enunciados usa a universidade 1 para a UEM.
            where: { subject_id: subject.id, university_id: 1, exam_type: "admission" },
            order: [["id", "ASC"]]
        });
    }

    const sameYear = cache.examsBySubject[subject.id].filter(
        (exam) => Number(exam.year) === Number(section.year)
    );
    if (sameYear.length === 0) return null;

    // Mesmo um único exame do ano pode ser de outra variante.
    const wanted = String(section.variant ?? "").trim().toUpperCase();
    const matches = sameYear.filter((exam) => {
        const label = String(exam.title ?? "").replace(/^.*?—\s*/, "");
        const actual = String(findVariant(label) ?? "").trim().toUpperCase();
        return actual === wanted;
    });

    if (matches.length === 1 && (wanted || sameYear.length === 1)) {
        return matches[0];
    }
    throw new Error(
        `Confirme a variante de ${section.label}. Não há correspondência única. ` +
        "Nenhuma resposta foi aplicada."
    );
};

const processBrochureFile = async (file, subjectMap) => {

    const { lines, sections } =
        await readBrochure(file.path, file.originalname);

    if (sections.length === 0) {
        throw new Error(
            "Nenhuma secção de exame detectada na brochura " +
            "(cabeçalhos com disciplina/ano)."
        );
    }

    // cache de exames por disciplina
    const cache = {};

    const results = [];

    for (const section of sections) {

        const item = {
            file_name: file.originalname,
            section_label: section.label,
            status: "processing",
            subject: section.subject,
            year: section.year,
            variant: section.variant,
            exam_id: null,
            exam_title: null,
            questions: 0,
            answers: 0,
            applied: 0,
            no_answer: [],
            error: null
        };

        results.push(item);

        try {
            const exam = await findExamForSection(
                section, subjectMap, cache
            );

            if (!exam) {
                item.status = "skipped";
                item.message =
                    `sem exame correspondente na base de dados ` +
                    `(${section.label})`;
                continue;
            }

            item.exam_id = exam.id;
            item.exam_title = exam.title;
            if (exam.status === "published") {
                item.status = "skipped";
                item.message = "Exame publicado. Respostas anteriores preservadas.";
                continue;
            }

            // A secção só é gravada se o conjunto de respostas for válido.
            await ExtractedQuestion.sequelize.transaction(async (transaction) => {
                const questions = await ExtractedQuestion.findAll({
                    where: { exam_id: exam.id },
                    include: [{ model: ExtractedQuestionOption, as: "options" }],
                    order: [["question_number", "ASC"]],
                    transaction,
                    lock: transaction.LOCK.UPDATE
                });
                item.questions = questions.length;
                if (!questions.length || questions.length !== Number(exam.total_questions)) {
                    throw new Error("Confira a contagem de questões antes de aplicar a brochura.");
                }

                const marked = questions.flatMap(q =>
                    q.options.filter(o => o.is_correct === true)
                );
                const outcome = applySectionToQuestions(lines, section, questions);
                item.answers = Object.keys(outcome.answers).length;
                item.no_answer = outcome.noAnswer.slice(0, 20);
                if (outcome.noAnswer.length || outcome.noMatch?.length ||
                    outcome.applied !== questions.length) {
                    throw new Error("Brochura incompleta ou incompatível. Reveja a secção.");
                }
                if (marked.some(o => o.is_correct !== true)) {
                    throw new Error("Há respostas diferentes das já marcadas. Reveja a secção.");
                }

                for (const question of questions) {
                    for (const option of question.options) {
                        if (option.changed("is_correct")) {
                            await option.save({ fields: ["is_correct"], transaction });
                        }
                    }
                }
            });
            item.applied = item.questions;
            item.status = "done";
        } catch (error) {
            item.status = "failed";
            item.error = error.message;
        }
    }

    return results;
};

// -------------------------------------------------
// LOTE — PONTO DE ENTRADA
// -------------------------------------------------

export const startExamBatch = (uploads) => {
    const files = uploads.map(file => ({
        ...file, originalname: normalizeUploadName(file.originalname)
    }));

    const batch = newBatch("exams", files);

    setImmediate(async () => {

        try {
            const subjectMap = await loadSubjectMap();

            for (let i = 0; i < files.length; i++) {

                const item = batch.items[i];
                item.status = "processing";
                batch.message =
                    `A processar ${i + 1}/${files.length}: ` +
                    `${item.file_name}`;

                try {
                    await processExamFile(
                        files[i], item, subjectMap
                    );
                } catch (error) {
                    item.status = "failed";
                    item.error = error.message;
                }

                batch.done = i + 1;
            }

            const failures = batch.items.filter(item => item.status === "failed").length;
            batch.message = failures === batch.total
                ? "Nenhum ficheiro foi importado. Consulte os erros na tabela."
                : `Lote concluído. ${batch.total - failures} de ${batch.total} ` +
                    `ficheiros processados com sucesso. Falhas: ${failures}.`;
        } catch (error) {
            for (const item of batch.items) {
                if (item.status === "queued") {
                    item.status = "failed";
                    item.error = error.message;
                }
            }
            batch.done = batch.total;
            batch.message = error.message;
        } finally {
            batch.status = batch.items.some(
                (item) => item.status === "done"
            ) ? "completed" : "failed";
            batch.finishedAt = new Date();
        }
    });

    return batch;
};

export const startBrochureBatch = (files) => {

    const batch = newBatch("brochures", []);

    setImmediate(async () => {

        try {
          const subjectMap = await loadSubjectMap();

          for (let i = 0; i < files.length; i++) {

            batch.message =
                `A analisar brochura ${i + 1}/${files.length}: ` +
                `${files[i].originalname}`;

            const header = {
                file_name: files[i].originalname,
                status: "processing",
                subject: null,
                year: null,
                variant: null,
                exam_id: null,
                exam_title: null,
                questions: 0,
                answers: 0,
                applied: 0,
                no_answer: [],
                error: null
            };

            batch.items.push(header);
            batch.total = batch.items.length;

            try {

                const results =
                    await processBrochureFile(
                        files[i], subjectMap
                    );

                // Cada secção detectada vira um item
                // próprio na tabela de progresso.
                for (const result of results) {
                    batch.items.push(result);
                    batch.total = batch.items.length;
                }

                header.status = "done";
                header.applied =
                    results.reduce(
                        (sum, r) => sum + (r.applied || 0),
                        0
                    );

            } catch (error) {
                header.status = "failed";
                header.error = error.message;
            }

            batch.done = batch.items.filter(
                (item) => item.status !== "queued" &&
                    item.status !== "processing"
            ).length;
          }

          const failedExams = new Set(batch.items
              .filter(item => item.exam_id && item.status === "failed")
              .map(item => item.exam_id));
          const matchedExamIds = batch.items
              .filter(item => item.exam_id && item.status === "done" &&
                  !failedExams.has(item.exam_id))
              .map(item => item.exam_id);
          const publication = await autoPublishReadyExams(matchedExamIds);
          batch.auto_publication = publication;
          for (const item of batch.items) {
              if (!item.exam_id) continue;
              const outcome = publication.details.find(
                  (entry) => entry.exam_id === item.exam_id
              );
              if (outcome) {
                  item.published = outcome.published;
                  item.publication_message = outcome.message;
                  if (outcome.published) {
                      item.approved = await ExamQuestion.count({
                          where: { exam_id: item.exam_id }
                      });
                  }
              }
          }
          batch.message =
              `Brochuras processadas. ${publication.published} exame(s) ` +
              `publicado(s) automaticamente; ${publication.review} em revisão.`;
        } catch (error) {
            for (const item of batch.items) {
                if (item.status === "queued" || item.status === "processing") {
                    item.status = "failed";
                    item.error = error.message;
                }
            }
            batch.done = batch.total;
            batch.message = error.message;
        } finally {
            batch.status = batch.items.some(
                (item) => item.status === "done"
            ) ? "completed" : "failed";
            batch.finishedAt = new Date();
        }
    });

    return batch;
};

// -------------------------------------------------
// PUBLICAR EXAMES DO LOTE
//
// Para cada exame concluído:
//   1. cria (ou reutiliza) um TÓPICO com o nome do
//      exame, sem o prefixo "Exame de Admissão UEM —"
//      (ex.: "Matemática II 2020", "História 2019");
//   2. atribui esse tópico às questões pendentes;
//   3. APROVA cada questão automaticamente (mesma
//      lógica da página de revisão: cria a questão
//      oficial e liga-a ao exame);
//   4. PUBLICA o exame.
//
// As questões sem alternativa correcta marcada (ex.:
// sem resposta na brochura) NÃO podem ser aprovadas —
// são contadas e reportadas para revisão manual.
// -------------------------------------------------

// "Exame de Admissão UEM — Matemática II 2020"
//      -> "Matemática II 2020"
const examTopicName = (title) => {
    const idx = (title || "").indexOf("—");
    const name =
        idx >= 0
            ? title.slice(idx + 1).trim()
            : (title || "").trim();

    return name || (title || "").trim();
};

const slugify = (text) =>
    (text || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");

// Tópico com o nome do exame, na disciplina do exame.
// Reutiliza se já existir (mesma disciplina + slug).
const ensureExamTopic = async (exam) => {

    const name = examTopicName(exam.title);
    const slug = slugify(name);

    const existing = await Topic.findOne({
        where: {
            subject_id: exam.subject_id,
            slug
        }
    });

    if (existing) {
        return existing;
    }

    return await Topic.create({
        subject_id: exam.subject_id,
        name,
        slug,
        status: true
    });
};

// Aprova automaticamente todas as questões pendentes
// de um exame, depois de lhes atribuir o tópico.
// Devolve { approved, skipped, noAnswer }.
export const autoApproveExam = async (exam) => {

    const topic = await ensureExamTopic(exam);

    const pending = await ExtractedQuestion.findAll({
        where: {
            exam_id: exam.id,
            status: "pending"
        },
        include: [{
            model: ExtractedQuestionOption,
            as: "options"
        }],
        order: [["question_number", "ASC"]]
    });

    let approved = 0;
    let noAnswer = 0;

    for (const question of pending) {

        // Tópico obrigatório para aprovar.
        if (question.topic_id !== topic.id) {
            await question.update({ topic_id: topic.id });
        }

        const correct = question.options.filter(
            (option) => option.is_correct === true
        );

        // Sem resposta marcada (ex.: brochura não tinha)
        // não é aprovável — fica para revisão manual.
        if (correct.length !== 1) {
            noAnswer++;
            continue;
        }

        try {
            await ExtractedQuestionService.approve(
                question.id
            );
            approved++;
        } catch (error) {
            // Ex.: numeração duplicada. Não se paragem o
            // lote — conta e continua.
            console.warn(
                `Aprovação automática falhou (exame ${exam.id}, ` +
                `questão ${question.question_number}): ` +
                error.message
            );
        }
    }

    return { approved, noAnswer };
};

// Auto-publicação exige conjunto completo, numeração 1..N e uma única
// alternativa correta em cada questão.
const getAutoPublishReadiness = async (exam, expected = Number(exam.total_questions)) => {
    if (!Number.isInteger(expected) || expected < 1) {
        return { ready: false, reason: "total de questões inválido" };
    }

    const questions = await ExtractedQuestion.findAll({
        where: { exam_id: exam.id },
        include: [{ model: ExtractedQuestionOption, as: "options" }],
        order: [["question_number", "ASC"]]
    });

    if (questions.length !== expected) {
        return {
            ready: false,
            reason: `${questions.length}/${expected} questões extraídas`
        };
    }

    // A numeração pode começar em qualquer número (as
    // brochuras da UEM, por exemplo, vão da 41 à 80) e pode
    // ter saltos: há provas impressas que reservam números
    // para "PASSE PARA A PERGUNTA SEGUINTE" (Química 2019,
    // por exemplo, não tem 8, 21, 53 nem 59). Basta que
    // seja crescente e sem repetições.
    for (let index = 0; index < expected; index++) {
        const question = questions[index];
        const number = Number(question.question_number);
        const previous = index > 0 ? Number(questions[index - 1].question_number) : null;

        if (
            !Number.isInteger(number) ||
            number < 1 ||
            (previous !== null && number <= previous)
        ) {
            return {
                ready: false,
                reason: `numeração fora de ordem ou repetida na questão ${number || index + 1}`
            };
        }
        if (!question.statement?.trim() || (question.options?.length || 0) < 2) {
            return {
                ready: false,
                reason: `enunciado ou alternativas incompletos na questão ${number}`
            };
        }
        // Alternativa sem texto (imagem, tabela, OCR falhado) não
        // pode ir para a questão oficial: question_options.option_text
        // é NOT NULL e o aluno veria a alternativa vazia.
        const emptyOption = (question.options || []).find(
            (option) => !String(option.option_text ?? "").trim()
        );
        if (emptyOption) {
            return {
                ready: false,
                reason: `A alternativa ${emptyOption.option_letter} da questão ${number} está sem texto. Preencha as alternativas antes de publicar.`
            };
        }
        if (question.options.filter((option) => option.is_correct === true).length !== 1) {
            return {
                ready: false,
                reason: `resposta por confirmar na questão ${number}`
            };
        }
    }

    return { ready: true };
};

export const validateAndPublishExam = async (examId, answers = {}) => {
    const exam = await Exam.findByPk(examId);
    if (!exam) throw new Error("Exame não encontrado.");

    const questions = await ExtractedQuestion.findAll({
        where: { exam_id: exam.id },
        include: [{ model: ExtractedQuestionOption, as: "options" }],
        order: [["question_number", "ASC"]]
    });

    // Exames importados de brochuras podem começar em qualquer
    // número (por exemplo 41..80). O total declarado só serve
    // de conferência quando existe; caso contrário a extração
    // define o total.
    const declared = Number(exam.total_questions);

    // Questões acrescentadas à mão (a extracção deixou uma de fora)
    // passam a contar para o total: publica-se com todas as que
    // existem, mas nunca com menos do que as declaradas.
    const expected =
        Number.isInteger(declared) && declared > 0
            ? Math.max(declared, questions.length)
            : questions.length;

    if (expected < 1 || questions.length !== expected) {
        throw new Error(
            `O exame precisa de ${expected || "um número válido de"} questões; ` +
            `foram encontradas ${questions.length}.`
        );
    }

    if (exam.status !== "published" && (!(declared > 0) || questions.length > declared)) {
        await exam.update({ total_questions: expected });
    }

    // Validar tudo antes de alterar respostas para não deixar o exame
    // parcialmente atualizado quando faltar uma resposta.
    const assignments = [];
    for (let index = 0; index < expected; index++) {
        const question = questions[index];
        const number = Number(question.question_number);
        const previous = index > 0 ? Number(questions[index - 1].question_number) : null;

        // A numeração tem de ser crescente e sem repetições,
        // mas pode ter saltos: as provas impressas reservam
        // números para "PASSE PARA A PERGUNTA SEGUINTE" (a
        // Química 2019, por exemplo, salta 8, 21, 53 e 59).
        if (
            !Number.isInteger(number) ||
            number < 1 ||
            (previous !== null && number <= previous)
        ) {
            throw new Error(`A questão ${number || index + 1} está fora de ordem ou repetida.`);
        }
        if (!question.statement?.trim() || (question.options?.length || 0) < 2) {
            throw new Error(`A questão ${number} não tem enunciado ou alternativas suficientes.`);
        }
        const emptyOption = (question.options || []).find(
            (option) => !String(option.option_text ?? "").trim()
        );
        if (emptyOption) {
            throw new Error(
                `A alternativa ${emptyOption.option_letter} da questão ${number} está sem texto. ` +
                "Preencha as alternativas antes de publicar."
            );
        }
        const letter = String(answers[String(number)] || "").trim().toUpperCase();
        const correctOption = question.options.find(
            (option) => String(option.option_letter).toUpperCase() === letter
        );
        if (!correctOption) {
            throw new Error(`Indique uma resposta válida para a questão ${number}.`);
        }
        assignments.push({ question, letter });
    }

    // Gravar o gabarito na questão extraída; quando a questão já
    // está aprovada, o serviço replica-o na questão oficial.
    for (const { question, letter } of assignments) {
        await ExtractedQuestionService.update(
            question.id,
            { answer: letter }
        );
    }

    const readiness = await getAutoPublishReadiness(exam, expected);
    if (!readiness.ready) throw new Error(readiness.reason);

    await autoApproveExam(exam);
    const approved = await ExamQuestion.count({ where: { exam_id: exam.id } });
    if (approved !== expected) {
        if (exam.status !== "published") await exam.update({ status: "review" });
        throw new Error(
            `Foram aprovadas ${approved} de ${expected} questões. ` +
            "Reveja as questões que ainda não foram aprovadas."
        );
    }

    return await ExamService.publish(exam.id);
};

const autoPublishReadyExams = async (examIds) => {
    const summary = { published: 0, review: 0, details: [] };
    for (const examId of [...new Set(examIds.filter(Boolean))]) {
        const exam = await Exam.findByPk(examId);
        if (!exam || exam.status === "published") continue;

        try {
            const readiness = await getAutoPublishReadiness(exam);
            if (!readiness.ready) {
                await exam.update({ status: "review" });
                summary.review++;
                summary.details.push({ exam_id: exam.id, published: false, message: readiness.reason });
                continue;
            }

            await autoApproveExam(exam);
            const approved = await ExamQuestion.count({ where: { exam_id: exam.id } });
            if (approved !== Number(exam.total_questions)) {
                await exam.update({ status: "review" });
                summary.review++;
                summary.details.push({
                    exam_id: exam.id,
                    published: false,
                    message: `${approved}/${exam.total_questions} questões aprovadas`
                });
                continue;
            }

            await ExamService.publish(exam.id);
            summary.published++;
            summary.details.push({
                exam_id: exam.id,
                published: true,
                message: "Questões e respostas validadas; exame publicado."
            });
        } catch (error) {
            await exam.update({ status: "review" });
            summary.review++;
            summary.details.push({ exam_id: exam.id, published: false, message: error.message });
        }
    }
    return summary;
};

export const publishBatch = async (batchId) => {

    const batch = batches.get(batchId);

    if (!batch) {
        return null;
    }

    // Aguardar o fim da importação e não repetir uma publicação activa.
    if (batch.status === "processing" || batch.publish.status === "processing") {
        return batch;
    }

    const failedExams = new Set(batch.items
        .filter(item => item.exam_id && item.status === "failed")
        .map(item => item.exam_id));
    const examIds = [...new Set(batch.items
        .filter(item => item.exam_id && item.status === "done" &&
            !item.published && !failedExams.has(item.exam_id))
        .map(item => item.exam_id))];

    if (examIds.length === 0) {
        batch.publish.status = "completed";
        batch.publish.total = 0;
        batch.publish.message =
            "Nenhum exame concluído para publicar.";
        return batch;
    }

    // ==================================================
    // CORRE EM SEGUNDO PLANO
    //
    // A aprovação de ~50 questões/exame faz ~13 queries
    // por questão (I/O de disco lento neste ambiente),
    // por isso um lote grande demora minutos. Em vez de
    // bloquear o HTTP (timeout), lança-se aqui e o
    // frontend faz poll de GET /batches/:id lendo
    // publish.status / publish.done / publish.total.
    // ==================================================

    batch.publish.status = "processing";
    batch.publish.total = examIds.length;
    batch.publish.done = 0;
    batch.publish.message = "A publicar...";
    batch.publish.results = [];

    setImmediate(async () => {

        for (let i = 0; i < examIds.length; i++) {

            const examId = examIds[i];

            batch.publish.message =
                `A publicar ${i + 1}/${examIds.length}: ` +
                `tópico + aprovação + publicação...`;

            try {

                const exam = await Exam.findByPk(examId);

                if (!exam) {
                    throw new Error("Exame não encontrado");
                }

                if (exam.status === "published") {
                    throw new Error("Este exame já foi publicado.");
                }
                const readiness = await getAutoPublishReadiness(exam);
                if (!readiness.ready) {
                    await exam.update({ status: "review" });
                    throw new Error(readiness.reason);
                }
                const { approved: autoApproved, noAnswer } =
                    await autoApproveExam(exam);
                const approved = await ExamQuestion.count({
                    where: { exam_id: examId }
                });
                const expected = Number(exam.total_questions);
                if (noAnswer > 0 || approved !== expected) {
                    await exam.update({ status: "review" });
                    throw new Error(
                        `Foram aprovadas ${approved} de ${expected} questões. Reveja o exame.`
                    );
                }
                const published = await ExamService.publish(examId);

                // Reflectir nos itens do lote.
                for (const item of batch.items) {
                    if (item.exam_id === examId) {
                        item.published = true;
                        item.approved = approved;
                    }
                }

                batch.publish.results.push({
                    exam_id: examId,
                    title: published.title,
                    ok: true,
                    approved,
                    auto_approved: autoApproved,
                    pending_review: noAnswer,
                    warning:
                        noAnswer > 0
                            ? `${noAnswer} questão(ões) sem alternativa correcta ficaram por rever (brochura sem resposta).`
                            : null
                });

            } catch (error) {

                batch.publish.results.push({
                    exam_id: examId,
                    title:
                        batch.items.find(
                            (item) => item.exam_id === examId
                        )?.exam_title ?? null,
                    ok: false,
                    approved: 0,
                    auto_approved: 0,
                    pending_review: 0,
                    error: error.message
                });
            }

            batch.publish.done = i + 1;
        }

        // Resumo final.
        const ok = batch.publish.results.filter(
            (r) => r.ok
        ).length;
        const autoApproved = batch.publish.results.reduce(
            (sum, r) => sum + (r.auto_approved || 0), 0
        );
        const pending = batch.publish.results.reduce(
            (sum, r) => sum + (r.pending_review || 0), 0
        );
        const failed =
            batch.publish.results.length - ok;

        batch.publish.status = "completed";
        batch.publish.message =
            `${ok} exame(s) publicado(s), ` +
            `${autoApproved} questão(ões) aprovadas` +
            (failed ? `, ${failed} falha(s)` : "") +
            (pending
                ? `, ${pending} por rever.`
                : ".");
    });

    return batch;
};
