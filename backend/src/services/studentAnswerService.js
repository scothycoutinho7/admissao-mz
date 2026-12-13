import sequelize from "../config/database.js";

import {
    Exam,
    ExamAttempt,
    ExamQuestion,
    StudentAnswer,
    Question,
    QuestionOption
} from "../models/index.js";

import AiExplanationService
    from "./aiExplanationService.js";


// Uma tentativa antiga pode conter respostas de outra versão da prova.
export function currentAnswers(rows) {
    const byQuestion = new Map();
    for (const row of rows) {
        const id = row.exam_question_id;
        if (row.selected_option_id == null || !row.examQuestion || !row.selectedOption ||
            row.examQuestion.question_id !== row.selectedOption.question_id ||
            byQuestion.has(id)) continue;
        byQuestion.set(id, row);
    }
    return [...byQuestion.values()];
}

async function loadCurrentAnswers(attempt, transaction) {
    const rows = await StudentAnswer.findAll({
        where: { exam_attempt_id: attempt.id },
        include: [
            { model: ExamQuestion, as: "examQuestion", required: true,
                where: { exam_id: attempt.exam_id }, attributes: ["id", "question_id", "marks"] },
            { model: QuestionOption, as: "selectedOption", required: true,
                attributes: ["id", "question_id", "is_correct"] }
        ],
        order: [["answered_at", "DESC"], ["id", "DESC"]],
        transaction
    });
    return currentAnswers(rows);
}

class StudentAnswerService {

    constructor() {

        // Pedidos simultâneos de explicação para a mesma
        // questão partilham uma única chamada à IA.
        this.explanationJobs = new Map();
    }


    // =====================================================
    // VALIDAR TENTATIVA DO CLIENTE
    // =====================================================

    async validateAttempt(
        attemptId,
        clientId,
        transaction = null
    ) {

        const attempt =
            await ExamAttempt.findOne({

                where: {
                    id: attemptId,
                    client_id: clientId
                },

                transaction

            });


        if (!attempt) {

            throw new Error(
                "Tentativa não encontrada."
            );

        }


        if (
            attempt.status !==
            "in_progress"
        ) {

            throw new Error(
                "Esta tentativa já não está ativa."
            );

        }


        // =================================================
        // VERIFICAR EXPIRAÇÃO
        // =================================================

        if (
            attempt.expires_at &&
            new Date() >
            new Date(
                attempt.expires_at
            )
        ) {

            await attempt.update(
                {
                    status: "expired"
                },
                {
                    transaction
                }
            );


            throw new Error(
                "O tempo do exame terminou."
            );

        }


        return attempt;

    }


    // =====================================================
    // RESPONDER QUESTÃO
    // =====================================================

