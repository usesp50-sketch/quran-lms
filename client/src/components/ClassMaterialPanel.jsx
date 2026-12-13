import { useEffect, useRef, useState } from "react";
import { api, getServerBase, uploadMaterial } from "../api";
import Icon from "./Icon";
import { MarksOverlay, MarkEditor } from "./PdfMarks";
import { openPdf, openPdfUrl, renderPdfPage } from "../lib/pdfPage";

const MAX_PDF = 50 * 1024 * 1024;

const fmtSize = (bytes) => {
  const b = Number(bytes || 0);
  if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
  if (b >= 1024) return `${Math.round(b / 1024)} KB`;
  return `${b} B`;
};

const fileSrc = (material) =>
  material.file_url.startsWith("/api/") ? `${getServerBase()}${material.file_url}` : material.file_url;

export default function ClassMaterialPanel({ classId, user, isManager }) {
  const [materials, setMaterials] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showUpload, setShowUpload] = useState(false);
  const [live, setLive] = useState(null);
  const [viewer, setViewer] = useState(null);
  const [notice, setNotice] = useState("");
  const [marksByPage, setMarksByPage] = useState({});
  const [savingMarks, setSavingMarks] = useState(false);
  const [annotate, setAnnotate] = useState(false);
  const [tool, setTool] = useState("highlight");
  const [showHomework, setShowHomework] = useState(false);

  async function loadMaterials() {
    const d = await api(`/materials/classes/${classId}`);
    setMaterials(d.materials || []);
    return d.materials || [];
  }

  async function loadLive() {
    const d = await api(`/materials/classes/${classId}/live`);
    setLive(d.state || null);
    return d.state || null;
  }

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    setViewer(null);
    loadMaterials()
      .catch((e) => {
        if (!cancelled) setError(e.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    loadLive().catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classId]);

  // Students follow the shared page state the teacher is reading.
  useEffect(() => {
    let cancelled = false;
    const tick = () =>
      loadLive()
        .then((state) => {
          if (cancelled || !state?.material_id) return;
          if (isManager) return;
          setViewer((current) => {
            if (current && current.material.id === state.material_id && state.page_no !== current.pageNo) {
              return { ...current, pageNo: state.page_no };
            }
            return current;
          });
        })
        .catch(() => {});
    const timer = setInterval(tick, 4000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classId, isManager]);

  async function openMaterial(material) {
    setError("");
    setNotice("");
    setAnnotate(false);
    setMarksByPage({});
    setViewer({ material, pageNo: 1, doc: null, image: null, loading: true });
    try {
      const doc = await openPdfUrl(fileSrc(material));
      const pageNo = isManager ? 1 : live?.material_id === material.id ? live.page_no || 1 : 1;
      const [image, markData] = await Promise.all([
        renderPdfPage(doc, pageNo, { withLines: false, maxWidth: 1600 }),
        api(`/materials/${material.id}/marks`).catch(() => ({ pages: [] })),
      ]);
      const nextMarks = {};
      for (const row of markData.pages || []) nextMarks[row.page_no] = row.marks || [];
      setMarksByPage(nextMarks);
      setViewer({ material, pageNo, doc, image, loading: false });
      if (isManager) {
        await api(`/materials/classes/${classId}/live`, {
          method: "POST",
          body: { material_id: material.id, page_no: pageNo },
        }).catch(() => {});
      }
    } catch (e) {
      setError(e.message || "Could not open this PDF.");
      setViewer(null);
    }
  }

  async function saveMarks(pageNo, marks) {
    if (!viewer?.material) return;
    setSavingMarks(true);
    setError("");
    try {
      const d = await api(`/materials/${viewer.material.id}/marks`, {
        method: "PUT",
        body: { page_no: pageNo, marks },
      });
      setMarksByPage((current) => ({ ...current, [pageNo]: d.marks || [] }));
      setNotice(d.marks?.length ? "Marks saved." : "Marks cleared.");
    } catch (e) {
      setError(e.message);
    } finally {
      setSavingMarks(false);
    }
  }

  function changeMarks(pageNo, marks) {
    setMarksByPage((current) => ({ ...current, [pageNo]: marks }));
    saveMarks(pageNo, marks);
  }

  function undoMark() {
    if (!viewer) return;
    const list = marksByPage[viewer.pageNo] || [];
    changeMarks(viewer.pageNo, list.slice(0, -1));
  }

  function clearMarks() {
    if (!viewer) return;
    if (!window.confirm("Clear all marks on this page?")) return;
    changeMarks(viewer.pageNo, []);
  }

  async function gotoPage(nextPage) {
    if (!viewer?.doc) return;
    const total = viewer.doc.numPages || viewer.material.page_count || 1;
    const page = Math.min(total, Math.max(1, Number(nextPage) || 1));
    setViewer({ ...viewer, pageNo: page, loading: true });
    try {
      const image = await renderPdfPage(viewer.doc, page, { withLines: false, maxWidth: 1600 });
      setViewer((current) => (current ? { ...current, pageNo: page, image, loading: false } : current));
      if (isManager) {
        await api(`/materials/classes/${classId}/live`, {
          method: "POST",
          body: { material_id: viewer.material.id, page_no: page },
        }).catch(() => {});
      }
    } catch (e) {
      setError(e.message || "Could not render this page.");
      setViewer((current) => (current ? { ...current, loading: false } : current));
    }
  }

  async function removeMaterial(material) {
    if (!window.confirm(`Remove "${material.title}" from this class?`)) return;
    try {
      await api(`/materials/${material.id}`, { method: "DELETE" });
      setMaterials((list) => list.filter((m) => m.id !== material.id));
      setNotice("PDF removed.");
    } catch (e) {
      setError(e.message);
    }
  }

  const followed = !isManager && live?.material_id
    ? materials.find((m) => m.id === live.material_id)
    : null;

  return (
    <>
      <div className="card material-card">
        <div className="section-head">
          <h3>Class PDF</h3>
          {isManager && (
            <button className="btn light small" onClick={() => setShowUpload(true)}>
              <Icon name="plus" size={13} style={{ verticalAlign: "-2px", marginRight: 5 }} />
              Upload PDF
            </button>
          )}
        </div>

        <p className="muted small" style={{ marginTop: 0 }}>
          {isManager
            ? "Upload the Quran page, lesson book or worksheet and open it in class. Students follow the page you turn to."
            : "Your teacher can share a Quran page or lesson PDF here. The page follows your teacher's view."}
        </p>

        {loading && <p className="muted small">Loading PDFs…</p>}
        {error && <div className="alert">{error}</div>}
        {notice && <div className="alert info">{notice}</div>}

        {!loading && materials.length === 0 && (
          <p className="muted small" style={{ marginBottom: 0 }}>
            No PDF attached to this class yet.
          </p>
        )}

        {materials.length > 0 && (
          <div className="material-list">
            {materials.map((m) => {
              const activeShared = live?.material_id === m.id;
              return (
                <div key={m.id} className={`material-row${activeShared ? " shared" : ""}`}>
                  <span className="material-icon">
                    <Icon name="book" size={16} />
                  </span>
                  <div className="material-info">
                    <b>{m.title}</b>
                    <span className="muted small">
                      {m.page_count ? `${m.page_count} pages · ` : ""}
                      {fmtSize(m.file_size)}
                      {activeShared ? ` · open on page ${live.page_no}` : ""}
                    </span>
                  </div>
                  <div className="btn-row">
                    <button className="btn light small" onClick={() => openMaterial(m)}>
                      Open
                    </button>
                    {isManager && (
                      <button
                        className="btn light small"
                        title="Remove PDF"
                        onClick={() => removeMaterial(m)}
                      >
                        <Icon name="trash" size={14} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {followed && !viewer && (
          <div className="alert info" style={{ marginBottom: 0 }}>
            Teacher is on <b>page {live.page_no}</b> of {followed.title}.{" "}
            <button className="link-btn" onClick={() => openMaterial(followed)}>
              Open page
            </button>
          </div>
        )}
      </div>

      {showUpload && (
        <UploadPdfModal
          classId={classId}
          onClose={() => setShowUpload(false)}
          onUploaded={async (material) => {
            setShowUpload(false);
            setNotice(`"${material.title}" uploaded.`);
            const list = await loadMaterials().catch(() => []);
            const created = list.find((m) => m.id === material.id) || material;
            openMaterial(created);
          }}
        />
      )}

      {viewer && (
        <div className="modal-backdrop quran-backdrop" role="dialog" aria-modal="true">
          <div className="quran-modal pdf-modal">
            <header className="quran-head">
              <div>
                <b>{viewer.material.title}</b>
                <span className="muted small">
                  Page {viewer.pageNo} of {viewer.doc?.numPages || viewer.material.page_count || "?"}
                  {isManager && live?.material_id === viewer.material.id
                    ? " · shared with the class"
                    : ""}
                </span>
              </div>
              <button className="quran-close" onClick={() => setViewer(null)} aria-label="Close">
                <Icon name="close" size={18} />
              </button>
            </header>

            {isManager && (
              <div className="pdf-toolbar">
                <button
                  type="button"
                  className={`btn small ${annotate ? "" : "light"}`}
                  onClick={() => setAnnotate((v) => !v)}
                >
                  {annotate ? "Marking on" : "Mark PDF"}
                </button>
                {annotate && (
                  <>
                    <button
                      type="button"
                      className={`btn small ${tool === "highlight" ? "" : "light"}`}
                      onClick={() => setTool("highlight")}
                    >
                      Highlight
                    </button>
                    <button
                      type="button"
                      className={`btn small ${tool === "pen" ? "" : "light"}`}
                      onClick={() => setTool("pen")}
                    >
                      Pen
                    </button>
                    <button
                      type="button"
                      className="btn light small"
                      onClick={undoMark}
                      disabled={savingMarks || !(marksByPage[viewer.pageNo] || []).length}
                    >
                      Undo
                    </button>
                    <button
                      type="button"
                      className="btn light small"
                      onClick={clearMarks}
                      disabled={savingMarks || !(marksByPage[viewer.pageNo] || []).length}
                    >
                      Clear
                    </button>
                    <span className="muted small">
                      {savingMarks ? "Saving marks…" : "Drag to highlight or write with the pen."}
                    </span>
                  </>
                )}
                <button
                  type="button"
                  className="btn gold small"
                  style={{ marginLeft: "auto" }}
                  onClick={() => setShowHomework(true)}
                >
                  Assign as homework
                </button>
              </div>
            )}

            <div className="quran-body pdf-body">
              <div className="quran-stage pdf-stage">
                {viewer.loading || !viewer.image ? (
                  <div className="quran-loading muted small">Rendering page…</div>
                ) : (
                  <div className={`pdf-page${annotate ? " marking" : ""}`}>
                    <img src={viewer.image.dataUrl} alt={`Page ${viewer.pageNo}`} />
                    {annotate ? (
                      <MarkEditor
                        marks={marksByPage[viewer.pageNo] || []}
                        tool={tool}
                        onChange={(marks) => changeMarks(viewer.pageNo, marks)}
                      />
                    ) : (
                      <MarksOverlay marks={marksByPage[viewer.pageNo] || []} />
                    )}
                  </div>
                )}
              </div>
              <div className="pdf-controls">
                <button className="btn light small" disabled={viewer.pageNo <= 1} onClick={() => gotoPage(viewer.pageNo - 1)}>
                  Previous
                </button>
                <span className="muted small">
                  Page{" "}
                  <input
                    type="number"
                    min={1}
                    max={viewer.doc?.numPages || 1}
                    value={viewer.pageNo}
                    onChange={(e) => gotoPage(e.target.value)}
                    className="pdf-page-input"
                  />{" "}
                  of {viewer.doc?.numPages || "?"}
                </span>
                <button
                  className="btn light small"
                  disabled={viewer.pageNo >= (viewer.doc?.numPages || 1)}
                  onClick={() => gotoPage(viewer.pageNo + 1)}
                >
                  Next
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showHomework && viewer && (
        <HomeworkModal
          classId={classId}
          material={viewer.material}
          pageNo={viewer.pageNo}
          onClose={() => setShowHomework(false)}
          onAssigned={(message) => {
            setShowHomework(false);
            setNotice(message);
          }}
        />
      )}
    </>
  );
}

function UploadPdfModal({ classId, onClose, onUploaded }) {
  const [file, setFile] = useState(null);
  const [doc, setDoc] = useState(null);
  const [title, setTitle] = useState("");
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const inputRef = useRef(null);

  async function pickFile(event) {
    const chosen = event.target.files?.[0];
    if (!chosen) return;
    setError("");
    setPreview(null);
    setDoc(null);
    const isPdf = chosen.type === "application/pdf" || chosen.name.toLowerCase().endsWith(".pdf");
    if (!isPdf) {
      setError("Choose a PDF file.");
      return;
    }
    if (chosen.size > MAX_PDF) {
      setError("The PDF is larger than 50 MB. Compress it or split it into smaller files.");
      return;
    }
    try {
      const loaded = await openPdf(chosen);
      const first = await renderPdfPage(loaded, 1, { withLines: false, maxWidth: 900 });
      setFile(chosen);
      setDoc(loaded);
      setPreview(first);
      setTitle((current) => current || chosen.name.replace(/\.pdf$/i, "").slice(0, 120));
    } catch (e) {
      setError(e.message || "Could not read this PDF.");
    }
  }

  async function submit() {
    if (!file || !doc) return;
    setBusy(true);
    setError("");
    setProgress(0);
    try {
      const d = await uploadMaterial(
        classId,
        file,
        { title: title.trim() || file.name, page_count: doc.numPages },
        setProgress
      );
      await onUploaded(d.material);
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-card quran-add">
        <h3>Upload a class PDF</h3>
        <p className="muted small" style={{ marginTop: 0 }}>
          Choose the Quran page, lesson book or worksheet you want to teach from. It opens full screen and students
          follow the page you turn to. Maximum 50 MB.
        </p>

        <label className="field-label">PDF file</label>
        <input ref={inputRef} type="file" accept="application/pdf,.pdf" onChange={pickFile} />

        {doc && (
          <div className="quran-add-fields">
            <div style={{ gridColumn: "1 / -1" }}>
              <label className="field-label">Title</label>
              <input
                value={title}
                maxLength={160}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Nazira — page 42"
              />
            </div>
            <div className="muted small" style={{ gridColumn: "1 / -1" }}>
              {doc.numPages} page{doc.numPages === 1 ? "" : "s"} · {fmtSize(file?.size)}
            </div>
          </div>
        )}

        {preview && (
          <div className="quran-add-preview">
            <img src={preview.dataUrl} alt="First page preview" />
          </div>
        )}

        {busy && (
          <div className="progress">
            <div className="progress-bar" style={{ width: `${progress}%` }} />
            <span>{progress}%</span>
          </div>
        )}

        {error && <div className="alert">{error}</div>}

        <div className="btn-row" style={{ marginTop: 16 }}>
          <button disabled={!file || !doc || busy} onClick={submit}>
            {busy ? (progress ? `Uploading ${progress}%…` : "Uploading…") : "Upload PDF"}
          </button>
          <button type="button" className="light" onClick={onClose} disabled={busy}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

function HomeworkModal({ classId, material, pageNo, onClose, onAssigned }) {
  const [students, setStudents] = useState(null);
  const [selected, setSelected] = useState([]);
  const [title, setTitle] = useState(`${material.title} — homework`);
  const [pages, setPages] = useState(String(pageNo));
  const [instructions, setInstructions] = useState("");
  const [dueAt, setDueAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    api(`/classes/${classId}/attendance`)
      .then((d) => {
        if (cancelled) return;
        const list = d.attendance || [];
        setStudents(list);
        setSelected(list.map((s) => s.student_id));
      })
      .catch((e) => {
        if (!cancelled) {
          setStudents([]);
          setError(e.message);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [classId]);

  function toggle(id) {
    setSelected((current) =>
      current.includes(id) ? current.filter((x) => x !== id) : [...current, id]
    );
  }

  async function submit(event) {
    event.preventDefault();
    if (!selected.length) {
      setError("Select at least one student.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const d = await api("/homework", {
        method: "POST",
        body: {
          class_id: Number(classId),
          material_id: material.id,
          title: title.trim(),
          pages: pages.trim(),
          instructions: instructions.trim(),
          due_at: dueAt ? new Date(dueAt).toISOString() : null,
          student_ids: selected,
        },
      });
      onAssigned(d.message || "Homework assigned.");
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-card quran-add">
        <h3>Assign PDF homework</h3>
        <p className="muted small" style={{ marginTop: 0 }}>
          The marks you draw on <b>{material.title}</b> stay on the PDF, so students open the same page and see your
          highlights and notes. They then mark it as done for you to review.
        </p>

        <label className="field-label">Title</label>
        <input
          value={title}
          maxLength={160}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Homework — page 42"
        />

        <div className="quran-add-fields">
          <div>
            <label className="field-label">Pages to read</label>
            <input
              value={pages}
              maxLength={120}
              onChange={(e) => setPages(e.target.value)}
              placeholder="1-3"
            />
          </div>
          <div>
            <label className="field-label">Due (optional)</label>
            <input type="datetime-local" value={dueAt} onChange={(e) => setDueAt(e.target.value)} />
          </div>
        </div>

        <label className="field-label">Instructions</label>
        <textarea
          rows={3}
          value={instructions}
          maxLength={2000}
          onChange={(e) => setInstructions(e.target.value)}
          placeholder="Memorise these lines and submit before the next class."
        />

        <label className="field-label">
          Students{students ? ` (${students.length})` : ""}
        </label>
        {students === null ? (
          <p className="muted small">Loading students…</p>
        ) : students.length === 0 ? (
          <p className="muted small">No enrolled students in this class.</p>
        ) : (
          <div className="hw-student-list">
            {students.map((s) => (
              <label key={s.student_id} className="hw-student">
                <input
                  type="checkbox"
                  checked={selected.includes(s.student_id)}
                  onChange={() => toggle(s.student_id)}
                />
                <span>{s.name}</span>
              </label>
            ))}
          </div>
        )}

        {error && <div className="alert">{error}</div>}

        <div className="btn-row" style={{ marginTop: 16 }}>
          <button disabled={busy || !students?.length || !selected.length} onClick={submit}>
            {busy ? "Assigning…" : "Assign homework"}
          </button>
          <button type="button" className="light" onClick={onClose} disabled={busy}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
