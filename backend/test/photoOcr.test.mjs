import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import PDFDocument from "pdfkit";
import { PDFiumLibrary } from "@hyzyla/pdfium";
import { PNG } from "pngjs";
import reader from "../src/services/pdfExtractionService.js";

function makePdf(draw) {
    return new Promise((resolve, reject) => {
        const pdf = new PDFDocument({ size: [420, 280], margin: 20 });
        const buffers = [];
        pdf.on("data", chunk => buffers.push(chunk));
        pdf.on("error", reject);
        pdf.on("end", () => resolve(Buffer.concat(buffers)));
        draw(pdf);
        pdf.end();
    });
}

test("lê um PDF só com imagem em português, sem Python e sem alterar o original", async t => {
    const dir = await mkdtemp(join(tmpdir(), "exam-ocr-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const path = join(dir, "Historia_2008.pdf");
    const source = await makePdf(pdf => {
        pdf.font("Helvetica").fontSize(15).text([
            "1. Qual é a capital de Portugal?",
            "A. Lisboa", "B. Maputo", "C. Luanda", "D. Paris",
            "2. Qual é a capital de Moçambique?",
            "A. Paris", "B. Maputo", "C. Lisboa", "D. Luanda"
        ].join("\n"), { lineGap: 3 });
    });
    const library = await PDFiumLibrary.init();
    let image;
    try {
        const original = await library.loadDocument(source);
        const { data, width, height } = await original.getPage(0).render({ scale: 2 });
        image = PNG.sync.write({ width, height, data: Buffer.from(data) });
        original.destroy();
    } finally {
        library.destroy();
    }
    const scan = await makePdf(pdf => pdf.image(image, 0, 0, { width: 420 }));
    await writeFile(path, scan);
    assert.equal((await reader.readPdf(path)).text.trim(), "");
    const result = await reader.readPhoto(path);
    assert.equal(result.pages, 1);
    const qs = reader.extractQuestions(result.text);
    assert.deepEqual(qs.map(q => q.question_number), [1, 2]);
    assert.deepEqual(qs.map(q => q.options.length), [4, 4]);
    assert.match(qs[0].options[0].option_text, /Lisboa/);
    assert.match(qs[1].options[1].option_text, /Maputo/);
    assert.deepEqual(await readFile(path), scan);
});
