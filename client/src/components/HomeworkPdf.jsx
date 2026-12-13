import { useEffect, useState } from "react";
import { api, getServerBase } from "../api";
import { MarksOverlay } from "./PdfMarks";
import { openPdfUrl, renderPdfPage } from "../lib/pdfPage";

const srcFor = (url) => (String(url || "").startsWith("/api/") ? `${getServerBase()}${url}` : url);

export default function HomeworkPdf({ material, initialPage = 1, pages }) {
  const [doc, setDoc] = useState(null);
  const [pageNo, setPageNo] = useState(initialPage);
  const [image, setImage] = useState(null);
  const [marks, setMarks] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const total = doc?.numPages || material?.page_count || 1;

  useEffect(() => {
    let cancelled = false;
    if (!material?.file_url) {
      setLoading(false);
      return undefined;
    }
    (async () => {
      try {
        const loaded = await openPdfUrl(srcFor(material.file_url));
        const data = await api(`/materials/${material.id}/marks`).catch(() => ({ pages: [] }));
        const nextMarks = {};
        for (const row of data.pages || []) nextMarks[row.page_no] = row.marks || [];
        const start = Math.min(loaded.numPages || 1, Math.max(1, Number(initialPage) || 1));
        const rendered = await renderPdfPage(loaded, start, { withLines: false, maxWidth: 1600 });
        if (cancelled) return;
        setDoc(loaded);
        setMarks(nextMarks);
        setPageNo(start);
        setImage(rendered);
      } catch (e) {
        if (!cancelled) setError(e.message || "Could not open the homework PDF.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [material?.id]);

  async function goto(next) {
    if (!doc) return;
    const page = Math.min(doc.numPages || 1, Math.max(1, Number(next) || 1));
    setLoading(true);
    setError("");
    try {
      const rendered = await renderPdfPage(doc, page, { withLines: false, maxWidth: 1600 });
      setPageNo(page);
      setImage(rendered);
    } catch (e) {
      setError(e.message || "Could not render this page.");
    } finally {
      setLoading(false);
    }
  }

  if (!material?.file_url) {
    return (
      <p className="muted small" style={{ margin: 0 }}>
        The teacher did not attach a PDF to this homework.
      </p>
    );
  }

  return (
    <div className="homework-pdf">
      <div className="pdf-controls hw-pdf-controls">
        <button type="button" className="btn light small" disabled={pageNo <= 1} onClick={() => goto(pageNo - 1)}>
          Previous
        </button>
        <span className="muted small">
          Page{" "}
          <input
            type="number"
            min={1}
            max={total}
            value={pageNo}
            onChange={(e) => goto(e.target.value)}
            className="pdf-page-input"
          />{" "}
          of {total}
          {pages ? ` · assigned: ${pages}` : ""}
        </span>
        <button type="button" className="btn light small" disabled={pageNo >= total} onClick={() => goto(pageNo + 1)}>
          Next
        </button>
      </div>

      {error && <div className="alert">{error}</div>}

      <div className="pdf-stage hw-pdf-stage">
        {loading || !image ? (
          <div className="quran-loading muted small">Rendering page…</div>
        ) : (
          <div className="pdf-page">
            <img src={image.dataUrl} alt={`Page ${pageNo}`} />
            <MarksOverlay marks={marks[pageNo] || []} />
          </div>
        )}
      </div>
    </div>
  );
}
