import sequelize
    from "../config/database.js";

import {Exam,ExamDocument,ExamExtractionJob,ExamQuestion,ExtractedQuestion,ExtractedQuestionOption,Topic
} from "../models/index.js";

import PdfExtractionService from "./pdfExtractionService.js";
import {
    readBrochure,
    applySectionToQuestions
} from "./brochureAnswerService.js";


class ExamExtractionService {
    // ==================================================
    // START EXTRACTION
    // ==================================================

    async start(examId,documentId){
        const exam = await Exam.findByPk(examId);

        if(!exam){
            throw new Error(
                "Exame não encontrado"
            );
        }

        const document = await ExamDocument.findOne({
                where: {
                    id: documentId,
                    exam_id: examId
                }
            });


        if (!document){
            throw new Error(
                "Documento do exame não encontrado"
            );
        }        // ==============================================
        // SÓ O ENUNCIADO PODE SER EXTRAÍDO
        // ==============================================

        if (
            document.document_type === "answer_key"
        ) {

            throw new Error(
                "O gabarito não pode ser extraído. Use o PDF do enunciado."
            );

        }


        // ==============================================
        // NÃO DEIXAR DOIS PROCESSOS AO MESMO TEMPO
        // ==============================================

        const runningJob =
            await ExamExtractionJob.findOne({
                where: {
                    exam_document_id: document.id,
                    status: ["pending", "processing"]
                }
            });


        if (runningJob) {

            throw new Error(
                "Já existe um processo de extração em curso para este documento"
            );

        }


        const job = await ExamExtractionJob.create({
                exam_document_id: document.id,
                status:"processing",
                processed_pages: 0,
                total_questions: 0

            });


        await job.update({
            started_at: new Date()
        });


        await document.update({
            status: "processing"
        });


        await exam.update({
            status: "processing"
        });


        // ==============================================
        // PROCESSA EM SEGUNDO PLANO.
        // O frontend consulta GET /extraction/jobs/:id
        // até "completed" ou "failed".
        // ==============================================

        this.runExtraction(job, exam, document)
            .catch(async (error) => {

                console.error(
                    "Falha na extração:",
                    error
                );

                try {

                    await job.update({
                        status: "failed",
                        error_message: error.message,
                        completed_at: new Date()
                    });

                    await document.update({
                        status: "failed"
                    });

                    await exam.update({
                        status: "draft"
                    });

                } catch (secondaryError) {

                    console.error(
                        "Erro ao registar falha:",
                        secondaryError
                    );

                }

            });


        return job;
    }


    // ==================================================
    // RUN EXTRACTION (em segundo plano)
    // ==================================================

