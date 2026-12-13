import {Exam,University,Subject,ExamDocument,ExamQuestion,Question,QuestionOption,ExtractedQuestion} from "../models/index.js";


class ExamService {

    // =====================================================
    // CREATE
    // =====================================================

    async create(data) {

        const university =
            await University.findByPk(
                data.university_id
            );

        if (!university) {
            throw new Error(
                "Universidade não encontrada"
            );
        }


        const subject =
            await Subject.findByPk(
                data.subject_id
            );

        if (!subject) {
            throw new Error(
                "Disciplina não encontrada"
            );
        }


        return await Exam.create({

            university_id:
                data.university_id,

            subject_id:
                data.subject_id,

            title:
                data.title,

            year:
                data.year,

            exam_type:
                data.exam_type ||
                "admission",

            duration_minutes:
                data.duration_minutes ||
                null,

            total_marks:
                data.total_marks ||
                null,

            description:
                data.description ||
                null,

            status:
                "draft"
        });
    }


    // =====================================================
    // FIND ALL - ADMIN
    // =====================================================

    async findAll() {

        return await Exam.findAll({

            include: [

                {
                    model: University,
                    as: "university",
                    attributes: [
                        "id",
                        "name",
                        "short_name"
                    ]
                },

                {
                    model: Subject,
                    as: "subject",
                    attributes: [
                        "id",
                        "name"
                    ]
                },

                {
                    model: ExamDocument,
                    as: "documents"
                }

            ],

            order: [
                ["year", "DESC"],
                ["id", "DESC"]
            ]

        });
    }


    // =====================================================
    // FIND BY ID
    // =====================================================

    async findById(id) {

        const exam =
            await Exam.findByPk(
                id,
                {
                    include: [

                        {
                            model: University,
                            as: "university"
                        },

                        {
                            model: Subject,
                            as: "subject"
                        },

                        {
                            model: ExamDocument,
                            as: "documents"
                        }

                    ]
                }
            );


        if (!exam) {
            throw new Error(
                "Exame não encontrado"
            );
        }


        return exam;
    }


    // =====================================================
    // FIND PUBLISHED EXAMS BY SUBJECT
    // =====================================================

    async findPublishedBySubject(
        subjectId
    ) {

        const subject =
            await Subject.findByPk(
                subjectId
            );


        if (!subject) {

            throw new Error(
                "Disciplina não encontrada"
            );

        }


        return await Exam.findAll({

            where: {

                subject_id:
                    subjectId,

                status:
                    "published",

                // Exames só de catálogo não entram no treino.
                catalog_only:
                    false

            },

            include: [

                {
                    model: University,

                    as: "university",

                    attributes: [
                        "id",
                        "name",
                        "short_name"
                    ]

                },

                {
                    model: Subject,

                    as: "subject",

                    attributes: [
                        "id",
                        "name"
                    ]

                }

            ],

            attributes: [
                "id",
                "university_id",
                "subject_id",
                "title",
                "year",
                "exam_type",
                "duration_minutes",
                "total_marks",
                "total_questions",
                "description",
                "status"
            ],

            order: [
                ["year", "DESC"],
                ["id", "DESC"]
            ]

        });
    }

    async findAllPublished(options = {}) {
        const where = { status: "published" };

        // A lista de treino esconde os exames só de catálogo; o
        // painel de exames resolvidos pede-os explicitamente.
        if (!options.includeCatalogue) {
            where.catalog_only = false;
        }

        return await Exam.findAll({
            where,
            include: [
                {
                    model: University,
                    as: "university",
                    attributes: ["id", "name", "short_name"]
                },
                {
                    model: Subject,
                    as: "subject",
                    attributes: ["id", "name"]
                }
            ],
            attributes: [
                "id", "university_id", "subject_id", "title", "year",
                "exam_type", "duration_minutes", "total_marks",
                "total_questions", "description", "status"
            ],
            order: [["year", "DESC"], ["id", "DESC"]]
        });
    }


    // =====================================================
    // UPDATE
    // =====================================================

    async update(id, data) {

        const exam =
            await this.findById(id);


        if (data.university_id) {

            const university =
                await University.findByPk(
                    data.university_id
                );


            if (!university) {

                throw new Error(
                    "Universidade não encontrada"
                );

            }

        }


        if (data.subject_id) {

            const subject =
                await Subject.findByPk(
                    data.subject_id
                );


            if (!subject) {

                throw new Error(
                    "Disciplina não encontrada"
                );

            }

        }


        await exam.update(data);

        return await this.findById(id);
    }


