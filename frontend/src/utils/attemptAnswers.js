// Só contam respostas que o aluno pode ver e alterar na prova actual.
// A API pode devolver IDs numéricos ou em texto.
export function answersForQuestions(questions, answers) {
    const valid = new Map(questions.map(row => [String(row.id), row]));
    const result = {};
    for (const answer of answers) {
        const row = valid.get(String(answer.exam_question_id));
        if (!row || result[row.id] || answer.selected_option_id == null) continue;
        const option = row.question?.options?.find(item =>
            String(item.id) === String(answer.selected_option_id));
        if (option) {
            result[row.id] = { ...answer, exam_question_id: row.id, selected_option_id: option.id };
        }
    }
    return result;
}
