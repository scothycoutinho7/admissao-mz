import fs from "fs";
import ExamDocumentService   from "../services/examDocumentService.js";
import panelAccessService    from "../services/panelAccessService.js";
import DownloadUnlockService from "../services/downloadUnlockService.js";


class ExamDocumentController {

    async upload(req, res) {
        try {
            const document =
                await ExamDocumentService.upload(
                    req.params.examId,
                    req.file,
                    req.body?.document_type,
                    req.body?.as_revision === "true"
                );


            return res
                .status(201)
                .json({
                    success: true,
                    message:
                        "Documento enviado com sucesso",
                    document
                });

        } catch (error) {

            return res
                .status(400)
                .json({
                    success: false,
                    message:
                        error.message
                });

        }

    }


    async audit(req, res, next) {
        try {
            return res.json({ exams: await ExamDocumentService.audit() });
        } catch (error) {
            next(error);
        }
    }

    async preview(req, res, next) {
        try {
            const file = await ExamDocumentService.adminFile(
                req.params.examId, req.params.documentId
            );
            if (!file) return res.status(404).json({ message: "PDF não encontrado no servidor." });
            res.set("Cache-Control", "private, no-store");
            return res.type("application/pdf").sendFile(file);
        } catch (error) {
            next(error);
        }
    }

    async byExam(req, res) {
        try {
            const documents =
                await ExamDocumentService
                    .findByExam(
                        req.params.examId
                    );


            return res.json({
                success: true,
                documents
            });

        } catch (error) {            return res
                .status(400)
                .json({
                    success: false,
                    message: error.message
                });

        }

    }


    // ==============================================
    // SERVIR O DOCUMENTO DO EXAME AO ALUNO
    // (stream do PDF do enunciado)
    // ==============================================

    async streamExamDocument(req, res) {
        try {

            const examId = req.params.examId;


            const found =
                await ExamDocumentService
                    .findExamDocument(examId);


            if (!found) {
                return res.status(404).json({
                    success: false,
                    message: "Documento do exame não disponível"
                });
            }


            const { document, absolutePath } = found;


            /*
             * Não fixar o Content-Length a partir de
             * document.file_size: esse valor é um retrato do
             * momento do upload e fica errado se o PDF for
             * substituído/re-enviado. Com um tamanho antigo a
             * resposta sai cortada — o visualizador nativo do
             * browser ainda abre (pede por Range), mas o pdf.js
             * do runner recebe o corpo incompleto e não desenha
             * nenhuma página. O sendFile calcula o tamanho real
             * a partir do ficheiro em disco.
             */
            let size = null;

            try {
                size = fs.statSync(absolutePath).size;
            } catch (error) {
                size = null;
            }

            const startedAt = Date.now();

            console.log(
                `[enunciado] Exame ${examId}: a servir "${absolutePath}" ` +
                `(${size ?? "?"} bytes, doc ${document.id})`
            );

            res.type(document.file_type || "application/pdf");

            // O enunciado é material do painel: não deve ficar
            // em caches públicas/proxies.
            res.set("Cache-Control", "private, no-store");


            return res.sendFile(absolutePath, (error) => {
                if (!error) {
                    console.log(
                        `[enunciado] Exame ${examId}: enviado em ` +
                        `${Date.now() - startedAt} ms`
                    );

                    return;
                }

                console.error(
                    `[enunciado] Exame ${examId}: falha ao servir ` +
                    `"${absolutePath}": ${error.message}`
                );

                if (res.headersSent) {
                    return res.end();
                }

                return res.status(404).json({
                    success: false,
                    message: "Documento do exame não disponível"
                });
            });

        } catch (error) {

            return res
                .status(500)
                .json({
                    success: false,
                    message: error.message
                });

        }

    }

    // ==============================================
    // EXAME RESOLVIDO (GABARITO) — DOWNLOAD PAGO
    //
    // O acesso ao painel "Exames Resolvidos" é
    // confirmado no servidor antes de o ficheiro ser
    // enviado. O botão da interface é só a parte
    // visível: sem acesso activo a API responde 403.
    // ==============================================

    async streamSolvedDocument(req, res) {
        try {

            await panelAccessService.requireAccess(
                req.client.id,
                "solved_exams"
            );

            // O PDF também é um download pago: exige o desbloqueio do
            // grupo (disciplina + universidade) a que o exame pertence.
            const groupKey =
                await DownloadUnlockService
                    .groupKeyForExam(req.params.examId);

            if (groupKey) {
                await DownloadUnlockService.requireAccess(
                    req.client.id,
                    "solved_exams",
                    groupKey
                );
            }


            const found =
                await ExamDocumentService
                    .findAnswerKeyDocument(
                        req.params.examId
                    );


            if (!found) {
                return res.status(404).json({
                    success: false,
                    message: "Exame resolvido não disponível"
                });
            }


            const { document, absolutePath } = found;


            const fileName =
                String(document.original_name || `exame-resolvido-${req.params.examId}.pdf`)
                    .replace(/[^\w.\- ]+/g, "_");


            res.set("Content-Type", document.file_type || "application/pdf");

            if (document.file_size) {
                res.set("Content-Length", String(document.file_size));
            }

            res.set(
                "Content-Disposition",
                `inline; filename="${fileName}"`
            );


            return res.sendFile(absolutePath);

        } catch (error) {

            return res
                .status(error.status || 500)
                .json({
                    success: false,
                    message: error.message
                });

        }

    }

}

export default new ExamDocumentController();