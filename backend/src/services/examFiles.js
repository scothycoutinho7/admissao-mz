import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const backend = fileURLToPath(new URL("../../", import.meta.url));
const normalize = value => String(value || "").trim().replaceAll("\\", "/");

export const uploadRoot = process.env.EXAM_UPLOAD_ROOT
    ? path.resolve(backend, process.env.EXAM_UPLOAD_ROOT)
    : path.resolve(backend, "src/uploads");

const legacyRoots = [...new Set([
    uploadRoot,
    path.resolve(backend, "src/uploads"),
    path.resolve(backend, "uploads"),
    path.resolve("src/uploads"),
    path.resolve("uploads")
])];

function readablePdf(file, expectedSize) {
    let fd;
    try {
        const stat = fs.statSync(file);
        if (!stat.isFile() || (expectedSize && +expectedSize !== stat.size)) return false;
        fd = fs.openSync(file, "r");
        const header = Buffer.alloc(1024);
        fs.readSync(fd, header, 0, header.length, 0);
        return header.includes("%PDF-");
    } catch {
        return false;
    } finally {
        if (fd !== undefined) fs.closeSync(fd);
    }
}

// Uma pesquisa por pedido, apenas se o percurso registado já não existir.
// Não guardar resultados negativos entre pedidos (o volume pode ser reposto).
export function documentLocator(roots = legacyRoots) {
    let index;
    function collect(dir) {
        let entries;
        try {
            entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch {
            return;
        }
        for (const entry of entries) {
            const file = path.join(dir, entry.name);
            if (entry.isDirectory()) collect(file);
            if (!entry.isFile() || !/\.pdf$/i.test(entry.name)) continue;
            const key = entry.name.normalize("NFC").toLowerCase();
            if (!index.has(key)) index.set(key, new Set());
            index.get(key).add(file);
        }
    }

    return document => {
        const stored = normalize(document.file_path);
        const key = stored.split(/(?:^|\/)uploads\//i).at(-1);
        // Caminho preciso, incluindo "bulk/ocr" e caminhos Windows migrados.
        if (stored && /\.pdf$/i.test(stored) && !stored.split("/").includes("..")) {
            const exact = [path.resolve(backend, stored), path.resolve(stored)];
            for (const file of exact) {
                if (readablePdf(file)) return file;
            }
            if (!path.isAbsolute(key) && key.includes("/")) {
                const matches = roots.map(root => path.join(root, key))
                    .filter(file => readablePdf(file));
                if (matches.length === 1) return matches[0];
                if (matches.length > 1) return null;
            }
        }

        // Os dois nomes técnicos podem diferir depois de uma migração.
        // Nome original só com tamanho confirmado. Nunca escolher ao acaso.
        if (!index) {
            index = new Map();
            for (const root of roots) collect(root);
        }
        const names = [document.file_name, stored];
        if (Number(document.file_size) > 0) names.push(document.original_name);
        for (const [i, value] of names.entries()) {
            const name = path.posix.basename(normalize(value)).normalize("NFC").toLowerCase();
            const paths = [...(index.get(name) || [])].filter(file =>
                readablePdf(file, i === 2 ? document.file_size : null));
            if (paths.length === 1) return paths[0];
            if (paths.length > 1) return null;
        }
        return null;
    };
}

export const locateDocument = document => documentLocator()(document);
