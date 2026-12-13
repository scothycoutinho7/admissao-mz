import PdfExtractionService from "./pdfExtractionService.js";
import { findDiscipline, findVariant } from "./brochureAnswerService.js";

// CAPA DO ENUNCIADO -> DISCIPLINA / ANO / VARIANTE
//
// Formato real da capa UEM:
//   Disciplina: Matemática - I  Nº Questões: 60
//   Duração: 120 minutos
//   Ano: 2020
// Fallback: o nome do ficheiro ("Fisica_2017.pdf").
// -------------------------------------------------

export const readCover = async (filePath, scanned) => {

    let text, pages;
    try {
        ({ text, pages } = scanned ?? await PdfExtractionService.readPdf(filePath));
    } catch (error) {
        console.error("[bulk-upload] Falha na leitura directa do PDF", {
            code: error.code, detail: error.message
        });
        throw error;
    }

    const head = (text || "").slice(0, 4000);

    // Disciplina (com variante opcional "Matemática - I")
    const discMatch = head.match(
        /(?:disciplina|parte)\s*(?:[-–—]?\s*\d+)?\s*:\s*\|?\s*([^\n|]{1,60}?)(?=\s*N[ºo°]\s*Quest|\s*[|\n])/i
    );

    let subjectText =
        discMatch ? discMatch[1].trim() : null;

    // "Nº Questões: 60" (a capa pode partir a linha)
    const questionsMatch = head.match(
        /N\.?\s*[ºo°]\s*(?:de\s+)?Quest[õo][ẽe]s?\s*[:|]?\s*\|?\s*(\d{1,3})\b/i
    );

    const totalQuestions = questionsMatch
        ? Number(questionsMatch[1])
        : null;

    // Duração: "Duração: 120 minutos" (tolerante a
    // mojibake, igual a set_exam_duration_marks)
    const durationMatch = head.match(
        /dura[^0-9]{0,40}?(\d{2,3})\s*minuto/i
    );

    const duration = durationMatch
        ? Number(durationMatch[1])
        : null;

    // Ano: "Ano: 2020"
    const coverText = head.split(/instru[cç][õo]es/i, 1)[0];
    const labeledYearMatch = coverText.match(
        /ano\s*:\s*[|:\s]*((?:19|20)\d{2})/i
    );
    const standaloneYearMatch = coverText.match(
        /(?:^|\n)[^\d\n]{0,12}((?:19|20)\d{2})[^\d\n]{0,12}(?=\n|$)/i
    );
    const coverYearFallback = coverText.match(/((?:19|20)\d{2})/);
    const year = Number((labeledYearMatch || standaloneYearMatch || coverYearFallback)?.[1]) || null;

    // Variante da disciplina ("Matemática - I")
    let variant = null;

    if (subjectText) {
        variant = findVariant(subjectText);

        const discipline =
            findDiscipline(subjectText);

        subjectText = discipline
            ? discipline
            : subjectText;
    }

    return {
        text,
        pages,
        head,
        subjectText,
        totalQuestions,
        duration,
        year,
        labeledYear: Boolean(labeledYearMatch),
        variant
    };
};

// Uma só digitalização pesada de cada vez, mesmo com lotes simultâneos.
let photoQueue = Promise.resolve();

export const readPhoto = (filePath) => {
    const task = photoQueue.then(() => PdfExtractionService.readPhoto(filePath));
    photoQueue = task.then(() => undefined, () => undefined);
    return task;
};

export function checkYear(cover, year) {
    if (cover.labeledYear && year && cover.year !== Number(year)) {
        throw new Error("O ano da capa (" + cover.year + ") não corresponde ao exame (" + year + ").");
    }
}

// O texto de uma digitalização pode ser longo e só permitir recuperar
// uma parte da prova. Manter os dados da capa mesmo se o OCR os perder.
export async function readStoredExam(filePath, year) {
    let original;
    try {
        original = await readCover(filePath);
    } catch {
        // O PDFium pode abrir ficheiros que o pdf-parse não conseguiu ler.
        original = { text: "", head: "" };
    }
    checkYear(original, year);
    let cover = original;
    let check = PdfExtractionService.inspectExam(cover);
    if (check.needsOcr) {
        cover = await readCover(filePath, await readPhoto(filePath));
        checkYear(cover, year);
        check = PdfExtractionService.inspectExam(cover, original);
    }
    if (check.error) throw new Error(check.error);
    return { ...cover, totalQuestions: original.totalQuestions ?? cover.totalQuestions };
}
