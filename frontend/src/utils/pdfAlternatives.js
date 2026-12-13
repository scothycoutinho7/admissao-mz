/*
 * Detecção das alternativas impressas no PDF do enunciado.
 *
 * O painel do exame desenha uma "bolinha" clicável por cima da letra
 * de cada alternativa (A, B, C, D, E) e alinha-a com a opção
 * correspondente na base de dados. Para isso precisa de saber, para
 * cada alternativa, onde é que a letra está impressa.
 *
 * Formas encontradas nos PDFs da base:
 *
 *   1. Em coluna:      A. texto / B. texto / ...
 *   2. Numa linha:     A. 10   B. 9,8   C. 4 ...
 *   3. Letra e ponto em itens separados ("B" + ". 9,8").
 *   4. Letra sem pontuação junto ao texto ("B 12").
 *   5. Folha de respostas: "01  A  B  C  D  E" em grelha.
 *   6. Tudo na mesma linha de texto, porque a camada OCR dos exames
 *      digitalizados agrupa a linha inteira num só item:
 *      "A. 3 B. 2,5 C. 2 D. 15 E. 1". A letra é localizada dentro do
 *      item, proporcionalmente à largura do texto.
 *
 * Os números das questões também aparecem de várias maneiras: sozinhos,
 * colados ao início do enunciado ("5. de 4% com a solução...") e em
 * mais do que uma coluna (a folha de respostas dos simulados tem 20
 * linhas à esquerda e 20 à direita).
 *
 * Depois de detectar, as alternativas são ligadas às questões em duas
 * passagens: primeiro pelo número impresso imediatamente acima (o caso
 * normal); depois, para as que ficaram sem número reconhecível, pela
 * ordem de leitura do documento — que é a mesma ordem das questões na
 * base de dados.
 */

const LETTERS = "ABCDE";

const isLetter = value => /^[A-E]$/.test(value);


// ======================================================
// POSIÇÃO DE UM TEXTO NO PDF
// ======================================================

export const pdfItemPoint = (item, viewport, Util) => {
    const transform = Util.transform(viewport.transform, item.transform);

    return {
        x: transform[4],
        baselineY: transform[5],
        fontHeight: Math.hypot(transform[2], transform[3]) || 12
    };
};


/*
 * Largura do item na página. Serve para estimar onde é que uma letra
 * está dentro de um item com a linha inteira ("A. 3 B. 2,5 C. 2").
 */
const itemWidth = (item, viewport) => {
    const width = Number(item.width) || 0;

    if (!width) return 0;

    return width * (viewport.scale || 1);
};


// ======================================================
// LETRAS DAS ALTERNATIVAS
// ======================================================

/*
 * Procura as letras das alternativas dentro de um item de texto.
 *
 * Cada letra tem de estar no início do item ou depois de um espaço, e
 * de ser seguida de pontuação, de espaço, do fim do item ou de um
 * pedaço de palavra em minúsculas seguido de ponto ("Cc." — leitura
 * frequente do OCR para "C."). Isso evita apanhar palavras como
 * "A equação" no meio de um enunciado... sempre que a letra não fizer
 * parte de uma sequência A, B, C, D, E (o que é confirmado mais à
 * frente, ao formar os grupos).
 */
const inlineLabels = (item, viewport, Util) => {
    const text = String(item.str || "");
    if (!text.trim()) return [];

    const point = pdfItemPoint(item, viewport, Util);
    const width = itemWidth(item, viewport);

    // Maiúsculas: aceita também a letra seguida de espaço ("A 2300N").
    // Minúsculas (provas do ISCISA: "a) 20%", "b)-10%"): só com
    // pontuação logo a seguir, para o artigo "a" do texto não contar.
    const patterns = [
        /(?:^|\s)([A-E])(?=[).:\-–—\s]|[a-z]\.|$)/g,
        /(?:^|\s)([a-e])(?=[).:\-–—])/g
    ];

    const found = [];

    for (const pattern of patterns) {
        let match = pattern.exec(text);

        while (match) {
            const index = match.index + (match[0].length - match[1].length);

            found.push({
                letter: match[1].toUpperCase(),
                x: width
                    ? point.x + (index / Math.max(text.length, 1)) * width
                    : point.x,
                baselineY: point.baselineY,
                fontHeight: point.fontHeight,
                inline: true
            });

            match = pattern.exec(text);
        }
    }

    return found;
};