    async runExtraction(job, exam, document, verifiedPdf) {

        // O OCR local conserva o original em imagem. Usar exactamente o
        // texto validado no lote, sem tentar reler a imagem como texto.
        const { text, pages } = verifiedPdf ??
            await PdfExtractionService.readPdf(document.file_path);


        const questions =
            PdfExtractionService
                .extractQuestions(text);


        if (questions.length === 0) {

            throw new Error(
                "Nenhuma questão identificada no PDF. " +
                "Verifique se o documento tem texto selecionável."
            );

        }


        // ==============================================
        // APLICAR O GABARITO (answer_key) OFICIAL
        //
        // O PDF do gabarito é parseado no upload e
        // guardado em parsed_answers ({"1":"C",...}).
        // Aqui marcamos as alternativas corretas em
        // CADA questão extraída, para que a revisão
        // não exija clicar em cada resposta.
        //
        // Se uma questão não tiver resposta no
        // gabarito, fica null e o admin marca na tela
        // de revisão (fallback).
        // ==============================================

        const appliedAnswers =
            await this
                .applyAnswerKey(exam.id, questions);

        console.log(
            `Gabarito aplicado: ${appliedAnswers}/` +
            `${questions.length} questões do exame ${exam.id}`
        );


        // ==============================================
        // LIMPAR EXTRAÇÕES ANTERIORES DO EXAME
        // (evita duplicados ao refazer a extração)
        // ==============================================

        const previous =
            await ExtractedQuestion.findAll({
                where: {
                    exam_id: exam.id
                },
                attributes: ["id"]
            });


        if (previous.length > 0) {

            await ExtractedQuestionOption.destroy({
                where: {
                    extracted_question_id:
                        previous.map(item => item.id)
                }
            });


            await ExtractedQuestion.destroy({
                where: {
                    exam_id: exam.id
                }
            });

        }


        await this.saveExtractedQuestions(
            job.id,
            exam.id,
            questions
        );


        await document.update({
            status: "processed",
            pages: pages
        });


        await job.update({
            total_pages: pages,
            processed_pages: pages
        });


        // O exame continua "processing" até todas as
        // questões serem revistas (o approve passa a
        // "review" quando não resta nenhuma pendente).
        //
        // Excepção: se o exame já tem questões aprovadas
        // (por exemplo vindas de uma importação anterior),
        // não pode ficar preso em "processing" só porque a
        // nova extração deixou pendentes. Sem isto, o exame
        // nunca aparecia na revisão nem era publicado.
        const approved =
            await ExamQuestion.count({
                where: { exam_id: exam.id }
            });

        if (
            approved > 0 &&
            exam.status === "processing"
        ) {

            await exam.update({
                status: "review"
            });

        }

        return questions.length;
    }


    // ==================================================
    // FIND JOB
    // ==================================================

    async findJobById(id) {

        const job =
            await ExamExtractionJob.findByPk(
                id,
                {
                    include: [
                        {
                            model:
                                ExamDocument,
                            as:
                                "document"
                        },

                        {
                            model:
                                ExtractedQuestion,
                            as:
                                "questions",

                            include: [
                                {
                                    model:
                                        ExtractedQuestionOption,

                                    as:
                                        "options"
                                },

                                {
                                    model:
                                        Topic,

                                    as:
                                        "topic"
                                }
                            ]
                        }
                    ]
                }
            );


        if (!job) {

            throw new Error(
                "Processo de extração não encontrado"
            );

        }


        return job;

    }


    // ==================================================
    // QUESTIONS BY EXAM
    // ==================================================

    async findQuestionsByExam(
        examId
    ) {

        return await ExtractedQuestion.findAll({

            where: {
                exam_id:
                    examId
            },

            include: [
                {
                    model:
                        ExtractedQuestionOption,

                    as:
                        "options"
                },

                {
                    model:
                        Topic,

                    as:
                        "topic"
                }
            ],

            order: [
                [
                    "question_number",
                    "ASC"
                ]
            ]

        });

    }


    // ==================================================
    // APLICAR GABARITO ÀS QUESTÕES EXTRAÍDAS
    // Usa o documento answer_key mais recente do
    // exame (parsed_answers no upload). Devolve quantas
    // questões ficaram com resposta marcada.
    // ==================================================

    async applyAnswerKeyToExam(examId) {

        const questions =
            await ExtractedQuestion.findAll({
                where: { exam_id: examId },
                include: [{
                    model: ExtractedQuestionOption,
                    as: "options"
                }],
                order: [["question_number", "ASC"]]
            });

        if (!questions.length) {
            return 0;
        }

        const applied =
            await this.applyAnswerKey(examId, questions);

        for (const question of questions) {
            for (const option of question.options) {
                if (option.changed()) {
                    await option.save();
                }
            }
        }

        return applied;
    }


