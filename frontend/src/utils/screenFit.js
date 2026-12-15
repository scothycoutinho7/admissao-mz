// Medidas de disposição em píxeis CSS. A densidade só afecta a imagem do PDF.
export function usableWidth(el, style = getComputedStyle(el)) {
    return Math.max(0, Math.floor(el.clientWidth -
        (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0)));
}

export function pageWidth(width, scale) {
    return Math.max(1, Math.floor(width * Math.max(1, Math.min(2.5, scale))));
}

export function pixelDensity(width, height, ratio) {
    // Limita o bitmap de cada página mesmo em ecrãs de alta densidade.
    return Math.min(Math.max(1, ratio || 1), 2,
        Math.sqrt(2800000 / Math.max(1, width * height)), 4096 / Math.max(width, height, 1));
}

export function paperScale(available, paper) {
    if (!(available > 0 && paper > 0)) return 1;
    return Math.min(1, Math.max(1, available - 2) / paper);
}

export function savePosition(el) {
    const pages = Array.from(el.querySelectorAll('[data-pdf-page]'));
    const page = pages.find(p => p.offsetTop + p.offsetHeight > el.scrollTop);
    if (!page || !page.offsetWidth || !page.offsetHeight) return null;
    return {
        number: page.dataset.pdfPage,
        y: (el.scrollTop - page.offsetTop) / page.offsetHeight,
        x: el.scrollLeft / page.offsetWidth
    };
}

export function restorePosition(el, saved) {
    if (!saved) return;
    const page = Array.from(el.querySelectorAll('[data-pdf-page]')).find(p => p.dataset.pdfPage === saved.number);
    if (!page) return;
    el.scrollTop = Math.max(0, page.offsetTop + saved.y * page.offsetHeight);
    el.scrollLeft = Math.max(0, saved.x * page.offsetWidth);
}

// Apenas a pré-visualização usa a escala. A impressão mantém as dimensões A4.
const observers = new WeakMap();
export const vFitPaper = {
    mounted(el) {
        const paper = el.querySelector('#cv-print-root');
        if (!paper) return;
        let last = "";
        const update = () => {
            const width = usableWidth(el);
            const base = paper.offsetWidth;
            if (!width || !base) return;
            const key = [width, base, paper.offsetHeight].join("/");
            if (key === last) return;
            last = key;
            const ratio = paperScale(width, base);
            el.style.setProperty('--mz-paper-scale', String(ratio));
            el.style.setProperty('--mz-paper-width', Math.ceil(base * ratio) + 'px');
            el.style.setProperty('--mz-paper-height', Math.ceil(paper.offsetHeight * ratio) + 'px');
        };
        update();
        window.addEventListener('resize', update);
        let observer, frame;
        if (window.ResizeObserver) {
            observer = new ResizeObserver(() => {
                if (!frame) frame = window.setTimeout(() => { frame = 0; update(); }, 0);
            });
            observer.observe(el);
            observer.observe(paper);
        }
        observers.set(el, () => {
            observer?.disconnect();
            window.clearTimeout(frame);
            window.removeEventListener('resize', update);
        });
    },
    unmounted(el) {
        observers.get(el)?.();
        observers.delete(el);
    }
};