export const detectAlternativeGroups = (items, viewport, Util) => {
    const labels = [];
    const looseLetters = [];

    // Grupos formados em coluna (alternativas empilhadas). São os
    // únicos que podem ter várias linhas de altura; os grupos feitos a
    // partir de linhas horizontais continuam limitados a ~30px para
    // não voltar a costurar duas questões vizinhas.
    const columnGroups = new Set();

    for (const item of items) {
        const text = String(item.str || "").trim();
        if (!text) continue;

        // Letra sozinha, como nas colunas da folha de respostas.
        if (text.length === 1 && isLetter(text.toUpperCase())) {
            looseLetters.push({
                letter: text.toUpperCase(),
                ...pdfItemPoint(item, viewport, Util)
            });
            continue;
        }

        labels.push(...inlineLabels(item, viewport, Util));
    }

    const groups = [];


    // Se o PDF conservar a ordem de leitura, uma questão pode ter A/B/C
    // na coluna esquerda e D/E na direita. Nesse caso ordenar por Y
    // intercalaria as duas colunas. Só usar a ordem em que os objectos
    // aparecem quando o enunciado numerado e as cinco letras são explícitos.
    const parts = items.filter(item => item.str?.trim());
    for (let i = 0; i + 5 < parts.length; i++) {
        if (!/^\s*\d{1,3}[.)]\s+\S/.test(parts[i].str)) continue;
        const options = parts.slice(i + 1, i + 6);
        if (!options.every((item, j) =>
            item.str.trim().match(/^([A-E])[.)]\s+\S/)?.[1] === LETTERS[j])) continue;
        const anchor = pdfItemPoint(parts[i], viewport, Util);
        const group = options.map((item, j) => ({
            letter: LETTERS[j], ...pdfItemPoint(item, viewport, Util)
        }));
        if (group.some(point => point.baselineY <= anchor.baselineY)) continue;
        if (group.some((point, j) => group.slice(0, j).some(other =>
            Math.abs(other.x - point.x) < 3 && Math.abs(other.baselineY - point.baselineY) < 3
        ))) continue;
        groups.push(group);
        columnGroups.add(group);
    }

    // ---- 1) Alternativas em coluna ---------------------------------
    // As letras de uma coluna começam todas no mesmo x. Provas em duas
    // colunas (ISCISA) intercalam as linhas da esquerda e da direita, por
    // isso cada coluna é tratada à parte.
    const columnClusters = [];

    // As letras soltas ("A" num item só, com o texto da alternativa ao
    // lado) também entram aqui: numa lista vertical A/B/C/D/E cada
    // letra costuma vir num item separado, e antes só a leitura em
    // linha as via — como cada linha tinha uma única letra, nunca
    // formavam grupo e as alternativas em coluna não tinham bolinhas.
    for (const label of [...labels, ...looseLetters].sort((a, b) => a.x - b.x)) {
        let cluster = columnClusters.find(
            item => Math.abs(item.x - label.x) <= 25
        );

        if (!cluster) {
            cluster = { x: label.x, labels: [] };
            columnClusters.push(cluster);
        }

        cluster.labels.push(label);
    }

    for (const cluster of columnClusters) {
        const ordered = [...cluster.labels].sort(
            (a, b) => a.baselineY - b.baselineY
        );

        let current = [];
        let currentIndex = -1;

        const closeColumn = () => {
            if (current.length >= 3) {
                columnGroups.add(current);
                groups.push(current);
            }
            current = [];
            currentIndex = -1;
        };

        for (const label of ordered) {
            const index = LETTERS.indexOf(label.letter);

            if (!current.length) {
                current = [label];
                currentIndex = index;
                continue;
            }

            // As letras seguem-se na coluna. Grupos que começam em B, C
            // ou D também contam: nas provas do ISCISA o OCR perde
            // muitas vezes o "a)" da primeira linha.
            if (index === currentIndex + 1) {
                current.push(label);
                currentIndex = index;
                if (current.length === 5) closeColumn();
                continue;
            }

            closeColumn();
            current = [label];
            currentIndex = index;
        }

        closeColumn();
    }


    // ---- 2) Alternativas na mesma linha ----------------------------
    const sorted = [...labels, ...looseLetters].sort(
        (a, b) => a.baselineY - b.baselineY || a.x - b.x
    );

    const rows = [];

    for (const label of sorted) {
        let row = rows.find(item => Math.abs(item.y - label.baselineY) <= 6);

        if (!row) {
            row = { y: label.baselineY, labels: [] };
            rows.push(row);
        }

        row.labels.push(label);
    }

    for (const row of rows) {
        const ordered = row.labels.sort((a, b) => a.x - b.x);
        let index = 0;

        while (index < ordered.length) {
            const startIndex = LETTERS.indexOf(ordered[index].letter);

            const group = [{
                ...ordered[index],
                letter: LETTERS[startIndex]
            }];
            let lastLetter = startIndex;
            let next = index + 1;

            while (
                next < ordered.length &&
                group.length < 5 - startIndex
            ) {
                const candidate = ordered[next];
                const candidateIndex = LETTERS.indexOf(candidate.letter);

                // Aceita a letra certa e também as leituras erradas do
                // OCR ("E" onde estava "C", "ê" desaparecido...). Nesse
                // caso a alternativa vale pela posição na linha: a 3.ª
                // letra da linha é a alternativa C.
                const follows = candidateIndex > lastLetter &&
                    candidateIndex >= startIndex + group.length;

                if (!follows) break;

                group.push({
                    ...candidate,
                    letter: LETTERS[startIndex + group.length]
                });
                lastLetter = candidateIndex;
                next += 1;
            }

            if (group.length >= 3) {
                groups.push(group);
                index = next;
            } else {
                index += 1;
            }
        }
    }


    // ---- 3) Alternativas que continuam na linha seguinte ----------
    // "A. ... B. ..." na primeira linha e "C. ... D. ..." na segunda:
    // nenhuma das leituras anteriores forma um grupo de 3 ou mais.
    const continuations = rows
        .map(row => ({
            y: row.y,
            labels: [...row.labels].sort((a, b) => a.x - b.x)
        }));

    for (let first = 0; first < continuations.length; first += 1) {
        if (continuations[first].labels[0].letter !== "A") continue;

        const group = [];
        let letterIndex = 0;
        let cursor = first;
        let lastY = continuations[first].y;

        while (letterIndex < 5 && cursor < continuations.length) {
            const row = continuations[cursor];
            const labelsRow = [...row.labels].sort((a, b) => a.x - b.x);
            const label = labelsRow.find(
                item => item.letter === LETTERS[letterIndex]
            );

            if (!label) break;

            group.push(label);
            letterIndex += 1;

            // A letra seguinte ainda está nesta linha?
            if (labelsRow.some(item => item.letter === LETTERS[letterIndex])) {
                continue;
            }

            cursor += 1;

            if (
                cursor < continuations.length &&
                continuations[cursor].y - lastY <= 60
            ) {
                lastY = continuations[cursor].y;
            } else {
                break;
            }
        }

        if (group.length >= 3) groups.push(group);
    }


    // Remove grupos repetidos detectados pelos vários processos.
    const unique = [];
    const seen = new Set();

    for (const group of groups) {
        const signature = [
            Math.round(group[0].baselineY / 8),
            Math.round(group[0].x / 25),
            group.length,
            group[0].letter
        ].join("-");

        if (seen.has(signature)) continue;
        seen.add(signature);
        unique.push(group);
    }

    // Um grupo não pode juntar letras de linhas diferentes. A leitura
    // em coluna e a leitura em linha chegam a coser, por exemplo, o
    // "A B" da questão 2 com o "E" da questão 3 (ficam duas linhas de
    // distância), e as bolinhas desse grupo saíam espalhadas por duas
    // questões. As alternativas de uma questão cabem em ~30px.
    const MAX_GROUP_SPREAD = 32;
    const MAX_COLUMN_SPREAD = 150;

    const coherent = groups.filter(group => {
        const ys = group.map(label => label.baselineY);
        const spread = Math.max(...ys) - Math.min(...ys);

        return spread <= (columnGroups.has(group) ? MAX_COLUMN_SPREAD : MAX_GROUP_SPREAD);
    });

    // A leitura em coluna pode devolver um grupo parcial ("A, B, C")
    // quando uma letra está alguns décimos acima das restantes; nesse
    // caso a leitura em linha encontra o grupo completo ("A–E").
    // Ficamos sempre com o grupo que tem mais alternativas.
    const complete = [];

    for (const group of [...coherent].sort((a, b) => b.length - a.length)) {
        // Salta os grupos coerentes repetidos (a mesma linha lida duas
        // vezes): se já está um grupo com as mesmas letras na mesma
        // posição, este não acrescenta nada e só duplicaria bolinhas.
        const duplicate = complete.some(kept => {
            const shared = group.filter(label =>
                kept.some(other =>
                    other.letter === label.letter &&
                    Math.abs(other.x - label.x) <= 3 &&
                    Math.abs(other.baselineY - label.baselineY) <= 3
                )
            ).length;

            return shared >= Math.min(3, group.length);
        });

        if (duplicate) continue;

        const isPartial = complete.some(bigger =>
            bigger.length > group.length &&
            Math.abs((bigger[0]?.baselineY || 0) - (group[0]?.baselineY || 0)) <= 6 &&
            group.every(label =>
                bigger.some(other =>
                    other.letter === label.letter &&
                    Math.abs(other.x - label.x) <= 12 &&
                    Math.abs(other.baselineY - label.baselineY) <= 6
                )
            )
        );

        if (!isPartial) complete.push(group);
    }

    return complete;
};


