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
export async function imprimirHtmlEnIframe(html, iframeRef = null) {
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
    winActual.focus();
    winActual.print();

    if (iframeTemporal) {
        setTimeout(() => {
            if (ifr.parentNode) ifr.parentNode.removeChild(ifr);
        }, 60000);
    }
}
