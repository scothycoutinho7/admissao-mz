# =====================================================
# RE-OCR DOS PDFs DE EXAMES
#
# Os PDFs digitalizados têm OCR corrompido (texto
# ilegível: "A fungio y = latz"), o que impede a
# extração de questões. Este script:
#
#   1. Renderiza cada página a 200 dpi
#   2. Corre o Tesseract (português) e reconstrói as
#      linhas de texto com as posições originais
#   3. Insere a camada de texto INVISÍVEL por cima da
#      página (render_mode=3) — o PDF continua a
#      mostrar a imagem original, mas agora tem texto
#      limpo e selecionável para o pipeline extrair
#
# Uso:
#   .venv-ocr/Scripts/python.exe scripts/reocr_pdfs.py
# =====================================

import os
import sys
import tempfile
import subprocess

import pymupdf

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TESS = os.environ.get("TESSERACT_PATH") or (
    r"C:\Program Files\Tesseract-OCR\tesseract.exe" if os.name == "nt" else "tesseract"
)
LOCAL_DATA = os.path.join(BACKEND_DIR, ".tools", "tessdata")
TESSDATA = os.environ.get("TESSDATA_DIR") or (
    LOCAL_DATA if os.path.isdir(LOCAL_DATA) else None
)

# Uso: python scripts/reocr_pdfs.py [SRC_DIR] [DST_DIR]
SRC_DIR = (
    sys.argv[1]
    if len(sys.argv) > 1
    else (
        r"D:\Admissao MZ\Exames\Admissao2025-UEM"
        r"\Selecionados para respostas"
    )
)

DST_DIR = (
    sys.argv[2]
    if len(sys.argv) > 2
    else os.path.join(SRC_DIR, "reocr")
)

# Ficheiros opcionais (lista separada por vírgula)
ONLY = (
    set(sys.argv[3].split(","))
    if len(sys.argv) > 3
    else None
)

DPI = int(os.environ.get("OCR_DPI", "200"))
PSM = os.environ.get("OCR_PSM", "4")
CONF_MIN = float(os.environ.get("OCR_CONF", "25"))

# Idioma do Tesseract ("por", "fra", "por+fra", …)
OCR_LANG = os.environ.get("OCR_LANG", "por")


def ocr_lines(png_path, adaptive=False):
    """Corre o Tesseract e devolve as linhas agrupadas,
    ordenadas por (y, x), com coordenadas em pixels."""

    command = [TESS, png_path, "stdout", "-l", OCR_LANG, "--psm", PSM]
    if TESSDATA:
        command.extend(["--tessdata-dir", TESSDATA])
    if adaptive:
        # Fotografias com sombras podem parecer páginas vazias.
        command.extend(["-c", "thresholding_method=2"])
    command.extend(["-c", "tessedit_create_tsv=1"])
    proc = subprocess.run(command, capture_output=True)
    if proc.returncode:
        detail = proc.stderr.decode("utf-8", "replace").strip()[-500:]
        raise RuntimeError(f"Tesseract ({proc.returncode}): {detail}")

    lines = {}

    for row in proc.stdout.decode("utf-8", "replace").splitlines()[1:]:

        fields = row.split("\t")

        if len(fields) < 12:
            continue

        if fields[0] != "5":          # nível palavra
            continue

        try:
            conf = float(fields[10])
        except ValueError:
            continue

        text = fields[11].strip()

        if conf < CONF_MIN or not text:
            continue

        key = (fields[1], fields[2], fields[3], fields[4])

        try:
            left = int(fields[6])
            top = int(fields[7])
            height = int(fields[9])
        except ValueError:
            continue

        line = lines.setdefault(key, {
            "words": [],
            "x0": left,
            "y0": top,
            "y1": top + height,
            "maxh": height
        })

        line["words"].append(text)
        line["x0"] = min(line["x0"], left)
        line["y0"] = min(line["y0"], top)
        line["y1"] = max(line["y1"], top + height)
        line["maxh"] = max(line["maxh"], height)

    return sorted(
        lines.values(),
        key=lambda item: (item["y0"], item["x0"])
    )


def reocr(src_path, dst_path):

    doc = pymupdf.open(src_path)
    scale = 72.0 / DPI

    for page_index, page in enumerate(doc):

        # Renderizar ANTES do redact (a imagem
        # original é que interessa para o OCR)
        pixmap = page.get_pixmap(dpi=DPI)
        if pixmap.is_unicolor and all(c == 255 for c in pixmap.pixel(0, 0)):
            # Algumas provas têm uma página de verso em branco.
            continue

        # Remover a camada de texto ANTIGA (OCR
        # corrompido) — sem ela o pdf-parse extrai
        # texto duplicado/errado. As imagens e
        # vetores são preservados.
        page.add_redact_annot(page.rect)

        page.apply_redactions(
            text=pymupdf.PDF_REDACT_TEXT_REMOVE,
            images=pymupdf.PDF_REDACT_IMAGE_NONE,
            graphics=pymupdf.PDF_REDACT_LINE_ART_NONE
        )

        # mkstemp + close: no Windows o handle do
        # NamedTemporaryFile ficaria aberto e o
        # pymupdf não consegue escrever por cima
        fd, tmp_path = tempfile.mkstemp(suffix=".png")
        os.close(fd)

        try:
            pixmap.save(tmp_path)

            lines = ocr_lines(tmp_path)
            if not lines:
                lines = ocr_lines(tmp_path, adaptive=True)
            if not lines:
                raise RuntimeError(
                    f"Página {page_index + 1} sem texto reconhecido após duas leituras."
                )
        finally:
            os.unlink(tmp_path)

        for line in lines:

            text = " ".join(line["words"])

            # helv só aceita latin-1
            text = text.encode(
                "latin-1", "replace"
            ).decode("latin-1")

            x = line["x0"] * scale
            baseline = line["y1"] * scale
            fontsize = max(5.0, line["maxh"] * scale * 0.95)

            page.insert_text(
                pymupdf.Point(x, baseline),
                text,
                fontsize=fontsize,
                fontname="helv",
                render_mode=3,          # invisível
                color=(1, 1, 1)
            )

        print(
            f"  página {page_index + 1}: "
            f"{len(lines)} linhas OCR"
        )

    doc.save(dst_path)
    doc.close()


def main():

    if not os.path.isdir(DST_DIR):
        os.makedirs(DST_DIR)

    files = [
        name for name in sorted(os.listdir(SRC_DIR))
        if name.lower().endswith(".pdf")
        and (ONLY is None or name in ONLY)
    ]

    if not files:
        print("Nenhum PDF em", SRC_DIR)
        sys.exit(1)

    print(f"{len(files)} PDFs encontrados")

    failures = 0

    for name in files:

        src = os.path.join(SRC_DIR, name)
        dst = os.path.join(DST_DIR, name)

        print(f"\n=== {name}")

        try:
            reocr(src, dst)
            print(f"  OK -> {dst}")
        except Exception as error:
            failures += 1
            print(f"  FALHOU: {error}")

    print(f"\n{len(files) - failures}/{len(files)} processados")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