    // =====================================================
    // DELETE
    // =====================================================

    async delete(id) {
        const exam =
            await this.findById(id);
        await exam.destroy();
        return {
            message:
                "Exame eliminado com sucesso"
        };
      }

    async deactivate(id) {
        const exam = await this.findById(id);
        await exam.update({ status: "inactive" });
        return await this.findById(id);
    }


    // =====================================================
    // PUBLISH
    // =====================================================

    async publish(id) {

        const exam =
            await this.findById(id);


        // Os totais derivam sempre das questões reais: um exame
        // publicado nunca pode anunciar mais questões do que as
        // que existem em exam_questions (era a origem dos
        // cabeçalhos com 40 questões e só 34 lançadas).
        const actualQuestions = await ExamQuestion.count({
            where: { exam_id: exam.id }
        });

        const marksSum =
            Number(
                await ExamQuestion.sum("marks", {
                    where: { exam_id: exam.id }
                })
            ) || actualQuestions;

        // Catálogo de exames resolvidos: o produto é o PDF do
        // caderno, por isso não há questões a validar.
        const isCatalogue = Boolean(exam.catalog_only);


        /*
         * Nenhuma questão pode ser publicada sem alternativas. Uma
         * questão assim aparece na lista do aluno (tem número) mas o
         * cartão das respostas fica vazio — foi o caso da questão 79
         * da Química II 2026. Acontece quando uma publicação antiga
         * criou a questão oficial sem as linhas de question_options.
         */
        if (!isCatalogue && actualQuestions > 0) {

            const examQuestions = await ExamQuestion.findAll({
                where: { exam_id: exam.id },
                attributes: ["question_id", "question_number"]
            });

            const numbers = new Set(examQuestions.map(row => Number(row.question_number)));
            const pending = await ExtractedQuestion.findAll({
                where: { exam_id: exam.id, status: "pending" }, attributes: ["question_number"]
            });
            if (actualQuestions < Number(exam.total_questions) ||
                numbers.size !== actualQuestions || pending.some(q => !numbers.has(Number(q.question_number)))) {
                throw new Error("Numeração incompleta ou repetida. Reveja as questões antes de publicar.");
            }

            const optionRows = await QuestionOption.findAll({
                where: {
                    question_id: examQuestions.map(item => item.question_id)
                },
                attributes: ["question_id", "option_text"]
            });

            const usable = new Map();

            for (const option of optionRows) {

                if (!String(option.option_text ?? "").trim()) continue;

                usable.set(
                    option.question_id,
                    (usable.get(option.question_id) || 0) + 1
                );
            }

            const withoutOptions = examQuestions
                .filter(item => (usable.get(item.question_id) || 0) < 2)
                .map(item => item.question_number);

            if (withoutOptions.length) {

                throw new Error(
                    `As questões ${withoutOptions.join(", ")} não têm alternativas ` +
                    "registadas (mínimo 2). Corrija as alternativas antes de publicar."
                );
            }
        }

        if (
            actualQuestions <= 0 &&
            !isCatalogue
        ) {

            throw new Error(
                "O exame precisa possuir pelo menos uma questão antes de ser publicado"
            );

        }


        if (
            marksSum <= 0 &&
            !isCatalogue
        ) {

            throw new Error(
                "A pontuação total do exame é inválida"
            );

        }


        if (isCatalogue && actualQuestions === 0) {

            await exam.update({ status: "published" });

            return await this.findById(id);

        }


        // Não publicar exames sem gabarito: todas as
        // questões precisam de pelo menos uma opção
        // correcta, senão o aluno nunca consegue pontuar.
        const questions = await ExamQuestion.findAll({
            where: { exam_id: exam.id },
            include: [
                {
                    model: Question,
                    as: "question",
                    attributes: ["id"],
                    include: [
                        {
                            model: QuestionOption,
                            as: "options",
                            attributes: ["id", "is_correct"]
                        }
                    ]
                }
            ]
        });

        const withoutAnswer = questions.filter(
            item => (item.question?.options || []).filter(
                option => option.is_correct === true
            ).length !== 1
        );

        if (withoutAnswer.length > 0) {
            throw new Error(
                `O exame tem ${withoutAnswer.length} questão(ões) sem uma única resposta certa. Reveja o gabarito.`
            );
        }


        await exam.update({
            status: "published", total_questions: actualQuestions, total_marks: marksSum
        });

        return await this.findById(id);
    }

}


export default new ExamService();
