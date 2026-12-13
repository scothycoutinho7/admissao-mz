import { Exam, ExamDocument, ExamQuestion, ExtractedQuestion } from "../models/index.js";
import { readCover, checkYear } from "./examPdfReader.js";
import { missingQuestions, numberGaps } from "./examRecovery.js";
import sequelize from "../config/database.js";
import PdfExtractionService from "./pdfExtractionService.js";
import ExamExtractionService from "./examExtractionService.js";
import { parseAnswerKeyText } from "./answerKeyParser.js";
import path from "path";
import { documentLocator, locateDocument } from "./examFiles.js";

class ExamDocumentService {

    async audit() {
        const [exams, documents, approved, extracted] = await Promise.all([
            Exam.findAll({ where: { catalog_only: false },
                attributes: ["id", "title", "year", "status", "total_questions"],
                order: [["year", "DESC"], ["id", "DESC"]] }),
            ExamDocument.findAll({ where: { document_type: "exam" },
                attributes: ["exam_id", "id", "file_path", "file_size", "file_name", "original_name"],
                order: [["id", "DESC"]] }),
            ExamQuestion.findAll({ attributes: ["exam_id", "question_number"], raw: true }),
            ExtractedQuestion.findAll({ attributes: ["exam_id", "question_number", "status"], raw: true })
        ]);
        const locate = documentLocator();
        const group = rows => {
            const map = new Map();
            for (const row of rows) {
                if (!map.has(row.exam_id)) map.set(row.exam_id, []);
                map.get(row.exam_id).push(row);
            }
            return map;
        };
        const files = group(documents);
        const live = group(approved);
        const review = group(extracted);
        return exams.map(exam => {
            const copies = files.get(exam.id) || [];
            const pdf = copies.find(doc => locate(doc));
            const active = live.get(exam.id) || [];
            const drafts = review.get(exam.id) || [];
            const gaps = numberGaps(active.length ? active : drafts);
            return {
                id: exam.id, title: exam.title, approved: active.length,
                pending: drafts.filter(row => row.status === "pending").length,
                expected: exam.total_questions, gaps,
                document_id: pdf?.id || null, registered: copies.length > 0
            };
        });
    }

    async upload(examId, file, documentType, asRevision = false) {
        if (!file) {
            throw new Error(
                "Documento do exame é obrigatório"
            );
        }

        const type =
            documentType === "answer_key"
                ? "answer_key"
                : "exam";


        if (
            documentType &&
            !["exam","answer_key"].includes(documentType)
        ) {
            throw new Error(
                "Tipo de documento inválido"
            );
        }


        const exam = await Exam.findByPk(examId);

        if (!exam) {
            throw new Error(
                "Exame não encontrado"
            );
        }


        let parsedAnswers = null;
        let pages = null;


        // ==============================================
        // GABARITO: lemos o PDF de imediato para
        // guardar as respostas { "1": "A", ... }
        // ==============================================

        if (type === "answer_key") {

            const isPdf =
                (file.mimetype || "").includes("pdf") ||
                path
                    .extname(file.originalname)
                    .toLowerCase() === ".pdf";

            if (isPdf) {

                try {

                    const pdf =
                        await PdfExtractionService
                            .readPdf(file.path);

                    pages = pdf.pages;

                    // Primeiro o formato simples "12 C".
                    let answers =
                        PdfExtractionService
                            .parseAnswerKey(pdf.text);

                    // Os cadernos comentados usam outros
                    // formatos ("Questão 12 | Resposta: C",
                    // "RESPOSTA D — …", grelha "1 A 2 C").
                    if (Object.keys(answers).length === 0) {

                        answers =
                            parseAnswerKeyText(pdf.text);

                    }

                    if (
                        Object.keys(answers).length > 0
                    ) {

                        parsedAnswers =
                            JSON.stringify(answers);

                    }

                } catch (parseError) {

                    // Guardamos na mesma; o admin
                    // vê "0 respostas lidas" e
                    // refaz o upload.

                    console.warn(
                        "Gabarito não analisado:",
                        parseError.message
                    );

                }

            }

        }


        const values = {
                exam_id: examId,
                file_name:file.filename,
                original_name:file.originalname,
                file_path:file.path,
                file_type:file.mimetype,
                file_size:file.size,
                pages: pages,
                document_type: type,
                parsed_answers: parsedAnswers,
                status:"uploaded"
        };

        // Uma numeração diferente exige novos identificadores e um gabarito próprio.
        if (asRevision && type === "exam") {
            return sequelize.transaction(async transaction => {
                const revision = await Exam.create({
                    title: exam.title.slice(0, 150) + " (revisão #" + exam.id + ")",
                    university_id: exam.university_id, subject_id: exam.subject_id,
                    year: exam.year, exam_type: exam.exam_type, status: "draft",
                    duration_minutes: exam.duration_minutes, total_questions: 0
                }, { transaction });
                return ExamDocument.create({ ...values, exam_id: revision.id }, { transaction });
            });
        }

        // Um ficheiro novo passaria logo a ser mostrado aos alunos.
        // Validar antes da associação. As digitalizações que exigem OCR
        // entram em revisão separada, fora do pedido de upload.
        if (type === "exam" && exam.status === "published") {
            const cover = await readCover(file.path);
            checkYear(cover, exam.year);
            const check = PdfExtractionService.inspectExam(cover);
            if (check.error || check.needsOcr || check.count < exam.total_questions) {
                throw new Error("Não foi possível confirmar a prova publicada. Crie uma versão separada para revisão.");
            }
            const query = { where: { exam_id: exam.id }, attributes: ["question_number"] };
            missingQuestions(PdfExtractionService.extractQuestions(cover.text),
                await ExtractedQuestion.findAll(query), await ExamQuestion.findAll(query));
        }
        const document = await ExamDocument.create(values);


        // Apenas o enunciado coloca o exame em
        // processamento (o gabarito não altera o
        // estado do exame).

        if (type === "exam" && exam.status !== "published") {

            await exam.update({
                status:
                    "processing"
            });

        }

        // Se o exame já tem questões extraídas, aplicar o
        // gabarito de imediato. Assim um novo upload do
        // gabarito corrige o exame sem obrigar a refazer a
        // extração do enunciado.
        if (type === "answer_key") {

            try {

                const applied =
                    await ExamExtractionService
                        .applyAnswerKeyToExam(examId);

                console.log(
                    `Gabarito ${file.originalname}: ` +
                    `${applied} resposta(s) aplicada(s) ao exame ${examId}`
                );

            } catch (applyError) {

                console.warn(
                    "Gabarito guardado, mas não aplicado:",
                    applyError.message
                );

            }

        }


        return document;
    }