    async answer(
        attemptId,
        clientId,
        data
    ) {

        const transaction =
            await sequelize.transaction();


        try {

            const attempt =
                await this.validateAttempt(
                    attemptId,
                    clientId,
                    transaction
                );


            const {
                exam_question_id,
                selected_option_id
            } = data;


            if (
                !exam_question_id ||
                !selected_option_id
            ) {

                throw new Error(
                    "Questão e alternativa são obrigatórias."
                );

            }


            // =================================================
            // LOCALIZAR QUESTÃO DO EXAME
            // =================================================

            const examQuestion =
                await ExamQuestion.findOne({

                    where: {

                        id:
                            exam_question_id,

                        exam_id:
                            attempt.exam_id

                    },

                    include: [

                        {
                            model:
                                Question,

                            as:
                                "question"
                        }

                    ],

                    transaction

                });


            if (!examQuestion) {

                throw new Error(
                    "Questão não pertence a este exame."
                );

            }

            // =================================================
            // VALIDAR ALTERNATIVA
            // =================================================

            const option =
                await QuestionOption.findOne({

                    where: {

                        id:
                            selected_option_id,

                        question_id:
                            examQuestion.question_id

                    },

                    transaction

                });


            if (!option) {

                throw new Error(
                    "Alternativa inválida para esta questão."
                );

            }


            // =================================================
            // CORREÇÃO DA RESPOSTA
            // =================================================

            const isCorrect =
                option.is_correct === true;


            const marksAwarded =
                isCorrect
                    ? Number(examQuestion.marks)
                    : 0;


            // =================================================
            // VERIFICAR SE JÁ RESPONDEU
            // =================================================

            let studentAnswer =
                await StudentAnswer.findOne({

                    where: {

                        exam_attempt_id:
                            attemptId,

                        exam_question_id:
                            exam_question_id

                    },

                    transaction

                });


            if (studentAnswer) {

                await studentAnswer.update(
                    {

                        selected_option_id:
                            selected_option_id,

                        is_correct:
                            isCorrect,

                        marks_awarded:
                            marksAwarded,

                        answered_at:
                            new Date()

                    },
                    {
                        transaction
                    }
                );

            } else {

                studentAnswer =
                    await StudentAnswer.create(
                        {

                            exam_attempt_id:
                                attemptId,

                            exam_question_id:
                                exam_question_id,

                            selected_option_id:
                                selected_option_id,

                            is_correct:
                                isCorrect,

                            marks_awarded:
                                marksAwarded,

                            answered_at:
                                new Date()

                        },
                        {
                            transaction
                        }
                    );

            }


            // =================================================
            // CONTAR QUESTÕES RESPONDIDAS
            // =================================================

            await attempt.update(
                {
                    answered_questions: (await loadCurrentAnswers(attempt, transaction)).length
                },
                {
                    transaction
                }
            );


            await transaction.commit();


            return {

                id:
                    studentAnswer.id,

                exam_question_id:
                    studentAnswer.exam_question_id,

                selected_option_id:
                    studentAnswer.selected_option_id,

                answered_at:
                    studentAnswer.answered_at,

                attempt_cancelled:
                    false,

                message:
                    null

            };

        } catch (error) {

            await transaction.rollback();

            throw error;

        }

    }


    // =====================================================
    // REMOVER RESPOSTA
    // =====================================================

    async removeAnswer(
        attemptId,
        clientId,
        examQuestionId
    ) {

        const transaction =
            await sequelize.transaction();


        try {

            const attempt =
                await this.validateAttempt(
                    attemptId,
                    clientId,
                    transaction
                );


            const answer =
                await StudentAnswer.findOne({

                    where: {

                        exam_attempt_id:
                            attemptId,

                        exam_question_id:
                            examQuestionId

                    },

                    transaction

                });


            if (!answer) {

                throw new Error(
                    "Resposta não encontrada."
                );

            }


            await answer.destroy({
                transaction
            });


            const answeredQuestions = (await loadCurrentAnswers(attempt, transaction)).length;

            await attempt.update(
                {

                    answered_questions:
                        answeredQuestions

                },
                {
                    transaction
                }
            );


            await transaction.commit();


            return true;

        } catch (error) {

            await transaction.rollback();

            throw error;

        }

    }


    // =====================================================
    // OBTER RESPOSTAS DURANTE O EXAME
    // =====================================================

    async findByAttempt(
        attemptId,
        clientId
    ) {

        const attempt =
            await ExamAttempt.findOne({

                where: {

                    id:
                        attemptId,

                    client_id:
                        clientId

                }

            });


        if (!attempt) {

            throw new Error(
                "Tentativa não encontrada."
            );

        }


        if (
            attempt.status !==
            "in_progress"
        ) {

            throw new Error(
                "Esta tentativa já foi encerrada."
            );

        }


        // O gabarito e as notas nunca fazem parte da resposta ao aluno.
        const answers = await loadCurrentAnswers(attempt);
        return answers.map(({ id, exam_question_id, selected_option_id, answered_at }) =>
            ({ id, exam_question_id, selected_option_id, answered_at }));
    }

    // =====================================================
    // SUBMETER EXAME
    // =====================================================