// ======================================================
// NÚMEROS DAS QUESTÕES (ÂNCORAS)
// ======================================================

/*
 * Devolve os números de questão impressos na página, agrupados por
 * coluna. Cada âncora traz a coluna a que pertence, porque uma página
 * pode ter mais do que uma (folha de respostas com 20 + 20).
 *
 * Aceita o número sozinho ("12") e o número colado ao início do
 * enunciado ("12. Uma carga eléctrica..." / "12 Uma carga...").
 */
export const detectQuestionAnchors = (items, viewport, Util, questionNumbers) => {
    const numbers = [...questionNumbers]
        .map(Number)
        .filter(Number.isFinite);

    // A numeração impressa pode saltar números que não existem nas
    // questões (a prova vai de 41 a 80 mas não tem a 43, por
    // exemplo). Por isso vale o intervalo do exame e não só a lista
    // exacta: um número dentro do intervalo é uma âncora válida e é
    // resolvido depois para a questão certa. Fora do intervalo é
    // ruído ("1. Preencha..." das instruções, anos, páginas).
    const minNumber = numbers.length ? Math.min(...numbers) : 1;
    const maxNumber = numbers.length ? Math.max(...numbers) : 999;

    const candidates = [];

    for (const item of items) {
        const text = String(item.str || "").trim();

        // O OCR separa o número do enunciado com o que encontrar:
        // "12. ...", "15.| ...", "11.] ...", "17.| O enésimo...".
        // Antes só "12." e "12" contavam, e as questões 15 a 19 de uma
        // prova ficavam sem âncora nenhuma.
        const match = text.match(/^(\d{1,3})\s*[.)\]|:]*\s*(?=\S|$)/);
        if (!match) continue;

        const questionNumber = Number(match[1]);

        if (questionNumber < minNumber || questionNumber > maxNumber) {
            continue;
        }

        const point = pdfItemPoint(item, viewport, Util);

        if (point.baselineY < 20) continue;

        candidates.push({
            questionNumber,
            x: point.x,
            y: point.baselineY
        });
    }

    // Agrupa os números por coluna (x aproximado).
    const columns = [];

    for (const candidate of candidates) {
        let column = columns.find(
            item => Math.abs(item.x - candidate.x) <= 8
        );

        if (!column) {
            column = { x: candidate.x, anchors: [] };
            columns.push(column);
        }

        column.anchors.push(candidate);
        column.x = column.anchors.reduce((total, anchor) => total + anchor.x, 0) /
            column.anchors.length;
    }

    const anchors = [];

    for (const column of columns) {
        const ordered = [...column.anchors].sort((a, b) => a.y - b.y);
        const sequence = [];
        const seen = new Set();

        for (const anchor of ordered) {
            // O mesmo número pode aparecer duas vezes na página: nas
            // instruções do topo ("1. Preencha...", "2. Na FOLHA...")
            // e outra vez na questão verdadeira. Antes ficava só o
            // primeiro, a questão real perdia a âncora e as bolinhas
            // desciam uma questão. Ficam os dois; quem escolhe é a
            // distância ao grupo de alternativas (anchorAbove).
            const signature = `${anchor.questionNumber}-${Math.round(anchor.y)}`;

            if (seen.has(signature)) continue;
            seen.add(signature);

            sequence.push({ ...anchor, columnX: column.x });
        }

        // Uma coluna com um único número isolado não serve de âncora
        // para as alternativas; é ruído (números de página, anos...).
        if (sequence.length < 2) continue;

        anchors.push(...sequence);
    }

    return anchors;
};


