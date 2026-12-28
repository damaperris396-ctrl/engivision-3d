/**
 * Rasterizes the first page of a PDF floor plan into a PNG data URL.
 * pdf.js is loaded dynamically (ES module from a CDN) so the main bundle stays lean.
 */

const PDFJS_VERSION = "4.8.69";
const PDFJS_BASE = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/build`;

interface PdfJsModule {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument: (src: { data: ArrayBuffer }) => {
    promise: Promise<{
      getPage: (n: number) => Promise<{
        getViewport: (opts: { scale: number }) => { width: number; height: number };
        render: (ctx: { canvasContext: CanvasRenderingContext2D; viewport: unknown }) => {
          promise: Promise<void>;
        };
      }>;
    }>;
  };
}

export async function pdfToPngDataUrl(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const pdfjs = (await import(/* @vite-ignore */ `${PDFJS_BASE}/pdf.mjs`)) as PdfJsModule;

  pdfjs.GlobalWorkerOptions.workerSrc = `${PDFJS_BASE}/pdf.worker.mjs`;
  const pdf = await pdfjs.getDocument({ data: buffer }).promise;
  const page = await pdf.getPage(1);
  const viewport = page.getViewport({ scale: 2 });

  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Unable to create a canvas for the PDF");

  await page.render({ canvasContext: context, viewport }).promise;
  return canvas.toDataURL("image/png");
}
