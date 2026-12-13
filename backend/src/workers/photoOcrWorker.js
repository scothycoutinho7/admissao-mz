// Leitura local. A imagem e o texto ficam na memória do servidor.
// PDFium e Tesseract funcionam em WebAssembly, sem executar o Python.
import { readFile } from "node:fs/promises";
import { parentPort, workerData } from "node:worker_threads";
import { PDFiumLibrary } from "@hyzyla/pdfium";
import portuguese from "@tesseract.js-data/por";
import { PNG } from "pngjs";
import { createWorker, OEM, PSM } from "tesseract.js";

// As linhas das tabelas dos exames podem atravessar a numeração ou ser
// lidas como letras. Trabalha apenas na imagem temporária usada pelo OCR.
function removeTableRules(pixels, width, height) {
    const rows = [], columns = [];
    for (let y = 0; y < height; y++) {
        let run = 0;
        for (let x = 0; x < width; x++) {
            run = pixels[y * width + x] < 227 ? run + 1 : 0;
            if (run > width * 0.45) {
                rows.push(y);
                break;
            }
        }
    }
    for (let x = 0; x < width; x++) {
        let run = 0;
        for (let y = 0; y < height; y++) {
            run = pixels[y * width + x] < 234 ? run + 1 : 0;
            if (run > height * 0.35) {
                columns.push(x);
                break;
            }
        }
    }
    // Sem uma grelha, preservar gráficos e sublinhados.
    if (rows.length < 2 && !columns.length) return;
    for (const y of rows) {
        pixels.fill(255, Math.max(0, y - 2) * width, Math.min(height, y + 3) * width);
    }
    for (const x of columns) {
        for (let y = 0; y < height; y++) {
            const start = y * width;
            pixels.fill(255, start + Math.max(0, x - 2), start + Math.min(width, x + 3));
        }
    }

    // Apagar também separadores pontilhados finos entre faixas brancas.
    let start = 0, maxInk = 0;
    for (let y = 0; y <= height; y++) {
        let ink = 0;
        if (y < height) {
            for (let x = 0; x < width; x++) {
                if (pixels[y * width + x] < 235) ink++;
            }
        }
        if (ink < width * 0.045) {
            if (y - start < height * 0.004 && maxInk > width * 0.23) {
                pixels.fill(255, start * width, y * width);
            }
            start = y + 1;
            maxInk = 0;
        } else {
            maxInk = Math.max(maxInk, ink);
        }
    }
}

async function readPage(page, worker) {
    const size = page.getOriginalSize();
    const longest = Math.max(size.originalWidth, size.originalHeight);
    if (!Number.isFinite(longest) || longest <= 0) throw new Error("Dimensões inválidas.");
    // 216 dpi para uma folha normal. Limitar a memória em scans muito grandes.
    const scale = Math.min(3, 3000 / longest);
    const { data, width, height } = await page.render({ scale, colorSpace: "Gray" });
    if (data.every(pixel => pixel === 255)) return "";
    const pixels = Buffer.from(data);
    removeTableRules(pixels, width, height);
    const encode = bytes => PNG.sync.write({ data: bytes, width, height },
        { inputColorType: 0, colorType: 0, deflateLevel: 2 });
    const first = await worker.recognize(encode(pixels));
    if (first.data.text.trim()) return first.data.text.trim();

    // Se não houver texto, repetir sem filtro e com segmentação automática.
    await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO });
    const retry = await worker.recognize(encode(Buffer.from(data)));
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
    if (!retry.data.text.trim()) {
        throw new Error(`Página ${page.number + 1} sem texto reconhecível.`);
    }
    return retry.data.text.trim();
}

async function readScan(filePath) {
    const library = await PDFiumLibrary.init();
    let pdf, worker;
    try {
        pdf = await library.loadDocument(await readFile(filePath));
        // Modelo de português instalado pelo npm. Não descarregar dados
        // de idioma de um CDN nem depender de permissões de escrita na pasta.
        worker = await createWorker("por", OEM.LSTM_ONLY, {
            langPath: portuguese.langPath + "_best_int",
            cacheMethod: "none",
            errorHandler: error => console.error("[ocr]", error)
        });
        await worker.setParameters({
            tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
            user_defined_dpi: "216"
        });
        const pages = [];
        for (const page of pdf.pages()) {
            try {
                pages.push(await readPage(page, worker));
            } finally {
                page.close();
            }
        }
        return { text: pages.join("\n\n"), pages: pages.length };
    } finally {
        await worker?.terminate();
        pdf?.destroy();
        library.destroy();
    }
}

try {
    parentPort.postMessage(await readScan(workerData.filePath));
} catch (error) {
    console.error("[ocr] Falha na leitura local", error.message);
    parentPort.postMessage({ error: "Não foi possível ler a digitalização. Confira a nitidez do PDF e os registos do servidor." });
}