// ======================================================
// POSICIONAR AS BOLINHAS
// ======================================================

const optionForLetter = (question, letter) =>
    (question.question?.options || []).find(
        item =>
            String(item.option_letter || "").trim().toUpperCase() === letter
    );

const mapGroup = (group, question) =>
    group
        .map(label => ({
            label,
            option: optionForLetter(question, label.letter)
        }))
        .filter(item => item.option);

/*
 * Um número só serve de âncora se estiver mesmo por cima das
 * alternativas. A 460px de distância apanhava também os números das
 * instruções do cabeçalho ("1. Preencha as suas respostas..."), o que
 * empurrava todas as questões uma linha abaixo. O enunciado de uma
 * questão fica no máximo a ~110px das suas alternativas.
 */
const MAX_ANCHOR_DISTANCE = 110;

const anchorAbove = (group, anchors) => {
    const groupY = Math.min(...group.map(label => label.baselineY));
    const groupX = Math.min(...group.map(label => label.x));

    const candidates = anchors.filter(
        anchor =>
            anchor.x <= groupX + 4 &&
            anchor.y <= groupY + 8 &&
            groupY - anchor.y <= MAX_ANCHOR_DISTANCE
    );

    if (!candidates.length) return null;

    return candidates.reduce((best, item) => {
        if (!best) return item;
        if (item.y > best.y + 1) return item;
        if (Math.abs(item.y - best.y) <= 1 && item.x > best.x) return item;
        return best;
    }, null);
};