    async findByExam(examId){
        const documents = await ExamDocument.findAll({
            where: {
                exam_id:
                    examId
            },

            order: [
                ["id", "DESC"]
            ]

        });
        const locate = documentLocator();
        return documents.map(document => ({
            ...document.toJSON(),
            available: Boolean(locate(document))
        }));
    }

    async adminFile(examId, documentId) {
        const document = await ExamDocument.findOne({
            where: { exam_id: examId, id: documentId }
        });
        return document && locateDocument(document);
    }


    // ==================================================
    // DOCUMENTO DO ENUNCIADO (o mais recente)
    // Devolve o registro do documento do tipo "exam"
    // do exame, se existir e estiver processado.
    // ==================================================

    async findExamDocument(examId){
        const documents =
            await ExamDocument.findAll({
                where: {
                    exam_id:
                        examId,

                    document_type:
                        "exam"
                },

                order: [
                    ["id", "DESC"]
                ]
            });


        if (!documents.length) {
            console.warn(
                `[enunciado] Exame ${examId}: nenhum documento do tipo "exam" registado ` +
                "em exam_documents. Envie o PDF do enunciado na página do exame."
            );

            return null;
        }


        // O caminho guardado pode ser absoluto de outra
        // máquina (ex.: D:\Projectos\...): tenta-se cada
        // registo do mais recente para o mais antigo até
        // haver um ficheiro legível em disco.
        const locate = documentLocator();
        for (const document of documents) {

            const absolutePath = locate(document);


            if (absolutePath) {
                return {
                    document,
                    absolutePath
                };
            }


            console.warn(
                `[enunciado] Exame ${examId}: documento ${document.id} ` +
                `(${document.original_name || "sem nome"}) aponta para ` +
                `"${document.file_path}" e o ficheiro não existe em src/uploads.`
            );
        }


        return null;
    }


    // ==================================================
    // INDICAR SE O EXAME TEM ENUNCIADO DISPONÍVEL
    // Usado pelo painel do aluno para mostrar o botão
    // "Ver documento". Reutiliza findExamDocument para
    // garantir que só indica "sim" quando o ficheiro
    // existe mesmo em disco (mesma condição do stream).
    // ==================================================

    async hasExamDocument(examId){
        const found =
            await this.findExamDocument(examId);

        return Boolean(found);
    }


    // ==================================================
    // EXAME RESOLVIDO (GABARITO)
    //
    // O PDF com as respostas é o material pago do painel
    // "Exames Resolvidos". Só é listado/entregue quando o
    // ficheiro existe mesmo em disco; o acesso pago é
    // verificado no controller, antes do stream.
    // ==================================================

    async findAnswerKeyDocument(examId){
        const documents =
            await ExamDocument.findAll({
                where: {
                    exam_id:
                        examId,

                    document_type:
                        "answer_key"
                },

                order: [
                    ["id", "DESC"]
                ]
            });


        if (!documents.length) {
            return null;
        }


        const locate = documentLocator();
        for (const document of documents) {

            const absolutePath = locate(document);


            if (absolutePath) {
                return {
                    document,
                    absolutePath
                };
            }


            console.warn(
                `[gabarito] Exame ${examId}: documento ${document.id} ` +
                `aponta para "${document.file_path}" e o ficheiro não existe em src/uploads.`
            );
        }


        return null;
    }


    async hasAnswerKeyDocument(examId){
        const found =
            await this.findAnswerKeyDocument(examId);

        return Boolean(found);
    }

}


export default new ExamDocumentService();