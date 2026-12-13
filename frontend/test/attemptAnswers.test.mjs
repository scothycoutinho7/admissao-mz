import test from "node:test";
import assert from "node:assert/strict";
import { answersForQuestions } from "../src/utils/attemptAnswers.js";

test("40 respostas antigas nunca dão 40/20 no contador da prova actual", () => {
    const rows = Array.from({ length: 20 }, (_, i) => ({
        id: i + 1, question: { options: [{ id: 100 + i }] }
    }));
    const stale = Array.from({ length: 40 }, (_, i) => ({
        exam_question_id: i + 1, selected_option_id: i + 200
    }));
    assert.deepEqual(answersForQuestions(rows, stale), {});
    const valid = rows.map(row => ({
        exam_question_id: String(row.id), selected_option_id: String(row.id + 99)
    }));
    const mapped = answersForQuestions(rows, [...stale, ...valid, ...valid]);
    assert.equal(Object.keys(mapped).length, 20);
    assert.equal(mapped[1].selected_option_id, 100);
});

import { detectAlternativeGroups } from "../src/utils/pdfAlternatives.js";

test("as letras de uma pergunta em duas colunas ficam ligadas à sua posição", () => {
    const item = (str, x, y) => ({ str, transform: [1, 0, 0, 9, x, y] });
    const items = [
        item("8. Identifique o fenómeno.", 20, 31),
        item("A. Primeira", 50, 50), item("B. Segunda", 50, 64), item("C. Terceira", 50, 78),
        item("D. Quarta", 250, 50), item("E. Quinta", 250, 64)
    ];
    const groups = detectAlternativeGroups(items, {}, { transform: (_, matrix) => matrix });
    assert.equal(groups.length, 1);
    assert.deepEqual(groups[0].map(point => point.letter), ["A", "B", "C", "D", "E"]);
    assert.equal(groups[0][3].x, 250);
    assert.equal(groups[0][3].baselineY, 50);
});