const buildTargets = ({
    group,
    question,
    page,
    questions,
    targets
}) => {
    const mapped = mapGroup(group, question);
    const questionIndex = questions.findIndex(item => item.id === question.id);

    mapped.forEach(({ label, option }) => {
        const scale = page.scaleFactor || 1;

        /*
         * Área clicável da alternativa: começa na letra impressa ("A.")
         * e vai até à letra seguinte da mesma linha, de modo a cobrir
         * também o texto da opção ("A. Massa molar"). Antes desenhava-se
         * um círculo de 19px à esquerda da letra: quando o OCR lia mal a
         * posição, o círculo caía em cima da letra e tapava-a.
         */
        const rowMates = group
            .filter(other =>
                Math.abs(other.baselineY - label.baselineY) <= 6 &&
                other.x > label.x
            )
            .sort((a, b) => a.x - b.x);

        // A última alternativa da linha não tem letra seguinte: fica
        // com uma caixa curta (o texto pode continuar para lá dela).
        const nextX = rowMates.length
            ? rowMates[0].x
            : Math.min(page.pageWidth / scale, label.x + 90);

        // Inclui o círculo impresso à esquerda da letra: é aí que o
        // aluno tenta clicar por hábito.
        const left = Math.max(2, (label.x - 20) * scale);
        const right = Math.min(
            page.pageWidth - 2,
            Math.max(left + 24, nextX * scale - 4)
        );

        const top = Math.max(
            2,
            label.baselineY * scale - (label.fontHeight || 12) * scale - 4
        );

        targets.push({
            question,
            questionId: question.id,
            questionIndex,
            questionNumber: question.question_number,
            option,
            optionId: option.id,
            letter: label.letter,
            pageNumber: page.pageNumber,
            x: left,
            y: top,
            width: Math.max(24, right - left),
            height: (label.fontHeight || 12) * scale + 12
        });
    });
};


