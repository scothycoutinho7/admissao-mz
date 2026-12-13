import fs from "fs";
import { Worker } from "node:worker_threads";
import { fileURLToPath } from "node:url";
// Import do módulo interno: o index.js do pdf-parse
// executa código de demonstração ao ser importado.
import pdfParse from "pdf-parse/lib/pdf-parse.js";


// ==================================================
// MOTOR LOCAL DE LEITURA DE PDF
// Sem IA: usa pdf-parse para extrair o texto e
// expressões regulares para identificar questões,
// alternativas e gabaritos.
// ==================================================

class PdfExtractionService {
    // ----------------------------------------------
    // LER O PDF -> texto + número de páginas
    // ----------------------------------------------
    async readPdf(filePath) {
        if (!filePath || !fs.existsSync(filePath)) {
            throw new Error(
                "Ficheiro do documento não encontrado no servidor"
            );

        }       
         const fileBuffer = await fs.promises.readFile(filePath);

        // O Buffer do fs.readFileSync/readFile vem quase
        // sempre do Buffer pool do Node (ArrayBuffer
        // partilhado com byteOffset), e o pdf.js lê os
        // bytes em offset errado -> "bad XRef entry"
        // intermitente. Passamos uma cópia com tamanho
        // exacto, fora do pool.
        const buffer = new Uint8Array(fileBuffer);

        // Várias versões do pdf.js vêm no pdf-parse.
        // Algumas falham a abrir certos PDFs (xref),
        // por isso tentamos da mais nova para a mais
        // antiga.
        const versions = [
            "v2.0.550",
            "v1.10.88",
            "v1.9.426",
            "v1.10.100"
        ];

        let lastError = null;

        for (const version of versions) {
            try {

                const data =
                    await pdfParse(buffer, { version });

                return {
                    text: data.text || "",
                    pages: data.numpages || 0
                };

            } catch (error) {

                lastError = error;

            }

        }

        throw new Error(
            "Não foi possível ler o PDF: " +
            (lastError?.message || "erro desconhecido")
        );
    }

    async readPhoto(filePath) {
        const worker = new Worker(new URL("../workers/photoOcrWorker.js", import.meta.url), {
            workerData: { filePath }, execArgv: []
        });
        let timer;
        try {
            return await new Promise((resolve, reject) => {
                timer = setTimeout(() => reject(new Error("Tempo limite do OCR local.")), 300_000);
                worker.once("message", result =>
                    result.error ? reject(new Error(result.error)) : resolve(result));
                worker.once("error", reject);
                worker.once("exit", code =>
                    reject(new Error(`O leitor local terminou sem resultado (${code}).`)));
            });
        } finally {
            clearTimeout(timer);
            await worker.terminate();
        }
    }

    // PDF compilations longas podem bloquear o event loop por
    // dezenas de segundos. Lê-as num worker para o painel
    // continuar a responder aos pedidos de progresso.
    async readPdfOffThread(filePath) {
        const workerPath = fileURLToPath(
            new URL("../workers/pdfReadWorker.js", import.meta.url)
        );

        return await new Promise((resolve, reject) => {
            const worker = new Worker(workerPath, {
                workerData: { filePath },
                execArgv: []
            });

            worker.once("message", (result) => {
                if (result?.error) {
                    reject(new Error(result.error));
                } else {
                    resolve(result);
                }
            });

            worker.once("error", reject);

            worker.once("exit", (code) => {
                if (code !== 0) {
                    reject(new Error(
                        `O worker de leitura do PDF terminou (${code}).`
                    ));
                }
            });
        });
    }


    // ----------------------------------------------
    // TEXTO -> lista de questões
    //
    // Suporta dois estilos de enunciado:
    //  - "12. Enunciado" / "12) Enunciado" ...
    //  - "12 Enunciado"  (sem pontuação, ex. UEM)
    // E dois estilos de alternativas:
    //  - Uma por linha:      "A. Texto"
    //  - Emendadas na linha: "A. Texto B. Texto ..."
    // ----------------------------------------------

