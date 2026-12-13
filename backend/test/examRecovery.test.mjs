import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sequelize from "../src/config/database.js";
import {
    Exam, ExamQuestion, ExamExtractionJob, ExtractedQuestion, ExtractedQuestionOption,
    ExamAttempt, StudentAnswer
} from "../src/models/index.js";
import { documentLocator } from "../src/services/examFiles.js";
import { missingQuestions, numberGaps } from "../src/services/examRecovery.js";
import { readStoredExam } from "../src/services/examPdfReader.js";
import reader from "../src/services/pdfExtractionService.js";
import extraction from "../src/services/examExtractionService.js";
import studentAnswers from "../src/services/studentAnswerService.js";

const rows = numbers => numbers.map(question_number => ({ question_number }));
const range = (n, start = 1) => Array.from({ length: n }, (_, i) => i + start);
const block = n => n + ". Qual é a unidade de carga eléctrica?\nA. Coulomb B. Newton C. Volt D. Watt E. Ampere";
const cover = "Disciplina: FÍSICA I\nAno: 2025\nNº Questões: 40\nAlternativas por questão: 5\n";

test("encontra volumes migrados, rejeita ficheiros ilegíveis e nomes ambíguos", t => {
    const root = mkdtempSync(path.join(tmpdir(), "exames-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    mkdirSync(path.join(root, "bulk"));
    mkdirSync(path.join(root, "exams"));
    const first = path.join(root, "bulk", "ficheiro.pdf");
    const second = path.join(root, "exams", "ficheiro.pdf");
    const doc = { file_path: "D:\\tmp\\uploads\\bulk\\ficheiro.pdf" };
    writeFileSync(first, "%PDF-1.6\n");
    assert.equal(documentLocator([root])(doc), first);
    assert.equal(documentLocator([root])({ file_name: "FICHEIRO.PDF" }), first);
    assert.equal(documentLocator([root])({ original_name: "ficheiro.pdf", file_size: 1 }), null);
    writeFileSync(second, "%PDF-1.6\n");
    assert.equal(documentLocator([root])({ file_name: "ficheiro.pdf" }), null);
    assert.equal(documentLocator([root])(doc), first);
    writeFileSync(first, "não é PDF");
    assert.equal(documentLocator([root])({ file_name: "ficheiro.pdf" }), second);
    rmSync(second);
    assert.equal(documentLocator([root])(doc), null);
});

test("20 de 40 questões obrigam a nova leitura, com a capa original", async t => {
    const partial = cover + range(20).map(block).join("\n");
    t.mock.method(reader, "readPdf", async () => ({ text: partial, pages: 4 }));
    const ocr = t.mock.method(reader, "readPhoto", async () => ({
        text: range(40).map(block).join("\n"), pages: 4
    }));
    const pdf = await readStoredExam("prova.pdf", 2025);
    assert.equal(ocr.mock.callCount(), 1);
    assert.equal(reader.extractQuestions(pdf.text).length, 40);
    ocr.mock.mockImplementation(async () => ({ text: range(27).map(block).join("\n"), pages: 4 }));
    await assert.rejects(readStoredExam("prova.pdf", 2025), /capa indica 40/);
    await assert.rejects(readStoredExam("prova.pdf", 2024), /ano da capa/);
});

test("preserva 41–80 e respeita uma instrução para saltar a 62", async t => {
    const text = cover + range(40, 41).map(n =>
        n === 62 ? "62. Passe para a pergunta seguinte" : block(n)).join("\n");
    t.mock.method(reader, "readPdf", async () => ({ text, pages: 4 }));
    t.mock.method(reader, "readPhoto", () => assert.fail("Não deve executar OCR"));
    const pdf = await readStoredExam("prova.pdf", 2025);
    const questions = reader.extractQuestions(pdf.text);
    assert.equal(questions.length, 39);
    assert.deepEqual(numberGaps(questions), [62]);
    assert.throws(() => missingQuestions(questions, [], rows([3, 4, 39])), /numeração/);
    assert.equal(missingQuestions(questions, rows([41]), rows([42, 43])).length, 36);
    assert.equal(missingQuestions(questions, questions, rows([41])).length, 0);
});

test("transacção guarda só números novos e conserva a prova publicada", async t => {
    const saved = [];
    const tx = { LOCK: { UPDATE: "UPDATE" }, commit: t.mock.fn(), rollback: t.mock.fn() };
    const job = { id: 8, exam_document_id: 17, update: t.mock.fn() };
    const exam = { status: "published", total_questions: 20, update: t.mock.fn() };
    t.mock.method(sequelize, "transaction", async () => tx);
    t.mock.method(ExamExtractionJob, "findByPk", async () => job);
    t.mock.method(Exam, "findByPk", async () => exam);
    t.mock.method(ExamQuestion, "findAll", async () => rows(range(20)));
    t.mock.method(ExtractedQuestion, "findAll", async () => rows([1, 21]));
    t.mock.method(ExtractedQuestion, "destroy", () => assert.fail("Nunca apagar"));
    t.mock.method(ExtractedQuestion, "create", async (q, options) => {
        assert.equal(options.transaction, tx);
        saved.push(q);
        return { id: q.question_number };
    });
    const opts = t.mock.method(ExtractedQuestionOption, "bulkCreate", async () => {});
    const questions = reader.extractQuestions(range(40).map(block).join("\n"));
    const doc = { id: 17, update: t.mock.fn() };
    await extraction.saveExtractedQuestions(8, 5, questions, doc, 4, 40);
    assert.deepEqual(saved.map(row => row.question_number), range(19, 22));
    assert.ok(saved.every(q => q.status === "pending"));
    assert.equal(job.update.mock.calls[0].arguments[0].total_questions, 19);
    assert.equal(exam.update.mock.callCount(), 0);
    assert.equal(tx.commit.mock.callCount(), 1);
    opts.mock.mockImplementation(async () => { throw new Error("erro de gravação"); });
    await assert.rejects(extraction.saveExtractedQuestions(8, 5, questions, doc, 4), /gravação/);
    assert.equal(tx.rollback.mock.callCount(), 1);
    assert.equal(tx.commit.mock.callCount(), 1);
});

test("não devolve escolhas inválidas, duplicados ou o gabarito ao aluno", async t => {
    t.mock.method(ExamAttempt, "findOne", async () => ({ id: 10, exam_id: 77, status: "in_progress" }));
    const choices = range(40).map(n => ({
        id: n, exam_question_id: n, selected_option_id: n * 7,
        examQuestion: n > 20 ? null : { question_id: n },
        selectedOption: { question_id: n === 5 ? 50 : n, is_correct: true }
    }));
    t.mock.method(StudentAnswer, "findAll", async query => {
        assert.equal(query.where.exam_attempt_id, 10);
        assert.equal(query.include[0].where.exam_id, 77);
        return [...choices, choices[0]];
    });
    const answers = await studentAnswers.findByAttempt(10, 1);
    assert.equal(answers.length, 19);
    assert.ok(answers.every(a => !a.selectedOption && !a.examQuestion && a.exam_question_id !== 5));
});
