import { Op } from "sequelize";
import sequelize from "../config/database.js";

import {
    ExtractedQuestion,
    ExtractedQuestionOption,
    Question,
    QuestionOption,
    ExamQuestion,
    ExamAttempt,
    Exam,
    ExamDocument,
    ExamExtractionJob,
    Topic
} from "../models/index.js";


class ExtractedQuestionService {

    async findById(id) {
        const question =
            await ExtractedQuestion.findByPk(
                id,
                {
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
            );


        if (!question) {

            throw new Error(
                "Questão extraída não encontrada"
            );

        }


        return question;

    }


    // ==================================================
    // CRIAR QUESTÃO EM FALTA
    //
    // A extracção do PDF falha uma questão de vez em quando
    // (40 no exame, 39 extraídas). Esta criação manual põe a
    // questão em falta no exame, com as alternativas A–E e a
    // resposta certa, para o gabarito ficar completo e poder
    // ser publicado no fim da página.
    // ==================================================

    async createForExam(examId, data = {}) {

        const exam = await Exam.findByPk(examId);

        if (!exam) {
            throw new Error("Exame não encontrado");
        }


        const statement = String(data.statement || "").trim();

        if (!statement) {
            throw new Error("Indique o enunciado da questão");
        }


        const number = Number(data.question_number);

        if (!Number.isInteger(number) || number < 1) {
            throw new Error(
                "O número da questão deve ser um inteiro positivo"
            );
        }


        const duplicated = await ExtractedQuestion.findOne({
            where: {
                exam_id: exam.id,
                question_number: number
            }
        });

        if (duplicated) {
            throw new Error(
                `Já existe a questão nº ${number} neste exame`
            );
        }


        const letters = [];
        const options = [];

        for (const option of Array.isArray(data.options) ? data.options : []) {

            const letter = String(
                option?.letter ?? option?.option_letter ?? ""
            ).trim().toUpperCase();

            const text = String(
                option?.text ?? option?.option_text ?? ""
            ).trim();

            // Alternativas em branco não são criadas: a questão pode
            // ter só A–C, por exemplo.
            if (!letter || !text) continue;

            if (!/^[A-E]$/.test(letter)) {
                throw new Error(
                    `A alternativa "${letter}" não é válida (use A–E)`
                );
            }

            if (letters.includes(letter)) {
                throw new Error(
                    `A alternativa ${letter} está repetida`
                );
            }

            letters.push(letter);
            options.push({ letter, text });
        }


        if (options.length < 2) {
            throw new Error("Indique pelo menos duas alternativas");
        }


        const answer = String(data.answer || "").trim().toUpperCase();

        if (!letters.includes(answer)) {
            throw new Error(
                `A resposta certa tem de ser uma das alternativas preenchidas (${letters.join(", ")})`
            );
        }


        // extracted_questions.extraction_job_id é obrigatório: usa-se
        // o processo de extracção mais recente do exame. O documento
        // mais recente pode ser o gabarito (não tem extracção), por
        // isso procura-se em todos os documentos do exame.
        const documents = await ExamDocument.findAll({
            where: { exam_id: exam.id },
            order: [["id", "DESC"]]
        });

        let job = null;

        for (const document of documents) {

            job = await ExamExtractionJob.findOne({
                where: { exam_document_id: document.id },
                order: [["id", "DESC"]]
            });

            if (job) break;
        }

        if (!job) {
            throw new Error(
                "Este exame não tem um processo de extracção; carregue o enunciado primeiro"
            );
        }


        const transaction = await sequelize.transaction();

        try {

            const question = await ExtractedQuestion.create(
                {
                    extraction_job_id: job.id,
                    exam_id: exam.id,
                    question_number: number,
                    statement,
                    status: "pending"
                },
                { transaction }
            );


            await ExtractedQuestionOption.bulkCreate(
                options.map((option) => ({
                    extracted_question_id: question.id,
                    option_letter: option.letter,
                    option_text: option.text,
                    is_correct: option.letter === answer
                })),
                { transaction }
            );


            await transaction.commit();

            return await this.findById(question.id);

        } catch (error) {

            await transaction.rollback();

            throw error;
        }
    }


    // ==================================================
    // EDIT BEFORE APPROVAL
    // ==================================================

    async update(id, data) {

        const question =
            await this.findById(id);


        const {
            options,
            answer,
            answer_text,
            option_texts,
            ...questionData
        } = data;


        /*
         * O painel envia o texto das alternativas A–E. Quando a
         * extracção não criou nenhuma (alternativas em imagem, OCR que
         * perdeu as linhas), a questão ficava impossível de corrigir: o
         * aluno via-a na lista mas não tinha nada para clicar. Aqui as
         * alternativas que faltam são criadas a partir do que o painel
         * trouxe.
         */
        let optionRows = question.options || [];

        if (option_texts && typeof option_texts === "object") {

            const missing = [];

            for (const key of ["A", "B", "C", "D", "E"]) {

                const text = String(option_texts[key] ?? "").trim();

                if (!text) continue;

                const exists = optionRows.some(
                    option =>
                        String(option.option_letter || "")
                            .trim()
                            .toUpperCase() === key
                );

                if (!exists) missing.push({ letter: key, text });
            }

            if (missing.length) {

                await ExtractedQuestionOption.bulkCreate(
                    missing.map(item => ({
                        extracted_question_id: question.id,
                        option_letter: item.letter,
                        option_text: item.text,
                        is_correct: false
                    }))
                );

                const fresh = await this.findById(id);
                optionRows = fresh.options || [];
            }
        }


        const letter =
            answer === undefined ||
            answer === null
                ? null
                : String(answer)
                    .trim()
                    .toUpperCase();


        if (
            letter &&
            !optionRows.some(
                option =>
                    String(option.option_letter)
                        .toUpperCase() === letter
            )
        ) {

            throw new Error(
                `A alternativa "${letter}" não existe nesta questão`
            );

        }


        // O número da questão é o identificador do gabarito e
        // do exame publicado; não pode repetir-se no exame.
        if (
            questionData.question_number !== undefined &&
            questionData.question_number !== null &&
            String(questionData.question_number).trim() !== ""
        ) {

            const number = Number(
                questionData.question_number
            );


            if (!Number.isInteger(number) || number < 1) {

                throw new Error(
                    "O número da questão deve ser um inteiro positivo"
                );

            }


            questionData.question_number = number;


            const duplicated =
                await ExtractedQuestion.findOne({
                    where: {
                        exam_id: question.exam_id,
                        question_number: number
                    }
                });


            if (duplicated && duplicated.id !== question.id) {

                throw new Error(
                    `Já existe a questão nº ${number} neste exame`
                );

            }

        }


        await question.update(
            questionData
        );


        if (Array.isArray(options)){
            await ExtractedQuestionOption
                .destroy({
                    where: {
                        extracted_question_id:
                            question.id
                    }
                });


            await ExtractedQuestionOption
                .bulkCreate(

                    options.map(
                        option => ({

                            extracted_question_id:
                                question.id,

                            option_letter:
                                option.option_letter,

                            option_text:
                                option.option_text,

                            image:
                                option.image ||
                                null,                            is_correct:
                                option.is_correct ??
                                null
                        })
                    )

                );

        } else if (letter) {

            const answerText =
                answer_text === undefined ||
                answer_text === null
                    ? null
                    : String(answer_text).trim();


            // optionRows (e não question.options): quando as
            // alternativas acabaram de ser criadas acima, a associação
            // antiga ainda não as tem.
            for (const option of optionRows) {

                const isCorrect =
                    String(option.option_letter)
                        .toUpperCase() === letter;


                const changes = {
                    is_correct: isCorrect
                };


                // O texto da resposta é o texto da alternativa
                // correta; as restantes alternativas ficam intactas.
                if (isCorrect && answerText !== null) {

                    changes.option_text = answerText;

                }


                await option.update(
                    changes
                );

            }

        }


        // Texto de cada alternativa (A–E), editável no painel de
        // revisão: a extracção deixa alternativas sem texto
        // (imagens, tabelas, OCR) e elas impedem a publicação —
        // question_options.option_text é obrigatório na questão
        // oficial.
        if (option_texts && typeof option_texts === "object") {

            for (const option of optionRows) {

                const key =
                    String(option.option_letter || "")
                        .trim()
                        .toUpperCase();

                if (
                    !Object.prototype.hasOwnProperty.call(
                        option_texts,
                        key
                    )
                ) {
                    continue;
                }


                await option.update({
                    option_text:
                        String(option_texts[key] ?? "").trim()
                });

            }

        }


        await this.syncApprovedQuestion(
            question
        );


        return await this.findById(
            id
        );

    }


    // ==================================================
    // MANTER A QUESTÃO OFICIAL EM SINCRONIA
    // Questões aprovadas vivem também em questions,
    // question_options e exam_questions. Sem esta cópia,
    // editar o enunciado ou o gabarito não chegaria ao
    // exame que o aluno responde.
    // ==================================================

    async syncApprovedQuestion(question) {

        if (
            !question ||
            question.status !== "approved" ||
            !question.approved_question_id
        ) {

            return;

        }


        const fresh =
            await this.findById(
                question.id
            );


        await Question.update(
            {
                statement:
                    fresh.statement
            },
            {
                where: {
                    id: fresh.approved_question_id
                }
            }
        );


        const officialOptions =
            await QuestionOption.findAll({
                where: {
                    question_id:
                        fresh.approved_question_id
                }
            });


        for (const option of officialOptions) {

            const extracted =
                (fresh.options || []).find(
                    item =>
                        String(item.option_letter)
                            .toUpperCase() ===
                        String(option.option_letter)
                            .toUpperCase()
                );


            if (!extracted) continue;


            await option.update({
                is_correct:
                    extracted.is_correct === true,

                option_text:
                    extracted.option_text,

                image:
                    extracted.image || null
            });

        }


        // Alternativas que existem na questão extraída mas não na
        // oficial (criadas depois da aprovação, ou perdidas numa
        // publicação antiga) têm de ser criadas: é de question_options
        // que o aluno responde.
        const officialLetters = new Set(
            officialOptions.map(option =>
                String(option.option_letter || "")
                    .trim()
                    .toUpperCase()
            )
        );

        for (const extracted of fresh.options || []) {

            const letter = String(extracted.option_letter || "")
                .trim()
                .toUpperCase();

            const text = String(extracted.option_text || "").trim();

            if (!letter || !text || officialLetters.has(letter)) continue;

            await QuestionOption.create({
                question_id: fresh.approved_question_id,
                option_letter: letter,
                option_text: text,
                is_correct: extracted.is_correct === true,
                image: extracted.image || null
            });
        }


        if (fresh.question_number) {

            await ExamQuestion.update(
                {
                    question_number:
                        fresh.question_number
                },
                {
                    where: {
                        exam_id: fresh.exam_id,

                        question_id:
                            fresh.approved_question_id
                    }
                }
            );

        }

    }


    // ==================================================
    // REJECT
    // ==================================================

 async reject(id) {

    const transaction =
        await sequelize.transaction();

    try {

        const question =
            await ExtractedQuestion.findByPk(
                id,
                {
                    transaction
                }
            );


        if (!question) {

            throw new Error(
                "Questão extraída não encontrada"
            );

        }


        if (
            question.status ===
            "approved"
        ) {

            throw new Error(
                "Questão já aprovada"
            );

        }


        await question.update(
            {
                status:
                    "rejected"
            },
            {
                transaction
            }
        );


        const pendingQuestions = await ExtractedQuestion.count({
                where: {
                    exam_id: question.exam_id,
                    status: "pending"
                },

                transaction

            });


        if (pendingQuestions === 0) {

            await Exam.update(
                {
                    status:
                        "review"
                },
                {
                    where: {
                        id: question.exam_id,
                        status: { [Op.notIn]: ["published", "inactive"] }
                    },

                    transaction
                }
            );

        }


        await transaction.commit();
        return await this.findById(
            id
        );


    } catch (error){
        await transaction.rollback();
        throw error;

    }

}


    // ==================================================
    // APPROVE
    // ==================================================

async approve(id) {

    const transaction = await sequelize.transaction();

    try {

        // =====================================================
        // 1. BUSCAR QUESTÃO EXTRAÍDA + ALTERNATIVAS
        // =====================================================

        const extracted = await ExtractedQuestion.findByPk(
            id,
            {
                include: [
                    {
                        model: ExtractedQuestionOption,
                        as: "options"
                    }
                ],
                transaction
            }
        );


        if (!extracted) {
            throw new Error(
                "Questão extraída não encontrada"
            );
        }


        // =====================================================
        // 2. VERIFICAR SE JÁ FOI APROVADA
        // =====================================================

        if (extracted.status === "approved") {

            throw new Error(
                "Esta questão já foi aprovada"
            );

        }


        if (extracted.status === "rejected") {

            throw new Error(
                "Esta questão foi rejeitada. Altere o estado antes de aprovar."
            );

        }


        // =====================================================
        // 3. TÓPICO É OBRIGATÓRIO
        // =====================================================

        if (!extracted.topic_id) {

            throw new Error(
                "Selecione o tópico da questão antes de aprovar"
            );

        }


        // =====================================================
        // 4. VALIDAR ALTERNATIVAS
        // =====================================================

        if (
            !extracted.options ||
            extracted.options.length < 2
        ) {

            throw new Error(
                "A questão deve possuir pelo menos duas alternativas"
            );

        }


        // =====================================================
        // 5. DEVE EXISTIR EXATAMENTE UMA RESPOSTA CORRETA
        // =====================================================

        const correctOptions =
            extracted.options.filter(
                option =>
                    option.is_correct === true
            );


        if (correctOptions.length === 0) {

            throw new Error(
                "Defina a alternativa correta antes de aprovar a questão"
            );

        }


        if (correctOptions.length > 1) {

            throw new Error(
                "A questão deve possuir apenas uma alternativa correta"
            );

        }


        // Alternativas sem texto não podem virar opções oficiais:
        // question_options.option_text é NOT NULL (o aluno veria a
        // alternativa vazia). Falha aqui, com uma mensagem clara,
        // em vez do erro do Sequelize a meio da publicação.
        const withoutText =
            extracted.options.find(
                option =>
                    !String(option.option_text ?? "").trim()
            );


        if (withoutText) {

            throw new Error(
                `A alternativa ${withoutText.option_letter} da questão ` +
                `${extracted.question_number || extracted.id} está sem texto. ` +
                "Preencha as alternativas antes de publicar."
            );

        }


        // =====================================================
        // 6. VERIFICAR EXAME
        // =====================================================

        const exam = await Exam.findByPk(extracted.exam_id, {
            transaction, lock: transaction.LOCK.UPDATE
        });

        const running = await ExamAttempt.findOne({
            where: {
                exam_id: extracted.exam_id, status: "in_progress",
                [Op.or]: [{ expires_at: null }, { expires_at: { [Op.gt]: new Date() } }]
            },
            attributes: ["id"], transaction, lock: transaction.LOCK.UPDATE
        });
        if (running) {
            throw new Error("Há alunos a realizar esta prova. Aguarde o fim das tentativas para aprovar.");
        }

        if (!exam) {

            throw new Error(
                "Exame associado à questão não encontrado"
            );

        }


        // =====================================================
        // 7. DEFINIR NÚMERO DA QUESTÃO NO EXAME
        // =====================================================

        let questionNumber;


        if (extracted.question_number) {

            // IA encontrou o número no documento.
            questionNumber =
                extracted.question_number;


            // Verificar se o número já está ocupado.
            const numberExists =
                await ExamQuestion.findOne({

                    where: {
                        exam_id:
                            extracted.exam_id,

                        question_number:
                            questionNumber
                    },

                    transaction

                });


            if (numberExists) {

                throw new Error(
                    `Já existe a questão nº ${questionNumber} neste exame. ` +
                    `Verifique a numeração extraída antes de aprovar.`
                );

            }

        } else {

            // IA não conseguiu identificar o número.
            // Nesse caso buscamos a última questão aprovada.

            const lastExamQuestion =
                await ExamQuestion.findOne({

                    where: {
                        exam_id:
                            extracted.exam_id
                    },

                    order: [
                        [
                            "question_number",
                            "DESC"
                        ]
                    ],

                    transaction

                });


            questionNumber =
                lastExamQuestion
                    ? Number(
                        lastExamQuestion.question_number
                    ) + 1
                    : 1;

        }


        // =====================================================
        // 8. CRIAR QUESTÃO OFICIAL
        // =====================================================

        const question =
            await Question.create(
                {
                    topic_id:
                        extracted.topic_id,

                    statement:
                        extracted.statement,

                    type:
                        "multiple_choice",

                    difficulty:
                        extracted.difficulty ||
                        "medium",

                    explanation:
                        extracted.explanation ||
                        null,

                    image:
                        extracted.image ||
                        null,

                    marks:
                        1,

                    status:
                        true
                },
                {
                    transaction
                }
            );


        // =====================================================
        // 9. CRIAR ALTERNATIVAS OFICIAIS
        // =====================================================

        const options =
            extracted.options.map(
                option => ({

                    question_id:
                        question.id,

                    option_letter:
                        option.option_letter,

                    option_text:
                        option.option_text,

                    image:
                        option.image ||
                        null,

                    is_correct:
                        option.is_correct === true

                })
            );


        await QuestionOption.bulkCreate(
            options,
            {
                transaction
            }
        );


        // =====================================================
        // 10. LIGAR QUESTÃO AO EXAME
        // =====================================================

        await ExamQuestion.create(
            {
                exam_id:
                    extracted.exam_id,

                question_id:
                    question.id,

                question_number:
                    questionNumber,

                marks:
                    question.marks || 1
            },
            {
                transaction
            }
        );


        // =====================================================
        // 11. MARCAR EXTRAÇÃO COMO APROVADA
        // =====================================================

        await extracted.update(
            {
                status:
                    "approved",

                approved_question_id:
                    question.id
            },
            {
                transaction
            }
        );


        // =====================================================
        // 12. RECALCULAR TOTAIS DO EXAME
        // =====================================================

        const examQuestions =
            await ExamQuestion.findAll({

                where: {
                    exam_id:
                        extracted.exam_id
                },

                transaction

            });


        const totalQuestions =
            examQuestions.length;


        const totalMarks =
            examQuestions.reduce(
                (
                    total,
                    item
                ) => {

                    return (
                        total +
                        Number(item.marks)
                    );

                },
                0
            );


        await exam.update(
            {
                total_questions: Math.max(totalQuestions, Number(exam.total_questions) || 0),

                total_marks:
                    totalMarks
            },
            {
                transaction
            }
        );


        // =====================================================
        // 13. VERIFICAR QUESTÕES PENDENTES
        // =====================================================

        const pendingQuestions =
            await ExtractedQuestion.count({

                where: {
                    exam_id:
                        extracted.exam_id,

                    status:
                        "pending"
                },

                transaction

            });


        // Se todas as questões já foram revistas,
        // o exame fica pronto para a etapa final de revisão.

        if (pendingQuestions === 0 && !["published", "inactive"].includes(exam.status)) {

            await exam.update(
                {
                    status: "review"
                },
                {
                    transaction
                }
            );

        }


        // =====================================================
        // 14. COMMIT
        // =====================================================

        await transaction.commit();


        // =====================================================
        // 15. RETORNAR QUESTÃO COMPLETA
        // =====================================================

        return await Question.findByPk(
            question.id,
            {
                include: [
                    {
                        model:
                            QuestionOption,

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
        );


    } catch (error) {

        // =====================================================
        // QUALQUER ERRO DESFAZ TUDO
        // =====================================================

        await transaction.rollback();

        throw error;

    }

}

}


export default new ExtractedQuestionService();