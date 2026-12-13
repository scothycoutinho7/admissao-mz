import { uploadRoot } from "../services/examFiles.js";
import multer from "multer";
import path from "path";
import fs from "fs";

// =====================================================
// UPLOAD EM MASSA
// Duas pastas de ficheiros no mesmo pedido:
//   exams     — 20 a 30 enunciados (PDF)
//   brochures — 2 a 3 brochuras de respostas (PDF)
// =====================================================

const uploadPath = path.join(uploadRoot, "bulk");

if (!fs.existsSync(uploadPath)) {
    fs.mkdirSync(uploadPath, { recursive: true });
}

const storage = multer.diskStorage({

    destination: (req, file, cb) => {
        cb(null, uploadPath);
    },

    filename: (req, file, cb) => {
        const uniqueName =
            Date.now() + "-" +
            Math.round(Math.random() * 1E9);

        cb(
            null,
            uniqueName + path.extname(file.originalname)
        );
    }

});

const fileFilter = (req, file, cb) => {
    const isPdf =
        file.mimetype === "application/pdf" ||
        path.extname(file.originalname).toLowerCase() === ".pdf";

    if (!isPdf) {
        return cb(
            new Error("Apenas ficheiros PDF são permitidos"),
            false
        );
    }

    cb(null, true);
};

const bulkUpload = multer({
    storage,
    fileFilter,
    limits: {
        fileSize: 50 * 1024 * 1024,
        files: 60
    }
});

export default bulkUpload;