    extractQuestions(text) {

        const lines = (text || "")
            .replace(/\r/g, "")
            .split("\n");

        // "12." / "12)" / "12 -" / "12:"  (com pontuação)
        const questionPunct =
            /^(\d{1,3})\s*[.)\-–:]\s*(\S.*)$/;

        // "12 Enunciado"  (sem pontuação)
        const questionPlain =
            /^(\d{1,3})\s+(\S.*)$/;

        // Alternativa no início da linha: "A." / "A)"
        // (maiúsculas ou minúsculas: "a) Raíz")
        // Inclui ":" porque os PDFs com OCR escrevem as
        // alternativas como "A: texto" / "B: texto".
        const optionStart =
            /^([A-Ea-e])\s*[.):]\s*(.*)$/;

        // Alternativas marcadas ao longo da linha:
        // "A. texto B. texto ..."
        // NOTA: o espaço DEPOIS do ponto é lookahead
        // — se fosse consumido pelo match, "A. B. C.
        // D. E." perdia B e D (o espaço que delimitava
        // a letra seguinte já tinha sido engolido pelo
        // match anterior). Aceita-se também fim de
        // linha ("… D. E." sem espaço final).
        const inlineMarkers =
            /(?:^|\s)([A-Ea-e])\s*[.):](?=\s|$|\d)/g;

        // "12. C" -> gabarito misturado no PDF
        const bareAnswer =
            /^[('“]?[A-E][)'”]?$/i;

        // Número de questão a meio de linha, seguido
        // de maiúscula (evita cortar "3 tipos"):
        // "E. Haeckel. 2 Em que alternativa ..."
        // O que vem a seguir ao número tem de parecer uma
        // palavra (maiúscula + minúsculas), não uma unidade:
        // "… B. 1 L C. 2 L …" não são cabeças de questão.
        const embeddedPattern =
            /(?:^|\s)(\d{1,3})\s+(?=[A-ZÁÉÍÓÚÂÊÔÃÕÀÇ][a-zà-ÿ]|[«"“‘(])/g;

        // Instruções numeradas do cabeçalho NÃO são
        // questões ("1. Preencha as suas respostas...",
        // "14) PASSE PARA A PERGUNTA SEGUINTE.").
        // Sem este filtro, entram na sequência e
        // estragam a numeração das questões reais.
        const instructionLine =
            /^(?:Preencha|Na FOLHA|A maquina de leitura|A máquina de leitura|PASSE (?:A )?PARA|INSTRUÇ|INSTRU C|Disciplina:|Duração:|Duraqio|Questões:|por quest)/i;

        // "Leia o texto" / "Indique a alternativa" abrem
        // instruções do cabeçalho, mas também enunciados
        // verdadeiros ("71. Indique a alternativa que
        // lista somente doenças …"). Só contam como
        // instrução quando são curtos.
        const instructionPrefix =
            /^(?:Leia o texto|Indique a alternativa)/i;

        const isInstruction = (text) =>
            instructionLine.test(text) ||
            (
                instructionPrefix.test(text) &&
                String(text).length < 80
            );

        // Rodapé/cabeçalho de página não deve juntar-se
        // a enunciados nem alternativas
        const pageFooter =
            /\bP[áa]gina\s*\d+\s*de\s*\d+\b/i;

        // "Fim!" no fim da prova não pertence à última
        // alternativa.
        const closingLine =
            /^fim\s*[!.]*$/i;


        // -------------------------------------------
        // SECÇÕES
        // O documento pode conter várias partes
        // numeradas do zero (instruções antes do
        // exame, gabarito depois, outro ano, ...).
        // Guardamos todas e ficamos com a melhor.
        // -------------------------------------------

        const sections = [];
        let section = { questions: [] };
        sections.push(section);

        const startSection = () => {
            section = { questions: [] };
            sections.push(section);
        };


        let current = null;
        let lastNumber = 0;
        let listIndex = 0;
        const chemistry = /qu[ií]mica/i.test((text || "").slice(0, 1500));

        // Se a linha anterior era uma alternativa,
        // uma linha nova de texto pode ser o enunciado
        // da questão seguinte (OCR perdeu o número)
        let lastWasOption = false;


        // Dividir uma linha com várias alternativas
        // emendadas -> [{letter, text}, ...] ou null
        const splitInline = (line) => {

            // Em "A. D. Livingstone B. ... C. ... D. ..." o
            // primeiro D. é uma inicial do nome, não uma alternativa.
            const matches = [...line.matchAll(inlineMarkers)].filter((m, i, all) => {
                if (!i || line.slice(all[i - 1].index + all[i - 1][0].length, m.index).trim()) {
                    return true;
                }
                return !all.slice(i + 1).some(other => other[1] === m[1]);
            });
            // Em "E. d) e (c)", o d) refere-se ao enunciado. Pode vir
            // imediatamente após outra alternativa ou numa linha própria.
            const last = matches.at(-1);
            const previous = matches.at(-2);
            if (previous && /[a-e]\)$/.test(last[0]) &&
                last[1].toUpperCase() < previous[1].toUpperCase() &&
                !line.slice(previous.index + previous[0].length, last.index).trim()) {
                matches.pop();
            }

            if (matches.length < 2) {
                return null;
            }

            // Só cortamos se a linha COMEÇA com uma
            // alternativa (evita partir frases do
            // enunciado que contenham "D." a meio).
            if (matches[0].index !== 0) {
                return null;
            }

            const parts = [];

            for (let i = 0; i < matches.length; i++) {

                const start =
                    matches[i].index +
                    matches[i][0].length;

                const end =
                    i + 1 < matches.length
                        ? matches[i + 1].index
                        : line.length;

                parts.push({
                    letter: matches[i][1].toUpperCase(),
                    text: line.slice(start, end).trim()
                });

            }

            return parts;

        };


        const addOption = (letter, optionText) => {

            if (!current) {
                return;
            }

            const exists = current.options.some(
                option =>
                    option.option_letter === letter
            );

            if (!exists) {

                current.options.push({
                    option_letter: letter,
                    option_text: optionText,
                    is_correct: null
                });

            }

        };


        const queue = [...lines];

        while (queue.length > 0) {

            let line = queue.shift().trim();

            if (!line) {
                continue;
            }


            // Rodapé de página / "Fim!": ignorar
            if (pageFooter.test(line) || closingLine.test(line)) {
                continue;
            }


            // ---------------------------------------
            // INÍCIO DE QUESTÃO A MEIO DA LINHA
            // Nalguns PDFs a última alternativa e o
            // enunciado da questão seguinte vêm na
            // mesma linha: "E. Haeckel. 2 Em que ..."
            // Cortamos e voltamos a processar o resto.
            // ---------------------------------------

            let cutAt = null;

            for (const candidate of line.matchAll(embeddedPattern)) {

                const number =
                    parseInt(candidate[1], 10);

                const digitAt =
                    candidate.index +
                    (candidate[0].startsWith(" ") ? 1 : 0);

                const sequential =
                    number === lastNumber + 1;

                const restart =
                    number === 1 &&
                    lastNumber > 1;

                if (
                    digitAt > 0 &&
                    (sequential || restart)
                ) {
                    // "13" e depois "Os 14 Pontos..." é uma só
                    // pergunta quando ainda não há alternativas.
                    if ((current && !current.options.length && !optionStart.test(line)) ||
                        questionPunct.test(line) || questionPlain.test(line)) {
                        continue;
                    }
                    // Em "A. 1 Coulomb." e "B. 2 Faraday.", o número
                    // inicia a resposta. Protege também opções em linha
                    // sem impedir "E. Haeckel. 2 Em que ...".
                    const beforeNumber = line.slice(0, digitAt);
                    if (/(?:^|\s)[A-Ea-e]\s*[.):]\s*$/.test(beforeNumber)) {
                        continue;
                    }

                    // GUARDA: o resto não pode ser a
                    // CONTINUAÇÃO de uma lista de
                    // alternativas emendadas. Em
                    // "A. 1 B. 2 C. 3 D. 4 E. 5" o 2
                    // é sequencial e sem este guarda o
                    // corte roubava C/D/E para uma
                    // questão falsa. O resto começa
                    // com "2 C." (número+letra+ponto);
                    // já "2 Em que ..." (enunciado
                    // verdadeiro) não casa.
                    const rest =
                        line.slice(digitAt).trim();

                    const restIsOptions =
                        /^\d{1,3}\s*[.)]?\s*[A-Ea-e][.)]/
                            .test(rest);

                    if (!restIsOptions) {
                        cutAt = digitAt;
                        break;
                    }
                }

            }


            if (cutAt !== null) {

                queue.unshift(line.slice(cutAt).trim());

                line = line.slice(0, cutAt).trim();

                if (!line) {
                    continue;
                }

            }


            // ---------------------------------------
            // INÍCIO DE QUESTÃO
            // O número pode vir sozinho na linha
            // ("2\nEm que alternativa...").
            //
            // GUARDA: um "2" isolado é comum como
            // expoente de fórmula ("…(g = 10 m/s\n2\n)").
            // Nesse caso a linha seguinte é um fecho/fragmento
            // (")", …), não um enunciado — sem esta guarda,
            // criava-se uma questão falsa e TODA a
            // numeração seguinte ficava desalinhada.
            // ---------------------------------------

            const bareNumber =
                line.match(/^(\d{1,3})[.)\-–:]?$/);

            // O pdf-parse pode devolver o índice de CH₄ ou de H₂O
            // numa linha isolada. Não o interpretar como nova pergunta.
            if (chemistry && current && /^\d{1,2}$/.test(line)) {
                const option = current.options.at(-1);
                const field = option ? "option_text" : "statement";
                const target = option || current;
                const nextQuestion = option && Number(line) === lastNumber + 1 &&
                    /^[A-ZÀ-Ý][a-zà-ÿ]+\s/.test((queue.find(raw => raw.trim()) || "").trim());
                if (!nextQuestion && /(?:^|[\s(])\d*(?:[A-Z][a-z]?){1,6}$/.test(target[field])) {
                    target[field] += line;
                    lastWasOption = false;
                    continue;
                }
            }

            // Numa grelha, o número pode ficar alinhado com a primeira
            // alternativa, uma linha abaixo do enunciado já identificado.
            const aligned = line.match(/^(\d{1,3})\s+(A[.)]\s*.+)$/);
            if (aligned && current?.question_number === Number(aligned[1]) &&
                !current.options.length && current.statement.length >= 5) {
                line = aligned[2];
            }
            if (line === "e:" && current && !current.options.length) {
                current.statement += " e:";
                continue;
            }

            let match = null;

            if (bareNumber) {

                const next =
                    (queue.find(raw => raw.trim()) ?? "")
                        .trim();

                const startsText =
                    /^[A-Za-zÀ-ÿ\"“'«(]/.test(next);

                const looksLikeStatement =
                    next.length >= 15 && startsText;

                const value = parseInt(bareNumber[1], 10);

                const followsSequence =
                    value === lastNumber + 1;

                const opensDocument =
                    lastNumber === 0 &&
                    section.questions.length === 0 &&
                    value >= 1 &&
                    value <= 120;

                // Número sozinho na linha: aceita-se também
                // com um enunciado curto ("62." + "Na
                // reacção …"), desde que siga a sequência
                // ou abra o documento. O expoente de uma
                // fórmula ("(g = 10 m/s" / "2" / ")") fica
                // de fora porque a linha seguinte não é
                // texto.
                const continuesSequence =
                    (followsSequence || opensDocument) &&
                    next.length >= 8 &&
                    startsText;

                if (looksLikeStatement || continuesSequence) {
                    match = [null, bareNumber[1], ""];
                }
                // senão: expoente/fragmento — cai para o
                // código de continuação abaixo (o dígito
                // junta-se ao enunciado/alternativa actual)

            } else {

                match =
                    line.match(questionPunct) ||
                    line.match(questionPlain);
            }

            if (match) {

                const number =
                    parseInt(match[1], 10);

                let statement =
                    match[2].trim();


                // Linhas de instrução/cabeçalho não
                // são questões
                if (isInstruction(statement)) {
                    continue;
                }


                // Algumas questões enumeram exemplos 1., 2., 3. entre
                // a introdução e a primeira opção de resposta.
                if (current && !current.options.length && /^\d+[.)]\s/.test(line) &&
                    ((number === 1 && current.statement.endsWith(":")) ||
                     (listIndex && number === listIndex + 1))) {
                    current.statement += " " + line;
                    listIndex = number;
                    continue;
                }
                listIndex = 0;

                // Separador vertical do enunciado:
                // "2. | Considere uma reacção..."
                statement = statement
                    .replace(/^\|\s*/, "")
                    .trim();


                // "12. C" -> começamos uma secção de
                // gabarito (fica vazia; guardamos a
                // secção do enunciado).
                // Linhas como "3 - C" fazem parte de tabelas de
                // correspondência no enunciado (por exemplo, fases
                // da mitose). Não são uma mudança para o gabarito.
                const tablePairLine =
                    /^\d{1,2}\s*[-–]\s*[A-E]$/i.test(line);

                // "44 A" seguido de "Revolução Gloriosa..." é um
                // enunciado partido entre linhas, não um gabarito.
                if (/^\d+\s+[Aa]$/.test(line) && number === lastNumber + 1 &&
                    current?.options.length >= 2) {
                    const nextIndex = queue.findIndex(raw => raw.trim());
                    const next = queue[nextIndex]?.trim();
                    if (next && /^[A-Za-zÀ-ÿ]/.test(next) && !optionStart.test(next) &&
                        !pageFooter.test(next) && next.length >= 12) {
                        statement += " " + next;
                        queue.splice(0, nextIndex + 1);
                    }
                }
                if (bareAnswer.test(statement) && !tablePairLine) {
                    current = null;
                    lastNumber = number;
                    startSection();
                    continue;
                }


                // Tolerância a números perdidos pelo
                // OCR (gaps de 1–2): sem ela, uma
                // questão perdida descarta todas as
                // seguintes (sequencial rígido).
                // Digitalizações antigas perdem vários
                // números seguidos ("4" -> "/3",
                // "11" -> "1."), por isso a janela é
                // maior — as falsas cabeças de resolução
                // saltam +12 ou mais.
                const sequential =
                    number > lastNumber &&
                    number <= lastNumber + 6;

                // Reinício só quando a secção actual
                // é fraca (ex.: instruções antes do
                // exame). Linhas de tabela "1. Telófase"
                // em secção forte não reiniciam.
                const sectionComplete =
                    section.questions.filter(
                        quest =>
                            quest.options.length >= 2
                    ).length;

                const restart =
                    number === 1 &&
                    lastNumber > 1 &&
                    sectionComplete < 2;

                // PRIMEIRA QUESTÃO DO DOCUMENTO
                // A numeração pode não começar em 1: as
                // provas da UEM da série II (Física,
                // Biologia II, Geografia II, História I,
                // Português II, Química II) numeram as
                // questões de 41 a 80. Sem isto, nenhuma
                // passava na janela sequencial (41 > 0+6)
                // e o exame ficava sem questões.
                const firstOfDocument =
                    lastNumber === 0 &&
                    section.questions.length === 0 &&
                    number >= 1 &&
                    number <= 120 &&
                    (statement.length >= 15 || statement === "" ||
                        // Uma pergunta curta pode abrir a série 41–80.
                        // Exigir a opção A na linha seguinte distingue-a
                        // dos números de tabelas e índices de fórmulas.
                        (statement.length >= 5 && /^A\s*[.):]/i.test(
                            (queue.find(raw => raw.trim()) || "").trim()
                        )));

                if (!sequential && !restart && !firstOfDocument) {

                    // Não perder uma quantidade ou referência partida
                    // entre linhas ("durante mais de" / "12 meses...").
                    if (current) {
                        const last = current.options.at(-1);
                        const target = last || current;
                        const field = last ? "option_text" : "statement";
                        if (/^\d+\s+[a-zà-ÿ]/.test(line) || /\bp[áa]g\.$/i.test(target[field])) {
                            target[field] += " " + line;
                            lastWasOption = false;
                        }
                    }
                    continue;

                }


                if (restart) {
                    startSection();
                }

                lastNumber = number;

                current = {
                    question_number: number,
                    statement: statement,
                    options: [],
                    page_number: null,
                    difficulty: null,
                    explanation: null,
                    topic_id: null,
                    confidence: null
                };

                section.questions.push(current);

                continue;

            }


            if (!current) {
                continue;
            }


            // ---------------------------------------
            // INÍCIO DE QUESTÃO SEM NÚMERO
            // O OCR de digitalizações perde com
            // frequência a numeração ("1.") e a linha
            // começa direto com o enunciado. Detetamos:
            // linha após alternativas, que começa com
            // maiúscula e tem comprimento razoável.
            // A numeração segue a ordem das questões.
            //
            // EXCEÇÃO: linhas que são alternativas
            // ("D. I e III apresentam...") também
            // começam com maiúscula — sem a exclusão,
            // a 4.ª alternativa virava "questão" nova e
            // D/E deixavam de pertencer à questão.
            // ---------------------------------------

            const nextOption = lastWasOption
                ? queue.find(raw => raw.trim())?.trim().match(/^([DE])[.):]/i)?.[1].toUpperCase()
                : null;
            if (
                lastWasOption &&
                current.options.length >= 3 &&
                // Uma continuação de C. pode começar em maiúscula.
                // Se a próxima linha for D., ainda é a mesma pergunta.
                !(current.options.length < 5 && nextOption === "ABCDE"[current.options.length]) &&
                /^[A-ZÁÉÍÓÚÂÊÔÃÕ]/.test(line) &&
                line.length >= 20 &&
                !isInstruction(line) &&
                !optionStart.test(line)
            ) {

                const nextNumber = lastNumber + 1;

                current = {
                    question_number: nextNumber,
                    statement: line,
                    options: [],
                    page_number: null,
                    difficulty: null,
                    explanation: null,
                    topic_id: null,
                    confidence: null
                };

                section.questions.push(current);

                lastNumber = nextNumber;
                lastWasOption = false;

                continue;

            }

            lastWasOption = false;


            // ---------------------------------------
            // ALTERNATIVAS (linha inicial ou emendadas)
            // ---------------------------------------

            const optionLine =
                line.match(optionStart);

            const inline =
                splitInline(line);


            if (inline) {

                for (const part of inline) {
                    addOption(part.letter, part.text);
                }

                lastWasOption = true;

                continue;

            }


            if (optionLine) {

                addOption(
                    optionLine[1].toUpperCase(),
                    optionLine[2].trim()
                );

                lastWasOption = true;

                continue;

            }


            // ---------------------------------------
            // CONTINUAÇÃO: enunciado ou última
            // alternativa detectada. A linha pode
            // continuar a alternativa anterior e já
            // começar outras emendadas (ex.: "… dia
            // após. B. No primeiro dia …").
            // ---------------------------------------

            if (current.options.length > 0) {

                const lastOption =
                    current.options[
                        current.options.length - 1
                    ];

                const markers =
                    [...line.matchAll(inlineMarkers)];

                if (markers.length > 0) {

                    // Primeira alternativa da linha
                    // vem a meio: o texto antes dela
                    // pertence à alternativa anterior.
                    const cut =
                        markers[0].index +
                        (markers[0][0].startsWith(" ")
                            ? 1
                            : 0);

                    const prefix =
                        line.slice(0, cut).trim();

                    if (prefix) {

                        lastOption.option_text =
                            (
                                lastOption.option_text +
                                " " +
                                prefix
                            ).trim();

                    }

                    const rest =
                        line.slice(cut);

                    const parts =
                        splitInline(rest);

                    if (parts) {

                        for (const part of parts) {
                            addOption(
                                part.letter,
                                part.text
                            );
                        }

                    } else {

                        const optionLine =
                            rest.match(optionStart);

                        if (optionLine) {

                            addOption(
                                optionLine[1].toUpperCase(),
                                optionLine[2].trim()
                            );

                        }

                    }

                    continue;

                }

                lastOption.option_text =
                    (
                        lastOption.option_text +
                        " " +
                        line
                    ).trim();

            } else {

                current.statement =
                    (
                        current.statement +
                        " " +
                        line
                    ).trim();

            }

        }


        // -------------------------------------------
        // ESCOLHER A MELHOR SECÇÃO
        // Preferimos a secção com mais questões
        // completas (>= 2 alternativas). Se nenhuma
        // tiver alternativas, devolvemos a secção com
        // mais enunciados para o admin corrigir na
        // revisão.
        // -------------------------------------------

        const completeness =
            quest =>
                quest.statement.length >= 5 &&
                quest.options.length >= 2;

        const best =
            [...sections].sort(

                (a, b) => {

                    const aComplete =
                        a.questions.filter(completeness).length;

                    const bComplete =
                        b.questions.filter(completeness).length;

                    if (aComplete !== bComplete) {
                        return bComplete - aComplete;
                    }

                    return (
                        b.questions.length -
                        a.questions.length
                    );

                }

            )[0];


        const complete =
            best.questions.filter(completeness);


        if (complete.length > 0) {
            return complete;
        }

        return best.questions.filter(
            question =>
                question.statement.length >= 15
        );

    }


    // Analisa o texto antes de criar ou alterar registos. A ausência de
    // campos na capa, por si só, não obriga a executar OCR.
    inspectExam(cover, original = cover) {
        const text = (cover.text || "").trim();
        const questions = this.extractQuestions(text);
        const count = questions.length;
        const total = original.totalQuestions ?? cover.totalQuestions;
        const optionPattern =
            /alternativas\s+por\s+quest[ãa]o\s*:\s*\|?\s*([2-5])\b/i;
        const options = Number(original.head?.match(optionPattern)?.[1] ??
            cover.head?.match(optionPattern)?.[1]);

        // Algumas digitalizações têm milhares de caracteres de OCR
        // corrompido e só duas ou três questões reconhecíveis.
        const sparse = !total && text.length > 6000 && count * 2000 < text.length;
        if (sparse || !questions.some(q => q.options.length >= 2)) {
            return {
                count, needsOcr: true,
                error: `Leitura insuficiente (${count} questões). Reveja o texto do PDF.`
            };
        }

        const skipped = new Set([...text.matchAll(
            /^[ \t|\[]*(\d{1,3})[.,)]?[\s|]+PASSE (?:A )?PARA A PERGUNTA SEGUINTE/gim
        )].map(match => Number(match[1])));
        const numbers = new Set(questions.map(q => q.question_number));
        if (numbers.size !== count || [...skipped].some(n => numbers.has(n))) {
            return { count, needsOcr: original === cover, error: "Numeração ambígua no PDF. Reveja as questões." };
        }
        // Há capas antigas que indicam uma pergunta a menos. Só
        // admitir a extra em revisão se a sequência e TODAS as opções
        // estiverem presentes. Nunca ignorar uma questão em falta.
        const extra = total && count === total + 1 && !skipped.size && options &&
            questions.every((q, i) => q.question_number === i + 1 &&
                q.options.length === options && q.options.every((o, j) =>
                    o.option_letter === "ABCDE"[j]));
        if (total && count !== total && count + skipped.size !== total && !extra) {
            return {
                count, needsOcr: original === cover,
                error: `Foram lidas ${count} questões. A capa indica ${total} e há ${skipped.size} ` +
                    "instruções para saltar perguntas. Confira o PDF."
            };
        }
        const expectedOptions = options || (original !== cover
            ? Math.max(...questions.map(q => q.options.length)) : 0);
        const incomplete = questions.find(q =>
            q.options.length < 2 || (expectedOptions && q.options.length !== expectedOptions) ||
            q.options.some(o => !o.option_text?.trim())
        );
        if (incomplete) {
            return {
                count, needsOcr: original === cover,
                error: `Alternativas incompletas na questão ${incomplete.question_number}. ` +
                    "Reveja o enunciado antes de importar."
            };
        }

        const sequence = [...numbers, ...skipped].sort((a, b) => a - b);
        const gap = sequence.some((n, i) => i > 0 && n !== sequence[i - 1] + 1);
        if (original !== cover && original.totalQuestions && cover.totalQuestions &&
            original.totalQuestions !== cover.totalQuestions) {
            return { count, error: "As duas leituras discordam sobre o total da capa." };
        }
        if (gap && original !== cover) {
            return { count, error: "Numeração incompleta após o OCR. Confira a digitalização." };
        }
        const warnings = [];
        if (gap) warnings.push("Numeração com saltos. Confira o enunciado e o gabarito.");
        if (extra) {
            warnings.push(`A capa indica ${total}, mas há ${count} questões completas. Confira o gabarito.`);
        }
        const irregular = questions.find(q => q.options.some((o, i) => o.option_letter !== "ABCDE"[i]));
        if (irregular && original !== cover) {
            return { count, error: "Letras das alternativas incompletas após o OCR." };
        }
        if (irregular) {
            warnings.push(`Confira as letras das opções na questão ${irregular.question_number}.`);
        }
        return { count, needsOcr: gap || Boolean(irregular), warning: warnings.join(" ") || null };
    }


    // ----------------------------------------------
    // GABARITO -> { "1": "A", "2": "B", ... }
    // ----------------------------------------------

    parseAnswerKey(text) {

        const answers = {};
        const lines = (text || "")
            .replace(/\r/g, "")
            .split("\n");

        // "12 C" / "12-C" / "12. C" / "12) (C)"
        // Só linhas que são só número + letra,
        // para não capturar texto qualquer.
        const answerPattern =
            /^(\d{1,3})\s*[.)\-–:]?\s*\(?([A-Ea-e])\)?\s*$/;

        // Guias de correcção da app: a questão é uma linha
        // normal e a resposta vem marcada na alternativa
        // ("[CORRECTA] B) Tales de Mileto").
        const markedAnswer =
            /^[\[(]\s*(?:correcta|correta)\s*[\])]\s*\(?\s*([A-Ea-e])\b/i;

        const questionStart =
            /^(\d{1,3})[.)]\s+\S/;

        let current = null;

        for (const rawLine of lines) {

            const line = rawLine.trim();

            const question = line.match(questionStart);

            if (question) {
                const number = parseInt(question[1], 10);
                const maxNext = (current ?? 0) + 6;

                if (
                    number >= 1 &&
                    number <= 100 &&
                    (current === null ||
                        (number > current && number <= maxNext))
                ) {
                    current = number;
                }
            }

            const marked = line.match(markedAnswer);

            if (marked && current !== null) {
                if (!(current in answers)) {
                    answers[current] = marked[1].toUpperCase();
                }
                continue;
            }

            const match = line.match(answerPattern);

            if (!match) {
                continue;
            }

            const number =
                parseInt(match[1], 10);

            if (number < 1) {
                continue;
            }

            if (!(number in answers)) {

                answers[number] =
                    match[2].toUpperCase();

            }

        }

        return answers;

    }


    // ----------------------------------------------
    // FICHEIRO -> questões prontas para guardar
    // ----------------------------------------------

    async extractFromFile(filePath) {

        const { text, pages } =
            await this.readPdf(filePath);

        const questions =
            this.extractQuestions(text);

        return {
            pages,
            questions
        };

    }

}


export default new PdfExtractionService();
