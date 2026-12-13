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