/*
 * pages: [{ pageNumber, pageWidth, scaleFactor, groups, anchors }]
 *
 * Devolve um array na mesma ordem, com `targets` por página.
 */
export const buildDocumentTargets = ({ pages, questions }) => {
    const ordered = [...questions].sort(
        (a, b) => Number(a.question_number) - Number(b.question_number)
    );

    const byNumber = new Map(
        ordered.map(question => [Number(question.question_number), question])
    );

    // Número impresso na prova -> questão da base. Quando a numeração
    // salta (41, 42, 44...) ou o OCR lê um número que não existe, o
    // grupo não pode ficar sem bolinhas nem roubar a questão seguinte:
    // usa-se a questão livre mais próxima do número lido.
    /*
     * O número impresso tem de existir na base, tal e qual. A procura
     * "da questão livre mais próxima" (tolerância 5, depois 1) parecia
     * inofensiva mas era ela que punha as bolinhas uma questão abaixo:
     * numa prova em que a base não tem a questão 14, o grupo da 14 ia
     * para a 15; sem a 10, ia para a 15; etc. Um grupo sem número
     * conhecido fica por colocar (e o aluno responde no painel ao
     * lado) — nunca numa questão vizinha.
     */
    const resolveQuestion = anchorNumber => {
        const exact = byNumber.get(anchorNumber);

        if (!exact) return null;

        // Se a questão do número impresso já está preenchida, este
        // grupo é uma leitura repetida da mesma linha (o OCR parte as
        // alternativas em dois grupos).
        return used.has(exact.id) ? null : exact;
    };

    // As questões aparecem na prova sempre por ordem crescente. Um
    // número que quebre a ordem é ruído do OCR (o "1" de uma fórmula
    // na página 2, por exemplo) e não pode colocar bolinhas numa
    // questão que já passou.
    let lastPlacedNumber = -Infinity;

    const used = new Set();
    const results = pages.map(page => ({
        pageNumber: page.pageNumber,
        targets: []
    }));

    const pending = [];
    const anchored = [];

    // ---- 1) Pelo número impresso acima das alternativas ------------
    pages.forEach((page, pageIndex) => {
        [...page.groups]
            .sort(
                (a, b) =>
                    (a[0]?.baselineY || 0) - (b[0]?.baselineY || 0) ||
                    (a[0]?.x || 0) - (b[0]?.x || 0)
            )
            .forEach(group => {
                const anchor = anchorAbove(group, page.anchors);
                const question = anchor
                    ? resolveQuestion(anchor.questionNumber)
                    : null;

                if (!question || used.has(question.id)) {
                    pending.push({ pageIndex, group });
                    return;
                }

                if (Number(question.question_number) <= lastPlacedNumber) {
                    pending.push({ pageIndex, group });
                    return;
                }

                if (mapGroup(group, question).length < 2) {
                    pending.push({ pageIndex, group });
                    return;
                }

                used.add(question.id);
                lastPlacedNumber = Number(question.question_number);
                anchored.push({ pageIndex, group, question });
                buildTargets({
                    group,
                    question,
                    page,
                    questions: ordered,
                    targets: results[pageIndex].targets
                });
            });
    });

    const yOf = group => Math.min(...group.map(label => label.baselineY));

    // ---- 2) Preencher as lacunas entre questões identificadas ------
    // Os grupos que ficaram sem número (enunciado e alternativas na
    // mesma linha, OCR aos pedaços) só podem ir para as questões que
    // estão entre a âncora de cima e a de baixo. E só quando o número
    // de grupos é igual ao número de questões dessa lacuna: assim o
    // grupo mais próximo da âncora de baixo fica com a questão
    // imediatamente antes dela, que é o que evita o deslize de um
    // número (a questão 1 a herdar as bolinhas da 2).
    const orderedAnchors = anchored
        .map(entry => ({ ...entry, y: yOf(entry.group) }))
        .sort((a, b) => a.pageIndex - b.pageIndex || a.y - b.y);

    const loose = pending
        .map(item => ({ ...item, y: yOf(item.group) }))
        .sort((a, b) => a.pageIndex - b.pageIndex || a.y - b.y);

    const gapKeyFor = item => {
        let before = null;
        let after = null;

        for (const anchor of orderedAnchors) {
            const isBefore =
                anchor.pageIndex < item.pageIndex ||
                (anchor.pageIndex === item.pageIndex && anchor.y < item.y);

            if (isBefore) before = anchor;
            else {
                after = anchor;
                break;
            }
        }

        return { before, after };
    };

    const gaps = new Map();

    for (const item of loose) {
        const { before, after } = gapKeyFor(item);
        const key = `${before ? before.question.id : "inicio"}-${after ? after.question.id : "fim"}`;

        if (!gaps.has(key)) gaps.set(key, { before, after, groups: [] });
        gaps.get(key).groups.push(item);
    }

    for (const gap of gaps.values()) {
        const low = gap.before ? Number(gap.before.question.question_number) : -Infinity;
        const high = gap.after ? Number(gap.after.question.question_number) : Infinity;

        const free = ordered.filter(question => {
            const number = Number(question.question_number);

            return !used.has(question.id) && number > low && number < high;
        });

        // Só quando os dois lados batem certo. Um grupo a mais ou a
        // menos significa que a leitura do PDF não corresponde à base
        // e qualquer atribuição seria um palpite.
        if (!free.length || free.length !== gap.groups.length) continue;

        // Antes da primeira questão identificada alinha-se pelo fim (a
        // última questão antes da âncora), nunca pelo início do exame.
        const targets = gap.before ? free : free.slice(free.length - gap.groups.length);

        targets.forEach((question, index) => {
            const item = gap.groups[index];

            if (!item) return;
            if (mapGroup(item.group, question).length < 3) return;

            used.add(question.id);
            buildTargets({
                group: item.group,
                question,
                page: pages[item.pageIndex],
                questions: ordered,
                targets: results[item.pageIndex].targets
            });
        });
    }

    return results;
};
