let pdfjsPromise = null;

// pdf.js is only needed when a teacher attaches a page, so it is loaded on
// demand instead of shipping in the main bundle.
function getPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import("pdfjs-dist").then((lib) => {
      lib.GlobalWorkerOptions.workerSrc = new URL(
        "pdfjs-dist/build/pdf.worker.min.mjs",
        import.meta.url
      ).toString();
      return lib;
    });
  }
  return pdfjsPromise;
}

const MAX_WIDTH = 1200;
const MIN_SCALE = 0.8;

export async function openPdf(file) {
  const pdfjsLib = await getPdfjs();
  const buffer = await file.arrayBuffer();
  return pdfjsLib.getDocument({ data: buffer }).promise;
}

export async function openPdfUrl(url) {
  const pdfjsLib = await getPdfjs();
  return pdfjsLib.getDocument({ url, isEvalSupported: false }).promise;
}

function groupLines(pdfjsLib, items, viewport) {
  const prepared = [];
  for (const item of items) {
    const text = String(item.str || "").trim();
    if (!text) continue;
    const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
    const fontHeight = Math.hypot(tx[2], tx[3]) || item.height * viewport.scale || 12;
    const x = tx[4];
    const y = tx[5];
    const width = (item.width || 0) * viewport.scale;
    prepared.push({
      text,
      x,
      y,
      width: Math.max(width, fontHeight * 0.5),
      height: fontHeight,
      center: y - fontHeight / 2,
    });
  }

  prepared.sort((a, b) => a.center - b.center || b.x - a.x);

  const rows = [];
  for (const item of prepared) {
    const tolerance = Math.max(4, item.height * 0.55);
    const row = rows.find((r) => Math.abs(r.center - item.center) <= tolerance);
    if (row) {
      row.items.push(item);
      row.center = (row.center * (row.items.length - 1) + item.center) / row.items.length;
    } else {
      rows.push({ center: item.center, items: [item] });
    }
  }

  rows.sort((a, b) => a.center - b.center);

  const { width, height } = viewport;
  return rows
    .map((row) => {
      const ordered = [...row.items].sort((a, b) => b.x - a.x);
      const text = ordered.map((i) => i.text).join(" ").replace(/\s+/g, " ").trim();
      if (!text) return null;
      const minX = Math.min(...row.items.map((i) => i.x));
      const maxX = Math.max(...row.items.map((i) => i.x + i.width));
      const minY = Math.min(...row.items.map((i) => i.y - i.height));
      const maxY = Math.max(...row.items.map((i) => i.y));
      return {
        text,
        x: Math.max(0, minX / width),
        y: Math.max(0, minY / height),
        w: Math.min(1, (maxX - minX) / width),
        h: Math.min(1, (maxY - minY) / height),
      };
    })
    .filter(Boolean)
    .map((line, index) => ({ i: index, ...line }));
}

export async function renderPdfPage(doc, filePageNumber = 1, { withLines = true, maxWidth = MAX_WIDTH, quality = 0.78 } = {}) {
  const pdfjsLib = await getPdfjs();
  const page = await doc.getPage(filePageNumber);
  const base = page.getViewport({ scale: 1 });
  const scale = Math.max(MIN_SCALE, Math.min(2, maxWidth / base.width));
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const context = canvas.getContext("2d", { alpha: false });
  context.fillStyle = "#fffdf7";
  context.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({ canvasContext: context, viewport, background: "#fffdf7" }).promise;

  const lines = withLines ? groupLines(pdfjsLib, (await page.getTextContent()).items, viewport) : [];

  return {
    dataUrl: canvas.toDataURL("image/jpeg", quality),
    width: canvas.width,
    height: canvas.height,
    lines,
  };
}