    async submit(
        attemptId,
        clientId
    ) {

        const transaction =
            await sequelize.transaction();


        try {

            const attempt =
                await ExamAttempt.findOne({

                    where: {

                        id:
                            attemptId,

                        client_id:
                            clientId

                    },

                    transaction

                });


            if (!attempt) {

                throw new Error(
                    "Tentativa não encontrada."
                );

            }


            if (
                attempt.status ===
                "submitted"
            ) {

                throw new Error(
                    "Este exame já foi submetido."
                );

            }


            if (
                attempt.status ===
                "cancelled"
            ) {

                throw new Error(
                    "Esta tentativa foi cancelada."
                );

            }


            // =================================================
            // CARREGAR QUESTÕES
            // =================================================

            const examQuestions =
                await ExamQuestion.findAll({

                    where: {

                        exam_id:
                            attempt.exam_id

                    },

                    attributes: [

                        "id",
                        "marks"

                    ],

                    transaction

                });


            // =================================================
            // CARREGAR RESPOSTAS
            // =================================================

            const answers = await loadCurrentAnswers(attempt, transaction);

            // =================================================
            // RECORRIGIR TODAS AS RESPOSTAS
            // =================================================

            let correctAnswers =
                0;

            let wrongAnswers =
                0;

            let score =
                0;


            for (
                const answer of answers
            ) {

                const selectedOption =
                    answer.selectedOption;


                const examQuestion =
                    answer.examQuestion;


                const isCorrect =
                    !!selectedOption &&
                    selectedOption.is_correct === true;


                const marksAwarded =
                    isCorrect &&
                    examQuestion
                        ? Number(
                            examQuestion.marks
                        )
                        : 0;


                await answer.update(
                    {

                        is_correct:
                            isCorrect,

                        marks_awarded:
                            marksAwarded

                    },
                    {
                        transaction
                    }
                );


                if (isCorrect) {

                    correctAnswers++;

                    score +=
                        marksAwarded;

                } else {

                    wrongAnswers++;

                }

            }


            // =================================================
            // TOTAIS
            // =================================================

            const totalQuestions =
                examQuestions.length;


            const answeredQuestions = answers.length;

            const unansweredQuestions =
                Math.max(
                    totalQuestions -
                    answeredQuestions,
                    0
                );


            const totalMarks =
                examQuestions.reduce(
                    (
                        total,
                        question
                    ) =>
                        total +
                        Number(
                            question.marks
                        ),
                    0
                );


            const percentage =
                totalMarks > 0
                    ? (
                        score /
                        totalMarks
                    ) * 100
                    : 0;


            // =================================================
            // VERIFICAR SE O TEMPO TERMINOU
            // =================================================

            const expired =
                attempt.expires_at &&
                new Date() >
                new Date(
                    attempt.expires_at
                );


            // =================================================
            // ATUALIZAR TENTATIVA
            // =================================================

            await attempt.update(
                {

                    status:
                        expired
                            ? "expired"
                            : "submitted",

                    submitted_at:
                        new Date(),

                    total_questions:
                        totalQuestions,

                    answered_questions:
                        answeredQuestions,

                    correct_answers:
                        correctAnswers,

                    wrong_answers:
                        wrongAnswers,

                    unanswered_questions:
                        unansweredQuestions,

                    score:
                        score,

                    total_marks:
                        totalMarks,

                    percentage:
                        Number(
                            percentage.toFixed(2)
                        )

                },
                {
                    transaction
                }
            );


            await transaction.commit();


            return await this.getResult(
                attemptId,
                clientId
            );

        } catch (error) {

            await transaction.rollback();

            throw error;

        }

    }


    // =====================================================
    // EXPLICAÇÃO DE UMA RESPOSTA COM IA
    // =====================================================
    // Só depois do exame encerrado. O texto gerado é
    // guardado em questions.explanation para não voltar a
    // gastar chamadas à IA (e para o admin poder revê-lo).
    // =====================================================