    async applyAnswerKey(examId, questions) {

        const answerKey =
            await ExamDocument.findOne({
                where: {
                    exam_id: examId,
                    document_type: "answer_key"
                },
                order: [["id", "DESC"]]
            });


        if (!answerKey) {
            return 0;
        }


        // ==============================================
        // 1) ALINHAMENTO PELO TEXTO DA BROCHURA
        //
        // O guia pode saltar questões ou ter numeração
        // diferente do enunciado. Nesse caso o alinhamento
        // por enunciado é mais seguro do que casar número
        // com número. Só cai para o parsed_answers se o
        // PDF não tiver secções reconhecíveis.
        // ==============================================

        if (answerKey.file_path) {

            try {

                const { lines, sections } =
                    await readBrochure(
                        answerKey.file_path,
                        answerKey.original_name
                    );

                let best = null;

                for (const section of sections) {
                    const outcome =
                        applySectionToQuestions(
                            lines,
                            section,
                            questions
                        );

                    if (
                        !best ||
                        outcome.applied > best.applied
                    ) {
                        best = { ...outcome, section };
                    }
                }

                if (best && best.applied > 0) {
                    // Volta a aplicar a melhor secção: as
                    // tentativas anteriores podem ter deixado
                    // marcações de outra secção na memória.
                    applySectionToQuestions(
                        lines,
                        best.section,
                        questions
                    );

                    return best.applied;
                }

            } catch (error) {
                console.warn(
                    "Gabarito: alinhamento pelo PDF falhou:",
                    error.message
                );
            }
        }


        if (!answerKey.parsed_answers) {
            return 0;
        }


        let answers = null;

        try {
            answers =
                JSON.parse(answerKey.parsed_answers);
        } catch {
            return 0;
        }


        if (!answers || typeof answers !== "object") {
            return 0;
        }


        let applied = 0;

        for (const question of questions) {

            const answer =
                answers[String(question.question_number)];

            if (
                !answer ||
                !Array.isArray(question.options)
            ) {
                continue;
            }


            const correct = question.options.find(
                option =>
                    String(option.option_letter || "")
                        .toUpperCase() ===
                    String(answer).toUpperCase()
            );


            if (!correct) {
                continue;
            }


            question.options.forEach(option => {
                option.is_correct = option === correct;
            });

            applied += 1;

        }


        return applied;

    }


    // ==================================================
    // SAVE AI RESULT
    // Usaremos esta função quando ligarmos a IA.
    // ==================================================

    async saveExtractedQuestions(jobId,examId,questions){
        const transaction = await sequelize.transaction();
        try {

            const job =  await ExamExtractionJob.findByPk(jobId,
                        {
                            transaction
                        }
                    );


            if (!job) {

                throw new Error(
                    "Processo de extração não encontrado"
                );

            }


            for (
                const questionData
                of questions
            ) {

                const extractedQuestion =
                    await ExtractedQuestion
                        .create(
                            {
                                extraction_job_id:
                                    jobId,

                                exam_id:
                                    examId,

                                topic_id:
                                    questionData.topic_id ||
                                    null,

                                question_number:
                                    questionData.question_number,

                                statement:
                                    questionData.statement,

                                difficulty:
                                    questionData.difficulty ||
                                    null,

                                explanation:
                                    questionData.explanation ||
                                    null,

                                page_number:
                                    questionData.page_number ||
                                    null,

                                image:
                                    questionData.image ||
                                    null,

                                confidence:
                                    questionData.confidence ||
                                    null,

                                status:
                                    "pending"
                            },
                            {
                                transaction
                            }
                        );


                if (
                    Array.isArray(
                        questionData.options
                    )
                ) {

                    const options =
                        questionData.options.map(
                            option => ({

                                extracted_question_id:
                                    extractedQuestion.id,

                                option_letter:
                                    option.option_letter,

                                option_text:
                                    option.option_text ||
                                    null,

                                image:
                                    option.image ||
                                    null,

                                is_correct:
                                    option.is_correct ??
                                    null

                            })
                        );


                    await ExtractedQuestionOption
                        .bulkCreate(
                            options,
                            {
                                transaction
                            }
                        );

                }

            }


            await job.update(
                {
                    status:
                        "completed",

                    total_questions:
                        questions.length,

                    completed_at:
                        new Date()
                },
                {
                    transaction
                }
            );


            await transaction.commit();


            return await this.findJobById(
                jobId
            );


        } catch (error) {

            await transaction.rollback();

            throw error;

        }

    }

}


export default new ExamExtractionService();