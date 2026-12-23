/**
 * Escapa caracteres HTML especiales antes de interpolar texto del sistema o usuario
 * en plantillas HTML usadas para vistas previas o impresión.
 */
export function escaparHtml(valor) {
    return String(valor ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function esperarRecursosImpresion(doc, timeoutMs = 1500) {
    const esperaFuentes = doc?.fonts?.ready
        ? doc.fonts.ready.catch(() => {})
        : Promise.resolve();

    const imagenes = Array.from(doc?.images || []);
    const esperaImagenes = Promise.all(
        imagenes.map((img) => {
            if (img.complete) return Promise.resolve();
            return new Promise((resolve) => {
                const fin = () => resolve();
                img.addEventListener('load', fin, { once: true });
                img.addEventListener('error', fin, { once: true });
            });
        })
    );

    return Promise.race([
        Promise.all([esperaFuentes, esperaImagenes]),
        new Promise((resolve) => setTimeout(resolve, timeoutMs))
    ]);
}

/**
 * Renderiza un documento HTML completo dentro de un iframe oculto y dispara impresión
 * sin abrir pestañas extra ni capturar modales o chrome de la interfaz ERP.
 */
export async function imprimirHtmlEnIframe(html, iframeRef = null, tituloDocumento = null) {
    let iframeTemporal = false;
    let ifr = iframeRef?.current || null;

    if (!ifr) {
        ifr = document.createElement('iframe');
        ifr.style.position = 'fixed';
        ifr.style.right = '0';
        ifr.style.bottom = '0';
        ifr.style.width = '0';
        ifr.style.height = '0';
        ifr.style.border = '0';
        ifr.setAttribute('aria-hidden', 'true');
        document.body.appendChild(ifr);
        if (iframeRef) {
            iframeRef.current = ifr;
        } else {
            iframeTemporal = true;
        }
    }

    const win = ifr?.contentWindow;
    if (!win) {
        if (iframeTemporal && ifr.parentNode) ifr.parentNode.removeChild(ifr);
        throw new Error('No se pudo inicializar el visor de impresión.');
    }

    const doc = win.document;
    doc.open();
    doc.write(html);
    doc.close();

    await esperarRecursosImpresion(doc);
    await new Promise((r) => setTimeout(r, 80));

    const winActual = iframeRef ? iframeRef.current?.contentWindow : ifr?.contentWindow;
    if (!winActual) return;

    const tituloAnterior = document.title;
    let restaurado = false;
    const restaurarTitulo = () => {
        if (restaurado) return;
        restaurado = true;
        document.title = tituloAnterior;
    };

    if (tituloDocumento) {
        document.title = String(tituloDocumento);
        window.addEventListener('afterprint', restaurarTitulo, { once: true });
        winActual.addEventListener('afterprint', restaurarTitulo, { once: true });
    }

    winActual.focus();
    winActual.print();

    if (tituloDocumento) {
        setTimeout(restaurarTitulo, 1500);
    }

    if (iframeTemporal) {
        setTimeout(() => {
            if (ifr.parentNode) ifr.parentNode.removeChild(ifr);
        }, 60000);
    }
}

async function convertirSvgsAPng(doc) {
    const svgs = Array.from(doc?.querySelectorAll('svg') || []);
    if (svgs.length === 0) return;

    const serializer = new XMLSerializer();
    await Promise.all(
        svgs.map(async (svg) => {
            try {
                const rect = svg.getBoundingClientRect();
                const width = Math.max(Math.round(rect.width || Number(svg.getAttribute('width')) || 100), 1);
                const height = Math.max(Math.round(rect.height || Number(svg.getAttribute('height')) || 100), 1);

                const clon = svg.cloneNode(true);
                clon.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
                clon.setAttribute('width', String(width));
                clon.setAttribute('height', String(height));

                const svgTexto = serializer.serializeToString(clon);
                const blob = new Blob([svgTexto], { type: 'image/svg+xml;charset=utf-8' });
                const url = URL.createObjectURL(blob);

                try {
                    const img = await new Promise((resolve, reject) => {
                        const image = new Image();
                        image.onload = () => resolve(image);
                        image.onerror = reject;
                        image.src = url;
                    });
                    const canvas = document.createElement('canvas');
                    const escala = 3;
                    canvas.width = width * escala;
                    canvas.height = height * escala;
                    const ctx = canvas.getContext('2d');
                    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

                    const imgEl = doc.createElement('img');
                    imgEl.src = canvas.toDataURL('image/png');
                    imgEl.style.width = `${width}px`;
                    imgEl.style.height = `${height}px`;
                    imgEl.style.display = 'block';
                    svg.parentNode?.replaceChild(imgEl, svg);
                } finally {
                    URL.revokeObjectURL(url);
                }
            } catch {
                // Si falla un SVG puntual, html2canvas intentará dibujarlo directamente.
            }
        })
    );
}

/**
 * Renderiza un HTML A4 aislado en iframe oculto (sin reglas Tailwind oklch del ERP),
 * lo rasteriza a alta resolución y devuelve el archivo PDF como `Blob`.
 */
export async function generarPdfBlobDesdeHtml(html) {
    const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
        import('html2canvas'),
        import('jspdf')
    ]);

    const ifr = document.createElement('iframe');
    ifr.style.position = 'fixed';
    ifr.style.left = '-12000px';
    ifr.style.top = '0';
    ifr.style.width = '794px';
    ifr.style.height = '1123px';
    ifr.style.border = '0';
    ifr.style.opacity = '0';
    ifr.style.pointerEvents = 'none';
    ifr.setAttribute('aria-hidden', 'true');
    document.body.appendChild(ifr);

    try {
        const doc = ifr.contentDocument || ifr.contentWindow?.document;
        if (!doc) {
            throw new Error('No se pudo inicializar el generador de PDF.');
        }

        doc.open();
        doc.write(html);
        doc.close();

        await esperarRecursosImpresion(doc, 3000);
        await convertirSvgsAPng(doc);
        await new Promise((r) => setTimeout(r, 120));

        const target = doc.body;
        const anchoPx = 794;
        const altoRealPx = Math.max(target.scrollHeight || 0, doc.documentElement?.scrollHeight || 0, 1123);
        ifr.style.height = `${altoRealPx}px`;

        const canvas = await html2canvas(target, {
            scale: 2,
            useCORS: true,
            allowTaint: false,
            backgroundColor: '#ffffff',
            width: anchoPx,
            windowWidth: anchoPx
        });

        const pdf = new jsPDF({
            orientation: 'portrait',
            unit: 'mm',
            format: 'a4',
            compress: true
        });

        const pageWidthMm = 210;
        const pageHeightMm = 297;
        const sliceHeightPx = Math.floor((canvas.width * pageHeightMm) / pageWidthMm);

        let offsetY = 0;
        let pagina = 0;
        while (offsetY < canvas.height) {
            const chunkHeightPx = Math.min(sliceHeightPx, canvas.height - offsetY);
            if (pagina > 0) pdf.addPage();

            const pageCanvas = document.createElement('canvas');
            pageCanvas.width = canvas.width;
            pageCanvas.height = chunkHeightPx;
            const pageCtx = pageCanvas.getContext('2d');
            pageCtx.fillStyle = '#ffffff';
            pageCtx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
            pageCtx.drawImage(
                canvas,
                0,
                offsetY,
                canvas.width,
                chunkHeightPx,
                0,
                0,
                canvas.width,
                chunkHeightPx
            );

            const imgData = pageCanvas.toDataURL('image/jpeg', 0.96);
            const renderedHeightMm = (chunkHeightPx * pageWidthMm) / canvas.width;
            pdf.addImage(imgData, 'JPEG', 0, 0, pageWidthMm, renderedHeightMm, undefined, 'FAST');

            offsetY += chunkHeightPx;
            pagina += 1;
        }

        return pdf.output('blob');
    } finally {
        if (ifr.parentNode) {
            ifr.parentNode.removeChild(ifr);
        }
    }
}

/**
 * Renderiza un HTML A4 aislado en iframe oculto y descarga directamente el archivo `.pdf`.
 */
export async function descargarHtmlComoPdf(html, nombreBaseArchivo = 'documento') {
    const blob = await generarPdfBlobDesdeHtml(html);
    const nombreSeguro = String(nombreBaseArchivo || 'documento').replace(/\.pdf$/i, '').trim() || 'documento';
    const filename = `${nombreSeguro}.pdf`;
    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
    return filename;
}