    async explainQuestion(
        attemptId,
        clientId,
        examQuestionId
    ) {

        const attempt =
            await ExamAttempt.findOne({

                where: {
                    id: attemptId,
                    client_id: clientId
                }

            });


        if (!attempt) {

            throw new Error(
                "Tentativa não encontrada."
            );

        }


        if (attempt.status === "in_progress") {

            throw new Error(
                "Termine o exame antes de pedir a explicação " +
                "da resposta."
            );

        }


        const examQuestion =
            await ExamQuestion.findOne({

                where: {
                    id: examQuestionId,
                    exam_id: attempt.exam_id
                },

                include: [
                    {
                        model: Question,
                        as: "question",

                        attributes: [
                            "id",
                            "statement",
                            "type",
                            "difficulty",
                            "explanation"
                        ],

                        include: [
                            {
                                model: QuestionOption,
                                as: "options",

                                attributes: [
                                    "id",
                                    "option_letter",
                                    "option_text",
                                    "is_correct"
                                ]
                            }
                        ]
                    }
                ]

            });


        if (!examQuestion || !examQuestion.question) {

            throw new Error(
                "Questão não pertence a este exame."
            );

        }


        const question = examQuestion.question;


        // Já existe explicação (do admin ou gerada antes)
        // — devolve-se sem chamar a IA.
        if (question.explanation && question.explanation.trim()) {

            return {
                explanation: question.explanation,
                cached: true
            };

        }


        const options =
            (question.options || [])
                .slice()
                .sort((a, b) =>
                    String(a.option_letter).localeCompare(
                        String(b.option_letter)
                    )
                );


        // Duas abas abertas na mesma questão: uma só chamada.
        const jobKey = `question:${question.id}`;


        if (this.explanationJobs.has(jobKey)) {

            const explanation =
                await this.explanationJobs.get(jobKey);

            return {
                explanation,
                cached: true
            };

        }


        const job = AiExplanationService
            .generateAnswerExplanation({
                statement: question.statement,
                difficulty: question.difficulty,
                options: options.map((option) => ({
                    id: option.id,
                    option_letter: option.option_letter,
                    option_text: option.option_text,
                    is_correct: option.is_correct === true
                }))
            });


        this.explanationJobs.set(jobKey, job);


        let explanation;

        try {

            explanation = await job;

        } finally {

            this.explanationJobs.delete(jobKey);

        }


        // Cache na própria questão. Se a gravação falhar,
        // a explicação continua a ser devolvida ao aluno.
        try {

            await question.update({
                explanation
            });

        } catch (error) {

            console.error(
                "Não foi possível guardar a explicação da questão:",
                error.message
            );

        }


        return {
            explanation,
            cached: false
        };

    }


    // =====================================================
    // PERGUNTAR À IA SOBRE UMA QUESTÃO
    // O aluno escreve a dúvida e a IA responde com base
    // no enunciado, nas alternativas e na opção que ele
    // escolheu (para poder explicar erros concretos).
    // =====================================================

    async askQuestion(
        attemptId,
        clientId,
        examQuestionId,
        { message, history = [] } = {}
    ) {

        const attempt =
            await ExamAttempt.findOne({

                where: {
                    id: attemptId,
                    client_id: clientId
                }

            });


        if (!attempt) {

            throw new Error(
                "Tentativa não encontrada."
            );

        }


        if (attempt.status === "in_progress") {

            throw new Error(
                "Termine o exame antes de perguntar sobre as " +
                "questões."
            );

        }


        const examQuestion =
            await ExamQuestion.findOne({

                where: {
                    id: examQuestionId,
                    exam_id: attempt.exam_id
                },

                include: [
                    {
                        model: Question,
                        as: "question",

                        attributes: [
                            "id",
                            "statement",
                            "type",
                            "difficulty"
                        ],

                        include: [
                            {
                                model: QuestionOption,
                                as: "options",

                                attributes: [
                                    "id",
                                    "option_letter",
                                    "option_text",
                                    "is_correct"
                                ]
                            }
                        ]
                    }
                ]

            });


        if (!examQuestion || !examQuestion.question) {

            throw new Error(
                "Questão não pertence a este exame."
            );

        }


        const question = examQuestion.question;


        const options =
            (question.options || [])
                .slice()
                .sort((a, b) =>
                    String(a.option_letter).localeCompare(
                        String(b.option_letter)
                    )
                );


        const studentAnswer =
            await StudentAnswer.findOne({

                where: {
                    exam_attempt_id: attempt.id,
                    exam_question_id: examQuestion.id
                },

                attributes: [
                    "selected_option_id"
                ]

            });


        const selectedOption =
            options.find(option =>
                option.id === studentAnswer?.selected_option_id
            );


        const answer =
            await AiExplanationService.answerQuestion({
                statement: question.statement,
                difficulty: question.difficulty,
                options: options.map((option) => ({
                    id: option.id,
                    option_letter: option.option_letter,
                    option_text: option.option_text,
                    is_correct: option.is_correct === true
                })),
                selectedOptionLetter:
                    selectedOption?.option_letter || null,
                message,
                history: Array.isArray(history) ? history : []
            });


        return { answer };

    }


