// A numeração impressa é a chave de comparação. Uma prova 41–80 nunca
// deve ser colada, por posição, sobre as perguntas 1–40 de outra versão.
export function missingQuestions(incoming, extracted, approved) {
    const found = new Set(incoming.map(q => Number(q.question_number)));
    if (found.size !== incoming.length || [...found].some(n => !Number.isInteger(n) || n < 1)) {
        throw new Error("Há números de questão inválidos ou repetidos no enunciado.");
    }
    const existing = new Set();
    for (const rows of [extracted, approved]) {
        const numbers = rows.map(row => Number(row.question_number));
        if (new Set(numbers).size !== rows.length || numbers.some(n => !found.has(n))) {
            throw new Error("A numeração do PDF difere da versão existente. " +
                "Use uma nova versão em revisão para conservar as respostas anteriores.");
        }
        for (const n of numbers) existing.add(n);
    }
    return incoming.filter(q => !existing.has(Number(q.question_number)));
}

export function numberGaps(rows) {
    const numbers = [...new Set(rows.map(row => Number(row.question_number)))]
        .filter(n => Number.isInteger(n) && n > 0 && n <= 999).sort((a, b) => a - b);
    const gaps = [];
    for (let i = 1; i < numbers.length; i++) {
        for (let n = numbers[i - 1] + 1; n < numbers[i]; n++) gaps.push(n);
    }
    return gaps;
}
