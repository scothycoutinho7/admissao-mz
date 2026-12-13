// =====================================================
// IMPORTAÇÃO DE UM EXAME COM GABARITO (PAINEL)
//
// Recebe dois PDFs:
//   - enunciado  -> extrai as questões
//   - gabarito   -> lê as respostas e marca a alternativa
//                   correcta em cada questão
//
// Depois aplica o gabarito e deixa o exame EM REVISÃO:
// não aprova nem publica. A aprovação e a publicação
// acontecem no fim da página, no botão
// \"Validar respostas e publicar exame\", só depois de o
// admin confirmar as questões.
//
// Nunca inventa respostas: questões sem gabarito ficam
// pendentes e são reportadas para correcção manual.
// =====================================================

import {
    Exam,
    ExamExtractionJob,
    ExtractedQuestion,
    ExtractedQuestionOption
} from "../models/index.js";

import ExamDocumentService from "./examDocumentService.js";
import ExamExtractionService from "./examExtractionService.js";

const WAIT_TIMEOUT_MS = 360000;
const WAIT_INTERVAL_MS = 1200;


const waitForJob = async (jobId) => {

    const startedAt = Date.now();

    while (Date.now() - startedAt < WAIT_TIMEOUT_MS) {

        const job = await ExamExtractionJob.findByPk(jobId);

        if (!job) {
            throw new Error("Processo de extração não encontrado");
        }

        if (job.status === "completed") {
            return job;
        }

        if (job.status === "failed") {
            throw new Error(
                job.error_message ||
                "Não foi possível extrair as questões do PDF do enunciado"
            );
        }

        await new Promise(
            (resolve) => setTimeout(resolve, WAIT_INTERVAL_MS)
        );

    }

    throw new Error(
        "A extração demorou demasiado tempo. Consulte a página de revisão do exame."
    );

};


class ExamImportService {

    async importWithAnswers(examId, examFile, answerFile) {

        if (!examFile && !answerFile) {
            throw new Error(
                "Selecione o PDF do enunciado e/ou o PDF do gabarito."
            );
        }


        const exam = await Exam.findByPk(examId);

        if (!exam) {
            throw new Error("Exame não encontrado");
        }


        const report = {
            exam_id: exam.id,
            enunciado: null,
            gabarito: null,
            extraidas: 0,
            respostas: 0,
            aprovadas: 0,
            sem_gabarito: 0,
            total_questoes: 0,
            publicado: exam.status === "published",
            status: exam.status,
            avisos: []
        };


        // ==============================================
        // 1) GABARITO PRIMEIRO
        // Assim a extracção do enunciado já encontra as
        // respostas guardadas e marca-as de imediato.
        // ==============================================

        if (answerFile) {

            const document = await ExamDocumentService.upload(
                examId,
                answerFile,
                "answer_key"
            );

            report.gabarito = document.original_name;

            if (!document.parsed_answers) {
                report.avisos.push(
                    "O gabarito foi guardado, mas não foram encontradas respostas legíveis no PDF."
                );
            }

        }


        // ==============================================
        // 2) ENUNCIADO -> EXTRAÇÃO
        // ==============================================

        if (examFile) {

            const document = await ExamDocumentService.upload(
                examId,
                examFile,
                "exam"
            );

            report.enunciado = document.original_name;

            const job = await ExamExtractionService.start(
                examId,
                document.id
            );

            const finished = await waitForJob(job.id);

            report.extraidas = Number(finished.total_questions) || 0;

        }


        // ==============================================
        // 3) APLICAR GABARITO ÀS QUESTÕES EXTRAÍDAS
        // (também corrige um exame que já tinha questões)
        // ==============================================

        report.respostas =
            await ExamExtractionService.applyAnswerKeyToExam(examId);


        // ==============================================
        // 4) REVISÃO — SEM APROVAR NEM PUBLICAR
        //
        // O exame fica com as questões extraídas para o
        // admin rever na página. Só depois de confirmar
        // é que "Validar respostas e publicar exame"
        // aprova as questões e publica o exame.
        // ==============================================

        const questions = await ExtractedQuestion.findAll({
            where: { exam_id: examId },
            include: [{
                model: ExtractedQuestionOption,
                as: "options"
            }]
        });

        report.total_questoes = questions.length;

        report.aprovadas = questions.filter(
            (question) => question.status === "approved"
        ).length;

        report.sem_gabarito = questions.filter(
            (question) =>
                (question.options || []).filter(
                    (option) => option.is_correct === true
                ).length !== 1
        ).length;

        // Um exame já publicado mantém-se publicado (só as
        // questões é que esperam correcção/promoção). Os
        // restantes ficam em revisão, nunca em "processing".
        if (exam.status !== "published") {

            await exam.update({ status: "review" });

        }

        report.status = exam.status === "published"
            ? "published"
            : "review";
        report.publicado = report.status === "published";

        report.avisos.push(
            "Questões extraídas e gabarito aplicado. Reveja as questões na página e publique no fim, depois da correcção."
        );

        if (report.sem_gabarito > 0) {
            report.avisos.push(
                `${report.sem_gabarito} questão(ões) continuam sem gabarito e precisam de resposta antes de publicar.`
            );
        }


        return report;

    }

}


export default new ExamImportService();
