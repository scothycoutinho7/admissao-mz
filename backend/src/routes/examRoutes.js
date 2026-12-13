import express from "express";

import ExamController from "../controllers/examController.js";
import ExamDocumentController from "../controllers/examDocumentController.js";
import authMiddleware from "../middleware/authMiddleware.js";
import roleMiddleware from "../middleware/roleMiddleware.js";
import examUpload from "../config/examUpload.js";
import examExcelUpload from "../config/examExcelUpload.js";
import ExamExcelController from "../controllers/examExcelController.js";
import clientAuthMiddleware   from "../middleware/clientAuthMiddleware.js";

const router =  express.Router();


// ======================================================
// EXCEL COM TODOS OS EXAMES (ADMIN)
// Um .xlsx com título, questões, alíneas A–E e
// respostas; a importação divide tudo pelas tabelas
// exams / questions / question_options / exam_questions.
// ======================================================

const receiveExcel = (req, res, next) => {

    examExcelUpload.single("file")(req, res, (error) => {

        if (!error) {
            return next();
        }

        const status =
            error.code === "LIMIT_FILE_SIZE"
                ? 413
                : 400;

        const message =
            error.code === "LIMIT_FILE_SIZE"
                ? "O ficheiro Excel deve ter no máximo 15 MB."
                : error.message ||
                  "Não foi possível receber o ficheiro Excel.";

        return res.status(status).json({
            success: false,
            message
        });

    });

};


router.get(
    "/import-excel/template",
    authMiddleware,
    roleMiddleware(1),
    ExamExcelController.template.bind(ExamExcelController)
);


router.post(
    "/import-excel",
    authMiddleware,
    roleMiddleware(1),
    receiveExcel,
    ExamExcelController.importExcel.bind(ExamExcelController)
);

// ======================================================
// DOCUMENTO DO EXAME (ENUNCIADO) — ALUNO
// Serve o PDF do enunciado de um exame publicado.
// ======================================================

router.get(
    "/:examId/document",
    clientAuthMiddleware,
    ExamDocumentController.streamExamDocument.bind(
        ExamDocumentController
    )
);

// ======================================================
// EXAMES RESOLVIDOS — PAINEL PAGO
// A lista é acessível ao aluno autenticado; o PDF do
// gabarito exige o acesso "solved_exams" activo.
// ======================================================

router.get(
    "/solved",
    clientAuthMiddleware,
    ExamController.solved.bind(ExamController)
);

// Pacote ZIP com todos os PDFs de respostas de uma
// disciplina numa universidade (acesso pago).
router.get(
    "/solved/bundle",
    clientAuthMiddleware,
    ExamController.solvedBundle.bind(ExamController)
);

router.get(
    "/:examId/solved-document",
    clientAuthMiddleware,
    ExamDocumentController.streamSolvedDocument.bind(
        ExamDocumentController
    )
);


router.post("/:examId/documents",authMiddleware,roleMiddleware(1),
    examUpload.single(
        "document"
    ),

    ExamDocumentController.upload.bind(
        ExamDocumentController
    )
);


router.get("/document-check", authMiddleware, roleMiddleware(1),
    ExamDocumentController.audit.bind(ExamDocumentController));

router.get("/:examId/documents/:documentId/pdf", authMiddleware, roleMiddleware(1),
    ExamDocumentController.preview.bind(ExamDocumentController));

router.get("/:examId/documents",authMiddleware,roleMiddleware(1),ExamDocumentController.byExam.bind(
        ExamDocumentController
    )
);

// ======================================================
// ENUNCIADO + GABARITO NUM SÓ PASSO
// Extrai as questões, aplica as respostas e deixa o exame
// em revisão; a publicação é confirmada no fim da página.
// ======================================================

router.post(
    "/:examId/import-with-answers",
    authMiddleware,
    roleMiddleware(1),
    examUpload.fields([
        { name: "exam", maxCount: 1 },
        { name: "answer_key", maxCount: 1 }
    ]),
    ExamController.importWithAnswers.bind(ExamController)
);

// =====================================================
// EXAMES PUBLICADOS POR DISCIPLINA
// =====================================================

router.get(
    "/published",
    clientAuthMiddleware,
    ExamController.published.bind(ExamController)
);

router.get(
    "/subject/:subjectId",
    clientAuthMiddleware,
    ExamController.publishedBySubject.bind(
        ExamController
    )
);

router.post(
    "/:id/publish",
    authMiddleware,
    roleMiddleware(1),

    ExamController.publish.bind(
        ExamController
    )
);

router.post(
    "/:id/validate-publish",
    authMiddleware,
    roleMiddleware(1),
    ExamController.validateAndPublish.bind(ExamController)
);

router.patch(
    "/:id/deactivate",
    authMiddleware,
    roleMiddleware(1),
    ExamController.deactivate.bind(ExamController)
);
// =====================================================
// EXAMS
// =====================================================

router.get(
    "/",
    authMiddleware,
    ExamController.index.bind(ExamController)
);


router.get(
    "/:id",
    authMiddleware,
    ExamController.show.bind(
        ExamController
    )
);
router.post("/",authMiddleware,roleMiddleware(1),ExamController.create.bind(ExamController));
router.put("/:id",authMiddleware,roleMiddleware(1),ExamController.update.bind(ExamController));
router.delete("/:id",authMiddleware,roleMiddleware(1),ExamController.delete.bind(ExamController));


export default router;