    // =====================================================
    // RESULTADO
    // =====================================================

    async getResult(
        attemptId,
        clientId
    ) {

        const attempt =
            await ExamAttempt.findOne({

                where: {

                    id:
                        attemptId,

                    client_id:
                        clientId

                },

                include: [

                    {

                        model:
                            Exam,

                        as:
                            "exam",

                        attributes: [

                            "id",
                            "title",
                            "year",
                            "exam_type"

                        ]

                    },

                    {

                        model:
                            StudentAnswer,

                        as:
                            "answers",

                        attributes: [

                            "id",
                            "exam_question_id",
                            "selected_option_id",
                            "is_correct",
                            "marks_awarded",
                            "answered_at"

                        ],

                        include: [

                            {

                                model:
                                    ExamQuestion,

                                as:
                                    "examQuestion",

                                attributes: [

                                    "id",
                                    "question_number",
                                    "marks",
                                    "passage"

                                ],

                                include: [

                                    {

                                        model:
                                            Question,

                                        as:
                                            "question",

                                        attributes: [

                                            "id",
                                            "statement",
                                            "type",
                                            "explanation"

                                        ],

                                        include: [

                                            {

                                                model:
                                                    QuestionOption,

                                                as:
                                                    "options",

                                                attributes: [

                                                    "id",
                                                    "option_letter",
                                                    "option_text",
                                                    "is_correct"

                                                ]

                                            }

                                        ]

                                    }

                                ]

                            },

                            {

                                model:
                                    QuestionOption,

                                as:
                                    "selectedOption",

                                attributes: [

                                    "id",
                                    "option_letter",
                                    "option_text"

                                ]

                            }

                        ]

                    }

                ]

            });


        if (!attempt) {

            throw new Error(
                "Resultado não encontrado."
            );

        }        if (attempt.status === "in_progress") {

            throw new Error(
                "O exame ainda não foi submetido."
            );

        }


        // =================================================
        // LISTA COMPLETA DE QUESTÕES (com gabarito)
        // Permite ao frontend mostrar TODAS as respostas,
        // incluindo as questões que o estudante deixou
        // por responder.
        // =================================================

        const allQuestions =
            await ExamQuestion.findAll({

                where: {
                    exam_id: attempt.exam_id
                },

                attributes: [
                    "id",
                    "question_number",
                    "marks",
                    "passage"
                ],

                include: [
                    {
                        model: Question,
                        as: "question",

                        attributes: [
                            "id",
                            "statement",
                            "type",
                            "explanation",
                            "image"
                        ],

                        include: [
                            {
                                model: QuestionOption,
                                as: "options",

                                attributes: [
                                    "id",
                                    "option_letter",
                                    "option_text",
                                    "is_correct"
                                ]
                            }
                        ]
                    }
                ],

                order: [
                    ["question_number", "ASC"]
                ]

            });


        const answerByQuestion = {};

        for (const answer of attempt.answers) {
            answerByQuestion[answer.exam_question_id] = answer;
        }


        const questions =
            allQuestions.map(item => {

                const answer =
                    answerByQuestion[item.id] || null;

                const status =
                    !answer
                        ? "unanswered"
                        : answer.is_correct
                            ? "correct"
                            : "wrong";

                return {
                    id: item.id,
                    question_number: item.question_number,
                    marks: item.marks,
                    passage: item.passage || null,
                    statement: item.question?.statement || "",
                    explanation: item.question?.explanation || null,
                    image: item.question?.image || null,
                    options:
                        item.question?.options || [],
                    selected_option_id:
                        answer?.selected_option_id || null,
                    status
                };

            });


        const payload =
            typeof attempt.toJSON === "function"
                ? attempt.toJSON()
                : { ...attempt };


        payload.questions = questions;


        return payload;

    }

}


export default new StudentAnswerService();

